import {
  FIXED_FIVE_ROOM_SCHEMA_VERSION,
  type AchievementUnlock,
  type FixedFiveCommand,
  type FixedFiveCompetitionRun,
  type FixedFiveRoomSnapshot,
  profileBindingSchema,
} from '@hoop-rush/data-contracts';
import type { ProfileGameFacts } from '@hoop-rush/engine';
import {
  storedFixedFiveActiveSchema,
  storedFixedFiveCommandRowSchema,
  storedFixedFiveCompletedSchema,
  storedFixedFiveHistoryIndexSchema,
  storedFixedFivePendingResultSchema,
  type StoredFixedFiveActive,
  type StoredFixedFiveCompleted,
  type StoredFixedFiveHistoryIndex,
  type StoredFixedFivePendingResult,
} from '../schemas/fixed-five-record.ts';
import type { HoopRushDatabase } from './dexie.ts';
import { DexieProfileRepository } from './profile.ts';
import { makeStoredParser } from './save-envelope.ts';
import {
  deleteWhereEquals,
  getParsedRecord,
  listCompletedHistory,
  rowsWhereEqualsSorted,
} from './support.ts';

// No expectedVersion: command/history rows have no saveSchemaVersion envelope.
const parseStored = makeStoredParser('fixed five save');
const parseActive = (row: unknown) => parseStored(storedFixedFiveActiveSchema, row);
const parseCommandRow = (row: unknown) => parseStored(storedFixedFiveCommandRowSchema, row);
const parsePending = (row: unknown) => parseStored(storedFixedFivePendingResultSchema, row);
const parseCompleted = (row: unknown) => parseStored(storedFixedFiveCompletedSchema, row);
const parseHistory = (row: unknown) => parseStored(storedFixedFiveHistoryIndexSchema, row);
export class DexieFixedFiveRepository {
  private readonly db: HoopRushDatabase;
  constructor(db: HoopRushDatabase) {
    this.db = db;
  }
  async saveActiveSnapshot(snapshot: FixedFiveRoomSnapshot, commandCursor: number): Promise<void> {
    const record: StoredFixedFiveActive = storedFixedFiveActiveSchema.parse({
      ...snapshot,
      saveSchemaVersion: FIXED_FIVE_ROOM_SCHEMA_VERSION,
      snapshot,
      commandCursor,
      updatedAtIso: new Date().toISOString(),
    });
    await this.db.fixedFiveActive.put(record);
  }
  async loadActive(roomId: string): Promise<StoredFixedFiveActive | null> {
    return getParsedRecord(this.db.fixedFiveActive, roomId, parseActive);
  }
  async appendCommand(command: FixedFiveCommand): Promise<void> {
    const row = storedFixedFiveCommandRowSchema.parse({
      roomId: command.roomId,
      ordinal: command.ordinal,
      command,
      updatedAtIso: new Date().toISOString(),
    });
    await this.db.transaction(
      'rw',
      this.db.fixedFiveActive,
      this.db.fixedFiveCommands,
      async () => {
        await this.db.fixedFiveCommands.put(row);
        const active = await this.db.fixedFiveActive.get(command.roomId);
        if (active) {
          await this.db.fixedFiveActive.put({
            ...active,
            commandCursor: Math.max(active.commandCursor, command.ordinal + 1),
            updatedAtIso: new Date().toISOString(),
          });
        }
      },
    );
  }
  async listCommands(roomId: string): Promise<FixedFiveCommand[]> {
    const rows = await rowsWhereEqualsSorted(
      this.db.fixedFiveCommands,
      'roomId',
      roomId,
      'ordinal',
    );
    return rows.map((row) => parseCommandRow(row).command);
  }
  async savePendingResult(
    roomId: string,
    run: FixedFiveCompetitionRun,
    proposer: 'p1' | 'p2',
  ): Promise<void> {
    const record: StoredFixedFivePendingResult = storedFixedFivePendingResultSchema.parse({
      roomId,
      saveSchemaVersion: FIXED_FIVE_ROOM_SCHEMA_VERSION,
      run,
      proposer,
      updatedAtIso: new Date().toISOString(),
    });
    await this.db.fixedFivePendingResults.put(record);
  }
  async loadPendingResult(roomId: string): Promise<StoredFixedFivePendingResult | null> {
    return getParsedRecord(this.db.fixedFivePendingResults, roomId, parsePending);
  }
  async clearPendingResult(roomId: string): Promise<void> {
    await this.db.fixedFivePendingResults.delete(roomId);
  }
  async recordCareer(
    bindingId: string,
    games: readonly { gameId: string; facts: ProfileGameFacts }[],
    won: boolean,
    eventId: string,
    candidates: readonly AchievementUnlock[],
  ): Promise<void> {
    await this.db.transaction(
      'rw',
      this.db.profileBindings,
      this.db.profileGames,
      this.db.profiles,
      this.db.archivedProfiles,
      async () => {
        const profiles = new DexieProfileRepository(this.db);
        await profiles.recordCompletedMatch(bindingId, games, won);
        await profiles.awardAchievements(bindingId, eventId, candidates);
      },
    );
  }
  async promoteToCompleted(roomId: string, run: FixedFiveCompetitionRun): Promise<void> {
    const completedAtIso = new Date().toISOString();
    const completed: StoredFixedFiveCompleted = storedFixedFiveCompletedSchema.parse({
      roomId,
      saveSchemaVersion: FIXED_FIVE_ROOM_SCHEMA_VERSION,
      run,
      completedAtIso,
    });
    const index: StoredFixedFiveHistoryIndex = storedFixedFiveHistoryIndexSchema.parse({
      ...run,
      recordId: roomId,
      roomId,
      winner:
        run.result.competition === 'shared-82'
          ? (run.result.ranking[0] ?? 'p1')
          : run.result.winner,
      completedAtIso,
    });
    await this.db.transaction(
      'rw',
      [
        this.db.fixedFiveActive,
        this.db.fixedFiveCommands,
        this.db.fixedFivePendingResults,
        this.db.fixedFiveCompleted,
        this.db.fixedFiveHistory,
        this.db.profileBindings,
        this.db.profileGames,
        this.db.profiles,
        this.db.archivedProfiles,
      ],
      async () => {
        const bindingId = `fixed-five:${roomId}`;
        const binding = await this.db.profileBindings.get(bindingId);
        const participant = binding ? profileBindingSchema.parse(binding).participantId : undefined;
        if (participant && run.result.competition === 'duel') {
          await new DexieProfileRepository(this.db).recordCompletedMatch(
            bindingId,
            run.result.games.map((game) => ({
              gameId: String(game.gameNumber),
              facts: { won: game.winner === participant, multiplayer: true, players: [] },
            })),
            run.result.winner === participant,
          );
        }
        await this.db.fixedFiveCompleted.put(completed);
        await this.db.fixedFiveHistory.put(index);
        await this.db.fixedFivePendingResults.delete(roomId);
        await this.db.fixedFiveActive.delete(roomId);
        await deleteWhereEquals(this.db.fixedFiveCommands, 'roomId', roomId);
      },
    );
  }
  async loadCompleted(roomId: string): Promise<StoredFixedFiveCompleted | null> {
    return getParsedRecord(this.db.fixedFiveCompleted, roomId, parseCompleted);
  }
  async listHistory(): Promise<StoredFixedFiveHistoryIndex[]> {
    return (await listCompletedHistory(this.db.fixedFiveHistory)).map(parseHistory);
  }
}
export type FixedFiveRepository = DexieFixedFiveRepository;

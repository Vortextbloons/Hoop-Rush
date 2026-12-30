import {
  draftDuelGameOutputSchema,
  draftDuelPartiallyVerifiedSchema,
  type DraftDuelCommand,
  type DraftDuelGameOutput,
  type DraftDuelPartiallyVerified,
} from '@hoop-rush/data-contracts';
import {
  evaluateIndividualGameAchievements,
  individualGameLineFromBoxScore,
} from '@hoop-rush/engine';
import {
  DRAFT_DUEL_SAVE_SCHEMA_VERSION,
  draftDuelCompletionRecapSchema,
  storedDraftDuelActiveSchema,
  storedDraftDuelCommandRowSchema,
  storedDraftDuelCompletedSchema,
  storedDraftDuelHistoryIndexSchema,
  storedDraftDuelResultRowSchema,
  type DraftDuelActiveState,
  type DraftDuelCompletionRecap,
  type StoredDraftDuelActive,
  type StoredDraftDuelCompleted,
  type StoredDraftDuelHistoryIndex,
  type StoredDraftDuelResultRow,
} from '../schemas/draft-duel-record.ts';
import { HoopRushDatabase } from './dexie.ts';
import { DexieProfileRepository } from './profile.ts';
import { makeStoredParser } from './save-envelope.ts';
import {
  appendRoomCommandRows,
  averageDraftOverall,
  commandReceiptMatches,
  deleteWhereEquals,
  getParsedRecord,
  listCompletedHistory,
  putResultPreservingVerified,
  putResultVerifiedFlagIfChanged,
  recordSeriesCompletionProfile,
  rowsWhereEqualsSorted,
  saveActiveVerification,
} from './support.ts';

const parseStored = makeStoredParser('draft duel save', DRAFT_DUEL_SAVE_SCHEMA_VERSION);
const parseActive = (row: unknown) => parseStored(storedDraftDuelActiveSchema, row);
const parseCommandRow = (row: unknown) => parseStored(storedDraftDuelCommandRowSchema, row);
const parseResultRow = (row: unknown) => parseStored(storedDraftDuelResultRowSchema, row);
const parseCompleted = (row: unknown) => parseStored(storedDraftDuelCompletedSchema, row);
const parseHistory = (row: unknown) => parseStored(storedDraftDuelHistoryIndexSchema, row);

const SERIES_ACHIEVEMENT_LABEL = 'Draft Duel';

function verifiedScores(
  active: StoredDraftDuelActive,
  gameNumber: number,
  row: StoredDraftDuelResultRow | undefined,
): { homeScore: number; awayScore: number } | null {
  if (!row) return null;
  const verification = active.verification.find(
    (entry) => entry.gameNumber === gameNumber && entry.status === 'verified',
  );
  if (!verification || verification.localResultDigest !== row.output.resultDigest) return null;
  const result = row.output.result;
  return { homeScore: result.home.box.points, awayScore: result.away.box.points };
}

export class DexieDraftDuelRepository {
  private readonly db: HoopRushDatabase;
  constructor(db: HoopRushDatabase) {
    this.db = db;
  }
  async saveActive(state: DraftDuelActiveState): Promise<void> {
    const record: StoredDraftDuelActive = storedDraftDuelActiveSchema.parse({
      ...state,
      saveSchemaVersion: DRAFT_DUEL_SAVE_SCHEMA_VERSION,
      updatedAtIso: new Date().toISOString(),
    });
    await this.db.draftDuelActive.put(record);
  }
  async loadActive(roomId: string): Promise<StoredDraftDuelActive | null> {
    return getParsedRecord(this.db.draftDuelActive, roomId, parseActive);
  }
  async appendCommands(roomId: string, commands: readonly DraftDuelCommand[]): Promise<void> {
    if (commands.length === 0) return;
    const updatedAtIso = new Date().toISOString();
    const rows = commands.map((command) => {
      if (command.roomId !== roomId) {
        throw new Error(
          `appendCommands: command ${String(command.commandId)} does not belong to room ${roomId}`,
        );
      }
      return storedDraftDuelCommandRowSchema.parse({
        saveSchemaVersion: DRAFT_DUEL_SAVE_SCHEMA_VERSION,
        roomId,
        ordinal: command.ordinal,
        command,
        updatedAtIso,
      });
    });
    await appendRoomCommandRows(this.db.draftDuelCommands, roomId, rows, parseCommandRow, {
      matches: (stored, incoming) => commandReceiptMatches(stored.command, incoming.command),
      conflict: (_kind, row) =>
        new Error(
          `appendCommands: conflicting command at ordinal ${String(row.ordinal)} in room ${roomId}`,
        ),
    });
  }
  async loadCommands(roomId: string): Promise<DraftDuelCommand[]> {
    const rows = await rowsWhereEqualsSorted(
      this.db.draftDuelCommands,
      'roomId',
      roomId,
      'ordinal',
    );
    return rows.map((row) => parseCommandRow(row).command);
  }
  async saveResult(output: DraftDuelGameOutput): Promise<void> {
    const validated = draftDuelGameOutputSchema.parse(output);
    const key: [string, number] = [validated.roomId, validated.gameNumber];
    await putResultPreservingVerified({
      table: this.db.draftDuelResults,
      key,
      parse: parseResultRow,
      build: (verified) =>
        storedDraftDuelResultRowSchema.parse({
          ...validated,
          saveSchemaVersion: DRAFT_DUEL_SAVE_SCHEMA_VERSION,
          output: validated,
          verified,
          storedAtIso: new Date().toISOString(),
        }),
    });
  }
  async loadResults(roomId: string): Promise<StoredDraftDuelResultRow[]> {
    const rows = await rowsWhereEqualsSorted(
      this.db.draftDuelResults,
      'roomId',
      roomId,
      'gameNumber',
    );
    return rows.map(parseResultRow);
  }
  async saveVerification(
    roomId: string,
    entries: readonly DraftDuelPartiallyVerified[],
  ): Promise<void> {
    const verification = draftDuelPartiallyVerifiedSchema.array().parse(entries);
    await this.db.transaction(
      'rw',
      [this.db.draftDuelActive, this.db.draftDuelResults],
      async () => {
        await saveActiveVerification(this.db.draftDuelActive, roomId, verification, parseActive);
        for (const entry of verification) {
          await putResultVerifiedFlagIfChanged(
            this.db.draftDuelResults,
            [roomId, entry.gameNumber],
            parseResultRow,
            () => entry.status === 'verified',
          );
        }
      },
    );
  }
  async complete(recap: DraftDuelCompletionRecap): Promise<void> {
    const validated = draftDuelCompletionRecapSchema.parse(recap);
    const completedAtIso = new Date().toISOString();
    const completed: StoredDraftDuelCompleted = storedDraftDuelCompletedSchema.parse({
      ...validated,
      saveSchemaVersion: DRAFT_DUEL_SAVE_SCHEMA_VERSION,
      completedAtIso,
    });
    const index: StoredDraftDuelHistoryIndex = storedDraftDuelHistoryIndexSchema.parse({
      saveSchemaVersion: DRAFT_DUEL_SAVE_SCHEMA_VERSION,
      recordId: `dd-${validated.roomId}`,
      roomId: validated.roomId,
      champion: validated.champion,
      gameCount: validated.games,
      completedAtIso,
    });
    await this.db.transaction(
      'rw',
      [
        this.db.draftDuelActive,
        this.db.draftDuelCommands,
        this.db.draftDuelCompleted,
        this.db.draftDuelHistory,
        this.db.draftDuelResults,
        this.db.profileBindings,
        this.db.profileGames,
        this.db.profiles,
        this.db.archivedProfiles,
      ],
      async () => {
        const activeRow = await this.db.draftDuelActive.get(validated.roomId);
        const active = activeRow ? parseActive(activeRow) : null;
        const bindingId = `draft-duel:${validated.roomId}`;
        if (active && (await this.db.profileBindings.get(bindingId))) {
          const participant = active.localParticipantId;
          const picks =
            active.draft?.status === 'complete'
              ? active.draft.rounds.flatMap((round) => round.picks)
              : [];
          const displayNames = new Map(
            picks.map((pick) => [pick.card.playerId, pick.card.displayName]),
          );
          await recordSeriesCompletionProfile({
            profiles: new DexieProfileRepository(this.db),
            bindingId,
            participant,
            champion: validated.champion,
            seriesId: SERIES_ACHIEVEMENT_LABEL,
            games: validated.series.games,
            individualEventId: 'individual-games',
            averageOriginalOverall: averageDraftOverall(picks, (pick) => pick.card.overall),
            loadGame: async (game) => {
              const row = await this.db.draftDuelResults.get([validated.roomId, game.gameNumber]);
              const parsedRow = row ? parseResultRow(row) : undefined;
              const output = parsedRow?.output ?? null;
              const side = game.homeParticipantId === participant ? 'home' : 'away';
              const players = output?.result[side].players ?? [];
              return {
                players,
                scores: verifiedScores(active, game.gameNumber, parsedRow),
                individualAchievements:
                  output === null
                    ? []
                    : evaluateIndividualGameAchievements({
                        mode: 'multiplayer',
                        players: players.map((line) =>
                          individualGameLineFromBoxScore(
                            line,
                            displayNames.get(line.playerId) ?? null,
                          ),
                        ),
                      }),
              };
            },
          });
        }
        await this.db.draftDuelCompleted.put(completed);
        await this.db.draftDuelHistory.put(index);
        await this.db.draftDuelActive.delete(validated.roomId);
        await deleteWhereEquals(this.db.draftDuelCommands, 'roomId', validated.roomId);
      },
    );
  }
  async loadCompleted(roomId: string): Promise<StoredDraftDuelCompleted | null> {
    return getParsedRecord(this.db.draftDuelCompleted, roomId, parseCompleted);
  }
  async listHistory(): Promise<StoredDraftDuelHistoryIndex[]> {
    return (await listCompletedHistory(this.db.draftDuelHistory)).map(parseHistory);
  }
}

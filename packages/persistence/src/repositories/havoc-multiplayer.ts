import {
  HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
  havocMultiplayerCommandSchema,
  havocMultiplayerVerificationReceiptSchema,
  type HavocMultiplayerCommand,
  type HavocMultiplayerSeriesGame,
  type HavocMultiplayerVerificationReceipt,
  profileBindingSchema,
} from '@hoop-rush/data-contracts';
import {
  havocMultiplayerCompletionRecapSchema,
  havocMultiplayerGameOutputSchema,
  storedHavocMultiplayerActiveSchema,
  storedHavocMultiplayerCommandRowSchema,
  storedHavocMultiplayerCompletedSchema,
  storedHavocMultiplayerHistoryIndexSchema,
  storedHavocMultiplayerResultRowSchema,
  type HavocMultiplayerActiveState,
  type HavocMultiplayerCommandEntry,
  type HavocMultiplayerCompletionRecap,
  type HavocMultiplayerGameOutput,
  type StoredHavocMultiplayerActive,
  type StoredHavocMultiplayerCommandRow,
  type StoredHavocMultiplayerCompleted,
  type StoredHavocMultiplayerHistoryIndex,
  type StoredHavocMultiplayerResultRow,
} from '../schemas/havoc-multiplayer-record.ts';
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
  rowsWhereEquals,
  rowsWhereEqualsSorted,
  saveActiveVerification,
} from './support.ts';

const parseStored = makeStoredParser(
  'havoc multiplayer save',
  HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
);
const parseActive = (row: unknown) => parseStored(storedHavocMultiplayerActiveSchema, row);
const parseCommandRow = (row: unknown) => parseStored(storedHavocMultiplayerCommandRowSchema, row);
const parseResultRow = (row: unknown) => parseStored(storedHavocMultiplayerResultRowSchema, row);
const parseCompleted = (row: unknown) => parseStored(storedHavocMultiplayerCompletedSchema, row);
const parseHistory = (row: unknown) => parseStored(storedHavocMultiplayerHistoryIndexSchema, row);

function commandRowMatches(
  stored: StoredHavocMultiplayerCommandRow,
  incoming: StoredHavocMultiplayerCommandRow,
): boolean {
  return commandReceiptMatches(
    [stored.commandId, stored.actorParticipantId, stored.payload],
    [incoming.commandId, incoming.actorParticipantId, incoming.payload],
  );
}

const SERIES_ACHIEVEMENT_LABEL = 'Havoc Multiplayer';

// Receipts carry the game number in the id the session assigns (`hvr-<n>`);
// fall back to the series digest map for receipts built elsewhere.
function receiptGameNumber(
  receipt: HavocMultiplayerVerificationReceipt,
  series: StoredHavocMultiplayerActive['snapshot']['series'],
): number | null {
  const match = /^hvr-(\d+)$/.exec(receipt.receiptId);
  if (match !== null) {
    const gameNumber = Number(match[1]);
    if (Number.isSafeInteger(gameNumber)) return gameNumber;
  }
  return (
    series?.games.find((game) => game.resultDigest === receipt.resultDigest)?.gameNumber ?? null
  );
}

// A room marks a game verified only after both participants confirm the same
// result digest, so the stored score is trusted only when it matches that digest.
function verifiedScores(
  game: HavocMultiplayerSeriesGame,
  row: StoredHavocMultiplayerResultRow | undefined,
): { homeScore: number; awayScore: number } | null {
  if (!row || game.status !== 'verified' || game.resultDigest === null) return null;
  if (row.resultDigest !== game.resultDigest) return null;
  return { homeScore: row.result.home.points, awayScore: row.result.away.points };
}

export class DexieHavocMultiplayerRepository {
  private readonly db: HoopRushDatabase;
  constructor(db: HoopRushDatabase) {
    this.db = db;
  }
  async saveActive(state: HavocMultiplayerActiveState): Promise<void> {
    const record: StoredHavocMultiplayerActive = storedHavocMultiplayerActiveSchema.parse({
      ...state,
      saveSchemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      updatedAtIso: new Date().toISOString(),
    });
    await this.db.havocMultiplayerActive.put(record);
  }
  async loadActive(roomId: string): Promise<StoredHavocMultiplayerActive | null> {
    return getParsedRecord(this.db.havocMultiplayerActive, roomId, parseActive);
  }
  async appendCommands(
    roomId: string,
    entries: readonly HavocMultiplayerCommandEntry[],
  ): Promise<void> {
    if (entries.length === 0) return;
    const storedAtIso = new Date().toISOString();
    const rows = entries.map((entry) => {
      if (entry.command.roomId !== roomId) {
        throw new Error(
          `appendCommands: command ${String(entry.command.commandId)} does not belong to room ${roomId}`,
        );
      }
      return storedHavocMultiplayerCommandRowSchema.parse({
        saveSchemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
        roomId,
        ordinal: entry.ordinal,
        commandId: entry.command.commandId,
        actorParticipantId: entry.command.actorParticipantId,
        payload: entry.command.payload,
        storedAtIso,
      });
    });
    await appendRoomCommandRows(this.db.havocMultiplayerCommands, roomId, rows, parseCommandRow, {
      identityOf: (row) => row.commandId,
      matches: commandRowMatches,
      conflict: (kind, row) =>
        kind === 'identity'
          ? new Error(
              `appendCommands: conflicting command ${String(row.commandId)} in room ${roomId}`,
            )
          : new Error(
              `appendCommands: conflicting command at ordinal ${String(row.ordinal)} in room ${roomId}`,
            ),
    });
  }
  async loadCommands(roomId: string): Promise<HavocMultiplayerCommand[]> {
    const rows = await rowsWhereEqualsSorted(
      this.db.havocMultiplayerCommands,
      'roomId',
      roomId,
      'ordinal',
    );
    return rows.map((row) => {
      const parsed = parseCommandRow(row);
      return havocMultiplayerCommandSchema.parse({
        schemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
        commandId: parsed.commandId,
        roomId: parsed.roomId,
        actorParticipantId: parsed.actorParticipantId,
        payload: parsed.payload,
      });
    });
  }
  async saveResult(output: HavocMultiplayerGameOutput): Promise<void> {
    const validated = havocMultiplayerGameOutputSchema.parse(output);
    const key: [string, number] = [validated.roomId, validated.gameNumber];
    await putResultPreservingVerified({
      table: this.db.havocMultiplayerResults,
      key,
      parse: parseResultRow,
      build: (verified) =>
        storedHavocMultiplayerResultRowSchema.parse({
          ...validated,
          saveSchemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
          verified,
          storedAtIso: new Date().toISOString(),
        }),
    });
  }
  async loadResults(roomId: string): Promise<StoredHavocMultiplayerResultRow[]> {
    const rows = await rowsWhereEqualsSorted(
      this.db.havocMultiplayerResults,
      'roomId',
      roomId,
      'gameNumber',
    );
    return rows.map(parseResultRow);
  }
  async saveVerification(
    roomId: string,
    entries: readonly HavocMultiplayerVerificationReceipt[],
  ): Promise<void> {
    const verification = havocMultiplayerVerificationReceiptSchema.array().parse(entries);
    await this.db.transaction(
      'rw',
      [this.db.havocMultiplayerActive, this.db.havocMultiplayerResults],
      async () => {
        const priorRow = await this.db.havocMultiplayerActive.get(roomId);
        const prior = priorRow ? parseActive(priorRow) : null;
        await saveActiveVerification(
          this.db.havocMultiplayerActive,
          roomId,
          verification,
          parseActive,
        );
        const verifiedDigests = new Set(verification.map((entry) => entry.resultDigest));
        const series = prior?.snapshot.series ?? null;
        const candidates = new Set<number>();
        const receipts = [
          ...verification,
          ...(prior?.verification ?? []).filter(
            (entry) => !verifiedDigests.has(entry.resultDigest),
          ),
        ];
        for (const entry of receipts) {
          const gameNumber = receiptGameNumber(entry, series);
          if (gameNumber === null) {
            // A receipt that cannot be mapped still needs the digest scan so a
            // custom receipt id cannot leave a stale verified flag behind.
            for (const row of await rowsWhereEquals(
              this.db.havocMultiplayerResults,
              'roomId',
              roomId,
            )) {
              const parsedRow = parseResultRow(row);
              await putResultVerifiedFlagIfChanged(
                this.db.havocMultiplayerResults,
                [roomId, parsedRow.gameNumber],
                parseResultRow,
                (parsed) => verifiedDigests.has(parsed.resultDigest),
              );
            }
            return;
          }
          candidates.add(gameNumber);
        }
        for (const gameNumber of candidates) {
          await putResultVerifiedFlagIfChanged(
            this.db.havocMultiplayerResults,
            [roomId, gameNumber],
            parseResultRow,
            (parsed) => verifiedDigests.has(parsed.resultDigest),
          );
        }
      },
    );
  }
  async complete(recap: HavocMultiplayerCompletionRecap): Promise<void> {
    const validated = havocMultiplayerCompletionRecapSchema.parse(recap);
    const roomId = validated.roomId;
    const completedAtIso = new Date().toISOString();
    const completed: StoredHavocMultiplayerCompleted = storedHavocMultiplayerCompletedSchema.parse({
      ...validated,
      saveSchemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      completedAtIso,
    });
    const index = storedHavocMultiplayerHistoryIndexSchema.parse({
      saveSchemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      recordId: `hvm-${roomId}`,
      roomId,
      championParticipantId: validated.champion,
      wins: validated.series.wins[validated.champion],
      completedAtIso,
    });
    await this.db.transaction(
      'rw',
      [
        this.db.havocMultiplayerActive,
        this.db.havocMultiplayerCommands,
        this.db.havocMultiplayerCompleted,
        this.db.havocMultiplayerHistory,
        this.db.havocMultiplayerResults,
        this.db.profileBindings,
        this.db.profileGames,
        this.db.profiles,
        this.db.archivedProfiles,
      ],
      async () => {
        const bindingId = `havoc-multiplayer:${roomId}`;
        const binding = await this.db.profileBindings.get(bindingId);
        const participant = binding ? profileBindingSchema.parse(binding).participantId : undefined;
        if (participant) {
          const activeRow = await this.db.havocMultiplayerActive.get(roomId);
          const active = activeRow ? parseActive(activeRow) : null;
          const draft = active?.snapshot.draft;
          await recordSeriesCompletionProfile({
            profiles: new DexieProfileRepository(this.db),
            bindingId,
            participant,
            champion: validated.champion,
            seriesId: SERIES_ACHIEVEMENT_LABEL,
            games: validated.games,
            averageOriginalOverall: averageDraftOverall(
              draft?.status === 'complete' ? draft.picks : [],
              (pick) => pick.card.source.originalOverall,
            ),
            loadGame: async (game) => {
              const row = await this.db.havocMultiplayerResults.get([roomId, game.gameNumber]);
              const parsedRow = row ? parseResultRow(row) : undefined;
              const result = parsedRow?.result ?? null;
              const side = game.homeParticipantId === participant ? 'home' : 'away';
              return {
                players: result?.[side].participants ?? [],
                scores: verifiedScores(game, parsedRow),
              };
            },
          });
        }
        await this.db.havocMultiplayerCompleted.put(completed);
        await this.db.havocMultiplayerHistory.put(index);
        await this.db.havocMultiplayerActive.delete(roomId);
        await deleteWhereEquals(this.db.havocMultiplayerCommands, 'roomId', roomId);
      },
    );
  }
  async loadCompleted(roomId: string): Promise<StoredHavocMultiplayerCompleted | null> {
    return getParsedRecord(this.db.havocMultiplayerCompleted, roomId, parseCompleted);
  }
  async listHistory(): Promise<StoredHavocMultiplayerHistoryIndex[]> {
    return (await listCompletedHistory(this.db.havocMultiplayerHistory)).map(parseHistory);
  }
}

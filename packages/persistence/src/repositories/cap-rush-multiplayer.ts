import {
  CAP_RUSH_MULTIPLAYER_SAVE_SCHEMA_VERSION,
  CAP_RUSH_MULTIPLAYER_VERSION,
  canonicalJson,
  idSchema,
  type CapRushLeagueGame,
  type CapRushMultiplayerCommand,
  type CapRushMultiplayerCommandReceipt,
  type CapRushMultiplayerReport,
  type CapRushMultiplayerRoomSnapshot,
  type CapRushMultiplayerState,
} from '@hoop-rush/data-contracts';
import type { HoopRushDatabase } from './dexie.ts';
import {
  assertSaveSchemaVersion,
  commandRowsToAppend,
  deleteWhereEquals,
  listCompletedHistory,
  parseVersionedRecord,
  rowsWhereEqualsSorted,
  type ParseableSchema,
} from './support.ts';
import {
  storedCapRushMultiplayerActiveRowSchema,
  storedCapRushMultiplayerCommandRowSchema,
  storedCapRushMultiplayerCompletedRowSchema,
  storedCapRushMultiplayerGameRowSchema,
  storedCapRushMultiplayerHistoryRowSchema,
  type StoredCapRushMultiplayerActiveRow,
  type StoredCapRushMultiplayerCommandRow,
  type StoredCapRushMultiplayerHistoryRow,
} from '../schemas/cap-rush-multiplayer-record.ts';

export class CapRushMultiplayerLoadError extends Error {
  readonly code: 'unsupported' | 'malformed';
  constructor(code: 'unsupported' | 'malformed', message: string) {
    super(message);
    this.name = 'CapRushMultiplayerLoadError';
    this.code = code;
  }
}

export interface CapRushMultiplayerCheckpointInput {
  readonly snapshot: CapRushMultiplayerRoomSnapshot;
  readonly state: CapRushMultiplayerState;
  readonly commands: readonly CapRushMultiplayerCommand[];
  readonly receipts: readonly CapRushMultiplayerCommandReceipt[];
  readonly games: readonly CapRushLeagueGame[];
  readonly updatedAtIso: string;
}

function parseStored<T>(schema: ParseableSchema<T>, row: unknown): T {
  return parseVersionedRecord({
    schema,
    row,
    label: 'stored cap rush multiplayer row',
    expectedVersion: CAP_RUSH_MULTIPLAYER_SAVE_SCHEMA_VERSION,
    unsupported: (message) => new CapRushMultiplayerLoadError('unsupported', message),
    corrupt: (message) => new CapRushMultiplayerLoadError('malformed', message),
  });
}
export class DexieCapRushMultiplayerRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  async loadActive(roomId: string): Promise<StoredCapRushMultiplayerActiveRow | null> {
    const row: unknown = await this.db.capRushMultiplayerActive.get(idSchema.parse(roomId));
    if (row === undefined) return null;
    assertSaveSchemaVersion(
      row,
      CAP_RUSH_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      () =>
        new CapRushMultiplayerLoadError(
          'unsupported',
          'this cap rush multiplayer room was saved with another save schema',
        ),
    );
    const protocol = (
      row as { snapshot?: { settings?: { versionLocks?: { multiplayerVersion?: unknown } } } }
    ).snapshot?.settings?.versionLocks?.multiplayerVersion;
    if (typeof protocol === 'string' && protocol !== CAP_RUSH_MULTIPLAYER_VERSION)
      throw new CapRushMultiplayerLoadError(
        'unsupported',
        'This room uses the old Cap Rush multiplayer protocol. Leave the lobby and create a new Cap Rush match.',
      );
    return parseStored(storedCapRushMultiplayerActiveRowSchema, row);
  }

  async saveCheckpoint(input: CapRushMultiplayerCheckpointInput): Promise<void> {
    const sharedState = input.snapshot.state === input.state;
    const active = storedCapRushMultiplayerActiveRowSchema.parse({
      saveSchemaVersion: CAP_RUSH_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      roomId: input.snapshot.roomId,
      snapshot: sharedState ? { ...input.snapshot, state: null } : input.snapshot,
      state: input.state,
      commandCursor: input.snapshot.revision,
      updatedAtIso: input.updatedAtIso,
    });
    if (sharedState) active.snapshot.state = active.state;
    const commandRows = input.commands.map((command, index) =>
      storedCapRushMultiplayerCommandRowSchema.parse({
        saveSchemaVersion: CAP_RUSH_MULTIPLAYER_SAVE_SCHEMA_VERSION,
        roomId: input.snapshot.roomId,
        ordinal: command.ordinal,
        commandId: command.commandId,
        actorParticipantId: command.actorParticipantId,
        acceptedAtIso: command.acceptedAtIso,
        payload: command.payload,
        receipt:
          input.receipts[index] ??
          ({
            roomId: input.snapshot.roomId,
            commandId: command.commandId,
            ordinal: command.ordinal,
            accepted: true,
            rejectionCode: null,
            revision: input.snapshot.revision,
          } satisfies CapRushMultiplayerCommandReceipt),
        storedAtIso: input.updatedAtIso,
      }),
    );
    const gameRows = input.games.map((game) =>
      storedCapRushMultiplayerGameRowSchema.parse({
        saveSchemaVersion: CAP_RUSH_MULTIPLAYER_SAVE_SCHEMA_VERSION,
        roomId: input.snapshot.roomId,
        gameId: game.gameId,
        slot: game.slot,
        game,
        updatedAtIso: input.updatedAtIso,
      }),
    );
    await this.db.transaction(
      'rw',
      this.db.capRushMultiplayerActive,
      this.db.capRushMultiplayerCommands,
      this.db.capRushMultiplayerGames,
      async () => {
        const current = await this.db.capRushMultiplayerActive.get(active.roomId);
        if (!current || current.snapshot.revision <= active.snapshot.revision)
          await this.db.capRushMultiplayerActive.put(active);
        const existing = await this.db.capRushMultiplayerCommands
          .where('roomId')
          .equals(active.roomId)
          .toArray();
        const append = commandRowsToAppend<StoredCapRushMultiplayerCommandRow>({
          existing,
          incoming: commandRows,
          ordinalOf: (row) => row.ordinal,
          identityOf: (row) => row.commandId,
          matches: (stored, incoming) =>
            stored.ordinal === incoming.ordinal &&
            canonicalJson(stored.payload) === canonicalJson(incoming.payload),
          conflict: (kind, row) =>
            new Error(`cap rush multiplayer command ${kind} conflict at ${row.commandId}`),
        });
        if (append.length > 0) await this.db.capRushMultiplayerCommands.bulkPut(append);
        if (gameRows.length > 0) await this.db.capRushMultiplayerGames.bulkPut(gameRows);
      },
    );
  }

  async loadCommands(roomId: string, afterOrdinal = -1): Promise<CapRushMultiplayerCommand[]> {
    const rows = await rowsWhereEqualsSorted(
      this.db.capRushMultiplayerCommands,
      'roomId',
      roomId,
      'ordinal',
    );
    return rows
      .filter((row) => row.ordinal > afterOrdinal)
      .map((row) => parseStored(storedCapRushMultiplayerCommandRowSchema, row))
      .map((row) => ({
        schemaVersion: 1 as const,
        roomId: row.roomId,
        commandId: row.commandId,
        ordinal: row.ordinal,
        actorParticipantId: row.actorParticipantId,
        expectedRevision: Math.max(0, row.ordinal),
        acceptedAtIso: row.acceptedAtIso,
        payload: row.payload,
      }));
  }

  async complete(input: {
    readonly snapshot: CapRushMultiplayerRoomSnapshot;
    readonly report: CapRushMultiplayerReport;
    readonly completedAtIso: string;
  }): Promise<void> {
    const roomId = input.snapshot.roomId;
    const completed = storedCapRushMultiplayerCompletedRowSchema.parse({
      saveSchemaVersion: CAP_RUSH_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      roomId,
      report: input.report,
      snapshot: input.snapshot,
      completedAtIso: input.completedAtIso,
    });
    const history = storedCapRushMultiplayerHistoryRowSchema.parse({
      saveSchemaVersion: CAP_RUSH_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      recordId: `cap-rush-mp-${roomId}`,
      roomId,
      championTeamId: input.report.championTeamId,
      completedAtIso: input.completedAtIso,
    });
    await this.db.transaction(
      'rw',
      this.db.capRushMultiplayerActive,
      this.db.capRushMultiplayerCommands,
      this.db.capRushMultiplayerCompleted,
      this.db.capRushMultiplayerHistory,
      async () => {
        await this.db.capRushMultiplayerCompleted.put(completed);
        await this.db.capRushMultiplayerHistory.put(history);
        await this.db.capRushMultiplayerActive.delete(roomId);
        await deleteWhereEquals(this.db.capRushMultiplayerCommands, 'roomId', roomId);
      },
    );
  }

  async listHistory(): Promise<StoredCapRushMultiplayerHistoryRow[]> {
    const rows = await listCompletedHistory(this.db.capRushMultiplayerHistory);
    return rows.map((row) => parseStored(storedCapRushMultiplayerHistoryRowSchema, row));
  }
}

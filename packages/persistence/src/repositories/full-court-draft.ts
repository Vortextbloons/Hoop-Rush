import {
  FULL_COURT_DRAFT_SCHEMA_VERSION,
  FULL_COURT_PLAYOFFS_VERSION,
  FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
  type FullCourtCommand,
  type FullCourtCommandResult,
  type FullCourtDraftState,
  type Id,
} from '@hoop-rush/data-contracts';
import {
  fullCourtSalaryDollarsOf,
  fullCourtStateDigest,
  type FullCourtPurchasePhase,
} from '@hoop-rush/engine';
import {
  FULL_COURT_ACTIVE_RECORD_ID,
  fullCourtActiveRunRecordSchema,
  fullCourtDraftCommandRecordSchema,
  fullCourtDraftRecordSchema,
  type StoredFullCourtActive,
  type StoredFullCourtDraft,
} from '../schemas/full-court-draft-record.ts';
import {
  fullCourtPlayoffRecordSchema,
  type StoredFullCourtPlayoffs,
} from '../schemas/full-court-playoff-record.ts';
import {
  fullCourtSeasonCheckpointRecordSchema,
  type StoredFullCourtSeasonCheckpoint,
} from '../schemas/full-court-season-record.ts';
import type { HoopRushDatabase } from './dexie.ts';
import {
  classifyAdvance,
  SaveConflictError,
  SaveLoadError,
  SaveStaleError,
} from './save-envelope.ts';
import {
  assertSaveSchemaVersion,
  commandReceiptMatches,
  getParsedRecord,
  parseRecord,
  type ParseableSchema,
} from './support.ts';

function invalidDraftSave(message: string): SaveLoadError {
  return new SaveLoadError('corrupt', [message], message);
}

function parseDraftRecord<T>(schema: ParseableSchema<T>, row: unknown): T {
  assertSaveSchemaVersion(row, FULL_COURT_DRAFT_SCHEMA_VERSION, invalidDraftSave);
  return parseRecord(schema, row, 'Invalid Full Court save', invalidDraftSave);
}

function validateDraftState(row: StoredFullCourtDraft): StoredFullCourtDraft {
  for (const pick of row.state.picks) {
    if (pick.salaryDollars !== fullCourtSalaryDollarsOf(pick.player)) {
      throw new SaveLoadError(
        'corrupt',
        ['roster salary differs from the salary curve'],
        'Invalid Full Court save: roster salary differs from the salary curve',
      );
    }
  }
  if (row.stateDigest !== fullCourtStateDigest(row.state)) {
    throw new SaveLoadError(
      'corrupt',
      ['draft digest differs from its state'],
      'Invalid Full Court save: draft digest differs from its state',
    );
  }
  return row;
}

function parseSeasonCheckpointRecord(row: unknown): StoredFullCourtSeasonCheckpoint {
  const invalid = (message: string) =>
    new SaveLoadError('corrupt', [message], `Invalid Full Court season save: ${message}`);
  assertSaveSchemaVersion(row, FULL_COURT_SEASON_SAVE_SCHEMA_VERSION, invalid);
  return parseRecord(fullCourtSeasonCheckpointRecordSchema, row, 'checkpoint', invalid);
}

function parsePlayoffRecord(row: unknown): StoredFullCourtPlayoffs {
  const invalid = (message: string) =>
    new SaveLoadError('corrupt', [message], `Invalid Full Court playoff save: ${message}`);
  assertSaveSchemaVersion(row, FULL_COURT_PLAYOFFS_VERSION, invalid);
  return parseRecord(fullCourtPlayoffRecordSchema, row, 'checkpoint', invalid);
}

/**
 * Optional durable checks the repository runs inside its own write transaction,
 * so a purchase cannot slip past a phase change committed by another tab.
 */
export interface FullCourtDraftCommitOptions {
  /**
   * Re-checks a purchase against the durable phase. Returning a rejection keeps
   * the draft, War Chest, and command log untouched.
   */
  readonly guard?: (phase: FullCourtPurchasePhase) => FullCourtCommandResult | null;
}

export class DexieFullCourtDraftRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  private getDraftRecord(runId: string): Promise<StoredFullCourtDraft | null> {
    return getParsedRecord(this.db.fullCourtDrafts, runId, (value) =>
      validateDraftState(parseDraftRecord(fullCourtDraftRecordSchema, value)),
    );
  }

  async load(runId: string): Promise<FullCourtDraftState | null> {
    const row = await this.getDraftRecord(runId);
    return row?.state ?? null;
  }

  async loadActiveRunId(): Promise<string | null> {
    const row = await getParsedRecord(
      this.db.fullCourtActive,
      FULL_COURT_ACTIVE_RECORD_ID,
      (value) =>
        parseRecord<StoredFullCourtActive>(
          fullCourtActiveRunRecordSchema,
          value,
          'Invalid Full Court active run save',
          (message) => new SaveLoadError('corrupt', [message], message),
        ),
    );
    return row?.runId ?? null;
  }

  async saveActiveRunId(runId: string): Promise<void> {
    await this.db.fullCourtActive.put(
      fullCourtActiveRunRecordSchema.parse({
        recordId: FULL_COURT_ACTIVE_RECORD_ID,
        runId,
        updatedAtIso: new Date().toISOString(),
      }),
    );
  }

  async clearActiveRunId(): Promise<void> {
    await this.db.fullCourtActive.delete(FULL_COURT_ACTIVE_RECORD_ID);
  }

  async getReceipt(command: FullCourtCommand): Promise<FullCourtCommandResult | null> {
    const row = await getParsedRecord(
      this.db.fullCourtDraftCommands,
      [command.runId, command.commandId],
      (value) => parseDraftRecord(fullCourtDraftCommandRecordSchema, value),
    );
    if (row === null) return null;
    if (!commandReceiptMatches(row.command, command)) {
      throw new SaveConflictError(
        `Full Court command ${command.commandId} was reused with a different payload`,
      );
    }
    return row.result;
  }

  /**
   * Reads the durable season phase inside the purchase transaction. The season
   * checkpoint, its score rows, and the playoff checkpoint are locked by that
   * transaction, so a concurrent opener commit is either fully visible here or
   * waits until the purchase commits.
   */
  private async purchasePhase(runId: Id): Promise<FullCourtPurchasePhase> {
    const [checkpointRow, playoffRow, scoreKeys] = await Promise.all([
      this.db.fullCourtSeasonCheckpoints.get(runId),
      this.db.fullCourtPlayoffs.get(runId),
      this.db.fullCourtSeasonScores.where('runId').equals(runId).primaryKeys(),
    ]);
    const checkpoint =
      checkpointRow === undefined ? null : parseSeasonCheckpointRecord(checkpointRow);
    const playoffs = playoffRow === undefined ? null : parsePlayoffRecord(playoffRow);
    const playedGameIds = new Set(scoreKeys.map(([, gameId]) => gameId));
    for (const game of playoffs?.checkpoint.games ?? []) playedGameIds.add(game.gameId);
    return {
      completedThroughSlot: checkpoint?.checkpoint.completedThroughSlot ?? null,
      postseasonStarted: playoffs !== null,
      playedGameIds,
    };
  }

  async commit(
    command: FullCourtCommand,
    state: FullCourtDraftState,
    result: FullCourtCommandResult,
    options?: FullCourtDraftCommitOptions,
  ): Promise<FullCourtCommandResult> {
    const { fullCourtDrafts, fullCourtDraftCommands, fullCourtActive } = this.db;
    const guard = options?.guard;
    return this.db.transaction(
      'rw',
      guard === undefined
        ? [fullCourtDrafts, fullCourtDraftCommands, fullCourtActive]
        : [
            fullCourtDrafts,
            fullCourtDraftCommands,
            fullCourtActive,
            this.db.fullCourtSeasonCheckpoints,
            this.db.fullCourtSeasonScores,
            this.db.fullCourtPlayoffs,
          ],
      async () => {
        const previous = await this.getDraftRecord(command.runId);
        const stored = await getParsedRecord(
          fullCourtDraftCommands,
          [command.runId, command.commandId],
          (value) => parseDraftRecord(fullCourtDraftCommandRecordSchema, value),
        );
        const decision = classifyAdvance({
          stored,
          incoming: command,
          expectedHead: command.command === 'create-full-court-draft' ? 0 : result.revisionBefore,
          currentHead: previous?.state.revision ?? 0,
          payloadOf: (row) => row.command,
          incomingPayloadOf: (incoming) => incoming,
          resultOf: (row) => row.result,
        });
        if (decision.kind === 'replayed') return decision.result;
        if (decision.kind === 'conflict') {
          throw new SaveConflictError(
            `Full Court command ${command.commandId} was reused with a different payload`,
          );
        }
        if (decision.kind === 'stale') {
          throw new SaveStaleError('Full Court draft changed before the command could be saved', {
            expected: decision.expectedHead,
            actual: decision.currentHead,
          });
        }
        if (command.command === 'create-full-court-draft') {
          if (previous !== null) {
            throw new SaveStaleError('Full Court draft changed before the command could be saved', {
              expected: 0,
              actual: previous.state.revision,
            });
          }
        } else if (previous === null) {
          throw new SaveStaleError('Full Court draft changed before the command could be saved', {
            expected: result.revisionBefore,
            actual: null,
          });
        }
        if (guard !== undefined && result.status === 'accepted') {
          const blocked = guard(await this.purchasePhase(command.runId));
          if (blocked !== null) return blocked;
        }
        const next = validateDraftState(
          fullCourtDraftRecordSchema.parse({
            saveSchemaVersion: FULL_COURT_DRAFT_SCHEMA_VERSION,
            runId: command.runId,
            state,
            stateDigest: result.stateDigest,
          }),
        );
        const row = fullCourtDraftCommandRecordSchema.parse({
          saveSchemaVersion: FULL_COURT_DRAFT_SCHEMA_VERSION,
          runId: command.runId,
          commandId: command.commandId,
          command,
          result,
        });
        if (result.revisionAfter !== next.state.revision) {
          throw new SaveLoadError(
            'corrupt',
            ['receipt does not match the committed draft'],
            'Full Court receipt does not match the committed draft',
          );
        }
        if (result.status === 'accepted') {
          await fullCourtDrafts.put(next);
          await fullCourtActive.put(
            fullCourtActiveRunRecordSchema.parse({
              recordId: FULL_COURT_ACTIVE_RECORD_ID,
              runId: command.runId,
              updatedAtIso: new Date().toISOString(),
            }),
          );
        } else if (previous?.stateDigest !== next.stateDigest) {
          throw new SaveLoadError(
            'corrupt',
            ['rejection must leave the draft unchanged'],
            'Full Court rejection must leave the draft unchanged',
          );
        }
        await fullCourtDraftCommands.add(row);
        return row.result;
      },
    );
  }
}

import {
  HOT_SEAT_STATE_SCHEMA_VERSION,
  hotSeatScenarioIdSchema,
  hotSeatStateSchema,
  type HotSeatScenarioId,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  HOT_SEAT_ACTIVE_RECORD_ID,
  hotSeatActiveRecordSchema,
  hotSeatScenarioRecordSchema,
  type HotSeatBestRecord,
  type HotSeatFinalRecord,
  type StoredHotSeatActive,
  type StoredHotSeatScenarioRecord,
} from '../schemas/hot-seat-record.ts';
import type { HoopRushDatabase } from './dexie.ts';
import { SaveConflictError, SaveLoadError, SaveStaleError } from './save-envelope.ts';
import {
  assertSaveSchemaVersion,
  canonicalEquals,
  getParsedRecord,
  parseRecord,
} from './support.ts';

/** Domain view of a stored scenario record (the storage envelope is stripped). */
export interface HotSeatScenarioRecordView {
  readonly scenarioId: HotSeatScenarioId;
  readonly best: HotSeatBestRecord | null;
  readonly final: HotSeatFinalRecord | null;
  readonly updatedAtIso: string;
}

function corruptSave(message: string): SaveLoadError {
  return new SaveLoadError('corrupt', [message], `Invalid Hot Seat save: ${message}`);
}

function unsupportedSave(message: string): SaveLoadError {
  return new SaveLoadError('unsupported', [message], `Invalid Hot Seat save: ${message}`);
}

function scenarioIdOf(state: HotSeatState): HotSeatScenarioId | null {
  const parsed = hotSeatScenarioIdSchema.safeParse(state.header.scenarioId);
  return parsed.success ? parsed.data : null;
}

function viewOf(record: StoredHotSeatScenarioRecord): HotSeatScenarioRecordView {
  return {
    scenarioId: record.scenarioId,
    best: record.best,
    final: record.final,
    updatedAtIso: record.updatedAtIso,
  };
}

/**
 * Single-active-save repository for Hot Seat (Dexie v35).
 *
 * The active run lives in one `hotSeatActive` row keyed `active`, so there is
 * structurally one save. `saveRun` is a compare-and-swap on revision: the
 * stored revision must equal `expectedRevision` and the incoming state must
 * be exactly one revision ahead, which makes stale or double writes fail
 * instead of silently overwriting a newer save. Every write commits the
 * active state and any frozen-outcome capture in one transaction, so a
 * command is durable before the application session adopts it in memory.
 * Scenario best/final records are never cleared with the active save.
 */
export class DexieHotSeatRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  private parseActiveRecord(row: unknown): StoredHotSeatActive {
    assertSaveSchemaVersion(row, HOT_SEAT_STATE_SCHEMA_VERSION, unsupportedSave);
    return parseRecord(hotSeatActiveRecordSchema, row, 'hot seat active run', corruptSave);
  }

  private parseScenarioRecord(row: unknown): StoredHotSeatScenarioRecord {
    assertSaveSchemaVersion(row, HOT_SEAT_STATE_SCHEMA_VERSION, unsupportedSave);
    return parseRecord(hotSeatScenarioRecordSchema, row, 'hot seat scenario record', corruptSave);
  }

  private recordForState(state: HotSeatState): StoredHotSeatActive {
    const validated = hotSeatStateSchema.parse(state);
    return hotSeatActiveRecordSchema.parse({
      saveSchemaVersion: HOT_SEAT_STATE_SCHEMA_VERSION,
      recordId: HOT_SEAT_ACTIVE_RECORD_ID,
      runId: validated.runId,
      updatedAtIso: validated.updatedAtIso,
      state: validated,
    });
  }

  /**
   * Fold a frozen outcome into the per-scenario record inside the caller's
   * transaction. Must be called from within a `hotSeatScenarioRecords`
   * transaction. An unchanged capture (ungraded continued play re-saving the
   * same frozen outcome) writes nothing.
   */
  private async captureFrozenOutcome(state: HotSeatState): Promise<void> {
    const scenarioId = scenarioIdOf(state);
    const frozenOutcome = state.frozenOutcome;
    if (scenarioId === null || frozenOutcome === null) return;
    const row = await this.db.hotSeatScenarioRecords.get(scenarioId);
    const existing = row === undefined ? null : this.parseScenarioRecord(row);

    const score = frozenOutcome.reportCard.score;
    const existingBest = existing?.best ?? null;
    const best: HotSeatBestRecord =
      existingBest !== null && existingBest.score >= score
        ? existingBest
        : {
            grade: frozenOutcome.reportCard.grade,
            score,
            runId: state.runId,
            frozenOutcome,
          };
    const existingFinal = existing?.final ?? null;
    const final: HotSeatFinalRecord =
      existingFinal !== null &&
      existingFinal.runId === state.runId &&
      canonicalEquals(existingFinal.frozenOutcome, frozenOutcome)
        ? existingFinal
        : { runId: state.runId, frozenOutcome, capturedAtIso: state.updatedAtIso };

    if (
      existing !== null &&
      canonicalEquals(existing.best, best) &&
      canonicalEquals(existing.final, final)
    ) {
      return;
    }
    await this.db.hotSeatScenarioRecords.put(
      hotSeatScenarioRecordSchema.parse({
        saveSchemaVersion: HOT_SEAT_STATE_SCHEMA_VERSION,
        scenarioId,
        best,
        final,
        updatedAtIso: state.updatedAtIso,
      }),
    );
  }

  async loadActiveRun(): Promise<HotSeatState | null> {
    const record = await getParsedRecord(this.db.hotSeatActive, HOT_SEAT_ACTIVE_RECORD_ID, (row) =>
      this.parseActiveRecord(row),
    );
    return record?.state ?? null;
  }

  async saveNewRun(state: HotSeatState): Promise<void> {
    const record = this.recordForState(state);
    await this.db.transaction(
      'rw',
      [this.db.hotSeatActive, this.db.hotSeatScenarioRecords],
      async () => {
        const existing = await this.db.hotSeatActive.get(HOT_SEAT_ACTIVE_RECORD_ID);
        if (existing !== undefined) {
          // Parse first so a corrupt row reports as corrupt/unsupported rather
          // than as a plain conflict the UI would offer to replace blindly.
          this.parseActiveRecord(existing);
          throw new SaveConflictError('an active hot seat run already exists');
        }
        await this.db.hotSeatActive.put(record);
        await this.captureFrozenOutcome(record.state);
      },
    );
  }

  async saveRun(state: HotSeatState, expectedRevision: number): Promise<void> {
    const record = this.recordForState(state);
    if (record.state.revision !== expectedRevision + 1) {
      throw new SaveConflictError(
        `hot seat save must advance revision ${String(expectedRevision)} by exactly one (got ${String(record.state.revision)})`,
      );
    }
    await this.db.transaction(
      'rw',
      [this.db.hotSeatActive, this.db.hotSeatScenarioRecords],
      async () => {
        const row = await this.db.hotSeatActive.get(HOT_SEAT_ACTIVE_RECORD_ID);
        if (row === undefined) {
          throw new SaveConflictError('no active hot seat run to advance');
        }
        const existing = this.parseActiveRecord(row);
        if (existing.runId !== record.runId) {
          throw new SaveConflictError(
            `hot seat save run ${record.runId} does not match the active run ${existing.runId}`,
          );
        }
        if (existing.state.revision !== expectedRevision) {
          throw new SaveStaleError(
            `hot seat save is stale: expected revision ${String(expectedRevision)}, stored ${String(existing.state.revision)}`,
            { expected: expectedRevision, actual: existing.state.revision },
          );
        }
        await this.db.hotSeatActive.put(record);
        await this.captureFrozenOutcome(record.state);
      },
    );
  }

  /** Explicitly replace whatever run is active (the session gates this behind an opt-in). */
  async replaceActiveRun(state: HotSeatState): Promise<void> {
    const record = this.recordForState(state);
    await this.db.transaction(
      'rw',
      [this.db.hotSeatActive, this.db.hotSeatScenarioRecords],
      async () => {
        await this.db.hotSeatActive.put(record);
        await this.captureFrozenOutcome(record.state);
      },
    );
  }

  /** Discards the active run only; per-scenario best/final records survive. */
  async clearActiveRun(): Promise<void> {
    await this.db.hotSeatActive.delete(HOT_SEAT_ACTIVE_RECORD_ID);
  }

  async loadScenarioRecord(
    scenarioId: HotSeatScenarioId,
  ): Promise<HotSeatScenarioRecordView | null> {
    const record = await getParsedRecord(this.db.hotSeatScenarioRecords, scenarioId, (row) =>
      this.parseScenarioRecord(row),
    );
    return record === null ? null : viewOf(record);
  }

  async listScenarioRecords(): Promise<HotSeatScenarioRecordView[]> {
    const rows = await this.db.hotSeatScenarioRecords.orderBy('scenarioId').toArray();
    return rows.map((row) => viewOf(this.parseScenarioRecord(row)));
  }
}

export function createHotSeatRepository(db: HoopRushDatabase): DexieHotSeatRepository {
  return new DexieHotSeatRepository(db);
}

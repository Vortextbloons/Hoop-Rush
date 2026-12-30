import {
  HOT_SEAT_STATE_SCHEMA_VERSION,
  MYNBA_RUN_VARIANTS,
  hotSeatScenarioIdSchema,
  hotSeatStateSchema,
  myNbaRunVariantSchema,
  type FranchiseId,
  type HotSeatScenarioId,
  type HotSeatState,
  type MyNbaRunVariant,
  type SeasonKey,
} from '@hoop-rush/data-contracts';
import {
  HOT_SEAT_ACTIVE_RECORD_ID,
  HOT_SEAT_DEFAULT_SLOT_NAME,
  hotSeatActiveRecordSchema,
  hotSeatRunRecordSchema,
  hotSeatScenarioRecordSchema,
  hotSeatSlotNameSchema,
  hotSeatSlotSummaryRecordSchema,
  type HotSeatBestRecord,
  type HotSeatFinalRecord,
  type StoredHotSeatActive,
  type StoredHotSeatRun,
  type StoredHotSeatScenarioRecord,
  type StoredHotSeatSlotSummary,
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

export const HOT_SEAT_RUN_KINDS = MYNBA_RUN_VARIANTS;
export type HotSeatRunKind = MyNbaRunVariant;

/**
 * Save-manager view of one run slot. Structurally identical to the
 * application's `MyNbaSaveSummary`; persistence keeps its own copy so the
 * package dependency direction stays one-way.
 */
export interface HotSeatSaveSummary {
  readonly runId: string;
  readonly name: string;
  readonly updatedAtIso: string;
  readonly seasonKey: SeasonKey;
  readonly userTeamId: FranchiseId;
  readonly scenarioId?: string;
  readonly kind: HotSeatRunKind;
  readonly isActive: boolean;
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

function runKindOf(state: HotSeatState): HotSeatRunKind {
  const parsed = myNbaRunVariantSchema.safeParse(
    (state as { variant?: unknown }).variant,
  );
  return parsed.success ? parsed.data : 'hot-seat';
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
 * Named-slot repository for Hot Seat / MyNBA (Dexie v36).
 *
 * Full validated `HotSeatState` saves live per run in `hotSeatRuns` keyed by
 * `runId`. `hotSeatSlotSummaries` holds lightweight save-manager metadata for
 * each slot so `listSlots` never loads or parses full saves and one corrupt
 * slot cannot hide healthy ones. `hotSeatActive` is a durable pointer to the
 * active run. `saveRun` is a compare-and-swap on revision against the active
 * slot: the stored revision must equal `expectedRevision` and the incoming
 * state must be exactly one revision ahead, so stale or double writes
 * (including another tab's) fail instead of overwriting a newer save. Every
 * write commits the slot, summary, pointer, and frozen-outcome capture in one
 * transaction. Scenario best/final records are global and are never cleared
 * by selecting, renaming, replacing, or deleting a run slot.
 */
export class DexieHotSeatRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  private parseRunRecord(row: unknown, expectedRunId?: string): StoredHotSeatRun {
    assertSaveSchemaVersion(row, HOT_SEAT_STATE_SCHEMA_VERSION, unsupportedSave);
    const record = parseRecord(hotSeatRunRecordSchema, row, 'hot seat run', corruptSave);
    if (expectedRunId !== undefined && record.runId !== expectedRunId) {
      throw corruptSave('hot seat run key mismatch');
    }
    return record;
  }

  private parseSummaryRecord(row: unknown, expectedRunId?: string): StoredHotSeatSlotSummary {
    assertSaveSchemaVersion(row, HOT_SEAT_STATE_SCHEMA_VERSION, unsupportedSave);
    const record = parseRecord(
      hotSeatSlotSummaryRecordSchema,
      row,
      'hot seat slot summary',
      corruptSave,
    );
    if (expectedRunId !== undefined && record.runId !== expectedRunId) {
      throw corruptSave('hot seat slot summary key mismatch');
    }
    return record;
  }

  private parseActiveRecord(row: unknown): StoredHotSeatActive {
    assertSaveSchemaVersion(row, HOT_SEAT_STATE_SCHEMA_VERSION, unsupportedSave);
    return parseRecord(hotSeatActiveRecordSchema, row, 'hot seat active pointer', corruptSave);
  }

  private parseScenarioRecord(row: unknown): StoredHotSeatScenarioRecord {
    assertSaveSchemaVersion(row, HOT_SEAT_STATE_SCHEMA_VERSION, unsupportedSave);
    return parseRecord(hotSeatScenarioRecordSchema, row, 'hot seat scenario record', corruptSave);
  }

  private recordsForState(
    state: HotSeatState,
    name: string,
  ): { readonly run: StoredHotSeatRun; readonly summary: StoredHotSeatSlotSummary } {
    const validatedState = hotSeatStateSchema.parse(state);
    const run = hotSeatRunRecordSchema.parse({
      saveSchemaVersion: HOT_SEAT_STATE_SCHEMA_VERSION,
      runId: validatedState.runId,
      updatedAtIso: validatedState.updatedAtIso,
      state: validatedState,
    });
    const scenarioId = validatedState.header.scenarioId;
    const summary = hotSeatSlotSummaryRecordSchema.parse({
      saveSchemaVersion: HOT_SEAT_STATE_SCHEMA_VERSION,
      runId: validatedState.runId,
      name,
      updatedAtIso: validatedState.updatedAtIso,
      seasonKey: validatedState.seasonKey,
      userTeamId: validatedState.userTeamId,
      ...(scenarioId === undefined ? {} : { scenarioId }),
      kind: runKindOf(validatedState),
    });
    return { run, summary };
  }

  private pointerForRun(runId: string): StoredHotSeatActive {
    return hotSeatActiveRecordSchema.parse({
      saveSchemaVersion: HOT_SEAT_STATE_SCHEMA_VERSION,
      recordId: HOT_SEAT_ACTIVE_RECORD_ID,
      runId,
    });
  }

  private summaryView(
    record: StoredHotSeatSlotSummary,
    activeRunId: string | null,
  ): HotSeatSaveSummary {
    return {
      runId: record.runId,
      name: record.name,
      updatedAtIso: record.updatedAtIso,
      seasonKey: record.seasonKey,
      userTeamId: record.userTeamId,
      ...(record.scenarioId === undefined ? {} : { scenarioId: record.scenarioId }),
      kind: record.kind,
      isActive: record.runId === activeRunId,
    };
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
    return this.db.transaction(
      'r',
      [this.db.hotSeatRuns, this.db.hotSeatActive],
      async () => {
        const pointerRow = await this.db.hotSeatActive.get(HOT_SEAT_ACTIVE_RECORD_ID);
        if (pointerRow === undefined) return null;
        const pointer = this.parseActiveRecord(pointerRow);
        const runRow = await this.db.hotSeatRuns.get(pointer.runId);
        if (runRow === undefined) {
          throw corruptSave(`active hot seat pointer references missing run ${pointer.runId}`);
        }
        return this.parseRunRecord(runRow, pointer.runId).state;
      },
    );
  }

  async loadRun(runId: string): Promise<HotSeatState | null> {
    const record = await getParsedRecord(this.db.hotSeatRuns, runId, (row) =>
      this.parseRunRecord(row, runId),
    );
    return record?.state ?? null;
  }

  /**
   * Lists save-manager summaries from lightweight metadata only. A corrupt
   * full save or a corrupt summary row is isolated: healthy slots remain
   * listed and accessible, and nothing is rewritten or deleted on read.
   */
  async listSlots(): Promise<HotSeatSaveSummary[]> {
    return this.db.transaction(
      'r',
      [this.db.hotSeatSlotSummaries, this.db.hotSeatActive],
      async () => {
        let activeRunId: string | null = null;
        const pointerRow = await this.db.hotSeatActive.get(HOT_SEAT_ACTIVE_RECORD_ID);
        if (pointerRow !== undefined) {
          try {
            activeRunId = this.parseActiveRecord(pointerRow).runId;
          } catch {
            activeRunId = null;
          }
        }
        const rows = await this.db.hotSeatSlotSummaries
          .orderBy('updatedAtIso')
          .reverse()
          .toArray();
        const summaries: HotSeatSaveSummary[] = [];
        for (const row of rows) {
          try {
            summaries.push(this.summaryView(this.parseSummaryRecord(row), activeRunId));
          } catch {
            // Skip only the unreadable summary row; healthy slots stay visible.
          }
        }
        return summaries;
      },
    );
  }

  /**
   * Creates a named run slot and activates it without replacing any existing
   * slot. Fails with `SaveConflictError` when the run id already exists.
   */
  async createSlot(state: HotSeatState, name: string): Promise<void> {
    const { run, summary } = this.recordsForState(state, name);
    await this.db.transaction(
      'rw',
      [
        this.db.hotSeatRuns,
        this.db.hotSeatSlotSummaries,
        this.db.hotSeatActive,
        this.db.hotSeatScenarioRecords,
      ],
      async () => {
        const existingRun = await this.db.hotSeatRuns.get(run.runId);
        if (existingRun !== undefined) {
          this.parseRunRecord(existingRun, run.runId);
          throw new SaveConflictError(`a hot seat save with run ${run.runId} already exists`);
        }
        const existingSummary = await this.db.hotSeatSlotSummaries.get(run.runId);
        if (existingSummary !== undefined) {
          this.parseSummaryRecord(existingSummary, run.runId);
          throw new SaveConflictError(`a hot seat save with run ${run.runId} already exists`);
        }
        await this.db.hotSeatRuns.put(run);
        await this.db.hotSeatSlotSummaries.put(summary);
        await this.db.hotSeatActive.put(this.pointerForRun(run.runId));
        await this.captureFrozenOutcome(run.state);
      },
    );
  }

  async saveNewRun(state: HotSeatState): Promise<void> {
    const { run, summary } = this.recordsForState(state, HOT_SEAT_DEFAULT_SLOT_NAME);
    await this.db.transaction(
      'rw',
      [
        this.db.hotSeatRuns,
        this.db.hotSeatSlotSummaries,
        this.db.hotSeatActive,
        this.db.hotSeatScenarioRecords,
      ],
      async () => {
        const existing = await this.db.hotSeatActive.get(HOT_SEAT_ACTIVE_RECORD_ID);
        if (existing !== undefined) {
          // Parse first so a corrupt row reports as corrupt/unsupported rather
          // than as a plain conflict the UI would offer to replace blindly.
          this.parseActiveRecord(existing);
          throw new SaveConflictError('an active hot seat run already exists');
        }
        const existingRun = await this.db.hotSeatRuns.get(run.runId);
        if (existingRun !== undefined) {
          this.parseRunRecord(existingRun, run.runId);
          throw new SaveConflictError(`a hot seat save with run ${run.runId} already exists`);
        }
        const existingSummary = await this.db.hotSeatSlotSummaries.get(run.runId);
        if (existingSummary !== undefined) {
          this.parseSummaryRecord(existingSummary, run.runId);
          throw new SaveConflictError(`a hot seat save with run ${run.runId} already exists`);
        }
        await this.db.hotSeatRuns.put(run);
        await this.db.hotSeatSlotSummaries.put(summary);
        await this.db.hotSeatActive.put(this.pointerForRun(run.runId));
        await this.captureFrozenOutcome(run.state);
      },
    );
  }

  async saveRun(state: HotSeatState, expectedRevision: number): Promise<void> {
    const validated = hotSeatStateSchema.parse(state);
    if (validated.revision !== expectedRevision + 1) {
      throw new SaveConflictError(
        `hot seat save must advance revision ${String(expectedRevision)} by exactly one (got ${String(validated.revision)})`,
      );
    }
    await this.db.transaction(
      'rw',
      [
        this.db.hotSeatRuns,
        this.db.hotSeatSlotSummaries,
        this.db.hotSeatActive,
        this.db.hotSeatScenarioRecords,
      ],
      async () => {
        const pointerRow = await this.db.hotSeatActive.get(HOT_SEAT_ACTIVE_RECORD_ID);
        if (pointerRow === undefined) {
          throw new SaveConflictError('no active hot seat run to advance');
        }
        const pointer = this.parseActiveRecord(pointerRow);
        if (pointer.runId !== validated.runId) {
          throw new SaveConflictError(
            `hot seat save run ${validated.runId} does not match the active run ${pointer.runId}`,
          );
        }
        const runRow = await this.db.hotSeatRuns.get(validated.runId);
        if (runRow === undefined) {
          throw corruptSave(`active hot seat pointer references missing run ${pointer.runId}`);
        }
        const existing = this.parseRunRecord(runRow, validated.runId);
        if (existing.state.revision !== expectedRevision) {
          throw new SaveStaleError(
            `hot seat save is stale: expected revision ${String(expectedRevision)}, stored ${String(existing.state.revision)}`,
            { expected: expectedRevision, actual: existing.state.revision },
          );
        }
        const summaryRow = await this.db.hotSeatSlotSummaries.get(validated.runId);
        if (summaryRow === undefined) {
          throw corruptSave(`hot seat slot ${validated.runId} summary is missing`);
        }
        const existingSummary = this.parseSummaryRecord(summaryRow, validated.runId);
        const { run, summary } = this.recordsForState(validated, existingSummary.name);
        await this.db.hotSeatRuns.put(run);
        await this.db.hotSeatSlotSummaries.put(summary);
        await this.captureFrozenOutcome(run.state);
      },
    );
  }

  /** Explicitly replaces whatever run is active (the session gates this behind an opt-in). */
  async replaceActiveRun(state: HotSeatState): Promise<void> {
    const validated = hotSeatStateSchema.parse(state);
    await this.db.transaction(
      'rw',
      [
        this.db.hotSeatRuns,
        this.db.hotSeatSlotSummaries,
        this.db.hotSeatActive,
        this.db.hotSeatScenarioRecords,
      ],
      async () => {
        let name: string = HOT_SEAT_DEFAULT_SLOT_NAME;
        let previousRunId: string | null = null;
        const pointerRow = await this.db.hotSeatActive.get(HOT_SEAT_ACTIVE_RECORD_ID);
        if (pointerRow !== undefined) {
          const pointer = this.parseActiveRecord(pointerRow);
          previousRunId = pointer.runId;
          const activeRow = await this.db.hotSeatRuns.get(pointer.runId);
          if (activeRow === undefined) {
            throw corruptSave(`active hot seat pointer references missing run ${pointer.runId}`);
          }
          this.parseRunRecord(activeRow, pointer.runId);
          const activeSummaryRow = await this.db.hotSeatSlotSummaries.get(pointer.runId);
          if (activeSummaryRow === undefined) {
            throw corruptSave(`hot seat slot ${pointer.runId} summary is missing`);
          }
          name = this.parseSummaryRecord(activeSummaryRow, pointer.runId).name;
        }
        if (previousRunId !== validated.runId) {
          const collisionRow = await this.db.hotSeatRuns.get(validated.runId);
          if (collisionRow !== undefined) {
            this.parseRunRecord(collisionRow, validated.runId);
            throw new SaveConflictError(`a hot seat save with run ${validated.runId} already exists`);
          }
          const collisionSummary = await this.db.hotSeatSlotSummaries.get(validated.runId);
          if (collisionSummary !== undefined) {
            this.parseSummaryRecord(collisionSummary, validated.runId);
            throw new SaveConflictError(`a hot seat save with run ${validated.runId} already exists`);
          }
        }
        if (previousRunId !== null && previousRunId !== validated.runId) {
          await this.db.hotSeatRuns.delete(previousRunId);
          await this.db.hotSeatSlotSummaries.delete(previousRunId);
        }
        const { run, summary } = this.recordsForState(validated, name);
        await this.db.hotSeatRuns.put(run);
        await this.db.hotSeatSlotSummaries.put(summary);
        await this.db.hotSeatActive.put(this.pointerForRun(run.runId));
        await this.captureFrozenOutcome(run.state);
      },
    );
  }

  /**
   * Moves the durable active pointer to an existing healthy slot. A corrupt
   * current active slot or pointer never blocks switching to a healthy save.
   */
  async selectSlot(runId: string): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.hotSeatRuns, this.db.hotSeatSlotSummaries, this.db.hotSeatActive],
      async () => {
        const runRow = await this.db.hotSeatRuns.get(runId);
        if (runRow === undefined) {
          throw new SaveConflictError(`hot seat save ${runId} does not exist`);
        }
        this.parseRunRecord(runRow, runId);
        const summaryRow = await this.db.hotSeatSlotSummaries.get(runId);
        if (summaryRow === undefined) {
          throw corruptSave(`hot seat slot ${runId} summary is missing`);
        }
        this.parseSummaryRecord(summaryRow, runId);
        await this.db.hotSeatActive.put(this.pointerForRun(runId));
      },
    );
  }

  async renameSlot(runId: string, name: string): Promise<void> {
    const validatedName = hotSeatSlotNameSchema.parse(name);
    await this.db.transaction('rw', [this.db.hotSeatSlotSummaries], async () => {
      const summaryRow = await this.db.hotSeatSlotSummaries.get(runId);
      if (summaryRow === undefined) {
        throw new SaveConflictError(`hot seat save ${runId} does not exist`);
      }
      const summary = this.parseSummaryRecord(summaryRow, runId);
      await this.db.hotSeatSlotSummaries.put({ ...summary, name: validatedName });
    });
  }

  /**
   * Deletes one slot and clears the active pointer only when it points at that
   * run, all in one transaction. Scenario best/final records are retained.
   */
  async deleteSlot(runId: string): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.hotSeatRuns, this.db.hotSeatSlotSummaries, this.db.hotSeatActive],
      async () => {
        await this.db.hotSeatRuns.delete(runId);
        await this.db.hotSeatSlotSummaries.delete(runId);
        const pointerRow = await this.db.hotSeatActive.get(HOT_SEAT_ACTIVE_RECORD_ID);
        if (pointerRow === undefined) return;
        try {
          const pointer = this.parseActiveRecord(pointerRow);
          if (pointer.runId === runId) {
            await this.db.hotSeatActive.delete(HOT_SEAT_ACTIVE_RECORD_ID);
          }
        } catch {
          // Leave a corrupt pointer intact; clearActiveRun can discard it.
        }
      },
    );
  }

  /**
   * Discards the active run slot and its pointer; per-scenario records survive.
   * A corrupt pointer row can still be cleared so the player can recover.
   */
  async clearActiveRun(): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.hotSeatRuns, this.db.hotSeatSlotSummaries, this.db.hotSeatActive],
      async () => {
        const pointerRow = await this.db.hotSeatActive.get(HOT_SEAT_ACTIVE_RECORD_ID);
        if (pointerRow === undefined) return;
        try {
          const pointer = this.parseActiveRecord(pointerRow);
          await this.db.hotSeatRuns.delete(pointer.runId);
          await this.db.hotSeatSlotSummaries.delete(pointer.runId);
        } catch {
          // Leave corrupt/unsupported rows alone except for removing the
          // active pointer so a new run can be started.
        }
        await this.db.hotSeatActive.delete(HOT_SEAT_ACTIVE_RECORD_ID);
      },
    );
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

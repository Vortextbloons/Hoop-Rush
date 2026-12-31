import {
  HOT_SEAT_STATE_SCHEMA_VERSION,
  MYNBA_RUN_VARIANTS,
  hotSeatScenarioIdSchema,
  hotSeatStateSchema,
  myNbaRunVariantSchema,
  type FranchiseId,
  type HotSeatPhase,
  type HotSeatScenarioId,
  type HotSeatState,
  type HotSeatStatus,
  type MyNbaRunVariant,
  type SeasonKey,
} from '@hoop-rush/data-contracts';
import {
  HOT_SEAT_ACTIVE_RECORD_ID,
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
  /** Phase/status/record at last save; absent on saves written before these fields. */
  readonly phase?: HotSeatPhase;
  readonly status?: HotSeatStatus;
  readonly wins?: number;
  readonly losses?: number;
  /** Current-season conference seed at last save; absent before any game is played. */
  readonly seed?: number;
  readonly seasonIndex?: number;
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

/** Career regular-season record for the shelf: archived seasons plus the live one (once). */
function slotRecordOf(state: HotSeatState): { readonly wins: number; readonly losses: number } {
  let wins = 0;
  let losses = 0;
  for (const archive of state.history) {
    wins += archive.userRegularWins;
    losses += archive.userRegularLosses;
  }
  if (!state.history.some((archive) => archive.seasonKey === state.seasonKey)) {
    for (const game of state.season.games) {
      if (game.phase !== 'regular') continue;
      const userWon =
        game.homeTeamId === state.userTeamId
          ? game.homePoints > game.awayPoints
          : game.awayPoints > game.homePoints;
      if (userWon) wins += 1;
      else losses += 1;
    }
  }
  return { wins, losses };
}

/**
 * Current-season conference seed, mirroring the engine standings sort
 * (rounded win pct, point differential, points for, team id). Undefined
 * until the user team has played a regular-season game this season.
 */
function slotSeedOf(state: HotSeatState): number | undefined {
  const userTeam = state.teams.find((team) => team.teamId === state.userTeamId);
  if (userTeam === undefined) return undefined;
  const lines = new Map<
    string,
    { wins: number; played: number; diff: number; pointsFor: number }
  >();
  for (const team of state.teams) {
    if (team.conference === userTeam.conference) {
      lines.set(team.teamId, { wins: 0, played: 0, diff: 0, pointsFor: 0 });
    }
  }
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    for (const [teamId, scored, allowed] of [
      [game.homeTeamId, game.homePoints, game.awayPoints],
      [game.awayTeamId, game.awayPoints, game.homePoints],
    ] as const) {
      const line = lines.get(teamId);
      if (line === undefined) continue;
      line.played += 1;
      line.diff += scored - allowed;
      line.pointsFor += scored;
      if (scored > allowed) line.wins += 1;
    }
  }
  const mine = lines.get(state.userTeamId);
  if (mine === undefined || mine.played === 0) return undefined;
  const winPct = (line: { wins: number; played: number }): number =>
    line.played === 0 ? 0 : Math.round((line.wins / line.played) * 1000) / 1000;
  const sorted = [...lines.entries()].sort((left, right) => {
    const a = left[1];
    const b = right[1];
    return (
      winPct(b) - winPct(a) ||
      b.diff - a.diff ||
      b.pointsFor - a.pointsFor ||
      (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0)
    );
  });
  const index = sorted.findIndex(([teamId]) => teamId === state.userTeamId);
  return index < 0 ? undefined : index + 1;
}

function seasonIndexOf(state: HotSeatState): number | undefined {
  const index = state.seasonYear - state.header.startedSeasonYear + 1;
  return index >= 1 && index <= 60 ? index : undefined;
}

function runKindOf(state: HotSeatState): HotSeatRunKind {
  const parsed = myNbaRunVariantSchema.safeParse((state as { variant?: unknown }).variant);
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
 * by selecting, renaming, or deleting a run slot.
 */
export interface HotSeatPersistencePerfObserver {
  timing(entry: { readonly operation: string; readonly durationMs: number }): void;
}

export class DexieHotSeatRepository {
  private readonly db: HoopRushDatabase;
  private perfObserver: HotSeatPersistencePerfObserver | null = null;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  /**
   * Optional diagnostics observer for the browser perf panel. Returns a
   * cleanup that clears only this observer. Disabled by default.
   */
  setPerfObserver(observer: HotSeatPersistencePerfObserver | null): () => void {
    this.perfObserver = observer;
    return () => {
      if (this.perfObserver === observer) this.perfObserver = null;
    };
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  private recordTiming(operation: string, startedAt: number): void {
    if (this.perfObserver === null) return;
    this.perfObserver.timing({ operation, durationMs: this.nowMs() - startedAt });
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
    stateValidated = false,
  ): { readonly run: StoredHotSeatRun; readonly summary: StoredHotSeatSlotSummary } {
    const validatedState = stateValidated ? state : hotSeatStateSchema.parse(state);
    const run: StoredHotSeatRun = stateValidated
      ? {
          saveSchemaVersion: HOT_SEAT_STATE_SCHEMA_VERSION,
          runId: validatedState.runId,
          updatedAtIso: validatedState.updatedAtIso,
          state: validatedState,
        }
      : hotSeatRunRecordSchema.parse({
          saveSchemaVersion: HOT_SEAT_STATE_SCHEMA_VERSION,
          runId: validatedState.runId,
          updatedAtIso: validatedState.updatedAtIso,
          state: validatedState,
        });
    const scenarioId = validatedState.header.scenarioId;
    const record = slotRecordOf(validatedState);
    const seed = slotSeedOf(validatedState);
    const seasonIndex = seasonIndexOf(validatedState);
    const summary = hotSeatSlotSummaryRecordSchema.parse({
      saveSchemaVersion: HOT_SEAT_STATE_SCHEMA_VERSION,
      runId: validatedState.runId,
      name,
      updatedAtIso: validatedState.updatedAtIso,
      seasonKey: validatedState.seasonKey,
      userTeamId: validatedState.userTeamId,
      ...(scenarioId === undefined ? {} : { scenarioId }),
      kind: runKindOf(validatedState),
      phase: validatedState.phase,
      status: validatedState.status,
      wins: record.wins,
      losses: record.losses,
      ...(seed === undefined ? {} : { seed }),
      ...(seasonIndex === undefined ? {} : { seasonIndex }),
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
      ...(record.phase === undefined ? {} : { phase: record.phase }),
      ...(record.status === undefined ? {} : { status: record.status }),
      ...(record.wins === undefined ? {} : { wins: record.wins }),
      ...(record.losses === undefined ? {} : { losses: record.losses }),
      ...(record.seed === undefined ? {} : { seed: record.seed }),
      ...(record.seasonIndex === undefined ? {} : { seasonIndex: record.seasonIndex }),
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
    const totalStart = this.perfObserver === null ? 0 : this.nowMs();
    try {
      return await this.db.transaction(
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
    } finally {
      this.recordTiming('load-active-run', totalStart);
    }
  }

  async loadRun(runId: string): Promise<HotSeatState | null> {
    const totalStart = this.perfObserver === null ? 0 : this.nowMs();
    try {
      const record = await getParsedRecord(this.db.hotSeatRuns, runId, (row) =>
        this.parseRunRecord(row, runId),
      );
      return record?.state ?? null;
    } finally {
      this.recordTiming('load-run', totalStart);
    }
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
        const rows = await this.db.hotSeatSlotSummaries.orderBy('updatedAtIso').reverse().toArray();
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
    const totalStart = this.perfObserver === null ? 0 : this.nowMs();
    const parseStart = totalStart;
    const { run, summary } = this.recordsForState(state, name);
    this.recordTiming('create-slot-parse', parseStart);
    const writeStart = this.perfObserver === null ? 0 : this.nowMs();
    try {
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
    } finally {
      this.recordTiming('create-slot-write', writeStart);
      this.recordTiming('create-slot-total', totalStart);
    }
  }

  async saveRun(state: HotSeatState, expectedRevision: number): Promise<void> {
    const totalStart = this.perfObserver === null ? 0 : this.nowMs();
    const parseStart = totalStart;
    const validated = hotSeatStateSchema.parse(state);
    this.recordTiming('save-run-parse', parseStart);
    if (validated.revision !== expectedRevision + 1) {
      this.recordTiming('save-run-total', totalStart);
      throw new SaveConflictError(
        `hot seat save must advance revision ${String(expectedRevision)} by exactly one (got ${String(validated.revision)})`,
      );
    }
    const writeStart = this.perfObserver === null ? 0 : this.nowMs();
    try {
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
          const { run, summary } = this.recordsForState(validated, existingSummary.name, true);
          await this.db.hotSeatRuns.put(run);
          await this.db.hotSeatSlotSummaries.put(summary);
          await this.captureFrozenOutcome(run.state);
        },
      );
    } finally {
      this.recordTiming('save-run-write', writeStart);
      this.recordTiming('save-run-total', totalStart);
    }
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
   * Branches a slot into an independent copy under a new run id (same seed
   * and state, revision reset to 0) without touching the active pointer or
   * scenario records, so the source timeline can diverge from the branch.
   */
  async branchSlot(
    sourceRunId: string,
    branchRunId: string,
    name: string,
    nowIso: string,
  ): Promise<void> {
    const validatedName = hotSeatSlotNameSchema.parse(name);
    await this.db.transaction(
      'rw',
      [this.db.hotSeatRuns, this.db.hotSeatSlotSummaries],
      async () => {
        const sourceRow = await this.db.hotSeatRuns.get(sourceRunId);
        if (sourceRow === undefined) {
          throw new SaveConflictError(`hot seat save ${sourceRunId} does not exist`);
        }
        const source = this.parseRunRecord(sourceRow, sourceRunId);
        const existingRun = await this.db.hotSeatRuns.get(branchRunId);
        if (existingRun !== undefined) {
          this.parseRunRecord(existingRun, branchRunId);
          throw new SaveConflictError(`a hot seat save with run ${branchRunId} already exists`);
        }
        const existingSummary = await this.db.hotSeatSlotSummaries.get(branchRunId);
        if (existingSummary !== undefined) {
          this.parseSummaryRecord(existingSummary, branchRunId);
          throw new SaveConflictError(`a hot seat save with run ${branchRunId} already exists`);
        }
        const branched: HotSeatState = {
          ...structuredClone(source.state),
          runId: branchRunId as HotSeatState['runId'],
          revision: 0,
          updatedAtIso: nowIso,
        };
        const { run, summary } = this.recordsForState(branched, validatedName);
        await this.db.hotSeatRuns.put(run);
        await this.db.hotSeatSlotSummaries.put(summary);
      },
    );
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
          // Leave a corrupt pointer intact; creating or selecting a healthy
          // slot overwrites it and restores a usable active pointer.
        }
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

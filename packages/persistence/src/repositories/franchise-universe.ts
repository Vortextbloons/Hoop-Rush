import {
  LINEUP_ENCODING_TUPLES_V1,
  UNIVERSE_STATE_SCHEMA_VERSION,
  UNIVERSE_RUN_VARIANTS,
  compactUniverseLineups,
  expandUniverseLineups,
  validateLineupPlayerDictionary,
  universeScenarioIdSchema,
  universeStateSchema,
  universeRunVariantSchema,
  type FranchiseId,
  type UniversePhase,
  type RebuildRushPersonalRecord,
  type UniverseScenarioId,
  type UniverseState,
  type UniverseStatus,
  type UniverseRunVariant,
  type SeasonKey,
} from '@hoop-rush/data-contracts';
import {
  UNIVERSE_ACTIVE_RECORD_ID,
  universeActiveRecordSchema,
  universeRunRecordSchema,
  hotSeatScenarioRecordSchema,
  universeSlotNameSchema,
  universeSlotSummaryRecordSchema,
  type UniverseBestRecord,
  type HotSeatFinalRecord,
  type StoredUniverseActive,
  type StoredUniverseRun,
  type StoredHotSeatScenarioRecord,
  type StoredUniverseSlotSummary,
} from '../schemas/universe-record.ts';
import type { HoopRushDatabase } from './dexie.ts';
import { SaveConflictError, SaveLoadError, SaveStaleError } from './save-envelope.ts';
import { assertSaveSchemaVersion, canonicalEquals, getParsedRecord, parseRecord } from './support.ts';

/** Domain view of a stored scenario record (the storage envelope is stripped). */
export interface HotSeatScenarioRecordView {
  readonly scenarioId: UniverseScenarioId;
  readonly best: UniverseBestRecord | null;
  readonly final: HotSeatFinalRecord | null;
  readonly rebuildRush?: RebuildRushPersonalRecord;
  readonly updatedAtIso: string;
}

export const UNIVERSE_RUN_KINDS = UNIVERSE_RUN_VARIANTS;
export type UniverseRunKind = UniverseRunVariant;

/**
 * Save-manager view of one run slot. Structurally identical to the
 * application's `UniverseSaveSummary`; persistence keeps its own copy so the
 * package dependency direction stays one-way.
 */
export interface UniverseSaveSummary {
  readonly runId: string;
  readonly name: string;
  readonly updatedAtIso: string;
  readonly seasonKey: SeasonKey;
  readonly userTeamId: FranchiseId;
  readonly scenarioId?: string;
  readonly kind: UniverseRunKind;
  readonly isActive: boolean;
  /** Phase/status/record at last save; absent on saves written before these fields. */
  readonly phase?: UniversePhase;
  readonly status?: UniverseStatus;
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

/**
 * Expands a compact-tuples stored row (see lineup-compaction) back to the
 * object-pair form the run schema expects. Rows without the encoding
 * marker are older saves and pass through untouched.
 */
function expandStoredRunRow(row: unknown): unknown {
  if (typeof row !== 'object' || row === null) return row;
  const record = row as Record<string, unknown>;
  if (!('lineupEncoding' in record)) return row;
  if (record['lineupEncoding'] !== LINEUP_ENCODING_TUPLES_V1) {
    throw corruptSave(`unknown lineup encoding ${String(record['lineupEncoding'])}`);
  }
  const { lineupEncoding: _encoding, lineupPlayerIds: _ids, ...rest } = record;
  try {
    // Strict: the marker claims tuple encoding, so dictionaries and
    // tuples must validate exactly — never silently coerced or filtered.
    const playerIds = validateLineupPlayerDictionary(record['lineupPlayerIds']);
    return { ...rest, state: expandUniverseLineups(record['state'], playerIds, { strict: true }) };
  } catch (cause) {
    throw corruptSave(cause instanceof Error ? cause.message : 'invalid compact lineup encoding');
  }
}

function scenarioIdOf(state: UniverseState): UniverseScenarioId | null {
  const parsed = universeScenarioIdSchema.safeParse(state.header.scenarioId);
  return parsed.success ? parsed.data : null;
}

/** Career regular-season record for the shelf: archived seasons plus the live one (once). */
function slotRecordOf(state: UniverseState): { readonly wins: number; readonly losses: number } {
  let wins = 0;
  let losses = 0;
  for (const archive of state.history) {
    wins += archive.userRegularWins;
    losses += archive.userRegularLosses;
  }
  if (!state.history.some((archive) => archive.seasonKey === state.seasonKey)) {
    for (const game of state.season.games) {
      if (game.phase !== 'regular') continue;
      const userWon = game.homeTeamId === state.userTeamId ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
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
function slotSeedOf(state: UniverseState): number | undefined {
  const userTeam = state.teams.find((team) => team.teamId === state.userTeamId);
  if (userTeam === undefined) return undefined;
  const lines = new Map<string, { wins: number; played: number; diff: number; pointsFor: number }>();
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
    return winPct(b) - winPct(a) || b.diff - a.diff || b.pointsFor - a.pointsFor || (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0);
  });
  const index = sorted.findIndex(([teamId]) => teamId === state.userTeamId);
  return index < 0 ? undefined : index + 1;
}

function seasonIndexOf(state: UniverseState): number | undefined {
  const index = state.seasonYear - state.header.startedSeasonYear + 1;
  return index >= 1 ? index : undefined;
}

function runKindOf(state: UniverseState): UniverseRunKind {
  const parsed = universeRunVariantSchema.safeParse((state as { variant?: unknown }).variant);
  return parsed.success ? parsed.data : 'hot-seat';
}

function viewOf(record: StoredHotSeatScenarioRecord): HotSeatScenarioRecordView {
  return {
    scenarioId: record.scenarioId,
    best: record.best,
    final: record.final,
    ...(record.rebuildRush === undefined ? {} : { rebuildRush: record.rebuildRush }),
    updatedAtIso: record.updatedAtIso,
  };
}

/**
 * Named-slot repository for Hot Seat / MyNBA (Dexie v36).
 *
 * Full validated `UniverseState` saves live per run in `universeRuns` keyed by
 * `runId`. `universeSlotSummaries` holds lightweight save-manager metadata for
 * each slot so `listSlots` never loads or parses full saves and one corrupt
 * slot cannot hide healthy ones. `universeActive` is a durable pointer to the
 * active run. `saveRun` is a compare-and-swap on revision against the active
 * slot: the stored revision must equal `expectedRevision` and the incoming
 * state must be exactly one revision ahead, so stale or double writes
 * (including another tab's) fail instead of overwriting a newer save. Every
 * write commits the slot, summary, pointer, and frozen-outcome capture in one
 * transaction. Scenario best/final records are global and are never cleared
 * by selecting, renaming, or deleting a run slot.
 */
export interface UniversePersistencePerfObserver {
  timing(entry: { readonly operation: string; readonly durationMs: number }): void;
}

export class DexieUniverseRepository {
  private readonly db: HoopRushDatabase;
  private perfObserver: UniversePersistencePerfObserver | null = null;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  /**
   * Optional diagnostics observer for the browser perf panel. Returns a
   * cleanup that clears only this observer. Disabled by default.
   */
  setPerfObserver(observer: UniversePersistencePerfObserver | null): () => void {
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

  private parseRunRecord(row: unknown, expectedRunId?: string): StoredUniverseRun {
    assertSaveSchemaVersion(row, UNIVERSE_STATE_SCHEMA_VERSION, unsupportedSave);
    const record = parseRecord(universeRunRecordSchema, expandStoredRunRow(row), 'hot seat run', corruptSave);
    if (expectedRunId !== undefined && record.runId !== expectedRunId) {
      throw corruptSave('hot seat run key mismatch');
    }
    return record;
  }

  private parseSummaryRecord(row: unknown, expectedRunId?: string): StoredUniverseSlotSummary {
    assertSaveSchemaVersion(row, UNIVERSE_STATE_SCHEMA_VERSION, unsupportedSave);
    const record = parseRecord(universeSlotSummaryRecordSchema, row, 'hot seat slot summary', corruptSave);
    if (expectedRunId !== undefined && record.runId !== expectedRunId) {
      throw corruptSave('hot seat slot summary key mismatch');
    }
    return record;
  }

  private parseActiveRecord(row: unknown): StoredUniverseActive {
    assertSaveSchemaVersion(row, UNIVERSE_STATE_SCHEMA_VERSION, unsupportedSave);
    return parseRecord(universeActiveRecordSchema, row, 'hot seat active pointer', corruptSave);
  }

  private parseScenarioRecord(row: unknown): StoredHotSeatScenarioRecord {
    assertSaveSchemaVersion(row, UNIVERSE_STATE_SCHEMA_VERSION, unsupportedSave);
    return parseRecord(hotSeatScenarioRecordSchema, row, 'hot seat scenario record', corruptSave);
  }

  private recordsForState(
    state: UniverseState,
    name: string,
    stateValidated = false,
  ): { readonly run: StoredUniverseRun; readonly summary: StoredUniverseSlotSummary; readonly state: UniverseState } {
    const validatedState = stateValidated ? state : universeStateSchema.parse(state);
    // At rest, lineup pairs use the compact tuple encoding (see
    // lineup-compaction); the returned record is cast because the stored
    // row shape differs from the expanded schema type. Callers that need
    // the expanded state (frozen-outcome capture) use the returned
    // `state`, never `run.state`.
    const compacted = compactUniverseLineups(validatedState);
    const run = {
      saveSchemaVersion: UNIVERSE_STATE_SCHEMA_VERSION,
      runId: validatedState.runId,
      updatedAtIso: validatedState.updatedAtIso,
      lineupEncoding: LINEUP_ENCODING_TUPLES_V1,
      lineupPlayerIds: [...compacted.playerIds],
      state: compacted.state,
    } as unknown as StoredUniverseRun;
    const scenarioId = validatedState.header.scenarioId;
    const record = slotRecordOf(validatedState);
    const seed = slotSeedOf(validatedState);
    const seasonIndex = seasonIndexOf(validatedState);
    const summary = universeSlotSummaryRecordSchema.parse({
      saveSchemaVersion: UNIVERSE_STATE_SCHEMA_VERSION,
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
      revision: validatedState.revision,
    });
    return { run, summary, state: validatedState };
  }

  private pointerForRun(runId: string): StoredUniverseActive {
    return universeActiveRecordSchema.parse({
      saveSchemaVersion: UNIVERSE_STATE_SCHEMA_VERSION,
      recordId: UNIVERSE_ACTIVE_RECORD_ID,
      runId,
    });
  }

  private summaryView(record: StoredUniverseSlotSummary, activeRunId: string | null): UniverseSaveSummary {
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

  private mergeRebuildRushRecord(
    existing: RebuildRushPersonalRecord | undefined,
    state: UniverseState,
    isNewAttempt: boolean,
  ): RebuildRushPersonalRecord | null {
    const challenge = state.challenge;
    if (challenge === undefined) return null;
    const base: RebuildRushPersonalRecord = existing ?? {
      attempts: 0,
      completions: 0,
      attemptRunIds: [],
      completedRunIds: [],
      bestResult: null,
      fastest: null,
      earnedBonusIds: [],
      bestSeasonRecord: null,
      championships: 0,
      updatedAtIso: state.updatedAtIso,
    };
    let changed = false;
    const attemptRunIds = [...base.attemptRunIds];
    let attempts = base.attempts;
    if (isNewAttempt && !attemptRunIds.includes(state.runId)) {
      attempts += 1;
      attemptRunIds.push(state.runId);
      changed = true;
    }
    const completedRunIds = [...base.completedRunIds];
    let completions = base.completions;
    let bestResult = base.bestResult;
    let bestRunId = base.bestRunId ?? null;
    let fastest = base.fastest;
    let earnedBonusIds = [...base.earnedBonusIds];
    let bestSeasonRecord = base.bestSeasonRecord;
    let championships = base.championships;
    const result = challenge.frozenResult;
    if (result !== null && !completedRunIds.includes(state.runId)) {
      completions += 1;
      completedRunIds.push(state.runId);
      changed = true;
      if (
        bestResult === null ||
        result.score > bestResult.score ||
        (result.score === bestResult.score && result.seasonsTaken < bestResult.seasonsTaken)
      ) {
        bestResult = result;
        bestRunId = state.runId;
      }
      if (
        fastest === null ||
        result.seasonsTaken < fastest.seasonsTaken ||
        (result.seasonsTaken === fastest.seasonsTaken && result.score > fastest.score)
      ) {
        fastest = {
          seasonsTaken: result.seasonsTaken,
          completedSeasonKey: result.completedSeasonKey,
          runId: state.runId,
          score: result.score,
          grade: result.grade,
        };
      }
      const earned = result.bonuses.filter((bonus) => bonus.earned).map((bonus) => bonus.id);
      const mergedBonuses = [...new Set([...earnedBonusIds, ...earned])].sort();
      if (mergedBonuses.length !== earnedBonusIds.length) earnedBonusIds = mergedBonuses;
      for (const entry of result.timeline) {
        if (
          bestSeasonRecord === null ||
          entry.wins > bestSeasonRecord.wins ||
          (entry.wins === bestSeasonRecord.wins && entry.losses < bestSeasonRecord.losses)
        ) {
          bestSeasonRecord = { wins: entry.wins, losses: entry.losses, seasonKey: entry.seasonKey, runId: state.runId };
        }
      }
      championships += result.timeline.reduce((sum, entry) => sum + entry.titles, 0);
    }
    if (!changed) return existing ?? null;
    const trimmed = <T>(items: readonly T[]): T[] => (items.length > 500 ? items.slice(items.length - 500) : [...items]);
    return {
      attempts,
      completions,
      attemptRunIds: trimmed(attemptRunIds),
      completedRunIds: trimmed(completedRunIds),
      bestResult,
      bestRunId,
      fastest,
      earnedBonusIds,
      bestSeasonRecord,
      championships,
      updatedAtIso: state.updatedAtIso,
    };
  }

  /**
   * Fold frozen outcomes and Rebuild Rush attempt/completion records into the
   * per-scenario record inside the caller's transaction. Must be called from
   * within a `hotSeatScenarioRecords` transaction. An unchanged capture writes
   * nothing.
   */
  private async captureFrozenOutcome(state: UniverseState, isNewAttempt = false): Promise<void> {
    const scenarioId = scenarioIdOf(state);
    if (scenarioId === null) return;
    const row = await this.db.hotSeatScenarioRecords.get(scenarioId);
    const existing = row === undefined ? null : this.parseScenarioRecord(row);

    const frozenOutcome = state.frozenOutcome;
    let best: UniverseBestRecord | null = existing?.best ?? null;
    let final: HotSeatFinalRecord | null = existing?.final ?? null;
    if (frozenOutcome !== null) {
      const score = frozenOutcome.reportCard.score;
      if (best === null || best.score < score) {
        best = { grade: frozenOutcome.reportCard.grade, score, runId: state.runId, frozenOutcome };
      }
      if (final === null || final.runId !== state.runId || !canonicalEquals(final.frozenOutcome, frozenOutcome)) {
        final = { runId: state.runId, frozenOutcome, capturedAtIso: state.updatedAtIso };
      }
    }
    const mergedRebuildRush = this.mergeRebuildRushRecord(existing?.rebuildRush, state, isNewAttempt);
    const rebuildRush = mergedRebuildRush ?? existing?.rebuildRush;
    if (
      existing !== null &&
      canonicalEquals(existing.best, best) &&
      canonicalEquals(existing.final, final) &&
      canonicalEquals(existing.rebuildRush ?? null, rebuildRush ?? null)
    ) {
      return;
    }
    await this.db.hotSeatScenarioRecords.put(
      hotSeatScenarioRecordSchema.parse({
        saveSchemaVersion: UNIVERSE_STATE_SCHEMA_VERSION,
        scenarioId,
        best,
        final,
        ...(rebuildRush === undefined ? {} : { rebuildRush }),
        updatedAtIso: state.updatedAtIso,
      }),
    );
  }

  async loadActiveRun(): Promise<UniverseState | null> {
    const totalStart = this.perfObserver === null ? 0 : this.nowMs();
    try {
      return await this.db.transaction('r', [this.db.universeRuns, this.db.universeActive], async () => {
        const pointerRow = await this.db.universeActive.get(UNIVERSE_ACTIVE_RECORD_ID);
        if (pointerRow === undefined) return null;
        const pointer = this.parseActiveRecord(pointerRow);
        const runRow = await this.db.universeRuns.get(pointer.runId);
        if (runRow === undefined) {
          throw corruptSave(`active hot seat pointer references missing run ${pointer.runId}`);
        }
        return this.parseRunRecord(runRow, pointer.runId).state;
      });
    } finally {
      this.recordTiming('load-active-run', totalStart);
    }
  }

  async loadRun(runId: string): Promise<UniverseState | null> {
    const totalStart = this.perfObserver === null ? 0 : this.nowMs();
    try {
      const record = await getParsedRecord(this.db.universeRuns, runId, (row) => this.parseRunRecord(row, runId));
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
  async listSlots(): Promise<UniverseSaveSummary[]> {
    return this.db.transaction('r', [this.db.universeSlotSummaries, this.db.universeActive], async () => {
      let activeRunId: string | null = null;
      const pointerRow = await this.db.universeActive.get(UNIVERSE_ACTIVE_RECORD_ID);
      if (pointerRow !== undefined) {
        try {
          activeRunId = this.parseActiveRecord(pointerRow).runId;
        } catch {
          activeRunId = null;
        }
      }
      const rows = await this.db.universeSlotSummaries.orderBy('updatedAtIso').reverse().toArray();
      const summaries: UniverseSaveSummary[] = [];
      for (const row of rows) {
        try {
          summaries.push(this.summaryView(this.parseSummaryRecord(row), activeRunId));
        } catch {
          // Skip only the unreadable summary row; healthy slots stay visible.
        }
      }
      return summaries;
    });
  }

  /**
   * Creates a named run slot and activates it without replacing any existing
   * slot. Fails with `SaveConflictError` when the run id already exists.
   */
  async createSlot(state: UniverseState, name: string): Promise<void> {
    const totalStart = this.perfObserver === null ? 0 : this.nowMs();
    const parseStart = totalStart;
    const { run, summary, state: expandedState } = this.recordsForState(state, name);
    this.recordTiming('create-slot-parse', parseStart);
    const writeStart = this.perfObserver === null ? 0 : this.nowMs();
    try {
      await this.db.transaction(
        'rw',
        [this.db.universeRuns, this.db.universeSlotSummaries, this.db.universeActive, this.db.hotSeatScenarioRecords],
        async () => {
          const existingRun = await this.db.universeRuns.get(run.runId);
          if (existingRun !== undefined) {
            this.parseRunRecord(existingRun, run.runId);
            throw new SaveConflictError(`a hot seat save with run ${run.runId} already exists`);
          }
          const existingSummary = await this.db.universeSlotSummaries.get(run.runId);
          if (existingSummary !== undefined) {
            this.parseSummaryRecord(existingSummary, run.runId);
            throw new SaveConflictError(`a hot seat save with run ${run.runId} already exists`);
          }
          await this.db.universeRuns.put(run);
          await this.db.universeSlotSummaries.put(summary);
          await this.db.universeActive.put(this.pointerForRun(run.runId));
          await this.captureFrozenOutcome(expandedState, true);
        },
      );
    } finally {
      this.recordTiming('create-slot-write', writeStart);
      this.recordTiming('create-slot-total', totalStart);
    }
  }

  async saveRun(state: UniverseState, expectedRevision: number): Promise<void> {
    const totalStart = this.perfObserver === null ? 0 : this.nowMs();
    const parseStart = totalStart;
    const validated = universeStateSchema.parse(state);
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
        [this.db.universeRuns, this.db.universeSlotSummaries, this.db.universeActive, this.db.hotSeatScenarioRecords],
        async () => {
          const pointerRow = await this.db.universeActive.get(UNIVERSE_ACTIVE_RECORD_ID);
          if (pointerRow === undefined) {
            throw new SaveConflictError('no active hot seat run to advance');
          }
          const pointer = this.parseActiveRecord(pointerRow);
          if (pointer.runId !== validated.runId) {
            throw new SaveConflictError(`hot seat save run ${validated.runId} does not match the active run ${pointer.runId}`);
          }
          const summaryRow = await this.db.universeSlotSummaries.get(validated.runId);
          if (summaryRow === undefined) {
            throw corruptSave(`hot seat slot ${validated.runId} summary is missing`);
          }
          const existingSummary = this.parseSummaryRecord(summaryRow, validated.runId);
          let storedRevision = existingSummary.revision;
          if (storedRevision === undefined) {
            const runRow = await this.db.universeRuns.get(validated.runId);
            if (runRow === undefined) {
              throw corruptSave(`active hot seat pointer references missing run ${pointer.runId}`);
            }
            storedRevision = this.parseRunRecord(runRow, validated.runId).state.revision;
          }
          if (storedRevision !== expectedRevision) {
            throw new SaveStaleError(
              `hot seat save is stale: expected revision ${String(expectedRevision)}, stored ${String(storedRevision)}`,
              { expected: expectedRevision, actual: storedRevision },
            );
          }
          const { run, summary, state: expandedState } = this.recordsForState(validated, existingSummary.name, true);
          await this.db.universeRuns.put(run);
          await this.db.universeSlotSummaries.put(summary);
          await this.captureFrozenOutcome(expandedState);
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
    await this.db.transaction('rw', [this.db.universeRuns, this.db.universeSlotSummaries, this.db.universeActive], async () => {
      const runRow = await this.db.universeRuns.get(runId);
      if (runRow === undefined) {
        throw new SaveConflictError(`hot seat save ${runId} does not exist`);
      }
      this.parseRunRecord(runRow, runId);
      const summaryRow = await this.db.universeSlotSummaries.get(runId);
      if (summaryRow === undefined) {
        throw corruptSave(`hot seat slot ${runId} summary is missing`);
      }
      this.parseSummaryRecord(summaryRow, runId);
      await this.db.universeActive.put(this.pointerForRun(runId));
    });
  }

  async renameSlot(runId: string, name: string): Promise<void> {
    const validatedName = universeSlotNameSchema.parse(name);
    await this.db.transaction('rw', [this.db.universeSlotSummaries], async () => {
      const summaryRow = await this.db.universeSlotSummaries.get(runId);
      if (summaryRow === undefined) {
        throw new SaveConflictError(`hot seat save ${runId} does not exist`);
      }
      const summary = this.parseSummaryRecord(summaryRow, runId);
      await this.db.universeSlotSummaries.put({ ...summary, name: validatedName });
    });
  }

  /**
   * Branches a slot into an independent copy under a new run id (same seed
   * and state, revision reset to 0) without touching the active pointer or
   * scenario records, so the source timeline can diverge from the branch.
   */
  async branchSlot(sourceRunId: string, branchRunId: string, name: string, nowIso: string): Promise<void> {
    const validatedName = universeSlotNameSchema.parse(name);
    await this.db.transaction('rw', [this.db.universeRuns, this.db.universeSlotSummaries], async () => {
      const sourceRow = await this.db.universeRuns.get(sourceRunId);
      if (sourceRow === undefined) {
        throw new SaveConflictError(`hot seat save ${sourceRunId} does not exist`);
      }
      const source = this.parseRunRecord(sourceRow, sourceRunId);
      const existingRun = await this.db.universeRuns.get(branchRunId);
      if (existingRun !== undefined) {
        this.parseRunRecord(existingRun, branchRunId);
        throw new SaveConflictError(`a hot seat save with run ${branchRunId} already exists`);
      }
      const existingSummary = await this.db.universeSlotSummaries.get(branchRunId);
      if (existingSummary !== undefined) {
        this.parseSummaryRecord(existingSummary, branchRunId);
        throw new SaveConflictError(`a hot seat save with run ${branchRunId} already exists`);
      }
      const branched: UniverseState = { ...source.state, runId: branchRunId as UniverseState['runId'], revision: 0, updatedAtIso: nowIso };
      const { run, summary } = this.recordsForState(branched, validatedName);
      await this.db.universeRuns.put(run);
      await this.db.universeSlotSummaries.put(summary);
    });
  }

  /**
   * Deletes one slot and clears the active pointer only when it points at that
   * run, all in one transaction. Scenario best/final records are retained.
   */
  async deleteSlot(runId: string): Promise<void> {
    await this.db.transaction('rw', [this.db.universeRuns, this.db.universeSlotSummaries, this.db.universeActive], async () => {
      await this.db.universeRuns.delete(runId);
      await this.db.universeSlotSummaries.delete(runId);
      const pointerRow = await this.db.universeActive.get(UNIVERSE_ACTIVE_RECORD_ID);
      if (pointerRow === undefined) return;
      try {
        const pointer = this.parseActiveRecord(pointerRow);
        if (pointer.runId === runId) {
          await this.db.universeActive.delete(UNIVERSE_ACTIVE_RECORD_ID);
        }
      } catch {
        // Leave a corrupt pointer intact; creating or selecting a healthy
        // slot overwrites it and restores a usable active pointer.
      }
    });
  }

  async loadScenarioRecord(scenarioId: UniverseScenarioId): Promise<HotSeatScenarioRecordView | null> {
    const record = await getParsedRecord(this.db.hotSeatScenarioRecords, scenarioId, (row) => this.parseScenarioRecord(row));
    return record === null ? null : viewOf(record);
  }

  async listScenarioRecords(): Promise<HotSeatScenarioRecordView[]> {
    const rows = await this.db.hotSeatScenarioRecords.orderBy('scenarioId').toArray();
    return rows.map((row) => viewOf(this.parseScenarioRecord(row)));
  }
}

export function createUniverseRepository(db: HoopRushDatabase): DexieUniverseRepository {
  return new DexieUniverseRepository(db);
}

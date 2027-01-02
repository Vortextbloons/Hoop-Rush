/**
 * Structural repository adapter: presents the fresh Universe-edition Dexie
 * repository (`DexieUniverseEditionRepository`) as the application session's
 * `UniverseRepositoryPort` for full-roster (Franchise / Rebuild Rush) runs.
 *
 * Error contract (consumed by `UniverseSession`):
 * - Persistence errors propagate untouched. `SaveStaleError` /
 *   `SaveConflictError` keep their names, so the session can tell a stale
 *   compare-and-swap apart from a generic storage failure.
 * - `SaveLoadError` (`kind: 'unsupported' | 'corrupt'`) propagates as-is;
 *   the session maps it to its player-facing messages. Nothing here swallows
 *   a corrupt or unsupported load.
 * - Arcade-kind runs loaded through this adapter are rejected with a plain
 *   `Error` naming the mismatch (they belong to the Classic/Sandbox scope).
 *
 * Scenario records (best grade / final report / Rebuild Rush personal
 * record) live outside run slots in the edition repository and survive slot
 * deletion. The merged record view is computed here (pure capture against
 * the currently stored record) and handed to the edition repository, which
 * upserts it inside the same transaction as the state write — only after
 * the revision CAS and rules checks pass. A stale, conflicted, or failed
 * save therefore leaves durable scenario records untouched.
 *
 * Rules snapshots are effective, not archival: creation persists the
 * all-nine-settings snapshot (`fullRosterInitialRulesSnapshotForState`),
 * loads reconcile the state from the persisted snapshot
 * (`reconcileFullRosterStateWithRules`, so preset-default changes can
 * never rewrite an old save), and saves fold the state's editable
 * settings back into the snapshot (`updatedFullRosterRulesSnapshot`
 * against the stored base) and pass it to `saveFullRosterRun`. The bridge
 * throws on creation-only drift or Rebuild Rush lock violations, which
 * propagates as a storage failure before anything is written. The edition
 * repository accepts editable-only snapshot changes in `saveFullRosterRun`
 * and rejects creation-locked/Rebuild diffs with a conflict, atomically
 * with the state write.
 */
import {
  fullRosterInitialRulesSnapshotForState,
  fullRosterPresetIdForState,
  reconcileFullRosterStateWithRules,
  updatedFullRosterRulesSnapshot,
} from '@hoop-rush/application/universe';
import type { HotSeatScenarioRecord, UniverseRepositoryPort, UniverseSaveSummary } from '@hoop-rush/application/franchise-universe';
import { isRebuildRushScenarioId } from '@hoop-rush/engine';
import type {
  DexieUniverseEditionRepository,
  StoredUniverseEditionSummary,
  UniverseEditionScenarioRecordView,
} from '@hoop-rush/persistence';
import type {
  FranchiseId,
  RebuildRushPersonalRecord,
  SeasonKey,
  UniversePhase,
  UniverseScenarioId,
  UniverseState,
  UniverseStatus,
} from '@hoop-rush/data-contracts';

const VALID_STATUSES: readonly UniverseStatus[] = ['active', 'completed', 'fired', 'continued'];
const CHECKPOINT_PHASES: Readonly<Record<string, UniversePhase>> = { 'regular-season': 'regular-season', playoffs: 'playoffs' };

function seasonKeyFallback(iso: string): SeasonKey {
  const year = Number.parseInt(iso.slice(0, 4), 10);
  const start = Number.isFinite(year) && year >= 1900 && year <= 2100 ? year : 2026;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}` as SeasonKey;
}

/**
 * Maps one edition summary row onto the application session's flat
 * `UniverseSaveSummary`. Edition kind `rebuild-rush` reads as the legacy
 * setup kind `hot-seat`; `franchise` passes through. Full-roster summaries
 * always carry `seasonKey`/`userTeamId`; the fallbacks only keep the mapper
 * total for defensive robustness.
 */
export function summaryToUniverseSaveSummary(
  summary: StoredUniverseEditionSummary,
  activeRunId: string | null = null,
): UniverseSaveSummary {
  const phase = CHECKPOINT_PHASES[summary.checkpoint];
  const status =
    summary.statusLabel !== undefined && (VALID_STATUSES as readonly string[]).includes(summary.statusLabel)
      ? (summary.statusLabel as UniverseStatus)
      : undefined;
  return {
    runId: summary.runId,
    name: summary.name,
    updatedAtIso: summary.updatedAtIso,
    seasonKey: (summary.seasonKey ?? seasonKeyFallback(summary.updatedAtIso)) as SeasonKey,
    userTeamId: (summary.userTeamId ?? '') as FranchiseId,
    ...(summary.scenarioId === undefined ? {} : { scenarioId: summary.scenarioId }),
    kind: summary.kind === 'rebuild-rush' ? 'hot-seat' : 'franchise',
    isActive: activeRunId !== null && activeRunId === summary.runId,
    ...(phase === undefined ? {} : { phase }),
    ...(status === undefined ? {} : { status }),
    ...(summary.userRecord === undefined ? {} : { wins: summary.userRecord.wins, losses: summary.userRecord.losses }),
  };
}

/** Maps the edition scenario-record view onto the application record shape. */
export function scenarioRecordViewToHotSeatRecord(view: UniverseEditionScenarioRecordView): HotSeatScenarioRecord {
  return {
    scenarioId: view.scenarioId,
    best: view.best,
    final: view.final,
    ...(view.rebuildRush === undefined ? {} : { rebuildRush: view.rebuildRush }),
    updatedAtIso: view.updatedAtIso,
  };
}

/**
 * The scenario a state belongs to, when it is a Rebuild Rush scenario this
 * build can record. Plain Franchise seasons (and any non-Rebuild scenario
 * id) return null and capture nothing.
 */
export function scenarioIdOfState(state: UniverseState): UniverseScenarioId | null {
  const scenarioId = state.challenge?.scenarioId ?? state.header.scenarioId;
  if (scenarioId === undefined) return null;
  return isRebuildRushScenarioId(scenarioId) ? (scenarioId as UniverseScenarioId) : null;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(',')}}`;
}

function canonicalEquals(left: unknown, right: unknown): boolean {
  return stableStringify(left ?? null) === stableStringify(right ?? null);
}

function trimmed<T>(items: readonly T[]): T[] {
  return items.length > 500 ? items.slice(items.length - 500) : [...items];
}

/**
 * Pure Rebuild Rush personal-record merge (attempts, completions, best
 * result, fastest completion, earned bonuses, best season, championships).
 * Ported from the legacy edition repository's rules so records earned under
 * either edition keep the same meaning. Returns null when the state carries
 * no challenge or nothing changed and there is no existing record.
 */
export function mergeRebuildRushPersonalRecord(
  existing: RebuildRushPersonalRecord | undefined,
  state: UniverseState,
  options: { isNewAttempt?: boolean } = {},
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
  if (options.isNewAttempt === true && !attemptRunIds.includes(state.runId)) {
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

export interface ScenarioCaptureOutcome {
  readonly record: UniverseEditionScenarioRecordView;
  /** False when the capture would write exactly what is already stored. */
  readonly changed: boolean;
}

/**
 * Pure frozen-outcome / personal-record capture for one state against the
 * currently stored scenario record. Returns null when the state belongs to
 * no recordable scenario.
 */
export function captureScenarioRecord(
  existing: UniverseEditionScenarioRecordView | null,
  state: UniverseState,
  options: { isNewAttempt?: boolean } = {},
): ScenarioCaptureOutcome | null {
  const scenarioId = scenarioIdOfState(state);
  if (scenarioId === null) return null;
  let best = existing?.best ?? null;
  let final = existing?.final ?? null;
  const frozenOutcome = state.frozenOutcome;
  if (frozenOutcome !== null) {
    const score = frozenOutcome.reportCard.score;
    if (best === null || best.score < score) {
      best = { grade: frozenOutcome.reportCard.grade, score, runId: state.runId, frozenOutcome };
    }
    if (final === null || final.runId !== state.runId || !canonicalEquals(final.frozenOutcome, frozenOutcome)) {
      final = { runId: state.runId, frozenOutcome, capturedAtIso: state.updatedAtIso };
    }
  }
  const mergedRebuildRush = mergeRebuildRushPersonalRecord(existing?.rebuildRush, state, options);
  const rebuildRush = mergedRebuildRush ?? existing?.rebuildRush;
  const record: UniverseEditionScenarioRecordView = {
    scenarioId,
    best,
    final,
    ...(rebuildRush === undefined ? {} : { rebuildRush }),
    updatedAtIso: state.updatedAtIso,
  };
  const changed =
    existing === null ||
    !canonicalEquals(existing.best, best) ||
    !canonicalEquals(existing.final, final) ||
    !canonicalEquals(existing.rebuildRush ?? null, rebuildRush ?? null);
  return { record, changed };
}

/**
 * `UniverseRepositoryPort` over the edition repository, scoped to
 * full-roster runs (Franchise + Rebuild Rush share the `full-roster`
 * active-pointer scope).
 */
export class UniverseEditionRepositoryAdapter implements UniverseRepositoryPort {
  private readonly repo: DexieUniverseEditionRepository;

  constructor(repo: DexieUniverseEditionRepository) {
    this.repo = repo;
  }

  /** The wrapped edition repository (shelf summaries, history, profile). */
  get editionRepository(): DexieUniverseEditionRepository {
    return this.repo;
  }

  async createSlot(state: UniverseState, name: string): Promise<void> {
    const kind = fullRosterPresetIdForState(state);
    const rules = fullRosterInitialRulesSnapshotForState(state);
    const scenarioRecord = await this.scenarioRecordFor(state, true);
    await this.repo.createRun({
      name,
      kind,
      presetId: kind,
      state,
      rules,
      activate: true,
      ...(scenarioRecord === undefined ? {} : { scenarioRecord }),
    });
  }

  async saveRun(state: UniverseState, expectedRevision: number): Promise<void> {
    const existing = await this.repo.loadRun(state.runId);
    if (existing !== null && existing.mode === 'full-roster') {
      // Fold editable settings into the stored base snapshot (creation-only
      // and Rebuild-locked fields validate unchanged), reconcile the state
      // back from the folded snapshot, then persist both in the same CAS
      // write. The repository accepts editable-only snapshot changes and
      // rejects creation-locked/Rebuild diffs with a conflict. The merged
      // scenario record rides in the same transaction, so a stale or
      // conflicted save cannot mutate durable records.
      const rules = updatedFullRosterRulesSnapshot(existing.rules, state);
      const reconciled = reconcileFullRosterStateWithRules(state, rules);
      const scenarioRecord = await this.scenarioRecordFor(reconciled, false);
      await this.repo.saveFullRosterRun(reconciled, expectedRevision, {
        rules,
        ...(scenarioRecord === undefined ? {} : { scenarioRecord }),
      });
    } else {
      // Missing/arcade rows surface the repository's own conflict error;
      // the record view passed along is discarded with the failed write.
      const scenarioRecord = await this.scenarioRecordFor(state, false);
      await this.repo.saveFullRosterRun(state, expectedRevision, { ...(scenarioRecord === undefined ? {} : { scenarioRecord }) });
    }
  }

  /** Pure merged record view for a state, or undefined when nothing would change. */
  private async scenarioRecordFor(state: UniverseState, isNewAttempt: boolean): Promise<UniverseEditionScenarioRecordView | undefined> {
    const scenarioId = scenarioIdOfState(state);
    if (scenarioId === null) return undefined;
    const existing = await this.repo.loadScenarioRecord(scenarioId);
    const outcome = captureScenarioRecord(existing, state, { isNewAttempt });
    return outcome !== null && outcome.changed ? outcome.record : undefined;
  }

  async loadActiveRun(): Promise<UniverseState | null> {
    const loaded = await this.repo.loadActiveRun('full-roster');
    if (loaded === null) return null;
    if (loaded.mode !== 'full-roster') {
      throw new Error(`the active save is a ${loaded.kind} run, not a Franchise or Rebuild Rush run`);
    }
    // The persisted snapshot is the effective rules source of truth:
    // materialize the nine settings (and the health mirror) from it so
    // later preset-default changes cannot alter this save.
    return reconcileFullRosterStateWithRules(loaded.state, loaded.rules);
  }

  async loadRun(runId: string): Promise<UniverseState | null> {
    const loaded = await this.repo.loadRun(runId);
    if (loaded === null) return null;
    if (loaded.mode !== 'full-roster') {
      throw new Error(`save ${runId} is a ${loaded.kind} run, not a Franchise or Rebuild Rush run`);
    }
    return reconcileFullRosterStateWithRules(loaded.state, loaded.rules);
  }

  async listSlots(): Promise<UniverseSaveSummary[]> {
    const summaries = await this.repo.listSummaries({ scope: 'full-roster' });
    let activeRunId: string | null = null;
    try {
      const active = await this.repo.loadActiveRun('full-roster');
      activeRunId = active?.state.runId ?? null;
    } catch {
      // A damaged active pointer must not hide healthy slots from the list;
      // the shelf simply shows no Active badge until a slot is selected.
      activeRunId = null;
    }
    return summaries.map((summary) => summaryToUniverseSaveSummary(summary, activeRunId));
  }

  async selectSlot(runId: string): Promise<void> {
    await this.repo.selectActiveRun('full-roster', runId);
  }

  async deleteSlot(runId: string): Promise<void> {
    await this.repo.deleteRun(runId);
  }

  async renameSlot(runId: string, name: string): Promise<void> {
    await this.repo.renameRun(runId, name);
  }

  async branchSlot(_sourceRunId: string, _branchRunId: string, _name: string, _nowIso: string): Promise<void> {
    throw new Error('Branching a save is not supported in this edition yet. Your existing saves were not changed.');
  }

  async loadScenarioRecord(scenarioId: UniverseScenarioId): Promise<HotSeatScenarioRecord | null> {
    const view = await this.repo.loadScenarioRecord(scenarioId);
    return view === null ? null : scenarioRecordViewToHotSeatRecord(view);
  }

  async listScenarioRecords(): Promise<HotSeatScenarioRecord[]> {
    const views = await this.repo.listScenarioRecords();
    return views.map(scenarioRecordViewToHotSeatRecord);
  }
}

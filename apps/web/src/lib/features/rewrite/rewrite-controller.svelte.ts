import {
  type EraSimulationProfile,
  type RewriteCatalog,
  type RewriteCoaching,
  type RewriteEmphasis,
  type RewriteGameResult,
  type RewriteRunState,
  type RewriteScenario,
  type RewriteTier,
} from '@hoop-rush/data-contracts';
import {
  applyRewriteCoaching,
  createRewriteRun,
  evaluateRewriteAchievements,
  rewriteAwards,
  rewriteNextUserFixture,
  rewriteRunSummary,
} from '@hoop-rush/engine';
import type { RewriteProgress } from './rewrite-worker-protocol.js';
import { createRewriteWorkerRunner } from './rewrite-worker-runner.js';
import { loadRewriteCatalog } from './rewrite-catalog.js';
import { getEraSimulationProfile, getManifest } from '#lib/data.js';
import { errorMessageOf } from '#lib/errors.js';
import { isLiteMode } from '#lib/device-capabilities.js';
import { newSeasonId, randomUUID, seasonRootSeed } from '#lib/ids.js';
import { getPersistence, type Persistence } from '#lib/persistence.js';
import { sleep } from '#lib/sleep.js';
import { findPlayer, teamOf, teamName, userGameResult } from './rewrite-presentation.js';
import {
  buildRewriteRunSummary,
  type RewriteRunSummary,
  type RewriteRunSummaryHint,
} from '@hoop-rush/persistence';

export interface RewriteBlockGame {
  readonly game: RewriteGameResult;
  readonly phase: 'regular' | 'playoff';
  readonly opponentTeamId: string;
  readonly opponentName: string;
  readonly opponentAbbreviation: string;
  readonly won: boolean;
  readonly userPoints: number;
  readonly opponentPoints: number;
  readonly record: { readonly wins: number; readonly losses: number };
  readonly roundLabel: string | null;
}

export interface RewriteBlockRace {
  readonly id: string;
  readonly title: string;
  readonly leader: string;
  readonly playerId: string | null;
  readonly teamId: string;
  readonly teamName: string;
  readonly line: string;
  readonly movement: 'up' | 'down' | 'same' | 'new';
}

export interface RewriteBlockInjury {
  readonly playerId: string;
  readonly playerName: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly label: string;
  readonly gamesRemaining: number;
  readonly isUserTeam: boolean;
}

export interface RewriteBlockTiredPlayer {
  readonly playerId: string;
  readonly playerName: string;
  readonly fatigue: number;
}

export interface RewriteBlockReport {
  readonly kind: 'regular' | 'playoff';
  readonly simulatedSlots: number;
  readonly games: readonly RewriteBlockGame[];
  readonly injuries: readonly RewriteBlockInjury[];
  readonly tiredPlayers: readonly RewriteBlockTiredPlayer[];
  readonly races: readonly RewriteBlockRace[];
  readonly trainingLoad: number;
  readonly mastery: number;
  readonly identityFit: number;
  readonly newMilestones: readonly string[];
}

export interface RewriteControllerDependencies {
  readonly loadCatalog?: typeof loadRewriteCatalog;
  readonly repositories?: Persistence;
  readonly createWorker?: typeof createRewriteWorkerRunner;
  readonly loadManifest?: typeof getManifest;
  readonly loadEraProfile?: typeof getEraSimulationProfile;
  readonly now?: () => string;
}

const RACE_AWARD_IDS = ['mvp', 'dpoy', 'rookie-of-the-year', 'scoring-champ'] as const;

export class RewriteController {
  catalog = $state.raw<RewriteCatalog | null>(null);
  /** Compact per-run summaries; full states load only for the opened run. */
  runs = $state.raw<readonly RewriteRunSummary[]>([]);
  activeRunId = $state.raw<string | null>(null);
  activeRun = $state.raw<RewriteRunState | null>(null);
  busy = $state(false);
  simulating = $state(false);
  simSpeed = $state<'normal' | 'fast'>('normal');
  stopRequested = $state(false);
  simTargetSlot = $state<number | null>(null);
  progress = $state.raw<RewriteProgress | null>(null);
  blockReport = $state.raw<RewriteBlockReport | null>(null);
  error = $state<string | null>(null);
  loaded = $state(false);

  #disposed = false;
  #loadCatalog: typeof loadRewriteCatalog;
  #repositories: Persistence;
  #createWorker: typeof createRewriteWorkerRunner;
  #loadManifest: typeof getManifest;
  #loadEraProfile: typeof getEraSimulationProfile;
  #now: () => string;
  #worker: ReturnType<typeof createRewriteWorkerRunner> | null = null;
  #coachingPersistRunning = false;
  #pendingCoachingState: RewriteRunState | null = null;
  #pendingCoachingSeq = 0;
  #coachingSeq = 0;
  #coachingWaiters: Array<{ seq: number; resolve: () => void }> = [];
  #coachingRollbackState: RewriteRunState | null = null;

  constructor(dependencies: RewriteControllerDependencies = {}) {
    this.#loadCatalog = dependencies.loadCatalog ?? loadRewriteCatalog;
    this.#repositories = dependencies.repositories ?? getPersistence();
    this.#createWorker = dependencies.createWorker ?? createRewriteWorkerRunner;
    this.#loadManifest = dependencies.loadManifest ?? getManifest;
    this.#loadEraProfile = dependencies.loadEraProfile ?? getEraSimulationProfile;
    this.#now = dependencies.now ?? (() => new Date().toISOString());
  }

  dispose(): void {
    this.#disposed = true;
    this.#worker?.dispose();
  }

  // Predicate accessors keep post-await disposal/stop checks from being
  // over-narrowed to literal types by control-flow analysis.
  #isDisposed(): boolean {
    return this.#disposed;
  }

  #isStopRequested(): boolean {
    return this.stopRequested;
  }

  scenario(scenarioId: string): RewriteScenario | null {
    return this.catalog?.scenarios.find((scenario) => scenario.id === scenarioId) ?? null;
  }

  activeScenario(): RewriteScenario | null {
    return this.activeRun === null ? null : this.scenario(this.activeRun.scenarioId);
  }

  scenarioForRun(run: RewriteRunState): RewriteScenario | null {
    return this.scenario(run.scenarioId);
  }

  clearError(): void {
    this.error = null;
  }

  clearBlockReport(): void {
    this.blockReport = null;
  }

  setSimSpeed(speed: 'normal' | 'fast'): void {
    this.simSpeed = speed;
  }

  requestStopSim(): void {
    if (this.simulating) this.stopRequested = true;
  }

  async load(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.error = null;
    try {
      const [catalog, activeId] = await Promise.all([
        this.#loadCatalog(),
        this.#repositories.rewriteRepository.loadActiveRunId(),
      ]);
      if (this.#isDisposed()) return;
      this.catalog = catalog;
      // Legacy runs without a stored summary project their scenario-derived
      // fields from the state the repository already read; nothing is written.
      const runs = await this.#repositories.rewriteRepository.listRunSummaries((state) =>
        this.#hintFor(state),
      );
      if (this.#isDisposed()) return;
      this.runs = runs;
      const pointer =
        activeId !== null && runs.some((run) => run.runId === activeId) ? activeId : null;
      this.activeRunId = pointer;
      this.activeRun =
        pointer === null ? null : await this.#repositories.rewriteRepository.loadRun(pointer);
      if (this.#disposed) return;
      if (pointer !== null && this.activeRun === null) this.activeRunId = null;
      this.loaded = true;
    } catch (error) {
      if (!this.#disposed) this.error = errorMessageOf(error);
    } finally {
      this.busy = false;
    }
  }

  async refreshRuns(): Promise<void> {
    const summaries = await this.#repositories.rewriteRepository.listRunSummaries((state) =>
      this.#hintFor(state),
    );
    if (this.#isDisposed()) return;
    this.runs = summaries;
    if (this.activeRunId !== null) {
      const active = await this.#repositories.rewriteRepository.loadRun(this.activeRunId);
      if (!this.#isDisposed() && active !== null) this.activeRun = active;
    }
  }

  async startScenario(scenarioId: string): Promise<void> {
    if (this.busy || this.simulating) return;
    const scenario = this.scenario(scenarioId);
    if (scenario === null) return;
    this.busy = true;
    this.error = null;
    try {
      const nowIso = this.#now();
      const state = createRewriteRun({
        runId: String(newSeasonId('rewrite')),
        runSeed: seasonRootSeed(),
        scenario,
        nowIso,
      });
      await this.#repositories.rewriteRepository.activateNewRun(
        state,
        summaryHintFor(state, scenario),
      );
      if (this.#disposed) return;
      this.upsertRun(state);
      this.activeRunId = state.runId;
      this.activeRun = state;
      this.blockReport = null;
    } catch (error) {
      if (!this.#disposed) this.error = errorMessageOf(error);
    } finally {
      this.busy = false;
    }
  }

  async openRun(runId: string): Promise<void> {
    if (this.busy || this.simulating) return;
    this.error = null;
    try {
      // Fresh read inside the activating transaction: a cached copy can be
      // stale, and a run deleted in the meantime must not be resurrected.
      const run = await this.#repositories.rewriteRepository.activateExistingRun(runId);
      if (run === null) throw new Error('That Rewrite save could not be found.');
      if (this.#disposed) return;
      this.activeRunId = run.runId;
      this.activeRun = run;
      this.blockReport = null;
      this.upsertRun(run);
    } catch (error) {
      if (!this.#disposed) this.error = errorMessageOf(error);
    }
  }

  backToShelf(): void {
    this.activeRun = null;
    this.blockReport = null;
    this.error = null;
  }

  async abandonRun(runId: string): Promise<void> {
    if (this.busy || this.simulating) return;
    this.busy = true;
    this.error = null;
    try {
      await this.#repositories.rewriteRepository.deleteRun(runId);
      if (this.#disposed) return;
      this.runs = this.runs.filter((run) => run.runId !== runId);
      if (this.activeRunId === runId) {
        this.activeRunId = null;
        this.activeRun = null;
      }
      this.blockReport = null;
    } catch (error) {
      if (!this.#disposed) this.error = errorMessageOf(error);
    } finally {
      this.busy = false;
    }
  }

  async saveCoaching(coaching: RewriteCoaching): Promise<void> {
    const run = this.activeRun;
    const scenario = this.activeScenario();
    if (run === null || scenario === null || this.simulating) return;
    this.error = null;
    if (!this.#coachingPersistRunning && this.#pendingCoachingState === null) {
      this.#coachingRollbackState = run;
    }
    const next = applyRewriteCoaching(run, scenario, coaching, this.#now());
    // Optimistic: the board (and its recomputed minute plan) updates instantly,
    // and rapid edits accumulate on this state instead of racing stale saves.
    // Persists are serialized and coalesced to the latest snapshot below.
    this.activeRun = next;
    this.upsertRun(next);
    await this.#enqueueCoachingPersist(next);
  }

  #enqueueCoachingPersist(state: RewriteRunState): Promise<void> {
    this.#coachingSeq += 1;
    const seq = this.#coachingSeq;
    this.#pendingCoachingState = state;
    this.#pendingCoachingSeq = seq;
    const done = new Promise<void>((resolve) => {
      this.#coachingWaiters.push({ seq, resolve });
    });
    void this.#drainCoachingPersists();
    return done;
  }

  #resolveCoachingWaiters(throughSeq: number): void {
    const remaining: Array<{ seq: number; resolve: () => void }> = [];
    for (const waiter of this.#coachingWaiters) {
      if (waiter.seq <= throughSeq) waiter.resolve();
      else remaining.push(waiter);
    }
    this.#coachingWaiters = remaining;
  }

  async #drainCoachingPersists(): Promise<void> {
    if (this.#coachingPersistRunning) return;
    this.#coachingPersistRunning = true;
    try {
      while (this.#pendingCoachingState !== null) {
        const state = this.#pendingCoachingState;
        const seq = this.#pendingCoachingSeq;
        this.#pendingCoachingState = null;
        while (this.simulating && !this.#disposed) {
          await sleep(25);
        }
        if (this.#disposed) {
          this.#resolveCoachingWaiters(seq);
          return;
        }
        try {
          await this.#persist(state);
          if (this.#isDisposed()) return;
          this.#coachingRollbackState = state;
          this.#resolveCoachingWaiters(seq);
        } catch (error) {
          this.#pendingCoachingState = null;
          if (!this.#isDisposed()) {
            this.error = errorMessageOf(error);
            const rollback = this.#coachingRollbackState;
            if (rollback !== null && this.activeRun?.runId === rollback.runId) {
              this.activeRun = rollback;
              this.upsertRun(rollback);
            }
          }
          this.#resolveCoachingWaiters(Number.POSITIVE_INFINITY);
          return;
        }
      }
    } finally {
      this.#coachingPersistRunning = false;
      if (!this.#disposed && this.#pendingCoachingState !== null) {
        void this.#drainCoachingPersists();
      }
    }
  }

  async setTier(playerId: string, tier: RewriteTier): Promise<void> {
    const run = this.activeRun;
    if (run === null) return;
    // Changing a player's role tier releases any manual minute pin for that player.
    let nextTargets: Record<string, number> | undefined;
    if (run.coaching.minuteTargets !== undefined) {
      nextTargets = {};
      for (const [targetPlayerId, minutes] of Object.entries(run.coaching.minuteTargets)) {
        if (targetPlayerId !== playerId) nextTargets[targetPlayerId] = minutes;
      }
    }
    await this.saveCoaching({
      ...run.coaching,
      tiers: { ...run.coaching.tiers, [playerId]: tier },
      ...(nextTargets !== undefined && Object.keys(nextTargets).length > 0
        ? { minuteTargets: nextTargets }
        : {}),
    });
  }

  async setPlayerMinutes(playerId: string, minutes: number): Promise<void> {
    const run = this.activeRun;
    if (run === null) return;
    const clamped = Math.round(Math.min(40, Math.max(0, minutes)));
    const nextTargets: Record<string, number> = { ...(run.coaching.minuteTargets ?? {}) };
    nextTargets[playerId] = clamped;
    await this.saveCoaching({
      ...run.coaching,
      minuteTargets: nextTargets,
    });
  }

  async resetMinutes(): Promise<void> {
    const run = this.activeRun;
    if (run === null || !run.coaching.minuteTargets) return;
    const { minuteTargets: _dropped, ...rest } = run.coaching;
    void _dropped;
    await this.saveCoaching(rest);
  }

  #withMinuteTargets(coaching: RewriteCoaching, targets: Record<string, number>): RewriteCoaching {
    if (Object.keys(targets).length === 0) {
      const { minuteTargets: _dropped, ...rest } = coaching;
      void _dropped;
      return rest;
    }
    return { ...coaching, minuteTargets: targets };
  }

  async clearPlayerMinutes(playerId: string): Promise<void> {
    const run = this.activeRun;
    if (run === null || run.coaching.minuteTargets?.[playerId] === undefined) return;
    const nextTargets: Record<string, number> = {};
    for (const [targetPlayerId, minutes] of Object.entries(run.coaching.minuteTargets)) {
      if (targetPlayerId !== playerId) nextTargets[targetPlayerId] = minutes;
    }
    await this.saveCoaching(this.#withMinuteTargets(run.coaching, nextTargets));
  }

  async setMinuteTargets(targets: Record<string, number>): Promise<void> {
    const run = this.activeRun;
    if (run === null) return;
    const clamped: Record<string, number> = {};
    for (const [playerId, minutes] of Object.entries(targets)) {
      clamped[playerId] = Math.round(Math.min(40, Math.max(0, minutes)));
    }
    await this.saveCoaching(this.#withMinuteTargets(run.coaching, clamped));
  }

  async setEmphasisOverride(emphasis: RewriteEmphasis | null): Promise<void> {
    const run = this.activeRun;
    const scenario = this.activeScenario();
    if (run === null || scenario === null || this.simulating) return;
    this.error = null;
    try {
      let next: RewriteRunState;
      if (emphasis === null) {
        next = { ...run, emphasisOverride: null, updatedAtIso: this.#now() };
      } else {
        const fixture = rewriteNextUserFixture(run, scenario);
        if (fixture === null) throw new Error('There is no next game to set an emphasis for.');
        next = {
          ...run,
          emphasisOverride: { gameId: fixture.gameId, emphasis },
          updatedAtIso: this.#now(),
        };
      }
      await this.#persist(next);
      if (this.#disposed) return;
      this.activeRun = next;
      this.upsertRun(next);
    } catch (error) {
      if (!this.#disposed) this.error = errorMessageOf(error);
    }
  }

  async simulateRegular(count: 1 | 10): Promise<void> {
    const run = this.activeRun;
    if (run === null) return;
    await this.simulateRegularToSlot(Math.min(82, run.completedRegularSlots + count));
  }

  /**
   * Simulates regular-season games one slot at a time using the same deterministic
   * worker call so the Calendar, Record, Date, and History Pace bar advance live
   * like NBA 2K MyNBA, with clean Stop/Pause and safe mid-run persistence.
   */
  async simulateRegularToSlot(targetSlot: number): Promise<void> {
    if (this.busy || this.simulating) return;
    const run = this.activeRun;
    const scenario = this.activeScenario();
    if (run === null || scenario === null) return;
    if (run.status !== 'active' || run.completedRegularSlots >= 82) return;

    const clampedTarget = Math.min(
      82,
      Math.max(run.completedRegularSlots + 1, Math.floor(targetSlot)),
    );
    const total = clampedTarget - run.completedRegularSlots;
    if (total <= 0) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.simulating = true;
    this.stopRequested = false;
    this.simTargetSlot = clampedTarget;
    this.error = null;
    this.progress = { completed: 0, total };
    this.blockReport = null;

    const before = run;
    let current = run;
    let completed = 0;

    try {
      const profile = await this.#profileFor(scenario);
      const worker = (this.#worker ??= this.#createWorker());

      while (current.completedRegularSlots < clampedTarget && current.status === 'active') {
        if (this.#isDisposed() || this.#isStopRequested()) break;
        const gamesBefore = current.games.length;
        const slot = current.completedRegularSlots + 1;
        const next = await worker.simulateRegular(current, scenario, profile, 1);
        completed += 1;
        current = next;

        const userGame = current.games
          .slice(gamesBefore)
          .find(
            (game) => game.homeTeamId === scenario.teamId || game.awayTeamId === scenario.teamId,
          );
        const userHome = userGame?.homeTeamId === scenario.teamId;
        const opponentId =
          userGame === undefined ? null : userHome ? userGame.awayTeamId : userGame.homeTeamId;
        const opponent =
          opponentId === null
            ? undefined
            : scenario.teams.find((team) => team.teamId === opponentId);

        if (!this.#isDisposed()) {
          this.activeRun = current;
          this.upsertRun(current);
          this.progress = {
            completed,
            total,
            ...(userGame === undefined || opponent === undefined
              ? {}
              : {
                  latest: {
                    slot,
                    userGameId: userGame.gameId,
                    opponentAbbreviation: opponent.abbreviation,
                    userPoints: userHome ? userGame.homePoints : userGame.awayPoints,
                    opponentPoints: userHome ? userGame.awayPoints : userGame.homePoints,
                    won: userHome
                      ? userGame.homePoints > userGame.awayPoints
                      : userGame.awayPoints > userGame.homePoints,
                  },
                }),
          };
        }

        // Periodic checkpoint on long stretches so reloading never loses progress
        if (completed % 5 === 0 || current.completedRegularSlots >= clampedTarget) {
          await this.#persist(current);
        }

        // Pace multi-game stretches so the calendar ticks visibly like NBA 2K
        if (
          total > 1 &&
          current.completedRegularSlots < clampedTarget &&
          !this.#isStopRequested() &&
          !this.#isDisposed() &&
          this.simSpeed === 'normal' &&
          !isLiteMode() &&
          !reducedMotion
        ) {
          const delayMs = total <= 10 ? 260 : total <= 25 ? 170 : 100;
          await sleep(delayMs);
        }
      }

      if (current !== before) {
        await this.#persist(current);
        if (!this.#disposed) {
          this.activeRun = current;
          this.upsertRun(current);
          // Single-game sims stay inline in the calendar matchup strip; the
          // blocking block report is reserved for multi-game stretches and
          // the season-finale game.
          const simulatedSlots = current.completedRegularSlots - before.completedRegularSlots;
          this.blockReport =
            simulatedSlots > 1 || current.status === 'completed'
              ? buildBlockReport(before, current, scenario, 'regular')
              : null;
          if (current.status === 'completed') await this.#awardAchievements(current, scenario);
        }
      }
    } catch (error) {
      if (current !== before) {
        await this.#persist(current).catch(() => undefined);
      }
      // A cancelled worker job (stop/dispose) is expected, not a failure to report.
      const message = errorMessageOf(error);
      if (!this.#disposed && !message.startsWith('cancelled:')) this.error = message;
    } finally {
      this.simulating = false;
      this.stopRequested = false;
      this.simTargetSlot = null;
      this.progress = null;
    }
  }

  async simulatePlayoffGame(): Promise<void> {
    if (this.busy || this.simulating) return;
    const run = this.activeRun;
    const scenario = this.activeScenario();
    if (run === null || scenario === null) return;
    if (run.status !== 'active' || run.completedRegularSlots < 82) return;
    this.simulating = true;
    this.error = null;
    this.progress = { completed: 0, total: 1 };
    this.blockReport = null;
    try {
      const profile = await this.#profileFor(scenario);
      const worker = (this.#worker ??= this.#createWorker());
      const before = run;
      const next = await worker.simulatePlayoff(run, scenario, profile, (progress) => {
        if (!this.#disposed) this.progress = progress;
      });
      const report = buildBlockReport(before, next, scenario, 'playoff');
      await this.#persist(next);
      if (this.#disposed) return;
      this.activeRun = next;
      this.upsertRun(next);
      // A single playoff game updates the bracket inline; only the
      // season-finale report is blocking.
      this.blockReport = next.status === 'completed' ? report : null;
      if (next.status === 'completed') await this.#awardAchievements(next, scenario);
    } catch (error) {
      if (!this.#disposed) this.error = errorMessageOf(error);
    } finally {
      this.simulating = false;
      this.progress = null;
    }
  }

  /**
   * Simulates the user's current playoff series one game at a time so the
   * symmetrical bracket scores tick live until the series ends (or user hits STOP).
   */
  async simulatePlayoffSeries(): Promise<void> {
    if (this.busy || this.simulating) return;
    const run = this.activeRun;
    const scenario = this.activeScenario();
    if (run === null || scenario === null) return;
    if (run.status !== 'active' || run.completedRegularSlots < 82) return;

    const findActiveUserSeries = (state: RewriteRunState) => {
      for (const s of state.playoffs.series) {
        if (s.highTeamId !== scenario.teamId && s.lowTeamId !== scenario.teamId) continue;
        const needed = s.round === 1 && scenario.firstRoundBestOf === 5 ? 3 : 4;
        const highWins = s.games.filter((g) => g.winnerTeamId === s.highTeamId).length;
        const lowWins = s.games.filter((g) => g.winnerTeamId === s.lowTeamId).length;
        if (highWins < needed && lowWins < needed) return s;
      }
      return null;
    };

    const startingSeries = findActiveUserSeries(run);
    const targetSeriesId = startingSeries?.seriesId ?? null;
    const maxGames =
      startingSeries !== null
        ? (startingSeries.round === 1 && scenario.firstRoundBestOf === 5 ? 5 : 7) -
          startingSeries.games.length
        : 7;
    const total = Math.max(1, maxGames);

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.simulating = true;
    this.stopRequested = false;
    this.error = null;
    this.progress = { completed: 0, total };
    this.blockReport = null;

    const before = run;
    let current = run;
    let completed = 0;

    try {
      const profile = await this.#profileFor(scenario);
      const worker = (this.#worker ??= this.#createWorker());

      // Guard against unexpected stalls while advancing sibling series.
      for (let step = 0; step < 12; step += 1) {
        if (this.#isDisposed() || this.#isStopRequested()) break;
        if (current.status !== 'active') break;

        const gamesBefore = current.games.length;
        const next = await worker.simulatePlayoff(current, scenario, profile);
        current = next;

        const userGame = current.games
          .slice(gamesBefore)
          .find(
            (game) =>
              game.phase === 'playoff' &&
              (game.homeTeamId === scenario.teamId || game.awayTeamId === scenario.teamId),
          );
        if (userGame !== undefined) completed += 1;

        const userHome = userGame?.homeTeamId === scenario.teamId;
        const opponentId =
          userGame === undefined ? null : userHome ? userGame.awayTeamId : userGame.homeTeamId;
        const opponent =
          opponentId === null
            ? undefined
            : scenario.teams.find((team) => team.teamId === opponentId);

        if (!this.#isDisposed()) {
          this.activeRun = current;
          this.upsertRun(current);
          this.progress = {
            completed: Math.min(total, completed),
            total,
            ...(userGame === undefined || opponent === undefined
              ? {}
              : {
                  latest: {
                    slot: 0,
                    userGameId: userGame.gameId,
                    opponentAbbreviation: opponent.abbreviation,
                    userPoints: userHome ? userGame.homePoints : userGame.awayPoints,
                    opponentPoints: userHome ? userGame.awayPoints : userGame.homePoints,
                    won: userHome
                      ? userGame.homePoints > userGame.awayPoints
                      : userGame.awayPoints > userGame.homePoints,
                  },
                }),
          };
        }

        // Stop as soon as the tracked series concludes (or season finishes).
        if (current.status !== 'active') break;
        if (targetSeriesId !== null) {
          const tracked = current.playoffs.series.find((s) => s.seriesId === targetSeriesId);
          if (tracked !== undefined) {
            const needed = tracked.round === 1 && scenario.firstRoundBestOf === 5 ? 3 : 4;
            const highWins = tracked.games.filter(
              (g) => g.winnerTeamId === tracked.highTeamId,
            ).length;
            const lowWins = tracked.games.filter(
              (g) => g.winnerTeamId === tracked.lowTeamId,
            ).length;
            if (highWins >= needed || lowWins >= needed) break;
          }
        } else if (findActiveUserSeries(current) !== null) {
          // Was catching up between rounds; stop once the next series is ready.
          break;
        }

        if (
          !this.#isStopRequested() &&
          !this.#isDisposed() &&
          this.simSpeed === 'normal' &&
          !isLiteMode() &&
          !reducedMotion
        ) {
          await sleep(280);
        }
      }

      if (current !== before) {
        await this.#persist(current);
        if (!this.#disposed) {
          this.activeRun = current;
          this.upsertRun(current);
          this.blockReport =
            completed > 1 || current.status === 'completed'
              ? buildBlockReport(before, current, scenario, 'playoff')
              : null;
          if (current.status === 'completed') await this.#awardAchievements(current, scenario);
        }
      }
    } catch (error) {
      if (current !== before) {
        await this.#persist(current).catch(() => undefined);
      }
      if (!this.#disposed) this.error = errorMessageOf(error);
    } finally {
      this.simulating = false;
      this.stopRequested = false;
      this.progress = null;
    }
  }

  #hintFor(state: RewriteRunState): RewriteRunSummaryHint {
    const scenario = this.scenario(state.scenarioId);
    return scenario === null ? {} : summaryHintFor(state, scenario);
  }

  async #persist(state: RewriteRunState): Promise<void> {
    await this.#repositories.rewriteRepository.saveRun(state, this.#hintFor(state));
  }

  upsertRun(state: RewriteRunState): void {
    const summary = buildRewriteRunSummary(state, this.#hintFor(state));
    const others = this.runs.filter((run) => run.runId !== summary.runId);
    this.runs = [summary, ...others].sort((left, right) =>
      right.updatedAtIso.localeCompare(left.updatedAtIso),
    );
  }

  async #profileFor(scenario: RewriteScenario): Promise<EraSimulationProfile> {
    // Manifest and era-profile loads are already promise-cached downstream
    // (`loadManifestAsset`), so no local cache is needed here.
    const manifest = await this.#loadManifest();
    const entry = manifest.eraSimulationProfiles.find(
      (profile) => profile.eraId === scenario.eraId,
    );
    if (entry === undefined) {
      throw new Error(`The ${scenario.eraId} simulation profile is unavailable.`);
    }
    return this.#loadEraProfile(entry);
  }

  async #awardAchievements(state: RewriteRunState, scenario: RewriteScenario): Promise<void> {
    try {
      const unlocks = evaluateRewriteAchievements(state, scenario);
      if (unlocks.length === 0) return;
      const profiles = this.#repositories.profileRepository;
      const bindingId = `rewrite:${state.runId}`;
      if ((await profiles.loadBound(bindingId)) === null) {
        await profiles.initialize(randomUUID());
        await profiles.bind(bindingId);
      }
      await profiles.awardAchievements(bindingId, 'rewrite-season', unlocks);
    } catch {
      // Achievement persistence never blocks the season report.
    }
  }
}

function roundLabelOf(game: RewriteGameResult): string | null {
  if (game.phase !== 'playoff' || game.round === null) return null;
  if (game.round === 1) return 'First Round';
  if (game.round === 2) return 'Conference Semifinals';
  if (game.round === 3) return 'Conference Finals';
  return 'Finals';
}

function buildBlockReport(
  before: RewriteRunState,
  after: RewriteRunState,
  scenario: RewriteScenario,
  kind: 'regular' | 'playoff',
): RewriteBlockReport {
  const newGames = after.games.slice(before.games.length);
  const userTeamId = scenario.teamId;
  const userGames = newGames.filter(
    (game) =>
      (game.phase === 'regular' &&
        game.slot > before.completedRegularSlots &&
        game.slot <= after.completedRegularSlots) ||
      (game.phase === 'playoff' &&
        (game.homeTeamId === userTeamId || game.awayTeamId === userTeamId)),
  );
  let runWins = 0;
  let runLosses = 0;
  for (const game of before.games) {
    if (game.phase !== 'regular') continue;
    const result = userGameResult(game, userTeamId);
    if (result === null) continue;
    if (result.won) runWins += 1;
    else runLosses += 1;
  }
  // Track running playoff series wins/losses for each seriesId so postseason rows
  // display "2–0", "3–0", "3–1", "4–1" instead of repeating the regular-season record.
  const seriesRunning = new Map<string, { wins: number; losses: number }>();
  for (const game of before.games) {
    if (game.phase !== 'playoff' || game.seriesId === null) continue;
    const result = userGameResult(game, userTeamId);
    if (result === null) continue;
    const cur = seriesRunning.get(game.seriesId) ?? { wins: 0, losses: 0 };
    if (result.won) cur.wins += 1;
    else cur.losses += 1;
    seriesRunning.set(game.seriesId, cur);
  }
  const games: RewriteBlockGame[] = [];
  for (const game of userGames) {
    const side = game.homeTeamId === userTeamId ? 'home' : 'away';
    const result = userGameResult(game, userTeamId);
    if (result === null) continue;
    let rowRecord: { wins: number; losses: number };
    if (game.phase === 'regular') {
      if (result.won) runWins += 1;
      else runLosses += 1;
      rowRecord = { wins: runWins, losses: runLosses };
    } else if (game.seriesId !== null) {
      const cur = seriesRunning.get(game.seriesId) ?? { wins: 0, losses: 0 };
      if (result.won) cur.wins += 1;
      else cur.losses += 1;
      seriesRunning.set(game.seriesId, cur);
      rowRecord = { wins: cur.wins, losses: cur.losses };
    } else {
      rowRecord = { wins: runWins, losses: runLosses };
    }
    const opponentTeamId = side === 'home' ? game.awayTeamId : game.homeTeamId;
    const opponent = teamOf(scenario, opponentTeamId);
    games.push({
      game,
      phase: game.phase,
      opponentTeamId,
      opponentName: opponent.displayName,
      opponentAbbreviation: opponent.abbreviation,
      won: result.won,
      userPoints: result.userPoints,
      opponentPoints: result.opponentPoints,
      record: rowRecord,
      roundLabel: roundLabelOf(game),
    });
  }

  const injuries: RewriteBlockInjury[] = [];
  for (const [teamId, teamHealth] of Object.entries(after.health)) {
    const prior = before.health[teamId];
    for (const [playerId, health] of Object.entries(teamHealth.players)) {
      const priorHealth = prior?.players[playerId];
      const increased =
        priorHealth === undefined
          ? health.injuryGamesRemaining > 0
          : health.injuryGamesRemaining > priorHealth.injuryGamesRemaining;
      if (!increased || health.injuryGamesRemaining <= 0) continue;
      const found = findPlayer(scenario, playerId);
      injuries.push({
        playerId: found?.player.playerId ?? playerId,
        playerName: found?.player.displayName ?? playerId,
        teamId,
        teamName: teamName(scenario, teamId),
        label: health.injuryLabel ?? 'Injury',
        gamesRemaining: health.injuryGamesRemaining,
        isUserTeam: teamId === userTeamId,
      });
    }
  }
  injuries.sort(
    (left, right) =>
      Number(right.isUserTeam) - Number(left.isUserTeam) ||
      right.gamesRemaining - left.gamesRemaining,
  );

  const userHealth = after.health[userTeamId];
  const tiredPlayers = Object.entries(userHealth?.players ?? {})
    .filter(([, health]) => health.fatigue >= 60 && health.injuryGamesRemaining === 0)
    .map(([playerId, health]) => ({
      playerId,
      playerName: findPlayer(scenario, playerId)?.player.displayName ?? playerId,
      fatigue: health.fatigue,
    }))
    .sort((left, right) => right.fatigue - left.fatigue)
    .slice(0, 6);

  const races = raceMovement(before, after, scenario);

  const newMilestones: string[] = [];
  const previousSummary =
    before.completedRegularSlots > 0 && before.status === 'completed'
      ? rewriteRunSummary(before, scenario)
      : null;
  const nextSummary = after.status === 'completed' ? rewriteRunSummary(after, scenario) : null;
  if (
    nextSummary !== null &&
    (previousSummary === null || previousSummary.grade !== nextSummary.grade)
  ) {
    newMilestones.push(
      nextSummary.grade === 'rewrote'
        ? 'History rewritten.'
        : nextSummary.grade === 'matched'
          ? 'History matched.'
          : 'Fell short of history.',
    );
  }
  if (after.completedRegularSlots >= 82 && before.completedRegularSlots < 82) {
    newMilestones.push('Regular season complete. Postseason bracket set.');
  }
  const regWinsAfter = regularWinsOf(after, userTeamId);
  const regWinsBefore = regularWinsOf(before, userTeamId);
  if (regWinsBefore <= scenario.realWins && regWinsAfter > scenario.realWins) {
    newMilestones.push(`Passed the real ${String(scenario.realWins)}-win benchmark.`);
  }
  if (after.completedRegularSlots >= 82 && before.completedRegularSlots < 82) {
    const beforeAwards = rewriteAwards(before, scenario);
    void beforeAwards;
  }

  return {
    kind,
    simulatedSlots: Math.max(0, after.completedRegularSlots - before.completedRegularSlots),
    games,
    injuries: injuries.slice(0, 8),
    tiredPlayers,
    races,
    trainingLoad: after.health[userTeamId]?.trainingLoad ?? 0,
    mastery: after.playbookMastery,
    identityFit: after.identityFit,
    newMilestones,
  };
}

function regularWinsOf(state: RewriteRunState, teamId: string): number {
  let wins = 0;
  for (const game of state.games) {
    if (game.phase !== 'regular') continue;
    const result = userGameResult(game, teamId);
    if (result?.won) wins += 1;
  }
  return wins;
}

function raceMovement(
  before: RewriteRunState,
  after: RewriteRunState,
  scenario: RewriteScenario,
): readonly RewriteBlockRace[] {
  const beforeAwards = new Map(
    rewriteAwards(before, scenario).awards.map((award) => [award.id, award]),
  );
  const afterAwards = rewriteAwards(after, scenario).awards;
  const races: RewriteBlockRace[] = [];
  for (const id of RACE_AWARD_IDS) {
    const next = afterAwards.find((award) => award.id === id);
    if (next === undefined) continue;
    const leader = next.winner ?? next.candidates[0] ?? null;
    if (leader === null) continue;
    const prior = beforeAwards.get(id);
    const priorLeader = prior === undefined ? null : (prior.winner ?? prior.candidates[0] ?? null);
    const movement: RewriteBlockRace['movement'] =
      priorLeader === null
        ? 'new'
        : priorLeader.playerId === leader.playerId && priorLeader.displayName === leader.displayName
          ? 'same'
          : (() => {
              const priorRank = prior?.candidates.findIndex(
                (candidate) =>
                  candidate.playerId === leader.playerId &&
                  candidate.displayName === leader.displayName,
              );
              if (priorRank === undefined || priorRank < 0) return 'new';
              return priorRank > next.candidates.findIndex((candidate) => candidate === leader)
                ? 'up'
                : 'down';
            })();
    races.push({
      id,
      title: next.title,
      leader: leader.displayName,
      playerId: leader.playerId,
      teamId: leader.teamId,
      teamName: leader.teamName,
      line: leader.statLine,
      movement,
    });
  }
  return races;
}

function summaryHintFor(state: RewriteRunState, scenario: RewriteScenario): RewriteRunSummaryHint {
  const summary = rewriteRunSummary(state, scenario);
  return {
    userTeamId: scenario.teamId,
    regularWins: summary.wins,
    regularLosses: summary.losses,
    grade: state.status === 'completed' ? summary.grade : null,
    directiveMet: summary.directiveMet,
    revisionist: summary.revisionist,
    champion: summary.champion,
  };
}

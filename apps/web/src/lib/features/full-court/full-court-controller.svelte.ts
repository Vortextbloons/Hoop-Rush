import {
  FullCourtAdvanceSession,
  advanceFullCourtPlayoffs,
  advanceFullCourtSeasonSlot,
  archiveFullCourtRun,
  fullCourtNextUserFixture,
  fullCourtRotationInputForPlan,
  saveFullCourtBlueprint,
  saveFullCourtCoaching,
  startFullCourtPlayoffs,
  startFullCourtSeason,
  submitFullCourtDraftCommand,
  type FullCourtAdvanceOptions,
  type FullCourtAdvancePlayoffCommandInput,
  type FullCourtAdvancePlayoffState,
  type FullCourtAdvanceSeasonCommandInput,
  type FullCourtAdvanceSeasonState,
  type FullCourtPinnedGamePlan,
  type FullCourtUserFixture,
  type SaveFullCourtBlueprintOptions,
} from '@hoop-rush/application/full-court';
import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  FULL_COURT_DEFAULT_COACHING_PLAN,
  FULL_COURT_NEXT_GAME_PLAN_SCHEMA_VERSION,
  canonicalJson,
  fullCourtDefensiveMatchupsSchema,
  idSchema,
  seasonDigestHex,
  type FullCourtBlueprint,
  type FullCourtCampFocus,
  type FullCourtCoachingPlan,
  type FullCourtCommand,
  type FullCourtDefensiveMatchupAssignment,
  type FullCourtDefensiveMatchups,
  type FullCourtDraftState,
  type FullCourtFilmExploit,
  type FullCourtPlayoffCheckpoint,
  type FullCourtPracticeReport,
  type FullCourtReportKind,
  type FullCourtReportTarget,
  type FullCourtSeasonCheckpoint,
  type FullCourtSeasonScore,
  type FullCourtTactics,
  type FullCourtVariant,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  ENGINE_VERSION,
  buildFullCourtRegularSeason,
  assertFullCourtCoachingRoster,
  fullCourtDraftIndexOf,
  fullCourtPlayoffView,
  fullCourtTrainingCampSeed,
  fullCourtUserNextPlayoffMatchup,
  lockFullCourtPlayoffs,
  validateFullCourtDefensiveMatchups,
  type FullCourtCatalogIndex,
  type FullCourtGameHealthOutcome,
  type FullCourtPerkEffects,
  type FullCourtPlayoffLock,
  type FullCourtPlayoffOpponentPreview,
  type FullCourtSeasonLock,
} from '@hoop-rush/engine';
import { SaveLoadError } from '@hoop-rush/persistence';
import { errorMessageOf } from '#lib/errors.js';
import { newRequestId, newSeasonId, randomUUID, seasonRootSeed } from '#lib/ids.js';
import { getPersistence, type Persistence } from '#lib/persistence.js';
import { loadFullCourtAssets } from './full-court-assets.js';
import { loadFullCourtHealthProfiles } from './full-court-health-profiles.js';
import { resolveFullCourtSeasonLock } from './full-court-season-lock.js';
import {
  fullCourtGameDayReadiness,
  fullCourtResultOf,
  fullCourtSimulationNotice,
  type FullCourtSimulationNotice,
} from './full-court-season-presenter.js';
import {
  awardFullCourtIndividualAchievements,
  awardFullCourtSeasonAchievements,
} from './full-court-profile-achievements.js';
import { createFullCourtWorkerRunner } from './full-court-worker-runner.js';

export interface FullCourtControllerDependencies {
  readonly loadAssets?: typeof loadFullCourtAssets;
  readonly loadHealthProfiles?: typeof loadFullCourtHealthProfiles;
  readonly repositories?: Persistence;
  readonly createWorker?: typeof createFullCourtWorkerRunner;
}

type SeasonState = FullCourtAdvanceSeasonState;
type PlayoffState = FullCourtAdvancePlayoffState;
type PlayedGame = Extract<FullCourtGameHealthOutcome, { kind: 'played' }>;

/** One recorded user game awaiting its broadcast. */
export interface FullCourtPlayback {
  readonly game: PlayedGame;
  readonly userTeamId: string;
  readonly label: string;
  readonly note: string | null;
}

export interface FullCourtSimProgress {
  readonly completed: number;
  readonly total: number;
  readonly latestScore?: FullCourtSeasonScore;
  readonly record?: { readonly wins: number; readonly losses: number };
}

/** One completed user game revealed during a batch simulation. */
export interface FullCourtSimTick {
  readonly gameId: string;
  readonly slot: number;
  readonly opponentTeamId: string;
  readonly userHome: boolean;
  readonly scoreLabel: string;
  readonly won: boolean;
  readonly record: { readonly wins: number; readonly losses: number };
}

const SIM_TICK_LIMIT = 4;

export class FullCourtController {
  index = $state.raw<FullCourtCatalogIndex | null>(null);
  draft = $state.raw<FullCourtDraftState | null>(null);
  season = $state.raw<SeasonState | null>(null);
  playoffs = $state.raw<PlayoffState | null>(null);
  latestGame = $state.raw<PlayedGame | null>(null);
  practice = $state.raw<FullCourtPracticeReport | null>(null);
  /** Film Room exploit chosen for the next user fixture, if any. */
  filmExploit = $state.raw<FullCourtFilmExploit | null>(null);
  /**
   * The one broadcast awaiting a Continue. A watched sim lands here instead of
   * the hub, so the next sim cannot begin until the player closes it.
   */
  playback = $state.raw<FullCourtPlayback | null>(null);
  /** Why the last simulation batch returned control, when it stopped for a decision. */
  notice = $state.raw<FullCourtSimulationNotice | null>(null);
  error = $state<string | null>(null);
  unsupportedSave = $state(false);
  pendingForfeit = $state(false);
  busy = $state(false);
  simulating = $state(false);
  simProgress = $state.raw<FullCourtSimProgress | null>(null);
  /** Recent accepted results, newest first, for the in-place season ticker. */
  simTicker = $state.raw<readonly FullCourtSimTick[]>([]);
  stopRequested = $state(false);
  restingPlayerIds = $state.raw<readonly string[]>([]);
  restingForGameId = $state.raw<string | null>(null);
  defensiveMatchupAssignments = $state.raw<readonly FullCourtDefensiveMatchupAssignment[]>([]);
  defensiveMatchupsForGameId = $state.raw<string | null>(null);
  defensiveMatchupsOpponentId = $state.raw<string | null>(null);

  #disposed = false;
  #assets: Awaited<ReturnType<typeof loadFullCourtAssets>> | null = null;
  #loadAssets: typeof loadFullCourtAssets;
  #loadHealthProfiles: typeof loadFullCourtHealthProfiles;
  #repositories: Persistence;
  #createWorker: typeof createFullCourtWorkerRunner;
  #worker: ReturnType<typeof createFullCourtWorkerRunner> | null = null;
  #progression: FullCourtAdvanceSession;
  #nextGamePlanWrite = Promise.resolve();

  constructor(dependencies: FullCourtControllerDependencies = {}) {
    this.#loadAssets = dependencies.loadAssets ?? loadFullCourtAssets;
    this.#loadHealthProfiles = dependencies.loadHealthProfiles ?? loadFullCourtHealthProfiles;
    this.#repositories = dependencies.repositories ?? getPersistence();
    this.#createWorker = dependencies.createWorker ?? createFullCourtWorkerRunner;
    this.#progression = new FullCourtAdvanceSession({
      advanceSeasonSlot: (input) => this.#advanceSeasonSlot(input),
      advancePlayoffGame: (input) => this.#advancePlayoffGame(input),
      observer: {
        isActive: () => !this.#isDisposed(),
        stopRequested: () => this.stopRequested,
        progress: (completed, total, latestScore) => {
          const season = this.season;
          if (season === null || this.playoffs !== null) {
            this.simProgress = { completed, total };
            return;
          }
          const { userTeamId } = season.lock.season;
          let wins = this.simProgress?.record?.wins ?? 0;
          let losses = this.simProgress?.record?.losses ?? 0;
          if (completed === 0) {
            wins = 0;
            losses = 0;
            for (const score of season.scores) {
              if (score.homeTeamId !== userTeamId && score.awayTeamId !== userTeamId) continue;
              if (fullCourtResultOf(score, userTeamId).won) wins += 1;
              else losses += 1;
            }
          } else if (latestScore !== undefined) {
            if (fullCourtResultOf(latestScore, userTeamId).won) wins += 1;
            else losses += 1;
          }
          const record = { wins, losses };
          if (completed > 0 && latestScore !== undefined) {
            const result = fullCourtResultOf(latestScore, userTeamId);
            const tick: FullCourtSimTick = {
              gameId: latestScore.gameId,
              slot: latestScore.slot,
              opponentTeamId:
                latestScore.homeTeamId === userTeamId
                  ? latestScore.awayTeamId
                  : latestScore.homeTeamId,
              userHome: latestScore.homeTeamId === userTeamId,
              scoreLabel: result.scoreLabel,
              won: result.won,
              record,
            };
            if (!this.simTicker.some((entry) => entry.gameId === tick.gameId)) {
              this.simTicker = [tick, ...this.simTicker].slice(0, SIM_TICK_LIMIT);
            }
          }
          this.simProgress = {
            completed,
            total,
            record,
            ...(latestScore === undefined ? {} : { latestScore }),
          };
        },
        seasonCommitted: (commit) => {
          const season = this.season;
          if (season === null) return;
          this.season = {
            ...season,
            checkpoint: commit.checkpoint,
            scores: [...season.scores, ...commit.scores],
          };
        },
        playoffsCommitted: (state) => {
          this.playoffs = state;
        },
        publishedGame: (game) => {
          this.#publishCommittedUserGame(game);
        },
        clearGamePlan: (input) =>
          this.#clearCommittedGamePlan(input.runId, input.gameId, input.pinned),
        archiveRun: (lock, checkpoint) => this.#archiveCompletedRun(lock, checkpoint),
      },
    });
  }

  dispose(): void {
    this.#disposed = true;
    this.#worker?.dispose();
  }

  #isDisposed(): boolean {
    return this.#disposed;
  }

  load(): Promise<void> {
    return this.#act(async () => {
      const assets = (this.#assets ??= await this.#loadAssets());
      if (this.#isDisposed()) return;
      this.index ??= fullCourtDraftIndexOf(assets.catalog, assets.catalogSource);
      const runId = await this.#repositories.fullCourtDraftRepository.loadActiveRunId();
      if (this.#isDisposed()) return;
      if (runId !== null) await this.#openRun(runId);
    });
  }

  #practiceRunCount = 0;

  startDraft(
    variant: FullCourtVariant = 'standard',
    runSeed: Seed = seasonRootSeed(),
    chaos = false,
  ): Promise<void> {
    return this.#act(async () => {
      if (this.#assets === null) return;
      const runId = idSchema.parse(newRequestId('full-court'));
      await this.#repositories.profileRepository.initialize(randomUUID());
      await this.#repositories.profileRepository.bind(`full-court:${runId}`);
      await this.#submit({
        command: 'create-full-court-draft',
        commandId: newSeasonId('command'),
        runId,
        runSeed,
        variant,
        ...(chaos ? { chaos: true as const } : {}),
        catalog: this.#assets.catalogSource,
      });
      await this.#repositories.fullCourtDraftRepository.saveActiveRunId(runId);
      await this.#openRun(runId);
    });
  }

  abandonRun(): Promise<void> {
    return this.#act(async () => {
      const runId =
        this.draft?.runId ??
        this.season?.lock.season.runId ??
        (await this.#repositories.fullCourtDraftRepository.loadActiveRunId());
      await this.#repositories.fullCourtDraftRepository.clearActiveRunId();
      if (runId !== null) {
        await this.#nextGamePlanWrite;
        await this.#repositories.fullCourtNextGamePlanRepository.clear(runId);
      }
      this.draft = null;
      this.season = null;
      this.playoffs = null;
      this.latestGame = null;
      this.practice = null;
      this.playback = null;
      this.notice = null;
      this.filmExploit = null;
      this.pendingForfeit = false;
      this.#progression.reset();
      this.#clearRest();
      this.#clearDefensiveMatchups();
    });
  }

  editDraft(
    command: 'pick-full-court-player' | 'remove-full-court-player' | 'finish-full-court-draft',
    playerVersionId?: string,
  ): Promise<void> {
    return this.#act(async () => {
      if (this.draft === null) return;
      const stamp = {
        commandId: newSeasonId('command'),
        runId: this.draft.runId,
        expectedRevision: this.draft.revision,
      };
      if (command === 'finish-full-court-draft') {
        await this.#submit({ command, ...stamp });
        await this.#startSeason();
      } else if (playerVersionId !== undefined) {
        await this.#submit({ command, ...stamp, playerVersionId });
      }
    });
  }

  startSeason(): Promise<void> {
    return this.#act(() => this.#startSeason());
  }

  async #startSeason(): Promise<void> {
    const draft = this.draft;
    if (draft?.stage !== 'complete') return;
    const repository = this.#repositories.fullCourtSeasonRepository;
    const existing = await repository.load(draft.runId);
    const lock = await this.#resolveSeasonLock(draft, existing);
    if (this.#isDisposed()) return;
    const checkpoint = await startFullCourtSeason(lock, repository);
    if (this.#isDisposed()) return;
    await this.#restoreSeason(lock, checkpoint);
  }

  startPlayoffs(): Promise<void> {
    return this.#act(async () => {
      const season = this.season;
      if (season === null) return;
      const state = await startFullCourtPlayoffs(season.lock, {
        regular: this.#repositories.fullCourtSeasonRepository,
        playoffs: this.#repositories.fullCourtPlayoffRepository,
      });
      if (this.#isDisposed()) return;
      this.#progression.reset();
      this.playoffs = state;
    });
  }

  finishRun(): Promise<void> {
    return this.#act(async () => {
      const playoffs = this.playoffs;
      if (playoffs === null || playoffs.view.nextGame !== null) return;
      await this.#archiveCompletedRun(playoffs.lock, playoffs.checkpoint);
    });
  }

  stopAfterGame(): void {
    if (this.simulating) this.stopRequested = true;
  }

  clearNotice(): void {
    this.notice = null;
  }

  /** Rest choices stay pinned to the next user fixture and clear once it is played. */
  setRestingPlayers(playerIds: readonly string[]): void {
    this.#setRestingPlayers(playerIds, true);
  }

  #setRestingPlayers(playerIds: readonly string[], persist: boolean): void {
    const fixture = this.#nextUserFixture();
    if (fixture === null) {
      if (playerIds.length > 0) this.error = 'No Full Court game is ready for rest choices.';
      this.#clearRest();
      return;
    }
    const team = this.#userTeam();
    if (team === undefined) return;
    const rosterIds = new Set<string>(team.roster.map((player) => player.playerId));
    const unique = [...new Set(playerIds)];
    if (unique.some((playerId) => !rosterIds.has(playerId))) {
      this.error = 'A rest choice is not on your Full Court roster.';
      return;
    }
    if (unique.length > 0) {
      const readiness = this.#gameDayReadiness(fixture, unique);
      if (readiness?.restConflict === true) {
        this.error = `Resting ${String(unique.length)} players leaves fewer than five available. Choose a legal plan.`;
        return;
      }
    }
    this.restingForGameId = fixture.gameId;
    this.restingPlayerIds = unique;
    this.error = null;
    if (persist) this.#saveNextGamePlan(fixture);
  }

  #userTeam() {
    const season = this.season;
    if (season === null) return undefined;
    return season.lock.season.teams.find((team) => team.teamId === season.lock.season.userTeamId);
  }

  #userTeamHealth() {
    const season = this.season;
    if (season === null) return null;
    const userTeamId = season.lock.season.userTeamId;
    return (
      (this.playoffs?.checkpoint.healthByTeam ?? season.checkpoint.healthByTeam)[userTeamId] ?? null
    );
  }

  #nextUserFixture() {
    const season = this.season;
    if (season === null) return null;
    return fullCourtNextUserFixture(season.lock, season.checkpoint, this.playoffs?.view ?? null);
  }

  #gameDayReadiness(fixture: FullCourtUserFixture, restingPlayerIds: readonly string[]) {
    const team = this.#userTeam();
    if (team === undefined) return null;
    return fullCourtGameDayReadiness({
      roster: team.roster,
      availability: team.availability,
      health: this.#userTeamHealth(),
      fixture,
      restingPlayerIds,
    });
  }

  #clearRest(): void {
    this.restingPlayerIds = [];
    this.restingForGameId = null;
  }

  #clearDefensiveMatchups(): void {
    this.defensiveMatchupAssignments = [];
    this.defensiveMatchupsForGameId = null;
    this.defensiveMatchupsOpponentId = null;
  }

  /**
   * Defensive matchup assignments stay pinned to the next user fixture and
   * opponent, validate against both locked rosters, and clear once played.
   */
  setDefensiveMatchups(assignments: readonly FullCourtDefensiveMatchupAssignment[]): boolean {
    return this.#setDefensiveMatchups(assignments, true);
  }

  #setDefensiveMatchups(
    assignments: readonly FullCourtDefensiveMatchupAssignment[],
    persist: boolean,
  ): boolean {
    const season = this.season;
    const fixture = this.#nextUserFixture();
    const userTeam = this.#userTeam();
    if (season === null || fixture === null || userTeam === undefined) {
      if (assignments.length > 0) {
        this.error = 'No Full Court game is ready for defensive matchup assignments.';
      }
      this.#clearDefensiveMatchups();
      return assignments.length === 0;
    }
    const opponentTeamId = fixture.opponentTeamId;
    const opponentTeam = season.lock.season.teams.find((team) => team.teamId === opponentTeamId);
    if (opponentTeam === undefined) {
      this.#clearDefensiveMatchups();
      this.error = 'The next opponent roster is unavailable.';
      return false;
    }
    if (assignments.length === 0) {
      this.#clearDefensiveMatchups();
      if (season.checkpoint.completedThroughSlot === 0) this.practice = null;
      this.error = null;
      if (persist) this.#saveNextGamePlan(fixture);
      return true;
    }
    const candidate = fullCourtDefensiveMatchupsSchema.safeParse({
      gameId: fixture.gameId,
      opponentTeamId,
      assignments,
    });
    if (!candidate.success) {
      this.error = candidate.error.issues[0]?.message ?? 'Invalid defensive matchup assignment.';
      return false;
    }
    const errors = validateFullCourtDefensiveMatchups({
      userRoster: userTeam.roster,
      opponentTeamId,
      opponentRoster: opponentTeam.roster,
      gameId: fixture.gameId,
      matchups: candidate.data,
    });
    if (errors.length > 0) {
      this.error = errors[0] ?? 'Invalid defensive matchup assignment.';
      return false;
    }
    this.defensiveMatchupsForGameId = fixture.gameId;
    this.defensiveMatchupsOpponentId = opponentTeamId;
    this.defensiveMatchupAssignments = candidate.data.assignments.map((entry) => ({ ...entry }));
    if (season.checkpoint.completedThroughSlot === 0) this.practice = null;
    this.error = null;
    if (persist) this.#saveNextGamePlan(fixture);
    return true;
  }

  clearDefensiveMatchups(): void {
    this.#setDefensiveMatchups([], true);
  }

  #activeDefensiveMatchupsFor(
    gameId: string,
    opponentTeamId: string,
  ): FullCourtDefensiveMatchups | undefined {
    if (
      this.defensiveMatchupsForGameId !== gameId ||
      this.defensiveMatchupsOpponentId !== opponentTeamId ||
      this.defensiveMatchupAssignments.length === 0
    ) {
      return undefined;
    }
    return {
      gameId,
      opponentTeamId,
      assignments: [...this.defensiveMatchupAssignments],
    };
  }

  #saveNextGamePlan(fixture: FullCourtUserFixture): void {
    const season = this.season;
    if (season === null) return;
    const { runId } = season.lock.season;
    const opponentTeamId = fixture.opponentTeamId;
    const gameId = fixture.gameId;
    const restingPlayerIds = this.restingForGameId === gameId ? [...this.restingPlayerIds] : [];
    const defensiveMatchups = this.#activeDefensiveMatchupsFor(gameId, opponentTeamId);
    const repository = this.#repositories.fullCourtNextGamePlanRepository;
    this.#nextGamePlanWrite = this.#nextGamePlanWrite
      .then(() =>
        restingPlayerIds.length === 0 && defensiveMatchups === undefined
          ? repository.clear(runId, gameId)
          : repository.save(runId, {
              schemaVersion: FULL_COURT_NEXT_GAME_PLAN_SCHEMA_VERSION,
              gameId,
              opponentTeamId,
              restingPlayerIds,
              defensiveMatchups,
            }),
      )
      .catch((error: unknown) => {
        if (!this.#isDisposed() && this.draft?.runId === runId) {
          this.error = errorMessageOf(error);
        }
      });
  }

  async #restoreNextGamePlan(runId: string): Promise<void> {
    const repository = this.#repositories.fullCourtNextGamePlanRepository;
    const plan = await repository.load(runId);
    if (plan === null || this.#isDisposed()) return;
    const fixture = this.#nextUserFixture();
    if (fixture?.gameId !== plan.gameId || fixture.opponentTeamId !== plan.opponentTeamId) return;
    this.#setRestingPlayers(plan.restingPlayerIds, false);
    if (plan.defensiveMatchups !== undefined) {
      const restError = this.error;
      this.#setDefensiveMatchups(plan.defensiveMatchups.assignments, false);
      this.error ??= restError;
    }
  }

  async #clearCommittedGamePlan(
    runId: string,
    gameId: string | null,
    plan: FullCourtPinnedGamePlan,
  ): Promise<void> {
    if (gameId === null) return;
    if (plan.restGameId === gameId) this.#clearRest();
    if (plan.matchupGameId === gameId) this.#clearDefensiveMatchups();
    if (plan.restGameId !== gameId && plan.matchupGameId !== gameId) return;
    try {
      await this.#repositories.fullCourtNextGamePlanRepository.clear(runId, gameId);
    } catch (error) {
      if (!this.#isDisposed()) this.error ??= errorMessageOf(error);
    }
  }

  nextPlayoffPreview(): FullCourtPlayoffOpponentPreview | null {
    const season = this.season;
    const playoffs = this.playoffs;
    if (season === null || playoffs === null) return null;
    return fullCourtUserNextPlayoffMatchup({
      userTeamId: season.lock.season.userTeamId,
      runSeed: season.lock.season.runSeed,
      series: playoffs.view.series,
    });
  }

  nextFilmTarget(): Extract<FullCourtReportTarget, { kind: 'opponent-film' }> | null {
    const fixture = this.#nextUserFixture();
    return fixture === null
      ? null
      : { kind: 'opponent-film', gameId: fixture.gameId, opponentTeamId: fixture.opponentTeamId };
  }

  purchaseReport(target: FullCourtReportTarget): Promise<void> {
    return this.#act(async () => {
      const draft = this.draft;
      if (draft === null) return;
      if (target.kind === 'opponent-film' && target.gameId !== undefined) {
        const next = this.nextFilmTarget();
        if (
          next === null ||
          next.gameId !== target.gameId ||
          next.opponentTeamId !== target.opponentTeamId
        ) {
          throw new Error('Film study is available for your next game.');
        }
      }
      await this.#submit({
        command: 'purchase-full-court-report',
        commandId: newSeasonId('command'),
        runId: draft.runId,
        expectedRevision: draft.revision,
        target,
      });
    });
  }

  purchasePerk(kind: FullCourtReportKind, focus?: FullCourtCampFocus): Promise<void> {
    const target: FullCourtReportTarget =
      kind === 'training-camp' ? { kind, ...(focus === undefined ? {} : { focus }) } : { kind };
    return this.purchaseReport(target);
  }

  rerollPerks(): Promise<void> {
    return this.#act(async () => {
      const draft = this.draft;
      if (draft === null) return;
      await this.#submit({
        command: 'reroll-full-court-perk-offers',
        commandId: newSeasonId('command'),
        runId: draft.runId,
        expectedRevision: draft.revision,
      });
    });
  }

  rerollDraftOffer(): Promise<void> {
    return this.#act(async () => {
      const draft = this.draft;
      if (draft === null) return;
      await this.#submit({
        command: 'reroll-full-court-draft-offer',
        commandId: newSeasonId('command'),
        runId: draft.runId,
        expectedRevision: draft.revision,
      });
    });
  }

  swapPlayer(outPlayerVersionId: string, inPlayerVersionId: string): Promise<void> {
    return this.#act(async () => {
      const draft = this.draft;
      if (draft === null) return;
      await this.#submit({
        command: 'swap-full-court-player',
        commandId: newSeasonId('command'),
        runId: draft.runId,
        expectedRevision: draft.revision,
        outPlayerVersionId,
        inPlayerVersionId,
      });
    });
  }

  setFilmExploit(exploit: FullCourtFilmExploit | null): void {
    this.filmExploit = exploit;
  }

  /** Projects owned perks onto the next user fixture. */
  perkEffects(): FullCourtPerkEffects | undefined {
    const reports = this.draft?.reports ?? [];
    if (reports.length === 0) return undefined;
    const camp = reports.find((report) => report.kind === 'training-camp');
    const filmExploit = reports.some((report) => report.kind === 'opponent-film')
      ? (this.filmExploit ?? undefined)
      : undefined;
    return {
      ...(camp === undefined ? {} : { campFocus: camp.focus ?? 'conditioning' }),
      sportsScience: reports.some((report) => report.kind === 'sports-science'),
      homeFortress: reports.some((report) => report.kind === 'home-fortress'),
      insurance: reports.some((report) => report.kind === 'insurance-policy'),
      ...(filmExploit === undefined ? {} : { filmExploit }),
    };
  }

  runPractice(requestedOpponentId?: string): Promise<void> {
    return this.#act(async () => {
      const season = this.season;
      const draft = this.draft;
      if (season === null || draft === null) return;
      const runId = season.lock.season.runId;
      const [savedDraft, checkpoint] = await Promise.all([
        this.#repositories.fullCourtDraftRepository.load(runId),
        this.#repositories.fullCourtSeasonRepository.load(runId),
      ]);
      if (this.#isDisposed()) return;
      if (savedDraft !== null) this.draft = savedDraft;
      const currentDraft = savedDraft ?? draft;
      if (checkpoint === null || checkpoint.lockDigest !== season.lock.digest) {
        throw new Error('Training camp practice needs the saved season. Reload the run.');
      }
      if (checkpoint.completedThroughSlot > 0) {
        throw new Error('Training camp practice closes before the first regular-season game.');
      }
      const camp = (currentDraft.reports ?? []).find((report) => report.kind === 'training-camp');
      if (camp === undefined) {
        throw new Error('Unlock training camp before running a scrimmage.');
      }
      const opponents = season.lock.season.teams.filter(
        (team) => team.teamId !== season.lock.season.userTeamId,
      );
      if (opponents.length === 0) throw new Error('No practice opponent is available.');
      const pickedOpponent =
        requestedOpponentId && requestedOpponentId !== 'random'
          ? opponents.find((team) => team.teamId === requestedOpponentId)
          : opponents[Math.floor(Math.random() * opponents.length)];
      const opponentTeamId = (pickedOpponent ?? opponents[0])?.teamId;
      if (opponentTeamId === undefined) throw new Error('No practice opponent is available.');
      const worker = (this.#worker ??= this.#createWorker());
      const simulatePractice = worker.simulatePractice?.bind(worker);
      if (simulatePractice === undefined) {
        throw new Error('Training camp practice is unavailable in this worker.');
      }
      this.#practiceRunCount += 1;
      const fixture = fullCourtNextUserFixture(
        season.lock,
        checkpoint,
        this.playoffs?.view ?? null,
      );
      const defensiveMatchups =
        fixture === null
          ? undefined
          : this.#activeDefensiveMatchupsFor(fixture.gameId, opponentTeamId);
      const report = await simulatePractice(season.lock, {
        seed: fullCourtTrainingCampSeed(
          season.lock.season.runSeed,
          `${camp.reportId}:${opponentTeamId}:${String(this.#practiceRunCount)}`,
        ),
        opponentTeamId,
        options: {
          rotation: fullCourtRotationInputForPlan(season.coaching),
          tactics: season.coaching.tactics,
          rules: season.coaching.rules,
          hierarchy: season.coaching.hierarchy,
          ...(defensiveMatchups === undefined ? {} : { defensiveMatchups }),
        },
      });
      if (this.#isDisposed()) return;
      this.practice = report;
    });
  }

  listBlueprints(): Promise<FullCourtBlueprint[]> {
    return this.#repositories.fullCourtBlueprintRepository.list();
  }

  saveBlueprint(
    name: string,
    tactics: FullCourtTactics,
    options?: SaveFullCourtBlueprintOptions,
  ): Promise<FullCourtBlueprint> {
    return saveFullCourtBlueprint(
      name,
      tactics,
      this.#repositories.fullCourtBlueprintRepository,
      options,
    );
  }

  removeBlueprint(name: string): Promise<void> {
    return this.#repositories.fullCourtBlueprintRepository.remove(name);
  }

  async saveCoaching(plan: FullCourtCoachingPlan): Promise<boolean> {
    let saved = false;
    await this.#act(async () => {
      const season = this.season;
      if (season === null) return;
      const coaching = await saveFullCourtCoaching(
        { command: 'set-full-court-coaching', runId: season.lock.season.runId, plan },
        season.lock,
        this.#repositories.fullCourtCoachingRepository,
      );
      if (this.#isDisposed()) return;
      this.season = { ...season, coaching };
      this.practice = null;
      this.pendingForfeit = false;
      saved = true;
    });
    return saved;
  }

  advance(
    count: number,
    acceptForfeit = false,
    record = false,
    options: FullCourtAdvanceOptions = {},
  ): Promise<void> {
    return this.#act(async () => {
      const season = this.season;
      if (season === null) return;
      // A broadcast owns the screen until the player closes it, exactly like the
      // Cap Rush Simcast gate: nothing new may start underneath playback.
      if (this.playback !== null) return;
      this.simulating = true;
      this.simTicker = [];
      await this.#nextGamePlanWrite;
      if (this.#isDisposed()) return;
      this.notice = null;
      this.pendingForfeit = false;
      const nextFixture = this.#nextUserFixture();
      if (this.restingForGameId !== null && this.restingForGameId !== nextFixture?.gameId) {
        this.#clearRest();
      }
      const nextOpponentId = nextFixture?.opponentTeamId ?? null;
      if (
        this.defensiveMatchupsForGameId !== null &&
        (this.defensiveMatchupsForGameId !== nextFixture?.gameId ||
          this.defensiveMatchupsOpponentId !== nextOpponentId)
      ) {
        this.#clearDefensiveMatchups();
      }
      if (nextFixture !== null && this.restingPlayerIds.length > 0) {
        const readiness = this.#gameDayReadiness(nextFixture, this.restingPlayerIds);
        if (readiness?.restConflict === true) {
          this.error = 'Your rest plan leaves fewer than five available. Uncheck rest to continue.';
          return;
        }
      }
      const pinned: FullCourtPinnedGamePlan = {
        restGameId: this.restingForGameId,
        restingPlayerIds: this.restingPlayerIds,
        matchupGameId: this.defensiveMatchupsForGameId,
        matchupOpponentId: this.defensiveMatchupsOpponentId,
        matchupAssignments: this.defensiveMatchupAssignments,
      };
      const { lock } = season;
      const previousGame = this.latestGame;
      const outcome = await this.#progression.advance({
        count,
        acceptForfeit,
        record,
        options,
        season,
        playoffs: this.playoffs,
        pinned,
        ...(this.perkEffects() === undefined ? {} : { perkEffects: this.perkEffects() }),
      });
      if (this.#isDisposed()) return;
      if (this.latestGame !== previousGame && this.filmExploit !== null) {
        this.filmExploit = null;
      }
      if (
        record &&
        count === 1 &&
        this.latestGame !== null &&
        this.latestGame !== previousGame &&
        this.latestGame.tape !== null
      ) {
        this.playback = {
          game: this.latestGame,
          userTeamId: lock.season.userTeamId,
          label: nextFixture?.label ?? 'Full Court game',
          note: nextFixture === null ? null : this.#playbackNote(lock, nextFixture),
        };
      }
      if (outcome.kind === 'decision') {
        this.pendingForfeit = outcome.reason === 'confirm-forfeit';
        if (!this.pendingForfeit) this.error = 'The current lineup cannot play this game.';
        return;
      }
      if (outcome.kind === 'stale') {
        await this.#openRun(lock.season.runId);
        this.error = 'This run advanced in another tab. The latest results are loaded.';
        return;
      }
      const stop = outcome.stop;
      if (stop === null) return;
      const playerNames = new Map<string, string>(
        (
          lock.season.teams.find((team) => team.teamId === lock.season.userTeamId)?.roster ?? []
        ).map((player) => [player.playerId, player.displayName]),
      );
      this.notice = fullCourtSimulationNotice(
        stop,
        (teamId) => lock.season.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId,
        (playerId) => playerNames.get(playerId) ?? playerId,
      );
    });
  }

  #publishCommittedUserGame(game: PlayedGame | null): void {
    this.practice = null;
    this.latestGame = game;
  }

  /** Matchup and venue copy for the broadcast header, read from the locked fixture. */
  #playbackNote(lock: FullCourtSeasonLock, fixture: FullCourtUserFixture): string {
    const opponent = lock.season.teams.find(
      (team) => team.teamId === fixture.opponentTeamId,
    )?.displayName;
    return [
      fixture.userSide === 'home' ? 'vs' : 'at',
      opponent ?? fixture.opponentTeamId,
      fixture.phase === 'playoff' ? '· Playoffs' : null,
    ]
      .filter((part): part is string => part !== null)
      .join(' ');
  }

  /** Ends the broadcast and returns to the hub; the game stays in `latestGame`. */
  closePlayback(): void {
    this.playback = null;
  }

  #advanceSeasonSlot(input: FullCourtAdvanceSeasonCommandInput) {
    const worker = (this.#worker ??= this.#createWorker());
    return advanceFullCourtSeasonSlot(input, {
      repository: this.#repositories.fullCourtSeasonRepository,
      simulateSlot: (...args) => worker.simulateSlot(...args),
    });
  }

  #advancePlayoffGame(input: FullCourtAdvancePlayoffCommandInput) {
    const worker = (this.#worker ??= this.#createWorker());
    return advanceFullCourtPlayoffs(input, {
      repository: this.#repositories.fullCourtPlayoffRepository,
      simulateGame: (...args) => worker.simulateGame(...args),
    });
  }

  async #submit(command: FullCourtCommand): Promise<void> {
    if (this.index === null) return;
    const repository = this.#repositories.fullCourtDraftRepository;
    const outcome = await submitFullCourtDraftCommand(command, { repository, index: this.index });
    const latest = await repository.load(command.runId);
    if (this.#isDisposed()) return;
    if (latest === null) throw new Error('The draft could not be saved.');
    this.draft = latest;
    if (outcome.rejection !== null) throw new Error(outcome.rejection.message);
  }

  async #openRun(runId: string): Promise<void> {
    if (this.#assets === null || this.#isDisposed()) return;
    await this.#nextGamePlanWrite;
    const draft = await this.#repositories.fullCourtDraftRepository.load(runId);
    if (this.#isDisposed()) return;
    this.draft = draft;
    this.pendingForfeit = false;
    this.notice = null;
    this.#progression.reset();
    this.latestGame = null;
    this.practice = null;
    this.playback = null;
    this.#clearRest();
    this.#clearDefensiveMatchups();
    if (draft?.stage !== 'complete') {
      this.season = null;
      this.playoffs = null;
      return;
    }
    const regular = this.#repositories.fullCourtSeasonRepository;
    const existing = await regular.load(runId);
    if (this.#isDisposed()) return;
    if (existing === null) {
      // Opening a run never starts its season; the page offers startSeason().
      this.season = null;
      this.playoffs = null;
      return;
    }
    const reused = this.season?.lock.season.runId === runId ? this.season.lock : null;
    const lock = reused ?? (await this.#resolveSeasonLock(draft, existing));
    if (this.#isDisposed()) return;
    await this.#restoreSeason(lock, existing);
  }

  async #resolveSeasonLock(
    draft: FullCourtDraftState,
    checkpoint: FullCourtSeasonCheckpoint | null,
  ): Promise<FullCourtSeasonLock> {
    const assets = this.#assets;
    if (assets === null) throw new Error('The Full Court data assets are unavailable.');
    return resolveFullCourtSeasonLock({
      season: buildFullCourtRegularSeason({ ...assets, draft }),
      checkpoint,
      catalogAssetHash: assets.catalogAssetHash,
      loadProfiles: () => this.#loadHealthProfiles(assets.catalogAssetHash),
    });
  }

  async #restoreSeason(
    lock: FullCourtSeasonLock,
    checkpoint: FullCourtSeasonCheckpoint,
  ): Promise<void> {
    const runId = lock.season.runId;
    const [savedCoaching, allScores] = await Promise.all([
      this.#repositories.fullCourtCoachingRepository.load(runId),
      this.#repositories.fullCourtSeasonRepository.listScores(runId),
    ]);
    if (this.#isDisposed()) return;
    const coaching = savedCoaching ?? FULL_COURT_DEFAULT_COACHING_PLAN;
    const userTeam = lock.season.teams.find((team) => team.teamId === lock.season.userTeamId);
    if (userTeam === undefined) throw new Error('The Full Court roster is unavailable.');
    assertFullCourtCoachingRoster(coaching, userTeam.roster);
    const scores = allScores.filter((score) => score.slot <= checkpoint.completedThroughSlot);
    const playoffSave =
      checkpoint.completedThroughSlot === NBA_REGULAR_SEASON_GAMES_PER_TEAM
        ? await this.#repositories.fullCourtPlayoffRepository.load(runId)
        : null;
    if (this.#isDisposed()) return;
    this.season = { lock, checkpoint, scores, coaching };
    if (playoffSave === null) {
      this.playoffs = null;
    } else {
      const playoffLock = lockFullCourtPlayoffs(lock, checkpoint, scores);
      this.playoffs = {
        lock: playoffLock,
        checkpoint: playoffSave,
        view: fullCourtPlayoffView(playoffLock, playoffSave),
      };
    }
    await this.#restoreNextGamePlan(runId);
  }

  async #archiveCompletedRun(
    lock: FullCourtPlayoffLock,
    checkpoint: FullCourtPlayoffCheckpoint,
  ): Promise<void> {
    const draft = this.draft;
    const season = this.season;
    if (draft === null || season === null || draft.runId !== lock.seasonLock.season.runId) return;
    const assets = this.#assets;
    const seasonInput = lock.seasonLock.season;
    const profileJson = canonicalJson(seasonInput.profile);
    const record = await archiveFullCourtRun(
      {
        draft,
        coaching: season.coaching,
        lock,
        checkpoint,
        versions: {
          engineVersion: ENGINE_VERSION,
          dataVersion: assets?.catalogSource.dataVersion ?? seasonInput.profile.dataVersion,
          catalogAssetHash: assets?.catalogAssetHash ?? seasonInput.catalog.catalogHash,
          profileVersion: seasonInput.profile.profileVersion,
          profileDigest: `${seasonDigestHex(`full-court-profile-v1:${profileJson}`)}${seasonDigestHex(`full-court-profile-v2:${profileJson}`)}`,
        },
      },
      this.#repositories.fullCourtHistoryRepository,
    );
    if (record !== null) {
      await awardFullCourtSeasonAchievements(record, this.#repositories.profileRepository);
    }
    await awardFullCourtIndividualAchievements(
      lock,
      checkpoint,
      this.#repositories.profileRepository,
    );
    await this.#repositories.fullCourtNextGamePlanRepository.clear(draft.runId);
    await this.#repositories.fullCourtDraftRepository.clearActiveRunId();
  }

  async #act(action: () => Promise<void>): Promise<void> {
    if (this.busy || this.#isDisposed()) return;
    this.busy = true;
    this.error = null;
    this.unsupportedSave = false;
    try {
      await action();
    } catch (error) {
      if (!this.#isDisposed()) {
        this.unsupportedSave = error instanceof SaveLoadError && error.kind === 'unsupported';
        this.error = errorMessageOf(error);
      }
    } finally {
      if (!this.#isDisposed()) {
        this.busy = false;
        this.simulating = false;
        this.simProgress = null;
        this.stopRequested = false;
      }
    }
  }
}

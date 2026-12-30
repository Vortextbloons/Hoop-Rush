import type { HotSeatCommandDraft, HotSeatScenarioRecord } from '@hoop-rush/application/hot-seat';
import type {
  HotSeatCapSummary,
  HotSeatDraftBoardView,
  HotSeatDraftTradePreviewView,
  HotSeatIncomingTradeOffer,
  HotSeatLotteryRevealView,
  HotSeatOffseasonBoard,
  HotSeatOffseasonOfferResult,
  HotSeatOutcomeView,
  HotSeatPatienceBoard,
  HotSeatRoleExpectation,
  HotSeatRotationProjection,
  HotSeatScenarioId,
  HotSeatSeatOutlook,
  HotSeatStandingRowView,
  HotSeatState,
  HotSeatTradeBlock,
  HotSeatTradeCounter,
  HotSeatTradeEvaluationView,
  HotSeatTradeShopTarget,
  OffseasonContractOption,
  OffseasonContractType,
  RewritePlayoffSeries,
  TradeOffer,
  TradeProposal,
  WireFeed,
} from '@hoop-rush/data-contracts';
import { NBA_PLAYOFF_SERIES_WINS } from '@hoop-rush/data-contracts';
import { seriesWinnerOf } from '@hoop-rush/engine';
import { createBrowserHotSeatSession, type BrowserHotSeatSession } from './hot-seat-session.js';
import {
  friendlyErrorMessage,
  regularSeasonPacingOf,
  scenarioMetaOf,
  type HotSeatFrontOfficeSection,
  type HotSeatHubTab,
  type HotSeatTeamSection,
} from './hot-seat-presentation.js';
import type { HotSeatGamePlayback } from '@hoop-rush/data-contracts';

interface RevisionCache<T> {
  readonly revision: number;
  readonly value: T;
}

export interface HotSeatNotice {
  readonly tone: 'positive' | 'negative' | 'neutral';
  readonly text: string;
}

export type SaveIndicator = 'idle' | 'saving' | 'saved' | 'error';

const SIM_PREFERENCE_KEY = 'hoop-rush.hot-seat.sim-preference';

function loadSimPreference(): 'stepped' | 'quick' {
  try {
    if (typeof localStorage === 'undefined') return 'stepped';
    return localStorage.getItem(SIM_PREFERENCE_KEY) === 'quick' ? 'quick' : 'stepped';
  } catch {
    return 'stepped';
  }
}

function saveSimPreference(value: 'stepped' | 'quick'): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SIM_PREFERENCE_KEY, value);
  } catch {
    // Preference persistence is best-effort.
  }
}

function pendingOfferIdsOf(state: HotSeatState): ReadonlySet<string> {
  return new Set(
    state.incomingTradeOffers
      .filter((offer) => offer.status === 'pending')
      .map((offer) => offer.offerId),
  );
}

function newPendingOffers(
  beforeIds: ReadonlySet<string>,
  state: HotSeatState,
): readonly HotSeatIncomingTradeOffer[] {
  return state.incomingTradeOffers.filter(
    (offer) => offer.status === 'pending' && !beforeIds.has(offer.offerId),
  );
}

function newOfferPauseText(offers: readonly HotSeatIncomingTradeOffer[]): string {
  const first = offers[0];
  const partner = first?.partnerTeamName ?? 'A rival GM';
  const clock =
    first !== undefined && first.expiresSlot !== null
      ? ` before it expires after G${String(first.expiresSlot)}`
      : ' before it lapses';
  return offers.length > 1
    ? `${String(offers.length)} new live offers from rival front offices — simulation paused. Answer in the Trade Room${clock}.`
    : `New live offer from ${partner} — simulation paused. Answer in the Trade Room${clock}.`;
}

/** A just-simmed user game recorded for read-only GameCast replay. */
export interface HotSeatPlaybackRequest {
  readonly game: HotSeatGamePlayback;
  readonly label: string;
}

export class HotSeatController {
  private readonly browserSession: BrowserHotSeatSession;
  private readonly controllers = new Map<string, AbortController>();
  private disposed = false;
  private batchActive = false;
  private pendingShopTarget: HotSeatTradeShopTarget | null = null;
  private consumedTradeViewRequest = 0;

  private isDisposed(): boolean {
    return this.disposed;
  }

  loaded = $state(false);
  busy = $state(false);
  busyLabel = $state<string | null>(null);
  batchSimulating = $state(false);
  simStopRequested = $state(false);
  saveStatus = $state<SaveIndicator>('idle');
  error = $state<string | null>(null);
  notice = $state<HotSeatNotice | null>(null);
  viewMode = $state<'shelf' | 'hub' | 'report'>('shelf');
  activeTab = $state<HotSeatHubTab>('home');
  teamSection = $state<HotSeatTeamSection>('roster');
  frontOfficeSection = $state<HotSeatFrontOfficeSection>('trade');
  simPreference = $state<'stepped' | 'quick'>(loadSimPreference());
  selectedScenarioId = $state<HotSeatScenarioId>('okc-2012');
  wireOpen = $state(false);
  /** Monotonic request for the Trade Room to show its live Offers view. */
  tradeViewRequest = $state(0);
  playback = $state.raw<HotSeatPlaybackRequest | null>(null);

  run = $state.raw<HotSeatState | null>(null);
  records = $state.raw<readonly HotSeatScenarioRecord[]>([]);

  capCache = $state.raw<RevisionCache<HotSeatCapSummary> | null>(null);
  rotationCache = $state.raw<RevisionCache<HotSeatRotationProjection> | null>(null);
  outlookCache = $state.raw<RevisionCache<HotSeatSeatOutlook> | null>(null);
  outcomeCache = $state.raw<RevisionCache<HotSeatOutcomeView> | null>(null);
  standingsCache = $state.raw<RevisionCache<{
    readonly east: readonly HotSeatStandingRowView[];
    readonly west: readonly HotSeatStandingRowView[];
  }> | null>(null);
  patienceCache = $state.raw<RevisionCache<HotSeatPatienceBoard> | null>(null);
  lotteryCache = $state.raw<RevisionCache<HotSeatLotteryRevealView | null> | null>(null);
  draftCache = $state.raw<RevisionCache<HotSeatDraftBoardView | null> | null>(null);
  offseasonCache = $state.raw<RevisionCache<HotSeatOffseasonBoard | null> | null>(null);
  tradeBlockCache = $state.raw<RevisionCache<HotSeatTradeBlock> | null>(null);
  wireCache = $state.raw<RevisionCache<WireFeed> | null>(null);

  queryLoading = $state<Readonly<Record<string, boolean>>>({});
  queryErrors = $state<Readonly<Record<string, string | null>>>({});

  constructor(browserSession?: BrowserHotSeatSession) {
    this.browserSession = browserSession ?? createBrowserHotSeatSession();
  }

  recordFor(scenarioId: HotSeatScenarioId): HotSeatScenarioRecord | null {
    return this.records.find((record) => record.scenarioId === scenarioId) ?? null;
  }

  private currentIfRev<T>(cache: RevisionCache<T> | null): T | null {
    const state = this.run;
    if (state === null || cache === null || cache.revision !== state.revision) return null;
    return cache.value;
  }

  readonly capSummary = $derived(this.currentIfRev(this.capCache));
  readonly rotationProjection = $derived(this.currentIfRev(this.rotationCache));
  readonly seatOutlook = $derived(this.currentIfRev(this.outlookCache));
  readonly outcomeView = $derived(this.currentIfRev(this.outcomeCache));
  readonly standings = $derived(this.currentIfRev(this.standingsCache));
  readonly patienceBoard = $derived(this.currentIfRev(this.patienceCache));
  readonly lotteryView = $derived(this.currentIfRev(this.lotteryCache));
  readonly draftBoard = $derived(this.currentIfRev(this.draftCache));
  readonly offseasonBoard = $derived(this.currentIfRev(this.offseasonCache));
  readonly tradeBlock = $derived(this.currentIfRev(this.tradeBlockCache));
  readonly wireFeed = $derived(this.currentIfRev(this.wireCache));

  private defaultFrontOfficeSectionFor(state: HotSeatState): HotSeatFrontOfficeSection {
    if (
      state.phase === 'lottery-and-draft' ||
      state.phase === 'options-extensions-fa' ||
      state.phase === 'progression-and-retirements' ||
      state.phase === 'next-season-setup'
    ) {
      return 'transition';
    }
    if (
      state.phase === 'regular-season' &&
      state.season.completedRegularSlots < state.header.tradeDeadlineSlot
    ) {
      return 'trade';
    }
    return 'assets';
  }

  private prewarmWorker(seasonYear: number, loadCatalog = false): void {
    const transport = this.browserSession.transport as {
      warm?: (input: { seasonYear?: number; loadCatalog?: boolean }) => Promise<void>;
    };
    if (typeof transport.warm !== 'function') return;
    void transport
      .warm(loadCatalog ? { seasonYear, loadCatalog: true } : { seasonYear })
      .catch(() => {
        // Warm-up is best-effort; normal requests retry cached assets on failure.
      });
  }

  async load(): Promise<void> {
    if (this.isDisposed()) return;
    this.error = null;
    try {
      const [snapshot, records] = await Promise.all([
        this.browserSession.session.loadActive(),
        this.browserSession.session.listScenarioRecords(),
      ]);
      if (this.isDisposed()) return;
      this.records = records;
      this.run = snapshot.state;
      this.loaded = true;
      if (snapshot.state !== null) {
        if (snapshot.state.header.scenarioId) {
          this.selectedScenarioId = snapshot.state.header.scenarioId as HotSeatScenarioId;
        }
        this.frontOfficeSection = this.defaultFrontOfficeSectionFor(snapshot.state);
        if (snapshot.state.status === 'completed' || snapshot.state.status === 'fired') {
          this.viewMode = 'report';
          void this.ensureOutcome();
          this.prewarmWorker(snapshot.state.seasonYear);
        } else {
          this.viewMode = 'hub';
          void this.loadVisibleQueries();
          this.prewarmWorker(snapshot.state.seasonYear);
        }
      } else {
        this.viewMode = 'shelf';
        this.prewarmWorker(scenarioMetaOf(this.selectedScenarioId).seasonYear, true);
      }
    } catch (cause) {
      if (this.isDisposed()) return;
      this.error = friendlyErrorMessage(cause);
      this.loaded = true;
    }
  }

  async refreshRecords(): Promise<void> {
    if (this.isDisposed()) return;
    try {
      const next = await this.browserSession.session.listScenarioRecords();
      if (!this.isDisposed()) this.records = next;
    } catch {
      // Non-blocking secondary refresh.
    }
  }

  selectScenario(scenarioId: HotSeatScenarioId): void {
    this.selectedScenarioId = scenarioId;
  }

  async startScenario(scenarioId: HotSeatScenarioId, replace = false): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    this.abortAllQueries();
    this.busy = true;
    const meta = scenarioMetaOf(scenarioId);
    this.busyLabel = `Starting ${meta.shortName} ${meta.startYear}…`;
    this.saveStatus = 'saving';
    this.error = null;
    this.notice = null;
    try {
      const state = await this.browserSession.session.startScenario(scenarioId, { replace });
      if (this.isDisposed()) return false;
      this.clearCaches();
      this.run = state;
      this.selectedScenarioId = scenarioId;
      this.viewMode = 'hub';
      this.activeTab = 'home';
      this.teamSection = 'roster';
      this.frontOfficeSection = this.defaultFrontOfficeSectionFor(state);
      this.saveStatus = 'saved';
      this.notice = {
        tone: 'positive',
        text: `Started ${meta.teamName} (${meta.seasonKey}). Save created locally.`,
      };
      void this.loadVisibleQueries();
      return true;
    } catch (cause) {
      if (this.isDisposed()) return false;
      this.saveStatus = 'error';
      this.error = friendlyErrorMessage(cause);
      return false;
    } finally {
      if (!this.isDisposed()) {
        this.busy = false;
        this.busyLabel = null;
      }
    }
  }

  openActiveRun(): void {
    const state = this.run;
    if (state === null) return;
    this.error = null;
    if (state.status === 'completed' || state.status === 'fired') {
      this.viewMode = 'report';
      void this.ensureOutcome();
    } else {
      this.viewMode = 'hub';
      void this.loadVisibleQueries();
    }
  }

  openFrozenReport(): void {
    if (this.run === null) return;
    this.viewMode = 'report';
    void this.ensureOutcome();
  }

  backToShelf(): void {
    this.viewMode = 'shelf';
    this.wireOpen = false;
    this.error = null;
    void this.refreshRecords();
  }

  setTab(tab: HotSeatHubTab): void {
    this.activeTab = tab;
    this.error = null;
    void this.loadVisibleQueries();
  }

  openTeam(section?: HotSeatTeamSection): void {
    this.activeTab = 'team';
    if (section !== undefined) {
      this.teamSection = section;
    }
    this.error = null;
    void this.loadVisibleQueries();
  }

  setTeamSection(section: HotSeatTeamSection): void {
    this.teamSection = section;
    this.error = null;
    void this.loadVisibleQueries();
  }

  setSimPreference(next: 'stepped' | 'quick'): void {
    this.simPreference = next;
    saveSimPreference(next);
  }

  openFrontOffice(section?: HotSeatFrontOfficeSection): void {
    this.activeTab = 'office';
    if (section !== undefined) {
      this.frontOfficeSection = section;
    } else if (this.run !== null) {
      this.frontOfficeSection = this.defaultFrontOfficeSectionFor(this.run);
    }
    this.error = null;
    void this.loadVisibleQueries();
  }

  /** Route straight to the Trade Room's live Offers view. */
  openTradeOffers(): void {
    this.tradeViewRequest += 1;
    this.activeTab = 'office';
    this.frontOfficeSection = 'trade';
    this.error = null;
    void this.loadVisibleQueries();
  }

  /**
   * True exactly once per `openTradeOffers()` request, whoever asks first
   * (mount-time check or the reactive effect), so remounting the Trade
   * Room never re-opens the Offers view unprompted.
   */
  consumeTradeViewRequest(): boolean {
    if (this.tradeViewRequest > this.consumedTradeViewRequest) {
      this.consumedTradeViewRequest = this.tradeViewRequest;
      return true;
    }
    return false;
  }

  openShopTarget(target: HotSeatTradeShopTarget): void {
    this.pendingShopTarget = target;
    this.activeTab = 'office';
    this.frontOfficeSection = 'trade';
    this.error = null;
    void this.loadVisibleQueries();
  }

  consumePendingShopTarget(): HotSeatTradeShopTarget | null {
    const target = this.pendingShopTarget;
    this.pendingShopTarget = null;
    return target;
  }

  async advanceRegularGames(count: number): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive || this.run === null) return false;
    if (this.run.phase !== 'regular-season') return false;
    const pacing = regularSeasonPacingOf(this.run);
    const maxAllowed = pacing.beforeDeadline
      ? pacing.gamesLeftToLastChance
      : pacing.afterDeadline
        ? pacing.gamesLeftToSeasonEnd
        : 0;
    const step = Math.max(0, Math.min(10, Math.floor(count), maxAllowed));
    if (step <= 0) return false;
    if (this.simPreference === 'quick') {
      return this.runRegularQuick(
        pacing.gamesPlayed + step,
        (remaining) =>
          remaining === 1 ? 'Quick simming 1 game…' : `Quick simming ${String(remaining)} games…`,
        { pauseForNewOffers: true },
      );
    }
    if (step === 1) {
      return this.dispatch(
        { type: 'advance-hot-seat-regular', slots: 1, record: true },
        { busyLabel: 'Simming game…' },
      );
    }
    return this.runRegularStepped(pacing.gamesPlayed + step);
  }

  closePlayback(): void {
    this.playback = null;
  }

  requestStopSimulation(): void {
    if (this.batchActive) {
      this.simStopRequested = true;
    }
  }

  private currentRegularState(): HotSeatState | null {
    const state = this.run;
    return state !== null && state.phase === 'regular-season' ? state : null;
  }

  private playoffsRun(): HotSeatState | null {
    const state = this.run;
    return state !== null && state.phase === 'playoffs' ? state : null;
  }

  private activeUserPlayoffSeries(state: HotSeatState): RewritePlayoffSeries | null {
    const matches = (state.playoffs?.series ?? []).filter(
      (entry) => entry.highTeamId === state.userTeamId || entry.lowTeamId === state.userTeamId,
    );
    const latest = matches.at(-1) ?? null;
    if (latest === null) return null;
    return seriesWinnerOf(latest, NBA_PLAYOFF_SERIES_WINS) === null ? latest : null;
  }

  private shouldContinueBatch(): boolean {
    return !this.disposed && !this.simStopRequested;
  }

  /**
   * Game-by-game advance: sim one slot per dispatch (unrecorded, so no
   * GameCast interrupts), publishing each result to the run state as it
   * lands — the calendar, form pills, and latest result tick through one
   * game at a time, and Pause stops cleanly between games. Stops at the
   * target slot or the trade-deadline last-chance game, whichever is first.
   */
  private async runRegularStepped(requestedTargetSlot: number): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    if (this.currentRegularState() === null) return false;
    const normalizedTarget = Math.floor(requestedTargetSlot);
    if (!Number.isFinite(normalizedTarget)) return false;

    this.batchActive = true;
    this.batchSimulating = true;
    this.simStopRequested = false;
    let advancedAny = false;
    try {
      while (this.shouldContinueBatch()) {
        const current = this.currentRegularState();
        if (current === null) break;
        const pacing = regularSeasonPacingOf(current);
        if (pacing.atLastChance) break;
        const ceiling = pacing.beforeDeadline ? pacing.lastOpenTradeGame : pacing.totalGames;
        const effectiveTarget = Math.min(normalizedTarget, ceiling);
        if (effectiveTarget - pacing.gamesPlayed <= 0) break;
        const offersBefore = pendingOfferIdsOf(current);
        const ok = await this.dispatch(
          { type: 'advance-hot-seat-regular', slots: 1 },
          { busyLabel: `Simming G${String(pacing.gamesPlayed + 1)}…`, fromBatch: true },
        );
        if (!ok) return advancedAny;
        const stepped = this.currentRegularState();
        if (stepped === null) break;
        if (stepped.season.completedRegularSlots <= pacing.gamesPlayed) break;
        advancedAny = true;
        // A fresh live offer pauses the batch right away so its clock
        // never runs out mid-sim without the user seeing it. Offers are
        // spaced slots apart by the engine, so this cannot spam.
        const after = this.currentRegularState();
        if (after !== null && pacing.beforeDeadline) {
          const freshOffers = newPendingOffers(offersBefore, after);
          if (freshOffers.length > 0) {
            this.notice = { tone: 'positive', text: newOfferPauseText(freshOffers) };
            break;
          }
        }
      }
      return advancedAny;
    } finally {
      this.batchActive = false;
      this.batchSimulating = false;
      this.simStopRequested = false;
    }
  }

  private async runRegularQuick(
    requestedTargetSlot: number,
    labelFor: (remaining: number, effectiveTarget: number) => string,
    options: { readonly pauseForNewOffers?: boolean } = {},
  ): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    if (this.currentRegularState() === null) return false;
    const normalizedTarget = Math.floor(requestedTargetSlot);
    if (!Number.isFinite(normalizedTarget)) return false;
    this.batchActive = true;
    this.batchSimulating = true;
    this.simStopRequested = false;
    let advancedAny = false;
    try {
      while (this.shouldContinueBatch()) {
        const current = this.currentRegularState();
        if (current === null) break;
        const pacing = regularSeasonPacingOf(current);
        if (pacing.atLastChance) break;
        const ceiling = pacing.beforeDeadline ? pacing.lastOpenTradeGame : pacing.totalGames;
        const effectiveTarget = Math.min(normalizedTarget, ceiling);
        const remaining = effectiveTarget - pacing.gamesPlayed;
        if (remaining <= 0) break;
        // Interactive quick sims keep the efficient 10-game chunks and
        // opt in to the engine short-circuit: the engine stops the chunk
        // right after the slot that produced a fresh offer, then this
        // loop pauses on it. Explicit full sims (finishRegularSeason)
        // omit the opt-in and run every chunk to completion.
        const pauseForOffers = options.pauseForNewOffers === true && pacing.beforeDeadline;
        const step = Math.min(10, remaining);
        const offersBefore = pendingOfferIdsOf(current);
        const ok = await this.dispatch(
          {
            type: 'advance-hot-seat-regular',
            slots: step,
            ...(pauseForOffers ? { pauseForNewOffers: true } : {}),
          },
          { busyLabel: labelFor(remaining, effectiveTarget), fromBatch: true },
        );
        if (!ok) return advancedAny;
        const after = this.currentRegularState();
        if (after === null) break;
        // Only count real progress: a dispatch that advanced nothing
        // (or an engine pause mid-chunk, which still lands partial
        // progress) must not spin the loop or claim the target.
        if (after.season.completedRegularSlots <= pacing.gamesPlayed) break;
        advancedAny = true;
        if (pauseForOffers) {
          const freshOffers = newPendingOffers(offersBefore, after);
          if (freshOffers.length > 0) {
            this.notice = { tone: 'positive', text: newOfferPauseText(freshOffers) };
            break;
          }
        }
      }
      return advancedAny;
    } finally {
      this.batchActive = false;
      this.batchSimulating = false;
      this.simStopRequested = false;
    }
  }

  async simRegularToSlot(targetSlot: number): Promise<boolean> {
    if (this.simPreference === 'quick') {
      return this.runRegularQuick(
        targetSlot,
        (remaining, effectiveTarget) =>
          `Quick simming to G${String(effectiveTarget)} (${String(remaining)} left)…`,
        { pauseForNewOffers: true },
      );
    }
    return this.runRegularStepped(targetSlot);
  }

  async simToDeadline(): Promise<boolean> {
    const state = this.currentRegularState();
    if (state === null) return false;
    const pacing = regularSeasonPacingOf(state);
    if (pacing.gamesLeftToLastChance <= 0) return false;
    if (this.simPreference === 'quick') {
      return this.runRegularQuick(
        pacing.lastOpenTradeGame,
        (remaining) => `Quick simming to deadline (${String(remaining)} left)…`,
        { pauseForNewOffers: true },
      );
    }
    return this.runRegularStepped(pacing.lastOpenTradeGame);
  }

  async closeDeadlineAndSim(): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive || this.run === null) return false;
    if (this.run.phase !== 'regular-season') return false;
    const pacing = regularSeasonPacingOf(this.run);
    if (pacing.afterDeadline) return false;
    const step = Math.max(1, Math.min(10, pacing.deadlineGame - pacing.gamesPlayed));
    // A one-game close records like any single-game sim; longer closes stay
    // unrecorded so the GameCast only ever interrupts for a single game.
    return this.dispatch(
      {
        type: 'advance-hot-seat-regular',
        slots: step,
        ...(step === 1 ? { record: true } : {}),
      },
      { busyLabel: 'Closing deadline & simming game…' },
    );
  }

  async finishRegularSeason(): Promise<void> {
    if (this.simPreference === 'quick') {
      await this.runRegularQuick(
        82,
        (remaining) => `Quick finishing season (${String(remaining)} left)…`,
      );
      return;
    }
    await this.runRegularStepped(82);
  }

  async simPlayoffGame(): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive || this.run === null) return false;
    if (this.run.phase !== 'playoffs') return false;
    return this.dispatch(
      { type: 'advance-hot-seat-playoffs', record: this.simPreference === 'stepped' },
      { busyLabel: 'Simming playoff game…' },
    );
  }

  /**
   * Sim to the end of your current series only (like Cap Rush's Sim series):
   * steps one playoff slate at a time without recording, stopping as soon as
   * your series is decided — win or lose — instead of finishing the whole
   * postseason. Other series in each slate tick along with yours, the next
   * round never starts, and Pause stops cleanly between games. Always
   * stepped, even in quick preference, so it can stop at the series edge.
   */
  async simPlayoffSeries(): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive || this.run === null) return false;
    if (this.run.phase !== 'playoffs') return false;
    const target = this.activeUserPlayoffSeries(this.run);
    if (target === null) return false;
    const targetSeriesId = target.seriesId;

    this.batchActive = true;
    this.batchSimulating = true;
    this.simStopRequested = false;
    let advancedAny = false;
    try {
      for (let guard = 0; guard < 512; guard += 1) {
        if (!this.shouldContinueBatch()) break;
        const current = this.playoffsRun();
        if (current === null) break;
        if (this.activeUserPlayoffSeries(current)?.seriesId !== targetSeriesId) break;
        const revisionBefore = current.revision;
        const ok = await this.dispatch(
          { type: 'advance-hot-seat-playoffs' },
          { busyLabel: 'Simming playoff series…', fromBatch: true },
        );
        if (!ok) break;
        advancedAny = true;
        const after = this.playoffsRun();
        if (after === null) break;
        if (after.revision === revisionBefore) break;
        if (this.activeUserPlayoffSeries(after)?.seriesId !== targetSeriesId) break;
      }
      return advancedAny;
    } finally {
      this.batchActive = false;
      this.batchSimulating = false;
      this.simStopRequested = false;
    }
  }

  /**
   * Step through the postseason one slate at a time without recording, so
   * the bracket ticks forward game by game (like the regular season)
   * instead of finishing in one chunk. Runs until the champion is decided
   * (phase change), a step makes no progress, or Pause is pressed.
   */
  async finishPlayoffs(): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive || this.run === null) return false;
    if (this.run.phase !== 'playoffs') return false;
    if (this.simPreference === 'quick') {
      return this.dispatch(
        { type: 'advance-hot-seat-playoffs', finish: true },
        { busyLabel: 'Finishing playoffs…' },
      );
    }

    this.batchActive = true;
    this.batchSimulating = true;
    this.simStopRequested = false;
    let advancedAny = false;
    try {
      for (let guard = 0; guard < 512; guard += 1) {
        if (!this.shouldContinueBatch()) break;
        const current = this.playoffsRun();
        if (current === null) break;
        const revisionBefore = current.revision;
        const ok = await this.dispatch(
          { type: 'advance-hot-seat-playoffs' },
          { busyLabel: 'Simming playoff game…', fromBatch: true },
        );
        if (!ok) break;
        advancedAny = true;
        const after = this.playoffsRun();
        if (after === null) break;
        if (after.revision === revisionBefore) break;
      }
      return advancedAny;
    } finally {
      this.batchActive = false;
      this.batchSimulating = false;
      this.simStopRequested = false;
    }
  }

  setFrontOfficeSection(section: HotSeatFrontOfficeSection): void {
    this.frontOfficeSection = section;
    void this.loadVisibleQueries();
  }

  setWireOpen(open: boolean): void {
    this.wireOpen = open;
    if (open) {
      void this.ensureWire();
    }
  }

  clearError(): void {
    this.error = null;
  }

  clearNotice(): void {
    this.notice = null;
  }

  async dispatch(
    draft: HotSeatCommandDraft,
    options: {
      readonly busyLabel?: string;
      readonly successPrefix?: string;
      readonly fromBatch?: boolean;
    } = {},
  ): Promise<boolean> {
    if (
      this.isDisposed() ||
      this.busy ||
      (this.batchActive && options.fromBatch !== true) ||
      this.run === null
    ) {
      return false;
    }
    const prevPhase = this.run.phase;
    this.busy = true;
    this.playback = null;
    this.busyLabel = options.busyLabel ?? 'Saving move…';
    this.saveStatus = 'saving';
    this.error = null;
    try {
      const outcome = await this.browserSession.session.dispatch(draft);
      if (this.isDisposed()) return false;
      this.abortAllQueries();
      this.run = outcome.state;
      if (outcome.result.status === 'rejected') {
        this.saveStatus = 'idle';
        this.notice = { tone: 'negative', text: outcome.result.summary };
        return false;
      }
      this.saveStatus = 'saved';
      this.notice = {
        tone: 'positive',
        text: options.successPrefix
          ? `${options.successPrefix} ${outcome.result.summary}`
          : outcome.result.summary,
      };
      if (outcome.result.playback !== undefined) {
        const playback = outcome.result.playback;
        this.playback = {
          game: playback,
          label: `${playback.result.away.displayName} @ ${playback.result.home.displayName}`,
        };
      }
      if (outcome.state.phase !== prevPhase && this.activeTab === 'office') {
        this.frontOfficeSection = this.defaultFrontOfficeSectionFor(outcome.state);
      }
      if (
        (outcome.state.status === 'completed' || outcome.state.status === 'fired') &&
        this.viewMode !== 'report'
      ) {
        this.viewMode = 'report';
      }
      // Scenario records are only surfaced on the entry shelf, which refreshes
      // them on return; skipping this read keeps stepped sims and moves snappy.
      if (this.viewMode === 'report') {
        void this.ensureOutcome();
      } else {
        void this.loadVisibleQueries();
      }
      if (this.wireOpen) void this.ensureWire();
      return true;
    } catch (cause) {
      if (this.isDisposed()) return false;
      this.saveStatus = 'error';
      this.error = friendlyErrorMessage(cause);
      return false;
    } finally {
      if (!this.isDisposed()) {
        this.busy = false;
        this.busyLabel = null;
      }
    }
  }

  async previewOffseasonOffer(
    playerId: string,
    offer: {
      readonly contractType: OffseasonContractType;
      readonly firstYearSalaryDollars: number;
      readonly years: number;
      readonly option: OffseasonContractOption;
      readonly role?: HotSeatRoleExpectation;
      readonly minutes?: number;
      readonly raisePercent?: number;
      readonly noTradeClause?: boolean;
    },
  ): Promise<HotSeatOffseasonOfferResult | null> {
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    const controller = this.replaceController('offer-preview');
    try {
      const result = await this.browserSession.transport.offseasonOfferPreview(
        state,
        { playerId, ...offer },
        { signal: controller.signal, expectedRevision: state.revision },
      );
      if (this.isDisposed() || this.run?.revision !== state.revision) return null;
      return result;
    } catch (cause) {
      if (this.isCancelled(cause)) return null;
      throw cause;
    }
  }

  async shopTrade(target: HotSeatTradeShopTarget, maxOffers = 5): Promise<TradeOffer[] | null> {
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    const controller = this.replaceController('shop-trade');
    try {
      const offers = await this.browserSession.transport.shopTrade(
        state,
        { teamId: state.userTeamId, target, maxOffers },
        { signal: controller.signal, expectedRevision: state.revision },
      );
      if (this.isDisposed() || this.run?.revision !== state.revision) return null;
      return offers;
    } catch (cause) {
      if (this.isCancelled(cause)) return null;
      throw cause;
    }
  }

  async evaluateDraftTrade(proposal: TradeProposal): Promise<HotSeatDraftTradePreviewView | null> {
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    const controller = this.replaceController('eval-draft-trade');
    try {
      const preview = await this.browserSession.transport.draftTradePreview(state, proposal, {
        signal: controller.signal,
        expectedRevision: state.revision,
      });
      if (this.isDisposed() || this.run?.revision !== state.revision) return null;
      return preview;
    } catch (cause) {
      if (this.isCancelled(cause)) return null;
      throw cause;
    }
  }

  async evaluateTrade(proposal: TradeProposal): Promise<HotSeatTradeEvaluationView | null> {
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    const controller = this.replaceController('eval-trade');
    try {
      const evaluation = await this.browserSession.transport.evaluateTrade(state, proposal, {
        signal: controller.signal,
        expectedRevision: state.revision,
      });
      if (this.isDisposed() || this.run?.revision !== state.revision) return null;
      return evaluation;
    } catch (cause) {
      if (this.isCancelled(cause)) return null;
      throw cause;
    }
  }

  async tradeCounters(
    proposal: TradeProposal,
    maxCounters = 5,
  ): Promise<HotSeatTradeCounter[] | null> {
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    const controller = this.replaceController('trade-counters');
    try {
      const counters = await this.browserSession.transport.tradeCounters(state, proposal, {
        maxCounters,
        signal: controller.signal,
        expectedRevision: state.revision,
      });
      if (this.isDisposed() || this.run?.revision !== state.revision) return null;
      return counters;
    } catch (cause) {
      if (this.isCancelled(cause)) return null;
      throw cause;
    }
  }

  async loadVisibleQueries(force = false): Promise<void> {
    const state = this.run;
    if (this.isDisposed() || state === null) return;
    if (this.viewMode === 'report') {
      await this.ensureOutcome(force);
      return;
    }
    if (this.viewMode !== 'hub') return;

    const tasks: Promise<void>[] = [this.ensureOutlook(force), this.ensureCap(force)];
    if (this.activeTab === 'home') {
      tasks.push(this.ensurePatience(force));
      tasks.push(this.ensureStandings(force));
    } else if (this.activeTab === 'around') {
      tasks.push(this.ensureWire(force));
    } else if (this.activeTab === 'team') {
      tasks.push(this.ensurePatience(force));
      if (this.teamSection === 'rotation') {
        tasks.push(this.ensureRotation(force));
      }
    } else if (this.activeTab === 'office') {
      if (this.frontOfficeSection === 'trade') {
        tasks.push(this.ensureTradeBlock(force));
      } else if (this.frontOfficeSection === 'transition' && state.phase === 'lottery-and-draft') {
        tasks.push(this.ensureLottery(force));
        tasks.push(this.ensureDraftBoard(force));
      } else if (
        this.frontOfficeSection === 'transition' &&
        state.phase === 'options-extensions-fa'
      ) {
        tasks.push(this.ensureOffseasonBoard(force));
      }
    } else if (this.activeTab === 'league') {
      tasks.push(this.ensureStandings(force));
    }
    await Promise.allSettled(tasks);
  }

  ensureCap(force = false): Promise<void> {
    return this.runQuery(
      'cap',
      () => this.capCache,
      (v) => (this.capCache = v),
      (state, signal) =>
        this.browserSession.transport.capSummary(state, {
          signal,
          expectedRevision: state.revision,
        }),
      force,
    );
  }

  ensureRotation(force = false): Promise<void> {
    return this.runQuery(
      'rotation',
      () => this.rotationCache,
      (v) => (this.rotationCache = v),
      (state, signal) =>
        this.browserSession.transport.rotation(state, {
          signal,
          expectedRevision: state.revision,
        }),
      force,
    );
  }

  ensureOutlook(force = false): Promise<void> {
    return this.runQuery(
      'outlook',
      () => this.outlookCache,
      (v) => (this.outlookCache = v),
      (state, signal) =>
        this.browserSession.transport.seatOutlook(state, {
          signal,
          expectedRevision: state.revision,
        }),
      force,
    );
  }

  ensureOutcome(force = false): Promise<void> {
    return this.runQuery(
      'outcome',
      () => this.outcomeCache,
      (v) => (this.outcomeCache = v),
      (state, signal) =>
        this.browserSession.transport.outcomeView(state, {
          signal,
          expectedRevision: state.revision,
        }),
      force,
    );
  }

  ensureStandings(force = false): Promise<void> {
    return this.runQuery(
      'standings',
      () => this.standingsCache,
      (v) => (this.standingsCache = v),
      (state, signal) =>
        this.browserSession.transport.standings(state, {
          signal,
          expectedRevision: state.revision,
        }),
      force,
    );
  }

  ensurePatience(force = false): Promise<void> {
    return this.runQuery(
      'patience',
      () => this.patienceCache,
      (v) => (this.patienceCache = v),
      (state, signal) =>
        this.browserSession.transport.patienceBoard(state, {
          signal,
          expectedRevision: state.revision,
        }),
      force,
    );
  }

  ensureLottery(force = false): Promise<void> {
    return this.runQuery(
      'lottery',
      () => this.lotteryCache,
      (v) => (this.lotteryCache = v),
      (state, signal) =>
        this.browserSession.transport.lotteryView(state, {
          signal,
          expectedRevision: state.revision,
        }),
      force,
    );
  }

  ensureDraftBoard(force = false): Promise<void> {
    return this.runQuery(
      'draft',
      () => this.draftCache,
      (v) => (this.draftCache = v),
      (state, signal) =>
        this.browserSession.transport.draftBoard(state, {
          signal,
          expectedRevision: state.revision,
        }),
      force,
    );
  }

  ensureOffseasonBoard(force = false): Promise<void> {
    return this.runQuery(
      'offseason',
      () => this.offseasonCache,
      (v) => (this.offseasonCache = v),
      (state, signal) =>
        this.browserSession.transport.offseasonBoard(state, {
          signal,
          expectedRevision: state.revision,
        }),
      force,
    );
  }

  ensureTradeBlock(force = false): Promise<void> {
    return this.runQuery(
      'tradeBlock',
      () => this.tradeBlockCache,
      (v) => (this.tradeBlockCache = v),
      (state, signal) =>
        this.browserSession.transport.tradeBlock(state, {
          signal,
          expectedRevision: state.revision,
        }),
      force,
    );
  }

  ensureWire(force = false): Promise<void> {
    return this.runQuery(
      'wire',
      () => this.wireCache,
      (v) => (this.wireCache = v),
      (state, signal) =>
        this.browserSession.transport.wireFeed(state, {
          signal,
          expectedRevision: state.revision,
          maxSparks: 6,
        }),
      force,
    );
  }

  private async runQuery<T>(
    key: string,
    getCache: () => RevisionCache<T> | null,
    setCache: (next: RevisionCache<T>) => void,
    fetcher: (state: HotSeatState, signal: AbortSignal) => Promise<T>,
    force: boolean,
  ): Promise<void> {
    const state = this.run;
    if (this.isDisposed() || state === null) return;
    if (!force && getCache()?.revision === state.revision) return;
    const controller = this.replaceController(key);
    this.setQueryLoading(key, true);
    this.setQueryError(key, null);
    try {
      const value = await fetcher(state, controller.signal);
      if (this.isDisposed() || this.run?.revision !== state.revision) return;
      setCache({ revision: state.revision, value });
    } catch (cause) {
      if (this.isDisposed() || this.isCancelled(cause)) return;
      if (this.run?.revision === state.revision) {
        this.setQueryError(key, friendlyErrorMessage(cause));
      }
    } finally {
      if (!this.isDisposed() && this.controllers.get(key) === controller) {
        this.controllers.delete(key);
        this.setQueryLoading(key, false);
      }
    }
  }

  private setQueryLoading(key: string, value: boolean): void {
    this.queryLoading = { ...this.queryLoading, [key]: value };
  }

  private setQueryError(key: string, value: string | null): void {
    this.queryErrors = { ...this.queryErrors, [key]: value };
  }

  private replaceController(key: string): AbortController {
    this.controllers.get(key)?.abort();
    const controller = new AbortController();
    this.controllers.set(key, controller);
    return controller;
  }

  private abortAllQueries(): void {
    for (const controller of this.controllers.values()) controller.abort();
    this.controllers.clear();
  }

  private clearCaches(): void {
    this.capCache = null;
    this.rotationCache = null;
    this.outlookCache = null;
    this.outcomeCache = null;
    this.standingsCache = null;
    this.patienceCache = null;
    this.lotteryCache = null;
    this.draftCache = null;
    this.offseasonCache = null;
    this.tradeBlockCache = null;
    this.wireCache = null;
    this.queryLoading = {};
    this.queryErrors = {};
  }

  private isCancelled(cause: unknown): boolean {
    return (
      cause instanceof Error && (/cancelled/i.test(cause.message) || cause.name === 'AbortError')
    );
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.simStopRequested = true;
    this.abortAllQueries();
    this.browserSession.dispose();
  }
}

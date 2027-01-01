import type {
  UniverseCommandDraft,
  HotSeatScenarioRecord,
  UniverseDraftPlayer,
  UniverseSaveSummary,
  UniverseStartingSeason,
} from '@hoop-rush/application/franchise-universe';
import type { UniverseQueryKey, UniverseQueryResult } from './universe-queries.js';
import type {
  UniverseDraftTradePreviewView,
  UniverseOffseasonOfferResult,
  UniverseRoleExpectation,
  UniverseScenarioId,
  UniverseState,
  UniverseSetup,
  UniverseTradeCounter,
  UniverseTradeEvaluationView,
  UniverseTradeShopTarget,
  OffseasonContractOption,
  OffseasonContractType,
  LeaguePlayoffSeries,
  TradeOffer,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import { NBA_PLAYOFF_SERIES_WINS, universeScenarioIdSchema } from '@hoop-rush/data-contracts';
import {
  defaultFrontOfficeSectionFor,
  rebalanceUniverseMinuteTargets,
  universeAutomationSettingsOf,
  regularSeasonPacingOf,
  seriesWinnerOf,
} from '@hoop-rush/engine';
import { buildUniverseSimRecap, simRecapShouldAutoShow, type UniverseSimRecap } from './universe-sim-recap.js';
import {
  loadUniversePauseSettings,
  pauseSettingsForPreset,
  saveUniversePauseSettings,
  universePauseHitFor,
  universePausePolicyOf,
  withPauseCondition,
  type UniversePauseConditionId,
  type UniversePausePresetId,
  type UniversePauseSettings,
} from './universe-pause-conditions.js';
import { resumeStateAfterDispatch, resumeStateWhenPaused } from './universe-sim-resume.ts';
import { rebuildRushPresentationFor } from './variants/rebuild-rush/rebuild-rush-presentation.js';
import { measurePerf, startPerfTimer } from '#lib/perf/franchise-perf.js';
import { ReactiveQueryCache } from '#lib/workers/reactive-query-cache.svelte.js';
import { createBrowserUniverseSession } from './universe-session.js';
import type { BrowserUniverseSession } from './universe-session.js';
import { assetShortLabel, canOpenFrozenReport, deadlineStatusOf, friendlyErrorMessage } from './universe-presentation.js';
import type { UniverseFrontOfficeSection, UniverseHubTab, UniverseTeamSection } from './universe-presentation.js';
import {
  _initialViewModeFor,
  _loadSimPreference,
  _loadWatchlist,
  _loadWireSeenCount,
  _loadWireSeenPostIds,
  _newOfferPauseText,
  _newPendingOffers,
  _pendingOfferIdsOf,
  _saveSimPreference,
  _saveWatchlist,
  _saveWireSeenCount,
  _saveWireSeenPostIds,
} from './universe-controller-storage.ts';
import type { UniverseNotice, UniversePlaybackRequest, SaveIndicator, _RevisionCache } from './universe-controller-storage.ts';

export class UniverseController {
  private readonly browserSession: BrowserUniverseSession;
  private disposed = false;
  private readonly queries: ReactiveQueryCache<UniverseQueryKey, UniverseState> = new ReactiveQueryCache({
    friendlyError: friendlyErrorMessage,
    currentRevision: () => this.run?.revision ?? null,
    isDisposed: () => this.disposed,
  });
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private noticeStartedAt = 0;
  private noticeHoldMs: number | null = null;
  private noticeRemainingMs: number | null = null;
  private batchActive = false;
  private pendingShopTarget: UniverseTradeShopTarget | null = null;
  private pendingTradePartnerId: string | null = null;
  private consumedTradePartnerRequest = 0;
  private shopFetchToken = 0;
  private pendingTradeProposal: { readonly proposal: TradeProposal; readonly offerId: string | null } | null = null;

  private isDisposed(): boolean {
    return this.disposed;
  }

  loaded = $state(false);
  busy = $state(false);
  busyLabel = $state<string | null>(null);
  busyIsPrimaryAction = $state(false);
  batchSimulating = $state(false);
  simStopRequested = $state(false);
  saveStatus = $state<SaveIndicator>('idle');
  error = $state<string | null>(null);
  notice = $state<UniverseNotice | null>(null);
  /** Optional primary action attached to the current decision notice. */
  noticePrimaryAction = $state<{ readonly label: string; readonly run: () => void } | null>(null);
  /**
   * Regular-season slot a paused batch was headed to, so the decision
   * notice can offer one-tap resume toward the original target. Null
   * whenever no batch is paused mid-flight.
   */
  pendingResumeTargetSlot = $state<number | null>(null);
  viewMode = $state<'shelf' | 'hub' | 'report'>('shelf');
  activeTab = $state<UniverseHubTab>('home');
  teamSection = $state<UniverseTeamSection>('roster');
  frontOfficeSection = $state<UniverseFrontOfficeSection>('trade');
  simPreference = $state<'stepped' | 'quick'>(_loadSimPreference());
  /** Configurable simulation pause conditions (view preference, per browser). */
  pauseSettings = $state<UniversePauseSettings>(loadUniversePauseSettings());
  /**
   * Factual diff of the last sim batch. Non-null opens the recap dialog;
   * deep sims only surface it when urgent (see `simRecapShouldAutoShow`),
   * otherwise the recap waits quietly in `unseenSimRecap` for manual reopen.
   */
  simRecap = $state.raw<UniverseSimRecap | null>(null);
  /** Latest recap that was built but not auto-shown; reopenable from the marquee. */
  unseenSimRecap = $state.raw<UniverseSimRecap | null>(null);
  /** League-wide watched players for the active run (view preference). */
  watchlistIds = $state.raw<readonly string[]>([]);
  selectedScenarioId = $state<UniverseScenarioId>('start-with-nothing');
  wireOpen = $state(false);
  /** Global player search palette visibility (Ctrl/Cmd+K, header, mobile nav). */
  searchOpen = $state(false);
  /** Player whose profile dialog is open hub-wide (search, directory, wire). */
  inspectedPlayerId = $state<string | null>(null);
  /** Retired player whose read-only career profile is open hub-wide. */
  inspectedRetiredPlayerId = $state<string | null>(null);
  /** Monotonic request to open a Stats section (Record Watch deep links). */
  statsSectionRequest = $state(0);
  private pendingStatsSection: { readonly section: string; readonly category: string | null } | null = null;
  private consumedStatsSectionRequest = 0;
  /** Monotonic request for the League screen to open a team's sheet. */
  teamSheetRequest = $state(0);
  /** Monotonic request to open a specific League section (e.g. directory). */
  leagueSectionRequest = $state(0);
  private pendingLeagueSection: string | null = null;
  private consumedLeagueSectionRequest = 0;
  private pendingTeamSheetId: string | null = null;
  private consumedTeamSheetRequest = 0;
  /** Wire spark ids already displayed to the player, per run (see storage). */
  wireSeenSparkIds = $state.raw<ReadonlySet<string>>(new Set());
  /** Staff & trade policy dialog visibility (per session, not persisted). */
  settingsOpen = $state(false);
  /** Universe Settings rules dialog visibility (per session, not persisted). */
  universeSettingsOpen = $state(false);
  /** Wire ledger/patience total already seen for the active run (see setWireOpen). */
  wireSeenCount = $state(0);
  /** Monotonic request for the Trade Room to preselect a partner team (team-sheet deep link). */
  tradePartnerRequest = $state(0);
  /** Monotonic request for the Trade Room to shop a specific player or draft asset. */
  shopTargetRequest = $state(0);
  /**
   * Offer popups are hub-level (FranchiseUniverseTradePopups): clicking Shop/Review
   * anywhere outside the Trade Room opens the deck in place over the
   * current screen instead of teleporting into Front Office > Trade.
   * Only an explicit "edit in builder" navigates (openTradeProposal).
   */
  incomingOffersOpen = $state(false);
  shopDialogOpen = $state(false);
  shopOffers = $state.raw<readonly TradeOffer[] | null>(null);
  shopOffersRevision = $state(-1);
  shopBusy = $state(false);
  shopError = $state<string | null>(null);
  shoppedLabel = $state('');
  shopTarget = $state.raw<UniverseTradeShopTarget | null>(null);
  /** Monotonic request for the Trade Room to load a proposal into its builder. */
  tradeProposalRequest = $state(0);
  playback = $state.raw<UniversePlaybackRequest | null>(null);

  run = $state.raw<UniverseState | null>(null);
  records = $state.raw<readonly HotSeatScenarioRecord[]>([]);
  slots = $state.raw<readonly UniverseSaveSummary[]>([]);
  slotsLoading = $state(false);
  startingSeasons = $state.raw<readonly UniverseStartingSeason[]>([]);

  private startingSeasonsLoaded = false;
  private readonly draftPlayersCache = new Map<string, readonly UniverseDraftPlayer[]>();

  get queryCache(): Partial<Record<UniverseQueryKey, _RevisionCache<unknown>>> {
    return this.queries.cache;
  }

  get queryLoading(): Readonly<Record<string, boolean>> {
    return this.queries.loading;
  }

  get queryErrors(): Readonly<Record<string, string | null>> {
    return this.queries.errors;
  }

  constructor(browserSession?: BrowserUniverseSession) {
    this.browserSession = browserSession ?? createBrowserUniverseSession();
  }

  /**
   * Adopts a run's scenario into the Hot Seat shelf selection only when the
   * run really is a Hot Seat challenge: the variant gate (absent variant on
   * legacy saves reads as hot-seat) plus schema validation, so other
   * variants' scenario ids never contaminate the shelf selection.
   */
  /** Adopts the persisted Wire seen-count for a newly active run (0 for none/new runs). */
  private syncWireSeenForRun(runId: string | null): void {
    this.wireSeenCount = runId === null ? 0 : _loadWireSeenCount(runId);
    this.wireSeenSparkIds = runId === null ? new Set() : _loadWireSeenPostIds(runId);
    this.watchlistIds = runId === null ? [] : _loadWatchlist(runId);
    this.simRecap = null;
    this.unseenSimRecap = null;
    this.inspectedPlayerId = null;
    this.inspectedRetiredPlayerId = null;
    this.searchOpen = false;
  }

  setSearchOpen(open: boolean): void {
    this.searchOpen = open;
    if (open) {
      void this.ensureStandings();
      void this.ensureWire();
    }
  }

  openPlayerProfile(playerId: string): void {
    this.inspectedPlayerId = playerId;
  }

  closePlayerProfile(): void {
    this.inspectedPlayerId = null;
  }

  openRetiredProfile(playerId: string): void {
    this.inspectedRetiredPlayerId = playerId;
  }

  closeRetiredProfile(): void {
    this.inspectedRetiredPlayerId = null;
  }

  /** Opens the active profile for a player id, or their retired career profile. */
  openPlayerById(playerId: string): void {
    const run = this.run;
    if (run === null) return;
    const active = [...run.players, ...run.freeAgentPlayers].find((player) => player.playerId === playerId);
    if (active !== undefined) {
      this.openPlayerProfile(active.playerId);
      return;
    }
    if ((run.retiredPlayers ?? []).some((record) => record.playerId === playerId)) {
      this.openRetiredProfile(playerId);
    }
  }

  /** Name-based variant for surfaces that only carry display names (Wire posts). */
  openPlayerByName(playerName: string): void {
    const run = this.run;
    if (run === null) return;
    const active = [...run.players, ...run.freeAgentPlayers].find((player) => player.displayName === playerName);
    if (active !== undefined) {
      this.openPlayerProfile(active.playerId);
      return;
    }
    const retired = (run.retiredPlayers ?? []).find((record) => record.displayName === playerName);
    if (retired !== undefined) this.openRetiredProfile(retired.playerId);
  }

  requestStatsSection(section: string, category: string | null = null): void {
    this.pendingStatsSection = { section, category };
    this.statsSectionRequest += 1;
    this.activeTab = 'stats';
    this.error = null;
    void this.loadVisibleQueries();
  }

  consumeStatsSectionRequest(): { readonly section: string; readonly category: string | null } | null {
    if (this.statsSectionRequest > this.consumedStatsSectionRequest) {
      this.consumedStatsSectionRequest = this.statsSectionRequest;
      const pending = this.pendingStatsSection;
      this.pendingStatsSection = null;
      return pending;
    }
    return null;
  }

  /** Opens the League team sheet for a team from anywhere (search, wire). */
  requestTeamSheet(teamId: string): void {
    this.pendingTeamSheetId = teamId;
    this.teamSheetRequest += 1;
    this.activeTab = 'league';
    this.error = null;
    void this.loadVisibleQueries();
  }

  requestLeagueSection(section: string): void {
    this.pendingLeagueSection = section;
    this.leagueSectionRequest += 1;
    this.activeTab = 'league';
    this.error = null;
    void this.loadVisibleQueries();
  }

  consumeLeagueSectionRequest(): string | null {
    if (this.leagueSectionRequest > this.consumedLeagueSectionRequest) {
      this.consumedLeagueSectionRequest = this.leagueSectionRequest;
      const section = this.pendingLeagueSection;
      this.pendingLeagueSection = null;
      return section;
    }
    return null;
  }

  /** True exactly once per `requestTeamSheet()` call; returns the team id. */
  consumeTeamSheetRequest(): string | null {
    if (this.teamSheetRequest > this.consumedTeamSheetRequest) {
      this.consumedTeamSheetRequest = this.teamSheetRequest;
      const teamId = this.pendingTeamSheetId;
      this.pendingTeamSheetId = null;
      return teamId;
    }
    return null;
  }

  setPausePreset(preset: Exclude<UniversePausePresetId, 'custom'>): void {
    this.pauseSettings = pauseSettingsForPreset(preset);
    saveUniversePauseSettings(this.pauseSettings);
  }

  /**
   * Presets also write the automation `pauseOnLiveOffer` setting — the
   * single saved owner for offer pauses — so Fly-through truly never
   * pauses and Balanced/Hero hands-on pause in both engine and client.
   */
  async applyPausePreset(preset: Exclude<UniversePausePresetId, 'custom'>): Promise<void> {
    this.setPausePreset(preset);
    const run = this.run;
    if (run === null || this.busy || this.batchActive) return;
    const desired = preset !== 'fly-through';
    const current = universeAutomationSettingsOf(run);
    if (current.pauseOnLiveOffer === desired) return;
    await this.dispatch(
      { type: 'set-hot-seat-automation-settings', settings: { ...current, pauseOnLiveOffer: desired } },
      { busyLabel: 'Updating pause settings…' },
    );
  }

  setPauseCondition(id: UniversePauseConditionId, enabled: boolean): void {
    this.pauseSettings = withPauseCondition(this.pauseSettings, id, enabled);
    saveUniversePauseSettings(this.pauseSettings);
  }

  dismissSimRecap(): void {
    this.simRecap = null;
  }

  /** Reopens a recap that a deep sim deliberately did not surface. */
  showUnseenSimRecap(): void {
    if (this.unseenSimRecap === null) return;
    this.simRecap = this.unseenSimRecap;
    this.unseenSimRecap = null;
  }

  toggleWatchedPlayer(playerId: string): void {
    const runId = this.run?.runId;
    if (runId === null || runId === undefined) return;
    if (!this.watchlistIds.includes(playerId) && this.watchlistIds.length >= 24) {
      this.showNotice(
        { tone: 'negative', text: 'Watchlist is full (24 players) — unwatch someone before adding another.' },
        { holdMs: 7000 },
      );
      return;
    }
    const next = this.watchlistIds.includes(playerId)
      ? this.watchlistIds.filter((entry) => entry !== playerId)
      : [...this.watchlistIds, playerId];
    this.watchlistIds = next;
    _saveWatchlist(runId, next);
  }

  isWatchedPlayer(playerId: string): boolean {
    return this.watchlistIds.includes(playerId);
  }

  /**
   * One-click rotation fix used by promise/request surfaces: raise a
   * player's target minutes (typically to a promised level), funded by
   * the lowest-target healthy bench players, then let the shared
   * rebalancer normalize the 240-minute budget.
   */
  async adjustPlayerMinuteTarget(playerId: string, targetMinutes: number): Promise<boolean> {
    const run = this.run;
    if (run === null || this.busy || this.batchActive || run.phase !== 'regular-season') return false;
    const player = run.players.find((entry) => entry.playerId === playerId && entry.teamId === run.userTeamId);
    if (player === undefined) return false;
    const projection = this.rotationProjection;
    const rosterForRebalance = run.players.filter((entry) => entry.teamId === run.userTeamId);
    const current: Record<string, number> = {};
    if (projection !== null && projection.players.length > 0) {
      for (const entry of projection.players) current[entry.playerId] = Math.round(entry.projectedMinutes);
    } else if (run.coaching.minuteTargets !== undefined) {
      Object.assign(current, run.coaching.minuteTargets);
    } else {
      return false;
    }
    const desired = Math.max(0, Math.min(40, Math.round(targetMinutes)));
    const delta = desired - (current[playerId] ?? 0);
    if (delta === 0) return false;
    const next = { ...current };
    next[playerId] = desired;
    if (delta > 0) {
      let remaining = delta;
      const health = run.season.health[run.userTeamId]?.players ?? {};
      const donors = run.players
        .filter((entry) => entry.teamId === run.userTeamId && entry.playerId !== playerId)
        .filter((entry) => (health[entry.playerId]?.injuryGamesRemaining ?? 0) === 0)
        .map((entry) => ({ playerId: entry.playerId, minutes: next[entry.playerId] ?? 0 }))
        .filter((entry) => entry.minutes > 4)
        .sort((a, b) => a.minutes - b.minutes);
      for (const donor of donors) {
        if (remaining <= 0) break;
        const give = Math.min(remaining, donor.minutes - 4);
        next[donor.playerId] = donor.minutes - give;
        remaining -= give;
      }
      if (remaining > 0) return false;
    }
    const starterIds =
      run.coaching.startingFive ?? projection?.players.filter((entry) => entry.starter).map((entry) => entry.playerId) ?? undefined;
    const minuteTargets = rebalanceUniverseMinuteTargets(
      rosterForRebalance,
      next,
      new Set(),
      starterIds === undefined ? {} : { starterIds },
    );
    return this.dispatch(
      { type: 'set-hot-seat-rotation', minuteTargets },
      { busyLabel: 'Adjusting rotation…', successPrefix: `Rotation updated for ${player.displayName}.` },
    );
  }

  private markWireSeen(): void {
    const state = this.run;
    if (state === null) return;
    const total = state.gmLedger.length + state.patienceEvents.length;
    this.wireSeenCount = total;
    _saveWireSeenCount(state.runId, total);
    // Unified seen-post tracking: every post currently in the feed counts
    // as seen once a Wire surface has displayed it, so the header badge and
    // the feed itself always agree about what is new.
    const feed = this.wireFeed;
    if (feed !== null) {
      const next = new Set(this.wireSeenSparkIds);
      for (const post of feed.posts) {
        if (post.sparkId !== null) next.add(post.sparkId);
      }
      this.wireSeenSparkIds = next;
      _saveWireSeenPostIds(state.runId, next);
    }
  }

  private adoptScenarioSelection(state: UniverseState): void {
    const variant = state.variant ?? 'hot-seat';
    if (variant !== 'hot-seat') return;
    const parsed = universeScenarioIdSchema.safeParse(state.header.scenarioId);
    if (parsed.success && rebuildRushPresentationFor(parsed.data) !== null) this.selectedScenarioId = parsed.data;
  }

  private currentQuery<K extends UniverseQueryKey>(key: K): UniverseQueryResult<K> | null {
    const state = this.run;
    return state === null ? null : this.queries.cached<UniverseQueryResult<K>>(key, state);
  }

  readonly capSummary = $derived(this.currentQuery('capSummary'));
  readonly rotationProjection = $derived(this.currentQuery('rotation'));
  readonly seatOutlook = $derived(this.currentQuery('seatOutlook'));
  readonly outcomeView = $derived(this.currentQuery('outcomeView'));
  readonly standings = $derived(this.currentQuery('standings'));
  readonly patienceBoard = $derived(this.currentQuery('patienceBoard'));
  readonly lotteryView = $derived(this.currentQuery('lotteryView'));
  readonly draftBoard = $derived(this.currentQuery('draftBoard'));
  readonly offseasonBoard = $derived(this.currentQuery('offseasonBoard'));
  readonly tradeBlock = $derived(this.currentQuery('tradeBlock'));
  readonly wireFeed = $derived(this.currentQuery('wireFeed'));
  /**
   * Unread Wire posts: feed posts whose spark id has not been displayed yet
   * (one shared seen-post mechanism). Before the feed first loads, falls
   * back to the ledger/patience total so the badge never understates.
   */
  readonly wireUnreadCount = $derived.by(() => {
    const state = this.run;
    if (state === null) return 0;
    const feed = this.wireFeed;
    if (feed !== null) {
      return feed.posts.filter((post) => post.sparkId !== null && !this.wireSeenSparkIds.has(post.sparkId)).length;
    }
    return Math.max(0, state.gmLedger.length + state.patienceEvents.length - this.wireSeenCount);
  });

  private prewarmWorker(seasonYear: number, loadCatalog = false): void {
    const transport = this.browserSession.transport as { warm?: (input: { seasonYear?: number; loadCatalog?: boolean }) => Promise<void> };
    if (typeof transport.warm !== 'function') return;
    void transport.warm(loadCatalog ? { seasonYear, loadCatalog: true } : { seasonYear }).catch(() => {
      // Warm-up is best-effort; normal requests retry cached assets on failure.
    });
  }

  async load(): Promise<void> {
    if (this.isDisposed()) return;
    this.error = null;
    this.settingsOpen = false;
    this.universeSettingsOpen = false;
    try {
      const [snapshot, records] = await measurePerf('fu:initial-load', () =>
        Promise.all([this.browserSession.session.loadActive(), this.browserSession.session.listScenarioRecords()]),
      );
      if (this.isDisposed()) return;
      this.records = records;
      void this.refreshSlots();
      this.run = snapshot.state;
      this.syncWireSeenForRun(snapshot.state?.runId ?? null);
      this.loaded = true;
      if (snapshot.state !== null) {
        this.adoptScenarioSelection(snapshot.state);
        this.frontOfficeSection = defaultFrontOfficeSectionFor(snapshot.state);
        if (_initialViewModeFor(snapshot.state) === 'report') {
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
        this.prewarmWorker(rebuildRushPresentationFor(this.selectedScenarioId)?.definition.season.seasonYear ?? 2026, true);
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

  /** Reloads the save-slot summaries into reactive state (never throws). */
  async refreshSlots(): Promise<UniverseSaveSummary[]> {
    if (this.isDisposed()) return [...this.slots];
    this.slotsLoading = true;
    try {
      const next = await measurePerf('fu:slot-list', () => this.browserSession.session.listSlots());
      if (!this.isDisposed()) this.slots = next;
      return next;
    } catch (cause) {
      if (!this.isDisposed()) this.error = friendlyErrorMessage(cause);
      return [...this.slots];
    } finally {
      if (!this.isDisposed()) this.slotsLoading = false;
    }
  }

  async listSlots(): Promise<UniverseSaveSummary[]> {
    return this.refreshSlots();
  }

  /** Season/team picker rows from the worker catalog (cached after first load). */
  async listStartingSeasons(): Promise<UniverseStartingSeason[]> {
    if (this.startingSeasonsLoaded || this.isDisposed()) return [...this.startingSeasons];
    const seasons = await this.browserSession.session.listStartingSeasons();
    if (this.isDisposed()) return seasons;
    this.startingSeasons = seasons;
    this.startingSeasonsLoaded = true;
    return seasons;
  }

  /** Fantasy-draft pool rows for a season (cached per season). */
  async listDraftPlayers(seasonKey: string): Promise<UniverseDraftPlayer[]> {
    const cached = this.draftPlayersCache.get(seasonKey);
    if (cached !== undefined) return [...cached];
    const players = await this.browserSession.session.listDraftPlayers(seasonKey);
    if (!this.isDisposed()) this.draftPlayersCache.set(seasonKey, players);
    return players;
  }

  selectScenario(scenarioId: UniverseScenarioId): void {
    this.selectedScenarioId = scenarioId;
  }

  private activateRun(state: UniverseState, scenarioId?: UniverseScenarioId): void {
    this.queries.clear();
    this.pendingResumeTargetSlot = null;
    this.noticePrimaryAction = null;
    this.run = state;
    this.settingsOpen = false;
    this.universeSettingsOpen = false;
    this.syncWireSeenForRun(state.runId);
    if (scenarioId === undefined) this.adoptScenarioSelection(state);
    else this.selectedScenarioId = scenarioId;
    this.viewMode = _initialViewModeFor(state);
    this.activeTab = 'home';
    this.teamSection = 'roster';
    this.frontOfficeSection = defaultFrontOfficeSectionFor(state);
    this.saveStatus = 'saved';
  }

  /**
   * Starts a new independent MyNBA save slot (`setup` + player-chosen
   * `name`), makes it active, and opens it in the hub. Existing slots are
   * untouched. Returns false (with `error` set) when the start fails.
   */
  async startUniverse(setup: UniverseSetup, name: string): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    this.queries.abortAll();
    this.busy = true;
    const kindLabel =
      setup.kind === 'franchise' ? 'Franchise' : setup.kind === 'fantasy-draft' ? 'Fantasy Draft' : 'Rebuild Rush challenge';
    this.busyLabel = `Starting ${kindLabel}…`;
    this.saveStatus = 'saving';
    this.error = null;
    this.clearNotice();
    try {
      const state = await measurePerf('fu:create-save', () => this.browserSession.session.startUniverse(setup, name));
      if (this.isDisposed()) return false;
      this.activateRun(state, setup.kind === 'hot-seat' ? setup.scenarioId : undefined);
      const label = name.trim();
      this.showNotice({
        tone: 'positive',
        text: label.length > 0 ? `Started “${label}”. Save created locally.` : `Started your ${kindLabel}. Save created locally.`,
      });
      void this.refreshSlots();
      if (this.viewMode === 'report') void this.ensureOutcome();
      else void this.loadVisibleQueries();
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

  /** Runs a slot mutation with shared busy/error teardown; `after` runs before the result is returned. */
  private async slotAction<T>(
    label: string,
    options: { readonly abortQueries?: boolean; readonly saving?: boolean },
    action: () => Promise<T>,
    after: (value: T) => void,
  ): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    if (options.abortQueries === true) this.queries.abortAll();
    this.busy = true;
    this.busyLabel = label;
    if (options.saving === true) this.saveStatus = 'saving';
    this.error = null;
    try {
      const value = await action();
      if (this.isDisposed()) return false;
      after(value);
      return true;
    } catch (cause) {
      if (this.isDisposed()) return false;
      if (options.saving === true) this.saveStatus = 'error';
      this.error = friendlyErrorMessage(cause);
      return false;
    } finally {
      if (!this.isDisposed()) {
        this.busy = false;
        this.busyLabel = null;
      }
    }
  }

  /** Switches the active slot to `runId` and opens that run. */
  async selectSlot(runId: string): Promise<boolean> {
    const slotName = this.slots.find((slot) => slot.runId === runId)?.name;
    return this.slotAction(
      'Loading save…',
      { abortQueries: true },
      () => measurePerf('fu:open-save', () => this.browserSession.session.selectSlot(runId)),
      (state) => {
        this.activateRun(state);
        this.showNotice({ tone: 'positive', text: slotName !== undefined ? `Loaded “${slotName}”.` : 'Save loaded.' });
        void this.refreshSlots();
        if (this.viewMode === 'report') void this.ensureOutcome();
        else void this.loadVisibleQueries();
      },
    );
  }

  /** Branches a slot into an independent copy (same seed/state); the branch is not activated. */
  async branchSlot(runId: string): Promise<boolean> {
    return this.slotAction(
      'Branching save…',
      {},
      () => this.browserSession.session.branchSlot(runId),
      () => {
        this.showNotice({ tone: 'positive', text: 'Save branched — timeline copied.' });
        void this.refreshSlots();
      },
    );
  }

  /** Deletes a slot; deleting the active slot returns to the shelf. */
  async deleteSlot(runId: string): Promise<boolean> {
    const wasActive = this.run?.runId === runId;
    return this.slotAction(
      'Deleting save…',
      { abortQueries: true },
      () => this.browserSession.session.deleteSlot(runId),
      () => {
        if (wasActive) {
          this.queries.clear();
          this.run = null;
          this.viewMode = 'shelf';
          this.saveStatus = 'idle';
        }
        this.showNotice({ tone: 'positive', text: 'Save deleted.' });
        void this.refreshSlots();
      },
    );
  }

  async renameSlot(runId: string, name: string): Promise<boolean> {
    return this.slotAction(
      'Renaming save…',
      {},
      () => this.browserSession.session.renameSlot(runId, name),
      () => {
        this.showNotice({ tone: 'positive', text: 'Save renamed.' });
        void this.refreshSlots();
      },
    );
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
    if (this.run === null || !canOpenFrozenReport(this.run)) return;
    this.viewMode = 'report';
    void this.ensureOutcome();
  }

  backToShelf(): void {
    this.viewMode = 'shelf';
    this.wireOpen = false;
    this.settingsOpen = false;
    this.universeSettingsOpen = false;
    this.error = null;
    void this.refreshRecords();
    void this.refreshSlots();
  }

  setTab(tab: UniverseHubTab): void {
    this.activeTab = tab;
    this.error = null;
    void this.loadVisibleQueries();
  }

  openTeam(section?: UniverseTeamSection): void {
    if (section !== undefined) {
      this.teamSection = section;
    }
    // Roster sections live under Roster; coaching/staff under Coaching.
    this.activeTab = this.teamSection === 'rotation' || this.teamSection === 'staff' ? 'coaching' : 'roster';
    this.error = null;
    void this.loadVisibleQueries();
  }

  setTeamSection(section: UniverseTeamSection): void {
    this.teamSection = section;
    this.error = null;
    void this.loadVisibleQueries();
  }

  setSimPreference(next: 'stepped' | 'quick'): void {
    this.simPreference = next;
    _saveSimPreference(next);
  }

  openFrontOffice(section?: UniverseFrontOfficeSection): void {
    if (section !== undefined) {
      this.frontOfficeSection = section;
    } else if (this.run !== null) {
      this.frontOfficeSection = defaultFrontOfficeSectionFor(this.run);
    }
    // Trades are their own top-level destination; the rest of the office
    // (cap, assets, roster moves, contextual offseason desk) is Front Office.
    this.activeTab = this.frontOfficeSection === 'trade' ? 'trades' : 'front-office';
    this.error = null;
    void this.loadVisibleQueries();
  }

  /** Opens the incoming-offers deck in place over the current screen. */
  openIncomingOffers(): void {
    this.incomingOffersOpen = true;
    void this.ensureTradeBlock();
  }

  setIncomingOffersOpen(open: boolean): void {
    this.incomingOffersOpen = open;
    if (open) void this.ensureTradeBlock();
  }

  /**
   * Shops a player/pick from anywhere (roster, assets): the offers popup
   * opens in place via FranchiseUniverseTradePopups consuming this request — the
   * player is not yanked into the Trade Room, and nothing trades until
   * they accept an offer in the deck (which still asks to confirm).
   */
  openShopTarget(target: UniverseTradeShopTarget): void {
    this.pendingShopTarget = target;
    this.shopTargetRequest += 1;
  }

  setShopDialogOpen(open: boolean): void {
    this.shopDialogOpen = open;
  }

  /** Opens the shop-offers deck for `target` and fetches rival offers. */
  async openShopOffersFor(target: UniverseTradeShopTarget): Promise<void> {
    const state = this.run;
    if (state === null || this.isDisposed() || !deadlineStatusOf(state).open) return;
    const token = ++this.shopFetchToken;
    this.shopTarget = target;
    this.shopBusy = true;
    this.shopError = null;
    const playerLabelOf = (playerId: string): string =>
      state.players.find((player) => player.playerId === playerId)?.displayName ?? playerId;
    const assetLabelOf = (assetId: string): string => {
      const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset === undefined) return assetId;
      const abbr = state.teams.find((team) => team.teamId === asset.ownerTeamId)?.abbreviation ?? '';
      return assetShortLabel(asset, () => abbr);
    };
    if (target.kind === 'player') {
      this.shoppedLabel = playerLabelOf(target.playerId);
    } else if (target.kind === 'draft-asset') {
      this.shoppedLabel = assetLabelOf(target.assetId);
    } else {
      // Package label: name the first pieces, summarize the rest.
      const pieces = [...target.playerIds.map(playerLabelOf), ...target.assetIds.map(assetLabelOf)];
      this.shoppedLabel = pieces.length <= 3 ? pieces.join(' + ') : `${pieces.slice(0, 2).join(' + ')} + ${String(pieces.length - 2)} more`;
    }
    this.shopDialogOpen = true;
    try {
      const offers = await this.shopTrade(target, 5);
      if (token !== this.shopFetchToken || this.isDisposed()) return;
      if (offers !== null) {
        this.shopOffers = offers;
        this.shopOffersRevision = this.run?.revision ?? -1;
      }
    } catch (cause) {
      if (token !== this.shopFetchToken || this.isDisposed()) return;
      this.shopError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (token === this.shopFetchToken && !this.isDisposed()) {
        this.shopBusy = false;
      }
    }
  }

  retryShopOffers(): void {
    if (this.shopTarget !== null) void this.openShopOffersFor(this.shopTarget);
  }

  resetShopResults(): void {
    this.shopFetchToken += 1;
    this.shopBusy = false;
    this.shopOffers = null;
    this.shopError = null;
  }

  /**
   * The one trade entry point that DOES navigate: an explicit "edit in
   * builder" from an offer deck loads the proposal into the Trade Room.
   */
  openTradeProposal(proposal: TradeProposal, offerId: string | null = null): void {
    this.pendingTradeProposal = { proposal, offerId };
    this.tradeProposalRequest += 1;
    this.incomingOffersOpen = false;
    this.shopDialogOpen = false;
    this.activeTab = 'trades';
    this.frontOfficeSection = 'trade';
    this.error = null;
    void this.loadVisibleQueries();
  }

  consumePendingTradeProposal(): { readonly proposal: TradeProposal; readonly offerId: string | null } | null {
    const pending = this.pendingTradeProposal;
    this.pendingTradeProposal = null;
    return pending;
  }

  /**
   * Declines every live offer in one sweep — the alternative to confirming
   * each one individually or ignoring them until their clocks lapse.
   * Returns how many were declined; failures are reported by dispatch.
   */
  async declineAllLiveOffers(offerIds: readonly string[]): Promise<number> {
    if (this.isDisposed() || this.busy || offerIds.length === 0) return 0;
    let declined = 0;
    for (const [index, offerId] of offerIds.entries()) {
      const ok = await this.dispatch(
        { type: 'respond-hot-seat-incoming-offer', offerId, action: 'decline' },
        {
          busyLabel:
            offerIds.length === 1 ? 'Declining live offer…' : `Declining live offers (${String(index + 1)}/${String(offerIds.length)})…`,
          fromBatch: true,
        },
      );
      if (ok) declined += 1;
    }
    if (declined > 0 && !this.isDisposed()) {
      this.showNotice({
        tone: 'positive',
        text: `Declined ${String(declined)} live offer${declined === 1 ? '' : 's'}. Rivals may call again when the market moves.`,
      });
    }
    return declined;
  }

  /** Opens the Trade Room builder with `teamId` preselected as the partner. */
  openTradeWithTeam(teamId: string): void {
    this.pendingTradePartnerId = teamId;
    this.tradePartnerRequest += 1;
    this.activeTab = 'trades';
    this.frontOfficeSection = 'trade';
    this.error = null;
    void this.loadVisibleQueries();
  }

  /** True exactly once per `openTradeWithTeam()` request; returns the partner team id. */
  consumeTradePartnerRequest(): string | null {
    if (this.tradePartnerRequest > this.consumedTradePartnerRequest) {
      this.consumedTradePartnerRequest = this.tradePartnerRequest;
      const teamId = this.pendingTradePartnerId;
      this.pendingTradePartnerId = null;
      return teamId;
    }
    return null;
  }

  consumePendingShopTarget(): UniverseTradeShopTarget | null {
    const target = this.pendingShopTarget;
    this.pendingShopTarget = null;
    return target;
  }

  async advanceRegularGame(): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive || this.run === null) return false;
    if (this.run.phase !== 'regular-season') return false;
    const pacing = regularSeasonPacingOf(this.run);
    const maxAllowed = pacing.beforeDeadline ? pacing.gamesLeftToLastChance : pacing.afterDeadline ? pacing.gamesLeftToSeasonEnd : 0;
    if (maxAllowed <= 0) return false;
    if (this.simPreference === 'quick') {
      return this.runRegularBatch(pacing.gamesPlayed + 1, {
        quick: true,
        pauseForNewOffers: true,
        labelFor: () => 'Quick simming 1 game…',
      });
    }
    return this.dispatch({ type: 'advance-hot-seat-regular', slots: 1, record: true }, { busyLabel: 'Simming game…', primary: true });
  }

  closePlayback(): void {
    this.playback = null;
  }

  requestStopSimulation(): void {
    if (this.batchActive) {
      this.simStopRequested = true;
    }
  }

  private currentRegularState(): UniverseState | null {
    const state = this.run;
    return state !== null && state.phase === 'regular-season' ? state : null;
  }

  private playoffsRun(): UniverseState | null {
    const state = this.run;
    return state !== null && state.phase === 'playoffs' ? state : null;
  }

  private activeUserPlayoffSeries(state: UniverseState): LeaguePlayoffSeries | null {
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
   * Shared regular-season batch loop. Stepped mode advances one unrecorded
   * game per dispatch so GameCast can interrupt; quick mode advances up to
   * ten games per dispatch with optional live-offer short-circuiting. Both
   * stop at the target slot or the trade-deadline last-chance game and
   * honour Pause between dispatches.
   */
  private async runRegularBatch(
    requestedTargetSlot: number,
    mode: {
      readonly quick: boolean;
      readonly pauseForNewOffers?: boolean;
      readonly labelFor?: (remaining: number, effectiveTarget: number) => string;
    },
  ): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    if (this.currentRegularState() === null) return false;
    const normalizedTarget = Math.floor(requestedTargetSlot);
    if (!Number.isFinite(normalizedTarget)) return false;

    this.batchActive = true;
    this.batchSimulating = true;
    this.simStopRequested = false;
    this.simRecap = null;
    this.unseenSimRecap = null;
    const batchStartState = this.currentRegularState();
    let pausedByCondition = false;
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
        const pauseForOffers =
          mode.quick && mode.pauseForNewOffers === true && pacing.beforeDeadline && universeAutomationSettingsOf(current).pauseOnLiveOffer;
        const offersBefore = _pendingOfferIdsOf(current);
        // Pause conditions evaluate inside the engine loop per slot, so
        // quick sim keeps ten-game chunks (one dispatch, one save).
        const pausePolicy = universePausePolicyOf(this.pauseSettings, this.watchlistIds);
        const commandPausePolicy =
          pausePolicy === null
            ? null
            : {
                conditions: pausePolicy.conditions as Record<string, boolean>,
                watchedPlayerIds: (pausePolicy.watchedPlayerIds ?? []) as never,
              };
        const ok = await this.dispatch(
          mode.quick
            ? {
                type: 'advance-hot-seat-regular',
                slots: Math.min(10, remaining),
                ...(pauseForOffers ? { pauseForNewOffers: true } : {}),
                ...(commandPausePolicy === null ? {} : { pausePolicy: commandPausePolicy }),
              }
            : { type: 'advance-hot-seat-regular', slots: 1, ...(commandPausePolicy === null ? {} : { pausePolicy: commandPausePolicy }) },
          {
            busyLabel: mode.quick
              ? (mode.labelFor?.(remaining, effectiveTarget) ?? 'Quick simming…')
              : `Simming G${String(pacing.gamesPlayed + 1)}…`,
            fromBatch: true,
          },
        );
        if (!ok) return advancedAny;
        const after = this.currentRegularState();
        if (after === null || after.season.completedRegularSlots <= pacing.gamesPlayed) break;
        advancedAny = true;
        const shouldPause = mode.quick ? pauseForOffers : pacing.beforeDeadline && universeAutomationSettingsOf(after).pauseOnLiveOffer;
        if (shouldPause) {
          const freshOffers = _newPendingOffers(offersBefore, after);
          if (freshOffers.length > 0) {
            pausedByCondition = true;
            this.pendingResumeTargetSlot = resumeStateWhenPaused(effectiveTarget, after.season.completedRegularSlots).targetSlot;
            this.showNotice(
              { tone: 'positive', text: _newOfferPauseText(freshOffers), level: 'decision' },
              { primaryAction: { label: 'Review offers', run: () => this.openIncomingOffers() } },
            );
            break;
          }
        }
        if (after.season.completedRegularSlots < effectiveTarget) {
          const hit = universePauseHitFor(current, after, this.pauseSettings, new Set(this.watchlistIds));
          if (hit !== null) {
            pausedByCondition = true;
            this.pendingResumeTargetSlot = resumeStateWhenPaused(effectiveTarget, after.season.completedRegularSlots).targetSlot;
            this.showNotice({ tone: 'positive', text: `${hit.detail} (${hit.label} pause)`, level: 'decision' });
            break;
          }
        }
      }
      return advancedAny;
    } finally {
      this.batchActive = false;
      this.batchSimulating = false;
      this.simStopRequested = false;
      if (advancedAny && batchStartState !== null && !this.isDisposed()) {
        // The run itself: the final stretch may have crossed into the
        // playoffs phase, where currentRegularState() returns null and
        // the recap would vanish exactly when seeding matters most.
        const endState = this.run;
        const slotsAdvanced = endState === null ? 0 : endState.season.completedRegularSlots - batchStartState.season.completedRegularSlots;
        if (endState !== null && (slotsAdvanced >= 2 || pausedByCondition)) {
          const builtRecap = buildUniverseSimRecap(batchStartState, endState, { watchedPlayerIds: new Set(this.watchlistIds) });
          const shouldShow =
            builtRecap !== null &&
            simRecapShouldAutoShow(builtRecap, { pausedByCondition, phaseChanged: endState.phase !== batchStartState.phase });
          this.simRecap = shouldShow ? builtRecap : null;
          this.unseenSimRecap = builtRecap !== null && !shouldShow ? builtRecap : null;
        }
      }
      this.refreshAfterBatch(advancedAny);
    }
  }

  private refreshAfterBatch(advancedAny: boolean): void {
    if (!advancedAny || this.isDisposed()) return;
    if (this.viewMode === 'report') void this.ensureOutcome();
    else void this.loadVisibleQueries();
  }

  /**
   * Shared target-slot sim for the schedule jumps (deadline, season end,
   * inspector pick-a-game): quick mode batches in chunks, stepped mode
   * ticks one game at a time; Pause stops either between dispatches and
   * the batch never crosses the trade deadline.
   */
  private async simRegularTo(
    targetSlot: number,
    quickLabelFor: (remaining: number, effectiveTarget: number) => string,
    options: { readonly forceQuick?: boolean } = {},
  ): Promise<boolean> {
    // Jump actions (finish the season, sim to the deadline) always take the
    // quick path: stepped preference means one worker dispatch + one save
    // per game, which turns an 82-game finish into 82 round-trips. Stepped
    // pacing still governs the step buttons, where per-game playback matters.
    if (options.forceQuick === true || this.simPreference === 'quick') {
      return this.runRegularBatch(targetSlot, { quick: true, pauseForNewOffers: true, labelFor: quickLabelFor });
    }
    return this.runRegularBatch(targetSlot, { quick: false });
  }

  async simRegularToSlot(targetSlot: number): Promise<boolean> {
    return this.simRegularTo(
      targetSlot,
      (remaining, effectiveTarget) => `Quick simming to G${String(effectiveTarget)} (${String(remaining)} left)…`,
    );
  }

  async simToDeadline(): Promise<boolean> {
    const state = this.currentRegularState();
    if (state === null) return false;
    const pacing = regularSeasonPacingOf(state);
    if (pacing.gamesLeftToLastChance <= 0) return false;
    return this.simRegularTo(pacing.lastOpenTradeGame, (remaining) => `Quick simming to deadline (${String(remaining)} left)…`, {
      forceQuick: true,
    });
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
      { type: 'advance-hot-seat-regular', slots: step, ...(step === 1 ? { record: true } : {}) },
      { busyLabel: 'Closing deadline & simming game…', primary: true },
    );
  }

  /**
   * Finishes the whole offseason in one dispatch. The engine auto-
   * completes delegated duties and holds for a newly arrived live
   * offer; manual-only decisions stay with the desk when the matching
   * automation toggle is off (callers gate on autoCompleteOffseason).
   */
  async finishOffseason(): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive || this.run === null) return false;
    if (this.run.phase !== 'options-extensions-fa') return false;
    return this.dispatch({ type: 'advance-hot-seat-offseason' }, { busyLabel: 'Finishing offseason…', primary: true });
  }

  async finishRegularSeason(): Promise<void> {
    await this.simRegularTo(82, (remaining) => `Quick finishing season (${String(remaining)} left)…`, { forceQuick: true });
  }

  async simPlayoffGame(): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive || this.run === null) return false;
    if (this.run.phase !== 'playoffs') return false;
    return this.dispatch(
      { type: 'advance-hot-seat-playoffs', record: this.simPreference === 'stepped' },
      { busyLabel: 'Simming playoff game…', primary: true },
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
  /** Steps unrecorded playoff slates until `stopWhen` matches or a dispatch stalls. */
  private async runPlayoffBatch(busyLabel: string, stopWhen: (state: UniverseState) => boolean = () => false): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive || this.run === null) return false;
    if (this.run.phase !== 'playoffs') return false;
    this.batchActive = true;
    this.batchSimulating = true;
    this.simStopRequested = false;
    let advancedAny = false;
    try {
      for (let guard = 0; guard < 512; guard += 1) {
        if (!this.shouldContinueBatch()) break;
        const current = this.playoffsRun();
        if (current === null || stopWhen(current)) break;
        const revisionBefore = current.revision;
        const ok = await this.dispatch({ type: 'advance-hot-seat-playoffs' }, { busyLabel, fromBatch: true });
        if (!ok) break;
        advancedAny = true;
        const after = this.playoffsRun();
        if (after === null || after.revision === revisionBefore || stopWhen(after)) break;
      }
      return advancedAny;
    } finally {
      this.batchActive = false;
      this.batchSimulating = false;
      this.simStopRequested = false;
      this.refreshAfterBatch(advancedAny);
    }
  }

  async simPlayoffSeries(): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive || this.run === null) return false;
    if (this.run.phase !== 'playoffs') return false;
    const target = this.activeUserPlayoffSeries(this.run);
    if (target === null) return false;
    const targetSeriesId = target.seriesId;
    return this.runPlayoffBatch('Simming playoff series…', (state) => this.activeUserPlayoffSeries(state)?.seriesId !== targetSeriesId);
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
      return this.dispatch({ type: 'advance-hot-seat-playoffs', finish: true }, { busyLabel: 'Finishing playoffs…', primary: true });
    }
    return this.runPlayoffBatch('Simming playoff game…');
  }

  setFrontOfficeSection(section: UniverseFrontOfficeSection): void {
    this.frontOfficeSection = section;
    void this.loadVisibleQueries();
  }

  setWireOpen(open: boolean): void {
    this.wireOpen = open;
    if (open) {
      this.markWireSeen();
      void this.ensureWire().then(() => {
        if (this.wireOpen) this.markWireSeen();
      });
    }
  }

  setSettingsOpen(open: boolean): void {
    this.settingsOpen = open;
  }

  setUniverseSettingsOpen(open: boolean): void {
    this.universeSettingsOpen = open;
  }

  clearError(): void {
    this.error = null;
  }

  clearNotice(): void {
    // Notice state only — the sim-resume target is owned by
    // universe-sim-resume.ts and survives notice churn (e.g. the
    // confirmation toast after a trade response).
    this.cancelNoticeTimer();
    this.notice = null;
    this.noticePrimaryAction = null;
    this.noticeRemainingMs = null;
    this.noticeHoldMs = null;
  }

  /** Resumes a batch paused mid-flight toward its original target. */
  async resumePendingSim(): Promise<boolean> {
    const target = this.pendingResumeTargetSlot;
    if (target === null || this.isDisposed() || this.busy || this.batchActive) return false;
    this.pendingResumeTargetSlot = null;
    this.clearNotice();
    return this.simRegularToSlot(target);
  }

  /** Forgets a paused batch's target without resuming (resume chip discard). */
  discardResumeTarget(): void {
    this.pendingResumeTargetSlot = null;
  }

  /** Freezes the notice countdown while the player interacts with it. */
  pauseNoticeTimer(): void {
    if (this.noticeTimer === null || this.noticeHoldMs === null) return;
    this.noticeRemainingMs = Math.max(250, this.noticeHoldMs - (Date.now() - this.noticeStartedAt));
    this.cancelNoticeTimer();
  }

  resumeNoticeTimer(): void {
    if (this.noticeTimer !== null || this.notice === null || this.noticeRemainingMs === null) return;
    const ms = this.noticeRemainingMs;
    this.noticeRemainingMs = null;
    this.noticeHoldMs = ms;
    this.noticeStartedAt = Date.now();
    this.armNoticeTimer(ms);
  }

  /**
   * Shows dispatch feedback in three levels: routine successes are quiet
   * (~1.8s), rejections are actionable (~6s), and decision notices stay
   * until the player acts or dismisses them. Any explicit hold wins. A
   * new notice restarts the clock; hovering/focusing pauses it.
   */
  private showNotice(
    notice: UniverseNotice,
    options: { readonly holdMs?: number; readonly primaryAction?: { readonly label: string; readonly run: () => void } | null } = {},
  ): void {
    this.cancelNoticeTimer();
    const level = notice.level ?? (notice.tone === 'negative' ? 'action' : 'quiet');
    this.notice = level === notice.level ? notice : { ...notice, level };
    this.noticePrimaryAction = options.primaryAction ?? null;
    // Deliberately no resume-target handling here: notices and sim
    // resume are separate state owners (see universe-sim-resume.ts).
    const ms = options.holdMs ?? (level === 'quiet' ? 1800 : level === 'action' ? 6000 : null);
    this.noticeHoldMs = ms;
    this.noticeRemainingMs = ms;
    this.noticeStartedAt = Date.now();
    if (ms !== null) this.armNoticeTimer(ms);
  }

  private armNoticeTimer(ms: number): void {
    const timer = setTimeout(() => {
      if (this.noticeTimer === timer) this.noticeTimer = null;
      if (!this.isDisposed()) {
        this.notice = null;
        this.noticePrimaryAction = null;
        this.noticeRemainingMs = null;
        this.noticeHoldMs = null;
      }
    }, ms);
    this.noticeTimer = timer;
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
      (timer as { unref: () => void }).unref();
    }
  }

  private cancelNoticeTimer(): void {
    if (this.noticeTimer !== null) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
  }

  async dispatch(
    draft: UniverseCommandDraft,
    options: {
      readonly busyLabel?: string;
      readonly successPrefix?: string;
      readonly fromBatch?: boolean;
      readonly primary?: boolean;
    } = {},
  ): Promise<boolean> {
    if (this.isDisposed() || this.busy || (this.batchActive && options.fromBatch !== true) || this.run === null) {
      return false;
    }
    const prevPhase = this.run.phase;
    this.busy = true;
    this.playback = null;
    this.busyLabel = options.busyLabel ?? 'Saving move…';
    this.busyIsPrimaryAction = options.primary === true || options.fromBatch === true;
    this.saveStatus = 'saving';
    this.error = null;
    try {
      const outcome = await measurePerf(`fu:command ${draft.type}`, () => this.browserSession.session.dispatch(draft));
      if (this.isDisposed()) return false;
      this.queries.abortAll();
      this.run = outcome.state;
      // Resume survives trade responses and other non-simming commands;
      // it clears only when the season actually reaches the target.
      this.pendingResumeTargetSlot = resumeStateAfterDispatch({ targetSlot: this.pendingResumeTargetSlot }, outcome.state).targetSlot;
      if (outcome.result.status === 'rejected') {
        this.saveStatus = 'idle';
        this.showNotice({ tone: 'negative', text: outcome.result.summary });
        return false;
      }
      this.saveStatus = 'saved';
      // Batch sims dispatch once per game: toasting every summary would
      // flicker over the live status line, so only single moves announce.
      if (options.fromBatch !== true) {
        this.showNotice({
          tone: 'positive',
          text: options.successPrefix ? `${options.successPrefix} ${outcome.result.summary}` : outcome.result.summary,
        });
      } else {
        this.clearNotice();
      }
      if (outcome.result.playback !== undefined) {
        const playback = outcome.result.playback;
        this.playback = { game: playback, label: `${playback.result.away.displayName} @ ${playback.result.home.displayName}` };
      }
      if (
        outcome.state.phase !== prevPhase &&
        (this.activeTab === 'office' || this.activeTab === 'front-office' || this.activeTab === 'trades')
      ) {
        this.frontOfficeSection = defaultFrontOfficeSectionFor(outcome.state);
      }
      if ((outcome.state.status === 'completed' || outcome.state.status === 'fired') && this.viewMode !== 'report') {
        this.viewMode = 'report';
      }
      // Scenario records are only surfaced on the entry shelf, which refreshes
      // them on return; skipping this read keeps stepped sims and moves snappy.
      if (this.viewMode === 'report') {
        void this.ensureOutcome();
      } else if (options.fromBatch !== true) {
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
        this.busyIsPrimaryAction = false;
      }
    }
  }

  async previewOffseasonOffer(
    playerId: UniverseState['players'][number]['playerId'],
    offer: {
      readonly contractType: OffseasonContractType;
      readonly firstYearSalaryDollars: number;
      readonly years: number;
      readonly option: OffseasonContractOption;
      readonly role?: UniverseRoleExpectation;
      readonly minutes?: number;
      readonly raisePercent?: number;
      readonly noTradeClause?: boolean;
    },
  ): Promise<UniverseOffseasonOfferResult | null> {
    return this.queryWithTransport('offer-preview', (transport, state, signal) =>
      transport.query('offseasonOfferPreview', state, { playerId, offer }, { signal, expectedRevision: state.revision }),
    );
  }

  async shopTrade(target: UniverseTradeShopTarget, maxOffers = 5): Promise<TradeOffer[] | null> {
    return this.queryWithTransport('shop-trade', (transport, state, signal) =>
      transport.query(
        'shopTrade',
        state,
        { shopRequest: { teamId: state.userTeamId, target, maxOffers } },
        { signal, expectedRevision: state.revision },
      ),
    );
  }

  async evaluateDraftTrade(proposal: TradeProposal): Promise<UniverseDraftTradePreviewView | null> {
    return this.queryWithTransport('eval-draft-trade', (transport, state, signal) =>
      transport.query('draftTradePreview', state, { proposal }, { signal, expectedRevision: state.revision }),
    );
  }

  async evaluateTrade(proposal: TradeProposal): Promise<UniverseTradeEvaluationView | null> {
    return this.queryWithTransport('eval-trade', (transport, state, signal) =>
      transport.query('evaluateTrade', state, { proposal }, { signal, expectedRevision: state.revision }),
    );
  }

  async tradeCounters(proposal: TradeProposal, maxCounters = 5): Promise<UniverseTradeCounter[] | null> {
    return this.queryWithTransport('trade-counters', (transport, state, signal) =>
      transport.query('tradeCounters', state, { proposal, maxCounters }, { signal, expectedRevision: state.revision }),
    );
  }

  private async queryWithTransport<T>(
    label: string,
    query: (transport: BrowserUniverseSession['transport'], state: UniverseState, signal: AbortSignal) => Promise<T>,
  ): Promise<T | null> {
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    return this.queries.cancellable({ label, state, run: ({ signal }) => query(this.browserSession.transport, state, signal) });
  }

  async loadVisibleQueries(force = false): Promise<void> {
    const state = this.run;
    if (this.isDisposed() || state === null) return;
    if (this.viewMode === 'report') {
      await this.ensureOutcome(force);
      return;
    }
    if (this.viewMode !== 'hub') return;

    const tabLabel =
      this.activeTab === 'team' || this.activeTab === 'roster' || this.activeTab === 'coaching'
        ? `team/${this.teamSection}`
        : this.activeTab === 'office' || this.activeTab === 'front-office' || this.activeTab === 'trades'
          ? `office/${this.frontOfficeSection}`
          : this.activeTab;
    const finishTabLoad = startPerfTimer(`fu:tab-load ${tabLabel}`);
    try {
      await this.loadTabQueries(state, force);
    } finally {
      finishTabLoad();
    }
  }

  private async loadTabQueries(state: UniverseState, force = false): Promise<void> {
    const tasks: Promise<void>[] = [this.ensureOutlook(force), this.ensureCap(force)];
    if (this.activeTab === 'home') {
      tasks.push(this.ensurePatience(force));
      tasks.push(this.ensureStandings(force));
      tasks.push(this.ensureWire(force));
    } else if (this.activeTab === 'around' || this.activeTab === 'wire') {
      tasks.push(this.ensureWire(force));
    } else if (this.activeTab === 'team' || this.activeTab === 'roster' || this.activeTab === 'coaching') {
      tasks.push(this.ensurePatience(force));
      if (this.teamSection === 'rotation') {
        tasks.push(this.ensureRotation(force));
      }
    } else if (this.activeTab === 'office' || this.activeTab === 'front-office' || this.activeTab === 'trades') {
      if (this.activeTab === 'trades' || this.frontOfficeSection === 'trade') {
        tasks.push(this.ensureTradeBlock(force));
      } else if (this.frontOfficeSection === 'transition' && state.phase === 'lottery-and-draft') {
        tasks.push(this.ensureLottery(force));
        tasks.push(this.ensureDraftBoard(force));
      } else if (this.frontOfficeSection === 'transition' && state.phase === 'options-extensions-fa') {
        tasks.push(this.ensureOffseasonBoard(force));
      }
    } else if (this.activeTab === 'league' || this.activeTab === 'stats') {
      tasks.push(this.ensureStandings(force));
    }
    await Promise.allSettled(tasks);
  }

  ensureCap(force = false): Promise<void> {
    return this.ensureQuery('capSummary', force);
  }

  ensureRotation(force = false): Promise<void> {
    return this.ensureQuery('rotation', force);
  }

  ensureOutlook(force = false): Promise<void> {
    return this.ensureQuery('seatOutlook', force);
  }

  ensureOutcome(force = false): Promise<void> {
    return this.ensureQuery('outcomeView', force);
  }

  ensureStandings(force = false): Promise<void> {
    return this.ensureQuery('standings', force);
  }

  ensurePatience(force = false): Promise<void> {
    return this.ensureQuery('patienceBoard', force);
  }

  ensureLottery(force = false): Promise<void> {
    return this.ensureQuery('lotteryView', force);
  }

  ensureDraftBoard(force = false): Promise<void> {
    return this.ensureQuery('draftBoard', force);
  }

  ensureOffseasonBoard(force = false): Promise<void> {
    return this.ensureQuery('offseasonBoard', force);
  }

  ensureTradeBlock(force = false): Promise<void> {
    return this.ensureQuery('tradeBlock', force);
  }

  ensureWire(force = false): Promise<void> {
    return this.ensureQuery('wireFeed', force);
  }

  private ensureQuery(key: UniverseQueryKey, force: boolean): Promise<void> {
    const state = this.run;
    if (this.isDisposed() || state === null) return Promise.resolve();
    return this.queries.ensure({
      key,
      state,
      force,
      load: (current, options) =>
        measurePerf<unknown>(`fu:query ${key}`, () =>
          key === 'wireFeed'
            ? this.browserSession.transport.query('wireFeed', current, { maxSparks: 6 }, options)
            : this.browserSession.transport.query(key, current, undefined, options),
        ),
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelNoticeTimer();
    this.simStopRequested = true;
    this.queries.abortAll();
    this.browserSession.dispose();
  }
}

export type { UniverseNotice, UniversePlaybackRequest, SaveIndicator } from './universe-controller-storage.ts';

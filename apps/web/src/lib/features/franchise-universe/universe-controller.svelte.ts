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
  HotSeatScenarioId,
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
import { NBA_PLAYOFF_SERIES_WINS, hotSeatScenarioIdSchema } from '@hoop-rush/data-contracts';
import {
  defaultFrontOfficeSectionFor,
  universeAutomationSettingsOf,
  regularSeasonPacingOf,
  seriesWinnerOf,
} from '@hoop-rush/engine';
import { measurePerf, startPerfTimer } from '#lib/perf/franchise-perf.js';
import { createBrowserUniverseSession } from './universe-session.js';
import type { BrowserUniverseSession } from './universe-session.js';
import {
  assetShortLabel,
  canOpenFrozenReport,
  deadlineStatusOf,
  friendlyErrorMessage,
  scenarioMetaOf,
} from './universe-presentation.js';
import type {
  UniverseFrontOfficeSection,
  UniverseHubTab,
  UniverseTeamSection,
} from './universe-presentation.js';
import {
  _initialViewModeFor,
  _loadSimPreference,
  _loadWireSeenCount,
  _newOfferPauseText,
  _newPendingOffers,
  _pendingOfferIdsOf,
  _saveSimPreference,
  _saveWireSeenCount,
} from './universe-controller-storage.ts';
import type {
  UniverseNotice,
  UniversePlaybackRequest,
  SaveIndicator,
  _RevisionCache,
} from './universe-controller-storage.ts';

export class UniverseController {
  private readonly browserSession: BrowserUniverseSession;
  private readonly controllers = new Map<string, AbortController>();
  private readonly queryInFlight = new Map<
    UniverseQueryKey,
    { revision: number; promise: Promise<void> }
  >();
  private disposed = false;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private batchActive = false;
  private pendingShopTarget: UniverseTradeShopTarget | null = null;
  private consumedTradeViewRequest = 0;
  private pendingTradePartnerId: string | null = null;
  private consumedTradePartnerRequest = 0;
  private shopFetchToken = 0;
  private pendingTradeProposal: {
    readonly proposal: TradeProposal;
    readonly offerId: string | null;
  } | null = null;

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
  viewMode = $state<'shelf' | 'hub' | 'report'>('shelf');
  activeTab = $state<UniverseHubTab>('home');
  teamSection = $state<UniverseTeamSection>('roster');
  frontOfficeSection = $state<UniverseFrontOfficeSection>('trade');
  simPreference = $state<'stepped' | 'quick'>(_loadSimPreference());
  selectedScenarioId = $state<HotSeatScenarioId>('okc-2012');
  wireOpen = $state(false);
  /** Staff & trade policy dialog visibility (per session, not persisted). */
  settingsOpen = $state(false);
  /** Wire ledger/patience total already seen for the active run (see setWireOpen). */
  wireSeenCount = $state(0);
  /** Monotonic request for the Trade Room to show its live Offers view. */
  tradeViewRequest = $state(0);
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

  queryCache = $state.raw<Partial<Record<UniverseQueryKey, _RevisionCache<unknown>>>>({});

  queryLoading = $state<Readonly<Record<string, boolean>>>({});
  queryErrors = $state<Readonly<Record<string, string | null>>>({});

  constructor(browserSession?: BrowserUniverseSession) {
    this.browserSession = browserSession ?? createBrowserUniverseSession();
  }

  recordFor(scenarioId: HotSeatScenarioId): HotSeatScenarioRecord | null {
    return this.records.find((record) => record.scenarioId === scenarioId) ?? null;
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
  }

  private markWireSeen(): void {
    const state = this.run;
    if (state === null) return;
    const total = state.gmLedger.length + state.patienceEvents.length;
    this.wireSeenCount = total;
    _saveWireSeenCount(state.runId, total);
  }

  private adoptScenarioSelection(state: UniverseState): void {
    const variant = state.variant ?? 'hot-seat';
    if (variant !== 'hot-seat') return;
    const parsed = hotSeatScenarioIdSchema.safeParse(state.header.scenarioId);
    if (parsed.success) this.selectedScenarioId = parsed.data;
  }

  private currentQuery<K extends UniverseQueryKey>(key: K): UniverseQueryResult<K> | null {
    const state = this.run;
    const cache = this.queryCache[key] as _RevisionCache<UniverseQueryResult<K>> | undefined;
    if (state === null || cache === undefined || cache.revision !== state.revision) return null;
    return cache.value;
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
  /** Unread Wire items: lifetime ledger/patience total minus what the drawer has shown. */
  readonly wireUnreadCount = $derived.by(() => {
    const state = this.run;
    if (state === null) return 0;
    return Math.max(0, state.gmLedger.length + state.patienceEvents.length - this.wireSeenCount);
  });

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
    this.settingsOpen = false;
    try {
      const [snapshot, records] = await measurePerf('fu:initial-load', () =>
        Promise.all([
          this.browserSession.session.loadActive(),
          this.browserSession.session.listScenarioRecords(),
        ]),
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

  selectScenario(scenarioId: HotSeatScenarioId): void {
    this.selectedScenarioId = scenarioId;
  }

  /**
   * Starts a new independent MyNBA save slot (`setup` + player-chosen
   * `name`), makes it active, and opens it in the hub. Existing slots are
   * untouched. Returns false (with `error` set) when the start fails.
   */
  async startUniverse(setup: UniverseSetup, name: string): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    this.abortAllQueries();
    this.busy = true;
    const kindLabel =
      setup.kind === 'franchise'
        ? 'Franchise'
        : setup.kind === 'fantasy-draft'
          ? 'Fantasy Draft'
          : 'Hot Seat scenario';
    this.busyLabel = `Starting ${kindLabel}…`;
    this.saveStatus = 'saving';
    this.error = null;
    this.clearNotice();
    try {
      const state = await measurePerf('fu:create-save', () =>
        this.browserSession.session.startUniverse(setup, name),
      );
      if (this.isDisposed()) return false;
      this.clearCaches();
      this.run = state;
      this.settingsOpen = false;
      this.syncWireSeenForRun(state.runId);
      if (setup.kind === 'hot-seat') this.selectedScenarioId = setup.scenarioId;
      this.viewMode = _initialViewModeFor(state);
      this.activeTab = 'home';
      this.teamSection = 'roster';
      this.frontOfficeSection = defaultFrontOfficeSectionFor(state);
      this.saveStatus = 'saved';
      const label = name.trim();
      this.showNotice({
        tone: 'positive',
        text:
          label.length > 0
            ? `Started “${label}”. Save created locally.`
            : `Started your ${kindLabel}. Save created locally.`,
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

  /** Switches the active slot to `runId` and opens that run. */
  async selectSlot(runId: string): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    this.abortAllQueries();
    this.busy = true;
    this.busyLabel = 'Loading save…';
    this.error = null;
    const slotName = this.slots.find((slot) => slot.runId === runId)?.name;
    try {
      const state = await measurePerf('fu:open-save', () =>
        this.browserSession.session.selectSlot(runId),
      );
      if (this.isDisposed()) return false;
      this.clearCaches();
      this.run = state;
      this.settingsOpen = false;
      this.syncWireSeenForRun(state.runId);
      this.adoptScenarioSelection(state);
      this.viewMode = _initialViewModeFor(state);
      this.activeTab = 'home';
      this.teamSection = 'roster';
      this.frontOfficeSection = defaultFrontOfficeSectionFor(state);
      this.saveStatus = 'saved';
      this.showNotice({
        tone: 'positive',
        text: slotName !== undefined ? `Loaded “${slotName}”.` : 'Save loaded.',
      });
      void this.refreshSlots();
      if (this.viewMode === 'report') void this.ensureOutcome();
      else void this.loadVisibleQueries();
      return true;
    } catch (cause) {
      if (this.isDisposed()) return false;
      this.error = friendlyErrorMessage(cause);
      return false;
    } finally {
      if (!this.isDisposed()) {
        this.busy = false;
        this.busyLabel = null;
      }
    }
  }

  /** Branches a slot into an independent copy (same seed/state); the branch is not activated. */
  async branchSlot(runId: string): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    this.busy = true;
    this.busyLabel = 'Branching save…';
    this.error = null;
    try {
      await this.browserSession.session.branchSlot(runId);
      if (this.isDisposed()) return false;
      this.showNotice({ tone: 'positive', text: 'Save branched — timeline copied.' });
      void this.refreshSlots();
      return true;
    } catch (cause) {
      if (this.isDisposed()) return false;
      this.error = friendlyErrorMessage(cause);
      return false;
    } finally {
      if (!this.isDisposed()) {
        this.busy = false;
        this.busyLabel = null;
      }
    }
  }

  /** Deletes a slot; deleting the active slot returns to the shelf. */
  async deleteSlot(runId: string): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    this.abortAllQueries();
    this.busy = true;
    this.busyLabel = 'Deleting save…';
    this.error = null;
    const wasActive = this.run?.runId === runId;
    try {
      await this.browserSession.session.deleteSlot(runId);
      if (this.isDisposed()) return false;
      if (wasActive) {
        this.clearCaches();
        this.run = null;
        this.viewMode = 'shelf';
        this.saveStatus = 'idle';
      }
      this.showNotice({ tone: 'positive', text: 'Save deleted.' });
      void this.refreshSlots();
      return true;
    } catch (cause) {
      if (this.isDisposed()) return false;
      this.error = friendlyErrorMessage(cause);
      return false;
    } finally {
      if (!this.isDisposed()) {
        this.busy = false;
        this.busyLabel = null;
      }
    }
  }

  async renameSlot(runId: string, name: string): Promise<boolean> {
    if (this.isDisposed() || this.busy || this.batchActive) return false;
    this.busy = true;
    this.busyLabel = 'Renaming save…';
    this.error = null;
    try {
      await this.browserSession.session.renameSlot(runId, name);
      if (this.isDisposed()) return false;
      this.showNotice({ tone: 'positive', text: 'Save renamed.' });
      void this.refreshSlots();
      return true;
    } catch (cause) {
      if (this.isDisposed()) return false;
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
    if (this.run === null || !canOpenFrozenReport(this.run)) return;
    this.viewMode = 'report';
    void this.ensureOutcome();
  }

  backToShelf(): void {
    this.viewMode = 'shelf';
    this.wireOpen = false;
    this.settingsOpen = false;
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
    this.activeTab = 'team';
    if (section !== undefined) {
      this.teamSection = section;
    }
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
    this.activeTab = 'office';
    if (section !== undefined) {
      this.frontOfficeSection = section;
    } else if (this.run !== null) {
      this.frontOfficeSection = defaultFrontOfficeSectionFor(this.run);
    }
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

  /** Legacy alias: reviewing offers no longer routes into the Trade Room. */
  openTradeOffers(): void {
    this.openIncomingOffers();
  }

  /** Whether a Trade Room deep link is still waiting to be consumed. */
  hasPendingTradeRequest(): boolean {
    return (
      this.tradeViewRequest > this.consumedTradeViewRequest ||
      this.tradePartnerRequest > this.consumedTradePartnerRequest ||
      this.pendingShopTarget !== null ||
      this.pendingTradeProposal !== null
    );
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
    this.shoppedLabel =
      target.kind === 'player'
        ? (state.players.find((player) => player.playerId === target.playerId)?.displayName ??
          target.playerId)
        : (() => {
            const asset = state.draftAssets.find((entry) => entry.pickId === target.assetId);
            if (asset === undefined) return target.assetId;
            const abbr =
              state.teams.find((team) => team.teamId === asset.ownerTeamId)?.abbreviation ?? '';
            return assetShortLabel(asset, () => abbr);
          })();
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
    this.activeTab = 'office';
    this.frontOfficeSection = 'trade';
    this.error = null;
    void this.loadVisibleQueries();
  }

  consumePendingTradeProposal(): {
    readonly proposal: TradeProposal;
    readonly offerId: string | null;
  } | null {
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
            offerIds.length === 1
              ? 'Declining live offer…'
              : `Declining live offers (${String(index + 1)}/${String(offerIds.length)})…`,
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
    this.activeTab = 'office';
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
        { busyLabel: 'Simming game…', primary: true },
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
        const offersBefore = _pendingOfferIdsOf(current);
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
        // never runs out mid-sim without the user seeing it — unless the
        // player switched the live-offer pause off in staff settings.
        const after = this.currentRegularState();
        if (
          after !== null &&
          pacing.beforeDeadline &&
          universeAutomationSettingsOf(after).pauseOnLiveOffer
        ) {
          const freshOffers = _newPendingOffers(offersBefore, after);
          if (freshOffers.length > 0) {
            this.showNotice({ tone: 'positive', text: _newOfferPauseText(freshOffers) }, 7000);
            break;
          }
        }
      }
      return advancedAny;
    } finally {
      this.batchActive = false;
      this.batchSimulating = false;
      this.simStopRequested = false;
      this.refreshAfterBatch(advancedAny);
    }
  }

  private refreshAfterBatch(advancedAny: boolean): void {
    if (!advancedAny || this.isDisposed()) return;
    if (this.viewMode === 'report') void this.ensureOutcome();
    else void this.loadVisibleQueries();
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
        const pauseForOffers =
          options.pauseForNewOffers === true &&
          pacing.beforeDeadline &&
          universeAutomationSettingsOf(current).pauseOnLiveOffer;
        const step = Math.min(10, remaining);
        const offersBefore = _pendingOfferIdsOf(current);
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
          const freshOffers = _newPendingOffers(offersBefore, after);
          if (freshOffers.length > 0) {
            this.showNotice({ tone: 'positive', text: _newOfferPauseText(freshOffers) }, 7000);
            break;
          }
        }
      }
      return advancedAny;
    } finally {
      this.batchActive = false;
      this.batchSimulating = false;
      this.simStopRequested = false;
      this.refreshAfterBatch(advancedAny);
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
      { busyLabel: 'Closing deadline & simming game…', primary: true },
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
      this.refreshAfterBatch(advancedAny);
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
        { busyLabel: 'Finishing playoffs…', primary: true },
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
      this.refreshAfterBatch(advancedAny);
    }
  }

  setFrontOfficeSection(section: UniverseFrontOfficeSection): void {
    this.frontOfficeSection = section;
    void this.loadVisibleQueries();
  }

  setWireOpen(open: boolean): void {
    this.wireOpen = open;
    if (open) {
      this.markWireSeen();
      void this.ensureWire();
    }
  }

  setSettingsOpen(open: boolean): void {
    this.settingsOpen = open;
  }

  clearError(): void {
    this.error = null;
  }

  clearNotice(): void {
    this.cancelNoticeTimer();
    this.notice = null;
  }

  /**
   * Shows dispatch feedback as a transient toast: it clears itself (3.5s,
   * 6s for rejections, or the caller's hold) so the player never has to
   * hunt for a Dismiss button after every move. A new notice restarts the
   * clock; clearNotice (the toast's close affordance) cancels it.
   */
  private showNotice(notice: UniverseNotice, holdMs?: number): void {
    this.cancelNoticeTimer();
    this.notice = notice;
    const ms = holdMs ?? (notice.tone === 'negative' ? 6000 : 3500);
    const timer = setTimeout(() => {
      if (this.noticeTimer === timer) this.noticeTimer = null;
      if (!this.isDisposed()) this.notice = null;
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
    this.busyIsPrimaryAction = options.primary === true || options.fromBatch === true;
    this.saveStatus = 'saving';
    this.error = null;
    try {
      const outcome = await measurePerf(`fu:command ${draft.type}`, () =>
        this.browserSession.session.dispatch(draft),
      );
      if (this.isDisposed()) return false;
      this.abortAllQueries();
      this.run = outcome.state;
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
          text: options.successPrefix
            ? `${options.successPrefix} ${outcome.result.summary}`
            : outcome.result.summary,
        });
      } else {
        this.clearNotice();
      }
      if (outcome.result.playback !== undefined) {
        const playback = outcome.result.playback;
        this.playback = {
          game: playback,
          label: `${playback.result.away.displayName} @ ${playback.result.home.displayName}`,
        };
      }
      if (outcome.state.phase !== prevPhase && this.activeTab === 'office') {
        this.frontOfficeSection = defaultFrontOfficeSectionFor(outcome.state);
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
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    const controller = this.replaceController('offer-preview');
    try {
      const result = await this.browserSession.transport.query(
        'offseasonOfferPreview',
        state,
        { playerId, offer },
        { signal: controller.signal, expectedRevision: state.revision },
      );
      if (this.isDisposed() || this.run?.revision !== state.revision) return null;
      return result;
    } catch (cause) {
      if (this.isCancelled(cause)) return null;
      throw cause;
    }
  }

  async shopTrade(target: UniverseTradeShopTarget, maxOffers = 5): Promise<TradeOffer[] | null> {
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    const controller = this.replaceController('shop-trade');
    try {
      const offers = await this.browserSession.transport.query(
        'shopTrade',
        state,
        { shopRequest: { teamId: state.userTeamId, target, maxOffers } },
        { signal: controller.signal, expectedRevision: state.revision },
      );
      if (this.isDisposed() || this.run?.revision !== state.revision) return null;
      return offers;
    } catch (cause) {
      if (this.isCancelled(cause)) return null;
      throw cause;
    }
  }

  async evaluateDraftTrade(proposal: TradeProposal): Promise<UniverseDraftTradePreviewView | null> {
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    const controller = this.replaceController('eval-draft-trade');
    try {
      const preview = await this.browserSession.transport.query(
        'draftTradePreview',
        state,
        { proposal },
        {
          signal: controller.signal,
          expectedRevision: state.revision,
        },
      );
      if (this.isDisposed() || this.run?.revision !== state.revision) return null;
      return preview;
    } catch (cause) {
      if (this.isCancelled(cause)) return null;
      throw cause;
    }
  }

  async evaluateTrade(proposal: TradeProposal): Promise<UniverseTradeEvaluationView | null> {
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    const controller = this.replaceController('eval-trade');
    try {
      const evaluation = await this.browserSession.transport.query(
        'evaluateTrade',
        state,
        { proposal },
        {
          signal: controller.signal,
          expectedRevision: state.revision,
        },
      );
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
  ): Promise<UniverseTradeCounter[] | null> {
    const state = this.run;
    if (this.isDisposed() || state === null) return null;
    const controller = this.replaceController('trade-counters');
    try {
      const counters = await this.browserSession.transport.query(
        'tradeCounters',
        state,
        { proposal, maxCounters },
        { signal: controller.signal, expectedRevision: state.revision },
      );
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

    const tabLabel =
      this.activeTab === 'team'
        ? `team/${this.teamSection}`
        : this.activeTab === 'office'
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
    if (!force && this.queryCache[key]?.revision === state.revision) return Promise.resolve();
    const inFlight = this.queryInFlight.get(key);
    if (inFlight !== undefined && inFlight.revision === state.revision) {
      // A load for this revision is already running. Share it instead of
      // aborting and restarting: restarting rewrites loading/error state,
      // which re-triggers any effect that read that state to call ensure
      // again, looping until Svelte's update-depth guard throws (and the
      // aborted query would never land). A forced retry while a load is
      // in flight also lands here — that load is already fetching fresh
      // data for this revision.
      return inFlight.promise;
    }
    const promise = this.runQuery(key, state);
    this.queryInFlight.set(key, { revision: state.revision, promise });
    void promise.then(
      () => this.clearQueryInFlight(key, promise),
      () => this.clearQueryInFlight(key, promise),
    );
    return promise;
  }

  private clearQueryInFlight(key: UniverseQueryKey, promise: Promise<void>): void {
    if (this.queryInFlight.get(key)?.promise === promise) this.queryInFlight.delete(key);
  }

  private async runQuery(key: UniverseQueryKey, state: UniverseState): Promise<void> {
    const controller = this.replaceController(key);
    this.setQueryLoading(key, true);
    this.setQueryError(key, null);
    try {
      const options = {
        signal: controller.signal,
        expectedRevision: state.revision,
      };
      const value: unknown = await measurePerf<unknown>(`fu:query ${key}`, () =>
        key === 'wireFeed'
          ? this.browserSession.transport.query('wireFeed', state, { maxSparks: 6 }, options)
          : this.browserSession.transport.query(key, state, undefined, options),
      );
      if (this.isDisposed() || this.run?.revision !== state.revision) return;
      this.queryCache = { ...this.queryCache, [key]: { revision: state.revision, value } };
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
    // Skip redundant writes: a fresh object identity would re-trigger
    // every effect/derived that read this record, even when nothing changed.
    if (this.queryLoading[key] === value) return;
    this.queryLoading = { ...this.queryLoading, [key]: value };
  }

  private setQueryError(key: string, value: string | null): void {
    if ((this.queryErrors[key] ?? null) === value) return;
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
    // Aborted loads must not satisfy dedupe for the next run/revision;
    // their identity-checked cleanup becomes a no-op once replaced.
    this.queryInFlight.clear();
  }

  private clearCaches(): void {
    this.queryCache = {};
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
    this.cancelNoticeTimer();
    this.simStopRequested = true;
    this.abortAllQueries();
    this.browserSession.dispose();
  }
}

export type {
  UniverseNotice,
  UniversePlaybackRequest,
  SaveIndicator,
} from './universe-controller-storage.ts';

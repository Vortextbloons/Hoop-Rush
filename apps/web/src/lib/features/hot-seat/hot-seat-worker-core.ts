import {
  HOT_SEAT_DRAFT_WORKOUT_LIMIT,
  HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
  eraSimulationProfileSchema,
  seedFromString,
  seedSchema,
  hoopRushManifestSchema,
  hotSeatStateSchema,
  hotSeatWorkerMessageSchema,
  rewriteCatalogSchema,
  verifySha256,
  type EraSimulationProfile,
  type HoopRushManifest,
  type HotSeatCommand,
  type HotSeatDraftBoardView,
  type HotSeatState,
  type HotSeatTeamTradeEvaluationView,
  type HotSeatTradeEvaluationView,
  type HotSeatWorkerErrorCode,
  type HotSeatWorkerMessage,
  type HotSeatWorkerRequest,
  type RewriteCatalog,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import {
  applyHotSeatCommand,
  buildHotSeatCapSummary,
  buildHotSeatOutcomeView,
  buildHotSeatPatienceBoard,
  buildHotSeatSeatOutlook,
  buildHotSeatWireFeed,
  computeHotSeatStandings,
  createEngineContext,
  createHotSeatRuntimeDriver,
  createMyNbaState,
  ensureHotSeatDraftStarted,
  evaluateHotSeatDraftTrade,
  evaluateTradeProposal,
  hotSeatDraftBoard,
  hotSeatEraProfileForSeason,
  hotSeatLegalTradeCounters,
  hotSeatLotteryRevealView,
  hotSeatOffseasonBoard,
  hotSeatOffseasonOfferPreview,
  hotSeatRotationProjection,
  hotSeatShopTradeTarget,
  hotSeatTradeBlock,
  historicalContractFor,
  hotSeatTradeVerdict,
  parseHotSeatHistoricalCatalog,
  toTradeLeagueIndex,
  type EngineContext,
  type HotSeatHistoricalCatalog,
} from '@hoop-rush/engine';

import type { HotSeatQueryRequestType } from './hot-seat-queries.ts';

export interface HotSeatWorkerPerfReport {
  readonly requestId: string;
  readonly requestType: string;
  /** Time spent executing the request (including asset awaits, excluding wire parse). */
  readonly applyMs: number;
  /** Time spent validating the response against the worker wire schema. */
  readonly parseMs: number;
}

export interface HotSeatWorkerCoreDeps {
  /** Raw bytes for an asset URL. Defaults to `fetch` with an ok check. */
  fetchBytes?: (url: string) => Promise<ArrayBuffer>;
  /** Shared engine context for the worker lifetime. */
  engineContext?: EngineContext;
  /**
   * Origin used to absolutize root-relative asset URLs. The worker glue
   * passes its own `location.origin`; Node tests inject absolute URLs and
   * may omit this.
   */
  baseOrigin?: string;
  /**
   * Optional diagnostics sink for worker-side request timings. When omitted,
   * the worker reports only if it was spawned with the `hot-seat-perf` name
   * (or a `perf=1` location query). Posting is a tiny side-channel message
   * that the transport consumes before wire validation; it never touches the
   * authoritative response or save data.
   */
  perfReporter?: ((report: HotSeatWorkerPerfReport) => void) | null;
}

function defaultWorkerPerfReporter(): ((report: HotSeatWorkerPerfReport) => void) | null {
  const scope = globalThis as {
    name?: unknown;
    postMessage?: unknown;
    location?: { search?: unknown };
  };
  if (typeof scope.postMessage !== 'function') return null;
  const named = scope.name === 'hot-seat-perf';
  const query =
    typeof scope.location?.search === 'string' && scope.location.search.includes('perf=1');
  if (!named && !query) return null;
  const post = scope.postMessage as (message: unknown) => void;
  return (report) => {
    try {
      post({
        type: 'hot-seat-perf',
        schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
        ...report,
      });
    } catch {
      // Diagnostics are best-effort and must never affect request handling.
    }
  };
}

function workerNowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

class HotSeatWorkerRequestError extends Error {
  readonly code: HotSeatWorkerErrorCode;
  constructor(code: HotSeatWorkerErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const DRAFT_COMMAND_TYPES: ReadonlySet<HotSeatCommand['type']> = new Set([
  'run-hot-seat-draft',
  'make-hot-seat-draft-pick',
  'scout-hot-seat-prospect',
  'simulate-hot-seat-draft-picks',
  'invite-hot-seat-summer-league',
  'sign-hot-seat-udfa',
]);

// Remembered outcomes carry a full serialized state, so only the latest
// retry or two for the active run are worth retaining; sessions serialize
// dispatches, so an immediate duplicate is the only retry that matters.
const MAX_REMEMBERED_DISPATCHES = 2;
// The transport reuses a state token across the dispatch and follow-up
// queries it triggers. Keeping the most recent states covers the active
// state, queries already queued against the previous state, and remembered
// retry outcomes without retaining the whole run's history.
const MAX_CACHED_STATES = 8;

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function seasonYearOfSeasonKey(seasonKey: string): number {
  return Number(seasonKey.slice(0, 4));
}

/** Declared run variant: top-level `state.variant` (the engine agreement). */
function variantOf(state: HotSeatState): string | null {
  const top = (state as { readonly variant?: unknown }).variant;
  return typeof top === 'string' && top.length > 0 ? top : null;
}

function isAbsoluteUrl(url: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
}

/**
 * Absolutize a possibly root-relative asset URL (the shape
 * `resolveAssetUrl` returns on the main thread) against an origin. Absolute
 * URLs pass through untouched; without a known origin the URL is returned
 * as-is so bare `fetch` semantics apply (Node tests inject absolute URLs).
 */
function absolutizeUrl(url: string, origin: string | undefined): string {
  if (isAbsoluteUrl(url) || origin === undefined) return url;
  try {
    return new URL(url, `${origin}/`).toString();
  } catch {
    return url;
  }
}

/**
 * Resolve a manifest-relative asset URL against the manifest URL itself, so
 * a leading-slash entry can never drop a subpath deployment base. The
 * manifest URL may be root-relative (e.g. `/base/data/manifest.json`), so
 * it is absolutized against the worker origin first — `new URL` refuses a
 * relative base.
 */
function resolveAgainstManifest(
  manifestUrl: string,
  entryUrl: string,
  origin: string | undefined,
): string {
  if (isAbsoluteUrl(entryUrl)) return entryUrl;
  const relative = entryUrl.replace(/^\//, '');
  return new URL(relative, absolutizeUrl(manifestUrl, origin)).toString();
}

async function defaultFetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`hot seat asset request failed: ${String(response.status)} ${url}`);
  }
  return response.arrayBuffer();
}

type ResponseFields = Record<string, unknown>;

function teamEvaluationView(
  evaluation: ReturnType<typeof evaluateTradeProposal>['teams'][number],
  extraVetoes: readonly string[] = [],
): HotSeatTeamTradeEvaluationView {
  return {
    teamId: evaluation.teamId as HotSeatTeamTradeEvaluationView['teamId'],
    personality: evaluation.personality,
    incoming: {
      playerIds: [
        ...evaluation.incoming.playerIds,
      ] as HotSeatTeamTradeEvaluationView['incoming']['playerIds'],
      assetIds: [...evaluation.incoming.assetIds],
    },
    outgoing: {
      playerIds: [
        ...evaluation.outgoing.playerIds,
      ] as HotSeatTeamTradeEvaluationView['outgoing']['playerIds'],
      assetIds: [...evaluation.outgoing.assetIds],
    },
    incomingValue: evaluation.incomingValue,
    outgoingValue: evaluation.outgoingValue,
    netGain: evaluation.netGain,
    requiredNetGain: evaluation.requiredNetGain,
    threshold: evaluation.threshold,
    accepted: evaluation.accepted,
    vetoes: [...new Set([...evaluation.vetoes, ...extraVetoes])].slice(0, 16),
  };
}

/**
 * Saves that entered the lottery phase before the draft was started eagerly
 * (or were persisted mid-transition) have `draft === null` in that phase, so
 * the lottery/draft-board projections come back null and the reveal controls
 * have nothing to act on. Query states arrive as worker-side clones, so
 * starting the draft here only shapes this response; the first reveal
 * dispatch persists the same draft for real.
 */
function ensureDraftStartedForLotteryQueries(state: HotSeatState): void {
  if (state.phase !== 'lottery-and-draft' || state.draft !== null) return;
  try {
    ensureHotSeatDraftStarted(state);
  } catch {
    // Leave the projection null; the room surfaces its retry state.
  }
}

/**
 * Worker-side Hot Seat engine: owns the parsed historical catalog, the era
 * simulation profiles, and the engine context for the worker lifetime.
 *
 * Requests run on one serial queue (cancel messages jump the queue), so a
 * dispatch can never interleave with another dispatch against the same
 * snapshot. Asset loads are cached per URL and cleared on failure so the
 * next request retries; each load retries once with a cache-busted URL
 * before failing. Dispatch outcomes are remembered by
 * `runId:commandId:expectedRevision`, so a duplicated dispatch message
 * returns the original outcome instead of applying the command twice.
 * The catalog is only loaded for scenario creation, draft commands, and
 * the draft board query; other requests never pay for it.
 */
export class HotSeatWorkerCore {
  private readonly fetchBytes: (url: string) => Promise<ArrayBuffer>;
  private readonly engineContext: EngineContext;
  private readonly baseOrigin: string | undefined;
  private readonly perfReporter: ((report: HotSeatWorkerPerfReport) => void) | null;
  private readonly catalogCache = new Map<string, Promise<HotSeatHistoricalCatalog>>();
  private readonly rewriteCatalogCache = new Map<string, Promise<RewriteCatalog>>();
  private readonly manifestCache = new Map<string, Promise<HoopRushManifest>>();
  private readonly profileCache = new Map<string, Promise<EraSimulationProfile>>();
  private readonly rememberedDispatches = new Map<
    string,
    { readonly runId: string; readonly message: HotSeatWorkerMessage }
  >();
  private readonly cachedStates = new Map<string, HotSeatState>();
  private readonly cancelledRequests = new Set<string>();
  private tail: Promise<void> = Promise.resolve();
  private assetRetryCounter = 0;
  private stateTokenCounter = 0;

  constructor(deps: HotSeatWorkerCoreDeps = {}) {
    this.fetchBytes = deps.fetchBytes ?? defaultFetchBytes;
    this.engineContext = deps.engineContext ?? createEngineContext();
    this.baseOrigin = deps.baseOrigin;
    this.perfReporter =
      deps.perfReporter === undefined ? defaultWorkerPerfReporter() : deps.perfReporter;
  }

  private absolute(url: string): string {
    return absolutizeUrl(url, this.baseOrigin);
  }

  private rememberState(state: HotSeatState): string {
    this.stateTokenCounter += 1;
    const token = `state-${String(this.stateTokenCounter)}`;
    this.cachedStates.set(token, state);
    while (this.cachedStates.size > MAX_CACHED_STATES) {
      const oldest = this.cachedStates.keys().next().value;
      if (oldest === undefined) break;
      this.cachedStates.delete(oldest);
    }
    return token;
  }

  private stateFor(request: {
    readonly state?: HotSeatState;
    readonly stateToken?: string;
  }): HotSeatState {
    if (request.state !== undefined) {
      if (request.stateToken !== undefined) {
        this.cachedStates.delete(request.stateToken);
        this.cachedStates.set(request.stateToken, request.state);
        while (this.cachedStates.size > MAX_CACHED_STATES) {
          const oldest = this.cachedStates.keys().next().value;
          if (oldest === undefined) break;
          this.cachedStates.delete(oldest);
        }
      }
      return request.state;
    }
    const token = request.stateToken;
    if (token !== undefined) {
      const cached = this.cachedStates.get(token);
      if (cached !== undefined) {
        this.cachedStates.delete(token);
        this.cachedStates.set(token, cached);
        return cached;
      }
    }
    throw new HotSeatWorkerRequestError(
      'invalid-query',
      'hot seat worker could not resolve the supplied state',
    );
  }

  /** Test/diagnostic introspection: catalog versions parsed so far. */
  get cachedCatalogCount(): number {
    return this.catalogCache.size;
  }

  cancel(targetRequestId: string): void {
    this.cancelledRequests.add(targetRequestId);
  }

  async handle(request: HotSeatWorkerRequest): Promise<HotSeatWorkerMessage | null> {
    if (request.type === 'hot-seat-cancel') {
      this.cancel(request.targetRequestId);
      return null;
    }
    const run = this.tail.then(() => this.execute(request));
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async execute(
    request: Exclude<HotSeatWorkerRequest, { type: 'hot-seat-cancel' }>,
  ): Promise<HotSeatWorkerMessage> {
    const perf = this.perfReporter;
    const applyStart = perf === null ? 0 : workerNowMs();
    try {
      this.throwIfCancelled(request.requestId);
      const fields = await this.executeRequest(request);
      this.throwIfCancelled(request.requestId);
      const parseStart = perf === null ? 0 : workerNowMs();
      const message = hotSeatWorkerMessageSchema.parse({
        schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
        requestId: request.requestId,
        ...fields,
      });
      if (perf !== null) {
        perf({
          requestId: request.requestId,
          requestType: request.type,
          applyMs: parseStart - applyStart,
          parseMs: workerNowMs() - parseStart,
        });
      }
      return message;
    } catch (error) {
      if (error instanceof HotSeatWorkerRequestError) {
        return errorResponse(request.requestId, error.code, error.message);
      }
      return errorResponse(
        request.requestId,
        'internal',
        errorMessage(error, 'unknown hot seat worker failure').slice(0, 512),
      );
    } finally {
      this.cancelledRequests.delete(request.requestId);
    }
  }

  private throwIfCancelled(requestId: string): void {
    if (this.cancelledRequests.has(requestId)) {
      throw new HotSeatWorkerRequestError('cancelled', 'hot seat worker request cancelled');
    }
  }

  private async executeRequest(
    request: Exclude<HotSeatWorkerRequest, { type: 'hot-seat-cancel' }>,
  ): Promise<ResponseFields> {
    if (request.type === 'hot-seat-warm') {
      const work: Array<Promise<unknown>> = [this.manifestFor(request.manifestUrl)];
      if (request.loadCatalog === true) work.push(this.catalogFor(request.catalogUrl));
      await Promise.all(work);
      this.throwIfCancelled(request.requestId);
      if (request.seasonYear !== undefined) {
        await this.profileForSeason(request.manifestUrl, request.seasonYear);
      }
      this.throwIfCancelled(request.requestId);
      return { type: 'hot-seat-warmed' };
    }

    if (request.type === 'hot-seat-create-my-nba-run') {
      const catalog = await this.catalogFor(request.catalogUrl);
      this.throwIfCancelled(request.requestId);
      const rewriteCatalog =
        request.setup.kind === 'historical'
          ? await this.rewriteCatalogForRequest(request)
          : undefined;
      this.throwIfCancelled(request.requestId);
      const state = createMyNbaState({
        setup: request.setup,
        catalog,
        runId: request.runId,
        runSeed: request.runSeed,
        nowIso: request.nowIso,
        ...(rewriteCatalog === undefined ? {} : { rewriteCatalog }),
      });
      const validated = hotSeatStateSchema.parse(state);
      if (variantOf(validated) !== request.setup.kind) {
        throw new HotSeatWorkerRequestError(
          'internal',
          `hot seat MyNBA ${request.setup.kind} run did not preserve its variant on the created state`,
        );
      }
      return {
        type: 'hot-seat-created',
        state: validated,
        stateToken: this.rememberState(validated),
      };
    }
    if (request.type === 'hot-seat-starting-seasons-query') {
      return { type: 'hot-seat-starting-seasons', seasons: await this.startingSeasons(request) };
    }
    if (request.type === 'hot-seat-draft-players-query') {
      return {
        type: 'hot-seat-draft-players',
        players: await this.draftPlayers(request),
      };
    }
    if (request.type === 'hot-seat-historical-scenarios-query') {
      return {
        type: 'hot-seat-historical-scenarios',
        scenarios: await this.historicalScenarios(request),
      };
    }

    const state = this.stateFor(request);
    if (request.type === 'hot-seat-dispatch') return this.dispatch(request, state);
    const handlers: {
      [K in HotSeatQueryRequestType]: (
        request: Extract<import('@hoop-rush/data-contracts').HotSeatWorkerRequest, { type: K }>,
        state: HotSeatState,
      ) => Promise<ResponseFields> | ResponseFields;
    } = {
      'hot-seat-draft-board-query': async (query, current) => {
        ensureDraftStartedForLotteryQueries(current);
        return {
          type: 'hot-seat-draft-board',
          board: await this.draftBoard(query, current),
        };
      },
      'hot-seat-lottery-view-query': (_query, current) => {
        ensureDraftStartedForLotteryQueries(current);
        return {
          type: 'hot-seat-lottery-view',
          view: hotSeatLotteryRevealView(current),
        };
      },
      'hot-seat-trade-block-query': (_query, current) => ({
        type: 'hot-seat-trade-block',
        block: hotSeatTradeBlock(current),
      }),
      'hot-seat-shop-trade-query': (query, current) => {
        const { shopRequest } = query;
        if (shopRequest.teamId !== current.userTeamId) {
          throw new HotSeatWorkerRequestError(
            'invalid-query',
            `hot seat trade shop team ${shopRequest.teamId} is not the user team ${current.userTeamId}`,
          );
        }
        return {
          type: 'hot-seat-shop-trade',
          offers: hotSeatShopTradeTarget(current, shopRequest.target, {
            maxOffers: shopRequest.maxOffers ?? 5,
          }),
        };
      },
      'hot-seat-trade-evaluation-query': (query, current) => ({
        type: 'hot-seat-trade-evaluation',
        evaluation: this.tradeEvaluation(current, query.proposal),
      }),
      'hot-seat-draft-trade-preview-query': (query, current) => ({
        type: 'hot-seat-draft-trade-preview',
        preview: evaluateHotSeatDraftTrade(current, query.proposal),
      }),
      'hot-seat-trade-counters-query': (query, current) => ({
        type: 'hot-seat-trade-counters',
        counters: hotSeatLegalTradeCounters(current, query.proposal, {
          maxCounters: query.maxCounters ?? 5,
        }),
      }),
      'hot-seat-rotation-query': (_query, current) => ({
        type: 'hot-seat-rotation',
        projection: hotSeatRotationProjection(current),
      }),
      'hot-seat-cap-summary-query': (_query, current) => ({
        type: 'hot-seat-cap-summary',
        summary: buildHotSeatCapSummary(current),
      }),
      'hot-seat-standings-query': (_query, current) => {
        const standings = computeHotSeatStandings(current);
        return { type: 'hot-seat-standings', east: standings.east, west: standings.west };
      },
      'hot-seat-offseason-board-query': (_query, current) => ({
        type: 'hot-seat-offseason-board',
        board: hotSeatOffseasonBoard(current),
      }),
      'hot-seat-offseason-offer-preview-query': (query, current) => ({
        type: 'hot-seat-offseason-offer-preview',
        result: hotSeatOffseasonOfferPreview(current, query.playerId, query.offer),
      }),
      'hot-seat-patience-board-query': (_query, current) => ({
        type: 'hot-seat-patience-board',
        board: buildHotSeatPatienceBoard(current),
      }),
      'hot-seat-seat-outlook-query': (_query, current) => ({
        type: 'hot-seat-seat-outlook',
        outlook: buildHotSeatSeatOutlook(current),
      }),
      'hot-seat-outcome-view-query': (_query, current) => ({
        type: 'hot-seat-outcome-view',
        view: buildHotSeatOutcomeView(current),
      }),
      'hot-seat-wire-feed-query': (query, current) => ({
        type: 'hot-seat-wire-feed',
        feed: buildHotSeatWireFeed(current, {
          ...(query.maxSparks === undefined ? {} : { maxSparks: query.maxSparks }),
        }),
      }),
    };
    const handler = handlers[request.type] as (
      query: typeof request,
      current: HotSeatState,
    ) => Promise<ResponseFields> | ResponseFields;
    return handler(request, state);
  }

  private async dispatch(
    request: Extract<HotSeatWorkerRequest, { type: 'hot-seat-dispatch' }>,
    state: HotSeatState,
  ): Promise<ResponseFields> {
    const { command, nowIso } = request;
    const dedupeKey = `${command.runId}:${command.commandId}:${String(command.expectedRevision)}`;
    const remembered = this.rememberedDispatches.get(dedupeKey)?.message;
    if (remembered !== undefined && remembered.type === 'hot-seat-dispatched') {
      let stateToken = remembered.stateToken;
      if (stateToken === undefined || this.cachedStates.get(stateToken) !== remembered.state) {
        stateToken = this.rememberState(remembered.state);
      } else {
        this.cachedStates.delete(stateToken);
        this.cachedStates.set(stateToken, remembered.state);
      }
      return {
        type: 'hot-seat-dispatched',
        state: remembered.state,
        stateToken,
        result: remembered.result,
      };
    }
    const baseProfile = await this.profileForSeason(request.manifestUrl, state.seasonYear);
    this.throwIfCancelled(request.requestId);
    const profile = hotSeatEraProfileForSeason(baseProfile, {
      seasonYear: state.seasonYear,
      baseSeasonYear: state.header.startedSeasonYear,
    });
    const historicalCatalog = DRAFT_COMMAND_TYPES.has(command.type)
      ? await this.catalogFor(request.catalogUrl)
      : undefined;
    this.throwIfCancelled(request.requestId);
    const experiment = createHotSeatRuntimeDriver(state);
    const outcome = applyHotSeatCommand(state, command, {
      nowIso,
      profile,
      context: this.engineContext,
      ...(historicalCatalog === undefined ? {} : { historicalCatalog }),
      experiment,
    });
    const accepted = outcome.result.status === 'accepted';
    const stateToken = accepted
      ? this.rememberState(outcome.state)
      : request.stateToken !== undefined && this.cachedStates.get(request.stateToken) === state
        ? request.stateToken
        : this.rememberState(outcome.state);
    const fields: ResponseFields = {
      type: 'hot-seat-dispatched',
      state: outcome.state,
      stateToken,
      result: outcome.result,
    };
    if (accepted) {
      this.rememberDispatch(dedupeKey, command.runId, {
        schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
        requestId: request.requestId,
        type: 'hot-seat-dispatched',
        state: outcome.state,
        stateToken,
        result: outcome.result,
      });
    }
    return fields;
  }

  private rememberDispatch(key: string, runId: string, message: HotSeatWorkerMessage): void {
    // A new run's outcome evicts every retained state from other runs, so
    // the cache never holds stale or cross-run snapshots.
    for (const [cachedKey, cached] of this.rememberedDispatches) {
      if (cached.runId !== runId) this.rememberedDispatches.delete(cachedKey);
    }
    this.rememberedDispatches.delete(key);
    this.rememberedDispatches.set(key, { runId, message });
    while (this.rememberedDispatches.size > MAX_REMEMBERED_DISPATCHES) {
      const oldest = this.rememberedDispatches.keys().next().value;
      if (oldest === undefined) break;
      this.rememberedDispatches.delete(oldest);
    }
  }

  private async draftBoard(
    request: Extract<HotSeatWorkerRequest, { type: 'hot-seat-draft-board-query' }>,
    state: HotSeatState,
  ): Promise<HotSeatDraftBoardView | null> {
    const draft = state.draft;
    if (draft === null) return null;
    const catalog = await this.catalogFor(request.catalogUrl);
    this.throwIfCancelled(request.requestId);
    const board = hotSeatDraftBoard(state, catalog);
    if (board === null) return null;
    const historicalIdByProspectId = new Map(
      board.prospects.map((prospect) => [prospect.prospectId, prospect.historicalPlayerId]),
    );
    const portraitByProspectId = new Map(
      board.prospects.map((prospect) => [prospect.prospectId, prospect.portrait]),
    );
    const prospectByProspectId = new Map(
      board.prospects.map((prospect) => [prospect.prospectId, prospect]),
    );
    const pickByProspectId = new Map(draft.picks.map((pick) => [pick.prospectId, pick.pickNumber]));
    const reportByProspectId = new Map(board.reports.map((report) => [report.prospectId, report]));
    const inviteIds = new Set(draft.summerLeagueInviteIds);
    const signedIds = new Set(draft.udfaSignedProspectIds);
    const currentSlot = draft.completed ? undefined : draft.order[draft.picks.length];
    const nextUserSlot = draft.order
      .slice(draft.picks.length)
      .find((slot) => slot.teamId === state.userTeamId);
    return {
      draftYear: draft.draftYear,
      scoutingLevel: draft.scoutingLevel,
      completed: draft.completed,
      lotteryFullyRevealed: draft.lotteryRevealCount >= draft.lottery.reveal.length,
      onClock: currentSlot?.teamId === state.userTeamId,
      currentPickNumber: currentSlot?.pickNumber ?? null,
      currentPickTeamId: currentSlot?.teamId ?? null,
      nextUserPickNumber: nextUserSlot?.pickNumber ?? null,
      workoutsUsed: draft.workoutProspectIds.length,
      workoutsRemaining: Math.max(
        0,
        HOT_SEAT_DRAFT_WORKOUT_LIMIT - draft.workoutProspectIds.length,
      ),
      order: draft.order,
      picks: draft.picks,
      summerLeagueInviteIds: draft.summerLeagueInviteIds,
      summerLeagueLines: draft.summerLeagueLines,
      udfaSignedProspectIds: draft.udfaSignedProspectIds,
      userPickIds: draft.order
        .slice(draft.picks.length)
        .filter((slot) => slot.teamId === state.userTeamId)
        .map((slot) => slot.pickId),
      historicalProspectCount: board.prospects.filter(
        (prospect) => prospect.historicalPlayerId !== undefined,
      ).length,
      entries: board.scouted.map((scouted) => {
        const historicalPlayerId = historicalIdByProspectId.get(scouted.prospectId);
        const portrait = portraitByProspectId.get(scouted.prospectId);
        const draftedPickNumber = pickByProspectId.get(scouted.prospectId) ?? null;
        const report = reportByProspectId.get(scouted.prospectId);
        const undrafted =
          draft.completed &&
          draftedPickNumber === null &&
          board.prospects.some(
            (prospect) =>
              prospect.prospectId === scouted.prospectId &&
              // UDFA pool sits past the 60 drafted slots (prospect suffix > 60).
              Number(scouted.prospectId.split('-p').at(-1) ?? 0) > 60,
          );
        const prospect = prospectByProspectId.get(scouted.prospectId);
        return {
          scouted,
          ...(historicalPlayerId === undefined ? {} : { historicalPlayerId }),
          ...(portrait === undefined ? {} : { portrait }),
          ...(prospect?.nickname === undefined ? {} : { nickname: prospect.nickname }),
          ...(prospect?.hometown === undefined ? {} : { hometown: prospect.hometown }),
          ...(prospect?.country === undefined ? {} : { country: prospect.country }),
          ...(prospect?.hypeTag === undefined ? {} : { hypeTag: prospect.hypeTag }),
          ...(prospect?.scoutingBio === undefined ? {} : { scoutingBio: prospect.scoutingBio }),
          ...(prospect?.greenFlag === undefined ? {} : { greenFlag: prospect.greenFlag }),
          ...(prospect?.redFlag === undefined ? {} : { redFlag: prospect.redFlag }),
          ...(prospect?.shadesOf === undefined ? {} : { shadesOf: prospect.shadesOf }),
          drafted: draftedPickNumber !== null,
          draftedPickNumber,
          ...(report === undefined ? {} : { report }),
          undrafted,
          summerLeagueInvited: inviteIds.has(scouted.prospectId),
          udfaSigned: signedIds.has(scouted.prospectId),
        };
      }),
    };
  }

  private tradeEvaluation(
    state: HotSeatState,
    proposal: TradeProposal,
  ): HotSeatTradeEvaluationView {
    const index = toTradeLeagueIndex(state);
    const evaluation = evaluateTradeProposal(index, proposal);
    const verdict = hotSeatTradeVerdict(state, proposal);
    const user = evaluation.teams.find((team) => team.teamId === state.userTeamId) ?? null;
    const partner = evaluation.teams.find((team) => team.teamId !== state.userTeamId) ?? null;
    const extraVetoes = (
      acceptance: typeof verdict.userAcceptance,
      team: typeof user,
    ): string[] => {
      if (acceptance === null || team === null) return [];
      return acceptance.reasons.filter((reason) => !team.vetoes.includes(reason));
    };
    return {
      proposal,
      legal: verdict.legal,
      violations: verdict.violations.slice(0, 32).map((violation) => ({
        code: violation.code,
        teamId: violation.teamId as HotSeatTradeEvaluationView['violations'][number]['teamId'],
        message: violation.message.slice(0, 320),
      })),
      user:
        user === null ? null : teamEvaluationView(user, extraVetoes(verdict.userAcceptance, user)),
      partner:
        partner === null
          ? null
          : teamEvaluationView(partner, extraVetoes(verdict.partnerAcceptance, partner)),
      others: evaluation.teams
        .filter((team) => team.teamId !== state.userTeamId && team.teamId !== partner?.teamId)
        .map((team) =>
          teamEvaluationView(
            team,
            extraVetoes(
              verdict.partnerAcceptances.find((entry) => entry.teamId === team.teamId) ?? null,
              team,
            ),
          ),
        ),
      partnerAccepted: verdict.partnerAccepted,
      acceptedByAll: verdict.executable,
    };
  }

  /** Season/team rows for the setup picker, from the cached catalog. */
  private async startingSeasons(
    request: Extract<HotSeatWorkerRequest, { type: 'hot-seat-starting-seasons-query' }>,
  ): Promise<ResponseFields['seasons']> {
    const catalog = await this.catalogFor(request.catalogUrl);
    this.throwIfCancelled(request.requestId);
    return [...catalog.seasons]
      .sort((left, right) => left.seasonKey.localeCompare(right.seasonKey))
      .map((season) => ({
        seasonKey: season.seasonKey,
        teams: season.teams.map((team) => ({
          teamId: team.teamId,
          name: team.displayName,
        })),
      }));
  }

  /**
   * Fantasy-draft pool for one season, from the same catalog instance that
   * `createMyNbaState` receives, so every listed playerId is draftable.
   */
  private async draftPlayers(
    request: Extract<HotSeatWorkerRequest, { type: 'hot-seat-draft-players-query' }>,
  ): Promise<ResponseFields['players']> {
    const catalog = await this.catalogFor(request.catalogUrl);
    this.throwIfCancelled(request.requestId);
    const season = catalog.seasons.find((entry) => entry.seasonKey === request.seasonKey);
    if (season === undefined) return [];
    // Salary preview uses the same contract builder as the fantasy run
    // (empty scenario specs); the dollar figure is seed-independent.
    const previewSeed = seedSchema.parse(seedFromString('fantasy-draft-salary-preview'));
    const players = season.teams.flatMap((team) =>
      team.roster.map((player) => ({
        playerId: player.playerId,
        name: player.displayName,
        displayName: player.displayName,
        teamId: team.teamId,
        position: player.positions.primary,
        playable: [...player.positions.playable],
        overall: Math.round(player.summaryRatings.overallRating),
        salaryDollars: historicalContractFor(player, {
          seasonYear: season.seasonYear,
          runSeed: previewSeed,
          specs: [],
        }).salaryDollars,
      })),
    );
    players.sort(
      (left, right) => right.overall - left.overall || left.name.localeCompare(right.name),
    );
    return players;
  }

  /** Historical (Rewrite) season choices, from the shipped Rewrite catalog. */
  private async historicalScenarios(
    request: Extract<HotSeatWorkerRequest, { type: 'hot-seat-historical-scenarios-query' }>,
  ): Promise<ResponseFields['scenarios']> {
    const catalog = await this.rewriteCatalogForRequest(request);
    this.throwIfCancelled(request.requestId);
    return catalog.scenarios.map((scenario) => ({
      scenarioId: scenario.id,
      seasonKey: scenario.seasonKey,
      teamId: scenario.teamId,
      teamName: scenario.teamName,
      title: scenario.directiveTitle,
      premise: scenario.directiveDescription,
    }));
  }

  private rewriteCatalogForRequest(request: {
    readonly rewriteCatalogUrl?: string;
  }): Promise<RewriteCatalog> {
    if (request.rewriteCatalogUrl === undefined) {
      return Promise.reject(
        new HotSeatWorkerRequestError(
          'assets-unavailable',
          'hot seat historical catalog unavailable: no rewrite catalog url supplied',
        ),
      );
    }
    return this.rewriteCatalogFor(request.rewriteCatalogUrl);
  }

  private rewriteCatalogFor(rawUrl: string): Promise<RewriteCatalog> {
    const url = this.absolute(rawUrl);
    const cached = this.rewriteCatalogCache.get(url);
    if (cached !== undefined) return cached;
    const promise = this.loadRewriteCatalog(url);
    this.rewriteCatalogCache.set(url, promise);
    promise.catch(() => {
      if (this.rewriteCatalogCache.get(url) === promise) this.rewriteCatalogCache.delete(url);
    });
    return promise;
  }

  private async loadRewriteCatalog(url: string): Promise<RewriteCatalog> {
    try {
      const bytes = await this.fetchBytesWithRetry(url);
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      return rewriteCatalogSchema.parse(parsed);
    } catch (error) {
      throw new HotSeatWorkerRequestError(
        'assets-unavailable',
        `hot seat historical catalog unavailable: ${errorMessage(error, 'unknown load failure')}`,
      );
    }
  }

  private catalogFor(rawUrl: string): Promise<HotSeatHistoricalCatalog> {
    const url = this.absolute(rawUrl);
    const cached = this.catalogCache.get(url);
    if (cached !== undefined) return cached;
    const promise = this.loadCatalog(url);
    this.catalogCache.set(url, promise);
    promise.catch(() => {
      if (this.catalogCache.get(url) === promise) this.catalogCache.delete(url);
    });
    return promise;
  }

  private async loadCatalog(url: string): Promise<HotSeatHistoricalCatalog> {
    try {
      const bytes = await this.fetchBytesWithRetry(url);
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      return parseHotSeatHistoricalCatalog(parsed);
    } catch (error) {
      throw new HotSeatWorkerRequestError(
        'assets-unavailable',
        `hot seat historical catalog unavailable: ${errorMessage(error, 'unknown load failure')}`,
      );
    }
  }

  private manifestFor(rawUrl: string): Promise<HoopRushManifest> {
    const url = this.absolute(rawUrl);
    const cached = this.manifestCache.get(url);
    if (cached !== undefined) return cached;
    const promise = this.loadManifest(url);
    this.manifestCache.set(url, promise);
    promise.catch(() => {
      if (this.manifestCache.get(url) === promise) this.manifestCache.delete(url);
    });
    return promise;
  }

  private async loadManifest(url: string): Promise<HoopRushManifest> {
    try {
      const bytes = await this.fetchBytesWithRetry(url);
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      return hoopRushManifestSchema.parse(parsed);
    } catch (error) {
      throw new HotSeatWorkerRequestError(
        'assets-unavailable',
        `hot seat manifest unavailable: ${errorMessage(error, 'unknown load failure')}`,
      );
    }
  }

  private async profileForSeason(
    manifestUrl: string,
    seasonYear: number,
  ): Promise<EraSimulationProfile> {
    const manifest = await this.manifestFor(manifestUrl);
    const era = eraForSeasonYear(manifest, seasonYear);
    const cacheKey = `${manifestUrl}:${era.eraId}`;
    const cached = this.profileCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const promise = this.loadProfile(manifestUrl, manifest, era.eraId);
    this.profileCache.set(cacheKey, promise);
    promise.catch(() => {
      if (this.profileCache.get(cacheKey) === promise) this.profileCache.delete(cacheKey);
    });
    return promise;
  }

  private async loadProfile(
    manifestUrl: string,
    manifest: HoopRushManifest,
    eraId: string,
  ): Promise<EraSimulationProfile> {
    const entry = manifest.eraSimulationProfiles.find((profile) => profile.eraId === eraId);
    if (entry === undefined) {
      throw new HotSeatWorkerRequestError(
        'assets-unavailable',
        `hot seat era simulation profile unavailable for ${eraId}`,
      );
    }
    const url = resolveAgainstManifest(manifestUrl, entry.url, this.baseOrigin);
    try {
      const bytes = await this.fetchBytesWithRetry(url, entry.contentHash);
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      return eraSimulationProfileSchema.parse(parsed);
    } catch (error) {
      throw new HotSeatWorkerRequestError(
        'assets-unavailable',
        `hot seat era simulation profile ${eraId} unavailable: ${errorMessage(error, 'unknown load failure')}`,
      );
    }
  }

  private async fetchBytesWithRetry(url: string, expectedHash?: string): Promise<ArrayBuffer> {
    try {
      const bytes = await this.fetchBytes(url);
      if (expectedHash !== undefined) await verifySha256(bytes, expectedHash);
      return bytes;
    } catch (firstError) {
      this.assetRetryCounter += 1;
      const separator = url.includes('?') ? '&' : '?';
      const retryUrl = `${url}${separator}hotSeatRetry=${String(this.assetRetryCounter)}`;
      try {
        const bytes = await this.fetchBytes(retryUrl);
        if (expectedHash !== undefined) await verifySha256(bytes, expectedHash);
        return bytes;
      } catch {
        throw firstError;
      }
    }
  }
}

function eraForSeasonYear(manifest: HoopRushManifest, seasonYear: number): { eraId: string } {
  const eras = [...manifest.eras].sort(
    (left, right) =>
      seasonYearOfSeasonKey(left.fromSeasonKey) - seasonYearOfSeasonKey(right.fromSeasonKey),
  );
  const matching = eras.find(
    (era) =>
      seasonYear >= seasonYearOfSeasonKey(era.fromSeasonKey) &&
      seasonYear <= seasonYearOfSeasonKey(era.toSeasonKey),
  );
  if (matching !== undefined) return matching;
  const first = eras[0];
  const last = eras[eras.length - 1];
  if (first !== undefined && seasonYear < seasonYearOfSeasonKey(first.fromSeasonKey)) return first;
  if (last !== undefined) return last;
  // A manifest with no eras cannot occur through the schema's consumers in
  // practice; surface it as an asset failure at profile load time.
  return { eraId: '' };
}

function errorResponse(
  requestId: string,
  code: HotSeatWorkerErrorCode,
  message: string,
): HotSeatWorkerMessage {
  return hotSeatWorkerMessageSchema.parse({
    schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
    requestId,
    type: 'hot-seat-error',
    code,
    message: message.slice(0, 512),
  });
}

import {
  HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
  hotSeatWorkerMessageSchema,
  hotSeatWorkerRequestSchema,
  type HotSeatOffseasonOfferPreviewQuery,
  type HotSeatState,
  type HotSeatTradeShopRequest,
  type HotSeatWorkerMessage,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import type {
  HotSeatCreateMyNbaRunRequest,
  HotSeatDispatchRequest,
  HotSeatWorkerOutcome,
  HotSeatWorkerPort,
} from '@hoop-rush/application/hot-seat';
import { resolveAssetUrl } from '#lib/asset-url.js';
import { newRequestId } from '#lib/ids.js';
import { isPerfEnabled, recordPerfSample } from '#lib/perf/franchise-perf.js';
import {
  HOT_SEAT_CATALOG_QUERY_SPECS,
  HOT_SEAT_QUERY_SPECS,
  type HotSeatCatalogQueryResult,
  type HotSeatQueryInput,
  type HotSeatQueryKey,
  type HotSeatQueryResult,
} from './hot-seat-queries.js';

export interface HotSeatWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

export interface HotSeatWorkerTransportOptions {
  createWorker?: () => HotSeatWorkerLike;
  /** Absolute (base-aware) catalog URL. Defaults to the packaged hot-seat catalog. */
  catalogUrl?: string;
  /** Absolute (base-aware) manifest URL. Defaults to the packaged manifest. */
  manifestUrl?: string;
  /** Absolute (base-aware) Rewrite catalog URL (historical MyNBA starts). */
  rewriteCatalogUrl?: string;
  newRequestId?: () => string;
  /** Per-request timeout. Omit for no timeout (long simulations included). */
  timeoutMs?: number;
}

export interface HotSeatQueryOptions {
  readonly signal?: AbortSignal;
  /**
   * When set, the query is refused locally if the supplied state's revision
   * differs. UIs should pass the revision their screen was rendered from
   * and cache results per revision: shop/counter searches can take ~1s and
   * trade-block stacks several searches, so call queries explicitly on
   * intent (never in a render loop), abort superseded ones via `signal`,
   * and discard any result whose revision no longer matches the screen.
   */
  readonly expectedRevision?: number;
}

type AnyWorkerMessage = HotSeatWorkerMessage;

interface PendingRequest {
  readonly requestId: string;
  readonly worker: HotSeatWorkerLike;
  readonly resolve: (message: AnyWorkerMessage) => void;
  readonly reject: (error: Error) => void;
  onAbort: (() => void) | null;
  readonly signal: AbortSignal | null;
  timeout: ReturnType<typeof setTimeout> | null;
  readonly requestType: string;
  readonly perfStartedAt: number | null;
}

const DISPOSED_MESSAGE = 'the hot seat worker transport was disposed';
const CANCELLED_MESSAGE = 'hot seat worker request cancelled';

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function defaultWorker(): Worker {
  return new Worker(new URL('../../../workers/hot-seat-worker.ts', import.meta.url), {
    type: 'module',
    name: isPerfEnabled() ? 'hot-seat-perf' : 'hot-seat',
  });
}

function abortError(): Error {
  return new Error(CANCELLED_MESSAGE);
}

/**
 * Absolutize a root-relative asset URL against the page location before it
 * crosses into the worker, where `new URL` needs an absolute base. Absolute
 * URLs pass through untouched; without a location (Node tests) the URL is
 * returned as-is.
 */
function absolutizeWithLocation(url: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return url;
  const href = (globalThis as { location?: { href?: string } }).location?.href;
  if (href === undefined) return url;
  try {
    return new URL(url, href).toString();
  } catch {
    return url;
  }
}

/**
 * Typed main-thread transport for the Hot Seat worker.
 *
 * Implements the application's `HotSeatWorkerPort` (`createMyNbaRun` /
 * `dispatchCommand`) and adds read-only heavy queries (`draftBoard`,
 * `shopTrade`, `evaluateTrade`, `tradeCounters`, …) that run the same
 * engine rules in the worker against a caller-supplied state snapshot, so
 * the historical catalog never reaches the main thread. Every request and
 * response is validated against the wire schemas in data-contracts.
 * Queries are explicit and lazy by design: shop searches measured up to
 * ~900ms and `tradeBlock` stacks several searches, so the UI must call
 * them on intent, cache per state revision, pass `expectedRevision` plus
 * an `AbortSignal`, and drop superseded results.
 *
 * Cancellation: each method accepts an `AbortSignal`; aborting rejects the
 * promise locally and posts a cancel for the worker, which discards the
 * result if it has not run yet. A mutation already running synchronously
 * in the worker cannot be interrupted mid-command, but its result is
 * discarded on both sides and nothing is saved until the session adopts
 * it, so retrying the same decision is safe. `dispose()` rejects every
 * pending request and terminates the worker; a crashed worker rejects its
 * pending requests and is recreated lazily on the next call.
 */
export class HotSeatWorkerTransport implements HotSeatWorkerPort {
  private readonly createWorker: () => HotSeatWorkerLike;
  private readonly catalogUrl: string;
  private readonly manifestUrl: string;
  private readonly rewriteCatalogUrl: string;
  private readonly nextRequestId: () => string;
  private readonly timeoutMs: number | null;
  private readonly perfEnabled = isPerfEnabled();
  private worker: HotSeatWorkerLike | null = null;
  private workerGeneration = 0;
  private workerStartedAt: number | null = null;
  private firstResponseRecorded = false;
  private stateTokenCounter = 0;
  private readonly stateTokens = new WeakMap<
    HotSeatState,
    { readonly generation: number; readonly token: string }
  >();
  private readonly pending = new Map<string, PendingRequest>();
  private disposed = false;

  constructor(options: HotSeatWorkerTransportOptions = {}) {
    this.createWorker = options.createWorker ?? defaultWorker;
    this.catalogUrl = absolutizeWithLocation(
      options.catalogUrl ?? resolveAssetUrl('/data/hot-seat/catalog.json'),
    );
    this.manifestUrl = absolutizeWithLocation(
      options.manifestUrl ?? resolveAssetUrl('manifest.json'),
    );
    this.rewriteCatalogUrl = absolutizeWithLocation(
      options.rewriteCatalogUrl ?? resolveAssetUrl('/data/rewrite/catalog.json'),
    );
    this.nextRequestId = options.newRequestId ?? (() => newRequestId('hot-seat'));
    this.timeoutMs = options.timeoutMs ?? null;
  }

  get busy(): boolean {
    return this.pending.size > 0;
  }

  /**
   * Optionally preloads worker assets (manifest/profile, and the historical
   * catalog for a new run) so the first create/scenario action avoids the
   * cold fetch/parse. Failures are safe to ignore: caches clear on failure.
   */
  async warm(
    input: { readonly seasonYear?: number; readonly loadCatalog?: boolean } = {},
  ): Promise<void> {
    const message = await this.call(
      {
        type: 'hot-seat-warm',
        ...(input.seasonYear === undefined ? {} : { seasonYear: input.seasonYear }),
        ...(input.loadCatalog === undefined ? {} : { loadCatalog: input.loadCatalog }),
      },
      {},
    );
    if (message.type !== 'hot-seat-warmed') {
      throw new Error('hot seat worker returned an unexpected warm response');
    }
  }

  async createMyNbaRun(
    request: HotSeatCreateMyNbaRunRequest,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatState> {
    const message = await this.call(
      {
        type: 'hot-seat-create-my-nba-run',
        setup: request.setup,
        runId: request.runId,
        runSeed: request.runSeed,
        nowIso: request.nowIso,
      },
      options,
    );
    if (message.type !== 'hot-seat-created') {
      throw new Error('hot seat worker returned an unexpected MyNBA create response');
    }
    this.registerState(message.state, message.stateToken);
    return message.state;
  }

  /** Season/team picker summaries, straight from the worker's catalog. */
  async listStartingSeasons(
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatCatalogQueryResult<'startingSeasons'>> {
    const spec = HOT_SEAT_CATALOG_QUERY_SPECS.startingSeasons;
    const message = await this.call({ type: spec.requestType }, options);
    return spec.pick(message);
  }

  /** Fantasy-draft pool rows for one catalog season (same catalog as starts). */
  async listDraftPlayers(
    seasonKey: string,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatCatalogQueryResult<'draftPlayers'>> {
    const spec = HOT_SEAT_CATALOG_QUERY_SPECS.draftPlayers;
    const message = await this.call({ type: spec.requestType, seasonKey }, options);
    return spec.pick(message);
  }

  /** Historical (Rewrite) season choices for the MyNBA setup shelf. */
  async listHistoricalScenarios(
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatCatalogQueryResult<'historicalScenarios'>> {
    const spec = HOT_SEAT_CATALOG_QUERY_SPECS.historicalScenarios;
    const message = await this.call({ type: spec.requestType }, options);
    return spec.pick(message);
  }

  async dispatchCommand(
    request: HotSeatDispatchRequest,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatWorkerOutcome> {
    const message = await this.call(
      {
        type: 'hot-seat-dispatch',
        command: request.command,
        nowIso: request.nowIso,
      },
      options,
      request.state,
    );
    if (message.type !== 'hot-seat-dispatched') {
      throw new Error('hot seat worker returned an unexpected dispatch response');
    }
    this.registerState(message.state, message.stateToken);
    return { state: message.state, result: message.result };
  }

  async query<K extends HotSeatQueryKey>(
    key: K,
    state: HotSeatState,
    params?: HotSeatQueryInput<K>,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatQueryResult<K>> {
    const spec = HOT_SEAT_QUERY_SPECS[key];
    const message = await this.call(
      { type: spec.requestType, ...(params === undefined ? {} : params) },
      options,
      state,
    );
    return spec.pick(message) as HotSeatQueryResult<K>;
  }

  draftBoard(state: HotSeatState, options: HotSeatQueryOptions = {}) {
    return this.query('draftBoard', state, undefined, options);
  }

  lotteryView(state: HotSeatState, options: HotSeatQueryOptions = {}) {
    return this.query('lotteryView', state, undefined, options);
  }

  tradeBlock(state: HotSeatState, options: HotSeatQueryOptions = {}) {
    return this.query('tradeBlock', state, undefined, options);
  }

  shopTrade(
    state: HotSeatState,
    shopRequest: HotSeatTradeShopRequest,
    options: HotSeatQueryOptions = {},
  ) {
    return this.query('shopTrade', state, { shopRequest }, options);
  }

  evaluateTrade(state: HotSeatState, proposal: TradeProposal, options: HotSeatQueryOptions = {}) {
    return this.query('evaluateTrade', state, { proposal }, options);
  }

  draftTradePreview(
    state: HotSeatState,
    proposal: TradeProposal,
    options: HotSeatQueryOptions = {},
  ) {
    return this.query('draftTradePreview', state, { proposal }, options);
  }

  tradeCounters(
    state: HotSeatState,
    proposal: TradeProposal,
    input: { readonly maxCounters?: number } & HotSeatQueryOptions = {},
  ) {
    const { maxCounters, ...options } = input;
    return this.query(
      'tradeCounters',
      state,
      { proposal, ...(maxCounters === undefined ? {} : { maxCounters }) },
      options,
    );
  }

  rotation(state: HotSeatState, options: HotSeatQueryOptions = {}) {
    return this.query('rotation', state, undefined, options);
  }

  capSummary(state: HotSeatState, options: HotSeatQueryOptions = {}) {
    return this.query('capSummary', state, undefined, options);
  }

  standings(state: HotSeatState, options: HotSeatQueryOptions = {}) {
    return this.query('standings', state, undefined, options);
  }

  offseasonBoard(state: HotSeatState, options: HotSeatQueryOptions = {}) {
    return this.query('offseasonBoard', state, undefined, options);
  }

  offseasonOfferPreview(
    state: HotSeatState,
    query: HotSeatOffseasonOfferPreviewQuery['offer'] & {
      readonly playerId: HotSeatOffseasonOfferPreviewQuery['playerId'];
    },
    options: HotSeatQueryOptions = {},
  ) {
    const { playerId, ...offer } = query;
    return this.query('offseasonOfferPreview', state, { playerId, offer }, options);
  }

  patienceBoard(state: HotSeatState, options: HotSeatQueryOptions = {}) {
    return this.query('patienceBoard', state, undefined, options);
  }

  seatOutlook(state: HotSeatState, options: HotSeatQueryOptions = {}) {
    return this.query('seatOutlook', state, undefined, options);
  }

  outcomeView(state: HotSeatState, options: HotSeatQueryOptions = {}) {
    return this.query('outcomeView', state, undefined, options);
  }

  wireFeed(state: HotSeatState, input: { readonly maxSparks?: number } & HotSeatQueryOptions = {}) {
    const { maxSparks, ...options } = input;
    return this.query('wireFeed', state, maxSparks === undefined ? {} : { maxSparks }, options);
  }

  /** Cancel one in-flight request by id (also rejects its promise). */
  cancel(requestId: string): void {
    const pending = this.pending.get(requestId);
    if (pending === undefined) return;
    this.postCancel(pending.worker, requestId);
    this.settle(pending, abortError());
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const error = new Error(DISPOSED_MESSAGE);
    for (const pending of [...this.pending.values()]) {
      this.settle(pending, error);
    }
    this.terminateWorker();
  }

  private call(
    requestFields: Record<string, unknown>,
    options: HotSeatQueryOptions,
    state?: HotSeatState,
  ): Promise<AnyWorkerMessage> {
    if (this.disposed) return Promise.reject(new Error(DISPOSED_MESSAGE));
    const signal = options.signal ?? null;
    if (signal?.aborted) return Promise.reject(abortError());
    if (options.expectedRevision !== undefined) {
      const revision = state?.revision;
      if (revision !== options.expectedRevision) {
        return Promise.reject(
          new Error(
            `stale hot seat state: query expected revision ${String(options.expectedRevision)}, got ${String(revision)}`,
          ),
        );
      }
    }
    const worker = this.ensureWorker();
    const stateFields =
      state === undefined ? {} : this.stateFieldsFor(state, this.workerGeneration);
    const requestId = this.nextRequestId();
    const requestType = typeof requestFields.type === 'string' ? requestFields.type : 'unknown';
    const perf = this.perfEnabled;
    const rawRequest = {
      schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
      requestId,
      catalogUrl: this.catalogUrl,
      manifestUrl: this.manifestUrl,
      rewriteCatalogUrl: this.rewriteCatalogUrl,
      ...requestFields,
      ...stateFields,
    };
    const parseStart = perf ? nowMs() : 0;
    const request = hotSeatWorkerRequestSchema.parse(rawRequest);
    if (perf) recordPerfSample(`fu:worker-request-parse ${requestType}`, nowMs() - parseStart);
    return new Promise<AnyWorkerMessage>((resolve, reject) => {
      const postedAt = perf ? nowMs() : null;
      const pending: PendingRequest = {
        requestId,
        worker,
        resolve,
        reject,
        signal,
        onAbort: null,
        timeout: null,
        requestType,
        perfStartedAt: postedAt,
      };
      if (signal !== null) {
        pending.onAbort = () => {
          this.postCancel(worker, requestId);
          this.settle(pending, abortError());
        };
        signal.addEventListener('abort', pending.onAbort, { once: true });
      }
      if (this.timeoutMs !== null) {
        pending.timeout = setTimeout(() => {
          this.postCancel(worker, requestId);
          this.settle(pending, new Error('the hot seat worker timed out'));
        }, this.timeoutMs);
      }
      this.pending.set(requestId, pending);
      const postStart = perf ? nowMs() : 0;
      try {
        worker.postMessage(request);
      } catch (error) {
        this.settle(
          pending,
          error instanceof Error ? error : new Error('hot seat worker post failed'),
        );
      } finally {
        if (perf) recordPerfSample(`fu:worker-post ${requestType}`, nowMs() - postStart);
      }
    });
  }

  private stateFieldsFor(
    state: HotSeatState,
    generation: number,
  ): { readonly state?: HotSeatState; readonly stateToken: string } {
    const entry = this.stateTokens.get(state);
    if (entry !== undefined && entry.generation === generation) {
      return { stateToken: entry.token };
    }
    this.stateTokenCounter += 1;
    const token = `client-state-${String(this.stateTokenCounter)}`;
    this.stateTokens.set(state, { generation, token });
    return { state, stateToken: token };
  }

  private registerState(state: HotSeatState, token: string | undefined): void {
    if (token === undefined) return;
    this.stateTokens.set(state, { generation: this.workerGeneration, token });
  }

  private ensureWorker(): HotSeatWorkerLike {
    if (this.worker !== null) return this.worker;
    this.workerGeneration += 1;
    const spawnPerf = this.perfEnabled;
    const spawnStart = spawnPerf ? nowMs() : 0;
    const worker = this.createWorker();
    if (spawnPerf) recordPerfSample('fu:worker-spawn', nowMs() - spawnStart);
    this.workerStartedAt = spawnPerf ? spawnStart : null;
    this.firstResponseRecorded = false;
    this.worker = worker;
    worker.onmessage = (event) => {
      if (this.worker !== worker) return;
      const rawData = event.data as { type?: unknown; requestId?: unknown } | null;
      if (typeof rawData === 'object' && rawData !== null && rawData.type === 'hot-seat-perf') {
        if (this.perfEnabled) {
          const report = rawData as {
            requestType?: unknown;
            applyMs?: unknown;
            parseMs?: unknown;
          };
          const reportType =
            typeof report.requestType === 'string' ? report.requestType : 'unknown';
          if (typeof report.applyMs === 'number' && Number.isFinite(report.applyMs)) {
            recordPerfSample(`fu:worker-apply ${reportType}`, report.applyMs);
          }
          if (typeof report.parseMs === 'number' && Number.isFinite(report.parseMs)) {
            recordPerfSample(`fu:worker-parse ${reportType}`, report.parseMs);
          }
        }
        return;
      }
      const perfActive = this.perfEnabled;
      const perfNow = perfActive ? nowMs() : 0;
      if (this.workerStartedAt !== null && !this.firstResponseRecorded) {
        this.firstResponseRecorded = true;
        recordPerfSample('fu:worker-cold-first', perfNow - this.workerStartedAt);
      }
      const pendingForTiming =
        typeof rawData === 'object' && rawData !== null && typeof rawData.requestId === 'string'
          ? this.pending.get(rawData.requestId)
          : undefined;
      if (pendingForTiming?.perfStartedAt != null) {
        recordPerfSample(
          `fu:worker-roundtrip ${pendingForTiming.requestType}`,
          perfNow - pendingForTiming.perfStartedAt,
        );
      }
      const responseType = pendingForTiming?.requestType ?? 'unknown';
      const parseStart = perfActive ? nowMs() : 0;
      const parsed = hotSeatWorkerMessageSchema.safeParse(event.data);
      if (perfActive) {
        recordPerfSample(`fu:worker-response-parse ${responseType}`, nowMs() - parseStart);
      }
      if (!parsed.success) {
        this.failAll(worker, new Error('the hot seat worker sent an unrecognised message'));
        return;
      }
      const message = parsed.data;
      const pending = this.pending.get(message.requestId);
      if (pending === undefined || pending.worker !== worker) return;
      if (message.type === 'hot-seat-error') {
        this.settle(
          pending,
          new Error(
            message.code === 'cancelled'
              ? CANCELLED_MESSAGE
              : `${message.code}: ${message.message}`,
          ),
        );
        return;
      }
      if (message.type === 'hot-seat-created' || message.type === 'hot-seat-dispatched') {
        this.registerState(message.state, message.stateToken);
      }
      this.settle(pending, message);
    };
    worker.onerror = () => {
      if (this.worker !== worker) return;
      this.failAll(worker, new Error('the hot seat worker crashed'));
    };
    return worker;
  }

  private settle(pending: PendingRequest, outcome: AnyWorkerMessage | Error): void {
    if (this.pending.get(pending.requestId) !== pending) return;
    this.pending.delete(pending.requestId);
    if (pending.timeout !== null) clearTimeout(pending.timeout);
    if (pending.signal !== null && pending.onAbort !== null) {
      pending.signal.removeEventListener('abort', pending.onAbort);
    }
    if (outcome instanceof Error) pending.reject(outcome);
    else pending.resolve(outcome);
  }

  private failAll(worker: HotSeatWorkerLike, error: Error): void {
    for (const pending of [...this.pending.values()]) {
      if (pending.worker === worker) this.settle(pending, error);
    }
    if (this.worker === worker) {
      this.worker = null;
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    }
  }

  private terminateWorker(): void {
    const worker = this.worker;
    this.worker = null;
    if (worker === null) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
  }

  private postCancel(worker: HotSeatWorkerLike, targetRequestId: string): void {
    try {
      worker.postMessage({
        schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
        requestId: this.nextRequestId(),
        type: 'hot-seat-cancel',
        targetRequestId,
      });
    } catch {
      // The worker is gone; pending promises still settle locally.
    }
  }
}

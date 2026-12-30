import {
  HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
  hotSeatWorkerMessageSchema,
  hotSeatWorkerRequestSchema,
  type HotSeatCapSummary,
  type HotSeatDraftBoardView,
  type HotSeatDraftTradePreviewView,
  type HotSeatLotteryRevealView,
  type HotSeatOffseasonBoard,
  type HotSeatOffseasonOfferResult,
  type HotSeatOutcomeView,
  type HotSeatPatienceBoard,
  type HotSeatRotationProjection,
  type HotSeatSeatOutlook,
  type HotSeatState,
  type HotSeatTradeBlock,
  type HotSeatTradeCounter,
  type HotSeatTradeEvaluationView,
  type HotSeatTradeShopRequest,
  type HotSeatWorkerMessage,
  type TradeOffer,
  type TradeProposal,
  type WireFeed,
} from '@hoop-rush/data-contracts';
import type {
  HotSeatCreateRunRequest,
  HotSeatDispatchRequest,
  HotSeatWorkerOutcome,
  HotSeatWorkerPort,
} from '@hoop-rush/application/hot-seat';
import { resolveAssetUrl } from '#lib/asset-url.js';
import { newRequestId } from '#lib/ids.js';
import type { HotSeatOffseasonOfferPreviewQuery } from '@hoop-rush/data-contracts';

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
}

const DISPOSED_MESSAGE = 'the hot seat worker transport was disposed';
const CANCELLED_MESSAGE = 'hot seat worker request cancelled';

function defaultWorker(): Worker {
  return new Worker(new URL('../../../workers/hot-seat-worker.ts', import.meta.url), {
    type: 'module',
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

type MessageOf<TType extends AnyWorkerMessage['type']> = Extract<AnyWorkerMessage, { type: TType }>;

/**
 * Typed main-thread transport for the Hot Seat worker.
 *
 * Implements the application's `HotSeatWorkerPort` (`createRun` /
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
  private readonly nextRequestId: () => string;
  private readonly timeoutMs: number | null;
  private worker: HotSeatWorkerLike | null = null;
  private workerGeneration = 0;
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

  async createRun(
    request: HotSeatCreateRunRequest,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatState> {
    const message = await this.call(
      {
        type: 'hot-seat-create-run',
        scenarioId: request.scenarioId,
        runId: request.runId,
        runSeed: request.runSeed,
        nowIso: request.nowIso,
      },
      options,
    );
    if (message.type !== 'hot-seat-created') {
      throw new Error('hot seat worker returned an unexpected create response');
    }
    this.registerState(message.state, message.stateToken);
    return message.state;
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

  async draftBoard(
    state: HotSeatState,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatDraftBoardView | null> {
    const message = await this.call({ type: 'hot-seat-draft-board-query' }, options, state);
    return expectType(message, 'hot-seat-draft-board').board;
  }

  async lotteryView(
    state: HotSeatState,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatLotteryRevealView | null> {
    const message = await this.call({ type: 'hot-seat-lottery-view-query' }, options, state);
    return expectType(message, 'hot-seat-lottery-view').view;
  }

  async tradeBlock(
    state: HotSeatState,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatTradeBlock> {
    const message = await this.call({ type: 'hot-seat-trade-block-query' }, options, state);
    return expectType(message, 'hot-seat-trade-block').block;
  }

  async shopTrade(
    state: HotSeatState,
    shopRequest: HotSeatTradeShopRequest,
    options: HotSeatQueryOptions = {},
  ): Promise<TradeOffer[]> {
    const message = await this.call(
      { type: 'hot-seat-shop-trade-query', shopRequest },
      options,
      state,
    );
    return expectType(message, 'hot-seat-shop-trade').offers;
  }

  async evaluateTrade(
    state: HotSeatState,
    proposal: TradeProposal,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatTradeEvaluationView> {
    const message = await this.call(
      { type: 'hot-seat-trade-evaluation-query', proposal },
      options,
      state,
    );
    return expectType(message, 'hot-seat-trade-evaluation').evaluation;
  }

  async draftTradePreview(
    state: HotSeatState,
    proposal: TradeProposal,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatDraftTradePreviewView> {
    const message = await this.call(
      { type: 'hot-seat-draft-trade-preview-query', proposal },
      options,
      state,
    );
    return expectType(message, 'hot-seat-draft-trade-preview').preview;
  }

  async tradeCounters(
    state: HotSeatState,
    proposal: TradeProposal,
    input: { readonly maxCounters?: number } & HotSeatQueryOptions = {},
  ): Promise<HotSeatTradeCounter[]> {
    const { maxCounters, ...options } = input;
    const message = await this.call(
      {
        type: 'hot-seat-trade-counters-query',
        proposal,
        ...(maxCounters === undefined ? {} : { maxCounters }),
      },
      options,
      state,
    );
    return expectType(message, 'hot-seat-trade-counters').counters;
  }

  async rotation(
    state: HotSeatState,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatRotationProjection> {
    const message = await this.call({ type: 'hot-seat-rotation-query' }, options, state);
    return expectType(message, 'hot-seat-rotation').projection;
  }

  async capSummary(
    state: HotSeatState,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatCapSummary> {
    const message = await this.call({ type: 'hot-seat-cap-summary-query' }, options, state);
    return expectType(message, 'hot-seat-cap-summary').summary;
  }

  async standings(
    state: HotSeatState,
    options: HotSeatQueryOptions = {},
  ): Promise<{
    readonly east: MessageOf<'hot-seat-standings'>['east'];
    readonly west: MessageOf<'hot-seat-standings'>['west'];
  }> {
    const message = await this.call({ type: 'hot-seat-standings-query' }, options, state);
    const standings = expectType(message, 'hot-seat-standings');
    return { east: standings.east, west: standings.west };
  }

  async offseasonBoard(
    state: HotSeatState,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatOffseasonBoard | null> {
    const message = await this.call({ type: 'hot-seat-offseason-board-query' }, options, state);
    return expectType(message, 'hot-seat-offseason-board').board;
  }

  async offseasonOfferPreview(
    state: HotSeatState,
    query: HotSeatOffseasonOfferPreviewQuery['offer'] & { readonly playerId: string },
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatOffseasonOfferResult> {
    const { playerId, ...offer } = query;
    const message = await this.call(
      { type: 'hot-seat-offseason-offer-preview-query', playerId, offer },
      options,
      state,
    );
    return expectType(message, 'hot-seat-offseason-offer-preview').result;
  }

  async patienceBoard(
    state: HotSeatState,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatPatienceBoard> {
    const message = await this.call({ type: 'hot-seat-patience-board-query' }, options, state);
    return expectType(message, 'hot-seat-patience-board').board;
  }

  async seatOutlook(
    state: HotSeatState,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatSeatOutlook> {
    const message = await this.call({ type: 'hot-seat-seat-outlook-query' }, options, state);
    return expectType(message, 'hot-seat-seat-outlook').outlook;
  }

  async outcomeView(
    state: HotSeatState,
    options: HotSeatQueryOptions = {},
  ): Promise<HotSeatOutcomeView> {
    const message = await this.call({ type: 'hot-seat-outcome-view-query' }, options, state);
    return expectType(message, 'hot-seat-outcome-view').view;
  }

  async wireFeed(
    state: HotSeatState,
    input: { readonly maxSparks?: number } & HotSeatQueryOptions = {},
  ): Promise<WireFeed> {
    const { maxSparks, ...options } = input;
    const message = await this.call(
      {
        type: 'hot-seat-wire-feed-query',
        ...(maxSparks === undefined ? {} : { maxSparks }),
      },
      options,
      state,
    );
    return expectType(message, 'hot-seat-wire-feed').feed;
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
    const request = hotSeatWorkerRequestSchema.parse({
      schemaVersion: HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
      requestId,
      catalogUrl: this.catalogUrl,
      manifestUrl: this.manifestUrl,
      ...requestFields,
      ...stateFields,
    });
    return new Promise<AnyWorkerMessage>((resolve, reject) => {
      const pending: PendingRequest = {
        requestId,
        worker,
        resolve,
        reject,
        signal,
        onAbort: null,
        timeout: null,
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
      try {
        worker.postMessage(request);
      } catch (error) {
        this.settle(
          pending,
          error instanceof Error ? error : new Error('hot seat worker post failed'),
        );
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
    const worker = this.createWorker();
    this.worker = worker;
    worker.onmessage = (event) => {
      if (this.worker !== worker) return;
      const parsed = hotSeatWorkerMessageSchema.safeParse(event.data);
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

function expectType<TType extends AnyWorkerMessage['type']>(
  message: AnyWorkerMessage,
  type: TType,
): MessageOf<TType> {
  if (message.type !== type) {
    throw new Error(`hot seat worker returned ${message.type}, expected ${type}`);
  }
  return message as MessageOf<TType>;
}

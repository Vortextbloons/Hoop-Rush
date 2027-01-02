import type {
  UniverseEditionArcadeWorkerPort,
  UniverseEditionPrecomputeProgress,
  UniverseEditionWorkerApplyCommandRequest,
  UniverseEditionWorkerCreateRunRequest,
  UniverseEditionWorkerPrecomputeRequest,
} from '@hoop-rush/application/universe';
import {
  ARCADE_WORKER_UNKNOWN_STATE_TOKEN_CODE,
  ARCADE_WORKER_WIRE_SCHEMA_VERSION,
  DEFAULT_ARCADE_CATALOG_URL,
  DEFAULT_ARCADE_MANIFEST_URL,
  parseArcadeWorkerRequest,
  safeParseArcadeWorkerResponse,
  type ArcadeWorkerResponse,
} from './arcade-worker-protocol.ts';

export interface ArcadeWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

export interface ArcadeWorkerTransportOptions {
  createWorker?: () => ArcadeWorkerLike;
  /**
   * Factory for the dedicated precompute worker. Defaults to
   * `createWorker` (or the arcade worker script): the transport keeps it
   * as a separate instance so a long CPU precompute never blocks draft
   * commands on the main worker, and cancelling precompute terminates
   * only this instance.
   */
  createPrecomputeWorker?: () => ArcadeWorkerLike;
  /**
   * Absolute (base-aware) catalog URL. Defaults to `/data/draft-catalog.json`
   * absolutized against the page location. Subpath deployments must pass a
   * base-aware value (e.g. the app's `staticAsset('/data/draft-catalog.json')`)
   * or supply `resolveUrl`; a root-absolute default would escape the subpath.
   */
  catalogUrl?: string;
  /** Absolute (base-aware) manifest URL. Defaults like `catalogUrl`. */
  manifestUrl?: string;
  /** Resolve a default asset path to a base-aware URL (e.g. `staticAsset`). */
  resolveUrl?: (path: string) => string;
  /** Mints ids for internal cancel envelopes only; port requests carry their own `requestId`. */
  newRequestId?: () => string;
  /** Per-request timeout. Omit for no timeout (long precompute included). */
  timeoutMs?: number;
}

/** Default asset URLs, optionally resolved through a base-aware resolver such as `staticAsset`. */
export function defaultArcadeWorkerUrls(resolveUrl?: (path: string) => string): {
  readonly catalogUrl: string;
  readonly manifestUrl: string;
} {
  const resolve = resolveUrl ?? ((path: string) => path);
  return {
    catalogUrl: absolutizeWithLocation(resolve(DEFAULT_ARCADE_CATALOG_URL)),
    manifestUrl: absolutizeWithLocation(resolve(DEFAULT_ARCADE_MANIFEST_URL)),
  };
}

type WireRequestType = 'create' | 'command' | 'precompute';
type WorkerSlot = 'main' | 'precompute';

interface PendingRequest {
  readonly requestId: string;
  readonly worker: ArcadeWorkerLike;
  readonly slot: WorkerSlot;
  readonly requestType: WireRequestType;
  readonly resolve: (message: ArcadeWorkerResponse) => void;
  readonly reject: (error: Error) => void;
  readonly onProgress: ((progress: UniverseEditionPrecomputeProgress) => void) | null;
  timeout: ReturnType<typeof setTimeout> | null;
}

const DISPOSED_MESSAGE = 'the arcade worker transport was disposed';
const CANCELLED_MESSAGE = 'arcade worker request cancelled';
const CRASHED_MESSAGE = 'the arcade worker crashed';

function isUnknownStateTokenError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message === ARCADE_WORKER_UNKNOWN_STATE_TOKEN_CODE || error.message.startsWith(`${ARCADE_WORKER_UNKNOWN_STATE_TOKEN_CODE}:`))
  );
}

function newRequestId(prefix?: string): string {
  const cryptoObject = (globalThis as { crypto?: Crypto }).crypto;
  const id =
    typeof cryptoObject?.randomUUID === 'function'
      ? cryptoObject.randomUUID()
      : `${String(Date.now().toString(36))}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
  return prefix === undefined ? id : `${prefix}-${id}`;
}

function defaultWorker(name: string): Worker {
  return new Worker(new URL('../../workers/arcade-worker.ts', import.meta.url), { type: 'module', name });
}

/**
 * Absolutize a root-relative asset URL against the page location before it
 * crosses into the worker. Absolute URLs pass through untouched; without a
 * location (Node tests) the URL is returned as-is.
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
 * Typed main-thread transport for the arcade worker. Implements the
 * application's `UniverseEditionArcadeWorkerPort` exactly: the session
 * supplies each `requestId` (its cancel calls target that id), and this
 * transport correlates responses by it.
 *
 * Requests and responses are validated against the local wire schemas
 * before posting / settling; precompute `progress` messages invoke the
 * caller's handler without settling the promise.
 *
 * Two worker instances: commands run on the main worker, while CPU
 * precompute runs on a dedicated second worker (`precomputeCpu` sends
 * the full state once), so a pending 1148-game precompute never blocks
 * draft commands. A crash (or an unrecognised response) rejects that
 * slot's pending requests, terminates only that worker, and the next
 * call recreates it lazily.
 *
 * State tokens: every state returned on the main slot is registered in
 * a WeakMap from object identity to the worker-issued `stateToken`.
 * Later commands carrying a known object send the token instead of the
 * full ~1–2MB state; on `unknown-state-token` (evicted/restarted
 * worker) the transport drops the mapping and resends the full state
 * once. Precompute-returned tokens belong to the dedicated worker's
 * cache and are not registered for main-slot commands.
 *
 * Cancellation: `cancel(requestId)` rejects that promise locally and
 * posts a cancel the core honors if the request has not started.
 * Cancelling a `precompute` request terminates only the dedicated
 * precompute worker (interrupting the frozen 1148-game sim); the main
 * worker and its pending commands are unaffected. `cancel()` with no
 * id cancels everything in flight the same way. `dispose()` rejects
 * all pending requests, terminates both workers, and refuses later calls.
 */
export class ArcadeWorkerTransport implements UniverseEditionArcadeWorkerPort {
  private readonly createWorker: () => ArcadeWorkerLike;
  private readonly createPrecomputeWorker: () => ArcadeWorkerLike;
  private readonly catalogUrl: string;
  private readonly manifestUrl: string;
  private readonly nextRequestId: () => string;
  private readonly timeoutMs: number | null;
  private worker: ArcadeWorkerLike | null = null;
  private precomputeWorker: ArcadeWorkerLike | null = null;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly stateTokens = new WeakMap<object, string>();
  private disposed = false;

  constructor(options: ArcadeWorkerTransportOptions = {}) {
    this.createWorker = options.createWorker ?? (() => defaultWorker('arcade-universe'));
    this.createPrecomputeWorker =
      options.createPrecomputeWorker ?? options.createWorker ?? (() => defaultWorker('arcade-universe-precompute'));
    const defaults = defaultArcadeWorkerUrls(options.resolveUrl);
    this.catalogUrl = absolutizeWithLocation(options.catalogUrl ?? defaults.catalogUrl);
    this.manifestUrl = absolutizeWithLocation(options.manifestUrl ?? defaults.manifestUrl);
    this.nextRequestId = options.newRequestId ?? (() => newRequestId('arcade'));
    this.timeoutMs = options.timeoutMs ?? null;
  }

  get busy(): boolean {
    return this.pending.size > 0;
  }

  async createRun(request: UniverseEditionWorkerCreateRunRequest) {
    const message = await this.call(request.requestId, 'create', 'main', {
      runId: request.runId,
      presetId: request.presetId,
      seasonKey: request.seasonKey,
      runSeed: request.runSeed,
      ...(request.userTeamId === undefined ? {} : { userTeamId: request.userTeamId }),
      ...(request.classicVariant === undefined ? {} : { classicVariant: request.classicVariant }),
      rules: request.rules,
    });
    if (message.type !== 'created') {
      throw new Error('arcade worker returned an unexpected create response');
    }
    this.registerStateToken(message.state, message.stateToken);
    return { state: message.state };
  }

  async applyCommand(request: UniverseEditionWorkerApplyCommandRequest) {
    const token = this.stateTokens.get(request.state);
    const fields =
      token === undefined ? { state: request.state, command: request.command } : { stateToken: token, command: request.command };
    try {
      const message = await this.call(request.requestId, 'command', 'main', fields);
      if (message.type !== 'command-result') {
        throw new Error('arcade worker returned an unexpected command response');
      }
      this.registerStateToken(message.result.state, message.stateToken);
      return message.result;
    } catch (error) {
      if (token === undefined || !isUnknownStateTokenError(error)) throw error;
      this.stateTokens.delete(request.state);
      const message = await this.call(request.requestId, 'command', 'main', { state: request.state, command: request.command });
      if (message.type !== 'command-result') {
        throw new Error('arcade worker returned an unexpected command response');
      }
      this.registerStateToken(message.result.state, message.stateToken);
      return message.result;
    }
  }

  async precomputeCpu(
    request: UniverseEditionWorkerPrecomputeRequest,
    handlers?: { onProgress?(progress: UniverseEditionPrecomputeProgress): void },
  ) {
    const message = await this.call(request.requestId, 'precompute', 'precompute', { state: request.state }, handlers?.onProgress ?? null);
    if (message.type !== 'precomputed') {
      throw new Error('arcade worker returned an unexpected precompute response');
    }
    return { state: message.state };
  }

  cancel(requestId?: string): void {
    if (requestId !== undefined) {
      const pending = this.pending.get(requestId);
      if (pending === undefined) return;
      this.cancelPending(pending, new Error(CANCELLED_MESSAGE));
      return;
    }
    const all = [...this.pending.values()];
    if (all.length === 0) return;
    const mainPending = all.filter((pending) => pending.slot === 'main');
    const precomputePending = all.filter((pending) => pending.slot === 'precompute');
    if (mainPending.length > 0) {
      if (this.worker !== null) this.postCancel(this.worker, null);
      for (const pending of mainPending) this.settle(pending, new Error(CANCELLED_MESSAGE));
    }
    if (precomputePending.length > 0) {
      this.terminateSlot('precompute', new Error(CANCELLED_MESSAGE));
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.terminateSlot('precompute', new Error(DISPOSED_MESSAGE));
    this.terminateSlot('main', new Error(DISPOSED_MESSAGE));
  }

  private registerStateToken(state: unknown, token: string | undefined): void {
    if (token === undefined || typeof state !== 'object' || state === null) return;
    this.stateTokens.set(state, token);
  }

  private call(
    requestId: string,
    requestType: WireRequestType,
    slot: WorkerSlot,
    fields: Record<string, unknown>,
    onProgress: ((progress: UniverseEditionPrecomputeProgress) => void) | null = null,
  ): Promise<ArcadeWorkerResponse> {
    if (this.disposed) return Promise.reject(new Error(DISPOSED_MESSAGE));
    if (typeof requestId !== 'string' || requestId.length === 0) {
      return Promise.reject(new Error('arcade worker request requires a requestId'));
    }
    if (this.pending.has(requestId)) {
      return Promise.reject(new Error(`arcade worker request ${requestId} is already in flight`));
    }
    let request: ReturnType<typeof parseArcadeWorkerRequest>;
    try {
      request = parseArcadeWorkerRequest({
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        requestId,
        type: requestType,
        catalogUrl: this.catalogUrl,
        manifestUrl: this.manifestUrl,
        ...fields,
      });
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error('arcade worker request validation failed'));
    }
    const worker = this.ensureWorker(slot);
    return new Promise<ArcadeWorkerResponse>((resolve, reject) => {
      const pending: PendingRequest = { requestId, worker, slot, requestType, resolve, reject, onProgress, timeout: null };
      if (this.timeoutMs !== null) {
        pending.timeout = setTimeout(() => {
          this.cancelPending(pending, new Error('the arcade worker timed out'));
        }, this.timeoutMs);
      }
      this.pending.set(requestId, pending);
      try {
        worker.postMessage(request);
      } catch (error) {
        this.settle(pending, error instanceof Error ? error : new Error('arcade worker post failed'));
      }
    });
  }
  private cancelPending(pending: PendingRequest, error: Error): void {
    if (pending.slot === 'precompute') {
      // The synchronous engine call cannot be interrupted by a message;
      // terminate only the dedicated precompute worker so the sim stops.
      // The main worker and its pending commands are unaffected.
      this.postCancel(pending.worker, pending.requestId);
      this.terminateSlot('precompute', error);
      return;
    }
    this.postCancel(pending.worker, pending.requestId);
    this.settle(pending, error);
  }

  private slotWorker(slot: WorkerSlot): ArcadeWorkerLike | null {
    return slot === 'precompute' ? this.precomputeWorker : this.worker;
  }

  private setSlotWorker(slot: WorkerSlot, worker: ArcadeWorkerLike | null): void {
    if (slot === 'precompute') this.precomputeWorker = worker;
    else this.worker = worker;
  }

  private ensureWorker(slot: WorkerSlot): ArcadeWorkerLike {
    const existing = this.slotWorker(slot);
    if (existing !== null) return existing;
    const worker = slot === 'precompute' ? this.createPrecomputeWorker() : this.createWorker();
    this.setSlotWorker(slot, worker);
    worker.onmessage = (event) => {
      if (this.slotWorker(slot) !== worker) return;
      const parsed = safeParseArcadeWorkerResponse(event.data);
      if (!parsed.success) {
        this.failAll(worker, slot, new Error('the arcade worker sent an unrecognised message'));
        return;
      }
      const message = parsed.data;
      const pending = this.pending.get(message.requestId);
      if (pending === undefined || pending.worker !== worker) return;
      if (message.type === 'progress') {
        try {
          pending.onProgress?.(message.progress);
        } catch {
          // A throwing progress handler must not strand the request.
        }
        return;
      }
      if (message.type === 'error') {
        this.settle(pending, new Error(message.code === 'cancelled' ? CANCELLED_MESSAGE : `${message.code}: ${message.message}`));
        return;
      }
      this.settle(pending, message);
    };
    worker.onerror = () => {
      if (this.slotWorker(slot) !== worker) return;
      this.failAll(worker, slot, new Error(CRASHED_MESSAGE));
    };
    return worker;
  }

  private settle(pending: PendingRequest, outcome: ArcadeWorkerResponse | Error): void {
    if (this.pending.get(pending.requestId) !== pending) return;
    this.pending.delete(pending.requestId);
    if (pending.timeout !== null) clearTimeout(pending.timeout);
    if (outcome instanceof Error) pending.reject(outcome);
    else pending.resolve(outcome);
  }

  private failAll(worker: ArcadeWorkerLike, slot: WorkerSlot, error: Error): void {
    for (const pending of [...this.pending.values()]) {
      if (pending.worker === worker) this.settle(pending, error);
    }
    if (this.slotWorker(slot) === worker) {
      this.setSlotWorker(slot, null);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    }
  }

  /** Terminate one slot's worker, rejecting its pending requests with `error`. */
  private terminateSlot(slot: WorkerSlot, error: Error): void {
    const worker = this.slotWorker(slot);
    this.setSlotWorker(slot, null);
    for (const pending of [...this.pending.values()]) {
      if (pending.slot === slot) this.settle(pending, error);
    }
    if (worker === null) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
  }

  private postCancel(worker: ArcadeWorkerLike, targetRequestId: string | null): void {
    try {
      worker.postMessage({
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        requestId: this.nextRequestId(),
        type: 'cancel',
        ...(targetRequestId === null ? {} : { targetRequestId }),
      });
    } catch {
      // The worker is gone; pending promises still settle locally.
    }
  }
}

/** Alias matching the naming used by the application port. */
export { ArcadeWorkerTransport as UniverseArcadeWorkerTransport };

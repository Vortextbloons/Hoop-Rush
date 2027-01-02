import { errorMessage } from '@hoop-rush/application';
import {
  FIXED_SANDBOX_ERA,
  UNIVERSE_CPU_REGULAR_SEASON_GAMES,
  eraSimulationProfileSchema,
  hoopRushManifestSchema,
  seasonDraftCatalogSchema,
  universeEditionArcadeRunStateSchema,
  verifySha256,
  type EraSimulationProfile,
  type HoopRushManifest,
  type SeasonDraftCatalog,
} from '@hoop-rush/data-contracts';
import {
  applyUniverseEditionArcadeCommand,
  createEngineContext,
  createUniverseEditionArcadeRun,
  precomputeUniverseEditionArcadeCpu,
  type EngineContext,
} from '@hoop-rush/engine';
import {
  ARCADE_WORKER_UNKNOWN_STATE_TOKEN_CODE,
  ARCADE_WORKER_WIRE_SCHEMA_VERSION,
  DEFAULT_ARCADE_CATALOG_URL,
  DEFAULT_ARCADE_MANIFEST_URL,
  parseArcadeWorkerResponse,
  type ArcadeWorkerRequest,
  type ArcadeWorkerResponse,
} from './arcade-worker-protocol.ts';
import type { UniverseEditionArcadeRunState } from '@hoop-rush/data-contracts';

export interface ArcadeWorkerCoreDeps {
  /** Raw bytes for an asset URL. Defaults to `fetch` with an ok check. */
  fetchBytes?: (url: string) => Promise<ArrayBuffer>;
  /** Shared engine context for the worker lifetime. */
  engineContext?: EngineContext;
  /**
   * Origin used to absolutize root-relative asset URLs. The worker glue
   * passes its own `location.origin`; callers under a subpath should pass
   * base-aware absolute URLs instead (the transport does this).
   */
  baseOrigin?: string;
  /** Fallbacks when a request omits asset URLs. */
  defaultCatalogUrl?: string;
  defaultManifestUrl?: string;
  /** Era whose simulation profile seeds every arcade run. Default `2010s`. */
  eraId?: string;
  /** Bounded LRU size for the state-token cache. Default 8. */
  stateCacheSize?: number;
}

type ResponseFields = Record<string, unknown>;

class ArcadeWorkerRequestError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function isAbsoluteUrl(url: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
}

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
 * a leading-slash entry can never drop a subpath deployment base.
 */
function resolveAgainstManifest(manifestUrl: string, entryUrl: string, origin: string | undefined): string {
  if (isAbsoluteUrl(entryUrl)) return entryUrl;
  const relative = entryUrl.replace(/^\//, '');
  return new URL(relative, absolutizeUrl(manifestUrl, origin)).toString();
}

async function defaultFetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`arcade asset request failed: ${String(response.status)} ${url}`);
  }
  return response.arrayBuffer();
}

function errorResponse(requestId: string, code: string, message: string): ArcadeWorkerResponse {
  return parseArcadeWorkerResponse({
    schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
    requestId,
    type: 'error',
    code,
    message: message.slice(0, 512),
  });
}

/**
 * Worker-side arcade engine: owns the parsed `SeasonDraftCatalog`, the
 * manifest, the fixed-era (`2010s`) simulation profile, and one engine
 * context for the worker lifetime.
 *
 * Requests run on one serial queue (cancel messages jump the queue), so a
 * command can never interleave with a precompute against the same
 * snapshot. Asset loads are cached per URL and cleared on failure so the
 * next request retries; each load retries once with a cache-busted URL.
 * Engine precompute is synchronous, so cancellation can only discard work
 * checked before/after the call — the transport terminates the worker to
 * interrupt a precompute already running.
 *
 * State tokens: every state this core produces (or receives inline) is
 * cached under a minted token in a bounded LRU (default 8) and the token
 * rides on the response, so repeat commands can send `stateToken`
 * instead of the full ~1–2MB state. Unknown/evicted tokens fail with
 * code `unknown-state-token`; the transport then resends the full state.
 */
export class ArcadeWorkerCore {
  private readonly fetchBytes: (url: string) => Promise<ArrayBuffer>;
  private readonly engineContext: EngineContext;
  private readonly baseOrigin: string | undefined;
  private readonly defaultCatalogUrl: string;
  private readonly defaultManifestUrl: string;
  private readonly eraId: string;
  private readonly catalogCache = new Map<string, Promise<SeasonDraftCatalog>>();
  private readonly manifestCache = new Map<string, Promise<HoopRushManifest>>();
  private readonly profileCache = new Map<string, Promise<EraSimulationProfile>>();
  private readonly cancelledRequests = new Set<string>();
  private readonly stateCacheSize: number;
  private readonly stateCache = new Map<string, UniverseEditionArcadeRunState>();
  private stateTokenCounter = 0;
  private tail: Promise<void> = Promise.resolve();
  private assetRetryCounter = 0;

  constructor(deps: ArcadeWorkerCoreDeps = {}) {
    this.fetchBytes = deps.fetchBytes ?? defaultFetchBytes;
    this.engineContext = deps.engineContext ?? createEngineContext();
    this.baseOrigin = deps.baseOrigin;
    this.defaultCatalogUrl = deps.defaultCatalogUrl ?? DEFAULT_ARCADE_CATALOG_URL;
    this.defaultManifestUrl = deps.defaultManifestUrl ?? DEFAULT_ARCADE_MANIFEST_URL;
    this.eraId = deps.eraId ?? FIXED_SANDBOX_ERA;
    this.stateCacheSize = Math.max(1, deps.stateCacheSize ?? 8);
  }

  /** Test/diagnostic introspection: catalog URLs parsed so far. */
  get cachedCatalogCount(): number {
    return this.catalogCache.size;
  }

  /** Test/diagnostic introspection: states currently held for token lookup. */
  get cachedStateCount(): number {
    return this.stateCache.size;
  }

  /** Caches `state` under a fresh token (evicting least-recently-used) and returns it. */
  private registerState(state: UniverseEditionArcadeRunState): string {
    this.stateTokenCounter += 1;
    const token = `arcade-state-${String(this.stateTokenCounter)}`;
    this.stateCache.set(token, state);
    while (this.stateCache.size > this.stateCacheSize) {
      const oldest = this.stateCache.keys().next().value;
      if (oldest === undefined) break;
      this.stateCache.delete(oldest);
    }
    return token;
  }

  /**
   * Resolves a command/precompute request's state from its inline state
   * (registering it) or its `stateToken` (refreshing LRU order). Unknown
   * or evicted tokens raise `unknown-state-token` so the transport can
   * resend the full state.
   */
  private resolveRequestState(request: { state?: UniverseEditionArcadeRunState; stateToken?: string }): UniverseEditionArcadeRunState {
    if (request.state !== undefined) {
      this.registerState(request.state);
      return request.state;
    }
    const token = request.stateToken;
    const cached = token === undefined ? undefined : this.stateCache.get(token);
    if (token === undefined || cached === undefined) {
      throw new ArcadeWorkerRequestError(ARCADE_WORKER_UNKNOWN_STATE_TOKEN_CODE, 'arcade worker does not hold this state token');
    }
    this.stateCache.delete(token);
    this.stateCache.set(token, cached);
    return cached;
  }

  cancel(targetRequestId?: string): void {
    if (targetRequestId === undefined) {
      this.cancelledRequests.add('*');
      return;
    }
    this.cancelledRequests.add(targetRequestId);
  }

  /**
   * Handle one validated request. `emit` receives streamed responses
   * (precompute progress) before the returned final response.
   */
  async handle(request: ArcadeWorkerRequest, emit?: (message: ArcadeWorkerResponse) => void): Promise<ArcadeWorkerResponse | null> {
    if (request.type === 'cancel') {
      this.cancel(request.targetRequestId);
      return null;
    }
    const run = this.tail.then(() => this.execute(request, emit));
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async execute(
    request: Exclude<ArcadeWorkerRequest, { type: 'cancel' }>,
    emit?: (message: ArcadeWorkerResponse) => void,
  ): Promise<ArcadeWorkerResponse> {
    try {
      this.throwIfCancelled(request.requestId);
      const fields = await this.executeRequest(request, emit);
      this.throwIfCancelled(request.requestId);
      return parseArcadeWorkerResponse({ schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION, requestId: request.requestId, ...fields });
    } catch (error) {
      if (error instanceof ArcadeWorkerRequestError) {
        return errorResponse(request.requestId, error.code, error.message);
      }
      return errorResponse(request.requestId, 'internal', errorMessage(error, 'unknown arcade worker failure'));
    } finally {
      this.cancelledRequests.delete(request.requestId);
    }
  }

  private throwIfCancelled(requestId: string): void {
    if (this.cancelledRequests.has(requestId) || this.cancelledRequests.has('*')) {
      throw new ArcadeWorkerRequestError('cancelled', 'arcade worker request cancelled');
    }
  }

  private async executeRequest(
    request: Exclude<ArcadeWorkerRequest, { type: 'cancel' }>,
    emit?: (message: ArcadeWorkerResponse) => void,
  ): Promise<ResponseFields> {
    if (request.type === 'create') {
      const [catalog, profile] = await Promise.all([
        this.catalogFor(request.catalogUrl ?? this.defaultCatalogUrl),
        this.profileFor(request.manifestUrl ?? this.defaultManifestUrl),
      ]);
      this.throwIfCancelled(request.requestId);
      const state = createUniverseEditionArcadeRun(
        {
          runId: request.runId,
          presetId: request.presetId,
          runSeed: request.runSeed,
          seasonKey: request.seasonKey,
          dataVersion: profile.dataVersion,
          userTeamId: request.userTeamId,
          profile,
          rules: request.rules,
          classicVariant: request.classicVariant,
        },
        catalog,
        this.engineContext,
      );
      const parsed = universeEditionArcadeRunStateSchema.parse(state);
      return { type: 'created', state: parsed, stateToken: this.registerState(parsed) };
    }

    if (request.type === 'command') {
      const catalog = await this.catalogFor(request.catalogUrl ?? this.defaultCatalogUrl);
      this.throwIfCancelled(request.requestId);
      const state = this.resolveRequestState(request);
      const result = applyUniverseEditionArcadeCommand(state, request.command, catalog, this.engineContext);
      return { type: 'command-result', result, stateToken: this.registerState(result.state) };
    }

    // precompute
    const catalog = await this.catalogFor(request.catalogUrl ?? this.defaultCatalogUrl);
    this.throwIfCancelled(request.requestId);
    const inputState = this.resolveRequestState(request);
    const total = UNIVERSE_CPU_REGULAR_SEASON_GAMES;
    emit?.(
      parseArcadeWorkerResponse({
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        requestId: request.requestId,
        type: 'progress',
        progress: { completed: 0, total },
      }),
    );
    const state = precomputeUniverseEditionArcadeCpu(inputState, catalog, this.engineContext);
    this.throwIfCancelled(request.requestId);
    emit?.(
      parseArcadeWorkerResponse({
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        requestId: request.requestId,
        type: 'progress',
        progress: { completed: total, total },
      }),
    );
    return { type: 'precomputed', state, stateToken: this.registerState(state) };
  }

  private catalogFor(rawUrl: string): Promise<SeasonDraftCatalog> {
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

  private async loadCatalog(url: string): Promise<SeasonDraftCatalog> {
    try {
      const bytes = await this.fetchBytesWithRetry(url);
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      return seasonDraftCatalogSchema.parse(parsed);
    } catch (error) {
      throw new ArcadeWorkerRequestError(
        'assets-unavailable',
        `arcade draft catalog unavailable: ${errorMessage(error, 'unknown load failure')}`,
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
      throw new ArcadeWorkerRequestError(
        'assets-unavailable',
        `arcade manifest unavailable: ${errorMessage(error, 'unknown load failure')}`,
      );
    }
  }

  private profileFor(rawManifestUrl: string): Promise<EraSimulationProfile> {
    const manifestUrl = this.absolute(rawManifestUrl);
    const cacheKey = `${manifestUrl}:${this.eraId}`;
    const cached = this.profileCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const promise = this.loadProfile(manifestUrl);
    this.profileCache.set(cacheKey, promise);
    promise.catch(() => {
      if (this.profileCache.get(cacheKey) === promise) this.profileCache.delete(cacheKey);
    });
    return promise;
  }

  private async loadProfile(manifestUrl: string): Promise<EraSimulationProfile> {
    const manifest = await this.manifestFor(manifestUrl);
    const entry = manifest.eraSimulationProfiles.find((profile) => profile.eraId === this.eraId);
    if (entry === undefined) {
      throw new ArcadeWorkerRequestError('assets-unavailable', `arcade era simulation profile unavailable for ${this.eraId}`);
    }
    const url = resolveAgainstManifest(manifestUrl, entry.url, this.baseOrigin);
    try {
      const bytes = await this.fetchBytesWithRetry(url, entry.contentHash);
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      return eraSimulationProfileSchema.parse(parsed);
    } catch (error) {
      throw new ArcadeWorkerRequestError(
        'assets-unavailable',
        `arcade era simulation profile ${this.eraId} unavailable: ${errorMessage(error, 'unknown load failure')}`,
      );
    }
  }

  private absolute(url: string): string {
    return absolutizeUrl(url, this.baseOrigin);
  }

  private async fetchBytesWithRetry(url: string, expectedHash?: string): Promise<ArrayBuffer> {
    try {
      const bytes = await this.fetchBytes(url);
      if (expectedHash !== undefined) await verifySha256(bytes, expectedHash);
      return bytes;
    } catch (firstError) {
      this.assetRetryCounter += 1;
      const separator = url.includes('?') ? '&' : '?';
      const retryUrl = `${url}${separator}arcadeRetry=${String(this.assetRetryCounter)}`;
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

/** Alias matching the franchise core naming used elsewhere in this app. */
export { ArcadeWorkerCore as UniverseArcadeWorkerCore };

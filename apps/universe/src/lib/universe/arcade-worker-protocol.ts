import {
  UNIVERSE_CPU_REGULAR_SEASON_GAMES,
  franchiseIdSchema,
  idSchema,
  seasonKeySchema,
  seedSchema,
  universeEditionArcadeCommandSchema,
  universeEditionArcadeCommandResultSchema,
  universeEditionArcadeRunStateSchema,
  universeRuleSnapshotSchema,
  type FranchiseId,
  type Id,
  type SeasonKey,
  type Seed,
  type UniverseEditionArcadeCommand,
  type UniverseEditionArcadeCommandResult,
  type UniverseEditionArcadeRunState,
  type UniverseRuleSnapshot,
} from '@hoop-rush/data-contracts';

/**
 * Wire protocol between the arcade worker transport (main thread) and
 * `src/workers/arcade-worker.ts`. Handlers and other non-serializable
 * values never cross the wire: a precompute handler is rehydrated on the
 * main thread from `progress` messages.
 *
 * Envelope validation is hand-rolled here (strict key sets, discriminator
 * and field checks) because this app package has no direct `zod`
 * dependency; every payload field is still validated with the data-contracts
 * Zod schemas (`universeEditionArcadeRunStateSchema`, the command/result
 * schemas, `universeRuleSnapshotSchema`, the id schemas) before the parsed
 * value is handed to either side's engine code.
 *
 * `catalogUrl` / `manifestUrl` ride along on each substantive request so
 * the worker can cache assets per URL; the transport injects base-aware
 * absolutes (subpath deployments must pass `staticAsset(...)` values, see
 * the transport docs).
 *
 * State transfer: full arcade states are ~1–2MB once CPU precompute is
 * attached, so command requests may carry a `stateToken` instead of the
 * inline `state`. The worker core keeps a bounded LRU of the last states
 * it produced (or received inline), mints a token per state, and returns
 * it on `created` / `command-result` / `precomputed` responses. The
 * transport maps state object identity to its token (WeakMap) and sends
 * the token on later commands; an unknown/evicted token fails with code
 * `unknown-state-token` and the transport resends the full state once.
 * Precompute runs on a dedicated worker instance and always sends the
 * full state once (its token cache starts cold).
 */
export const ARCADE_WORKER_WIRE_SCHEMA_VERSION = 1;

/** Error code returned when a request's `stateToken` is unknown or evicted. */
export const ARCADE_WORKER_UNKNOWN_STATE_TOKEN_CODE = 'unknown-state-token';

/** Default staged-asset paths (root-absolute). Subpath apps must override. */
export const DEFAULT_ARCADE_CATALOG_URL = '/data/draft-catalog.json';
export const DEFAULT_ARCADE_MANIFEST_URL = '/data/manifest.json';

export interface ArcadeWorkerAssetUrls {
  readonly catalogUrl?: string;
  readonly manifestUrl?: string;
}

export interface ArcadeWorkerCreateRequest extends ArcadeWorkerAssetUrls {
  readonly schemaVersion: typeof ARCADE_WORKER_WIRE_SCHEMA_VERSION;
  readonly type: 'create';
  readonly requestId: string;
  readonly runId: Id;
  readonly presetId: 'classic' | 'sandbox' | 'havoc';
  readonly seasonKey: SeasonKey;
  readonly runSeed: Seed;
  readonly userTeamId?: FranchiseId;
  readonly classicVariant?: 'ratings' | 'ball-knowledge';
  readonly rules: UniverseRuleSnapshot;
}

export interface ArcadeWorkerCommandRequest extends ArcadeWorkerAssetUrls {
  readonly schemaVersion: typeof ARCADE_WORKER_WIRE_SCHEMA_VERSION;
  readonly type: 'command';
  readonly requestId: string;
  /** Full state, or a `stateToken` previously returned by this worker. Exactly one is required. */
  readonly state?: UniverseEditionArcadeRunState;
  readonly stateToken?: string;
  readonly command: UniverseEditionArcadeCommand;
}

export interface ArcadeWorkerPrecomputeRequest extends ArcadeWorkerAssetUrls {
  readonly schemaVersion: typeof ARCADE_WORKER_WIRE_SCHEMA_VERSION;
  readonly type: 'precompute';
  readonly requestId: string;
  /** Full state, or a `stateToken` previously returned by this worker. Exactly one is required. */
  readonly state?: UniverseEditionArcadeRunState;
  readonly stateToken?: string;
}

export interface ArcadeWorkerCancelRequest {
  readonly schemaVersion: typeof ARCADE_WORKER_WIRE_SCHEMA_VERSION;
  readonly type: 'cancel';
  readonly requestId: string;
  /** Omit to cancel everything in flight. */
  readonly targetRequestId?: string;
}

export type ArcadeWorkerRequest =
  ArcadeWorkerCreateRequest | ArcadeWorkerCommandRequest | ArcadeWorkerPrecomputeRequest | ArcadeWorkerCancelRequest;

export interface ArcadeWorkerProgress {
  readonly completed: number;
  readonly total: typeof UNIVERSE_CPU_REGULAR_SEASON_GAMES;
}

export type ArcadeWorkerResponse =
  | {
      readonly schemaVersion: typeof ARCADE_WORKER_WIRE_SCHEMA_VERSION;
      readonly type: 'created';
      readonly requestId: string;
      readonly state: UniverseEditionArcadeRunState;
      /** Token under which the core cached `state` (send it back instead of the full state). */
      readonly stateToken?: string;
    }
  | {
      readonly schemaVersion: typeof ARCADE_WORKER_WIRE_SCHEMA_VERSION;
      readonly type: 'command-result';
      readonly requestId: string;
      readonly result: UniverseEditionArcadeCommandResult;
      /** Token under which the core cached `result.state`. */
      readonly stateToken?: string;
    }
  | {
      readonly schemaVersion: typeof ARCADE_WORKER_WIRE_SCHEMA_VERSION;
      readonly type: 'precomputed';
      readonly requestId: string;
      readonly state: UniverseEditionArcadeRunState;
      /** Token under which the core cached `state`. */
      readonly stateToken?: string;
    }
  | {
      readonly schemaVersion: typeof ARCADE_WORKER_WIRE_SCHEMA_VERSION;
      readonly type: 'progress';
      readonly requestId: string;
      readonly progress: ArcadeWorkerProgress;
    }
  | {
      readonly schemaVersion: typeof ARCADE_WORKER_WIRE_SCHEMA_VERSION;
      readonly type: 'error';
      readonly requestId: string;
      readonly code: string;
      readonly message: string;
    };

export type ArcadeWorkerParseResult<T> = { success: true; data: T } | { success: false; error: Error };

function fail(message: string): never {
  throw new Error(`arcade worker protocol: ${message}`);
}

function recordOf(data: unknown, label: string): Record<string, unknown> {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) fail(`${label} must be an object`);
  return data as Record<string, unknown>;
}

function keysOnly(target: Record<string, unknown>, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(target)) {
    if (!allowed.includes(key)) fail(`${label} has unknown field ${key}`);
  }
}

function stringField(target: Record<string, unknown>, key: string, label: string): string {
  const value = target[key];
  if (typeof value !== 'string' || value.length === 0) fail(`${label}.${key} must be a non-empty string`);
  return value;
}

function optionalStringField(target: Record<string, unknown>, key: string, label: string, maxLength: number): string | undefined {
  const value = target[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    fail(`${label}.${key} must be a string of 1..${String(maxLength)} characters`);
  }
  return value;
}

function assetUrlsOf(target: Record<string, unknown>): ArcadeWorkerAssetUrls {
  const catalogUrl = optionalStringField(target, 'catalogUrl', 'request', 2048);
  const manifestUrl = optionalStringField(target, 'manifestUrl', 'request', 2048);
  return { ...(catalogUrl === undefined ? {} : { catalogUrl }), ...(manifestUrl === undefined ? {} : { manifestUrl }) };
}

function envelopeOf(data: unknown, label: string): { target: Record<string, unknown>; type: string } {
  const target = recordOf(data, label);
  if (target.schemaVersion !== ARCADE_WORKER_WIRE_SCHEMA_VERSION) {
    fail(`${label}.schemaVersion must be ${String(ARCADE_WORKER_WIRE_SCHEMA_VERSION)}`);
  }
  const type = target.type;
  if (typeof type !== 'string' || type.length === 0) fail(`${label}.type must be a non-empty string`);
  return { target, type };
}

function requestIdOf(target: Record<string, unknown>, label: string): string {
  // The wire id must satisfy the shared id shape so session-minted ids and
  // transport-minted cancel ids correlate identically on both sides.
  return idSchema.parse(stringField(target, 'requestId', label)) as string;
}

/** Validate one inbound worker request; throws on any malformed field. */
export function parseArcadeWorkerRequest(data: unknown): ArcadeWorkerRequest {
  const { target, type } = envelopeOf(data, 'request');
  switch (type) {
    case 'create': {
      keysOnly(
        target,
        [
          'schemaVersion',
          'type',
          'requestId',
          'catalogUrl',
          'manifestUrl',
          'runId',
          'presetId',
          'seasonKey',
          'runSeed',
          'userTeamId',
          'classicVariant',
          'rules',
        ],
        'create request',
      );
      const presetId = target.presetId;
      if (presetId !== 'classic' && presetId !== 'sandbox' && presetId !== 'havoc') {
        fail('create request.presetId must be classic, sandbox, or havoc');
      }
      const classicVariant = target.classicVariant;
      if (classicVariant !== undefined && classicVariant !== 'ratings' && classicVariant !== 'ball-knowledge') {
        fail('create request.classicVariant must be ratings or ball-knowledge');
      }
      return {
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        type,
        requestId: requestIdOf(target, 'create request'),
        runId: idSchema.parse(target.runId),
        presetId,
        seasonKey: seasonKeySchema.parse(target.seasonKey),
        runSeed: seedSchema.parse(target.runSeed),
        userTeamId: target.userTeamId === undefined ? undefined : franchiseIdSchema.parse(target.userTeamId),
        classicVariant,
        rules: universeRuleSnapshotSchema.parse(target.rules),
        ...assetUrlsOf(target),
      };
    }
    case 'command': {
      keysOnly(
        target,
        ['schemaVersion', 'type', 'requestId', 'catalogUrl', 'manifestUrl', 'state', 'stateToken', 'command'],
        'command request',
      );
      const stateToken = optionalStringField(target, 'stateToken', 'command request', 128);
      if (target.state === undefined && stateToken === undefined) {
        fail('command request must carry either state or stateToken');
      }
      return {
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        type,
        requestId: requestIdOf(target, 'command request'),
        ...(target.state === undefined ? {} : { state: universeEditionArcadeRunStateSchema.parse(target.state) }),
        ...(stateToken === undefined ? {} : { stateToken }),
        command: universeEditionArcadeCommandSchema.parse(target.command),
        ...assetUrlsOf(target),
      };
    }
    case 'precompute': {
      keysOnly(target, ['schemaVersion', 'type', 'requestId', 'catalogUrl', 'manifestUrl', 'state', 'stateToken'], 'precompute request');
      const stateToken = optionalStringField(target, 'stateToken', 'precompute request', 128);
      if (target.state === undefined && stateToken === undefined) {
        fail('precompute request must carry either state or stateToken');
      }
      return {
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        type,
        requestId: requestIdOf(target, 'precompute request'),
        ...(target.state === undefined ? {} : { state: universeEditionArcadeRunStateSchema.parse(target.state) }),
        ...(stateToken === undefined ? {} : { stateToken }),
        ...assetUrlsOf(target),
      };
    }
    case 'cancel': {
      keysOnly(target, ['schemaVersion', 'type', 'requestId', 'targetRequestId'], 'cancel request');
      const targetRequestId =
        target.targetRequestId === undefined ? undefined : requestIdOf({ requestId: target.targetRequestId }, 'cancel request');
      return {
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        type,
        requestId: requestIdOf(target, 'cancel request'),
        ...(targetRequestId === undefined ? {} : { targetRequestId }),
      };
    }
    default:
      return fail(`unknown request type ${type}`);
  }
}

export function safeParseArcadeWorkerRequest(data: unknown): ArcadeWorkerParseResult<ArcadeWorkerRequest> {
  try {
    return { success: true, data: parseArcadeWorkerRequest(data) };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error : new Error('invalid arcade worker request') };
  }
}

/** Validate one worker response; throws on any malformed field. */
export function parseArcadeWorkerResponse(data: unknown): ArcadeWorkerResponse {
  const { target, type } = envelopeOf(data, 'response');
  switch (type) {
    case 'created':
    case 'precomputed': {
      keysOnly(target, ['schemaVersion', 'type', 'requestId', 'state', 'stateToken'], `${type} response`);
      const stateToken = optionalStringField(target, 'stateToken', `${type} response`, 128);
      return {
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        type,
        requestId: requestIdOf(target, `${type} response`),
        state: universeEditionArcadeRunStateSchema.parse(target.state),
        ...(stateToken === undefined ? {} : { stateToken }),
      };
    }
    case 'command-result': {
      keysOnly(target, ['schemaVersion', 'type', 'requestId', 'result', 'stateToken'], 'command-result response');
      const stateToken = optionalStringField(target, 'stateToken', 'command-result response', 128);
      return {
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        type,
        requestId: requestIdOf(target, 'command-result response'),
        result: universeEditionArcadeCommandResultSchema.parse(target.result),
        ...(stateToken === undefined ? {} : { stateToken }),
      };
    }
    case 'progress': {
      keysOnly(target, ['schemaVersion', 'type', 'requestId', 'progress'], 'progress response');
      const progress = recordOf(target.progress, 'progress response.progress');
      keysOnly(progress, ['completed', 'total'], 'progress response.progress');
      const completed = progress.completed;
      if (typeof completed !== 'number' || !Number.isInteger(completed) || completed < 0 || completed > UNIVERSE_CPU_REGULAR_SEASON_GAMES) {
        fail(`progress response.progress.completed must be an integer in 0..${String(UNIVERSE_CPU_REGULAR_SEASON_GAMES)}`);
      }
      if (progress.total !== UNIVERSE_CPU_REGULAR_SEASON_GAMES) {
        fail(`progress response.progress.total must be ${String(UNIVERSE_CPU_REGULAR_SEASON_GAMES)}`);
      }
      return {
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        type,
        requestId: requestIdOf(target, 'progress response'),
        progress: { completed, total: UNIVERSE_CPU_REGULAR_SEASON_GAMES },
      };
    }
    case 'error': {
      keysOnly(target, ['schemaVersion', 'type', 'requestId', 'code', 'message'], 'error response');
      const code = stringField(target, 'code', 'error response');
      if (code.length > 64) fail('error response.code must be at most 64 characters');
      const message = stringField(target, 'message', 'error response');
      if (message.length > 512) fail('error response.message must be at most 512 characters');
      return {
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        type,
        // Error envelopes for unparseable requests use the literal 'unknown'
        // id, which intentionally bypasses the id shape.
        requestId: typeof target.requestId === 'string' ? target.requestId : fail('error response.requestId must be a string'),
        code,
        message,
      };
    }
    default:
      return fail(`unknown response type ${type}`);
  }
}

export function safeParseArcadeWorkerResponse(data: unknown): ArcadeWorkerParseResult<ArcadeWorkerResponse> {
  try {
    return { success: true, data: parseArcadeWorkerResponse(data) };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error : new Error('invalid arcade worker response') };
  }
}

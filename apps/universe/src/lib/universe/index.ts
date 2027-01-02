/**
 * Arcade (Classic/Sandbox/Havoc) worker layer for the standalone Universe app:
 * the wire protocol, the worker-side core, and the typed browser transport
 * implementing the application's arcade worker port. Import the transport
 * in UI/controller code; the core runs only inside
 * `src/workers/arcade-worker.ts` (or injected fakes in tests).
 */
export {
  ARCADE_WORKER_UNKNOWN_STATE_TOKEN_CODE,
  ARCADE_WORKER_WIRE_SCHEMA_VERSION,
  DEFAULT_ARCADE_CATALOG_URL,
  DEFAULT_ARCADE_MANIFEST_URL,
  parseArcadeWorkerRequest,
  parseArcadeWorkerResponse,
  safeParseArcadeWorkerRequest,
  safeParseArcadeWorkerResponse,
  type ArcadeWorkerCancelRequest,
  type ArcadeWorkerCommandRequest,
  type ArcadeWorkerCreateRequest,
  type ArcadeWorkerPrecomputeRequest,
  type ArcadeWorkerProgress,
  type ArcadeWorkerRequest,
  type ArcadeWorkerResponse,
} from './arcade-worker-protocol.ts';

export { ArcadeWorkerCore, UniverseArcadeWorkerCore, type ArcadeWorkerCoreDeps } from './arcade-worker-core.ts';

export {
  ArcadeWorkerTransport,
  UniverseArcadeWorkerTransport,
  defaultArcadeWorkerUrls,
  type ArcadeWorkerLike,
  type ArcadeWorkerTransportOptions,
} from './arcade-worker-transport.ts';

/**
 * Franchise/Rebuild Universe worker layer for the standalone Universe app:
 * query specs, the worker-side core, and the typed browser transport.
 * Import the transport in UI/controller code; the core runs only inside
 * `src/workers/franchise-worker.ts` (or injected fakes in tests).
 */
export {
  UNIVERSE_QUERY_SPECS,
  UNIVERSE_CATALOG_QUERY_SPECS,
  FRANCHISE_QUERY_SPECS,
  FRANCHISE_CATALOG_QUERY_SPECS,
  type UniverseQueryResults,
  type UniverseQueryKey,
  type UniverseQueryRequestType,
  type UniverseQueryResult,
  type UniverseQueryParams,
  type UniverseQueryInput,
  type UniverseCatalogQueryResults,
  type UniverseCatalogQueryKey,
  type UniverseCatalogQueryResult,
  type FranchiseQueryKey,
  type FranchiseQueryResult,
  type FranchiseQueryInput,
  type FranchiseCatalogQueryKey,
  type FranchiseCatalogQueryResult,
} from './franchise-queries.ts';

export {
  FranchiseWorkerCore,
  UniverseWorkerCore,
  type FranchiseWorkerCoreDeps,
  type UniverseWorkerCoreDeps,
  type UniverseWorkerPerfReport,
} from './franchise-worker-core.ts';

export {
  FranchiseWorkerTransport,
  UniverseWorkerTransport,
  type FranchiseWorkerTransportOptions,
  type UniverseWorkerTransportOptions,
  type FranchiseWorkerLike,
  type UniverseWorkerLike,
  type FranchiseQueryOptions,
  type UniverseQueryOptions,
} from './franchise-transport.ts';

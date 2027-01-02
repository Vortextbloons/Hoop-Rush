/**
 * Composition root for the Franchise / Rebuild Rush feature: wires the
 * application `UniverseSession` to the ported franchise worker transport
 * and the edition repository adapter. Routes/controllers call
 * `createFranchiseApp` once (browser only) and dispose the transport when
 * the screen unmounts.
 */
import { UniverseSession } from '@hoop-rush/application/franchise-universe';
import type { DexieUniverseEditionRepository } from '@hoop-rush/persistence';
import { UniverseEditionRepositoryAdapter } from './app-repository.ts';
import { FranchiseWorkerTransport } from './franchise-transport.ts';

export interface FranchiseApp {
  readonly session: UniverseSession;
  readonly transport: FranchiseWorkerTransport;
  readonly repository: UniverseEditionRepositoryAdapter;
}

export interface FranchiseAppOptions {
  /** Absolute (base-aware) catalog URL for the worker. */
  readonly catalogUrl?: string;
  /** Absolute (base-aware) manifest URL for the worker. */
  readonly manifestUrl?: string;
}

function newId(): string {
  const cryptoObject = (globalThis as { crypto?: Crypto }).crypto;
  if (cryptoObject !== undefined && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  return `id-${String(Date.now().toString(36))}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
}

const clock = {
  nowIso: (): string => new Date().toISOString(),
  nowMs: (): number => (typeof performance === 'undefined' ? Date.now() : performance.now()),
};

const ids = { newRunId: newId, newCommandId: newId };

const rng = { next: (): number => Math.random() };

export function createFranchiseApp(editionRepository: DexieUniverseEditionRepository, options: FranchiseAppOptions = {}): FranchiseApp {
  const repository = new UniverseEditionRepositoryAdapter(editionRepository);
  const transport = new FranchiseWorkerTransport({
    createWorker: () => new Worker(new URL('../../workers/franchise-worker.ts', import.meta.url), { type: 'module', name: 'franchise' }),
    ...(options.catalogUrl === undefined ? {} : { catalogUrl: options.catalogUrl }),
    ...(options.manifestUrl === undefined ? {} : { manifestUrl: options.manifestUrl }),
  });
  const session = new UniverseSession({ repository, worker: transport, clock, ids, rng });
  return { session, transport, repository };
}

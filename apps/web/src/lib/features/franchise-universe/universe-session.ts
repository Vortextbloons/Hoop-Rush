import {
  UniverseSession,
  type UniverseClockPort,
  type UniverseIdPort,
  type UniverseRepositoryPort,
  type UniverseRngPort,
} from '@hoop-rush/application/franchise-universe';
import { randomBytes, randomUUID } from '#lib/ids.js';
import {
  isPerfEnabled,
  recordPerfSample,
  recordPerfSavedState,
  recordPerfSeasonSample,
} from '#lib/perf/franchise-perf.js';
import { getPersistence } from '#lib/persistence.js';
import {
  UniverseWorkerTransport,
  type UniverseWorkerLike,
  type UniverseWorkerTransportOptions,
} from './universe-worker-transport.js';

export interface BrowserUniverseSessionOptions {
  /** Defaults to the hot-seat repository on the app's shared Dexie database. */
  readonly repository?: UniverseRepositoryPort;
  /** Prebuilt transport (tests, shared worker). Takes precedence over createWorker. */
  readonly transport?: UniverseWorkerTransport;
  readonly createWorker?: () => UniverseWorkerLike;
  readonly catalogUrl?: string;
  readonly manifestUrl?: string;
  readonly clock?: UniverseClockPort;
  readonly ids?: UniverseIdPort;
  readonly rng?: UniverseRngPort;
}

export interface BrowserUniverseSession {
  readonly session: UniverseSession;
  readonly transport: UniverseWorkerTransport;
  /** Terminates the worker and rejects pending calls. Safe to call once. */
  dispose(): void;
}

function cryptoRngFromBytes(): number {
  const bytes = randomBytes(4);
  const value =
    ((bytes[0] ?? 0) << 24) | ((bytes[1] ?? 0) << 16) | ((bytes[2] ?? 0) << 8) | (bytes[3] ?? 0);
  return (value >>> 0) / 0x1_0000_0000;
}

/**
 * Browser composition for Hot Seat: the application session in front of
 * the worker transport, persisted through the shared app repository
 * (`getPersistence().universeRepository`). The route
 * owns this value, calls `loadActive()` on open, dispatches typed command
 * drafts, runs heavy read queries through `transport`, and calls
 * `dispose()` on teardown.
 */
export function createBrowserUniverseSession(
  options: BrowserUniverseSessionOptions = {},
): BrowserUniverseSession {
  const transport =
    options.transport ??
    new UniverseWorkerTransport({
      ...(options.createWorker === undefined ? {} : { createWorker: options.createWorker }),
      ...(options.catalogUrl === undefined ? {} : { catalogUrl: options.catalogUrl }),
      ...(options.manifestUrl === undefined ? {} : { manifestUrl: options.manifestUrl }),
    } satisfies UniverseWorkerTransportOptions);
  const repository = options.repository ?? getPersistence().universeRepository;
  const perfEnabled = isPerfEnabled();
  let detachPersistenceObserver: (() => void) | null = null;
  if (perfEnabled) {
    const candidate = repository as unknown as {
      setPerfObserver?: (observer: {
        timing(entry: { readonly operation: string; readonly durationMs: number }): void;
      }) => () => void;
    };
    if (typeof candidate.setPerfObserver === 'function') {
      detachPersistenceObserver = candidate.setPerfObserver({
        timing: (entry) => {
          recordPerfSample(`fu:idb-${entry.operation}`, entry.durationMs);
        },
      });
    }
  }
  const telemetry = perfEnabled
    ? {
        timing: (entry: {
          readonly phase: string;
          readonly durationMs: number;
          readonly seasonKey?: string;
        }) => {
          recordPerfSample(`fu:${entry.phase}`, entry.durationMs);
          if (entry.phase === 'session-dispatch-worker' && entry.seasonKey !== undefined) {
            recordPerfSeasonSample(entry.seasonKey, 'worker', entry.durationMs);
          } else if (entry.phase === 'session-dispatch-total' && entry.seasonKey !== undefined) {
            recordPerfSeasonSample(entry.seasonKey, 'command', entry.durationMs);
          }
        },
        savedState: (entry: {
          readonly seasonKey: string;
          readonly bytes: number;
          readonly writeMs: number;
        }) => {
          recordPerfSavedState(entry.seasonKey, entry.bytes);
          recordPerfSeasonSample(entry.seasonKey, 'save', entry.writeMs);
        },
      }
    : undefined;
  const session = new UniverseSession({
    repository,
    worker: transport,
    clock: options.clock ?? {
      nowIso: () => new Date().toISOString(),
      nowMs: () => performance.now(),
    },
    ids: options.ids ?? {
      newRunId: () => randomUUID(),
      newCommandId: () => randomUUID(),
    },
    rng: options.rng ?? { next: cryptoRngFromBytes },
    ...(telemetry === undefined ? {} : { telemetry }),
  });
  let disposed = false;
  return {
    session,
    transport,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      detachPersistenceObserver?.();
      detachPersistenceObserver = null;
      transport.dispose();
    },
  };
}

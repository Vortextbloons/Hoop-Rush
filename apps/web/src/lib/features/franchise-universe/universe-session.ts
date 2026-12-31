import {
  HotSeatSession,
  type HotSeatClockPort,
  type HotSeatIdPort,
  type HotSeatRepositoryPort,
  type HotSeatRngPort,
} from '@hoop-rush/application/hot-seat';
import { randomBytes, randomUUID } from '#lib/ids.js';
import {
  isPerfEnabled,
  recordPerfSample,
  recordPerfSavedState,
  recordPerfSeasonSample,
} from '#lib/perf/franchise-perf.js';
import { getPersistence } from '#lib/persistence.js';
import {
  HotSeatWorkerTransport,
  type HotSeatWorkerLike,
  type HotSeatWorkerTransportOptions,
} from './universe-worker-transport.js';

export interface BrowserHotSeatSessionOptions {
  /** Defaults to the hot-seat repository on the app's shared Dexie database. */
  readonly repository?: HotSeatRepositoryPort;
  /** Prebuilt transport (tests, shared worker). Takes precedence over createWorker. */
  readonly transport?: HotSeatWorkerTransport;
  readonly createWorker?: () => HotSeatWorkerLike;
  readonly catalogUrl?: string;
  readonly manifestUrl?: string;
  readonly clock?: HotSeatClockPort;
  readonly ids?: HotSeatIdPort;
  readonly rng?: HotSeatRngPort;
}

export interface BrowserHotSeatSession {
  readonly session: HotSeatSession;
  readonly transport: HotSeatWorkerTransport;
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
 * (`getPersistence().hotSeatRepository`). The route
 * owns this value, calls `loadActive()` on open, dispatches typed command
 * drafts, runs heavy read queries through `transport`, and calls
 * `dispose()` on teardown.
 */
export function createBrowserHotSeatSession(
  options: BrowserHotSeatSessionOptions = {},
): BrowserHotSeatSession {
  const transport =
    options.transport ??
    new HotSeatWorkerTransport({
      ...(options.createWorker === undefined ? {} : { createWorker: options.createWorker }),
      ...(options.catalogUrl === undefined ? {} : { catalogUrl: options.catalogUrl }),
      ...(options.manifestUrl === undefined ? {} : { manifestUrl: options.manifestUrl }),
    } satisfies HotSeatWorkerTransportOptions);
  const repository = options.repository ?? getPersistence().hotSeatRepository;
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
  const session = new HotSeatSession({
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

import { afterEach, describe, expect, test } from 'bun:test';
import Dexie from 'dexie';
import { franchiseIdSchema } from '@hoop-rush/data-contracts';
import { HoopRushDatabase, createHotSeatRepository } from '@hoop-rush/persistence';
import { createBrowserHotSeatSession } from './hot-seat-session.ts';
import { HotSeatWorkerCore } from './hot-seat-worker-core.ts';
import { HotSeatWorkerTransport } from './hot-seat-worker-transport.ts';
import {
  TEST_CATALOG_URL,
  TEST_MANIFEST_URL,
  createFixtureFetch,
  createInProcessWorker,
} from './hot-seat-test-support.ts';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';

afterEach(() => {
  restoreIndexedDb();
});

function installTestEnvironment(): void {
  resetIndexedDb();
  Dexie.dependencies.indexedDB = globalThis.indexedDB;
  Dexie.dependencies.IDBKeyRange = globalThis.IDBKeyRange;
}

function makeFactory(
  db: HoopRushDatabase,
  fetchBytes: (url: string) => Promise<ArrayBuffer>,
  posted?: Record<string, unknown>[],
) {
  const core = new HotSeatWorkerCore({ fetchBytes });
  const transport = new HotSeatWorkerTransport({
    createWorker: () =>
      createInProcessWorker(core, (message) => {
        if (posted !== undefined && typeof message === 'object' && message !== null) {
          posted.push(message as Record<string, unknown>);
        }
      }),
    catalogUrl: TEST_CATALOG_URL,
    manifestUrl: TEST_MANIFEST_URL,
  });
  let runCounter = 0;
  let commandCounter = 0;
  let clockValue = '2026-01-01T00:00:00.000Z';
  let rngState = 0x2f6e2b1;
  const factory = createBrowserHotSeatSession({
    repository: createHotSeatRepository(db),
    transport,
    clock: {
      nowIso: () => clockValue,
    },
    ids: {
      newRunId: () => `run-${String((runCounter += 1))}`,
      newCommandId: () => `cmd-${String((commandCounter += 1))}`,
    },
    rng: {
      next: () => {
        rngState = (rngState * 1664525 + 1013904223) >>> 0;
        return rngState / 0x1_0000_0000;
      },
    },
  });
  return { factory, setClock: (next: string) => (clockValue = next) };
}

describe('browser hot seat session', () => {
  test('real engine session through worker logic reloads durably with its scenario preserved', async () => {
    installTestEnvironment();
    const db = new HoopRushDatabase(testDatabaseName('hot-seat-session'));
    const fetch = createFixtureFetch();
    try {
      const first = makeFactory(db, fetch.fetchBytes);
      const started = await first.factory.session.startScenario('sas-2023');
      expect(started.header.scenarioId).toBe('sas-2023');
      expect(started.revision).toBe(0);
      expect(started.userTeamId).toBe(franchiseIdSchema.parse('spurs'));

      first.setClock('2026-01-02T00:00:00.000Z');
      const dispatched = await first.factory.session.dispatch({
        type: 'set-hot-seat-coaching',
        trainingIntensity: 'heavy',
      });
      expect(dispatched.result.status).toBe('accepted');
      expect(dispatched.state.revision).toBe(1);
      first.factory.dispose();

      // Fresh worker core + session over the same durable database.
      const second = makeFactory(db, fetch.fetchBytes);
      const snapshot = await second.factory.session.loadActive();
      expect(snapshot.state).toEqual(dispatched.state);
      expect(snapshot.state?.header.scenarioId).toBe('sas-2023');
      expect(snapshot.state?.coaching.trainingIntensity).toBe('heavy');

      second.setClock('2026-01-03T00:00:00.000Z');
      const resumed = await second.factory.session.dispatch({
        type: 'set-hot-seat-coaching',
        trainingIntensity: 'light',
      });
      expect(resumed.state.revision).toBe(2);
      expect(resumed.state.header.scenarioId).toBe('sas-2023');

      const reloaded = createHotSeatRepository(db);
      expect(await reloaded.loadActiveRun()).toEqual(resumed.state);
      second.factory.dispose();
    } finally {
      db.close();
    }
  });

  test('reuses worker state tokens across start, dispatch, and follow-up queries', async () => {
    installTestEnvironment();
    const db = new HoopRushDatabase(testDatabaseName('hot-seat-session-tokens'));
    const fetch = createFixtureFetch();
    const posted: Record<string, unknown>[] = [];
    try {
      const created = makeFactory(db, fetch.fetchBytes, posted);
      const started = await created.factory.session.startScenario('sas-2023');
      const dispatched = await created.factory.session.dispatch({
        type: 'set-hot-seat-coaching',
        trainingIntensity: 'heavy',
      });
      expect(dispatched.result.status).toBe('accepted');
      await created.factory.transport.rotation(dispatched.state, {
        expectedRevision: dispatched.state.revision,
      });
      expect(started.header.scenarioId).toBe('sas-2023');
      const followUps = posted.slice(1) as Array<{
        type?: unknown;
        state?: unknown;
        stateToken?: unknown;
      }>;
      expect(followUps.map((request) => request.type)).toEqual([
        'hot-seat-dispatch',
        'hot-seat-rotation-query',
      ]);
      expect(followUps.every((request) => request.state === undefined)).toBe(true);
      expect(followUps.every((request) => typeof request.stateToken === 'string')).toBe(true);
      created.factory.dispose();
    } finally {
      db.close();
    }
  });
});

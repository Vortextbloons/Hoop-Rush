import { afterEach, expect, test } from 'bun:test';
import Dexie from 'dexie';
import { seedSchema, type RewriteRunState } from '@hoop-rush/data-contracts';
import type { StoredRewriteRun } from '../schemas/rewrite-record.ts';
import {
  openTestDatabasePair,
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../testing/repo-test-support.ts';
import { HOOP_RUSH_DATABASE_STORES_V32, HoopRushDatabase } from './dexie.ts';
import { createRewriteRepository } from './rewrite.ts';
import { SaveLoadError } from './save-envelope.ts';

afterEach(restoreIndexedDb);

function minimalState(overrides: Partial<RewriteRunState> = {}): RewriteRunState {
  return {
    schemaVersion: 1,
    runId: 'rewrite-run-1',
    runSeed: seedSchema.parse('0123456789abcdef'),
    scenarioId: '1995-96-bulls',
    status: 'active',
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
    completedAtIso: null,
    coaching: {
      systemId: 'triangle',
      gameplan: { pace: 2, helpDefense: 2, crashBoards: 2, runSets: 4, defensiveAggression: 2 },
      defaultEmphasis: 'balanced',
      trainingFocus: 'conditioning',
      developmentPlayerId: null,
      tiers: {},
    },
    identityFit: 92,
    playbookMastery: 35,
    completedRegularSlots: 0,
    games: [],
    health: {},
    playoffs: { series: [], championTeamId: null, userFinish: null },
    emphasisOverride: null,
    ...overrides,
  };
}

test('saves, loads, lists, activates, and deletes rewrite runs', async () => {
  resetIndexedDb();
  const { first, second } = openTestDatabasePair('rewrite-runs');
  try {
    const repository = createRewriteRepository(first);
    const other = createRewriteRepository(second);
    expect(await repository.loadRun('rewrite-run-1')).toBeNull();
    expect(await repository.loadActiveRunId()).toBeNull();

    const older = minimalState();
    const newer = minimalState({
      runId: 'rewrite-run-2',
      updatedAtIso: '2026-01-02T00:00:00.000Z',
      completedRegularSlots: 3,
    });
    await repository.saveRun(older);
    await other.saveRun(newer);
    expect(await repository.loadRun('rewrite-run-1')).toEqual(older);
    expect(await other.loadRun('rewrite-run-2')).toEqual(newer);
    expect((await repository.listRuns()).map((state) => state.runId)).toEqual([
      'rewrite-run-2',
      'rewrite-run-1',
    ]);

    await repository.setActiveRunId('rewrite-run-2');
    expect(await other.loadActiveRunId()).toBe('rewrite-run-2');
    await repository.deleteRun('rewrite-run-2');
    expect(await repository.loadRun('rewrite-run-2')).toBeNull();
    expect(await repository.loadActiveRunId()).toBeNull();
    expect((await repository.listRuns()).map((state) => state.runId)).toEqual(['rewrite-run-1']);

    await repository.setActiveRunId('rewrite-run-1');
    await repository.setActiveRunId(null);
    expect(await repository.loadActiveRunId()).toBeNull();
    expect(await repository.loadRun('rewrite-run-1')).toEqual(older);
  } finally {
    first.close();
    second.close();
  }
});

test('validates rewrite saves on read and rejects invalid writes', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('rewrite-corrupt'));
  try {
    const repository = createRewriteRepository(db);
    const state = minimalState();
    await repository.saveRun(state);

    await db.rewriteRuns.put({
      saveSchemaVersion: 99,
      runId: state.runId,
      updatedAtIso: state.updatedAtIso,
      state,
    } as unknown as StoredRewriteRun);
    const unsupported = await repository.loadRun(state.runId).catch((error: unknown) => error);
    expect(unsupported).toBeInstanceOf(SaveLoadError);
    expect((unsupported as SaveLoadError).kind).toBe('unsupported');

    await db.rewriteRuns.put({
      saveSchemaVersion: 1,
      runId: state.runId,
      updatedAtIso: state.updatedAtIso,
      state: { ...state, identityFit: 101 },
    });
    const corrupt = await repository.loadRun(state.runId).catch((error: unknown) => error);
    expect(corrupt).toBeInstanceOf(SaveLoadError);
    expect((corrupt as SaveLoadError).kind).toBe('corrupt');

    await expect(repository.saveRun({ ...state, identityFit: 101 })).rejects.toThrow();
    // The corrupt stored row is untouched by the rejected write.
    expect(await db.rewriteRuns.count()).toBe(1);
  } finally {
    db.close();
  }
});

test('version 33 keeps version-32 saves and adds rewrite tables', async () => {
  resetIndexedDb();
  const name = testDatabaseName('rewrite-v32-upgrade');
  const old = new Dexie(name);
  old.version(32).stores(HOOP_RUSH_DATABASE_STORES_V32);
  await old.open();
  expect(old.verno).toBe(32);
  await old.table('profileSelection').put({ id: 'selection', profileId: 'keep-me' });
  await old.table('fullCourtActive').put({
    recordId: 'active',
    runId: 'keep-run',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
  });
  old.close();

  const current = new HoopRushDatabase(name);
  await current.open();
  expect(current.verno).toBe(33);
  expect(await current.table('profileSelection').get('selection')).toEqual({
    id: 'selection',
    profileId: 'keep-me',
  });
  expect(await current.table('fullCourtActive').get('active')).toMatchObject({
    runId: 'keep-run',
  });
  expect(current.tables.map((table) => table.name)).toContain('rewriteRuns');
  expect(current.tables.map((table) => table.name)).toContain('rewriteActive');
  expect(await current.rewriteRuns.count()).toBe(0);
  current.close();
});

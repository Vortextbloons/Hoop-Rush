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
import { createRewriteRepository, type RewriteRunSummaryHint } from './rewrite.ts';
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

test('stores a validated summary with the run and the active pointer atomically', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('rewrite-summary'));
  try {
    const repository = createRewriteRepository(db);
    const state = minimalState({
      status: 'completed',
      completedRegularSlots: 82,
      completedAtIso: '2026-01-03T00:00:00.000Z',
      updatedAtIso: '2026-01-03T00:00:00.000Z',
      playoffs: { series: [], championTeamId: 'chi', userFinish: 'champion' },
    });
    await repository.activateNewRun(state, {
      userTeamId: 'chi',
      regularWins: 72,
      regularLosses: 10,
      grade: 'rewrote',
      directiveMet: true,
      revisionist: false,
    });

    const summary = await repository.loadActiveSummary();
    expect(summary).toMatchObject({
      runId: state.runId,
      scenarioId: '1995-96-bulls',
      status: 'completed',
      completedRegularSlots: 82,
      systemId: 'triangle',
      userTeamId: 'chi',
      regularWins: 72,
      regularLosses: 10,
      playoffFinish: 'champion',
      champion: true,
      grade: 'rewrote',
    });
    expect((await repository.listRunSummaries())[0]).toEqual(summary ?? undefined);
    expect((await repository.listRunSummaries()).map((entry) => entry.runId)).toEqual([
      state.runId,
    ]);

    // A later save of the pointed run refreshes the pointer summary too.
    const advanced = {
      ...state,
      status: 'active' as const,
      completedAtIso: null,
      updatedAtIso: '2026-01-04T00:00:00.000Z',
      completedRegularSlots: 5,
      playoffs: { series: [], championTeamId: null, userFinish: null },
    };
    await repository.saveRun(advanced, { userTeamId: 'chi', regularWins: 4, regularLosses: 1 });
    expect(await repository.loadActiveSummary()).toMatchObject({
      status: 'active',
      completedRegularSlots: 5,
      regularWins: 4,
      grade: null,
    });

    await repository.deleteRun(state.runId);
    expect(await repository.loadActiveSummary()).toBeNull();
    expect(await repository.loadActiveRunId()).toBeNull();
  } finally {
    db.close();
  }
});

test('legacy rows without summaries derive a summary on read and still load', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('rewrite-legacy-summary'));
  try {
    const repository = createRewriteRepository(db);
    const state = minimalState({ completedRegularSlots: 3 });
    // Simulate a v33 row written before summaries existed.
    await db.rewriteRuns.put({
      saveSchemaVersion: 1,
      runId: state.runId,
      updatedAtIso: state.updatedAtIso,
      state,
    });
    await db.rewriteActive.put({
      saveSchemaVersion: 1,
      recordId: 'active',
      runId: state.runId,
    });

    expect(await repository.loadRun(state.runId)).toEqual(state);
    expect(await repository.loadActiveSummary()).toMatchObject({
      runId: state.runId,
      status: 'active',
      completedRegularSlots: 3,
      userTeamId: null,
      regularWins: null,
      grade: null,
    });
    expect(
      (await repository.listRunSummaries()).map((entry) => entry.completedRegularSlots),
    ).toEqual([3]);
    // Pointing at a legacy run copies its derived summary into the pointer.
    await repository.setActiveRunId(state.runId);
    expect(await repository.loadActiveSummary()).toMatchObject({ runId: state.runId });

    // A scenario-aware hint projects the missing facts in the same read pass
    // without writing anything back to the stored rows.
    const projected = await repository.listRunSummaries((current) => ({
      userTeamId: 'chi',
      regularWins: current.completedRegularSlots,
      regularLosses: 0,
    }));
    expect(projected).toMatchObject([{ userTeamId: 'chi', regularWins: 3, regularLosses: 0 }]);
    expect((await db.rewriteRuns.get(state.runId))?.summary).toBeUndefined();
  } finally {
    db.close();
  }
});

test('rejects a stored summary that drifts from its run state', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('rewrite-summary-drift'));
  try {
    const repository = createRewriteRepository(db);
    const state = minimalState();
    await repository.saveRun(state);
    const row = await db.rewriteRuns.get(state.runId);
    expect(row?.summary).toBeDefined();
    if (row === undefined || row.summary === undefined) {
      throw new Error('expected a stored rewrite summary');
    }
    await db.rewriteRuns.put({
      ...row,
      summary: { ...row.summary, completedRegularSlots: 9 },
    });
    const error = await repository.listRunSummaries().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(SaveLoadError);
    expect((error as SaveLoadError).kind).toBe('corrupt');
  } finally {
    db.close();
  }
});

test('activateExistingRun returns the freshest state and never resurrects a deleted run', async () => {
  resetIndexedDb();
  const { first, second } = openTestDatabasePair('rewrite-activate-existing');
  try {
    const repository = createRewriteRepository(first);
    const other = createRewriteRepository(second);
    await repository.saveRun(minimalState());

    // A newer save from another writer wins over any stale cached copy.
    const advanced = minimalState({
      updatedAtIso: '2026-01-05T00:00:00.000Z',
      completedRegularSlots: 5,
    });
    await other.saveRun(advanced, { userTeamId: 'chi', regularWins: 4, regularLosses: 1 });
    expect(await repository.activateExistingRun('rewrite-run-1')).toEqual(advanced);
    expect(await repository.loadActiveRunId()).toBe('rewrite-run-1');
    expect(await repository.loadActiveSummary()).toMatchObject({
      completedRegularSlots: 5,
      regularWins: 4,
    });

    await repository.deleteRun('rewrite-run-1');
    expect(await repository.activateExistingRun('rewrite-run-1')).toBeNull();
    expect(await repository.loadRun('rewrite-run-1')).toBeNull();
    expect(await repository.loadActiveRunId()).toBeNull();
    expect(await first.rewriteRuns.count()).toBe(0);
  } finally {
    first.close();
    second.close();
  }
});

test('activateExistingRun on a legacy row writes only the pointer', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('rewrite-activate-legacy'));
  try {
    const repository = createRewriteRepository(db);
    const state = minimalState({ completedRegularSlots: 3 });
    await db.rewriteRuns.put({
      saveSchemaVersion: 1,
      runId: state.runId,
      updatedAtIso: state.updatedAtIso,
      state,
    });

    expect(await repository.activateExistingRun(state.runId)).toEqual(state);
    expect(await repository.loadActiveSummary()).toMatchObject({
      runId: state.runId,
      completedRegularSlots: 3,
    });
    // The stored run row itself is untouched: no summary is written back.
    expect((await db.rewriteRuns.get(state.runId))?.summary).toBeUndefined();
    expect(await repository.activateExistingRun('never-saved')).toBeNull();
    expect(await repository.loadActiveRunId()).toBe(state.runId);
  } finally {
    db.close();
  }
});

test('listRunSummaries projects legacy grades and records and preserves stored summaries', async () => {
  resetIndexedDb();
  const db = new HoopRushDatabase(testDatabaseName('rewrite-list-projection'));
  try {
    const repository = createRewriteRepository(db);
    const playoffs = { series: [], championTeamId: 'chi', userFinish: 'champion' as const };
    const legacy = minimalState({
      runId: 'legacy-run',
      status: 'completed',
      completedRegularSlots: 82,
      completedAtIso: '2026-01-02T00:00:00.000Z',
      updatedAtIso: '2026-01-02T00:00:00.000Z',
      playoffs,
    });
    // v33 row written before summaries existed.
    await db.rewriteRuns.put({
      saveSchemaVersion: 1,
      runId: legacy.runId,
      updatedAtIso: legacy.updatedAtIso,
      state: legacy,
    });
    const stored = minimalState({
      runId: 'stored-run',
      status: 'completed',
      completedRegularSlots: 82,
      completedAtIso: '2026-01-03T00:00:00.000Z',
      updatedAtIso: '2026-01-03T00:00:00.000Z',
      playoffs,
    });
    await repository.saveRun(stored, {
      userTeamId: 'chi',
      regularWins: 72,
      regularLosses: 10,
      grade: 'rewrote',
      directiveMet: true,
      revisionist: false,
    });

    const hintFor = (): RewriteRunSummaryHint => ({
      userTeamId: 'chi',
      regularWins: 70,
      regularLosses: 12,
      grade: 'matched',
      directiveMet: false,
      revisionist: true,
    });
    const summaries = await repository.listRunSummaries(hintFor);
    // Newest first. The stored summary is preserved exactly; the legacy run
    // projects its grade/record from the hint instead of staying null.
    expect(summaries[0]).toMatchObject({
      runId: 'stored-run',
      grade: 'rewrote',
      regularWins: 72,
      revisionist: false,
    });
    expect(summaries[1]).toMatchObject({
      runId: 'legacy-run',
      grade: 'matched',
      regularWins: 70,
      regularLosses: 12,
      revisionist: true,
      champion: true,
      playoffFinish: 'champion',
    });
    // Projection is read-only.
    expect((await db.rewriteRuns.get('legacy-run'))?.summary).toBeUndefined();
    expect((await db.rewriteRuns.get('stored-run'))?.summary).toMatchObject({
      grade: 'rewrote',
      regularWins: 72,
    });
    const plain = await repository.listRunSummaries();
    expect(plain[1]).toMatchObject({
      runId: 'legacy-run',
      grade: null,
      regularWins: null,
      userTeamId: null,
    });
  } finally {
    db.close();
  }
});

test('version 34 keeps version-32 saves and adds rewrite tables', async () => {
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
  // Opening at the current version passes through the v33 rewrite tables and
  // the v34 league-table drop without touching older saves or profiles.
  expect(current.verno).toBe(34);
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

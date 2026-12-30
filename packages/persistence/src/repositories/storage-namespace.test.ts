import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'bun:test';
import {
  HOOP_RUSH_DATABASE_NAME,
  HOOP_RUSH_DATABASE_STORES,
  HOOP_RUSH_DATABASE_STORES_V15,
  HOOP_RUSH_DATABASE_STORES_V24,
  HOOP_RUSH_DATABASE_STORES_V25,
  HOOP_RUSH_DATABASE_STORES_V33,
  HOOP_RUSH_DATABASE_STORES_V34,
  HoopRushDatabase,
} from './dexie.ts';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../testing/repo-test-support.ts';

const LEGACY_DATABASE_NAME = 'hoop-rush-saves';
const HOOP_LEGACY_V30_STORES: Record<string, string> = {
  hoopLegacyUniverses: 'universeId',
  hoopLegacyGameFacts: '[universeId+fixtureId], universeId, [universeId+scheduleOrder]',
  hoopLegacyCommands: 'commandId, universeId',
  hoopLegacyDrafts: '[universeId+draftId], universeId',
  hoopLegacySeasons: 'universeId',
  hoopLegacyPlayoffGames: '[universeId+gameId], universeId, [universeId+seasonKey]',
  hoopLegacySeasonSummaries: '[universeId+seasonKey], universeId',
  hoopLegacySeasonEditions: '[universeId+seasonKey], universeId',
  hoopLegacyUniverseLibrary: 'universeId, updatedAtIso',
};
const HOOP_LEGACY_V30_ROWS: Record<string, Record<string, unknown>> = {
  hoopLegacyUniverses: { universeId: 'legacy-universe' },
  hoopLegacyGameFacts: { universeId: 'legacy-universe', fixtureId: 'fixture-1' },
  hoopLegacyCommands: { commandId: 'legacy-command', universeId: 'legacy-universe' },
  hoopLegacyDrafts: { universeId: 'legacy-universe', draftId: 'draft-1' },
  hoopLegacySeasons: { universeId: 'legacy-universe' },
  hoopLegacyPlayoffGames: { universeId: 'legacy-universe', gameId: 'game-1' },
  hoopLegacySeasonSummaries: { universeId: 'legacy-universe', seasonKey: '2026' },
  hoopLegacySeasonEditions: { universeId: 'legacy-universe', seasonKey: '2026' },
  hoopLegacyUniverseLibrary: { universeId: 'legacy-universe' },
};

const PROFILE_TABLES = new Set([
  'profiles',
  'archivedProfiles',
  'profileBindings',
  'profileGames',
  'profileSelection',
]);

afterEach(restoreIndexedDb);

async function expectModeTablesEmpty(db: HoopRushDatabase): Promise<void> {
  for (const table of db.tables) {
    if (PROFILE_TABLES.has(table.name)) continue;
    expect([table.name, await table.count()]).toEqual([table.name, 0]);
  }
}

describe('storage namespace', () => {
  it('opens the current namespace at version 36 with every store', async () => {
    resetIndexedDb();
    const db = new HoopRushDatabase(testDatabaseName('namespace-new'));
    await db.open();
    expect(HOOP_RUSH_DATABASE_NAME).toBe('hoop-rush-saves-v3');
    expect(db.name).not.toBe(LEGACY_DATABASE_NAME);
    expect(db.verno).toBe(36);
    const tableNames = db.tables.map((table) => table.name).sort();
    expect(tableNames).toEqual(Object.keys(HOOP_RUSH_DATABASE_STORES).sort());
    expect(tableNames).toContain('hotSeatActive');
    expect(tableNames).toContain('hotSeatRuns');
    expect(tableNames).toContain('hotSeatSlotSummaries');
    expect(tableNames).toContain('hotSeatScenarioRecords');
    expect(tableNames).not.toContain('fullCourtActive');
    expect(tableNames).not.toContain('rewriteActive');
    expect(tableNames).not.toContain('fullCourtWatchedReplays');
    db.close();
  });

  it('clears old game-mode saves in a version-15 database and keeps profiles', async () => {
    resetIndexedDb();
    const name = testDatabaseName('v15-upgrade');
    const old = new Dexie(name);
    old.version(15).stores(HOOP_RUSH_DATABASE_STORES_V15);
    await old.open();
    await old.table('profileSelection').put({ id: 'selection', profileId: 'v15-profile' });
    await old.table('profiles').put({ id: 'v15-profile', displayName: 'V15 Profile' });
    await old.table('completed').put({ recordId: 'v15-run' });
    await old.table('capRushActive').put({ recordId: 'cap-rush-draft', saveSchemaVersion: 3 });
    old.close();

    const current = new HoopRushDatabase(name);
    await current.open();
    expect(current.verno).toBe(36);
    expect(await current.table('profileSelection').get('selection')).toEqual({
      id: 'selection',
      profileId: 'v15-profile',
    });
    expect(await current.table('profiles').get('v15-profile')).toEqual({
      id: 'v15-profile',
      displayName: 'V15 Profile',
    });
    await expectModeTablesEmpty(current);
    current.close();
  });

  it('drops version-24 mode tables while preserving profiles and removing watched replays', async () => {
    resetIndexedDb();
    const name = testDatabaseName('v24-upgrade');
    const stores = {
      ...HOOP_RUSH_DATABASE_STORES_V24,
      fullCourtWatchedReplays: 'runId',
    };
    const old = new Dexie(name);
    old.version(24).stores(stores);
    await old.open();
    const modeRows: Record<string, unknown> = {
      active: { recordId: 'active' },
      activeGames: { runId: 'run', gameNumber: 1 },
      completed: { recordId: 'run' },
      history: { recordId: 'run' },
      classicDrafts: { recordId: 'classic-draft' },
      fixedFiveActive: { roomId: 'room' },
      havocActiveRuns: { recordId: 'active' },
      capRushActive: { recordId: 'cap-rush-draft' },
      capRushLeagueResults: { runId: 'run', gameId: 'crl-01' },
      fullCourtDrafts: { runId: 'run' },
      fullCourtSeasonCheckpoints: { runId: 'run' },
      fullCourtPlayoffs: { runId: 'run' },
      fullCourtHistory: { runId: 'run' },
      fullCourtWatchedReplays: { runId: 'run' },
    };
    for (const [table, row] of Object.entries(modeRows)) {
      await old.table(table).put(row);
    }
    await old.table('profiles').put({ id: 'v24-profile', displayName: 'V24 Profile' });
    await old.table('archivedProfiles').put({ id: 'archived-profile', displayName: 'Archived' });
    await old.table('profileBindings').put({ id: 'binding', profileId: 'v24-profile' });
    await old.table('profileGames').put({ id: 'game', profileId: 'v24-profile' });
    await old.table('profileSelection').put({ id: 'selection', profileId: 'v24-profile' });
    old.close();

    const current = new HoopRushDatabase(name);
    await current.open();
    expect(current.verno).toBe(36);
    expect(await current.table('profiles').get('v24-profile')).toEqual({
      id: 'v24-profile',
      displayName: 'V24 Profile',
    });
    expect(await current.table('archivedProfiles').get('archived-profile')).toBeDefined();
    expect(await current.table('profileBindings').get('binding')).toBeDefined();
    expect(await current.table('profileGames').get('game')).toBeDefined();
    expect(await current.table('profileSelection').get('selection')).toEqual({
      id: 'selection',
      profileId: 'v24-profile',
    });
    await expectModeTablesEmpty(current);
    const tableNames = current.tables.map((table) => table.name);
    expect(tableNames).not.toContain('fullCourtWatchedReplays');
    expect(tableNames).not.toContain('fullCourtDrafts');
    expect(tableNames).not.toContain('fullCourtActive');
    current.close();
  });

  it('drops only the duplicated Cap Rush league tables at version 34 and keeps profiles and runs', async () => {
    resetIndexedDb();
    const name = testDatabaseName('v33-upgrade');
    const old = new Dexie(name);
    old.version(33).stores(HOOP_RUSH_DATABASE_STORES_V33);
    await old.open();
    await old.table('profiles').put({ id: 'v33-profile', displayName: 'V33 Profile' });
    await old.table('profileGames').put({ id: 'v33-game', profileId: 'v33-profile' });
    await old
      .table('capRushLeagueGames')
      .put({ runId: 'run', gameId: 'crl-01', game: { gameId: 'crl-01' } });
    await old.table('capRushLeagueResults').put({ runId: 'run', gameId: 'crl-01' });
    await old.table('capRushLeagueAggregates').put({ runId: 'run' });
    old.close();

    const current = new HoopRushDatabase(name);
    await current.open();
    expect(current.verno).toBe(36);
    const tableNames = current.tables.map((table) => table.name);
    expect(tableNames).not.toContain('capRushLeagueResults');
    expect(tableNames).not.toContain('capRushLeagueAggregates');
    expect(await current.table('profiles').get('v33-profile')).toEqual({
      id: 'v33-profile',
      displayName: 'V33 Profile',
    });
    expect(await current.table('profileGames').get('v33-game')).toBeDefined();
    expect(await current.capRushLeagueGames.count()).toBe(1);
    current.close();
  });

  it('physically drops the retired Hoop Legacy stores on the v30-to-current upgrade', async () => {
    resetIndexedDb();
    const name = testDatabaseName('v30-hoop-legacy-upgrade');
    const old = new Dexie(name);
    old.version(30).stores({ ...HOOP_RUSH_DATABASE_STORES_V25, ...HOOP_LEGACY_V30_STORES });
    await old.open();
    for (const tableName of Object.keys(HOOP_LEGACY_V30_STORES)) {
      expect(old.tables.map((table) => table.name)).toContain(tableName);
      await old.table(tableName).put(HOOP_LEGACY_V30_ROWS[tableName]);
    }
    await old.table('profiles').put({ id: 'v30-profile', displayName: 'V30 Profile' });
    await old.table('profileSelection').put({ id: 'selection', profileId: 'v30-profile' });
    await old.table('havocActiveRuns').put({ recordId: 'active', runId: 'supported-run' });
    await old.table('fullCourtDrafts').put({ runId: 'full-court-run' });
    await old.table('fullCourtSeasonCheckpoints').put({ runId: 'full-court-run' });
    old.close();

    const current = new HoopRushDatabase(name);
    await current.open();
    expect(current.verno).toBe(36);
    const declaredNames = current.tables.map((table) => table.name);
    const underlyingStoreNames = current.backendDB().objectStoreNames;
    expect(underlyingStoreNames.contains('profiles')).toBe(true);
    expect(underlyingStoreNames.contains('havocActiveRuns')).toBe(true);
    for (const tableName of Object.keys(HOOP_LEGACY_V30_STORES)) {
      expect(declaredNames).not.toContain(tableName);
      expect(underlyingStoreNames.contains(tableName)).toBe(false);
    }
    expect(await current.table('profiles').get('v30-profile')).toEqual({
      id: 'v30-profile',
      displayName: 'V30 Profile',
    });
    expect(await current.table('profileSelection').get('selection')).toEqual({
      id: 'selection',
      profileId: 'v30-profile',
    });
    expect(await current.table('havocActiveRuns').get('active')).toEqual({
      recordId: 'active',
      runId: 'supported-run',
    });
    expect(underlyingStoreNames.contains('fullCourtDrafts')).toBe(false);
    expect(underlyingStoreNames.contains('fullCourtSeasonCheckpoints')).toBe(false);
    current.close();
  });

  it('drops retired Full Court/Rewrite stores and resets Hot Seat at version 36 while preserving profiles and other saves', async () => {
    resetIndexedDb();
    const name = testDatabaseName('v34-to-v36-upgrade');
    const old = new Dexie(name);
    old.version(34).stores(HOOP_RUSH_DATABASE_STORES_V34);
    await old.open();
    await old.table('profileSelection').put({ id: 'selection', profileId: 'keep-profile' });
    await old.table('rewriteActive').put({ recordId: 'active', runId: 'drop-rewrite' });
    await old.table('fullCourtActive').put({ recordId: 'active', runId: 'drop-full-court' });
    await old.table('capRushActive').put({ recordId: 'active', runId: 'keep-cap-rush' });
    await old.table('classicDrafts').put({ recordId: 'classic-draft', marker: 'keep-classic' });
    await old.table('havocActiveRuns').put({ recordId: 'active', runId: 'keep-havoc' });
    old.close();

    const current = new HoopRushDatabase(name);
    await current.open();
    expect(current.verno).toBe(36);
    const declaredNames = current.tables.map((table) => table.name);
    const underlyingStoreNames = current.backendDB().objectStoreNames;
    expect(underlyingStoreNames.contains('profiles')).toBe(true);
    expect(underlyingStoreNames.contains('capRushActive')).toBe(true);
    expect(underlyingStoreNames.contains('fullCourtActive')).toBe(false);
    expect(underlyingStoreNames.contains('rewriteActive')).toBe(false);
    expect(declaredNames).not.toContain('fullCourtActive');
    expect(declaredNames).not.toContain('rewriteActive');
    expect(await current.table('profileSelection').get('selection')).toEqual({
      id: 'selection',
      profileId: 'keep-profile',
    });
    expect(await current.table('capRushActive').get('active')).toMatchObject({
      runId: 'keep-cap-rush',
    });
    expect(await current.table('classicDrafts').get('classic-draft')).toMatchObject({
      marker: 'keep-classic',
    });
    expect(await current.table('havocActiveRuns').get('active')).toMatchObject({
      runId: 'keep-havoc',
    });
    expect(await current.hotSeatActive.count()).toBe(0);
    expect(await current.hotSeatRuns.count()).toBe(0);
    expect(await current.hotSeatSlotSummaries.count()).toBe(0);
    expect(await current.hotSeatScenarioRecords.count()).toBe(0);
    current.close();
  });

  it('reopens current saves without resetting records', async () => {
    resetIndexedDb();
    const name = testDatabaseName('current-reopen');
    const db = new HoopRushDatabase(name);
    await db.open();
    await db.table('profileSelection').put({ id: 'selection', profileId: 'current' });
    await db.table('capRushActive').put({
      recordId: 'active',
      runId: 'current-run',
      updatedAtIso: '2026-11-01T00:00:00.000Z',
    });
    db.close();
    const reopened = new HoopRushDatabase(name);
    await reopened.open();
    expect(await reopened.table('profileSelection').get('selection')).toEqual({
      id: 'selection',
      profileId: 'current',
    });
    expect(await reopened.table('capRushActive').get('active')).toEqual({
      recordId: 'active',
      runId: 'current-run',
      updatedAtIso: '2026-11-01T00:00:00.000Z',
    });
    reopened.close();
  });

  it('resets every older database version and can save multiplayer checkpoints afterward', async () => {
    for (let version = 1; version < 15; version++) {
      resetIndexedDb();
      const name = testDatabaseName(`unsupported-${String(version)}`);
      const old = new Dexie(name);
      old.version(version).stores({ completed: 'recordId', profileSelection: 'id' });
      await old.table('completed').put({ recordId: 'old-save' });
      await old.table('profileSelection').put({ id: 'selection', profileId: 'old-profile' });
      old.close();
      const current = new HoopRushDatabase(name);
      await current.open();
      expect(current.verno).toBe(36);
      for (const table of current.tables) expect(await table.count()).toBe(0);
      await current.table('capRushMultiplayerActive').put({ roomId: 'new-room' });
      current.close();
      const reopened = new HoopRushDatabase(name);
      await reopened.open();
      expect(await reopened.table('completed').count()).toBe(0);
      expect(await reopened.table('capRushMultiplayerActive').get('new-room')).toEqual({
        roomId: 'new-room',
      });
      reopened.close();
    }
  });

  it('leaves the legacy database untouched and unread', async () => {
    resetIndexedDb();
    const legacy = new Dexie(LEGACY_DATABASE_NAME);
    legacy.version(24).stores({
      completed: 'recordId',
      history: 'recordId, completedAtIso',
    });
    await legacy.open();
    await legacy.table('completed').put({
      recordId: 'legacy-run',
      saveSchemaVersion: 1,
      run: { runId: 'legacy-run' },
      updatedAtIso: '2026-01-01T00:00:00.000Z',
    });
    await legacy.table('history').put({
      recordId: 'legacy-run',
      runId: 'legacy-run',
      completedAtIso: '2026-01-01T00:00:00.000Z',
    });
    legacy.close();

    const db = new HoopRushDatabase(testDatabaseName('namespace-isolation'));
    await db.open();
    expect(await db.completed.count()).toBe(0);
    expect(await db.history.count()).toBe(0);
    db.close();

    const reopened = new Dexie(LEGACY_DATABASE_NAME);
    reopened.version(24).stores({
      completed: 'recordId',
      history: 'recordId, completedAtIso',
    });
    await reopened.open();
    expect(await reopened.table('completed').count()).toBe(1);
    expect(await reopened.table('history').count()).toBe(1);
    reopened.close();
  });
});

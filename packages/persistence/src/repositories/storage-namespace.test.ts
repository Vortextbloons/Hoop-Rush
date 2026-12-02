import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'bun:test';
import {
  HOOP_RUSH_DATABASE_NAME,
  HOOP_RUSH_DATABASE_STORES,
  HOOP_RUSH_DATABASE_STORES_V15,
  HOOP_RUSH_DATABASE_STORES_V24,
  HOOP_RUSH_DATABASE_STORES_V25,
  HOOP_RUSH_DATABASE_STORES_V29,
  HoopRushDatabase,
} from './dexie.ts';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../testing/repo-test-support.ts';

const LEGACY_DATABASE_NAME = 'hoop-rush-saves';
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
  it('opens the current namespace at version 31 with every store', async () => {
    resetIndexedDb();
    const db = new HoopRushDatabase(testDatabaseName('namespace-new'));
    await db.open();
    expect(HOOP_RUSH_DATABASE_NAME).toBe('hoop-rush-saves-v2');
    expect(db.name).not.toBe(LEGACY_DATABASE_NAME);
    expect(db.verno).toBe(31);
    const tableNames = db.tables.map((table) => table.name).sort();
    expect(tableNames).toEqual(Object.keys(HOOP_RUSH_DATABASE_STORES).sort());
    expect(tableNames).toContain('fullCourtActive');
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
    expect(current.verno).toBe(31);
    expect(await current.table('profileSelection').get('selection')).toEqual({
      id: 'selection',
      profileId: 'v15-profile',
    });
    expect(await current.table('profiles').get('v15-profile')).toEqual({
      id: 'v15-profile',
      displayName: 'V15 Profile',
    });
    await expectModeTablesEmpty(current);
    expect(await current.fullCourtActive.count()).toBe(0);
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
      draftDuelActive: { roomId: 'room' },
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
    expect(current.verno).toBe(31);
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
    expect(current.tables.map((table) => table.name)).not.toContain('fullCourtWatchedReplays');
    expect(await current.fullCourtActive.count()).toBe(0);
    current.close();
  });

  it('reopens current saves without resetting records', async () => {
    resetIndexedDb();
    const name = testDatabaseName('current-reopen');
    const db = new HoopRushDatabase(name);
    await db.open();
    await db.table('profileSelection').put({ id: 'selection', profileId: 'current' });
    await db.table('fullCourtActive').put({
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
    expect(await reopened.table('fullCourtActive').get('active')).toEqual({
      recordId: 'active',
      runId: 'current-run',
      updatedAtIso: '2026-11-01T00:00:00.000Z',
    });
    reopened.close();
  });

  it('adds Legacy stores through version 30 without changing existing saves or profiles', async () => {
    resetIndexedDb();
    const name = testDatabaseName('v25-upgrade');
    const old = new Dexie(name);
    old.version(25).stores(HOOP_RUSH_DATABASE_STORES_V25);
    await old.open();
    await old.table('profileSelection').put({ id: 'selection', profileId: 'v25-profile' });
    await old.table('capRushActive').put({ recordId: 'cap-rush-draft', saveSchemaVersion: 5 });
    old.close();

    const current = new HoopRushDatabase(name);
    await current.open();
    expect(current.verno).toBe(31);
    expect(await current.table('profileSelection').get('selection')).toEqual({
      id: 'selection',
      profileId: 'v25-profile',
    });
    expect(await current.table('capRushActive').get('cap-rush-draft')).toEqual({
      recordId: 'cap-rush-draft',
      saveSchemaVersion: 5,
    });
    expect(await current.hoopLegacyUniverses.count()).toBe(0);
    current.close();
  });

  it('adds the universe library at version 30 without changing version-29 saves', async () => {
    resetIndexedDb();
    const name = testDatabaseName('v29-upgrade');
    const old = new Dexie(name);
    old.version(29).stores(HOOP_RUSH_DATABASE_STORES_V29);
    await old.open();
    await old.table('hoopLegacyUniverses').put({
      saveSchemaVersion: 4,
      universeId: 'v29-universe',
      universe: { universeId: 'v29-universe', seasonKey: '2025-26' },
    });
    await old.table('profileSelection').put({ id: 'selection', profileId: 'v29-profile' });
    old.close();

    const current = new HoopRushDatabase(name);
    await current.open();
    expect(current.verno).toBe(31);
    expect(await current.table('hoopLegacyUniverses').get('v29-universe')).toEqual({
      saveSchemaVersion: 4,
      universeId: 'v29-universe',
      universe: { universeId: 'v29-universe', seasonKey: '2025-26' },
    });
    expect(await current.table('profileSelection').get('selection')).toEqual({
      id: 'selection',
      profileId: 'v29-profile',
    });
    expect(await current.hoopLegacyUniverseLibrary.count()).toBe(0);
    current.close();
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
      expect(current.verno).toBe(31);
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

import { afterEach, expect, test, vi } from 'bun:test';
import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION,
  hoopLegacyBundleCommandSchema,
  hoopLegacyCommitDigest,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonBatchReceiptSchema,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacyUniverseBundleSchema,
  hoopLegacyUniverseLibraryMetadataSchema,
  idSchema,
  type HoopLegacyUniverseBundle,
} from '@hoop-rush/data-contracts';
import { restoreIndexedDb, testDatabaseName } from '../testing/repo-test-support.ts';
import {
  LIBRARY_FIXTURE_NEXT_SEASON,
  LIBRARY_FIXTURE_SEASON,
  makeLibraryBundle,
  makeLibraryGameFacts,
  makeLibraryUniverse,
} from '../testing/hoop-legacy-library-fixtures.ts';
import { hoopLegacyCommandRowSchema } from '../schemas/hoop-legacy-record.ts';
import { HoopRushDatabase } from './dexie.ts';
import { createHoopLegacyLibraryRepository } from './hoop-legacy-library.ts';
import { createHoopLegacyUniverseRepository } from './hoop-legacy-universe.ts';

afterEach(() => {
  vi.restoreAllMocks();
  restoreIndexedDb();
});

async function openRepositories(label: string) {
  const db = new HoopRushDatabase(testDatabaseName(label));
  await db.open();
  return {
    db,
    library: createHoopLegacyLibraryRepository(db),
    universe: createHoopLegacyUniverseRepository(db),
  };
}

test('lists named independent universes and archives or resumes only their label', async () => {
  const { db, library, universe } = await openRepositories('legacy-library-list');
  try {
    await universe.create(makeLibraryUniverse({ universeId: 'legacy-library-a' }));
    await universe.create(
      makeLibraryUniverse({
        universeId: 'legacy-library-b',
        seasonKey: LIBRARY_FIXTURE_NEXT_SEASON,
      }),
    );
    const initial = await library.list();
    expect(initial).toHaveLength(2);
    expect(initial.find((entry) => entry.universeId === 'legacy-library-a')).toMatchObject({
      name: `Hoop Legacy ${LIBRARY_FIXTURE_SEASON}`,
      archived: false,
      startingEraId: null,
      seasonKey: LIBRARY_FIXTURE_SEASON,
      seasonNumber: 1,
      careerStatus: null,
    });

    await library.saveMetadata(
      hoopLegacyUniverseLibraryMetadataSchema.parse({
        universeId: 'legacy-library-a',
        name: 'Dynasty A',
        archived: false,
        updatedAtIso: '2026-11-28T17:00:00.000Z',
      }),
    );
    const archived = await library.setArchived({
      universeId: 'legacy-library-a',
      archived: true,
      updatedAtIso: '2026-11-28T18:00:00.000Z',
    });
    expect(archived).toMatchObject({ name: 'Dynasty A', archived: true });
    const afterArchive = await library.list();
    expect(afterArchive.at(-1)).toMatchObject({
      universeId: 'legacy-library-a',
      name: 'Dynasty A',
      archived: true,
    });

    const resumed = await library.setArchived({
      universeId: 'legacy-library-a',
      archived: false,
      updatedAtIso: '2026-11-28T19:00:00.000Z',
    });
    expect(resumed).toMatchObject({ name: 'Dynasty A', archived: false });
    expect(await db.hoopLegacyUniverses.count()).toBe(2);
  } finally {
    db.close();
  }
});

test('exports and restores a completed-season history and its pending decision', async () => {
  const fixture = makeLibraryBundle('legacy-library-roundtrip');
  const source = await openRepositories('legacy-library-export');
  try {
    const seeded = await source.library.importBundle(fixture.bundle, '2026-11-28T16:30:00.000Z');
    expect(seeded.status).toBe('imported');
    if (seeded.status !== 'imported') throw new Error('expected imported bundle');
    expect(seeded.entry).toMatchObject({ name: 'Test Dynasty', archived: false });

    const exported = await source.library.exportBundle(
      fixture.currentUniverse.universeId,
      '2026-11-28T17:00:00.000Z',
    );
    if (exported === null) throw new Error('expected export');
    expect(exported).toMatchObject({
      name: fixture.bundle.name,
      exportedAtIso: '2026-11-28T17:00:00.000Z',
      universe: fixture.currentUniverse,
      season: fixture.currentSeason,
      drafts: fixture.bundle.drafts,
      seasonSummaries: [fixture.historicalSummary],
      seasonEditions: [fixture.historicalEdition],
      portraits: fixture.bundle.portraits,
    });
    expect(exported.commands).toEqual(
      [...fixture.bundle.commands].sort((left, right) =>
        left.commandId.localeCompare(right.commandId),
      ),
    );
    expect(exported.gameFacts).toHaveLength(fixture.historicalFacts.length + 1);
    const exportedHistoricalFacts = exported.gameFacts.filter(
      (facts) => facts.seasonKey === LIBRARY_FIXTURE_SEASON,
    );
    expect(exportedHistoricalFacts).toHaveLength(fixture.historicalFacts.length);
    for (const [index, facts] of exportedHistoricalFacts.entries()) {
      const original = fixture.historicalFacts[index];
      if (original === undefined) throw new Error('expected a historical game');
      expect(facts.health.home.players).toEqual({});
      expect(facts.health.away.players).toEqual({});
      expect(facts.injuries).toEqual(original.injuries);
      expect(facts.forfeitFranchiseIds).toEqual(original.forfeitFranchiseIds);
      expect(facts.playerStats).toEqual(original.playerStats);
      expect(facts.teamStats).toEqual(original.teamStats);
    }
    expect(
      exported.gameFacts.find((facts) => facts.seasonKey === fixture.currentUniverse.seasonKey)
        ?.health,
    ).toEqual(fixture.currentFacts.health);
    expect(exported.playoffGames).toHaveLength(1);
    expect(exported.playoffGames[0]?.health.home.players).toEqual({});
    expect(exported.playoffGames[0]?.health.away.players).toEqual({});
    expect(exported.playoffGames[0]?.playerStats).toEqual(
      fixture.historicalPlayoffGames[0]?.playerStats,
    );
    expect(String(exported.season?.pendingDecision?.decisionId)).toBe('decision-1');
    expect(exported.portraits.ids).toEqual(['portrait_000042']);

    const target = await openRepositories('legacy-library-restore');
    try {
      const restored = await target.library.importBundle(exported, '2026-11-28T17:05:00.000Z');
      expect(restored.status).toBe('imported');
      if (restored.status !== 'imported') throw new Error('expected restored bundle');
      expect(restored.entry).toMatchObject({
        universeId: fixture.currentUniverse.universeId,
        name: 'Test Dynasty',
        archived: false,
      });
      expect(await target.universe.open(fixture.currentUniverse.universeId)).toEqual(
        fixture.currentUniverse,
      );
      expect(await target.universe.openSeason(fixture.currentUniverse.universeId)).toEqual(
        fixture.currentSeason,
      );
      expect(
        await target.universe.listGameFacts(
          fixture.currentUniverse.universeId,
          0,
          50,
          LIBRARY_FIXTURE_SEASON,
        ),
      ).toEqual(exportedHistoricalFacts);
      expect(
        await target.universe.listGameFacts(
          fixture.currentUniverse.universeId,
          0,
          50,
          fixture.currentUniverse.seasonKey,
        ),
      ).toEqual([fixture.currentFacts]);
      expect(
        await target.universe.listPlayoffGames(
          fixture.currentUniverse.universeId,
          LIBRARY_FIXTURE_SEASON,
        ),
      ).toEqual(exported.playoffGames);
      expect(
        await target.universe.getSeasonSummary(
          fixture.currentUniverse.universeId,
          LIBRARY_FIXTURE_SEASON,
        ),
      ).toEqual(fixture.historicalSummary);
      expect(
        await target.universe.getSeasonEdition(
          fixture.currentUniverse.universeId,
          LIBRARY_FIXTURE_SEASON,
        ),
      ).toEqual(fixture.historicalEdition);
      expect(
        await target.universe.getDraft(fixture.currentUniverse.universeId, fixture.draft.draftId),
      ).toEqual(fixture.draft);
      expect(await target.universe.getOffseasonCommand('cmd-offseason-1')).toMatchObject({
        kind: 'offseason',
        receipt: { editionId: fixture.historicalEdition.editionId },
      });
      expect(await target.universe.getFixtureCommand('cmd-fixture-1')).toMatchObject({
        command: { facts: { fixtureId: fixture.currentFacts.fixtureId } },
      });
      expect((await target.library.list())[0]).toMatchObject({
        universeId: fixture.currentUniverse.universeId,
        name: 'Test Dynasty',
      });
    } finally {
      target.db.close();
    }
  } finally {
    source.db.close();
  }
});

test('keeps stored archived health while a portable backup drops only its player load', async () => {
  const fixture = makeLibraryBundle('legacy-library-archived-health');
  const { db, library, universe } = await openRepositories('legacy-library-archived-health');
  try {
    const imported = await library.importBundle(fixture.bundle, '2026-11-28T16:30:00.000Z');
    expect(imported.status).toBe('imported');
    expect(
      await universe.listGameFacts(
        fixture.currentUniverse.universeId,
        0,
        50,
        LIBRARY_FIXTURE_SEASON,
      ),
    ).toEqual([...fixture.historicalFacts]);

    const exported = await library.exportBundle(
      fixture.currentUniverse.universeId,
      '2026-11-28T17:00:00.000Z',
    );
    if (exported === null) throw new Error('expected export');
    const archived = exported.gameFacts.find((facts) => facts.seasonKey === LIBRARY_FIXTURE_SEASON);
    const current = exported.gameFacts.find(
      (facts) => facts.seasonKey === fixture.currentUniverse.seasonKey,
    );
    if (archived === undefined || current === undefined) throw new Error('expected both seasons');
    expect(archived.health.home.players).toEqual({});
    expect(archived.health.away.players).toEqual({});
    expect(current.health).toEqual(fixture.currentFacts.health);
    expect(exported.season).toEqual(fixture.currentSeason);
    expect(JSON.stringify(exported).length).toBeLessThan(JSON.stringify(fixture.bundle).length);
  } finally {
    db.close();
  }
});

test('rejects universe and command conflicts without changing stored saves', async () => {
  const fixture = makeLibraryBundle('legacy-library-conflict');
  const { db, library } = await openRepositories('legacy-library-conflict');
  try {
    await db.table('profileSelection').put({ id: 'selected', profileId: 'profile-1' });
    const first = await library.importBundle(fixture.bundle, '2026-11-28T16:30:00.000Z');
    expect(first.status).toBe('imported');

    const again = await library.importBundle(fixture.bundle, '2026-11-28T16:40:00.000Z');
    expect(again.status).toBe('conflict');
    if (again.status !== 'conflict') throw new Error('expected conflict');
    expect(again.code).toBe('universe-exists');
    expect(again.message).toContain('already exists');
    expect(again.conflictingIds).toEqual([fixture.currentUniverse.universeId]);
    expect(await db.hoopLegacyUniverses.count()).toBe(1);
    expect((await library.list())[0]).toMatchObject({ name: 'Test Dynasty' });
    expect(await db.table('profileSelection').get('selected')).toEqual({
      id: 'selected',
      profileId: 'profile-1',
    });

    const commandDb = await openRepositories('legacy-library-command-conflict');
    try {
      await commandDb.db.table('hoopLegacyCommands').put({
        saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
        commandId: 'cmd-fixture-1',
        universeId: 'other-universe',
      });
      const commandConflict = await commandDb.library.importBundle(
        fixture.bundle,
        '2026-11-28T16:40:00.000Z',
      );
      expect(commandConflict).toMatchObject({
        status: 'conflict',
        code: 'command-exists',
        conflictingIds: ['cmd-fixture-1'],
      });
      expect(await commandDb.db.hoopLegacyUniverses.count()).toBe(0);
    } finally {
      commandDb.db.close();
    }
  } finally {
    db.close();
  }
});

test('restores a backup after its universe is abandoned', async () => {
  const { bundle } = makeLibraryBundle('legacy-library-abandoned');
  const { db, library, universe } = await openRepositories('legacy-library-abandoned');
  try {
    const now = '2026-11-29T00:00:00.000Z';
    const imported = await library.importBundle(bundle, now);
    expect(imported.status).toBe('imported');
    await universe.delete(bundle.universe.universeId);
    expect(await library.list()).toEqual([]);
    expect(await library.importBundle(bundle, now)).toEqual(imported);
  } finally {
    db.close();
  }
});

test('rejects orphaned records instead of overwriting a partially present universe', async () => {
  const fixture = makeLibraryBundle('legacy-library-orphan');
  const { db, library } = await openRepositories('legacy-library-orphan');
  try {
    await db.table('hoopLegacyDrafts').put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
      universeId: fixture.currentUniverse.universeId,
      draftId: 'leftover-draft',
    });
    await db.table('hoopLegacyUniverseLibrary').put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
      universeId: fixture.currentUniverse.universeId,
      name: 'Leftover label',
      archived: true,
      updatedAtIso: '2026-11-28T16:00:00.000Z',
    });
    const result = await library.importBundle(fixture.bundle, '2026-11-28T16:30:00.000Z');
    expect(result).toMatchObject({
      status: 'conflict',
      code: 'orphan-records',
      conflictingIds: [fixture.currentUniverse.universeId],
    });
    expect(await db.hoopLegacyUniverses.count()).toBe(0);
    expect(await db.hoopLegacyDrafts.count()).toBe(1);
    expect(await db.hoopLegacyUniverseLibrary.count()).toBe(1);
  } finally {
    db.close();
  }
});

test('rolls back every row when a write fails during restoration', async () => {
  const fixture = makeLibraryBundle('legacy-library-rollback');
  const { db, library } = await openRepositories('legacy-library-rollback');
  try {
    const failure = new Error('test storage failure');
    vi.spyOn(db.hoopLegacyDrafts, 'bulkPut').mockImplementation(() => {
      throw failure;
    });
    await expect(library.importBundle(fixture.bundle, '2026-11-28T16:30:00.000Z')).rejects.toThrow(
      failure,
    );
    for (const table of [
      db.hoopLegacyUniverses,
      db.hoopLegacyUniverseLibrary,
      db.hoopLegacyDrafts,
      db.hoopLegacyGameFacts,
      db.hoopLegacyCommands,
      db.hoopLegacySeasons,
      db.hoopLegacyPlayoffGames,
      db.hoopLegacySeasonSummaries,
      db.hoopLegacySeasonEditions,
    ]) {
      expect([table.name, await table.count()]).toEqual([table.name, 0]);
    }
  } finally {
    db.close();
  }
});

test('rejects unsupported and malformed bundle documents before writing', async () => {
  const fixture = makeLibraryBundle('legacy-library-invalid');
  const { db, library } = await openRepositories('legacy-library-invalid');
  try {
    const unsupported = {
      ...fixture.bundle,
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
    } as unknown as HoopLegacyUniverseBundle;
    await expect(library.importBundle(unsupported, '2026-11-28T16:30:00.000Z')).rejects.toThrow();

    const brokenReference = {
      ...fixture.bundle,
      gameFacts: [...fixture.historicalFacts],
    };
    await expect(
      library.importBundle(brokenReference, '2026-11-28T16:30:00.000Z'),
    ).rejects.toThrow();

    expect(await db.hoopLegacyUniverses.count()).toBe(0);
    expect(await db.hoopLegacyGameFacts.count()).toBe(0);
    expect(await db.hoopLegacyUniverseLibrary.count()).toBe(0);
  } finally {
    db.close();
  }
});

test('lists each earlier V1 save with its own name or saved-id fallback', async () => {
  const { db, library, universe } = await openRepositories('legacy-library-unavailable-labels');
  try {
    await universe.create(makeLibraryUniverse({ universeId: 'legacy-current-universe' }));
    const oldRows = {
      'legacy-old-a': {
        saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 2,
        universeId: 'legacy-old-a',
        universe: {},
      },
      'legacy-old-b': {
        saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
        universeId: 'legacy-old-b',
        universe: {},
      },
      'legacy-old-c': {
        saveSchemaVersion: 1,
        universeId: 'legacy-old-c',
        universe: {},
      },
    } as const;
    for (const row of Object.values(oldRows)) {
      await db.table('hoopLegacyUniverses').put(row);
    }
    await db.table('hoopLegacyUniverseLibrary').put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 3,
      universeId: 'legacy-old-a',
      name: 'Old Career A',
      archived: false,
      updatedAtIso: '2026-11-28T10:00:00.000Z',
    });
    await db.table('hoopLegacyUniverseLibrary').put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
      universeId: 'legacy-old-b',
      name: 42,
      archived: false,
      updatedAtIso: '2026-11-28T11:00:00.000Z',
    });

    const listed = await library.list();
    expect(listed.filter((item) => !('unavailable' in item))).toHaveLength(1);
    expect(listed.filter((item) => 'unavailable' in item)).toEqual([
      { universeId: idSchema.parse('legacy-old-a'), unavailable: true, label: 'Old Career A' },
      { universeId: idSchema.parse('legacy-old-b'), unavailable: true, label: 'legacy-old-b' },
      { universeId: idSchema.parse('legacy-old-c'), unavailable: true, label: 'legacy-old-c' },
    ]);
    for (const [universeId, row] of Object.entries(oldRows)) {
      expect(await db.table('hoopLegacyUniverses').get(universeId)).toEqual(row);
    }
    expect(await db.table('hoopLegacyUniverseLibrary').get('legacy-old-a')).toMatchObject({
      name: 'Old Career A',
    });
  } finally {
    db.close();
  }
});

test('a real V1 save stays visible but unavailable beside a new V1.5 save, and only explicit delete removes it', async () => {
  const { db, library, universe } = await openRepositories('legacy-library-v1-cutover');
  try {
    // The shipped V1 envelope is schema 4 with rules v1. The nested payload is
    // a valid pre-cutover universe built from the same contracts.
    const V1_SAVE_SCHEMA_VERSION = 4;
    const v1Id = idSchema.parse('legacy-v1-career');
    const v1Universe = makeLibraryUniverse({ universeId: v1Id });
    const v1UniverseRow = {
      saveSchemaVersion: V1_SAVE_SCHEMA_VERSION,
      universeId: v1Id,
      universe: v1Universe,
    };
    const v1MetadataRow = {
      saveSchemaVersion: V1_SAVE_SCHEMA_VERSION,
      universeId: v1Id,
      name: 'V1 Dynasty',
      archived: false,
      updatedAtIso: '2026-11-28T10:00:00.000Z',
    };
    const v1FactRow = {
      saveSchemaVersion: V1_SAVE_SCHEMA_VERSION,
      universeId: v1Id,
      seasonKey: LIBRARY_FIXTURE_SEASON,
      fixtureId: 'v1-fixture',
      scheduleOrder: 0,
      facts: makeLibraryGameFacts(v1Universe, 0),
    };
    await db.table('hoopLegacyUniverses').put(v1UniverseRow);
    await db.table('hoopLegacyUniverseLibrary').put(v1MetadataRow);
    await db.table('hoopLegacyGameFacts').put(v1FactRow);

    const current = makeLibraryUniverse({ universeId: 'legacy-v15-career' });
    await universe.create(current);

    const listed = await library.list();
    expect(
      listed.filter((item) => !('unavailable' in item)).map((item) => item.universeId),
    ).toEqual([current.universeId]);
    expect(listed.filter((item) => 'unavailable' in item)).toEqual([
      { universeId: v1Id, unavailable: true, label: 'V1 Dynasty' },
    ]);

    // Listing and classifying never rewrite or remove the original V1 records.
    expect(await db.table('hoopLegacyUniverses').get(v1Id)).toEqual(v1UniverseRow);
    expect(await db.table('hoopLegacyUniverseLibrary').get(v1Id)).toEqual(v1MetadataRow);
    expect(await db.table('hoopLegacyGameFacts').get([v1Id, 'v1-fixture'])).toEqual(v1FactRow);

    // The guarded explicit-delete path refuses a playable V1.5 save...
    expect(await universe.deleteUnavailable(current.universeId)).toBe(false);
    expect(await db.table('hoopLegacyUniverses').get(current.universeId)).toBeDefined();
    // ...and removes only the V1 save the player confirmed.
    expect(await universe.deleteUnavailable(v1Id)).toBe(true);
    expect(await db.table('hoopLegacyUniverses').get(v1Id)).toBeUndefined();
    expect(await db.table('hoopLegacyGameFacts').get([v1Id, 'v1-fixture'])).toBeUndefined();
    expect(await db.table('hoopLegacyUniverses').get(current.universeId)).toBeDefined();
  } finally {
    db.close();
  }
});

test('a current universe with an older child row is damage, not an earlier V1 save', async () => {
  const { db, library, universe } = await openRepositories('legacy-library-mixed-version');
  try {
    const current = makeLibraryUniverse({ universeId: 'legacy-mixed-universe' });
    const universeRow = {
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
      universeId: current.universeId,
      universe: current,
    };
    const seasonRow = {
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
      universeId: current.universeId,
      checkpoint: {},
    };
    await db.table('hoopLegacyUniverses').put(universeRow);
    await db.table('hoopLegacySeasons').put(seasonRow);

    await expect(library.list()).rejects.toMatchObject({
      name: 'SaveLoadError',
      kind: 'unsupported',
    });
    expect(await universe.deleteUnavailable(current.universeId)).toBe(false);
    expect(await db.table('hoopLegacyUniverses').get(current.universeId)).toEqual(universeRow);
    expect(await db.table('hoopLegacySeasons').get(current.universeId)).toEqual(seasonRow);
  } finally {
    db.close();
  }
});

test('a newer save envelope is not eligible for earlier-save deletion', async () => {
  const { db, universe } = await openRepositories('legacy-library-future-version');
  try {
    const future = {
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION + 1,
      universeId: 'legacy-future-universe',
      universe: {},
    };
    await db.table('hoopLegacyUniverses').put(future);
    expect(await universe.deleteUnavailable('legacy-future-universe')).toBe(false);
    expect(await db.table('hoopLegacyUniverses').get('legacy-future-universe')).toEqual(future);
  } finally {
    db.close();
  }
});

test('a stale earlier-save delete keeps a save another tab made playable', async () => {
  const name = testDatabaseName('legacy-library-stale-delete');
  const firstTab = new HoopRushDatabase(name);
  const secondTab = new HoopRushDatabase(name);
  await firstTab.open();
  await secondTab.open();
  try {
    await firstTab.table('hoopLegacyUniverses').put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 2,
      universeId: 'legacy-replaced',
      universe: {},
    });
    await firstTab.table('hoopLegacyUniverseLibrary').put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 2,
      universeId: 'legacy-replaced',
      name: 'Old Career',
      archived: false,
      updatedAtIso: '2026-11-28T10:00:00.000Z',
    });
    const firstLibrary = createHoopLegacyLibraryRepository(firstTab);
    const firstUniverse = createHoopLegacyUniverseRepository(firstTab);
    expect(await firstLibrary.list()).toEqual([
      { universeId: idSchema.parse('legacy-replaced'), unavailable: true, label: 'Old Career' },
    ]);

    const secondUniverse = createHoopLegacyUniverseRepository(secondTab);
    const secondLibrary = createHoopLegacyLibraryRepository(secondTab);
    await secondUniverse.delete('legacy-replaced');
    const fixture = makeLibraryBundle('legacy-replaced');
    expect(
      await secondLibrary.importBundle(fixture.bundle, '2026-11-28T16:30:00.000Z'),
    ).toMatchObject({ status: 'imported' });

    expect(await firstUniverse.deleteUnavailable('legacy-replaced')).toBe(false);
    expect(await secondTab.table('hoopLegacyUniverses').get('legacy-replaced')).toBeDefined();
    expect(await secondTab.table('hoopLegacySeasons').get('legacy-replaced')).toBeDefined();
    expect(await secondTab.table('hoopLegacyUniverseLibrary').get('legacy-replaced')).toMatchObject(
      { name: 'Test Dynasty' },
    );
    expect(
      await secondTab
        .table('hoopLegacyDrafts')
        .where('universeId')
        .equals('legacy-replaced')
        .count(),
    ).toBe(fixture.bundle.drafts.length);
    expect(
      await secondTab
        .table('hoopLegacyGameFacts')
        .where('universeId')
        .equals('legacy-replaced')
        .count(),
    ).toBe(fixture.bundle.gameFacts.length);
    expect(
      await secondTab
        .table('hoopLegacyCommands')
        .where('universeId')
        .equals('legacy-replaced')
        .count(),
    ).toBe(fixture.bundle.commands.length);
    expect((await secondLibrary.list())[0]).toMatchObject({
      universeId: 'legacy-replaced',
      name: 'Test Dynasty',
    });
  } finally {
    firstTab.close();
    secondTab.close();
  }
});

test('dispatches legacy command diagnostics by kind for bundle and storage rows', () => {
  const storageIdentity = {
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    commandId: 'cmd-diagnostics',
    universeId: 'universe-diagnostics',
  };
  const bundleIdentity = {
    commandId: storageIdentity.commandId,
    universeId: storageIdentity.universeId,
  };
  const fixtureCommand = makeLibraryBundle('legacy-command-diagnostics').bundle.commands.find(
    (command) => command.kind === 'fixture',
  );
  if (fixtureCommand === undefined) throw new Error('Missing fixture command');

  for (const { schema, identity, identityError, fixtureError, wrap } of [
    {
      schema: hoopLegacyBundleCommandSchema,
      identity: bundleIdentity,
      identityError: 'the bundle command differs from its stored receipt identity',
      fixtureError: 'the bundle fixture receipt differs from its facts',
      wrap: (row: object) => row,
    },
    {
      schema: hoopLegacyCommandRowSchema,
      identity: storageIdentity,
      identityError: 'Hoop Legacy command receipt differs from its command identity',
      fixtureError: 'Hoop Legacy fixture receipt differs from its facts',
      wrap: (row: object) => ({
        saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
        ...row,
      }),
    },
  ] as const) {
    const unknown = schema.safeParse({ ...identity, kind: 'unknown-kind' });
    expect(unknown.success).toBe(false);
    if (unknown.success) throw new Error('expected unknown command kind rejection');
    expect(unknown.error.issues).toMatchObject([
      {
        code: 'invalid_union',
        path: [],
        errors: [
          [{ code: 'invalid_union', discriminator: 'kind', path: ['kind'], errors: [] }],
          [
            {
              code: 'invalid_union',
              discriminator: 'kind',
              path: ['kind'],
              errors: [],
              options: ['season-batch', 'pregame-choice', 'playoff-batch'],
            },
          ],
        ],
      },
    ]);

    const malformed = schema.safeParse({
      ...identity,
      kind: 'season-batch',
      input: { command: { commandId: 42 }, universe: {}, checkpoint: {}, facts: [{}] },
      receipt: {
        commandId: 42,
        universeId: identity.universeId,
        fixtureIds: [42],
        stage: 'invalid',
      },
    });
    expect(malformed.success).toBe(false);
    if (malformed.success) throw new Error('expected malformed legacy command rejection');
    const malformedOuter = malformed.error.issues[0];
    expect(malformedOuter?.code).toBe('invalid_union');
    if (malformedOuter?.code !== 'invalid_union') throw new Error('expected outer union issue');
    const legacyIssues = malformedOuter.errors[1] ?? [];
    expect(legacyIssues.length).toBeGreaterThan(0);
    expect(legacyIssues.every((issue) => issue.path.length > 0)).toBe(true);
    const hasLegacyIssue = (
      code: (typeof legacyIssues)[number]['code'],
      path: (string | number)[],
      message: string,
    ): boolean =>
      legacyIssues.some(
        (issue) =>
          issue.code === code &&
          JSON.stringify(issue.path) === JSON.stringify(path) &&
          issue.message === message,
      );
    expect(
      hasLegacyIssue(
        'invalid_type',
        ['input', 'command', 'commandId'],
        'Invalid input: expected string, received number',
      ),
    ).toBe(true);
    expect(
      hasLegacyIssue(
        'invalid_type',
        ['receipt', 'fixtureIds', 0],
        'Invalid input: expected string, received number',
      ),
    ).toBe(true);
    expect(
      hasLegacyIssue(
        'invalid_value',
        ['receipt', 'stage'],
        'Invalid option: expected one of "regular-season"|"postseason"|"complete"',
      ),
    ).toBe(true);

    const fixtureRow = wrap(fixtureCommand);
    const identityMismatch = schema.safeParse({
      ...fixtureRow,
      receipt: { ...fixtureCommand.receipt, commandId: 'cmd-other' },
    });
    expect(identityMismatch.success).toBe(false);
    if (identityMismatch.success) throw new Error('expected identity mismatch');
    expect(identityMismatch.error.issues).toEqual([
      { code: 'custom', path: ['commandId'], message: identityError },
    ]);

    const fixtureMismatch = schema.safeParse({
      ...fixtureRow,
      receipt: { ...fixtureCommand.receipt, fixtureId: 'hl-fixture-other' },
    });
    expect(fixtureMismatch.success).toBe(false);
    if (fixtureMismatch.success) throw new Error('expected fixture mismatch');
    expect(fixtureMismatch.error.issues).toEqual([
      { code: 'custom', path: ['receipt'], message: fixtureError },
    ]);
  }
});

test('normalizes a legacy full-input bundle command to the compact command log', () => {
  const universe = makeLibraryUniverse({ universeId: 'legacy-bundle-command' });
  const facts = makeLibraryGameFacts(universe, 0);
  const command = {
    universeId: universe.universeId,
    expectedRevision: 0,
    expectedFixtureIndex: 0,
    commandId: 'cmd-season-legacy',
    maxFixtures: 1,
    committedAtIso: '2026-11-28T13:00:00.000Z',
  };
  const input = hoopLegacySeasonBatchCommitInputSchema.parse({
    command,
    universe: { ...universe, revision: 1, nextFixtureIndex: 1 },
    checkpoint: hoopLegacySeasonCheckpointSchema.parse({
      schemaVersion: 1,
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      stage: 'regular-season',
      pendingDecision: null,
      playoffGamesPlayed: 0,
      championFranchiseId: null,
      runnerUpFranchiseId: null,
      summaryId: null,
      completedAtIso: null,
      updatedAtIso: '2026-11-28T13:00:00.000Z',
    }),
    facts: [facts],
  });
  const receipt = hoopLegacySeasonBatchReceiptSchema.parse({
    commandId: command.commandId,
    universeId: universe.universeId,
    revisionBefore: 0,
    revisionAfter: 1,
    fixtureIndexBefore: 0,
    fixtureIndexAfter: 1,
    fixtureIds: [facts.fixtureId],
    pendingDecisionId: null,
    stage: 'regular-season',
    committedAtIso: '2026-11-28T13:00:00.000Z',
  });
  const compact = {
    commandId: input.command.commandId,
    universeId: universe.universeId,
    kind: 'season-batch' as const,
    input: input.command,
    payloadDigest: hoopLegacyCommitDigest(input),
    receipt,
  };
  const legacyCommand = {
    commandId: input.command.commandId,
    universeId: universe.universeId,
    kind: 'season-batch' as const,
    input,
    receipt,
  };
  const normalizedBundle = hoopLegacyBundleCommandSchema.parse(legacyCommand);
  expect(normalizedBundle).toEqual(compact);
  expect(Object.keys(normalizedBundle)).toEqual([
    'commandId',
    'universeId',
    'kind',
    'input',
    'payloadDigest',
    'receipt',
  ]);
  const normalizedStorage = hoopLegacyCommandRowSchema.parse({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    ...legacyCommand,
  });
  expect(normalizedStorage).toEqual({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    ...compact,
  });
  expect(Object.keys(normalizedStorage)).toEqual([
    'saveSchemaVersion',
    'commandId',
    'universeId',
    'kind',
    'input',
    'receipt',
    'payloadDigest',
  ]);
  expect(hoopLegacyBundleCommandSchema.parse(compact)).toEqual(compact);
});

test('round trips a legacy command bundle through the compact command log', async () => {
  const universe = makeLibraryUniverse({ universeId: 'legacy-bundle-roundtrip' });
  const currentUniverse = { ...universe, revision: 1, nextFixtureIndex: 1 };
  const facts = makeLibraryGameFacts(universe, 0);
  const command = {
    universeId: universe.universeId,
    expectedRevision: 0,
    expectedFixtureIndex: 0,
    commandId: 'cmd-season-roundtrip',
    maxFixtures: 1,
    committedAtIso: '2026-11-28T13:00:00.000Z',
  };
  const input = hoopLegacySeasonBatchCommitInputSchema.parse({
    command,
    universe: currentUniverse,
    checkpoint: hoopLegacySeasonCheckpointSchema.parse({
      schemaVersion: 1,
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      stage: 'regular-season',
      pendingDecision: null,
      playoffGamesPlayed: 0,
      championFranchiseId: null,
      runnerUpFranchiseId: null,
      summaryId: null,
      completedAtIso: null,
      updatedAtIso: '2026-11-28T13:00:00.000Z',
    }),
    facts: [facts],
  });
  const receipt = hoopLegacySeasonBatchReceiptSchema.parse({
    commandId: command.commandId,
    universeId: universe.universeId,
    revisionBefore: 0,
    revisionAfter: 1,
    fixtureIndexBefore: 0,
    fixtureIndexAfter: 1,
    fixtureIds: [facts.fixtureId],
    pendingDecisionId: null,
    stage: 'regular-season',
    committedAtIso: '2026-11-28T13:00:00.000Z',
  });
  const compactCommand = {
    commandId: input.command.commandId,
    universeId: universe.universeId,
    kind: 'season-batch' as const,
    input: input.command,
    payloadDigest: hoopLegacyCommitDigest(input),
    receipt,
  };
  const legacyBundle = hoopLegacyUniverseBundleSchema.parse({
    format: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
    formatVersion: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION,
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    exportedAtIso: '2026-11-28T16:00:00.000Z',
    name: 'Legacy Command Bundle',
    universe: currentUniverse,
    season: input.checkpoint,
    drafts: [],
    gameFacts: [facts],
    playoffGames: [],
    seasonSummaries: [],
    seasonEditions: [],
    commands: [
      {
        commandId: command.commandId,
        universeId: universe.universeId,
        kind: 'season-batch',
        input,
        receipt,
      },
    ],
    portraits: { ids: [] },
  });
  expect(legacyBundle.commands).toEqual([compactCommand]);

  const { db, library } = await openRepositories('legacy-bundle-roundtrip');
  try {
    const imported = await library.importBundle(legacyBundle, '2026-11-28T16:30:00.000Z');
    expect(imported.status).toBe('imported');
    const exported = await library.exportBundle(universe.universeId, '2026-11-28T17:00:00.000Z');
    if (exported === null) throw new Error('expected exported bundle');
    expect(exported.commands).toEqual([compactCommand]);
    const stored = await db.hoopLegacyCommands.get(input.command.commandId);
    expect(stored).toMatchObject({
      kind: 'season-batch',
      input: input.command,
      payloadDigest: compactCommand.payloadDigest,
    });
  } finally {
    db.close();
  }
});

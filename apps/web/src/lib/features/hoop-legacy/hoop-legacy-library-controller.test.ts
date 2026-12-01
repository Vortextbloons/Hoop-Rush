import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  createHoopLegacyUniverse,
  createHoopLegacyUniverseInLibrary,
  exportHoopLegacyUniverse,
  listHoopLegacyUniverses,
  type HoopLegacyLibraryRepositoryPort,
} from '@hoop-rush/application/hoop-legacy';
import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES,
  defaultHoopLegacyUniverseName,
  hoopRushManifestSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  seedSchema,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type HoopLegacyUniverseLibraryEntry,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  HoopRushDatabase,
  createHoopLegacyLibraryRepository,
  createHoopLegacyUniverseRepository,
} from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import {
  HoopLegacyLibraryController,
  type HoopLegacyLibraryControllerDependencies,
  type HoopLegacySelectionStore,
} from './hoop-legacy-library-controller.svelte.js';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';

const MANIFEST = hoopRushManifestSchema.parse(
  await Bun.file(new URL('../../../../static/data/manifest.json', import.meta.url)).json(),
);

async function rosterFor(eraId: string): Promise<ModernRoster> {
  const entry = startingRosterEntryFor(MANIFEST, eraId);
  if (entry === null) throw new Error(`missing starting roster ${eraId}`);
  return parseModernRoster(
    await Bun.file(new URL(`../../../../static/data/${entry.url}`, import.meta.url)).json(),
  );
}

async function profileFor(eraId: string): Promise<EraSimulationProfile> {
  const entry = MANIFEST.eraSimulationProfiles.find((profile) => profile.eraId === eraId);
  if (entry === undefined) throw new Error(`missing simulation profile ${eraId}`);
  return parseEraSimulationProfile(
    await Bun.file(new URL(`../../../../static/data/${entry.url}`, import.meta.url)).json(),
  );
}

const ROSTER = await rosterFor('2020s');
const PROFILE = await profileFor('2020s');

afterEach(restoreIndexedDb);

function installTestEnvironment(): void {
  resetIndexedDb();
  Dexie.dependencies.indexedDB = globalThis.indexedDB;
  Dexie.dependencies.IDBKeyRange = globalThis.IDBKeyRange;
}

interface MemorySelection extends HoopLegacySelectionStore {
  value: string | null;
}

function memorySelection(initial: string | null = null): MemorySelection {
  const selection: MemorySelection = {
    value: initial,
    read: () => selection.value,
    write: (universeId) => {
      selection.value = universeId;
    },
    clear: () => {
      selection.value = null;
    },
  };
  return selection;
}

function dependenciesFor(
  db: HoopRushDatabase,
  overrides: Partial<HoopLegacyLibraryControllerDependencies> = {},
): HoopLegacyLibraryControllerDependencies {
  return {
    universeRepository: createHoopLegacyUniverseRepository(db),
    libraryRepository: createHoopLegacyLibraryRepository(db),
    selection: memorySelection(),
    journey: {
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(ROSTER),
      loadProfile: () => Promise.resolve(PROFILE),
      loadPortraitLibrary: () => Promise.resolve(null),
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    },
    ...overrides,
  };
}

async function createSave(db: HoopRushDatabase, universeId: string, name: string): Promise<void> {
  await createHoopLegacyUniverseInLibrary(
    {
      universeId,
      universeKind: 'standard',
      seed: SEED,
      roster: ROSTER,
      profile: PROFILE,
      createdAtIso: CREATED_AT,
      name,
    },
    {
      universe: createHoopLegacyUniverseRepository(db),
      library: createHoopLegacyLibraryRepository(db),
      nowIso: () => CREATED_AT,
    },
  );
}

test('creates unique saves, switches between them, and returns to the selected save', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-library-switch'));
  await db.open();
  try {
    const selection = memorySelection();
    const ids = ['legacy-library-a', 'legacy-library-b'];
    const controller = new HoopLegacyLibraryController(
      dependenciesFor(db, {
        selection,
        createUniverseId: () => {
          const next = ids.shift();
          if (next === undefined) throw new Error('unexpected extra universe id');
          return next;
        },
      }),
    );

    await controller.load();
    expect(controller.phase).toBe('library');
    expect(controller.libraryView.saves).toHaveLength(0);

    await controller.newUniverse();
    expect(controller.phase).toBe('journey');
    expect(controller.journey?.view.phase).toBe('setup');
    controller.journey?.selectEra('2020s');
    await controller.journey?.continueFromSetup();
    expect(controller.journey?.view.phase).toBe('builder');
    expect(selection.value).toBe('legacy-library-a');

    controller.openLibrary();
    await controller.newUniverse();
    controller.journey?.selectEra('2020s');
    await controller.journey?.continueFromSetup();
    expect(controller.journey?.view.phase).toBe('builder');
    expect(selection.value).toBe('legacy-library-b');

    const entries = await listHoopLegacyUniverses(
      {},
      {
        repository: createHoopLegacyLibraryRepository(db),
        nowIso: () => CREATED_AT,
      },
    );
    expect(
      entries
        .filter((entry): entry is HoopLegacyUniverseLibraryEntry => !('unavailable' in entry))
        .map((entry) => entry.name)
        .sort(),
    ).toEqual(['The Rise Modern', 'The Rise Modern (2)']);
    expect(entries.map((entry) => String(entry.universeId)).sort()).toEqual([
      'legacy-library-a',
      'legacy-library-b',
    ]);

    controller.openLibrary();
    await controller.openUniverse('legacy-library-a');
    expect(selection.value).toBe('legacy-library-a');
    expect(controller.journey?.view.phase).toBe('builder');

    const reloaded = new HoopLegacyLibraryController(dependenciesFor(db, { selection }));
    await reloaded.load();
    expect(reloaded.phase).toBe('journey');
    expect(reloaded.libraryView.currentUniverseId).toBe('legacy-library-a');
    expect(reloaded.journey?.view.phase).toBe('builder');

    reloaded.openLibrary();
    await reloaded.setArchived('legacy-library-a', true);
    expect(
      reloaded.libraryView.saves.find(
        (save) => save.kind === 'available' && save.id === 'legacy-library-a',
      ),
    ).toMatchObject({ archived: true });
    await reloaded.setArchived('legacy-library-a', false);
    expect(
      reloaded.libraryView.saves.find(
        (save) => save.kind === 'available' && save.id === 'legacy-library-a',
      ),
    ).toMatchObject({ archived: false });
  } finally {
    db.close();
  }
});

test('opens an existing singleton save that predates the library store', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-library-singleton'));
  await db.open();
  try {
    const universe = await createHoopLegacyUniverse(
      {
        universeId: 'hoop-legacy-foundation',
        universeKind: 'standard',
        seed: SEED,
        roster: ROSTER,
        profile: PROFILE,
        createdAtIso: CREATED_AT,
      },
      { repository: createHoopLegacyUniverseRepository(db) },
    );

    const selection = memorySelection();
    const controller = new HoopLegacyLibraryController(dependenciesFor(db, { selection }));
    await controller.load();
    expect(controller.phase).toBe('journey');
    expect(controller.libraryView.currentUniverseId).toBe('hoop-legacy-foundation');

    controller.openLibrary();
    expect(controller.libraryView.saves).toHaveLength(1);
    expect(controller.libraryView.saves[0]).toMatchObject({
      id: 'hoop-legacy-foundation',
      name: defaultHoopLegacyUniverseName(universe.universe),
      current: true,
    });

    await controller.openUniverse('hoop-legacy-foundation');
    await controller.journey?.abandonRun();
    expect(controller.journey?.view.phase).toBe('setup');
    expect(selection.value).toBeNull();
    controller.openLibrary();
    expect(controller.libraryView.saves).toHaveLength(0);
  } finally {
    db.close();
  }
});

test('keeps an incompatible save beside a current one and deletes only that save', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-library-incompatible'));
  await db.open();
  try {
    await createSave(db, 'legacy-library-current', 'Current Career');
    const oldUniverse = {
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
      universeId: 'legacy-library-old',
      universe: {},
    };
    const oldMetadata = {
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
      universeId: 'legacy-library-old',
      name: 'Old Career',
      archived: false,
      updatedAtIso: '2026-11-28T10:00:00.000Z',
    };
    await db.table('hoopLegacyUniverses').put(oldUniverse);
    await db.table('hoopLegacyUniverseLibrary').put(oldMetadata);

    const selection = memorySelection('legacy-library-old');
    const controller = new HoopLegacyLibraryController(dependenciesFor(db, { selection }));
    await controller.load();
    expect(controller.phase).toBe('journey');
    expect(selection.value).toBe('legacy-library-current');

    controller.openLibrary();
    expect(controller.libraryView.saves).toHaveLength(2);
    expect(controller.libraryView.saves.find((save) => save.id === 'legacy-library-old')).toEqual({
      kind: 'unavailable',
      id: 'legacy-library-old',
      label: 'Old Career',
    });
    expect(
      controller.libraryView.saves.find((save) => save.id === 'legacy-library-current'),
    ).toMatchObject({ kind: 'available', name: 'Current Career' });

    await controller.newUniverse();
    expect(controller.phase).toBe('journey');
    expect(controller.journey?.view.phase).toBe('setup');
    controller.openLibrary();

    await controller.deleteUnavailable('legacy-library-current');
    expect(await db.table('hoopLegacyUniverses').get('legacy-library-current')).toBeDefined();

    await controller.deleteUnavailable('legacy-library-old');
    expect(controller.libraryView.saves.map((save) => save.id)).toEqual(['legacy-library-current']);
    expect(controller.libraryView.feedback).toMatchObject({
      tone: 'positive',
      title: 'Save deleted',
      message: '“Old Career” was removed from this device. Your other saves are unchanged.',
    });
    expect(await db.table('hoopLegacyUniverses').get('legacy-library-old')).toBeUndefined();
    expect(await db.table('hoopLegacyUniverseLibrary').get('legacy-library-old')).toBeUndefined();
    expect(await db.table('hoopLegacyUniverses').get('legacy-library-current')).toBeDefined();
  } finally {
    db.close();
  }
});

test('refreshes a stale unavailable row instead of deleting a replacement save', async () => {
  installTestEnvironment();
  const name = testDatabaseName('hoop-legacy-library-stale-delete');
  const db = new HoopRushDatabase(name);
  const otherDb = new HoopRushDatabase(name);
  await db.open();
  await otherDb.open();
  try {
    await db.table('hoopLegacyUniverses').put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
      universeId: 'legacy-library-replaced',
      universe: {},
    });
    await db.table('hoopLegacyUniverseLibrary').put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
      universeId: 'legacy-library-replaced',
      name: 'Old Career',
      archived: false,
      updatedAtIso: '2026-11-28T10:00:00.000Z',
    });
    const controller = new HoopLegacyLibraryController(dependenciesFor(db));
    await controller.load();
    controller.openLibrary();
    expect(controller.libraryView.saves[0]).toMatchObject({
      kind: 'unavailable',
      id: 'legacy-library-replaced',
      label: 'Old Career',
    });

    await createHoopLegacyUniverseRepository(otherDb).delete('legacy-library-replaced');
    await createSave(otherDb, 'legacy-library-replaced', 'Replacement Career');

    await controller.deleteUnavailable('legacy-library-replaced');
    expect(controller.libraryView.feedback).toMatchObject({
      tone: 'danger',
      title: 'Save not deleted',
    });
    expect(controller.libraryView.saves).toEqual([
      expect.objectContaining({
        kind: 'available',
        id: 'legacy-library-replaced',
        name: 'Replacement Career',
      }),
    ]);
    expect(await db.table('hoopLegacyUniverses').get('legacy-library-replaced')).toBeDefined();
    expect(
      await db.table('hoopLegacyUniverseLibrary').get('legacy-library-replaced'),
    ).toMatchObject({ name: 'Replacement Career' });
  } finally {
    db.close();
    otherDb.close();
  }
});

test('restores one backup, refuses a conflict without overwriting, and downloads on request', async () => {
  installTestEnvironment();
  const sourceDb = new HoopRushDatabase(testDatabaseName('hoop-legacy-library-backup-source'));
  const targetDb = new HoopRushDatabase(testDatabaseName('hoop-legacy-library-backup-target'));
  await sourceDb.open();
  await targetDb.open();
  try {
    await createSave(sourceDb, 'legacy-library-export', 'Traded Stars');
    const exported = await exportHoopLegacyUniverse(
      { universeId: 'legacy-library-export' },
      {
        repository: createHoopLegacyLibraryRepository(sourceDb),
        nowIso: () => CREATED_AT,
      },
    );

    const downloaded: string[] = [];
    const controller = new HoopLegacyLibraryController(
      dependenciesFor(targetDb, {
        downloadFile: (file) => downloaded.push(file.fileName),
      }),
    );
    await controller.load();
    expect(controller.libraryView.saves).toHaveLength(0);

    await controller.importBackup(new File([exported.json], exported.fileName));
    expect(controller.libraryView.feedback?.tone).toBe('positive');
    expect(
      controller.libraryView.saves.map((save) =>
        save.kind === 'available' ? save.name : save.label,
      ),
    ).toEqual(['Traded Stars']);
    expect(
      await listHoopLegacyUniverses(
        {},
        {
          repository: createHoopLegacyLibraryRepository(targetDb),
          nowIso: () => CREATED_AT,
        },
      ),
    ).toHaveLength(1);

    await controller.importBackup(new File([exported.json], exported.fileName));
    expect(controller.libraryView.feedback).toMatchObject({
      tone: 'danger',
      title: 'This backup is already saved',
    });
    expect(controller.libraryView.saves).toHaveLength(1);

    await controller.exportBackup('legacy-library-export');
    expect(downloaded).toEqual([exported.fileName]);
    expect(controller.libraryView.feedback).toMatchObject({
      tone: 'positive',
      title: 'Backup downloaded',
    });
  } finally {
    sourceDb.close();
    targetDb.close();
  }
});

test('guards the file size before reading and surfaces read or quota failures', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-library-import-errors'));
  await db.open();
  try {
    const controller = new HoopLegacyLibraryController(dependenciesFor(db));
    await controller.load();

    let read = false;
    await controller.importBackup({
      name: 'huge.json',
      size: HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES + 1,
      text: () => {
        read = true;
        return Promise.resolve('{}');
      },
    });
    expect(read).toBe(false);
    expect(controller.libraryView.feedback?.title).toBe('Backup is too large');

    await controller.importBackup({
      name: 'broken.json',
      size: 12,
      text: () => Promise.reject(new Error('file vanished')),
    });
    expect(controller.libraryView.feedback).toMatchObject({
      tone: 'danger',
      title: 'Backup could not be read',
    });

    const libraryRepository = createHoopLegacyLibraryRepository(db);
    await createSave(db, 'legacy-library-quota', 'Quota Test');
    const validBackup = await exportHoopLegacyUniverse(
      { universeId: 'legacy-library-quota' },
      { repository: libraryRepository, nowIso: () => CREATED_AT },
    );
    const quotaRepository: HoopLegacyLibraryRepositoryPort = {
      list: () => libraryRepository.list(),
      saveMetadata: (metadata) => libraryRepository.saveMetadata(metadata),
      setArchived: (input) => libraryRepository.setArchived(input),
      exportBundle: (universeId, exportedAtIso) =>
        libraryRepository.exportBundle(universeId, exportedAtIso),
      importBundle: () => Promise.reject(new DOMException('full', 'QuotaExceededError')),
    };
    const quotaController = new HoopLegacyLibraryController(
      dependenciesFor(db, { libraryRepository: quotaRepository }),
    );
    await quotaController.importBackup({
      name: validBackup.fileName,
      size: validBackup.byteLength,
      text: () => Promise.resolve(validBackup.json),
    });
    expect(quotaController.libraryView.feedback?.message).toContain(
      'ran out of local storage space',
    );
  } finally {
    db.close();
  }
});

import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  hoopLegacyGameFactsFromSimulation,
  type HoopLegacyFixtureSimulationRequest,
  type HoopLegacyUniverseRepositoryPort,
} from '@hoop-rush/application/hoop-legacy';
import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  eraSimulationProfileSchema,
  franchiseAbbreviation,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type HoopLegacyGameFacts,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { createEngineContext, simulateHoopLegacyFixture } from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import type { HoopLegacyViewState } from './hoop-legacy-view.js';

const UNIVERSE_ID = 'legacy-controller-test';
const SEED = seedSchema.parse('fedcba9876543210');
const CREATED_AT = '2026-11-28T12:00:00.000Z';

const roster: ModernRoster = parseModernRoster(
  await Bun.file(new URL('../../../../static/data/modern-roster.json', import.meta.url)).json(),
);
const profile: EraSimulationProfile = eraSimulationProfileSchema.parse(
  await Bun.file(new URL('../../../../static/data/era-sim/2020s.json', import.meta.url)).json(),
);

afterEach(restoreIndexedDb);

function installTestEnvironment(): void {
  resetIndexedDb();
  Dexie.dependencies.indexedDB = globalThis.indexedDB;
  Dexie.dependencies.IDBKeyRange = globalThis.IDBKeyRange;
}

function engineSimulation(
  request: HoopLegacyFixtureSimulationRequest,
): Promise<HoopLegacyGameFacts> {
  return Promise.resolve(
    hoopLegacyGameFactsFromSimulation(
      request,
      simulateHoopLegacyFixture(request.input, createEngineContext()),
    ),
  );
}

function requireSaved(view: HoopLegacyViewState): Extract<HoopLegacyViewState, { phase: 'saved' }> {
  if (view.phase !== 'saved') throw new Error(`Expected a saved view, got ${view.phase}`);
  return view;
}

function requireReady(view: HoopLegacyViewState): Extract<HoopLegacyViewState, { phase: 'ready' }> {
  if (view.phase !== 'ready') throw new Error(`Expected a ready view, got ${view.phase}`);
  return view;
}

test('creates one universe, simulates one committed game, and treats duplicate clicks as one', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-controller'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    let simulations = 0;
    const controller = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadRoster: () => Promise.resolve(roster),
      loadProfile: () => Promise.resolve(profile),
      simulateFixture: (request) => {
        simulations += 1;
        return engineSimulation(request);
      },
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    });

    await controller.load();
    expect(controller.view.phase).toBe('launch');

    await controller.createUniverse();
    const ready = requireReady(controller.view);
    const home = roster.franchises.find(
      (franchise) => franchise.franchiseId === ready.fixture.home.id,
    );
    expect(ready.universe.name).toBe('Modern League');
    expect(ready.universe.seasonLabel).toBe(roster.source.seasonKey);
    expect(ready.universe.teamCount).toBe(30);
    expect(ready.fixture.label).toMatch(/^Game 1 of \d+$/);
    expect(ready.fixture.home.label).toBe(home?.displayName ?? ready.fixture.home.id);
    expect(ready.fixture.home.abbreviation).toBe(franchiseAbbreviation(ready.fixture.home.id));

    await Promise.all([controller.simulate(), controller.simulate()]);
    const saved = requireSaved(controller.view);
    expect(simulations).toBe(1);
    expect(saved.score.home + saved.score.away).toBeGreaterThan(0);
    expect(saved.score.home).not.toBe(saved.score.away);
    expect(saved.nextFixture?.label).toMatch(/^Game 2 of \d+$/);
    expect(await db.hoopLegacyGameFacts.count()).toBe(1);
    expect(await db.hoopLegacyCommands.count()).toBe(1);
    expect(await repository.open(UNIVERSE_ID)).toMatchObject({
      revision: 1,
      nextFixtureIndex: 1,
    });
    controller.dispose();
  } finally {
    db.close();
  }
});

test('reopens the committed result and advances from the pinned profile without packaged data', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-reload'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const first = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadRoster: () => Promise.resolve(roster),
      loadProfile: () => Promise.resolve(profile),
      simulateFixture: engineSimulation,
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    });
    await first.load();
    await first.createUniverse();
    expect((await repository.open(UNIVERSE_ID))?.pinnedProfile).toEqual(profile);
    await first.simulate();
    const committed = requireSaved(first.view);
    first.dispose();

    let profileLoads = 0;
    const requests: HoopLegacyFixtureSimulationRequest[] = [];
    const offline = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadRoster: () => Promise.reject(new Error('packaged roster unavailable')),
      loadProfile: () => {
        profileLoads += 1;
        return Promise.reject(new Error('packaged profile unavailable'));
      },
      simulateFixture: (request) => {
        requests.push(request);
        return engineSimulation(request);
      },
    });
    await offline.load();
    const reloaded = requireSaved(offline.view);
    expect(reloaded.score).toEqual(committed.score);
    expect(reloaded.fixture.id).toBe(committed.fixture.id);
    expect(reloaded.fixture.home.label).toBe(committed.fixture.home.label);
    expect(reloaded.nextFixture?.id).not.toBe(reloaded.fixture.id);

    await offline.load();
    expect(requireSaved(offline.view).score).toEqual(committed.score);
    expect(requests).toHaveLength(0);
    expect(profileLoads).toBe(0);

    await offline.simulate();
    const advanced = requireSaved(offline.view);
    if (reloaded.nextFixture === null) throw new Error('Expected a next fixture');
    expect(requests).toHaveLength(1);
    expect(requests[0]?.input.profile).toEqual(profile);
    expect(advanced.fixture.id).toBe(reloaded.nextFixture.id);
    expect(profileLoads).toBe(0);
    expect(await repository.open(UNIVERSE_ID)).toMatchObject({
      revision: 2,
      nextFixtureIndex: 2,
    });
    offline.dispose();
  } finally {
    db.close();
  }
});

test('keeps an unsupported save until abandoned and then allows a fresh run', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-unsupported'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const oldRow = {
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION - 1,
      universeId: UNIVERSE_ID,
      universe: {},
    };
    await db.table('hoopLegacyUniverses').put(oldRow);
    await db.table('hoopLegacyCommands').put({ commandId: 'old-command', universeId: UNIVERSE_ID });
    await db
      .table('hoopLegacyGameFacts')
      .put({ fixtureId: 'old-fixture', universeId: UNIVERSE_ID });
    await db.table('hoopLegacyUniverses').put({ ...oldRow, universeId: 'another-universe' });

    const controller = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadRoster: () => Promise.resolve(roster),
      loadProfile: () => Promise.resolve(profile),
      simulateFixture: engineSimulation,
    });

    await controller.load();
    const view = controller.view;
    expect(view.phase).toBe('error');
    if (view.phase !== 'error') throw new Error('Expected an unsupported save error');
    expect(view.recoverable).toBe(false);
    expect(view.message).toContain('Unsupported Hoop Legacy save');
    expect(await db.table('hoopLegacyUniverses').get(UNIVERSE_ID)).toEqual(oldRow);

    await controller.abandonRun();
    expect(controller.view.phase).toBe('launch');
    expect(await repository.open(UNIVERSE_ID)).toBeNull();
    expect(await db.hoopLegacyCommands.count()).toBe(0);
    expect(await db.hoopLegacyGameFacts.count()).toBe(0);
    expect(await db.table('hoopLegacyUniverses').get('another-universe')).toBeDefined();
    await controller.createUniverse();
    expect(controller.view.phase).toBe('ready');
    controller.dispose();
  } finally {
    db.close();
  }
});

test('retrying after a committed write publishes the stored result without simulating again', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-retry'));
  await db.open();
  try {
    const real = createHoopLegacyUniverseRepository(db);
    let simulations = 0;
    let failAfterCommit = true;
    const repository: HoopLegacyUniverseRepositoryPort & Pick<typeof real, 'delete'> = {
      delete: (universeId) => real.delete(universeId),
      create: (universe) => real.create(universe),
      open: (universeId) => real.open(universeId),
      getGameFacts: (universeId, fixtureId) => real.getGameFacts(universeId, fixtureId),
      commitFixture: async (input) => {
        const result = await real.commitFixture(input);
        if (failAfterCommit) {
          failAfterCommit = false;
          throw new Error('connection lost after commit');
        }
        return result;
      },
    };
    const controller = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadRoster: () => Promise.resolve(roster),
      loadProfile: () => Promise.resolve(profile),
      simulateFixture: (request) => {
        simulations += 1;
        return engineSimulation(request);
      },
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    });

    await controller.load();
    await controller.createUniverse();
    await controller.simulate();
    const failed = controller.view;
    expect(failed.phase).toBe('error');
    if (failed.phase !== 'error') throw new Error('Expected the lost response error');
    expect(failed.recoverable).toBe(true);
    expect(simulations).toBe(1);
    expect(await db.hoopLegacyGameFacts.count()).toBe(1);
    expect(await db.hoopLegacyCommands.count()).toBe(1);

    await controller.retry();
    const saved = requireSaved(controller.view);
    expect(simulations).toBe(1);
    expect(await db.hoopLegacyGameFacts.count()).toBe(1);
    expect(await db.hoopLegacyCommands.count()).toBe(1);
    expect(saved.score.home).not.toBe(saved.score.away);
    expect(await real.open(UNIVERSE_ID)).toMatchObject({ revision: 1, nextFixtureIndex: 1 });
    controller.dispose();
  } finally {
    db.close();
  }
});

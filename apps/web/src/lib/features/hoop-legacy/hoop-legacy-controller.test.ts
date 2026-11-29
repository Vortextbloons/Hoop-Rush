import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  hoopLegacyGameFactsFromSimulation,
  type HoopLegacyFixtureSimulationRequest,
  type HoopLegacyUniverseRepositoryPort,
} from '@hoop-rush/application/hoop-legacy';
import {
  HOOP_LEGACY_DRAFT_CLASS_SIZE,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  hoopRushManifestSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  seedSchema,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type HoopLegacyGameFacts,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  hoopLegacyRatingCost,
  simulateHoopLegacyFixture,
} from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import type { HoopLegacyBuilderDraft } from './hoop-legacy-builder-presenter.js';
import type { HoopLegacyRatingKey } from './hoop-legacy-builder-view.js';
import type { HoopLegacyViewState } from './hoop-legacy-view.js';

const UNIVERSE_ID = 'legacy-controller-test';
const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';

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

const WEAK_BUILD: HoopLegacyBuilderDraft = {
  firstName: 'Undrafted',
  lastName: 'Longshot',
  age: 22,
  position: 'SG',
  heightInches: 76,
  weightLbs: 195,
  ratings: {
    insideScoring: 25,
    closeShot: 25,
    midrange: 25,
    threePoint: 25,
    freeThrow: 25,
    ballHandling: 25,
    passing: 25,
    offensiveIq: 25,
    offensiveRebound: 25,
    defensiveRebound: 25,
    perimeterDefense: 25,
    interiorDefense: 25,
    steal: 25,
    block: 25,
    defensiveIq: 25,
    speed: 25,
    strength: 25,
    vertical: 25,
  },
  portraitId: null,
};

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

test('creates one universe, enters the draft, plays one committed game, and treats duplicate clicks as one', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-controller'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    let simulations = 0;
    const controller = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(ROSTER),
      loadProfile: () => Promise.resolve(PROFILE),
      loadPortraitLibrary: () => Promise.resolve(null),
      simulateFixture: (request) => {
        simulations += 1;
        return engineSimulation(request);
      },
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    });

    await controller.load();
    expect(controller.view.phase).toBe('setup');
    expect(controller.setupView.eras.map((era) => era.id)).toEqual([
      '1990s',
      '2000s',
      '2010s',
      '2020s',
    ]);

    controller.selectEra('2020s');
    await controller.continueFromSetup();
    expect(controller.view.phase).toBe('builder');
    controller.setIdentity({ firstName: 'Drafted', lastName: 'Rookie' });
    expect(controller.builderView?.validation.valid).toBe(true);

    await controller.startCareer();
    expect(controller.view.phase).toBe('draft');
    expect(controller.draftView?.outcome.kind).toBe('drafted');
    expect(controller.draftView?.offers).toHaveLength(0);

    controller.continueToCareer();
    const ready = requireReady(controller.view);
    const home = ROSTER.franchises.find(
      (franchise) => franchise.franchiseId === ready.fixture.home.id,
    );
    expect(ready.universe.name).toBe('Modern League');
    expect(ready.universe.leagueLabel).toBe('Modern · 2025-26');
    expect(ready.universe.seasonLabel).toBe(ROSTER.source.seasonKey);
    expect(ready.universe.teamCount).toBe(30);
    expect(ready.universe.career?.displayName).toBe('Drafted Rookie');
    expect(ready.universe.career?.roleLabel).toBeTruthy();
    expect(ready.universe.career?.minutesLabel).toMatch(/min \/ game/);
    expect(ready.fixture.label).toMatch(/^League game 1 of [\d,]+$/);
    expect(ready.fixture.home.label).toBe(home?.displayName ?? ready.fixture.home.id);

    await Promise.all([controller.simulate(), controller.simulate()]);
    const saved = requireSaved(controller.view);
    expect(simulations).toBe(1);
    expect(saved.score.home + saved.score.away).toBeGreaterThan(0);
    expect(saved.score.home).not.toBe(saved.score.away);
    expect(saved.nextFixture?.label).toMatch(/^League game 2 of [\d,]+$/);
    expect(saved.universe.career?.displayName).toBe('Drafted Rookie');
    expect(await db.hoopLegacyGameFacts.count()).toBe(1);
    expect(await db.hoopLegacyCommands.count()).toBe(2);
    expect(await repository.open(UNIVERSE_ID)).toMatchObject({
      revision: 2,
      nextFixtureIndex: 1,
    });
    controller.dispose();
  } finally {
    db.close();
  }
});

test('reopens the committed career and result from the pinned save without packaged data', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-reload'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const first = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(ROSTER),
      loadProfile: () => Promise.resolve(PROFILE),
      loadPortraitLibrary: () => Promise.resolve(null),
      simulateFixture: engineSimulation,
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    });
    await first.load();
    first.selectEra('2020s');
    await first.continueFromSetup();
    first.setIdentity({ firstName: 'Reload', lastName: 'Rookie' });
    await first.startCareer();
    first.continueToCareer();
    await first.simulate();
    const committed = requireSaved(first.view);
    first.dispose();

    let profileLoads = 0;
    let rosterLoads = 0;
    const offline = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => {
        rosterLoads += 1;
        return Promise.reject(new Error('packaged roster unavailable'));
      },
      loadProfile: () => {
        profileLoads += 1;
        return Promise.reject(new Error('packaged profile unavailable'));
      },
      loadPortraitLibrary: () => Promise.resolve(null),
      simulateFixture: engineSimulation,
    });
    await offline.load();
    const reloaded = requireSaved(offline.view);
    expect(reloaded.score).toEqual(committed.score);
    expect(reloaded.fixture.id).toBe(committed.fixture.id);
    expect(reloaded.universe.career?.displayName).toBe('Reload Rookie');
    expect(reloaded.universe.career?.placementLabel).toContain('Drafted');
    expect(rosterLoads).toBe(0);
    expect(profileLoads).toBe(0);
    offline.dispose();
  } finally {
    db.close();
  }
});

test('stops an undrafted prospect at a durable offer, reloads the offers, then signs', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-undrafted'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const first = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(ROSTER),
      loadProfile: () => Promise.resolve(PROFILE),
      loadPortraitLibrary: () => Promise.resolve(null),
      initialBuild: WEAK_BUILD,
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    });
    await first.load();
    first.selectEra('2020s');
    await first.continueFromSetup();
    await first.startCareer();

    expect(first.view.phase).toBe('draft');
    const decision = first.draftView;
    if (decision === null) throw new Error('Expected an undrafted draft night');
    expect(decision.outcome.kind).toBe('undrafted');
    expect(decision.offers.length).toBeGreaterThan(0);
    expect(decision.classSize).toBe(HOOP_LEGACY_DRAFT_CLASS_SIZE);
    const offers = decision.offers;
    first.dispose();

    const reopened = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(ROSTER),
      loadProfile: () => Promise.resolve(PROFILE),
      loadPortraitLibrary: () => Promise.resolve(null),
      createSeed: () => SEED,
      nowIso: () => STARTED_AT,
    });
    await reopened.load();
    expect(reopened.view.phase).toBe('draft');
    expect(reopened.draftView?.offers).toEqual(offers);

    const offer = offers[0];
    if (offer === undefined) throw new Error('Expected a stored offer');
    await reopened.signUndrafted(offer.franchiseId, offer.contractKind);
    expect(reopened.view.phase).toBe('ready');
    const ready = requireReady(reopened.view);
    expect(ready.universe.career?.placementLabel).toContain('Signed');
    expect(ready.universe.career?.team.id).toBe(offer.franchiseId);
    expect(await repository.open(UNIVERSE_ID)).toMatchObject({
      revision: 2,
      career: { status: 'active' },
    });

    await reopened.load();
    expect(reopened.view.phase).toBe('ready');
    expect(reopened.draftView).toBeNull();
    reopened.dispose();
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
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(ROSTER),
      loadProfile: () => Promise.resolve(PROFILE),
      loadPortraitLibrary: () => Promise.resolve(null),
      simulateFixture: engineSimulation,
      createSeed: () => SEED,
    });

    await controller.load();
    const view = controller.view;
    expect(view.phase).toBe('error');
    if (view.phase !== 'error') throw new Error('Expected an unsupported save error');
    expect(view.recoverable).toBe(false);
    expect(view.message).toContain('Unsupported Hoop Legacy save');
    expect(await db.table('hoopLegacyUniverses').get(UNIVERSE_ID)).toEqual(oldRow);

    await controller.abandonRun();
    expect(controller.view.phase).toBe('setup');
    expect(await repository.open(UNIVERSE_ID)).toBeNull();
    expect(await db.hoopLegacyCommands.count()).toBe(0);
    expect(await db.hoopLegacyGameFacts.count()).toBe(0);
    expect(await db.table('hoopLegacyUniverses').get('another-universe')).toBeDefined();
    controller.selectEra('2020s');
    await controller.continueFromSetup();
    expect(controller.view.phase).toBe('builder');
    controller.dispose();
  } finally {
    db.close();
  }
});

test('retrying after a committed fixture write publishes the stored result without simulating again', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-retry'));
  await db.open();
  try {
    const real = createHoopLegacyUniverseRepository(db);
    let simulations = 0;
    let failAfterCommit = true;
    const repository: HoopLegacyUniverseRepositoryPort &
      Pick<
        typeof real,
        'delete' | 'getDraft' | 'getCareerCommand' | 'commitStartCareer' | 'commitUndraftedSigning'
      > = {
      delete: (universeId) => real.delete(universeId),
      create: (universe) => real.create(universe),
      open: (universeId) => real.open(universeId),
      getGameFacts: (universeId, fixtureId) => real.getGameFacts(universeId, fixtureId),
      getDraft: (universeId, draftId) => real.getDraft(universeId, draftId),
      getCareerCommand: (commandId) => real.getCareerCommand(commandId),
      commitStartCareer: (input) => real.commitStartCareer(input),
      commitUndraftedSigning: (input) => real.commitUndraftedSigning(input),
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
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(ROSTER),
      loadProfile: () => Promise.resolve(PROFILE),
      loadPortraitLibrary: () => Promise.resolve(null),
      simulateFixture: (request) => {
        simulations += 1;
        return engineSimulation(request);
      },
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    });

    await controller.load();
    controller.selectEra('2020s');
    await controller.continueFromSetup();
    controller.setIdentity({ firstName: 'Retry', lastName: 'Rookie' });
    await controller.startCareer();
    controller.continueToCareer();
    await controller.simulate();
    const failed = controller.view;
    expect(failed.phase).toBe('error');
    if (failed.phase !== 'error') throw new Error('Expected the lost response error');
    expect(failed.recoverable).toBe(true);
    expect(simulations).toBe(1);
    expect(await db.hoopLegacyGameFacts.count()).toBe(1);

    await controller.retry();
    const saved = requireSaved(controller.view);
    expect(simulations).toBe(1);
    expect(await db.hoopLegacyGameFacts.count()).toBe(1);
    expect(saved.score.home).not.toBe(saved.score.away);
    expect(await real.open(UNIVERSE_ID)).toMatchObject({ revision: 2, nextFixtureIndex: 1 });
    controller.dispose();
  } finally {
    db.close();
  }
});

test('applies slider, numeric, and step rating edits with exact tier costs, refunds, and clamped feedback', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-rating-edits'));
  await db.open();
  try {
    const controller = new HoopLegacyController({
      repository: createHoopLegacyUniverseRepository(db),
      universeId: UNIVERSE_ID,
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(ROSTER),
      loadProfile: () => Promise.resolve(PROFILE),
      loadPortraitLibrary: () => Promise.resolve(null),
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
      initialBuild: WEAK_BUILD,
    });

    await controller.load();
    controller.selectEra('2020s');
    await controller.continueFromSetup();

    const builder = () => {
      const view = controller.builderView;
      if (view === null) throw new Error('Expected the builder view');
      return view;
    };
    const ratingOf = (key: HoopLegacyRatingKey) => {
      const rating = builder()
        .ratingGroups.flatMap((group) => group.ratings)
        .find((entry) => entry.key === key);
      if (rating === undefined) throw new Error(`Missing rating ${key}`);
      return rating;
    };

    expect(ratingOf('threePoint').value).toBe(25);
    expect(ratingOf('threePoint').maxAffordable).toBe(90);

    builder().onRatingChange({ key: 'threePoint', value: 68 });
    expect(ratingOf('threePoint').value).toBe(68);
    expect(ratingOf('threePoint').maxAffordable).toBe(90);
    expect(builder().budget.spent).toBe(hoopLegacyRatingCost(68));
    expect(builder().budget.remaining).toBe(800 - hoopLegacyRatingCost(68));

    controller.setStage('future');
    controller.setStage('game');
    expect(ratingOf('threePoint').value).toBe(68);

    builder().onRatingChange({ key: 'threePoint', value: 120 });
    expect(ratingOf('threePoint').value).toBe(90);
    expect(ratingOf('threePoint').maxAffordable).toBe(90);
    expect(builder().budget.spent).toBe(hoopLegacyRatingCost(90));
    expect(ratingOf('threePoint').notice).toContain('rating cap');
    expect(ratingOf('threePoint').notice).toContain('Kept at 90');

    builder().onRatingChange({ key: 'threePoint', value: 60 });
    expect(ratingOf('threePoint').value).toBe(60);
    expect(builder().budget.spent).toBe(hoopLegacyRatingCost(60));
    expect(builder().budget.remaining).toBe(800 - hoopLegacyRatingCost(60));
    expect(ratingOf('threePoint').notice).toBeNull();

    builder().onRatingChange({ key: 'threePoint', delta: -1 });
    expect(ratingOf('threePoint').value).toBe(59);
    expect(builder().budget.spent).toBe(hoopLegacyRatingCost(59));

    for (const key of [
      'insideScoring',
      'closeShot',
      'midrange',
      'freeThrow',
      'ballHandling',
      'passing',
    ] as const) {
      builder().onRatingChange({ key, value: 90 });
      expect(ratingOf(key).value).toBe(90);
    }

    expect(ratingOf('threePoint').maxAffordable).toBe(89);
    builder().onRatingChange({ key: 'threePoint', value: 90 });
    expect(ratingOf('threePoint').value).toBe(89);
    expect(ratingOf('threePoint').notice).toContain('Highest affordable is 89');
    expect(builder().budget.spent).toBe(799);
    expect(builder().budget.remaining).toBe(1);

    builder().onRatingChange({ key: 'threePoint', value: 120 });
    expect(ratingOf('threePoint').value).toBe(89);
    expect(ratingOf('threePoint').notice).toContain('more budget');
    expect(ratingOf('threePoint').notice).not.toContain('rating cap');

    builder().onRatingChange({ key: 'threePoint', value: 25 });
    expect(ratingOf('threePoint').value).toBe(25);
    expect(builder().budget.spent).toBe(690);
    expect(builder().budget.remaining).toBe(110);
    expect(ratingOf('threePoint').notice).toBeNull();

    controller.dispose();
  } finally {
    db.close();
  }
});

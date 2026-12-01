import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  buildHoopLegacySeasonFixtureRequest,
  hoopLegacyGameFactsFromSimulation,
  hoopLegacyPinnedPlayerVersionId,
  openHoopLegacyCareer,
  toHoopLegacySimulationPlayer,
  type HoopLegacyFixtureSimulationRequest,
  type HoopLegacySeasonBatchSimulationRequest,
} from '@hoop-rush/application/hoop-legacy';
import {
  HOOP_LEGACY_DRAFT_CLASS_SIZE,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  hoopLegacyUniverseSchema,
  hoopRushManifestSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  seasonKeySchema,
  seedSchema,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type FullCourtHealthProfileSet,
  type HoopLegacyFreeAgentSigningCommitInput,
  type HoopLegacyPlayerState,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  hoopLegacyPersonId,
  previewHoopLegacyBuild,
  simulateHoopLegacyHealthFixture,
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
import {
  createEngineHoopLegacyWorker,
  type EngineHoopLegacyWorker,
} from './hoop-legacy-test-worker.js';
import type { HoopLegacyCareerState, HoopLegacyViewState } from './hoop-legacy-view.js';

const UNIVERSE_ID = 'legacy-controller-test';
const NEXT_SEASON = seasonKeySchema.parse('2026-27');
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
  rise: null,
};

afterEach(restoreIndexedDb);

function installTestEnvironment(): void {
  resetIndexedDb();
  Dexie.dependencies.indexedDB = globalThis.indexedDB;
  Dexie.dependencies.IDBKeyRange = globalThis.IDBKeyRange;
}

function createController(
  repository: ReturnType<typeof createHoopLegacyUniverseRepository>,
  overrides: {
    readonly worker?: EngineHoopLegacyWorker;
    readonly initialBuild?: HoopLegacyBuilderDraft;
    readonly loadHealthProfiles?: () => Promise<FullCourtHealthProfileSet | null>;
    readonly nowIso?: () => string;
  } = {},
): { controller: HoopLegacyController; worker: EngineHoopLegacyWorker } {
  const worker = overrides.worker ?? createEngineHoopLegacyWorker();
  const controller = new HoopLegacyController({
    repository,
    universeId: UNIVERSE_ID,
    loadManifest: () => Promise.resolve(MANIFEST),
    loadRoster: () => Promise.resolve(ROSTER),
    loadProfile: () => Promise.resolve(PROFILE),
    loadPortraitLibrary: () => Promise.resolve(null),
    loadHealthProfiles: overrides.loadHealthProfiles ?? (() => Promise.resolve(null)),
    createWorker: () => worker,
    createSeed: () => SEED,
    nowIso: overrides.nowIso ?? (() => CREATED_AT),
    ...(overrides.initialBuild === undefined ? {} : { initialBuild: overrides.initialBuild }),
  });
  return { controller, worker };
}

async function reachCareer(
  controller: HoopLegacyController,
  identity = { firstName: 'Drafted', lastName: 'Rookie' },
): Promise<HoopLegacyCareerState> {
  await controller.load();
  controller.selectEra('2020s');
  await controller.continueFromSetup();
  controller.setIdentity(identity);
  await controller.startCareer();
  await controller.continueToCareer();
  return requireCareer(controller.view);
}

function requireCareer(view: HoopLegacyViewState): HoopLegacyCareerState {
  if (view.phase !== 'career') throw new Error(`Expected a career view, got ${view.phase}`);
  return view;
}

function repositoryWith<T extends object>(
  real: T,
  overrides: Partial<Record<keyof T, unknown>>,
): T {
  return new Proxy(real, {
    get(target, property, receiver) {
      if (Object.hasOwn(overrides, property)) {
        return overrides[property as keyof T];
      }
      const value: unknown = Reflect.get(target, property, receiver);
      return typeof value === 'function'
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}

test('drafts a rookie, reaches a decision, resolves it, and reloads the durable career', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-career'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const { controller, worker } = createController(repository);
    const career = await reachCareer(controller);
    expect(career.universe.name).toBe('Modern League');
    expect(career.universe.leagueLabel).toBe('Modern · 2025-26');
    expect(career.universe.career?.displayName).toBe('Drafted Rookie');
    expect(career.season.stage).toBe('regular-season');

    const freshReopen = createController(repository).controller;
    await freshReopen.load();
    expect(requireCareer(freshReopen.view).season.lastResult).toBeNull();
    freshReopen.dispose();

    await controller.simulateCareer();
    const withDecision = requireCareer(controller.view);
    expect(withDecision.season.decision).not.toBeNull();
    const decision = withDecision.season.decision;
    if (decision === null) throw new Error('Expected a pending decision');
    expect(decision.options).toHaveLength(3);
    expect(worker.simulatedBatches).toBeGreaterThan(0);

    const beforeReload = await repository.openSeason(UNIVERSE_ID);
    expect(beforeReload?.pendingDecision?.decisionId).toBe(decision.decisionId);

    const reloaded = createController(repository).controller;
    await reloaded.load();
    const reopened = requireCareer(reloaded.view);
    expect(reopened.season.decision?.decisionId).toBe(decision.decisionId);

    reloaded.selectApproach('scoring-load');
    expect(reloaded.careerView?.season.decision?.selectedApproach).toBe('scoring-load');
    await reloaded.simulateDecision();
    const resolved = requireCareer(reloaded.view);
    expect(resolved.season.decision).toBeNull();
    expect(resolved.season.lastResult).not.toBeNull();
    expect(resolved.season.lastResult?.appliedLabel).toContain('Scoring load applied');
    const saved = await repository.open(UNIVERSE_ID);
    expect(saved?.nextFixtureIndex).toBeGreaterThan(0);
    expect(await db.hoopLegacyGameFacts.count()).toBe(saved?.nextFixtureIndex ?? -1);

    // A hard reload rebuilds the last result from the saved facts, not transients.
    const committed = resolved.season.lastResult;
    if (committed === null) throw new Error('Expected the committed last result');
    const committedReopen = createController(repository).controller;
    await committedReopen.load();
    const committedView = requireCareer(committedReopen.view);
    expect(committedView.season.decision).toBeNull();
    const restored = committedView.season.lastResult;
    if (restored === null) throw new Error('Expected the reloaded last result');
    expect(restored.fixture.id).toBe(committed.fixture.id);
    expect(restored.score).toEqual(committed.score);
    expect(restored.appliedLabel).toBeNull();
    expect(committedView.season.progress.controlledGamesPlayed).toBe(
      resolved.season.progress.controlledGamesPlayed,
    );
    committedReopen.dispose();
    reloaded.dispose();
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('keeps the career-home stat line equal and durable across a watched game, a batch, and reload', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-stat-line'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const { controller } = createController(repository);
    const initial = await reachCareer(controller);
    // Before any committed game the line is present and empty.
    expect(initial.season.statLine).not.toBeNull();
    expect(initial.season.statLine?.gamesPlayed).toBe('0');

    await controller.simulateCareer();
    const decision = requireCareer(controller.view).season.decision;
    if (decision === null) throw new Error('Expected a pending decision');
    controller.selectApproach('scoring-load');
    await controller.watchDecision();
    const afterWatch = requireCareer(controller.view).season.statLine;
    if (afterWatch === null) throw new Error('Expected a stat line after the watched game');
    expect(Number(afterWatch.gamesPlayed)).toBe(1);

    // The line equals the committed box for the controlled athlete.
    const universe = await repository.open(UNIVERSE_ID);
    if (universe === null) throw new Error('Expected the saved universe');
    const playerId = universe.career?.controlledPlayerId;
    if (playerId === undefined) throw new Error('Expected a controlled player');
    const committed = await repository.listGameFactsForPlayer(UNIVERSE_ID, playerId);
    const summed = committed.reduce((total, facts) => {
      const lines = [...facts.playerStats.home, ...facts.playerStats.away];
      return total + (lines.find((line) => line.playerId === playerId)?.points ?? 0);
    }, 0);
    expect(Number(afterWatch.pointsPerGame)).toBeCloseTo(summed, 1);

    // A fast batch must extend the same line, not duplicate it.
    await controller.simulateCareer();
    const afterBatch = requireCareer(controller.view).season.statLine;
    if (afterBatch === null) throw new Error('Expected a stat line after the batch');
    expect(Number(afterBatch.gamesPlayed)).toBeGreaterThanOrEqual(Number(afterWatch.gamesPlayed));
    expect(Number(afterBatch.pointsPerGame)).toBeGreaterThan(0);

    // A cold reload shows the same totals.
    const reloaded = createController(repository).controller;
    await reloaded.load();
    const restored = requireCareer(reloaded.view).season.statLine;
    if (restored === null) throw new Error('Expected a reloaded stat line');
    expect(restored.gamesPlayed).toBe(afterBatch.gamesPlayed);
    expect(restored.pointsPerGame).toBe(afterBatch.pointsPerGame);
    expect(restored.minutesPerGame).toBe(afterBatch.minutesPerGame);
    expect(restored.reboundsPerGame).toBe(afterBatch.reboundsPerGame);
    expect(restored.assistsPerGame).toBe(afterBatch.assistsPerGame);
    reloaded.dispose();
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 120_000);

test('defers a stat line read from another season until the next refresh', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-stat-line-rollover'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    let rolledOver = false;
    const racing = repositoryWith(repository, {
      readPlayerSeasonFacts: async (universeId: string, playerId: string) => {
        const read = await repository.readPlayerSeasonFacts(universeId, playerId);
        if (read === null || !rolledOver) return read;
        return {
          ...read,
          universe: {
            ...read.universe,
            seasonKey: NEXT_SEASON,
            seasonNumber: 2,
            nextFixtureIndex: 0,
            revision: 0,
          },
          regularSeasonGames: [],
          playoffGames: [],
        };
      },
    });
    const { controller } = createController(racing);
    await reachCareer(controller);
    await controller.simulateCareer();
    const decision = requireCareer(controller.view).season.decision;
    if (decision === null) throw new Error('Expected a pending decision');
    controller.selectApproach('scoring-load');
    await controller.watchDecision();
    const committed = requireCareer(controller.view).season.statLine;
    if (committed === null) throw new Error('Expected a committed stat line');
    expect(Number(committed.gamesPlayed)).toBe(1);

    // Another tab rolls the save over while this refresh reads the athlete's
    // facts. The displayed season is still the former one, so the line must be
    // withheld instead of shown as the former season's totals.
    rolledOver = true;
    await controller.load();
    const deferred = requireCareer(controller.view);
    expect(deferred.universe.seasonLabel).toBe('2025-26');
    expect(deferred.season.statLine).toBeNull();

    // The next normal refresh reads the line against the displayed season again.
    rolledOver = false;
    await controller.load();
    const restored = requireCareer(controller.view).season.statLine;
    expect(restored).not.toBeNull();
    expect(restored?.gamesPlayed).toBe('1');
    expect(restored?.pointsPerGame).toBe(committed.pointsPerGame);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 120_000);

test('watches the pending decision and commits the same facts as fast simulation', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-watch'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const { controller, worker } = createController(repository);
    await reachCareer(controller);
    await controller.simulateCareer();
    const decision = requireCareer(controller.view).season.decision;
    if (decision === null) throw new Error('Expected a pending decision');
    const universe = await repository.open(UNIVERSE_ID);
    if (universe === null) throw new Error('Expected the saved universe');

    controller.selectApproach('creation-load');
    await controller.watchDecision();
    const watched = requireCareer(controller.view);
    expect(watched.season.decision).toBeNull();
    expect(controller.playback).not.toBeNull();
    expect(worker.watchedFixtures).toBe(1);

    const fixtureId = watched.season.lastResult?.fixture.id;
    const savedFixture = universe.fixtures.find((entry) => entry.fixtureId === fixtureId);
    if (savedFixture === undefined) throw new Error('Expected the watched fixture');
    const committed = await repository.getGameFacts(UNIVERSE_ID, savedFixture.fixtureId);
    if (committed === null) throw new Error('Expected committed watched facts');
    const fastRequest = buildHoopLegacySeasonFixtureRequest({
      universe,
      fixture: savedFixture,
      approach: 'creation-load',
    });
    const fast = hoopLegacyGameFactsFromSimulation(
      fastRequest,
      simulateHoopLegacyHealthFixture(fastRequest.input, createEngineContext(), {
        dayOffset: fastRequest.dayOffset,
      }),
    );
    expect(committed.homePoints).toBe(fast.homePoints);
    expect(committed.awayPoints).toBe(fast.awayPoints);
    expect(committed.playerStats).toEqual(fast.playerStats);

    controller.dismissPlayback();
    expect(controller.playback).toBeNull();
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('reopens an active career from the pinned save without packaged data', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-reload'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const first = createController(repository).controller;
    await reachCareer(first, { firstName: 'Reload', lastName: 'Rookie' });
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
      createWorker: () => createEngineHoopLegacyWorker(),
    });
    await offline.load();
    const reloaded = requireCareer(offline.view);
    expect(reloaded.universe.career?.displayName).toBe('Reload Rookie');
    expect(reloaded.universe.career?.placementLabel).toContain('Drafted');
    expect(reloaded.season.stage).toBe('regular-season');
    expect(rosterLoads).toBe(0);
    expect(profileLoads).toBe(0);
    offline.dispose();
  } finally {
    await db.delete();
    db.close();
  }
});

test('stops an undrafted prospect at a durable offer, reloads the offers, then signs', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-undrafted'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const first = createController(repository, { initialBuild: WEAK_BUILD }).controller;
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

    const reopened = createController(repository).controller;
    await reopened.load();
    expect(reopened.view.phase).toBe('draft');
    expect(reopened.draftView?.offers).toEqual(offers);

    const offer = offers[0];
    if (offer === undefined) throw new Error('Expected a stored offer');
    await reopened.signUndrafted(offer.franchiseId, offer.contractKind);
    const career = requireCareer(reopened.view);
    expect(career.universe.career?.placementLabel).toContain('Signed');
    expect(career.universe.career?.team.id).toBe(offer.franchiseId);
    expect(await repository.open(UNIVERSE_ID)).toMatchObject({
      career: { status: 'active' },
    });

    await reopened.load();
    expect(requireCareer(reopened.view).universe.career?.team.id).toBe(offer.franchiseId);
    expect(reopened.draftView).toBeNull();
    reopened.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 20_000);

test('retrying after a committed signing reuses the stored offer and opens the career', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-signing-retry'));
  await db.open();
  try {
    const real = createHoopLegacyUniverseRepository(db);
    let failAfterCommit = true;
    const repository = repositoryWith(real, {
      commitUndraftedSigning: async (input: Parameters<typeof real.commitUndraftedSigning>[0]) => {
        const result = await real.commitUndraftedSigning(input);
        if (failAfterCommit) {
          failAfterCommit = false;
          throw new Error('connection lost after commit');
        }
        return result;
      },
    });
    const controller = createController(repository, { initialBuild: WEAK_BUILD }).controller;

    await controller.load();
    controller.selectEra('2020s');
    await controller.continueFromSetup();
    await controller.startCareer();
    expect(controller.view.phase).toBe('draft');
    const offer = controller.draftView?.offers[0];
    if (offer === undefined) throw new Error('Expected a stored offer');

    await controller.signUndrafted(offer.franchiseId, offer.contractKind);
    expect(controller.view.phase).toBe('draft');
    expect(controller.draftView?.error?.recoverable).toBe(true);
    expect(await db.hoopLegacyCommands.count()).toBe(2);

    await controller.retry();
    const career = requireCareer(controller.view);
    expect(career.universe.career?.team.id).toBe(offer.franchiseId);
    expect(controller.draftView).toBeNull();
    expect((await real.open(UNIVERSE_ID))?.career).toMatchObject({
      status: 'active',
      placement: { kind: 'signed', franchiseId: offer.franchiseId },
    });
    expect(await db.hoopLegacyCommands.count()).toBe(2);
    const universe = await real.open(UNIVERSE_ID);
    expect(universe?.league?.version).toBe(1);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
});

test('retries a committed season batch without simulating the same games twice', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-season-retry'));
  await db.open();
  try {
    const real = createHoopLegacyUniverseRepository(db);
    let failAfterCommit = true;
    let commits = 0;
    const repository = repositoryWith(real, {
      commitSeasonBatch: async (input: Parameters<typeof real.commitSeasonBatch>[0]) => {
        commits += 1;
        const result = await real.commitSeasonBatch(input);
        if (failAfterCommit) {
          failAfterCommit = false;
          throw new Error('connection lost after commit');
        }
        return result;
      },
    });
    const { controller } = createController(repository);
    await reachCareer(controller);
    await controller.simulateCareer();
    const failed = requireCareer(controller.view);
    expect(failed.season.error).not.toBeNull();
    expect(commits).toBe(1);
    const afterCommit = await real.open(UNIVERSE_ID);
    const factsAfterCommit = await db.hoopLegacyGameFacts.count();
    expect(factsAfterCommit).toBe(afterCommit?.nextFixtureIndex ?? -1);

    await controller.retry();
    const recovered = requireCareer(controller.view);
    expect(recovered.season.error).toBeNull();
    expect(await db.hoopLegacyGameFacts.count()).toBe(factsAfterCommit);
    expect((await real.open(UNIVERSE_ID))?.nextFixtureIndex).toBe(factsAfterCommit);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 20_000);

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

    const { controller } = createController(repository);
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
    await db.delete();
    db.close();
  }
});

test('applies slider, numeric, and step rating edits with exact engine costs, refunds, and clamped feedback', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-rating-edits'));
  await db.open();
  try {
    const { controller } = createController(createHoopLegacyUniverseRepository(db));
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
    /**
     * The engine owns Rise pricing: a point is charged only for the effective
     * gain above the path's free starting profile. Expected spend is rebuilt
     * from the same public builder view and handed to the engine preview, so
     * the web clamp and the engine cost rule are checked against one source.
     */
    const expectedSpend = (key: HoopLegacyRatingKey, value: number): number => {
      const view = builder();
      const height = view.body.measurements.find((entry) => entry.id === 'heightInches');
      const weight = view.body.measurements.find((entry) => entry.id === 'weightLbs');
      const path = view.scouting.path;
      if (
        height?.input == null ||
        weight?.input == null ||
        path == null ||
        view.body.selectedPositionId == null
      ) {
        throw new Error('Expected a complete Rise builder view');
      }
      const ratings = Object.fromEntries(
        view.ratingGroups.flatMap((group) => group.ratings).map((row) => [row.key, row.value]),
      ) as Record<string, number>;
      const preview = previewHoopLegacyBuild(
        {
          displayName: 'Rise Prospect',
          age: view.identity.age,
          positions: [view.body.selectedPositionId as 'SG'],
          heightInches: height.input.value,
          weightLbs: weight.input.value,
          ratings: { ...ratings, [key]: value } as never,
          rise: {
            background: path.backgroundId as 'college',
            standoutTool: path.standoutTool,
            capBreakers: path.breakers.slots
              .map((slot) => slot.rating)
              .filter((rating): rating is HoopLegacyRatingKey => rating !== null),
          },
        },
        { mode: 'rise' },
      );
      return preview.spent;
    };

    expect(ratingOf('threePoint').value).toBeGreaterThanOrEqual(25);
    const startValue = ratingOf('threePoint').value;

    builder().onRatingChange({ key: 'threePoint', value: 68 });
    expect(ratingOf('threePoint').value).toBe(68);
    if (68 <= startValue) {
      expect(builder().budget.spent).toBe(0);
    } else {
      expect(builder().budget.spent).toBe(expectedSpend('threePoint', 68));
      expect(builder().budget.remaining).toBe(800 - expectedSpend('threePoint', 68));
    }

    controller.setStage('future');
    controller.setStage('game');
    expect(ratingOf('threePoint').value).toBe(68);

    const threePointCap = ratingOf('threePoint').max;
    expect(threePointCap).toBeGreaterThan(90);

    builder().onRatingChange({ key: 'threePoint', value: 120 });
    expect(ratingOf('threePoint').value).toBe(threePointCap);
    expect(ratingOf('threePoint').notice).toContain('cap');
    expect(ratingOf('threePoint').notice).toContain(`Kept at ${String(threePointCap)}`);

    builder().onRatingChange({ key: 'threePoint', value: 55 });
    expect(ratingOf('threePoint').value).toBe(55);
    const lowerStart = 55;

    builder().onRatingChange({ key: 'threePoint', delta: -1 });
    expect(ratingOf('threePoint').value).toBe(lowerStart - 1);

    // Spend the budget on the other scoring and playmaking rows up to their caps.
    for (const key of [
      'insideScoring',
      'closeShot',
      'midrange',
      'freeThrow',
      'ballHandling',
      'passing',
    ] as const) {
      builder().onRatingChange({ key, value: ratingOf(key).max });
      expect(ratingOf(key).value).toBe(ratingOf(key).max);
    }
    expect(builder().budget.remaining).not.toBeNull();
    expect(builder().budget.remaining ?? 0).toBeLessThan(800);

    const affordable = ratingOf('threePoint').maxAffordable;
    expect(affordable).toBeGreaterThanOrEqual(ratingOf('threePoint').value);
    builder().onRatingChange({ key: 'threePoint', value: threePointCap });
    expect(ratingOf('threePoint').value).toBe(affordable);
    if (affordable < threePointCap) {
      expect(ratingOf('threePoint').notice).toMatch(/Highest affordable|more budget/);
    }

    // Lowering a rating frees the same engine-priced points again.
    const spentBefore = builder().budget.spent;
    builder().onRatingChange({ key: 'threePoint', value: 40 });
    expect(ratingOf('threePoint').value).toBe(40);
    expect(builder().budget.spent).toBeLessThanOrEqual(spentBefore);
    expect(ratingOf('threePoint').notice).toBeNull();

    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
});

test('creates a custom Lab universe with no budget limit and a legal 7-foot point guard', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-lab-entry'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const controller = createController(repository).controller;
    await controller.load();
    controller.selectEra('2020s');
    controller.selectCareerMode('lab');
    await controller.continueFromSetup();

    expect((await repository.open(UNIVERSE_ID))?.universeKind).toBe('custom');
    const builder = () => {
      const view = controller.builderView;
      if (view === null) throw new Error('Expected the builder view');
      return view;
    };

    expect(builder().entry?.modeLabel).toBe('The Lab');
    expect(builder().entry?.classificationLabel).toBe('Custom league');
    expect(builder().budget.unlimited).toBe(true);
    expect(builder().budget.remaining).toBeNull();
    expect(builder().budget.total).toBeNull();

    controller.setStage('game');
    for (const key of [
      'insideScoring',
      'closeShot',
      'midrange',
      'threePoint',
      'freeThrow',
      'ballHandling',
      'passing',
      'offensiveIq',
      'offensiveRebound',
      'defensiveRebound',
      'perimeterDefense',
      'interiorDefense',
      'steal',
      'block',
      'defensiveIq',
      'speed',
      'strength',
      'vertical',
    ] as const) {
      builder().onRatingChange({ key, value: 90 });
    }

    controller.setPosition('PG');
    controller.setMeasurement({ id: 'heightInches', value: 84 });
    controller.setIdentity({ firstName: 'Lab', lastName: 'Guard' });

    const exhausted = builder();
    expect(exhausted.validation.valid).toBe(true);
    expect(exhausted.budget.spent).toBeGreaterThan(800);
    expect(exhausted.body.measurements[0]?.valueLabel).toContain('7\'0"');
    expect(
      exhausted.ratingGroups
        .flatMap((group) => group.ratings)
        .every((rating) => rating.maxAffordable === 90 && rating.unlimited === true),
    ).toBe(true);

    await controller.startCareer();
    expect(controller.view.phase).toBe('draft');
    const saved = await openHoopLegacyCareer({ universeId: UNIVERSE_ID }, { repository });
    expect(saved?.draft?.setup).toMatchObject({
      mode: 'lab',
      universeClassification: 'custom',
    });
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
});

test('seeds an origin story and submits the same assessment choices', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-origin-entry'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const controller = createController(repository).controller;
    await controller.load();
    controller.selectEra('2020s');
    controller.selectCareerMode('origin-stories');
    controller.selectOriginStory('small-guard-big-stage');
    controller.toggleOriginStoryObjective('small-guard-rotation');
    controller.selectOriginStory('small-guard-big-stage');
    expect(controller.setupView.selectedObjectiveIds).toEqual(['small-guard-rotation']);
    await controller.continueFromSetup();

    const builder = () => {
      const view = controller.builderView;
      if (view === null) throw new Error('Expected the builder view');
      return view;
    };

    expect(builder().entry?.modeLabel).toBe('Origin Stories');
    expect(builder().entry?.story?.title).toBe('Small Guard, Big Stage');
    expect(builder().entry?.story?.objectives.map((objective) => objective.id)).toEqual([
      'small-guard-rotation',
    ]);
    expect(builder().identity.firstName).toBe('Mika');
    expect(builder().identity.lastName).toBe('Reyes');
    expect(builder().validation.valid).toBe(true);

    controller.setStage('future');
    expect(builder().assessment?.status).toBe('complete');
    expect(builder().assessment?.workout?.valueLabel).toMatch(/\/ 100$/);
    expect(builder().assessment?.teamFits?.length).toBeGreaterThan(0);

    controller.setWorkoutFocus('interior-defense');
    controller.setInterviewRole('defensive-anchor');
    controller.setPortrait('portrait_000042');
    expect(builder().assessment?.workoutFocus.selected).toBe('interior-defense');
    expect(builder().assessment?.interviewRole.selected).toBe('defensive-anchor');
    expect(builder().assessment?.interview?.note).toContain('Defensive anchor');

    await controller.startCareer();
    const saved = await openHoopLegacyCareer({ universeId: UNIVERSE_ID }, { repository });
    expect(saved?.draft?.setup).toMatchObject({
      mode: 'origin-stories',
      universeClassification: 'standard',
      story: { id: 'small-guard-big-stage', version: 1 },
      objectiveIds: ['small-guard-rotation'],
      buildProvenance: { source: 'origin-story', portraitId: 'portrait_000042' },
    });
    expect(saved?.draft?.preDraftReport?.choices).toEqual({
      workoutFocus: 'interior-defense',
      interviewRole: 'defensive-anchor',
    });
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
});

test('wraps a completed season into the next one, retires, and reloads the history', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-season-wrap'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const first = createController(repository).controller;
    await reachCareer(first, { firstName: 'Season', lastName: 'Wrap' });
    const firstSeasonKey = requireCareer(first.view).universe.seasonLabel;
    for (let guard = 0; guard < 80; guard += 1) {
      const season = requireCareer(first.view).season;
      if (season.stage === 'complete') break;
      if (season.decision !== null) {
        first.selectApproach('scoring-load');
        await first.simulateDecision();
      } else {
        await first.simulateCareer();
      }
    }
    const complete = requireCareer(first.view);
    expect(complete.season.stage).toBe('complete');
    expect(complete.offseason).not.toBeNull();
    expect(complete.offseason?.status).toBe('active');
    expect(complete.history).toBeNull();

    first.setDevelopmentFocus('shooting');
    first.setVoluntaryRetirement(true);
    expect(requireCareer(first.view).offseason?.actionLabel).toBe('Retire and start next season');
    await first.advanceOffseason();
    const nextSeason = requireCareer(first.view);
    expect(nextSeason.universe.seasonLabel).not.toBe(firstSeasonKey);
    expect(nextSeason.season.stage).toBe('regular-season');
    expect(nextSeason.universe.career?.status).toBe('retired');
    expect(nextSeason.universe.career?.statusLabel).toBe('Retired');
    expect(nextSeason.history?.seasons).toHaveLength(1);
    expect(nextSeason.history?.champions).toHaveLength(1);
    first.dispose();

    const reopened = createController(repository).controller;
    await reopened.load();
    const reloaded = requireCareer(reopened.view);
    expect(reloaded.universe.career?.status).toBe('retired');
    expect(reloaded.season.stage).toBe('regular-season');
    expect(reloaded.history?.seasons[0]?.seasonKey).toBe(firstSeasonKey);
    expect(reloaded.history?.champions[0]?.seasonKey).toBe(firstSeasonKey);
    await reopened.simulateCareer();
    const leagueComplete = requireCareer(reopened.view);
    expect(leagueComplete.season.stage).toBe('complete');
    await reopened.advanceOffseason();
    const continued = requireCareer(reopened.view);
    expect(continued.universe.seasonLabel).not.toBe(leagueComplete.universe.seasonLabel);
    expect(continued.season.stage).toBe('regular-season');
    expect(continued.season.leagueOnly).toBe(true);
    expect(continued.season.statusLabel).toContain('League');
    expect(continued.universe.career?.status).toBe('retired');
    reopened.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 600_000);

test('sends packaged injury profiles and committed health through batched and watched games', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-health-wiring'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const inner = createEngineHoopLegacyWorker();
    const watchedRequests: HoopLegacyFixtureSimulationRequest[] = [];
    const batchRequests: HoopLegacySeasonBatchSimulationRequest[] = [];
    const worker = Object.assign((request: HoopLegacyFixtureSimulationRequest) => inner(request), {
      simulateWatchedFixture: (request: HoopLegacyFixtureSimulationRequest) => {
        watchedRequests.push(request);
        return inner.simulateWatchedFixture(request);
      },
      simulateSeasonBatch: (request: HoopLegacySeasonBatchSimulationRequest) => {
        batchRequests.push(request);
        return inner.simulateSeasonBatch(request);
      },
      simulatePlayoffFixture: (request: Parameters<typeof inner.simulatePlayoffFixture>[0]) =>
        inner.simulatePlayoffFixture(request),
      simulateWatchedPlayoffFixture: (
        request: Parameters<typeof inner.simulateWatchedPlayoffFixture>[0],
      ) => inner.simulateWatchedPlayoffFixture(request),
      dispose: () => {
        inner.dispose();
      },
    }) as unknown as EngineHoopLegacyWorker;
    const healthProfiles = {
      version: 'full-court-health-profile-v1',
      catalogHash: 'a'.repeat(64),
      evidenceHash: 'b'.repeat(64),
      cohorts: {
        'all-players': {
          observedAppearances: 10_000,
          durationCounts: [100, 100, 100, 100],
        },
      },
      players: {},
    } as unknown as FullCourtHealthProfileSet;
    const { controller } = createController(repository, {
      worker,
      loadHealthProfiles: () => Promise.resolve(healthProfiles),
    });
    await reachCareer(controller);
    await controller.simulateCareer();
    const decision = requireCareer(controller.view).season.decision;
    if (decision === null) throw new Error('Expected a pending decision');
    expect(batchRequests.length).toBeGreaterThan(0);
    expect(batchRequests[0]?.injuryProfiles).toEqual(healthProfiles);
    expect(batchRequests[0]?.health).toBeDefined();

    controller.selectApproach('scoring-load');
    await controller.watchDecision();
    expect(watchedRequests).toHaveLength(1);
    expect(watchedRequests[0]?.injuryProfiles).toEqual(healthProfiles);
    expect(watchedRequests[0]?.health).toBeDefined();
    expect(watchedRequests[0]?.futureGameDays?.home).toBeDefined();
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('gates a veteran free agent on an explicit saved offer, survives a stale reload, and resumes the career', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-free-agency'));
  await db.open();
  try {
    const real = createHoopLegacyUniverseRepository(db);
    const setup = createController(real).controller;
    await reachCareer(setup, { firstName: 'Free', lastName: 'Agent' });
    const created = await real.open(UNIVERSE_ID);
    if (created === null || created.career == null) throw new Error('Expected a saved career');
    const baseCareer = created.career;
    setup.dispose();

    const teams = created.pinnedRoster.franchises.map((franchise) => {
      const roster = franchise.players.map((player) => {
        const state: HoopLegacyPlayerState = {
          player: toHoopLegacySimulationPlayer(
            player,
            hoopLegacyPinnedPlayerVersionId(created, franchise.franchiseId, player.playerId),
          ),
          personId: hoopLegacyPersonId(created.seed, player.playerId),
          age: player.age,
          contract: { yearsRemaining: 3, annualSalary: 2_000_000 },
          potentialOverall: null,
          availability: { playerId: player.playerId, available: true },
          development: { bankedPoints: 0, plan: null },
        };
        return state;
      });
      return { franchiseId: franchise.franchiseId, roster };
    });
    const draft = await real.getDraft(UNIVERSE_ID, baseCareer.draftId);
    const prospect = draft?.prospects.find(
      (candidate) => candidate.prospectId === baseCareer.controlledPlayerId,
    );
    if (prospect === undefined) throw new Error('Expected the controlled prospect');
    const freeAgent: HoopLegacyPlayerState = {
      player: prospect.player,
      personId: baseCareer.controlledPersonId,
      age: prospect.age,
      contract: { yearsRemaining: 0, annualSalary: 2_000_000 },
      potentialOverall: prospect.truePotentialOverall,
      availability: { playerId: prospect.player.playerId, available: true },
      development: { bankedPoints: 0, plan: null },
    };

    let stored = hoopLegacyUniverseSchema.parse({
      ...created,
      revision: created.revision + 1,
      league: {
        version: 2,
        teams,
        freeAgents: [freeAgent],
      },
      career: {
        ...baseCareer,
        status: 'free-agent',
        placement: null,
        role: null,
        pendingOffers: [],
        freeAgentOffers: [],
        retirement: null,
      },
    });

    const commands = new Map<string, { kind: string; command: unknown; receipt: unknown }>();
    let commits = 0;
    let failAfterCommit = false;
    const repository = repositoryWith(real, {
      open: () => Promise.resolve(stored),
      getCareerCommand: (commandId: string) => Promise.resolve(commands.get(commandId) ?? null),
      commitFreeAgentSigning: (input: HoopLegacyFreeAgentSigningCommitInput) => {
        commits += 1;
        const existing = commands.get(input.command.commandId);
        if (existing !== undefined) {
          return Promise.resolve({ status: 'replayed', receipt: existing.receipt });
        }
        const career = input.universe.career;
        if (career == null) throw new Error('Expected a signed career');
        const receipt = {
          commandId: input.command.commandId,
          universeId: input.command.universeId,
          revisionBefore: input.command.expectedRevision,
          revisionAfter: input.command.expectedRevision + 1,
          draftId: career.draftId,
          careerId: career.careerId,
          controlledPlayerId: career.controlledPlayerId,
          offerId: input.command.offer.offerId,
          franchiseId: input.command.offer.franchiseId,
          yearsRemaining: input.command.offer.yearsRemaining,
          annualSalary: input.command.offer.annualSalary,
        };
        commands.set(input.command.commandId, {
          kind: 'free-agent-signing',
          command: input.command,
          receipt,
        });
        stored = input.universe;
        if (failAfterCommit) {
          failAfterCommit = false;
          throw new Error('connection lost after commit');
        }
        return Promise.resolve({ status: 'committed', receipt });
      },
    });

    const first = createController(repository).controller;
    await first.load();
    const pending = requireCareer(first.view);
    expect(pending.freeAgency).not.toBeNull();
    const offers = pending.freeAgency?.offers ?? [];
    expect(offers.length).toBeGreaterThan(0);
    expect(pending.freeAgency?.canSign).toBe(false);
    expect(pending.freeAgency?.selectedOfferId).toBeNull();
    expect(commits).toBe(0);
    expect(pending.season.stage).toBe('regular-season');
    first.dispose();

    let clock = 0;
    const nextNow = () => new Date(Date.parse(CREATED_AT) + clock++ * 60_000).toISOString();
    const reopened = createController(repository, { nowIso: nextNow }).controller;
    await reopened.load();
    const reloaded = requireCareer(reopened.view);
    expect(reloaded.freeAgency?.offers.map((offer) => offer.offerId)).toEqual(
      offers.map((offer) => offer.offerId),
    );
    expect(commits).toBe(0);

    const target = offers[1];
    if (target === undefined) throw new Error('Expected a second saved offer');
    reopened.setFreeAgentOffer(target.offerId);
    expect(reopened.careerView?.freeAgency?.selectedOfferId).toBe(target.offerId);
    expect(reopened.careerView?.freeAgency?.canSign).toBe(true);

    stored = hoopLegacyUniverseSchema.parse({ ...stored, revision: stored.revision + 1 });
    await reopened.signFreeAgent();
    const stale = requireCareer(reopened.view);
    expect(commits).toBe(0);
    expect(stale.freeAgency).not.toBeNull();
    expect(stale.freeAgency?.selectedOfferId).toBeNull();
    expect(stale.freeAgency?.error?.message).toContain('changed');

    reopened.setFreeAgentOffer(target.offerId);
    failAfterCommit = true;
    await reopened.signFreeAgent();
    expect(commits).toBe(1);
    const failed = requireCareer(reopened.view);
    expect(failed.freeAgency?.error?.recoverable).toBe(true);
    const committedCommandId = [...commands.keys()][0];
    if (committedCommandId === undefined) throw new Error('Expected a stored command');

    await reopened.retry();
    expect(commits).toBe(1);
    expect([...commands.keys()]).toEqual([committedCommandId]);
    const signed = requireCareer(reopened.view);
    expect(signed.freeAgency).toBeNull();
    expect(signed.universe.career?.status).toBe('active');
    expect(signed.universe.career?.team.id).toBe(target.team.id);
    expect(signed.season.stage).toBe('regular-season');
    expect(signed.season.canSimulateCareer).toBe(true);
    expect(signed.season.simulateLabel).toBe('Simulate career');
    await reopened.retry();
    expect(commits).toBe(1);

    const afterReload = createController(repository, { nowIso: nextNow }).controller;
    await afterReload.load();
    const resumed = requireCareer(afterReload.view);
    expect(resumed.freeAgency).toBeNull();
    expect(resumed.universe.career?.status).toBe('active');
    expect(resumed.universe.career?.team.id).toBe(target.team.id);
    afterReload.dispose();
    reopened.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('seeds the free Rise starting profile, prices edits from it, and stacks breakers on one cap', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-rise-build'));
  await db.open();
  try {
    const { controller } = createController(createHoopLegacyUniverseRepository(db));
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

    // A fresh Rise draft starts on the path's own profile with nothing spent.
    expect(builder().path?.selectedId).toBe('college');
    expect(builder().budget.spent).toBe(0);
    expect(builder().budget.ratingCap).toBeNull();
    expect(builder().scouting.path?.breakers.total).toBe(3);
    expect(builder().scouting.path?.breakers.remaining).toBe(3);
    expect(builder().scouting.path?.label).toBe('College');
    for (const group of builder().ratingGroups) {
      expect(group.readiness).toBeGreaterThan(0);
    }

    // The standout tool is a chooser limited to the path's ready attributes.
    const standoutOptions = builder().scouting.path?.breakers.standoutOptions ?? [];
    expect(standoutOptions.length).toBeGreaterThan(1);
    expect(standoutOptions).toContain('threePoint');
    builder().onStandoutToolChange?.('threePoint');
    expect(builder().scouting.path?.standoutTool).toBe('threePoint');

    // Three breakers on one attribute raise only its cap.
    const currentBefore = ratingOf('threePoint').value;
    const capBefore = ratingOf('threePoint').max;
    builder().onCapBreakerChange?.(0, 'threePoint');
    builder().onCapBreakerChange?.(1, 'threePoint');
    builder().onCapBreakerChange?.(2, 'threePoint');
    expect(builder().scouting.path?.breakers.remaining).toBe(0);
    expect(builder().scouting.path?.breakers.used).toBe(3);
    expect(ratingOf('threePoint').max).toBe(capBefore + 3);
    expect(ratingOf('threePoint').breakerPoints).toBe(3);
    expect(ratingOf('threePoint').value).toBe(currentBefore);
    expect(builder().budget.spent).toBe(0);

    // A fourth allocation is refused, and a slot can be cleared.
    builder().onCapBreakerChange?.(3, 'speed');
    expect(builder().scouting.path?.breakers.used).toBe(3);
    builder().onCapBreakerChange?.(2, null);
    expect(builder().scouting.path?.breakers.remaining).toBe(1);
    expect(ratingOf('threePoint').max).toBe(capBefore + 2);
    expect(ratingOf('threePoint').breakerPoints).toBe(2);

    // Spending points above the free profile charges the engine price, and a
    // step, numeric entry, and slider agree on the value and the spend.
    const target = capBefore + 2;
    const before = ratingOf('threePoint').value;
    builder().onRatingChange({ key: 'threePoint', value: target });
    const afterEntry = ratingOf('threePoint').value;
    const afterEntrySpend = builder().budget.spent;
    expect(afterEntry).toBe(target);
    expect(afterEntrySpend).toBeGreaterThan(0);
    builder().onRatingChange({ key: 'threePoint', delta: -1 });
    expect(ratingOf('threePoint').value).toBe(afterEntry - 1);
    expect(builder().budget.spent).toBeLessThan(afterEntrySpend);
    builder().onRatingChange({ key: 'threePoint', delta: 1 });
    expect(ratingOf('threePoint').value).toBe(afterEntry);
    expect(builder().budget.spent).toBe(afterEntrySpend);
    expect(afterEntry).toBeGreaterThan(before);

    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('keeps a deliberate edit through a background change and never wastes a breaker', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-rise-rebase'));
  await db.open();
  try {
    const { controller } = createController(createHoopLegacyUniverseRepository(db));
    await controller.load();
    controller.selectEra('2020s');
    await controller.continueFromSetup();

    const ratingOf = (key: HoopLegacyRatingKey) => {
      const rating = controller.builderView?.ratingGroups
        .flatMap((group) => group.ratings)
        .find((entry) => entry.key === key);
      if (rating === undefined) throw new Error(`Missing rating ${key}`);
      return rating;
    };

    // Buy six points above the College three-point baseline.
    const baseline = ratingOf('threePoint').value;
    controller.adjustRating({ key: 'threePoint', value: baseline + 6 });
    const bought = ratingOf('threePoint').value;
    expect(bought).toBe(baseline + 6);
    const spentAfterBuy = controller.builderView?.budget.spent ?? 0;
    expect(spentAfterBuy).toBeGreaterThan(0);

    // Untouched rows should stay on the free profile through the change.
    const freeRowBefore = ratingOf('passing').value;

    // Switch to High School at a legal age. The six-point intent survives as an
    // offset above the new free profile, and the spend re-prices from it.
    controller.setIdentity({ age: 18 });
    controller.setBackground('high-school');
    expect(controller.builderView?.path?.selectedId).toBe('high-school');

    // The deliberate edit is preserved as an offset above the new free
    // baseline, and touching nothing else keeps the rest of the sheet free.
    const highSchoolPath = controller.builderView?.scouting.path;
    expect(highSchoolPath?.label).toBe('High School');
    const passingRow = ratingOf('passing');
    expect(passingRow.value).not.toBe(freeRowBefore);
    expect(passingRow.notice).toBeNull();
    expect(controller.builderView?.budget.spent).toBeGreaterThan(0);
    expect(controller.builderView?.budget.spent).toBeLessThanOrEqual(spentAfterBuy);

    // A breaker on an attribute that already reaches the ceiling comes back so
    // the build never keeps a cap point that cannot be used.
    controller.setBackground('college');
    const ceiling = ratingOf('strength').max;
    controller.adjustRating({ key: 'strength', value: ceiling });
    expect(ratingOf('strength').value).toBe(ceiling);

    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('keeps the Rise path label and caps across draft facts and a reload', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-rise-draft'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const { controller } = createController(repository);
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

    controller.setIdentity({ firstName: 'Rise', lastName: 'Prospect' });
    controller.setBackground('g-league');
    controller.setStandoutTool('ballHandling');
    const threePointCap = ratingOf('threePoint').max;
    controller.setCapBreaker(0, 'threePoint');
    controller.setCapBreaker(1, 'threePoint');
    controller.setCapBreaker(2, 'threePoint');

    await controller.startCareer();
    // Draft night is showing; read its rebuilt dossier so the checked label and
    // caps come from the saved facts rather than the live builder.
    expect(controller.view.phase).toBe('draft');
    const saved = await openHoopLegacyCareer({ universeId: UNIVERSE_ID }, { repository });
    const controlledId = saved?.career?.controlledPlayerId;
    const controlled = saved?.draft?.prospects.find(
      (candidate) => candidate.prospectId === controlledId,
    );
    expect(controlled?.riseProfile).toMatchObject({
      background: 'g-league',
      standoutTool: 'ballHandling',
      capBreakers: ['threePoint', 'threePoint', 'threePoint'],
    });
    expect(controlled?.developmentCaps?.threePoint).toBe(threePointCap + 3);

    // The dossier rebuilt from the saved facts keeps the path, its period
    // label, and the caps each breaker supplied.
    const scoutingPath = controller.draftView?.scouting.path;
    expect(scoutingPath?.backgroundId).toBe('g-league');
    expect(scoutingPath?.label).toBe('NBA G League');
    expect(scoutingPath?.breakers.used).toBe(3);
    // A saved fact stores one final cap per attribute, so three stacked slots
    // all report the same raised cap.
    expect(scoutingPath?.breakers.slots.map((slot) => slot.capLabel)).toEqual([
      String(threePointCap + 3),
      String(threePointCap + 3),
      String(threePointCap + 3),
    ]);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('labels a historical background by its period name from creation through the saved draft', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-rise-period'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const historicalRoster = await rosterFor('1990s');
    const historicalProfile = await profileFor('1990s');
    const worker = createEngineHoopLegacyWorker();
    const controller = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(historicalRoster),
      loadProfile: () => Promise.resolve(historicalProfile),
      loadPortraitLibrary: () => Promise.resolve(null),
      loadHealthProfiles: () => Promise.resolve(null),
      createWorker: () => worker,
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    });
    await controller.load();
    controller.selectEra('1990s');
    await controller.continueFromSetup();

    // The 1990s snapshot opens in 1999-00, before the development league and
    // the EuroLeague took those names, so the catalog supplies period labels.
    expect(controller.builderView?.scouting.path).not.toBeNull();
    const options = controller.builderView?.path?.options ?? [];
    const gLeague = options.find((option) => option.id === 'g-league');
    const euro = options.find((option) => option.id === 'euroleague');
    expect(gLeague?.label).toBe('U.S. Minor-League Pro');
    expect(euro?.label).toBe('FIBA EuroLeague');

    controller.setIdentity({ firstName: 'Period', lastName: 'Guard' });
    controller.setBackground('euroleague');
    expect(controller.builderView?.scouting.path?.label).toBe('FIBA EuroLeague');

    await controller.startCareer();
    // The dossier rebuilt from the saved draft facts keeps the period label.
    expect(controller.draftView?.scouting.path?.label).toBe('FIBA EuroLeague');
    expect(controller.draftView?.scouting.path?.backgroundId).toBe('euroleague');
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 30_000);

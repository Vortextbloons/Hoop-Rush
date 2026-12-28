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
  nextHoopLegacySeasonKey,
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
const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';

const MANIFEST = hoopRushManifestSchema.parse(
  await Bun.file(new URL('../../../../static/data/manifest.json', import.meta.url)).json(),
);

// The packaged modern snapshot starts a new season each import, so the
// starting and rollover seasons derive from that saved fact.
const STARTING_SEASON = startingRosterEntryFor(MANIFEST, '2020s')?.seasonKey;
if (STARTING_SEASON === undefined) throw new Error('missing modern starting season');
const NEXT_SEASON = nextHoopLegacySeasonKey(STARTING_SEASON);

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
  story: null,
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
    const { controller } = createController(repository);
    const career = await reachCareer(controller);
    expect(career.universe.name).toBe('Modern League');
    expect(career.universe.leagueLabel).toBe(`Modern · ${STARTING_SEASON}`);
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

    const beforeReload = await repository.openSeason(UNIVERSE_ID);
    expect(beforeReload?.pendingDecision?.decisionId).toBe(decision.decisionId);

    const { controller: reloaded, worker: reloadedWorker } = createController(repository);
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

    // The opener decision queued with no fixtures before it, so the first
    // worker batch only runs once play advances past that stop.
    await reloaded.simulateCareer();
    expect(reloadedWorker.simulatedBatches).toBeGreaterThan(0);
    expect(requireCareer(reloaded.view).season.progress.controlledGamesPlayed).toBeGreaterThan(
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
    const summedSteals = committed.reduce((total, facts) => {
      const lines = [...facts.playerStats.home, ...facts.playerStats.away];
      return total + (lines.find((line) => line.playerId === playerId)?.steals ?? 0);
    }, 0);
    const summedBlocks = committed.reduce((total, facts) => {
      const lines = [...facts.playerStats.home, ...facts.playerStats.away];
      return total + (lines.find((line) => line.playerId === playerId)?.blocks ?? 0);
    }, 0);
    expect(Number(afterWatch.pointsPerGame)).toBeCloseTo(summed, 1);
    expect(Number(afterWatch.stealsPerGame)).toBeCloseTo(summedSteals, 1);
    expect(Number(afterWatch.blocksPerGame)).toBeCloseTo(summedBlocks, 1);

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
    expect(restored.stealsPerGame).toBe(afterBatch.stealsPerGame);
    expect(restored.blocksPerGame).toBe(afterBatch.blocksPerGame);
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
    expect(deferred.universe.seasonLabel).toBe(STARTING_SEASON);
    expect(NEXT_SEASON).not.toBe(STARTING_SEASON);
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

test('declines undrafted offers, banks a rejected tryout, advances the league unsigned, and reloads', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-unsigned-recovery'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const first = createController(repository, { initialBuild: WEAK_BUILD }).controller;
    await first.load();
    first.selectEra('2020s');
    await first.continueFromSetup();
    await first.startCareer();
    expect(first.view.phase).toBe('draft');
    expect(first.draftView?.onDecline).toBeTypeOf('function');

    await first.declineUndrafted();
    const unsigned = requireCareer(first.view);
    expect(unsigned.universe.career?.status).toBe('free-agent');
    expect(unsigned.unsignedRecovery).not.toBeNull();
    expect(unsigned.unsignedRecovery?.remainingAttempts).toBe(3);
    expect(unsigned.unsignedRecovery?.openings.length).toBeGreaterThan(0);
    expect(unsigned.unsignedRecovery?.canAttempt).toBe(true);
    expect(unsigned.unsignedRecovery?.canAdvanceLeague).toBe(true);
    const savedAfterDecline = await repository.open(UNIVERSE_ID);
    expect(savedAfterDecline?.league?.version).toBe(2);
    expect(savedAfterDecline?.career?.status).toBe('free-agent');
    expect(savedAfterDecline?.career?.pendingOffers).toEqual([]);
    first.dispose();

    const reopened = createController(repository).controller;
    await reopened.load();
    const reopenedUnsigned = requireCareer(reopened.view);
    expect(reopenedUnsigned.unsignedRecovery?.remainingAttempts).toBe(3);

    await reopened.attemptUnsignedRecovery();
    const attempted = requireCareer(reopened.view);
    expect(attempted.unsignedRecovery?.attemptsThisSeason).toBe(1);
    expect(attempted.unsignedRecovery?.remainingAttempts).toBe(2);
    expect(attempted.unsignedRecovery?.lastAttempt).not.toBeNull();
    // The weak build is honestly passed over, but the specialist work is banked.
    expect(attempted.unsignedRecovery?.lastAttempt?.outcomeLabel).toBe('Club passed');
    expect(attempted.unsignedRecovery?.lastAttempt?.changeLabel).toContain('→');
    expect(attempted.universe.career?.status).toBe('free-agent');

    await reopened.nextGame();
    const advanced = requireCareer(reopened.view);
    expect(advanced.universe.career?.status).toBe('free-agent');
    expect(advanced.unsignedRecovery?.attemptsThisSeason).toBe(1);
    expect(advanced.season.progress.leagueGamesPlayed).toBeGreaterThan(0);
    reopened.dispose();

    const reloaded = createController(repository).controller;
    await reloaded.load();
    const reloadedUnsigned = requireCareer(reloaded.view);
    expect(reloadedUnsigned.unsignedRecovery?.attempts).toHaveLength(1);
    expect(reloadedUnsigned.unsignedRecovery?.lastAttempt?.outcomeLabel).toBe('Club passed');
    expect(reloadedUnsigned.universe.career?.status).toBe('free-agent');
    const saved = await repository.open(UNIVERSE_ID);
    expect(saved?.career?.unsignedRecoveryAttempts).toHaveLength(1);
    reloaded.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 120_000);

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
    // Normal draft entry now lands on the canonical v2 league, not v1 additions.
    expect(universe?.league?.version).toBe(2);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
});

test('keeps the draft phase while the post-signing refresh is delayed', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-signing-refresh'));
  await db.open();
  try {
    const real = createHoopLegacyUniverseRepository(db);
    let committed = false;
    let releaseRefresh: () => void = () => {};
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    let signalRefreshEntered: () => void = () => {};
    const refreshEntered = new Promise<void>((resolve) => {
      signalRefreshEntered = resolve;
    });
    const repository = repositoryWith(real, {
      commitUndraftedSigning: async (input: Parameters<typeof real.commitUndraftedSigning>[0]) => {
        const result = await real.commitUndraftedSigning(input);
        committed = true;
        return result;
      },
      // The season read only happens inside the journey refresh, so gating it
      // after the commit holds the refresh open without touching the signing
      // command itself.
      openSeason: async (universeId: string) => {
        if (committed) {
          signalRefreshEntered();
          await refreshGate;
        }
        return real.openSeason(universeId);
      },
    });
    const first = createController(repository, { initialBuild: WEAK_BUILD }).controller;

    await first.load();
    first.selectEra('2020s');
    await first.continueFromSetup();
    await first.startCareer();
    expect(first.view.phase).toBe('draft');
    const offer = first.draftView?.offers[0];
    if (offer === undefined) throw new Error('Expected a stored offer');
    first.dispose();

    // Reopen the save the way the probe did: a fresh load lands on the
    // awaiting-signing career with the draft reveal already consumed, so an
    // applied-but-unrefreshed signing would surface as a career error.
    const controller = createController(repository).controller;
    await controller.load();
    expect(controller.view.phase).toBe('draft');

    const signing = controller.signUndrafted(offer.franchiseId, offer.contractKind);
    try {
      await Promise.race([
        refreshEntered,
        new Promise<never>((_resolve, reject) => {
          setTimeout(() => {
            reject(new Error('refresh never reached the season read'));
          }, 15_000);
        }),
      ]);
      // The commit is durable, but the refreshed season has not been applied
      // yet: the player must still see the busy draft night, never a false
      // save error for the not-yet-loaded season.
      expect(controller.view.phase).toBe('draft');
      expect(controller.draftView?.error).toBeNull();
      expect(controller.draftView?.busy).toBe(true);
    } finally {
      releaseRefresh();
    }
    await signing;

    const career = requireCareer(controller.view);
    expect(career.universe.career?.placementLabel).toContain('Signed');
    expect(career.universe.career?.team.id).toBe(offer.franchiseId);
    expect(controller.draftView).toBeNull();
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 20_000);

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
      expect(builder().budget.remaining).toBe(200 - expectedSpend('threePoint', 68));
    }

    controller.setStage('future');
    controller.setStage('game');
    expect(ratingOf('threePoint').value).toBe(68);

    const threePointCap = ratingOf('threePoint').max;
    expect(threePointCap).toBe(72);
    expect(ratingOf('threePoint').cap).toBeGreaterThan(90);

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
      const affordable = ratingOf(key).maxAffordable;
      builder().onRatingChange({ key, value: ratingOf(key).max });
      expect(ratingOf(key).value).toBe(affordable);
    }
    expect(builder().budget.remaining).not.toBeNull();
    expect(builder().budget.remaining ?? 0).toBeLessThan(200);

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
    expect(builder().story).toBeNull();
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

test('stacks Origin Story breakers through the builder, reset, story switch, and reload', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-origin-breakers'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const controller = createController(repository).controller;
    await controller.load();
    controller.selectEra('2020s');
    controller.selectCareerMode('origin-stories');
    controller.selectOriginStory('small-guard-big-stage');
    await controller.continueFromSetup();

    const builder = () => {
      const view = controller.builderView;
      if (view === null) throw new Error('Expected the builder view');
      return view;
    };
    const rows = () => builder().ratingGroups.flatMap((group) => group.ratings);
    const ratingOf = (key: HoopLegacyRatingKey) => {
      const rating = rows().find((entry) => entry.key === key);
      if (rating === undefined) throw new Error(`Missing rating ${key}`);
      return rating;
    };
    const snapshotOf = () => ({
      values: Object.fromEntries(rows().map((row) => [row.key, row.value])) as Record<
        HoopLegacyRatingKey,
        number
      >,
      effective: Object.fromEntries(rows().map((row) => [row.key, row.effectiveValue])) as Record<
        HoopLegacyRatingKey,
        number
      >,
      overall: builder().identity.overall,
      spent: builder().budget.spent,
    });

    const baseline = builder();
    expect(baseline.entry?.modeLabel).toBe('Origin Stories');
    expect(baseline.path).toBeNull();
    expect(baseline.scouting.path).toBeNull();
    expect(baseline.story?.standoutTool).toBe('threePoint');
    expect(baseline.story?.standoutToolLabel).toBe('Three-point');
    expect(baseline.story?.breakers.remaining).toBe(3);
    expect(baseline.validation.valid).toBe(true);
    const baseCap = ratingOf('threePoint').cap;
    if (baseCap == null) throw new Error('Expected a story development cap');
    const unallocated = snapshotOf();

    controller.setStage('game');
    controller.setStoryCapBreaker(0, 'threePoint');
    // A partial allocation is a legal starting build.
    expect(builder().story?.breakers.remaining).toBe(2);
    expect(builder().validation.valid).toBe(true);
    controller.setStoryCapBreaker(1, 'threePoint');
    controller.setStoryCapBreaker(2, 'threePoint');
    const stacked = builder();
    expect(stacked.story?.breakers.remaining).toBe(0);
    expect(stacked.story?.breakers.used).toBe(3);
    expect(stacked.validation.valid).toBe(true);
    expect(ratingOf('threePoint').cap).toBe(baseCap + 3);
    expect(ratingOf('threePoint').breakerPoints).toBe(3);
    // Breakers only move development caps: ratings, effective values, overall,
    // and budget are identical to the unallocated story.
    expect(snapshotOf()).toEqual(unallocated);

    // Reset drops the pending allocation but keeps the story.
    controller.resetBuild();
    expect(builder().story?.breakers.remaining).toBe(3);
    expect(ratingOf('threePoint').cap).toBe(baseCap);

    // A breaker that cannot add a cap point is refused rather than stored.
    controller.setStage('game');
    controller.setStoryCapBreaker(0, 'ballHandling');
    controller.setStoryCapBreaker(1, 'ballHandling');
    controller.setStoryCapBreaker(2, 'ballHandling');
    expect(builder().story?.breakers.used).toBe(2);
    expect(builder().notice).toMatch(/would not add a point/);
    controller.resetBuild();

    // A story switch cannot reuse another story's pending slots.
    controller.setStage('game');
    controller.setStoryCapBreaker(0, 'threePoint');
    controller.selectOriginStory('second-look-lockdown-wing');
    expect(builder().identity.firstName).toBe('Darius');
    expect(builder().story?.breakers.remaining).toBe(3);
    expect(builder().story?.breakers.used).toBe(0);
    controller.selectOriginStory('small-guard-big-stage');
    expect(builder().identity.firstName).toBe('Mika');
    expect(builder().story?.breakers.remaining).toBe(3);

    controller.setStage('game');
    controller.setStoryCapBreaker(0, 'threePoint');
    controller.setStoryCapBreaker(1, 'threePoint');
    controller.setStoryCapBreaker(2, 'threePoint');
    expect(builder().validation.valid).toBe(true);
    await controller.startCareer();
    expect(controller.view.phase).toBe('draft');

    const saved = await openHoopLegacyCareer({ universeId: UNIVERSE_ID }, { repository });
    const draft = saved?.draft;
    const prospect = draft?.prospects.find((entry) => entry.prospectId === draft.userProspectId);
    expect(prospect?.originStoryProfile?.storyId).toBe('small-guard-big-stage');
    expect(prospect?.originStoryProfile?.capBreakers).toEqual([
      'threePoint',
      'threePoint',
      'threePoint',
    ]);
    expect(prospect?.developmentCaps?.threePoint).toBe(baseCap + 3);
    expect(prospect?.riseProfile).toBeUndefined();
    // The authored ratings, effective ratings, and overall are untouched.
    expect(prospect?.player.ratings).toEqual(unallocated.effective);
    expect(prospect?.overall ?? -1).toBe(unallocated.overall ?? -1);

    const reopened = await openHoopLegacyCareer({ universeId: UNIVERSE_ID }, { repository });
    const reloadedDraft = reopened?.draft;
    const reloaded = reloadedDraft?.prospects.find(
      (entry) => entry.prospectId === reloadedDraft.userProspectId,
    );
    expect(reloaded?.originStoryProfile).toEqual(prospect?.originStoryProfile);
    expect(reloaded?.developmentCaps).toEqual(prospect?.developmentCaps);
    expect(reloaded?.player.ratings).toEqual(prospect?.player.ratings);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 30_000);

test('caps Origin Story edits and refunds a rating when its breaker is removed', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-origin-cap'));
  await db.open();
  try {
    const { controller } = createController(createHoopLegacyUniverseRepository(db));
    await controller.load();
    controller.selectEra('2020s');
    controller.selectCareerMode('origin-stories');
    controller.selectOriginStory('small-guard-big-stage');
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

    controller.setStage('game');

    // Block is authored at 25 with a 26 development cap, so an above-cap entry
    // is held at the cap and says why.
    controller.adjustRating({ key: 'block', value: 45 });
    expect(ratingOf('block').value).toBe(26);
    expect(ratingOf('block').max).toBe(26);
    expect(ratingOf('block').notice).toContain('26 cap');
    expect(ratingOf('block').notice).toContain('Kept at 26');

    // A budgeted skill follows the same limit.
    const baseMidrangeCap = ratingOf('midrange').cap;
    if (baseMidrangeCap == null) throw new Error('Expected a story development cap');
    controller.adjustRating({ key: 'midrange', value: baseMidrangeCap + 1 });
    expect(ratingOf('midrange').value).toBe(baseMidrangeCap);
    expect(ratingOf('midrange').notice).toContain(`${String(baseMidrangeCap)} cap`);

    // A breaker raises the cap, so the next point is a legal budgeted gain.
    const spentAtCap = builder().budget.spent;
    controller.setStoryCapBreaker(0, 'midrange');
    expect(ratingOf('midrange').cap).toBe(baseMidrangeCap + 1);
    controller.adjustRating({ key: 'midrange', value: baseMidrangeCap + 1 });
    expect(ratingOf('midrange').value).toBe(baseMidrangeCap + 1);
    expect(builder().budget.spent).toBeGreaterThan(spentAtCap);
    expect(builder().validation.valid).toBe(true);

    // Removing the breaker lowers the cap under the bought point. The rating
    // clamps, the spend returns, and the builder stays valid.
    controller.setStoryCapBreaker(0, null);
    expect(ratingOf('midrange').cap).toBe(baseMidrangeCap);
    expect(ratingOf('midrange').value).toBe(baseMidrangeCap);
    expect(builder().notice).toMatch(/returned to the budget/);
    expect(builder().budget.spent).toBe(spentAtCap);
    expect(builder().validation.valid).toBe(true);

    // A body change moves the effective rating under the fixed story cap, so
    // the same rebase clamps a bought strength point instead of leaving it over.
    const strengthBefore = ratingOf('strength').value;
    controller.setMeasurement({ id: 'weightLbs', value: 260 });
    expect(ratingOf('strength').value).toBeLessThan(strengthBefore);
    expect(builder().notice).toMatch(/returned to the budget/);
    expect(builder().validation.valid).toBe(true);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 30_000);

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

test('commits a custom summer plan, reveals the saved camp after reload, and keeps legacy upgrades', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-custom-summer'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const first = createController(repository).controller;
    await reachCareer(first, { firstName: 'Summer', lastName: 'Plan' });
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
    expect(complete.offseason?.status).toBe('active');
    const plans = complete.offseason?.plans;
    expect(plans).not.toBeNull();
    expect(plans?.options.map((option) => option.planId)).toEqual([
      'run-the-second-unit',
      'earn-a-closing-spot',
      'get-your-legs-back',
      'custom',
    ]);
    expect(plans?.options.some((option) => option.recommended)).toBe(true);
    expect(plans?.contextLabel).toContain('OVR');

    // The manual banked upgrade remains available beside the named plans.
    first.setDevelopmentFocus('shooting');
    first.setUpgradeFocus('shooting');
    first.setUpgradePoints(2);

    first.setOffseasonPlan('custom');
    expect(requireCareer(first.view).offseason?.plans?.selectedPlanId).toBe('custom');
    expect(requireCareer(first.view).offseason?.canAdvance).toBe(false);
    first.toggleCustomFocus('threePoint');
    first.toggleCustomFocus('perimeterDefense');
    expect(requireCareer(first.view).offseason?.plans?.customFocus).toEqual([
      'threePoint',
      'perimeterDefense',
    ]);
    expect(requireCareer(first.view).offseason?.canAdvance).toBe(true);

    await first.advanceOffseason();
    const nextSeason = requireCareer(first.view);
    expect(nextSeason.season.stage).toBe('regular-season');
    expect(nextSeason.offseason).toBeNull();
    const camp = nextSeason.camp;
    expect(camp).not.toBeNull();
    expect(camp?.planLabel).toBe('Custom Plan');
    expect(camp?.skills.map((skill) => skill.label)).toContain('Three-point');
    expect(camp?.healthBefore.label).toBeTruthy();
    expect(camp?.roleAfterLabel).toBeTruthy();
    expect(camp?.pointsEarned).toBeGreaterThanOrEqual(0);
    expect(camp?.pointsSpent).toBeGreaterThanOrEqual(0);

    first.dismissCamp();
    expect(requireCareer(first.view).camp).toBeNull();

    const reopened = createController(repository).controller;
    await reopened.load();
    const reloaded = requireCareer(reopened.view);
    expect(reloaded.camp?.planLabel).toBe('Custom Plan');
    expect(reloaded.camp?.overallBefore).toBe(camp?.overallBefore);
    expect(reloaded.camp?.overallAfter).toBe(camp?.overallAfter);
    expect(reloaded.camp?.ratingChanges).toEqual(camp?.ratingChanges);
    expect(reloaded.camp?.skills).toEqual(camp?.skills);
    reopened.dispose();
    first.dispose();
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

    controller.selectApproach('scoring-load');
    await controller.watchDecision();
    expect(watchedRequests).toHaveLength(1);
    expect(watchedRequests[0]?.injuryProfiles).toEqual(healthProfiles);
    expect(watchedRequests[0]?.health).toBeDefined();
    expect(watchedRequests[0]?.futureGameDays?.home).toBeDefined();

    // The opener decision queued with no fixtures before it, so the first
    // batch request only exists once play advances past that stop.
    await controller.simulateCareer();
    expect(batchRequests.length).toBeGreaterThan(0);
    expect(batchRequests[0]?.injuryProfiles).toEqual(healthProfiles);
    expect(batchRequests[0]?.health).toBeDefined();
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
    expect(builder().story).toBeNull();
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
    const capBefore = ratingOf('threePoint').cap;
    if (capBefore == null) throw new Error('Missing development cap');
    expect(ratingOf('threePoint').max).toBe(80);
    builder().onCapBreakerChange?.(0, 'threePoint');
    builder().onCapBreakerChange?.(1, 'threePoint');
    builder().onCapBreakerChange?.(2, 'threePoint');
    expect(builder().scouting.path?.breakers.remaining).toBe(0);
    expect(builder().scouting.path?.breakers.used).toBe(3);
    expect(ratingOf('threePoint').cap).toBe(capBefore + 3);
    expect(ratingOf('threePoint').breakerPoints).toBe(3);
    expect(ratingOf('threePoint').value).toBe(currentBefore);
    expect(builder().budget.spent).toBe(0);

    // A fourth allocation is refused, and a slot can be cleared.
    builder().onCapBreakerChange?.(3, 'speed');
    expect(builder().scouting.path?.breakers.used).toBe(3);
    builder().onCapBreakerChange?.(2, null);
    expect(builder().scouting.path?.breakers.remaining).toBe(1);
    expect(ratingOf('threePoint').cap).toBe(capBefore + 2);
    expect(ratingOf('threePoint').breakerPoints).toBe(2);

    // Spending points above the free profile charges the engine price, and a
    // step, numeric entry, and slider agree on the value and the spend.
    const target = ratingOf('threePoint').max;
    expect(target).toBe(80);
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

    // Switch to High School at a legal age. Only the deliberate three-point
    // gain carries to the new profile; every untouched row lands on its new
    // free starting rating with no charge.
    controller.setIdentity({ age: 18 });
    controller.setBackground('high-school');
    expect(controller.builderView?.path?.selectedId).toBe('high-school');
    const highSchoolPath = controller.builderView?.scouting.path;
    expect(highSchoolPath?.label).toBe('High School');
    expect(ratingOf('passing').notice).toBeNull();
    // The re-priced build costs far less than the pre-change total, because the
    // untouched rows moved from bought points back to free ones.
    expect(controller.builderView?.budget.spent).toBeLessThan(spentAfterBuy);
    expect(controller.builderView?.budget.spent).toBeGreaterThan(0);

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
    const threePointCap = ratingOf('threePoint').cap;
    if (threePointCap == null) throw new Error('Missing development cap');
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

test('keeps an untouched Rise profile free across a body change', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-rise-body'));
  await db.open();
  try {
    const { controller } = createController(createHoopLegacyUniverseRepository(db));
    await controller.load();
    controller.selectEra('2020s');
    await controller.continueFromSetup();

    expect(controller.builderView?.budget.spent).toBe(0);
    const height = controller.builderView?.body.measurements.find(
      (entry) => entry.id === 'heightInches',
    );
    if (height?.input == null) throw new Error('Expected a height control');
    controller.setIdentity({ firstName: 'Frame', lastName: 'Change' });

    // The frame moves the effective ratings, but the starting profile moves
    // with it, so an untouched build stays at zero spend.
    controller.setMeasurement({ id: 'heightInches', value: height.input.value - 6 });
    expect(controller.builderView?.budget.spent).toBe(0);
    expect(controller.builderView?.validation.valid).toBe(true);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 30_000);

test('orders Rise opportunities by agent priority and carries a chosen showcase into the draft', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-rise-priority'));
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
    controller.setIdentity({ firstName: 'Rise', lastName: 'Priority' });
    controller.setBackground('college');
    controller.setStage('future');

    const early = builder().assessment;
    if (early === null || early === undefined) throw new Error('Expected a pre-draft assessment');
    expect(early.agentPriority?.selected).toBe('early-minutes');
    expect(early.showcase?.skipped).toBe(true);
    expect(early.showcase?.result?.valueLabel).toMatch(/\/ 100$/);

    controller.setAgentPriority('contention');
    const contention = builder().assessment;
    if (contention === null || contention === undefined)
      throw new Error('Expected a pre-draft assessment');
    expect(contention.agentPriority?.selected).toBe('contention');
    const earlyCloseLooks = (early.teamFits ?? [])
      .filter((fit) => fit.closeLook)
      .map((fit) => fit.franchiseId);
    const contentionCloseLooks = (contention.teamFits ?? [])
      .filter((fit) => fit.closeLook)
      .map((fit) => fit.franchiseId);
    expect(earlyCloseLooks).not.toEqual(contentionCloseLooks);
    expect(contention.teamFits?.[0]?.priorityFit).toBeGreaterThanOrEqual(
      contention.teamFits?.[1]?.priorityFit ?? 0,
    );
    expect((contention.teamFits ?? []).every((fit) => typeof fit.reason === 'string')).toBe(true);

    const showcaseOptions = contention.showcase?.options ?? [];
    const chosen = showcaseOptions.find((option) => option.id !== contention.showcase?.defaultId);
    if (chosen === undefined) throw new Error('Expected a non-default showcase decision');
    controller.setShowcaseChoice(chosen.id);
    const chosenView = builder().assessment;
    if (chosenView === null || chosenView === undefined)
      throw new Error('Expected a pre-draft assessment');
    expect(chosenView.showcase?.selectedId).toBe(chosen.id);
    expect(chosenView.showcase?.skipped).toBe(false);
    expect(chosenView.showcase?.result?.note).toBe(chosen.label);

    // The interview is pitched from the prospect's primary: a point guard gets
    // guard roles (no big-man asks), and taking the off-ball role re-reads the
    // team fits instead of restating the lead-creator read.
    const beforeInterview = chosenView;
    const interviewIds = beforeInterview.interviewRole.options.map((option) => option.id);
    expect(interviewIds).toContain('primary-creator');
    expect(interviewIds).toContain('three-and-d');
    expect(interviewIds).not.toContain('defensive-anchor');
    expect(interviewIds).not.toContain('stretch-big');
    expect(beforeInterview.interviewRole.prompt).toContain('clubs ask');
    expect(beforeInterview.interviewRole.prompt).toContain('estimate only');
    const offBallRole = beforeInterview.interviewRole.options.find(
      (option) => option.id === 'three-and-d',
    );
    if (offBallRole === undefined) throw new Error('Expected an off-ball guard interview role');
    controller.setInterviewRole('three-and-d');
    const afterInterview = builder().assessment;
    if (afterInterview === null || afterInterview === undefined)
      throw new Error('Expected a pre-draft assessment');
    expect(afterInterview.interviewRole.selected).toBe('three-and-d');
    expect(afterInterview.interview?.note).toContain(offBallRole.label);
    expect(afterInterview.interview?.note).toContain('strongest read');
    expect(afterInterview.teamFits).not.toEqual(beforeInterview.teamFits);
    const topFitAfter = afterInterview.teamFits?.[0];
    if (topFitAfter === undefined) throw new Error('Expected a team fit after the interview');

    await controller.startCareer();
    expect(controller.view.phase).toBe('draft');
    expect(controller.draftView?.scouting.agentPriority?.id).toBe('contention');
    expect(controller.draftView?.scouting.showcase?.choiceLabel).toBe(chosen.label);
    expect(controller.draftView?.scouting.showcase?.skipped).toBe(false);

    const saved = await openHoopLegacyCareer({ universeId: UNIVERSE_ID }, { repository });
    expect(saved?.draft?.preDraftReport?.agentPriority?.id).toBe('contention');
    expect(saved?.draft?.preDraftReport?.showcase?.choiceId).toBe(chosen.id);
    expect(saved?.draft?.scouting.preDraft?.showcase.choiceId).toBe(chosen.id);
    // The saved report carries the off-ball interview and the re-read team
    // fit it produced, replayed verbatim from the persisted facts.
    expect(saved?.draft?.preDraftReport?.choices.interviewRole).toBe('three-and-d');
    const savedTopRead = (saved?.draft?.preDraftReport?.teamReads ?? []).find(
      (read) => read.franchiseId === topFitAfter.franchiseId,
    );
    expect(savedTopRead).toMatchObject({
      franchiseId: topFitAfter.franchiseId,
      roleNeed: topFitAfter.roleNeed,
      roleFit: topFitAfter.roleFit,
      draftAdjustment: topFitAfter.draftAdjustment,
    });
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('skips the Rise showcase to its position default and reloads the same draft evidence', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-rise-showcase-skip'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const first = createController(repository).controller;
    await first.load();
    first.selectEra('2020s');
    await first.continueFromSetup();

    const builder = () => {
      const view = first.builderView;
      if (view === null) throw new Error('Expected the builder view');
      return view;
    };
    first.setIdentity({ firstName: 'Rise', lastName: 'Skip' });
    first.setBackground('g-league');
    first.setStage('future');
    const assessment = builder().assessment;
    const defaultId = assessment?.showcase?.defaultId;
    if (defaultId === undefined) throw new Error('Expected a showcase default');
    const alternative = assessment?.showcase?.options.find((option) => option.id !== defaultId);
    if (alternative !== undefined) first.setShowcaseChoice(alternative.id);
    first.skipShowcase();

    const skipped = builder().assessment;
    if (skipped === null || skipped === undefined)
      throw new Error('Expected a pre-draft assessment');
    expect(skipped.showcase?.skipped).toBe(true);
    expect(skipped.showcase?.selectedId).toBeNull();
    expect(skipped.showcase?.result?.note).toContain('Skipped');

    await first.startCareer();
    expect(first.view.phase).toBe('draft');
    expect(first.draftView?.scouting.showcase?.skipped).toBe(true);
    const saved = await openHoopLegacyCareer({ universeId: UNIVERSE_ID }, { repository });
    expect(saved?.draft?.preDraftReport?.showcase).toMatchObject({
      skipped: true,
      choiceId: defaultId,
    });
    expect(saved?.draft?.preDraftReport?.choices.showcase).toEqual({ skipped: true });
    first.dispose();

    const reopened = createController(repository).controller;
    await reopened.load();
    // A drafted prospect reopens straight into the career; undrafted saves stay
    // on draft night. Either way the saved pre-draft evidence must be unchanged.
    expect(['draft', 'career']).toContain(reopened.view.phase);
    const reopenedSaved = await openHoopLegacyCareer({ universeId: UNIVERSE_ID }, { repository });
    expect(reopenedSaved?.draft?.scouting.preDraft?.showcase).toMatchObject({
      skipped: true,
      choiceId: defaultId,
    });
    expect(reopenedSaved?.draft?.scouting.preDraft?.showcase.evidence).toEqual(
      saved?.draft?.scouting.preDraft?.showcase.evidence ?? [],
    );
    reopened.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('starts a rotation audition, reloads mid-trial, reviews, and keeps game actions usable', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-audition-flow'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const first = createController(repository).controller;
    const initial = await reachCareer(first);
    expect(initial.audition?.status).toBe('none');
    expect(initial.audition?.canStart).toBe(true);
    expect(initial.audition?.competitors.length).toBeGreaterThan(0);

    await first.startAudition();
    expect(requireCareer(first.view).audition?.status).toBe('active');
    first.dispose();

    const reloaded = createController(repository).controller;
    await reloaded.load();
    expect(requireCareer(reloaded.view).audition?.status).toBe('active');

    for (let step = 0; step < 12; step += 1) {
      const state = requireCareer(reloaded.view);
      if (state.audition?.status === 'ready') break;
      if (state.season.decision !== null) {
        reloaded.selectApproach('scoring-load');
        await reloaded.simulateDecision();
      } else {
        await reloaded.nextGame();
      }
    }
    const ready = requireCareer(reloaded.view);
    if (ready.audition === null || ready.audition === undefined)
      throw new Error('Expected a ready audition');
    expect(ready.audition.status).toBe('ready');
    expect(ready.audition.allowedDecisions.length).toBeGreaterThan(0);
    const decision = ready.audition.allowedDecisions[0]?.decision;
    if (decision === undefined) throw new Error('Expected an allowed review decision');

    await reloaded.reviewAudition(decision);
    const reviewed = requireCareer(reloaded.view);
    expect(reviewed.audition?.status).toBe('completed');
    expect(reviewed.audition?.outcomeLabel).toContain('min / game');

    const gamesBefore = reviewed.season.progress.controlledGamesPlayed;
    if (reviewed.season.decision !== null) {
      reloaded.selectApproach('scoring-load');
      await reloaded.simulateDecision();
    } else {
      await reloaded.nextGame();
    }
    expect(
      requireCareer(reloaded.view).season.progress.controlledGamesPlayed,
    ).toBeGreaterThanOrEqual(gamesBefore);

    await reloaded.reviewAudition(decision);
    expect(requireCareer(reloaded.view).audition?.status).toBe('completed');
    reloaded.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 180_000);

test('opens the Home saved box while the Season read is loading without a second scan', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-box-while-loading'));
  await db.open();
  try {
    const real = createHoopLegacyUniverseRepository(db);
    const listGameFacts = real.listGameFacts.bind(real);
    const getGameFacts = real.getGameFacts.bind(real);
    let factPages = 0;
    let factReads = 0;
    const repository = repositoryWith(real, {
      listGameFacts: (...args: Parameters<typeof real.listGameFacts>) => {
        factPages += 1;
        return listGameFacts(...args);
      },
      getGameFacts: (...args: Parameters<typeof real.getGameFacts>) => {
        factReads += 1;
        return getGameFacts(...args);
      },
    });
    const { controller } = createController(repository);
    await reachCareer(controller);
    await controller.simulateCareer();
    const decision = requireCareer(controller.view).season.decision;
    if (decision === null) throw new Error('Expected a pending decision');
    controller.selectApproach('scoring-load');
    await controller.simulateDecision();
    const committed = requireCareer(controller.view);
    const homeResult = committed.season.lastResult;
    if (homeResult === null) throw new Error('Expected the Home result');
    const universe = await real.open(UNIVERSE_ID);
    if (universe === null) throw new Error('Expected the saved universe');
    const cursor = Math.min(universe.nextFixtureIndex, universe.fixtures.length);
    const expectedPages = Math.ceil(cursor / 100);

    const pagesBefore = factPages;
    const readsBefore = factReads;
    const seasonLoading = controller.selectCareerDestination('season');
    const boxOpening = controller.openSeasonBox(homeResult.fixture.id);
    await Promise.all([seasonLoading, boxOpening]);
    const opened = requireCareer(controller.view);
    expect(opened.destination).toBe('season');
    expect(opened.seasonDestination?.box?.score).toEqual(homeResult.score);
    expect(
      opened.seasonDestination?.results.find((row) => row.fixture.id === homeResult.fixture.id)
        ?.canOpenBox,
    ).toBe(true);
    expect(factPages - pagesBefore).toBe(expectedPages);
    expect(factReads - readsBefore).toBe(1);

    controller.closeSeasonBox();
    const pagesBeforeReopen = factPages;
    const readsBeforeReopen = factReads;
    await controller.openSeasonBox(homeResult.fixture.id);
    expect(requireCareer(controller.view).seasonDestination?.box?.score).toEqual(homeResult.score);
    expect(factPages - pagesBeforeReopen).toBe(0);
    expect(factReads - readsBeforeReopen).toBe(1);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 120_000);

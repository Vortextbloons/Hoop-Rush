import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import {
  hoopLegacyControlledDevelopmentState,
  type HoopLegacyCareerState,
} from '@hoop-rush/application/hoop-legacy';
import {
  hoopLegacyDevelopmentRecapSchema,
  hoopLegacyRiseRatingKeySchema,
  hoopRushManifestSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  seedSchema,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { hoopLegacyOverallOf } from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import HoopLegacyDevelopmentPanel from './HoopLegacyDevelopmentPanel.svelte';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import {
  createEngineHoopLegacyWorker,
  type EngineHoopLegacyWorker,
} from './hoop-legacy-test-worker.js';
import { hoopLegacyDevelopmentRecapViewOf } from './hoop-legacy-season-presenter.js';
import type { HoopLegacyDevelopmentOptionView } from './hoop-legacy-view.js';

const UNIVERSE_ID = 'legacy-controller-test';
const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const NOW = '2026-11-28T12:00:00.000Z';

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

function createController(
  repository: ReturnType<typeof createHoopLegacyUniverseRepository>,
  worker: EngineHoopLegacyWorker = createEngineHoopLegacyWorker(),
): HoopLegacyController {
  return new HoopLegacyController({
    repository,
    universeId: UNIVERSE_ID,
    loadManifest: () => Promise.resolve(MANIFEST),
    loadRoster: () => Promise.resolve(ROSTER),
    loadProfile: () => Promise.resolve(PROFILE),
    loadPortraitLibrary: () => Promise.resolve(null),
    loadHealthProfiles: () => Promise.resolve(null),
    createWorker: () => worker,
    createSeed: () => SEED,
    nowIso: () => NOW,
  });
}

async function reachCareer(controller: HoopLegacyController, name: string): Promise<void> {
  await controller.load();
  controller.selectEra('2020s');
  await controller.continueFromSetup();
  controller.setIdentity({ firstName: name, lastName: 'Development' });
  await controller.startCareer();
  await controller.continueToCareer();
}

function requireCareer(controller: HoopLegacyController): HoopLegacyCareerState {
  if (controller.view.phase !== 'career') {
    throw new Error(`Expected a career view, got ${controller.view.phase}`);
  }
  return controller.view;
}

async function reachDevelopment(
  controller: HoopLegacyController,
): Promise<{ readonly options: readonly HoopLegacyDevelopmentOptionView[] }> {
  let career = requireCareer(controller);
  for (let step = 0; step < 8; step += 1) {
    const offer = career.season.decision?.development ?? null;
    if (offer !== null) return { options: offer.options };
    if (career.season.decision !== null) {
      controller.selectApproach('scoring-load');
      await controller.simulateDecision();
    } else {
      await controller.simulateCareer();
    }
    career = requireCareer(controller);
  }
  throw new Error('no in-season development offer was queued');
}

test(
  'commits a picked skill with the game, shows the real recap on Home and Player, and reloads it',
  async () => {
    installTestEnvironment();
    const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-development-choice'));
    await db.open();
    try {
      const repository = createHoopLegacyUniverseRepository(db);
      const controller = createController(repository);
      await reachCareer(controller, 'Midseason');

      const { options } = await reachDevelopment(controller);
      expect(options.length).toBeGreaterThan(0);
      expect(requireCareer(controller).season.decision?.development?.roleContext).toContain('role');

      const savedBefore = await repository.open(UNIVERSE_ID);
      if (savedBefore === null) throw new Error('missing saved universe');
      const playerBefore = hoopLegacyControlledDevelopmentState(savedBefore);
      if (playerBefore === null) throw new Error('missing controlled player state');
      const overallBefore = hoopLegacyOverallOf(
        playerBefore.player.ratings,
        playerBefore.player.positions,
      );
      const moving =
        options.find(
          (option) =>
            hoopLegacyOverallOf(
              { ...playerBefore.player.ratings, [option.rating]: option.current + option.points },
              playerBefore.player.positions,
            ) !== overallBefore,
        ) ?? options[0];
      if (moving === undefined) throw new Error('missing development option');

      controller.selectApproach('scoring-load');
      controller.selectDevelopment(moving.rating);
      expect(requireCareer(controller).season.decision?.development?.selectedRating).toBe(
        moving.rating,
      );
      await controller.simulateDecision();

      const career = requireCareer(controller);
      const recap = career.season.developmentRecap;
      if (recap === null) throw new Error('missing committed development recap');
      expect(recap.applied).toBe(true);
      expect(recap.skillLabel).toBe(moving.label);
      expect(recap.before).toBe(moving.current);
      expect(recap.after).toBe(moving.current + moving.points);
      expect(recap.overallBefore).toBe(overallBefore);
      expect(recap.overallLabel).toBe(
        `${String(recap.overallBefore)} → ${String(recap.overallAfter)}`,
      );
      expect(career.playerDestination?.developmentRecap).toEqual(recap);

      const savedAfter = await repository.open(UNIVERSE_ID);
      if (savedAfter === null) throw new Error('missing saved universe after choice');
      const stateAfter = hoopLegacyControlledDevelopmentState(savedAfter);
      if (stateAfter === null) throw new Error('missing controlled player after choice');
      expect(stateAfter.player.ratings[moving.rating]).toBe(recap.after);
      expect(stateAfter.player.overall).toBe(recap.overallAfter);

      // No extra stop: the next fixture is a routine game, not another decision.
      expect(career.season.decision).toBeNull();

      const reloaded = createController(repository);
      await reloaded.load();
      const reopened = requireCareer(reloaded);
      expect(reopened.season.developmentRecap).toEqual(recap);
      expect(reopened.playerDestination?.developmentRecap).toEqual(recap);
      const reloadedSaved = await repository.open(UNIVERSE_ID);
      const reloadedState =
        reloadedSaved === null ? null : hoopLegacyControlledDevelopmentState(reloadedSaved);
      expect(reloadedState?.player.ratings[moving.rating]).toBe(recap.after);
      expect(reloadedState?.player.overall).toBe(recap.overallAfter);
      reloaded.dispose();
      controller.dispose();
    } finally {
      await db.delete();
      db.close();
    }
  },
  { timeout: 240_000 },
);

test(
  'skipping the offer commits the game without changing ratings or adding a stop',
  async () => {
    installTestEnvironment();
    const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-development-skip'));
    await db.open();
    try {
      const repository = createHoopLegacyUniverseRepository(db);
      const controller = createController(repository);
      await reachCareer(controller, 'Skipper');

      const { options } = await reachDevelopment(controller);
      const skipped = options[0];
      if (skipped === undefined) throw new Error('missing development option');
      const savedBefore = await repository.open(UNIVERSE_ID);
      if (savedBefore === null) throw new Error('missing saved universe');
      const before = hoopLegacyControlledDevelopmentState(savedBefore);
      if (before === null) throw new Error('missing controlled player state');
      const ratingBefore = before.player.ratings[skipped.rating];

      controller.selectApproach('scoring-load');
      controller.selectDevelopment(skipped.rating);
      controller.selectDevelopment(null);
      const development = requireCareer(controller).season.decision?.development;
      expect(development?.skipped).toBe(true);
      expect(development?.selectedRating).toBeNull();
      await controller.simulateDecision();

      const career = requireCareer(controller);
      expect(career.season.developmentRecap).toBeNull();
      expect(career.playerDestination?.developmentRecap).toBeNull();
      expect(career.season.decision).toBeNull();
      const savedAfter = await repository.open(UNIVERSE_ID);
      const after = savedAfter === null ? null : hoopLegacyControlledDevelopmentState(savedAfter);
      expect(after?.player.ratings[skipped.rating]).toBe(ratingBefore);
      controller.dispose();
    } finally {
      await db.delete();
      db.close();
    }
  },
  { timeout: 240_000 },
);

test(
  'the Watch path commits the same picked skill and saves it for the next game',
  async () => {
    installTestEnvironment();
    const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-development-watch'));
    await db.open();
    try {
      const repository = createHoopLegacyUniverseRepository(db);
      const worker = createEngineHoopLegacyWorker();
      const controller = createController(repository, worker);
      await reachCareer(controller, 'Watcher');

      const { options } = await reachDevelopment(controller);
      const picked = options[0];
      if (picked === undefined) throw new Error('missing development option');
      controller.selectApproach('scoring-load');
      controller.selectDevelopment(picked.rating);
      await controller.watchDecision();

      const career = requireCareer(controller);
      const recap = career.season.developmentRecap;
      if (recap === null) throw new Error('missing watched development recap');
      expect(recap.skillLabel).toBe(picked.label);
      expect(recap.after).toBe(picked.current + picked.points);
      expect(worker.watchedFixtures).toBeGreaterThan(0);
      expect(career.playerDestination?.developmentRecap).toEqual(recap);
      const saved = await repository.open(UNIVERSE_ID);
      const state = saved === null ? null : hoopLegacyControlledDevelopmentState(saved);
      expect(state?.player.ratings[picked.rating]).toBe(recap.after);
      expect(state?.player.overall).toBe(recap.overallAfter);
      controller.dispose();
    } finally {
      await db.delete();
      db.close();
    }
  },
  { timeout: 240_000 },
);

test('the recap states when a skill improves but rounded OVR holds steady', () => {
  const recap = hoopLegacyDevelopmentRecapSchema.parse({
    offerId: 'hl-development-steady',
    playerId: 'player-steady',
    scheduleOrder: 50,
    rating: hoopLegacyRiseRatingKeySchema.parse('threePoint'),
    before: 70,
    after: 73,
    cap: 86,
    points: 3,
    overallBefore: 78,
    overallAfter: 78,
    applied: true,
    reason: 'applied',
    committedAtIso: '2026-11-28T14:00:00.000Z',
  });
  const view = hoopLegacyDevelopmentRecapViewOf(recap);
  expect(view.overallLabel).toBe('78 → 78');
  expect(view.unchangedOverall).toBe(true);
  expect(view.note).toContain('rounded OVR held steady');
  const body = render(HoopLegacyDevelopmentPanel, { props: { recap: view } }).body;
  expect(body).toContain('78 → 78');
  expect(body).toContain('Rounded OVR held steady');
  expect(body).toContain('Three-point +3');
});

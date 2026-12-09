import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES,
  buildHoopLegacySeasonFixtureRequest,
  createHoopLegacyUniverse,
  startHoopLegacyCareer,
} from '@hoop-rush/application/hoop-legacy';
import {
  POSITION_SLOTS,
  eraSimulationProfileSchema,
  hoopRushManifestSchema,
  parseModernRoster,
  seedSchema,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { hoopLegacyStandardPresetBuild } from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import {
  createEngineHoopLegacyWorker,
  type EngineHoopLegacyWorker,
} from './hoop-legacy-test-worker.js';
import type { HoopLegacyCareerState } from './hoop-legacy-view.js';

const UNIVERSE_ID = 'legacy-web-position';
const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';
const NOW = '2026-11-28T14:00:00.000Z';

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
  return eraSimulationProfileSchema.parse(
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
  roster: ModernRoster = ROSTER,
): HoopLegacyController {
  return new HoopLegacyController({
    repository,
    universeId: UNIVERSE_ID,
    loadManifest: () => Promise.resolve(MANIFEST),
    loadRoster: () => Promise.resolve(roster),
    loadProfile: () => Promise.resolve(PROFILE),
    loadPortraitLibrary: () => Promise.resolve(null),
    loadHealthProfiles: () => Promise.resolve(null),
    createWorker: () => worker,
    createSeed: () => SEED,
    nowIso: () => NOW,
  });
}

async function seedCareer(
  repository: ReturnType<typeof createHoopLegacyUniverseRepository>,
  roster: ModernRoster,
): Promise<void> {
  await createHoopLegacyUniverse(
    {
      universeId: UNIVERSE_ID,
      universeKind: 'standard',
      seed: SEED,
      roster,
      profile: PROFILE,
      createdAtIso: CREATED_AT,
    },
    { repository },
  );
  const career = await startHoopLegacyCareer(
    {
      universeId: UNIVERSE_ID,
      expectedRevision: 0,
      commandId: 'web-position-career',
      build: hoopLegacyStandardPresetBuild({ displayName: 'Web Position Rookie' }),
      setup: { mode: 'rise' },
      preDraftChoices: {
        ...HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES,
        priority: 'early-minutes',
        showcase: { skipped: true },
      },
      startedAtIso: STARTED_AT,
    },
    { repository },
  );
  if (career.kind !== 'committed') throw new Error('expected a committed career');
}

function requireCareer(controller: HoopLegacyController): HoopLegacyCareerState {
  if (controller.view.phase !== 'career') {
    throw new Error(`Expected a career view, got ${controller.view.phase}`);
  }
  return controller.view;
}

async function reachDecision(controller: HoopLegacyController): Promise<void> {
  for (let step = 0; step < 10; step += 1) {
    const career = requireCareer(controller);
    if (career.season.decision !== null) return;
    await controller.simulateCareer();
  }
  throw new Error('no pregame decision was queued');
}

test(
  'a cap-free rookie has no assignment card and keeps the approach and simulation actions',
  async () => {
    installTestEnvironment();
    const db = new HoopRushDatabase(testDatabaseName('hl-position-none'));
    await db.open();
    try {
      const repository = createHoopLegacyUniverseRepository(db);
      await seedCareer(repository, ROSTER);
      const controller = createController(repository);
      await controller.load();
      await reachDecision(controller);

      const career = requireCareer(controller);
      const decision = career.season.decision;
      if (decision === null) throw new Error('missing decision');
      const assignment = decision.positionAssignment;
      if (assignment != null) {
        expect(assignment.status).toBe('pending');
        expect(assignment.options).toHaveLength(3);
      }
      expect(decision.options.length).toBeGreaterThan(0);
      expect(decision.canSubmit).toBe(false);

      controller.selectApproach('scoring-load');
      expect(requireCareer(controller).season.decision?.canSubmit).toBe(true);
      await controller.simulateDecision();
      expect(requireCareer(controller).season.decision).toBeNull();
      controller.dispose();
    } finally {
      await db.delete();
      db.close();
    }
  },
  { timeout: 240_000 },
);

test(
  'offers, replies to, and reloads a real assignment, then applies its role and slot to the next fixture',
  async () => {
    installTestEnvironment();
    const db = new HoopRushDatabase(testDatabaseName('hl-position-flow'));
    await db.open();
    try {
      const repository = createHoopLegacyUniverseRepository(db);
      await seedCareer(repository, ROSTER);
      const controller = createController(repository, createEngineHoopLegacyWorker(), ROSTER);
      await controller.load();
      await reachDecision(controller);

      const pending = requireCareer(controller).season.decision?.positionAssignment ?? null;
      if (pending === null) throw new Error('no position assignment offer was queued');
      expect(pending.status).toBe('pending');
      expect(pending.canRespond).toBe(true);
      expect(pending.reasonLabel.length).toBeGreaterThan(0);
      expect(pending.preferredPositionLabel).toBe('Point guard');
      expect(pending.assignedPositionLabel).toBe('Shooting guard');
      expect(pending.options).toHaveLength(3);
      expect(pending.options.every((option) => option.minutesLabel.includes('min / game'))).toBe(
        true,
      );
      expect(pending.options.every((option) => option.tradeOff.length > 0)).toBe(true);
      expect(pending.ahead.some((entry) => entry.displayName.length > 0)).toBe(true);

      // The existing approach and training choices remain live beside the reply.
      controller.selectApproach('scoring-load');
      expect(requireCareer(controller).season.decision?.selectedApproach).toBe('scoring-load');
      expect(requireCareer(controller).season.decision?.canSubmit).toBe(true);

      await controller.respondPositionAssignment('accept-minutes');

      const saved = requireCareer(controller).season.decision?.positionAssignment ?? null;
      if (saved === null) throw new Error('missing saved assignment view');
      expect(saved.status).toBe('resolved');
      expect(saved.coachResponseLabel?.length).toBeGreaterThan(0);
      expect(saved.windowLabel).toContain('controlled games left');
      expect(saved.options).toHaveLength(0);
      expect(saved.canRespond).toBe(false);
      expect(requireCareer(controller).season.decision?.selectedApproach).toBe('scoring-load');

      const reloaded = createController(repository, createEngineHoopLegacyWorker(), ROSTER);
      await reloaded.load();
      const reopened = requireCareer(reloaded).season.decision?.positionAssignment ?? null;
      if (reopened === null) throw new Error('missing reloaded assignment view');
      expect(reopened.status).toBe('resolved');
      expect(reopened.coachResponseLabel).toBe(saved.coachResponseLabel);
      expect(reopened.options).toHaveLength(0);
      expect(reopened.canRespond).toBe(false);
      await reloaded.respondPositionAssignment('prefer-position');
      const persisted = await repository.open(UNIVERSE_ID);
      expect(persisted?.career?.positionAssignment?.response).toBe('accept-minutes');

      const assignment = persisted?.career?.positionAssignment;
      if (assignment === undefined || assignment === null) throw new Error('missing assignment');
      const controlledId = persisted?.career?.controlledPlayerId ?? '';
      expect(persisted?.career?.role).toEqual(assignment.roleAfter);

      reloaded.selectApproach('scoring-load');
      await reloaded.simulateDecision();
      const after = await repository.open(UNIVERSE_ID);
      if (after === null) throw new Error('missing universe after the decision');
      const nextIndex = after.fixtures.findIndex(
        (candidate, index) =>
          index >= after.nextFixtureIndex &&
          (candidate.homeFranchiseId === assignment.offer.franchiseId ||
            candidate.awayFranchiseId === assignment.offer.franchiseId),
      );
      const fixture = after.fixtures[nextIndex];
      if (fixture === undefined) throw new Error('missing next controlled fixture');
      const request = buildHoopLegacySeasonFixtureRequest({ universe: after, fixture, health: {} });
      const side =
        request.input.home.teamId === assignment.offer.franchiseId
          ? request.input.home
          : request.input.away;
      expect(side.rotation?.minuteTargets?.[controlledId]).toBe(
        assignment.roleAfter.minutesPerGame,
      );
      const slot = POSITION_SLOTS.indexOf(assignment.offer.assignedPosition);
      expect(side.rotation?.startingFive?.[slot]).toBe(controlledId);
      expect(requireCareer(reloaded).season.decision).toBeNull();

      reloaded.dispose();
      controller.dispose();
    } finally {
      await db.delete();
      db.close();
    }
  },
  { timeout: 240_000 },
);

import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import { toHoopLegacySimulationPlayer } from '@hoop-rush/application/hoop-legacy';
import {
  hoopRushManifestSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  seedSchema,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type HoopLegacyUniverse,
  type ModernRoster,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { hoopLegacyPositionAssignmentPlan, previewHoopLegacyBuild } from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import { render } from 'svelte/server';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import HoopLegacyRookieBuilderView from './HoopLegacyRookieBuilderView.svelte';
import {
  hoopLegacyBuilderInput,
  hoopLegacyInitialBuilderDraft,
  hoopLegacyRiseRebase,
} from './hoop-legacy-builder-presenter.js';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import { createEngineHoopLegacyWorker } from './hoop-legacy-test-worker.js';

const UNIVERSE_ID = 'legacy-builder-secondary-position';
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

function createController(
  repository: ReturnType<typeof createHoopLegacyUniverseRepository>,
): HoopLegacyController {
  return new HoopLegacyController({
    repository,
    universeId: UNIVERSE_ID,
    loadManifest: () => Promise.resolve(MANIFEST),
    loadRoster: () => Promise.resolve(ROSTER),
    loadProfile: () => Promise.resolve(PROFILE),
    loadPortraitLibrary: () => Promise.resolve(null),
    loadHealthProfiles: () => Promise.resolve(null),
    createWorker: () => createEngineHoopLegacyWorker(),
    createSeed: () => SEED,
    nowIso: () => CREATED_AT,
  });
}

function requireBuilder(controller: HoopLegacyController) {
  const view = controller.builderView;
  if (view === null) throw new Error('expected the rookie builder view');
  return view;
}

/** The drafted club's saved simulation roster, in whichever league shape the save uses. */
function savedRosterOf(universe: HoopLegacyUniverse, franchiseId: string): SimulationPlayer[] {
  if (universe.league?.version === 2) {
    const team = universe.league.teams.find((candidate) => candidate.franchiseId === franchiseId);
    if (team === undefined) throw new Error(`missing saved team ${franchiseId}`);
    return team.roster.map((state) => state.player);
  }
  const franchise = universe.pinnedRoster.franchises.find(
    (candidate) => candidate.franchiseId === franchiseId,
  );
  if (franchise === undefined) throw new Error(`missing pinned team ${franchiseId}`);
  return franchise.players.map((player) => toHoopLegacySimulationPlayer(player));
}

/**
 * One fitting coach context: a single low-workload healthy guard covers SG,
 * so covering SG is a real thin-rotation need rather than an invented one.
 */
function thinnedSgRoster(
  roster: readonly SimulationPlayer[],
  controlledPlayerId: string,
): SimulationPlayer[] {
  let kept = false;
  return roster.map((player) => {
    if (player.playerId === controlledPlayerId || !player.positions.includes('SG')) return player;
    if (!kept) {
      kept = true;
      return {
        ...player,
        overall: 40,
        ratings: Object.fromEntries(
          Object.keys(player.ratings).map((key) => [key, 40]),
        ) as SimulationPlayer['ratings'],
        ...(player.anchors === undefined
          ? {}
          : { anchors: { ...player.anchors, minutesPerGame: 0 } }),
      };
    }
    return {
      ...player,
      overall: 85,
      ratings: Object.fromEntries(
        Object.keys(player.ratings).map((key) => [key, 85]),
      ) as SimulationPlayer['ratings'],
      positions: ['PG'] as const,
    };
  });
}

test(
  'builder secondary flows through the real controller into the saved roster and a fitting coach offer',
  async () => {
    installTestEnvironment();
    const db = new HoopRushDatabase(testDatabaseName('hl-builder-secondary'));
    await db.open();
    try {
      const repository = createHoopLegacyUniverseRepository(db);
      const controller = createController(repository);
      await controller.load();
      controller.selectEra('2020s');
      await controller.continueFromSetup();

      const initial = requireBuilder(controller);
      expect(initial.body.selectedPositionId).toBe('PG');
      expect(initial.body.selectedSecondaryPositionId ?? null).toBeNull();
      // The primary is excluded from the secondary choices.
      expect(initial.body.secondaryPositions?.map((option) => option.id)).toEqual([
        'SG',
        'SF',
        'PF',
        'C',
      ]);

      controller.setIdentity({ firstName: 'Combo', lastName: 'Guard' });
      const ratingsBefore = requireBuilder(controller)
        .ratingGroups.flatMap((group) => group.ratings)
        .map((rating) => rating.value);
      const spentBefore = requireBuilder(controller).budget.spent;
      const pathBefore = requireBuilder(controller).scouting.path?.backgroundId;

      // Drive the choice through the same handler the rendered select calls.
      const onSecondary = requireBuilder(controller).onSecondaryPositionChange;
      expect(onSecondary).toBeTypeOf('function');
      onSecondary?.('PG');
      expect(requireBuilder(controller).body.selectedSecondaryPositionId ?? null).toBeNull();
      onSecondary?.('SG');
      const withSecondary = requireBuilder(controller);
      expect(withSecondary.body.selectedSecondaryPositionId).toBe('SG');
      expect(withSecondary.identity.positionLabel).toBe('Point guard / Shooting guard');
      expect(
        withSecondary.ratingGroups.flatMap((group) => group.ratings).map((rating) => rating.value),
      ).toEqual(ratingsBefore);
      expect(withSecondary.budget.spent).toBe(spentBefore);
      expect(withSecondary.scouting.path?.backgroundId).toBe(pathBefore);

      // Moving the primary onto the secondary clears it; the name edit survives.
      controller.setPosition('SG');
      const cleared = requireBuilder(controller);
      expect(cleared.body.selectedPositionId).toBe('SG');
      expect(cleared.body.selectedSecondaryPositionId ?? null).toBeNull();
      expect(cleared.identity.firstName).toBe('Combo');
      expect(cleared.validation.valid).toBe(true);

      controller.setPosition('PG');
      requireBuilder(controller).onSecondaryPositionChange?.('SG');
      expect(requireBuilder(controller).body.selectedSecondaryPositionId).toBe('SG');

      controller.setStage('body');
      const html = render(HoopLegacyRookieBuilderView, {
        props: requireBuilder(controller),
      }).body;
      expect(html).toContain('Secondary position (optional)');
      expect(html).toContain('Primary only');
      const select = html.match(/<select[^>]*id="hl-secondary-position"[\s\S]*?<\/select>/)?.[0];
      if (select === undefined) throw new Error('missing secondary position select');
      expect(select).toContain('value="SG"');
      expect(select).not.toContain('value="PG"');

      await controller.startCareer();
      await controller.continueToCareer();
      controller.dispose();

      const saved = await repository.open(UNIVERSE_ID);
      if (saved === null) throw new Error('missing saved universe');
      const savedCareer = saved.career;
      if (savedCareer == null) throw new Error('missing saved career');
      const placement = savedCareer.placement;
      const role = savedCareer.role;
      if (placement === null || role === null) throw new Error('expected a drafted placement');
      const controlledId = savedCareer.controlledPlayerId;
      const roster = savedRosterOf(saved, placement.franchiseId);
      const savedPlayer = roster.find((player) => player.playerId === controlledId);
      if (savedPlayer === undefined) throw new Error('missing saved controlled player');
      expect(savedPlayer.positions).toEqual(['PG', 'SG']);
      // The explicit PG primary is durable even though the set sorts PG first anyway.
      expect(savedCareer.primaryPosition).toBe('PG');

      // A reload reads the same saved positions back.
      const reloaded = createController(repository);
      await reloaded.load();
      if (reloaded.view.phase !== 'career') throw new Error('expected a reloaded career');
      const reopened = await repository.open(UNIVERSE_ID);
      if (reopened === null) throw new Error('missing reopened universe');
      const reloadedPlayer = savedRosterOf(reopened, placement.franchiseId).find(
        (player) => player.playerId === controlledId,
      );
      expect(reloadedPlayer?.positions).toEqual(['PG', 'SG']);
      expect(reopened.career?.primaryPosition).toBe('PG');
      reloaded.dispose();

      // The saved secondary position feeds the coach plan in a fitting context.
      const plan = hoopLegacyPositionAssignmentPlan({
        controlledPlayerId: controlledId,
        role,
        roster: thinnedSgRoster(roster, controlledId),
      });
      if (plan === null) throw new Error('expected the coach to need the saved SG cover');
      expect(plan.preferredPosition).toBe('PG');
      expect(plan.assignedPosition).toBe('SG');
      expect(plan.need).toBe('thin-rotation');
    } finally {
      await db.delete();
      db.close();
    }
  },
  { timeout: 120_000 },
);

test('single-position is the default and Lab or duplicate drafts never send a secondary', () => {
  const initial = hoopLegacyInitialBuilderDraft();
  expect(initial.secondaryPosition ?? null).toBeNull();
  expect(hoopLegacyBuilderInput(initial).positions).toEqual([initial.position]);

  const named = { ...initial, firstName: 'Combo', lastName: 'Guard' };
  const multi = { ...named, secondaryPosition: 'SG' as const };
  expect(hoopLegacyBuilderInput(multi).positions).toEqual(['PG', 'SG']);
  const issues = previewHoopLegacyBuild(hoopLegacyBuilderInput(multi), {
    mode: 'rise',
  }).issues.filter((issue) => issue.field === 'positions');
  expect(issues).toEqual([]);

  const duplicate = { ...multi, secondaryPosition: multi.position };
  expect(hoopLegacyBuilderInput(duplicate).positions).toEqual(['PG']);

  const labLike = { ...multi, rise: null, story: null };
  expect(hoopLegacyBuilderInput(labLike).positions).toEqual(['PG']);

  // The reverse combo keeps builder order: SG primary first, PG secondary second.
  const sgPrimary = { ...named, position: 'SG' as const, secondaryPosition: 'PG' as const };
  expect(hoopLegacyBuilderInput(sgPrimary).positions).toEqual(['SG', 'PG']);

  const cleared = hoopLegacyRiseRebase(multi, { position: 'SG' });
  expect(cleared.draft.secondaryPosition ?? null).toBeNull();
  expect(cleared.draft.position).toBe('SG');
  expect(cleared.draft.firstName).toBe('Combo');
  expect(hoopLegacyBuilderInput(cleared.draft).positions).toEqual(['SG']);

  const explicitDuplicate = hoopLegacyRiseRebase(named, {
    secondaryPosition: named.position,
  });
  expect(explicitDuplicate.draft.secondaryPosition ?? null).toBeNull();
});

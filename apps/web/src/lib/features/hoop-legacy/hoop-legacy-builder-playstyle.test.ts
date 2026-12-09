import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  HOOP_LEGACY_PLAYSTYLE_CONTROLS,
  buildHoopLegacySeasonFixtureRequest,
} from '@hoop-rush/application/hoop-legacy';
import {
  canonicalJson,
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
import { previewHoopLegacyBuild } from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import { render } from 'svelte/server';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import HoopLegacyRookieBuilderView from './HoopLegacyRookieBuilderView.svelte';
import { hoopLegacyPlaystyleViewOf } from './hoop-legacy-career-destinations.js';
import {
  hoopLegacyBuilderInput,
  hoopLegacyInitialBuilderDraft,
} from './hoop-legacy-builder-presenter.js';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import { createEngineHoopLegacyWorker } from './hoop-legacy-test-worker.js';
import type { HoopLegacyPlaystyleSnapshot } from '@hoop-rush/application/hoop-legacy';

const UNIVERSE_ID = 'legacy-builder-playstyle';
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

function requireCareerView(controller: HoopLegacyController) {
  const view = controller.careerView;
  if (view === null) throw new Error('expected the career view');
  return view;
}

function controlledPlayerOf(universe: HoopLegacyUniverse): SimulationPlayer {
  const playerId = universe.career?.controlledPlayerId;
  if (playerId === undefined) throw new Error('missing controlled player id');
  const league = universe.league;
  const player =
    league?.version === 1
      ? league.additions.find((entry) => entry.player.playerId === playerId)?.player
      : league?.version === 2
        ? (league.teams
            .flatMap((team) => team.roster)
            .find((entry) => entry.player.playerId === playerId)?.player ??
          league.freeAgents.find((entry) => entry.player.playerId === playerId)?.player)
        : undefined;
  if (player === undefined) throw new Error('missing controlled player');
  return player;
}

test('style overrides are free, clearable, and never reach Lab or Origin inputs', () => {
  const initial = hoopLegacyInitialBuilderDraft();
  expect(hoopLegacyBuilderInput(initial).tendencies).toBeUndefined();
  const derived = previewHoopLegacyBuild(hoopLegacyBuilderInput(initial), { mode: 'rise' });
  expect(derived.spent).toBe(0);

  const styled = { ...initial, tendencies: { shotRate: 44, threePointRate: 5 } };
  const input = hoopLegacyBuilderInput(styled);
  expect(input.tendencies).toEqual({ shotRate: 44, threePointRate: 5 });
  const preview = previewHoopLegacyBuild(input, { mode: 'rise' });
  expect(preview.tendencies.shotRate).toBe(44);
  expect(preview.tendencies.threePointRate).toBe(5);
  // Untouched dials keep the derived values; budget and overall do not move.
  for (const key of ['rimFrequency', 'passRate', 'isolationRate'] as const) {
    expect(preview.tendencies[key]).toBe(derived.tendencies[key]);
  }
  expect(preview.spent).toBe(derived.spent);
  expect(preview.overall).toBe(derived.overall);
  expect(preview.effectiveRatings).toEqual(derived.effectiveRatings);

  // Lab-shaped and Origin-shaped drafts never send overrides, even if set.
  expect(hoopLegacyBuilderInput({ ...styled, rise: null, story: null }).tendencies).toBeUndefined();
  expect(hoopLegacyBuilderInput({ ...styled, rise: null }).tendencies).toBeUndefined();

  // Clearing every override returns the input to the shipped derived shape.
  const cleared = { ...initial, tendencies: {} };
  expect(hoopLegacyBuilderInput(cleared).tendencies).toBeUndefined();
});

test(
  'builder style reaches the draft, a career save commits and reloads, and unchanged stays explicit',
  async () => {
    installTestEnvironment();
    const db = new HoopRushDatabase(testDatabaseName('hl-builder-playstyle'));
    await db.open();
    try {
      const repository = createHoopLegacyUniverseRepository(db);
      const controller = createController(repository);
      await controller.load();
      controller.selectEra('2020s');
      await controller.continueFromSetup();
      controller.setIdentity({ firstName: 'Style', lastName: 'Creator' });

      const before = requireBuilder(controller);
      expect(before.playstyle).not.toBeNull();
      const shotRateDerived = before.playstyle?.controls.find(
        (control) => control.key === 'shotRate',
      );
      if (shotRateDerived === undefined) throw new Error('missing shot-rate control');
      expect(shotRateDerived.statusLabel).toContain('Derived from your build');
      expect(shotRateDerived.canClear).toBe(false);
      const ratingsBefore = before.ratingGroups
        .flatMap((group) => group.ratings)
        .map((rating) => [rating.key, rating.value]);
      const spentBefore = before.budget.spent;
      const remainingBefore = before.budget.remaining;
      const overallBefore = before.identity.overall;

      // Drive the choice through the same handler the rendered sliders call.
      const onPlaystyle = before.onPlaystyleChange;
      expect(onPlaystyle).toBeTypeOf('function');
      onPlaystyle?.({ key: 'shotRate', value: 44 });
      onPlaystyle?.({ key: 'rimFrequency', value: 55 });
      const styled = requireBuilder(controller);
      expect(
        styled.ratingGroups.flatMap((group) => group.ratings).map((r) => [r.key, r.value]),
      ).toEqual(ratingsBefore);
      expect(styled.budget.spent).toBe(spentBefore);
      expect(styled.budget.remaining).toBe(remainingBefore);
      expect(styled.identity.overall).toBe(overallBefore);
      const styledShot = styled.playstyle?.controls.find((c) => c.key === 'shotRate');
      expect(styledShot?.value).toBe(44);
      expect(styledShot?.canClear).toBe(true);
      expect(styledShot?.clearLabel).toContain('Use derived');
      expect(styledShot?.statusLabel).toContain('Custom');

      controller.setStage('game');
      const html = render(HoopLegacyRookieBuilderView, {
        props: requireBuilder(controller),
      }).body;
      expect(html).toContain('How you play the game');
      expect(html).toContain('Shot volume');
      expect(html).toContain('value="44"');
      expect(html).toContain('Use derived');

      // Clearing returns the dial to derived without touching the other dial.
      onPlaystyle?.({ key: 'shotRate', value: null });
      const clearedShot = requireBuilder(controller).playstyle?.controls.find(
        (c) => c.key === 'shotRate',
      );
      expect(clearedShot?.value).toBe(shotRateDerived.value);
      expect(clearedShot?.canClear).toBe(false);
      onPlaystyle?.({ key: 'shotRate', value: 44 });

      await controller.startCareer();
      controller.dispose();

      const saved = await repository.open(UNIVERSE_ID);
      if (saved === null) throw new Error('missing saved universe');
      const drafted = controlledPlayerOf(saved);
      expect(drafted.tendencies.shotRate).toBe(44);
      expect(drafted.tendencies.rimFrequency).toBe(55);
      const career = saved.career;
      if (career == null) throw new Error('missing saved career');
      const draftFacts = await repository.getDraft(UNIVERSE_ID, career.draftId);
      const prospect = draftFacts?.prospects.find(
        (entry) => entry.prospectId === career.controlledPlayerId,
      );
      expect(prospect?.player.tendencies.shotRate).toBe(44);
      expect(prospect?.player.tendencies.rimFrequency).toBe(55);

      // Reopen into the career: the Player panel reads the saved style live.
      const careerController = createController(repository);
      await careerController.load();
      await careerController.continueToCareer();
      const careerView = requireCareerView(careerController);
      const panel = careerView.playerDestination?.playstyle;
      if (panel == null) throw new Error('missing playstyle panel');
      expect(panel.eligible).toBe(true);
      expect(panel.controls.find((c) => c.key === 'shotRate')?.value).toBe(44);
      expect(panel.canSave).toBe(true);

      // An active approach selection survives the style refresh.
      await careerController.simulateCareer();
      expect(requireCareerView(careerController).season.decision).not.toBeNull();
      careerController.selectApproach('scoring-load');

      const newShotRate = 12;
      const revisionBefore = (await repository.open(UNIVERSE_ID))?.revision;
      const ratingsJsonBefore = canonicalJson(drafted.ratings);
      const draftJsonBefore = canonicalJson(draftFacts);
      careerController.setCareerPlaystyleTendency('shotRate', newShotRate);
      await careerController.savePlaystyle();

      const afterSave = requireCareerView(careerController);
      expect(afterSave.season.decision?.selectedApproach).toBe('scoring-load');
      expect(afterSave.playerDestination?.playstyle?.result).toContain('Play style saved');
      expect(afterSave.playerDestination?.playstyle?.result).toContain('44 → 12');
      expect(afterSave.playerDestination?.playstyle?.result).toContain('OVR unchanged');
      expect(
        afterSave.playerDestination?.playstyle?.controls.find((c) => c.key === 'shotRate')
          ?.statusLabel,
      ).toContain('Saved');

      const committed = await repository.open(UNIVERSE_ID);
      if (committed === null) throw new Error('missing committed universe');
      expect(committed.revision).toBe((revisionBefore ?? 0) + 1);
      const updated = controlledPlayerOf(committed);
      expect(updated.tendencies.shotRate).toBe(newShotRate);
      expect(updated.tendencies.rimFrequency).toBe(55);
      expect(canonicalJson(updated.ratings)).toBe(ratingsJsonBefore);
      // Draft evidence is history: the mid-career save never rewrites it.
      expect(canonicalJson(await repository.getDraft(UNIVERSE_ID, career.draftId))).toBe(
        draftJsonBefore,
      );

      // Both game paths build their fixture request from the live roster.
      const franchiseId = career.placement?.franchiseId;
      if (franchiseId === undefined) throw new Error('missing placement');
      const fixture = committed.fixtures.find(
        (entry) => entry.homeFranchiseId === franchiseId || entry.awayFranchiseId === franchiseId,
      );
      if (fixture === undefined) throw new Error('missing fixture');
      const request = buildHoopLegacySeasonFixtureRequest({ universe: committed, fixture });
      const side =
        request.input.home.teamId === franchiseId ? request.input.home : request.input.away;
      expect(
        side.roster.find((player) => player.playerId === career.controlledPlayerId)?.tendencies
          .shotRate,
      ).toBe(newShotRate);
      careerController.dispose();

      // Reload: the saved style is the live style.
      const reloaded = createController(repository);
      await reloaded.load();
      const reloadedPanel = requireCareerView(reloaded).playerDestination?.playstyle;
      expect(reloadedPanel?.controls.find((c) => c.key === 'shotRate')?.value).toBe(newShotRate);

      // Saving the same values reports unchanged and writes nothing.
      await reloaded.savePlaystyle();
      const unchangedView = requireCareerView(reloaded);
      expect(unchangedView.playerDestination?.playstyle?.result).toContain('No change saved');
      expect((await repository.open(UNIVERSE_ID))?.revision).toBe(committed.revision);
      reloaded.dispose();
    } finally {
      await db.delete();
      db.close();
    }
  },
  { timeout: 120_000 },
);

test('an ineligible snapshot renders disabled controls with the save reason', () => {
  const snapshot = {
    universe: null,
    career: null,
    controlledPlayerId: 'p-style',
    tendencies: null,
    overall: null,
    archetype: null,
    controls: HOOP_LEGACY_PLAYSTYLE_CONTROLS.map((control) => ({ ...control, value: null })),
    eligible: false,
    ineligibleReason: 'A retired athlete cannot change style.',
  } as unknown as HoopLegacyPlaystyleSnapshot;
  const view = hoopLegacyPlaystyleViewOf({ snapshot });
  expect(view).not.toBeNull();
  expect(view?.eligible).toBe(false);
  expect(view?.canSave).toBe(false);
  expect(view?.ineligibleReason).toBe('A retired athlete cannot change style.');
  expect(view?.controls).toHaveLength(5);
});

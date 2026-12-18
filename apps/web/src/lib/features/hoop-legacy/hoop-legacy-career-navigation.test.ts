import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  hoopRushManifestSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  seedSchema,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { hoopLegacyLeagueFieldOf } from '@hoop-rush/application/hoop-legacy';
import { hoopLegacyStandings } from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import { createEngineHoopLegacyWorker } from './hoop-legacy-test-worker.js';
import type { HoopLegacyCareerState, HoopLegacyViewState } from './hoop-legacy-view.js';

const UNIVERSE_ID = 'legacy-navigation-test';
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

function requireCareer(view: HoopLegacyViewState): HoopLegacyCareerState {
  if (view.phase !== 'career') throw new Error(`Expected career, got ${view.phase}`);
  return view;
}

async function reachCareer(controller: HoopLegacyController): Promise<HoopLegacyCareerState> {
  await controller.load();
  controller.selectEra('2020s');
  await controller.continueFromSetup();
  controller.setIdentity({ firstName: 'Navigation', lastName: 'Prospect' });
  await controller.startCareer();
  await controller.continueToCareer();
  return requireCareer(controller.view);
}

test('navigates Home, Player, and Season inside one saved career without reopening it', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-navigation'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    let factPages = 0;
    let factReads = 0;
    const pageLimits: number[] = [];
    const listGameFacts = repository.listGameFacts.bind(repository);
    const getGameFacts = repository.getGameFacts.bind(repository);
    repository.listGameFacts = (universeId, offset, limit, seasonKey) => {
      factPages += 1;
      pageLimits.push(limit ?? 50);
      return listGameFacts(universeId, offset, limit, seasonKey);
    };
    repository.getGameFacts = (...args) => {
      factReads += 1;
      return getGameFacts(...args);
    };
    const controller = createController(repository);
    const initial = await reachCareer(controller);
    expect(initial.destination).toBe('home');
    expect(initial.playerDestination?.ratingGroups).toHaveLength(4);
    expect(initial.playerDestination?.historyNote).toContain('Season history is not loaded');
    expect(initial.seasonDestination?.standingsNote).toContain('Standings appear once');
    expect(initial.seasonDestination?.results).toHaveLength(0);
    const rosteredPlayer = ROSTER.franchises[0]?.players[0];
    if (rosteredPlayer === undefined) throw new Error('Expected a rostered player');
    expect(controller.gamecastPlayers[rosteredPlayer.playerId]?.playerExternalId).toBe(
      rosteredPlayer.playerExternalId,
    );
    expect(factPages).toBe(0);

    await controller.selectCareerDestination('player');
    const player = requireCareer(controller.view);
    expect(player.destination).toBe('player');
    expect(player.playerDestination?.displayName).toBe('Navigation Prospect');
    expect(player.universe.name).toBe(initial.universe.name);
    expect(factPages).toBe(0);

    await controller.selectCareerDestination('season');
    const season = requireCareer(controller.view);
    expect(season.destination).toBe('season');
    // The whole controlled calendar is shown before a single game is played.
    expect(season.seasonDestination?.calendar.length).toBe(82);
    expect(season.seasonDestination?.calendarNote).toContain('Games 1–82 of 82');
    expect(season.seasonDestination?.calendar.every((entry) => entry.status === 'upcoming')).toBe(
      true,
    );
    expect(season.seasonDestination?.standingsLabel).toBe('Live');
    expect(season.seasonDestination?.standings.east).toHaveLength(0);
    expect(season.seasonDestination?.box).toBeNull();
    expect(factPages).toBe(0);

    await controller.simulateCareer();
    const pending = requireCareer(controller.view);
    if (pending.season.decision === null) throw new Error('Expected a pending decision');
    controller.selectApproach('scoring-load');
    await controller.simulateDecision();
    const committed = requireCareer(controller.view);
    const homeResult = committed.season.lastResult;
    if (homeResult === null) throw new Error('Expected the committed Home result');

    await controller.selectCareerDestination('season');
    const seasonWithResults = requireCareer(controller.view).seasonDestination;
    if (seasonWithResults == null) throw new Error('Expected the Season destination');
    expect(seasonWithResults.results.length).toBeGreaterThan(0);
    // The newest Season row is Home's own committed result, not a re-fetch.
    expect(seasonWithResults.results[0]?.score).toEqual(homeResult.score);
    expect(seasonWithResults.results[0]?.finalLabel).toBe(homeResult.finalLabel);
    expect(seasonWithResults.statLine).toEqual(committed.season.statLine);
    expect(seasonWithResults.standingsLabel).toBe('Live');
    expect(seasonWithResults.standings.east).toHaveLength(15);
    expect(seasonWithResults.standings.west).toHaveLength(15);
    // Live rows match the engine's own end-of-season accounting on this cursor.
    const committedFacts = (await db.hoopLegacyGameFacts.toArray()).map((row) => row.facts);
    const canonical = hoopLegacyStandings(hoopLegacyLeagueFieldOf(ROSTER), committedFacts);
    const displayed = new Map(
      [...seasonWithResults.standings.east, ...seasonWithResults.standings.west].map((row) => [
        row.team.id,
        row,
      ]),
    );
    for (const row of [...canonical.east, ...canonical.west]) {
      const view = displayed.get(row.teamId);
      expect(view?.wins).toBe(row.wins);
      expect(view?.losses).toBe(row.losses);
      expect(view?.seedLabel).toBe(`No. ${String(row.seed)}`);
      expect(view?.qualified).toBe(row.qualified);
      expect(view?.pointDifferentialLabel).toBe(
        row.pointDifferential > 0
          ? `+${String(row.pointDifferential)}`
          : String(row.pointDifferential),
      );
    }
    expect(seasonWithResults.calendar.length).toBe(82);
    expect(factPages).toBeGreaterThan(0);
    expect(pageLimits.every((limit) => limit > 0 && limit <= 100)).toBe(true);

    // An earlier completed game opens its own saved box with one bounded read.
    const readsBeforeBox = factReads;
    await controller.openSeasonBox(homeResult.fixture.id);
    const withBox = requireCareer(controller.view);
    const box = withBox.seasonDestination?.box;
    if (box === undefined || box === null) throw new Error('Expected the saved box');
    expect(box.score).toEqual(homeResult.score);
    expect(box.homePlayers.length + box.awayPlayers.length).toBeGreaterThanOrEqual(10);
    expect([...box.homePlayers, ...box.awayPlayers].some((player) => player.isControlled)).toBe(
      true,
    );
    expect(withBox.season.lastResult?.score).toEqual(homeResult.score);
    expect(factReads - readsBeforeBox).toBe(1);
    controller.closeSeasonBox();
    expect(requireCareer(controller.view).seasonDestination?.box).toBeNull();

    await controller.selectCareerDestination('home');
    const backHome = requireCareer(controller.view);
    expect(backHome.destination).toBe('home');
    expect(backHome.seasonDestination?.results.map((row) => row.label)).toEqual(['Last game']);
    expect(backHome.season.lastResult?.score).toEqual(homeResult.score);
    expect(backHome.season.canSimulateCareer).toBe(true);

    const readsBeforeHomeBox = factReads;
    await controller.openSeasonBox(homeResult.fixture.id);
    const openedFromHome = requireCareer(controller.view);
    expect(openedFromHome.destination).toBe('season');
    expect(openedFromHome.seasonDestination?.box?.score).toEqual(homeResult.score);
    expect(factReads - readsBeforeHomeBox).toBe(1);
    controller.closeSeasonBox();

    await controller.selectCareerDestination('season');
    const returned = requireCareer(controller.view).seasonDestination;
    expect(returned?.results[0]?.score).toEqual(homeResult.score);
    expect(returned?.box).toBeNull();

    // A cold reload still opens Home with the committed result and actions.
    const reopened = createController(repository);
    await reopened.load();
    const reopenedView = requireCareer(reopened.view);
    expect(reopenedView.destination).toBe('home');
    expect(reopenedView.season.lastResult?.score).toEqual(homeResult.score);
    await reopened.selectCareerDestination('season');
    const reloadedSeason = requireCareer(reopened.view).seasonDestination;
    expect(reloadedSeason?.results[0]?.score).toEqual(homeResult.score);
    expect(reloadedSeason?.standings.east).toHaveLength(15);
    await reopened.openSeasonBox(homeResult.fixture.id);
    expect(requireCareer(reopened.view).seasonDestination?.box?.score).toEqual(homeResult.score);
    reopened.dispose();
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('discards a stale Season read when the saved revision moves during the read', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-season-stale-read'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const controller = createController(repository);
    await reachCareer(controller);
    await controller.simulateCareer();
    const decision = requireCareer(controller.view).season.decision;
    if (decision === null) throw new Error('Expected a pending decision');
    controller.selectApproach('scoring-load');
    await controller.simulateDecision();

    const open = repository.open.bind(repository);
    let openCalls = 0;
    let changeRevision = false;
    repository.open = async (universeId) => {
      const universe = await open(universeId);
      if (changeRevision && universe !== null) {
        openCalls += 1;
        // The page read uses the first open; the identity check uses the second.
        if (openCalls === 2) return { ...universe, revision: universe.revision + 1 };
      }
      return universe;
    };
    changeRevision = true;
    await controller.selectCareerDestination('season');
    changeRevision = false;
    expect(openCalls).toBeGreaterThanOrEqual(2);
    const discarded = requireCareer(controller.view).seasonDestination;
    expect(discarded?.standings.east).toHaveLength(0);
    // Only the Home result survives; no saved-box rows are published.
    expect(discarded?.results.map((row) => row.label)).toEqual(['Last game']);
    expect(discarded?.loading).toBe(false);

    await controller.selectCareerDestination('season');
    const refreshed = requireCareer(controller.view).seasonDestination;
    expect(refreshed?.standings.east).toHaveLength(15);
    expect(refreshed?.results.length).toBeGreaterThan(0);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

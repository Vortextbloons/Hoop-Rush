import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacySeasonSummarySchema,
  hoopRushManifestSchema,
  idSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  playerIdSchema,
  seedSchema,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type HoopLegacyCareerRole,
  type HoopLegacyPlayerTotals,
  type HoopLegacyUniverse,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import { hoopLegacyPlayerStateOf } from './hoop-legacy-career-model.js';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import {
  createEngineHoopLegacyWorker,
  type EngineHoopLegacyWorker,
} from './hoop-legacy-test-worker.js';
import type { HoopLegacyCareerState } from './hoop-legacy-view.js';

const UNIVERSE_ID = 'legacy-controller-cap-breaker';
const NOW = '2026-11-28T12:00:00.000Z';
const COMMITTED_AT = '2026-07-01T00:00:00.000Z';
const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));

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

type Repository = ReturnType<typeof createHoopLegacyUniverseRepository>;

function controllerOf(
  repository: Repository,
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

function requireCareer(controller: HoopLegacyController): HoopLegacyCareerState {
  if (controller.view.phase !== 'career') {
    throw new Error(`Expected a career view, got ${controller.view.phase}`);
  }
  return controller.view;
}

function completedCheckpoint(universe: HoopLegacyUniverse) {
  const [champion, runnerUp] = universe.pinnedRoster.franchises;
  if (champion === undefined || runnerUp === undefined) throw new Error('missing franchises');
  return hoopLegacySeasonCheckpointSchema.parse({
    schemaVersion: 1,
    universeId: universe.universeId,
    seasonKey: universe.seasonKey,
    stage: 'complete',
    pendingDecision: null,
    playoffGamesPlayed: 0,
    championFranchiseId: champion.franchiseId,
    runnerUpFranchiseId: runnerUp.franchiseId,
    summaryId: idSchema.parse('season-summary-cap-breaker'),
    completedAtIso: COMMITTED_AT,
    updatedAtIso: COMMITTED_AT,
  });
}

const ZERO_TOTALS: HoopLegacyPlayerTotals = {
  gamesPlayed: 0,
  gamesStarted: 0,
  seconds: 0,
  points: 0,
  rebounds: 0,
  offRebounds: 0,
  defRebounds: 0,
  assists: 0,
  steals: 0,
  blocks: 0,
  turnovers: 0,
  fouls: 0,
  fgm: 0,
  fga: 0,
  tpm: 0,
  tpa: 0,
  ftm: 0,
  fta: 0,
};

function qualifyingSummary(
  universe: HoopLegacyUniverse,
  playerId: string,
  role: HoopLegacyCareerRole,
) {
  const franchises = universe.pinnedRoster.franchises;
  const rows = franchises.map((franchise, index) => ({
    teamId: franchise.franchiseId,
    displayName: franchise.displayName,
    conference: index < 15 ? ('west' as const) : ('east' as const),
    division: (['atlantic', 'central', 'southeast', 'northwest', 'pacific', 'southwest'] as const)[
      index % 6
    ],
    wins: 41,
    losses: 41,
    conferenceWins: 20,
    conferenceLosses: 20,
    pointsFor: 9000,
    pointsAgainst: 9000,
    pointDifferential: 0,
    seed: (index % 15) + 1,
    qualified: index % 15 < 8,
  }));
  const west = rows.slice(0, 15);
  const east = rows.slice(15);
  const champion = franchises[0];
  const runnerUp = franchises[15];
  if (champion === undefined || runnerUp === undefined) throw new Error('missing franchises');
  const regularSeason: HoopLegacyPlayerTotals = {
    ...ZERO_TOTALS,
    gamesPlayed: 70,
    gamesStarted: 70,
    seconds: 70 * 28 * 60,
    points: 560,
    rebounds: 210,
    assists: 140,
    steals: 105,
    blocks: 20,
    fgm: 210,
    fga: 490,
    tpm: 70,
    tpa: 210,
    ftm: 70,
    fta: 90,
  };
  return hoopLegacySeasonSummarySchema.parse({
    schemaVersion: HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
    summaryId: idSchema.parse('season-summary-cap-breaker'),
    universeId: universe.universeId,
    seasonKey: universe.seasonKey,
    completedAtIso: COMMITTED_AT,
    championFranchiseId: champion.franchiseId,
    runnerUpFranchiseId: runnerUp.franchiseId,
    standings: {
      west,
      east,
      qualifiedTeamIds: [...west.slice(0, 8), ...east.slice(0, 8)].map((row) => row.teamId),
    },
    awards: {
      schemaVersion: HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
      mvp: null,
      defensivePlayerOfTheYear: null,
      sixthManOfTheYear: null,
      scoringChampion: null,
      finalsMvp: null,
      allLeagueFirst: [],
      allLeagueSecond: [],
      leaders: {
        scoring: [],
        rebounding: [],
        assists: [],
        steals: [],
        blocks: [],
        threes: [],
      },
    },
    controlledPlayer: {
      playerId: playerIdSchema.parse(playerId),
      displayName: 'Cap Breaker',
      franchiseId: universe.career?.placement?.franchiseId ?? null,
      role,
      seasonKey: universe.seasonKey,
      regularSeason,
      playoffs: { ...ZERO_TOTALS },
      totals: regularSeason,
      career: {
        regularSeason,
        playoffs: { ...ZERO_TOTALS },
        totals: regularSeason,
      },
    },
    teamRecord: null,
  });
}

function withCompletedSeason(
  repository: Repository,
  universe: HoopLegacyUniverse,
  playerId: string,
  role: HoopLegacyCareerRole,
): Repository {
  const checkpoint = completedCheckpoint(universe);
  const summary = qualifyingSummary(universe, playerId, role);
  // A completed season in which the athlete held a rotation role; the engine
  // recomputes the qualification from these committed facts.
  const originalRole = universe.career?.role ?? null;
  const withRole = (value: HoopLegacyUniverse, nextRole: HoopLegacyCareerRole | null) => ({
    ...value,
    career: value.career === null ? null : { ...value.career, role: nextRole },
  });
  return new Proxy(repository, {
    get(target, property, receiver) {
      if (property === 'open') {
        return (universeId: string) =>
          repository
            .open(universeId)
            .then((value) => (value === null ? null : withRole(value, role)));
      }
      if (property === 'openSeason') return () => Promise.resolve(checkpoint);
      if (property === 'getSeasonSummary') return () => Promise.resolve(summary);
      // Commit against the real saved role so only the breaker facts change.
      if (property === 'commitEarnedCapBreaker' || property === 'commitCapBreakerSpend') {
        return (input: { readonly universe: HoopLegacyUniverse }) =>
          (Reflect.get(target, property, receiver) as (...args: unknown[]) => unknown).call(
            target,
            {
              ...input,
              universe: withRole(input.universe, originalRole),
            },
          );
      }
      const value: unknown = Reflect.get(target, property, receiver);
      return typeof value === 'function'
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}

test(
  'claims an earned breaker from the saved season, spends it once, and reloads unchanged ratings',
  async () => {
    installTestEnvironment();
    const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-cap-breaker-controller'));
    await db.open();
    try {
      const repository = createHoopLegacyUniverseRepository(db);
      const controller = controllerOf(repository);
      await controller.load();
      controller.selectEra('2020s');
      await controller.continueFromSetup();
      controller.setIdentity({ firstName: 'Cap', lastName: 'Breaker' });
      await controller.startCareer();
      await controller.continueToCareer();

      // An ordinary save with no completed season and no grant stays quiet.
      expect(requireCareer(controller).playerDestination?.capBreakers ?? null).toBeNull();

      const savedBefore = await repository.open(UNIVERSE_ID);
      if (savedBefore === null) throw new Error('missing saved universe');
      const career = savedBefore.career;
      if (career === null || career === undefined) throw new Error('missing saved career');
      const playerBefore = hoopLegacyPlayerStateOf(savedBefore, career.controlledPlayerId);
      if (playerBefore === null) throw new Error('missing controlled player');
      const ratingBefore = { ...playerBefore.player.ratings };
      const overallBefore = playerBefore.player.overall;
      const role = { assignment: 'rotation' as const, minutesPerGame: 28 };

      const qualifyingRepository = withCompletedSeason(
        repository,
        savedBefore,
        career.controlledPlayerId,
        role,
      );
      const reloaded = controllerOf(qualifyingRepository);
      await reloaded.load();
      const offered = requireCareer(reloaded).playerDestination?.capBreakers ?? null;
      if (offered === null) throw new Error('expected the real earned offer');
      expect(offered.earnedLabel).toContain('Perimeter defense');
      expect(offered.canClaim).toBe(true);
      expect(offered.attributes.every((attribute) => attribute.cap < 99)).toBe(true);

      await reloaded.claimCapBreaker();
      const claimedView = requireCareer(reloaded).playerDestination?.capBreakers ?? null;
      if (claimedView === null) throw new Error('expected a grant after claiming');
      expect(claimedView.result).toContain('Earned ·');
      expect(claimedView.earnedLabel).toBeNull();
      expect(claimedView.grants).toHaveLength(1);
      const claimedSaved = await repository.open(UNIVERSE_ID);
      expect(claimedSaved?.career?.capBreakerGrants).toHaveLength(1);
      expect(claimedSaved?.revision).toBe(savedBefore.revision + 1);

      const rating = claimedView.selectedRating;
      if (rating === null) throw new Error('expected a non-ceiling attribute');
      reloaded.selectCapBreakerRating(rating);
      await reloaded.spendCapBreaker();
      const spentView = requireCareer(reloaded).playerDestination?.capBreakers ?? null;
      if (spentView === null) throw new Error('expected the cap-breaker view after spending');
      expect(spentView.result).toContain('cap ');
      expect(spentView.result).toContain('unchanged');
      expect(spentView.grants[0]?.spentLabel).not.toBeNull();

      const savedAfter = await repository.open(UNIVERSE_ID);
      if (savedAfter === null) throw new Error('missing saved universe after spend');
      const playerAfter = hoopLegacyPlayerStateOf(savedAfter, career.controlledPlayerId);
      if (playerAfter === null) throw new Error('missing controlled player after spend');
      const capBefore = playerBefore.developmentCaps?.[rating] ?? 0;
      expect(playerAfter.developmentCaps?.[rating]).toBe(capBefore + 1);
      expect(playerAfter.player.ratings).toEqual(ratingBefore);
      expect(playerAfter.player.overall).toBe(overallBefore);
      expect(savedAfter.revision).toBe(savedBefore.revision + 2);

      // A fresh controller reads the grant and the cap from IndexedDB.
      const reopened = controllerOf(repository);
      await reopened.load();
      const reopenedView = requireCareer(reopened).playerDestination?.capBreakers ?? null;
      if (reopenedView === null) throw new Error('expected the saved grant after reload');
      expect(reopenedView.grants[0]?.spentLabel).toContain('cap ');
      expect(reopenedView.selectedGrantId).toBeNull();
      expect(reopenedView.result).toBeNull();
      const reloadedSaved = await repository.open(UNIVERSE_ID);
      const reloadedPlayer =
        reloadedSaved === null
          ? null
          : hoopLegacyPlayerStateOf(reloadedSaved, career.controlledPlayerId);
      expect(reloadedPlayer?.developmentCaps?.[rating]).toBe(capBefore + 1);
      expect(reloadedPlayer?.player.ratings).toEqual(ratingBefore);
      expect(reloadedPlayer?.player.overall).toBe(overallBefore);
      reopened.dispose();
      reloaded.dispose();
      controller.dispose();
    } finally {
      await db.delete();
      db.close();
    }
  },
  { timeout: 240_000 },
);

import {
  hoopLegacyGameFactsSchema,
  type EraSimulationProfile,
  type HoopLegacyGameFacts,
  type HoopLegacyScheduledFixture,
  type HoopLegacyUniverse,
  type ModernRosterFranchise,
  type ModernRosterPlayer,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import type {
  HoopLegacyFixtureInput,
  HoopLegacyFixtureResult,
  HoopLegacyLeagueField,
} from '@hoop-rush/engine';
import type { HoopLegacyFixtureSimulationRequest } from './ports.ts';

/** The packaged modern era profile every foundation fixture must use. */
export const HOOP_LEGACY_MODERN_ERA_ID = '2020s';

export function hoopLegacyLeagueFieldOf(roster: {
  readonly franchises: readonly ModernRosterFranchise[];
}): HoopLegacyLeagueField[] {
  return roster.franchises.map((franchise) => ({
    teamId: franchise.franchiseId,
    displayName: franchise.displayName,
  }));
}

export function requireHoopLegacyModernProfile(
  universe: Pick<HoopLegacyUniverse, 'seasonKey'>,
  profile: EraSimulationProfile,
): EraSimulationProfile {
  if (profile.eraId !== HOOP_LEGACY_MODERN_ERA_ID) {
    throw new Error(
      `hoop legacy: fixtures require the ${HOOP_LEGACY_MODERN_ERA_ID} era profile (got ${profile.eraId})`,
    );
  }
  if (!profile.seasons.includes(universe.seasonKey)) {
    throw new Error(
      `hoop legacy: era profile ${profile.profileVersion} does not cover ${universe.seasonKey}`,
    );
  }
  return profile;
}

/**
 * Converts one source roster row into the shared simulation player shape. The
 * packaged player ID is already the canonical stable ID (`p-<externalId>`), so
 * every fixture, box score, and reload references the same identity.
 */
export function toHoopLegacySimulationPlayer(player: ModernRosterPlayer): SimulationPlayer {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    positions: player.positions.playable,
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    ratings: player.ratings,
    tendencies: player.tendencies,
  };
}

function franchiseOf(universe: HoopLegacyUniverse, franchiseId: string): ModernRosterFranchise {
  const franchise = universe.pinnedRoster.franchises.find(
    (candidate) => candidate.franchiseId === franchiseId,
  );
  if (franchise === undefined) {
    throw new Error(`hoop legacy: pinned roster is missing franchise ${franchiseId}`);
  }
  return franchise;
}

function teamInputOf(
  universe: HoopLegacyUniverse,
  franchiseId: string,
): HoopLegacyFixtureInput['home'] {
  const franchise = franchiseOf(universe, franchiseId);
  return {
    teamId: franchise.franchiseId,
    displayName: franchise.displayName,
    roster: franchise.players.map(toHoopLegacySimulationPlayer),
  };
}

export function buildHoopLegacyFixtureSimulationRequest(input: {
  readonly universe: HoopLegacyUniverse;
  readonly fixture: HoopLegacyScheduledFixture;
  readonly profile: EraSimulationProfile;
}): HoopLegacyFixtureSimulationRequest {
  const { universe, fixture } = input;
  const profile = requireHoopLegacyModernProfile(universe, input.profile);
  const fixtureInput: HoopLegacyFixtureInput = {
    schemaVersion: 1,
    runSeed: universe.seed,
    fixtureId: fixture.fixtureId,
    gameNumber: fixture.scheduleOrder + 1,
    dataVersion: universe.source.dataVersion,
    profile,
    home: teamInputOf(universe, fixture.homeFranchiseId),
    away: teamInputOf(universe, fixture.awayFranchiseId),
  };
  return {
    seasonKey: universe.seasonKey,
    fixture,
    input: fixtureInput,
  };
}

function playerStatsOf(
  players: HoopLegacyFixtureResult['result']['home']['players'],
): HoopLegacyGameFacts['playerStats']['home'] {
  return players.map((player) => ({
    playerId: player.playerId,
    started: player.startedGame,
    seconds: player.seconds,
    points: player.points,
    rebounds: player.rebounds.total,
    offRebounds: player.rebounds.offensive,
    defRebounds: player.rebounds.defensive,
    assists: player.assists,
    steals: player.steals,
    blocks: player.blocks,
    turnovers: player.turnovers,
    fouls: player.fouls,
    fgm: player.fieldGoals.made,
    fga: player.fieldGoals.attempted,
    tpm: player.threes.made,
    tpa: player.threes.attempted,
    ftm: player.freeThrows.made,
    fta: player.freeThrows.attempted,
  }));
}

/**
 * Projects the engine's audited game into the compact durable facts the save
 * repository stores. Runs inside the worker so only the box crosses back.
 */
export function hoopLegacyGameFactsFromSimulation(
  request: HoopLegacyFixtureSimulationRequest,
  simulation: HoopLegacyFixtureResult,
): HoopLegacyGameFacts {
  const { fixture, input, seasonKey } = request;
  const result = simulation.result;
  if (
    simulation.fixtureId !== fixture.fixtureId ||
    input.fixtureId !== fixture.fixtureId ||
    result.home.teamId !== fixture.homeFranchiseId ||
    result.away.teamId !== fixture.awayFranchiseId
  ) {
    throw new Error('hoop legacy: worker result does not match the requested fixture');
  }
  const periodsMatch =
    result.periodScores.home.length === result.periodScores.away.length &&
    result.periodScores.home.length === 4 + result.overtimePeriods;
  if (!periodsMatch) {
    throw new Error('hoop legacy: worker result has inconsistent period accounting');
  }
  const facts: HoopLegacyGameFacts = {
    factsVersion: 1,
    fixtureId: fixture.fixtureId,
    scheduleOrder: fixture.scheduleOrder,
    seasonKey,
    homeFranchiseId: fixture.homeFranchiseId,
    awayFranchiseId: fixture.awayFranchiseId,
    winnerFranchiseId: result.winner === 'home' ? fixture.homeFranchiseId : fixture.awayFranchiseId,
    homePoints: result.home.box.points,
    awayPoints: result.away.box.points,
    overtimePeriods: result.overtimePeriods,
    teamStats: {
      home: {
        franchiseId: fixture.homeFranchiseId,
        points: result.home.box.points,
        possessions: result.home.box.possessions,
        periods: [...result.periodScores.home],
      },
      away: {
        franchiseId: fixture.awayFranchiseId,
        points: result.away.box.points,
        possessions: result.away.box.possessions,
        periods: [...result.periodScores.away],
      },
    },
    playerStats: {
      home: playerStatsOf(result.home.players),
      away: playerStatsOf(result.away.players),
    },
  };
  return hoopLegacyGameFactsSchema.parse(facts);
}

function assertSidePlayers(
  label: string,
  players: HoopLegacyGameFacts['playerStats']['home'],
  roster: HoopLegacyFixtureInput['home']['roster'],
): void {
  const known = new Set<string>(roster.map((player) => player.playerId));
  for (const player of players) {
    if (!known.has(player.playerId)) {
      throw new Error(`hoop legacy: ${label} result names unknown player ${player.playerId}`);
    }
  }
}

/** Revalidates a worker result against the committed universe before the write. */
export function assertHoopLegacyGameFacts(
  facts: HoopLegacyGameFacts,
  request: HoopLegacyFixtureSimulationRequest,
): void {
  const parsed = hoopLegacyGameFactsSchema.parse(facts);
  const { fixture, seasonKey, input } = request;
  if (
    parsed.fixtureId !== fixture.fixtureId ||
    parsed.scheduleOrder !== fixture.scheduleOrder ||
    parsed.seasonKey !== seasonKey ||
    parsed.homeFranchiseId !== fixture.homeFranchiseId ||
    parsed.awayFranchiseId !== fixture.awayFranchiseId
  ) {
    throw new Error('hoop legacy: game facts do not match the scheduled fixture');
  }
  assertSidePlayers('home', parsed.playerStats.home, input.home.roster);
  assertSidePlayers('away', parsed.playerStats.away, input.away.roster);
}

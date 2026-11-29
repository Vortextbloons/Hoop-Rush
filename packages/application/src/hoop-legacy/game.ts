import {
  hoopLegacyGameFactsSchema,
  eraIdSchema,
  playerVersionId as stablePlayerVersionId,
  type EraSimulationProfile,
  type FullCourtRotationPlanInput,
  type HoopLegacyGameFacts,
  type HoopLegacyScheduledFixture,
  type HoopLegacyUniverse,
  type ModernRosterFranchise,
  type ModernRosterPlayer,
  type PlayerId,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import type {
  HoopLegacyFixtureInput,
  HoopLegacyFixtureResult,
  HoopLegacyLeagueField,
} from '@hoop-rush/engine';
import type { HoopLegacyFixtureSimulationRequest } from './ports.ts';

/** The 2020s era ID, retained for existing foundation callers. */
export const HOOP_LEGACY_MODERN_ERA_ID = '2020s';
const HOOP_LEGACY_SUPPORTED_ERA_IDS = [
  eraIdSchema.parse('1990s'),
  eraIdSchema.parse('2000s'),
  eraIdSchema.parse('2010s'),
  eraIdSchema.parse(HOOP_LEGACY_MODERN_ERA_ID),
] as const satisfies readonly EraSimulationProfile['eraId'][];

export function hoopLegacyLeagueFieldOf(roster: {
  readonly franchises: readonly ModernRosterFranchise[];
}): HoopLegacyLeagueField[] {
  return roster.franchises.map((franchise) => ({
    teamId: franchise.franchiseId,
    displayName: franchise.displayName,
  }));
}

export function requireHoopLegacyEraProfile(
  universe: Pick<HoopLegacyUniverse, 'seasonKey'> & {
    readonly rosterSeasonKey?: string;
    readonly startingEraId?: string;
  },
  profile: EraSimulationProfile,
): EraSimulationProfile {
  if (universe.rosterSeasonKey !== undefined && universe.rosterSeasonKey !== universe.seasonKey) {
    throw new Error(
      `hoop legacy: universe season ${universe.seasonKey} does not match pinned roster season ${universe.rosterSeasonKey}`,
    );
  }

  const seasonStartYear = Number(universe.seasonKey.slice(0, 4));
  const seasonEraId = `${String(Math.floor(seasonStartYear / 10) * 10)}s`;
  if (!HOOP_LEGACY_SUPPORTED_ERA_IDS.some((eraId) => eraId === seasonEraId)) {
    throw new Error(
      `hoop legacy: starting season ${universe.seasonKey} is outside the supported 1990s, 2000s, 2010s, and 2020s eras`,
    );
  }
  if (universe.startingEraId !== undefined && universe.startingEraId !== seasonEraId) {
    throw new Error(
      `hoop legacy: starting roster era ${universe.startingEraId} does not match season ${universe.seasonKey}`,
    );
  }
  if (!HOOP_LEGACY_SUPPORTED_ERA_IDS.some((eraId) => eraId === profile.eraId)) {
    throw new Error(
      `hoop legacy: profile era ${profile.eraId} is not supported for starting rosters`,
    );
  }
  if (profile.eraId !== seasonEraId) {
    throw new Error(
      `hoop legacy: season ${universe.seasonKey} requires the ${seasonEraId} era profile (got ${profile.eraId})`,
    );
  }
  if (!profile.seasons.includes(universe.seasonKey)) {
    throw new Error(
      `hoop legacy: era profile ${profile.profileVersion} does not cover ${universe.seasonKey}`,
    );
  }
  return profile;
}

/** Retains the original public helper name for existing application callers. */
export const requireHoopLegacyModernProfile = requireHoopLegacyEraProfile;

/**
 * Converts one source roster row into the shared simulation player shape. The
 * packaged player ID is already the canonical stable ID (`p-<externalId>`), so
 * every fixture, box score, and reload references the same identity.
 */
export function toHoopLegacySimulationPlayer(
  player: ModernRosterPlayer,
  playerVersionId?: string,
): SimulationPlayer {
  return {
    playerId: player.playerId,
    ...(playerVersionId === undefined ? {} : { playerVersionId }),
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

/**
 * Pinned roster players are immutable source facts. Their stable version id is
 * derived from the pinned source identity, so a reload resolves the same player
 * even though the source metadata is not rewritten.
 */
export function hoopLegacyPinnedPlayerVersionId(
  universe: Pick<HoopLegacyUniverse, 'pinnedProfile' | 'seasonKey'>,
  franchiseId: string,
  playerId: PlayerId,
): string {
  return stablePlayerVersionId(
    playerId,
    franchiseId,
    universe.pinnedProfile.eraId,
    universe.seasonKey,
  );
}

/**
 * Resolves the live V1 roster: the pinned source snapshot plus drafted and
 * signed rookies. The pinned roster itself is never mutated.
 */
export function hoopLegacyLiveRosterPlayers(
  universe: HoopLegacyUniverse,
  franchiseId: string,
): SimulationPlayer[] {
  const franchise = franchiseOf(universe, franchiseId);
  const players = franchise.players.map((player) =>
    toHoopLegacySimulationPlayer(
      player,
      hoopLegacyPinnedPlayerVersionId(universe, franchise.franchiseId, player.playerId),
    ),
  );
  for (const addition of universe.league?.additions ?? []) {
    if (addition.franchiseId === franchiseId) players.push(addition.player);
  }
  return players;
}

function selectionScore(player: SimulationPlayer): number {
  if (player.overall !== undefined) return player.overall;
  const ratings = Object.values(player.ratings);
  return ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
}

/**
 * V1 role ownership. The controlled rookie is dressed for their team's
 * fixtures and receives the assigned minutes through explicit minute targets.
 * A later career milestone can replace this with the full progression model.
 */
function careerRotationFor(
  universe: HoopLegacyUniverse,
  franchiseId: string,
  roster: readonly SimulationPlayer[],
): Pick<HoopLegacyFixtureInput['home'], 'activePlayerIds' | 'rotation'> {
  const career = universe.career ?? null;
  if (career === null || career.status !== 'active' || career.placement === null) return {};
  if (career.placement.franchiseId !== franchiseId || career.role === null) return {};
  const controlled = roster.find((player) => player.playerId === career.controlledPlayerId);
  if (controlled === undefined) {
    throw new Error(
      `hoop legacy: active career player ${career.controlledPlayerId} is missing from ${franchiseId}`,
    );
  }

  const ranked = roster
    .map((player, index) => ({ player, index, score: selectionScore(player) }))
    .sort((left, right) => {
      if (left.score !== right.score) return right.score - left.score;
      return left.player.playerId < right.player.playerId ? -1 : 1;
    });
  const dressed = ranked.slice(0, 12);
  if (!dressed.some((entry) => entry.player.playerId === controlled.playerId)) {
    const last = dressed[dressed.length - 1];
    if (last !== undefined)
      dressed[dressed.length - 1] = { player: controlled, index: -1, score: 0 };
  }
  const active = dressed
    .map((entry) => entry.player.playerId)
    .sort((left, right) => {
      const leftIndex = roster.findIndex((player) => player.playerId === left);
      const rightIndex = roster.findIndex((player) => player.playerId === right);
      return leftIndex - rightIndex;
    });
  const otherCount = active.length - 1;
  const otherMinutes = otherCount > 0 ? (240 - career.role.minutesPerGame) / otherCount : 0;
  const minuteTargets: Record<string, number> = {};
  for (const playerId of active) {
    minuteTargets[playerId] =
      playerId === career.controlledPlayerId ? career.role.minutesPerGame : otherMinutes;
  }
  const rotation: FullCourtRotationPlanInput = { minuteTargets };
  return { activePlayerIds: active, rotation };
}

function teamInputOf(
  universe: HoopLegacyUniverse,
  franchiseId: string,
): HoopLegacyFixtureInput['home'] {
  const franchise = franchiseOf(universe, franchiseId);
  const roster = hoopLegacyLiveRosterPlayers(universe, franchiseId);
  return {
    teamId: franchise.franchiseId,
    displayName: franchise.displayName,
    roster,
    ...careerRotationFor(universe, franchiseId, roster),
  };
}

export function buildHoopLegacyFixtureSimulationRequest(input: {
  readonly universe: HoopLegacyUniverse;
  readonly fixture: HoopLegacyScheduledFixture;
}): HoopLegacyFixtureSimulationRequest {
  const { universe, fixture } = input;
  const profile = requireHoopLegacyEraProfile(
    {
      seasonKey: universe.seasonKey,
      rosterSeasonKey: universe.pinnedRoster.source.seasonKey,
      startingEraId: universe.pinnedRoster.source.startingEraId,
    },
    universe.pinnedProfile,
  );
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

import {
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  franchiseIdSchema,
  hoopLegacyGameFactsSchema,
  eraIdSchema,
  playerVersionId as stablePlayerVersionId,
  type EraSimulationProfile,
  type FullCourtHealthProfileSet,
  type FullCourtRotationPlanInput,
  type FullCourtTeamHealth,
  type HoopLegacyGameFacts,
  type HoopLegacyRosterTeam,
  type HoopLegacyScheduledFixture,
  type HoopLegacyTeamHealthMap,
  type HoopLegacyUniverse,
  type ModernRosterFranchise,
  type ModernRosterPlayer,
  type PlayerId,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  hoopLegacyFutureGameDays,
  hoopLegacyPositionStartingFive,
  hoopLegacyRebaseCarriedSeasonHealth,
  hoopLegacyRebaseRegularSeasonHealth,
  hoopLegacyRegularSeasonDayOffset,
  type HoopLegacyFixtureInput,
  type HoopLegacyFixtureResult,
  type HoopLegacyAnyHealthOutcome,
  type HoopLegacyLeagueField,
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
  const continuation =
    universe.rosterSeasonKey !== undefined && universe.seasonKey > universe.rosterSeasonKey;
  if (
    !continuation &&
    universe.rosterSeasonKey !== undefined &&
    universe.rosterSeasonKey !== universe.seasonKey
  ) {
    throw new Error(
      `hoop legacy: universe season ${universe.seasonKey} does not match pinned roster season ${universe.rosterSeasonKey}`,
    );
  }

  if (continuation) {
    /**
     * Future seasons inherit the pinned source profile's parameters. The
     * packaged era profiles stop at the source snapshot, so V1 carries the
     * latest validated profile forward rather than inventing calibration.
     */
    return profile.seasons.includes(universe.seasonKey)
      ? profile
      : {
          ...profile,
          seasons: [...profile.seasons, universe.seasonKey],
        };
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

function canonicalRosterOf(
  universe: HoopLegacyUniverse,
  franchiseId: string,
): SimulationPlayer[] | null {
  if (universe.league?.version !== 2) return null;
  const team = universe.league.teams.find((candidate) => candidate.franchiseId === franchiseId);
  if (team === undefined) {
    throw new Error(`hoop legacy: canonical league is missing franchise ${franchiseId}`);
  }
  return team.roster.map((state) => ({ ...state.player }));
}

/**
 * Resolves the live V1 roster. Before turnover this is the pinned source
 * snapshot plus drafted and signed rookies; afterwards the canonical league
 * roster state is the sole owner of ratings, age, and contracts.
 */
export function hoopLegacyLiveRosterPlayers(
  universe: HoopLegacyUniverse,
  franchiseId: string,
): SimulationPlayer[] {
  const canonical = canonicalRosterOf(universe, franchiseId);
  if (canonical !== null) return canonical;
  const franchise = franchiseOf(universe, franchiseId);
  const players = franchise.players.map((player) =>
    toHoopLegacySimulationPlayer(
      player,
      hoopLegacyPinnedPlayerVersionId(universe, franchise.franchiseId, player.playerId),
    ),
  );
  for (const addition of universe.league?.version === 1 ? universe.league.additions : []) {
    if (addition.franchiseId === franchiseId) players.push(addition.player);
  }
  return players;
}

/** The canonical team state a turnover season simulates, when one exists. */
export function hoopLegacyCanonicalTeam(
  universe: HoopLegacyUniverse,
  franchiseId: string,
): HoopLegacyRosterTeam | null {
  if (universe.league?.version !== 2) return null;
  return universe.league.teams.find((candidate) => candidate.franchiseId === franchiseId) ?? null;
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
  scheduleOrder: number,
): Pick<HoopLegacyFixtureInput['home'], 'activePlayerIds' | 'rotation' | 'careerPlayer'> {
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
  const assignment = career.positionAssignment ?? null;
  const assignedPosition =
    assignment !== null &&
    assignment.assignedPosition !== null &&
    scheduleOrder >= assignment.startedAtScheduleOrder &&
    scheduleOrder <= assignment.throughScheduleOrder
      ? assignment.assignedPosition
      : null;
  if (assignedPosition !== null) {
    const startingFive = hoopLegacyPositionStartingFive({
      roster: dressed.map((entry) => entry.player),
      playerId: career.controlledPlayerId,
      position: assignedPosition,
    });
    if (startingFive !== null) rotation.startingFive = [...startingFive];
  }
  return {
    activePlayerIds: active,
    rotation,
    careerPlayer: { playerId: controlled.playerId, role: career.role },
  };
}

function teamInputOf(
  universe: HoopLegacyUniverse,
  franchiseId: string,
  scheduleOrder: number,
): HoopLegacyFixtureInput['home'] {
  const franchise = franchiseOf(universe, franchiseId);
  const roster = hoopLegacyLiveRosterPlayers(universe, franchiseId);
  return {
    teamId: franchise.franchiseId,
    displayName: franchise.displayName,
    roster,
    ...careerRotationFor(universe, franchiseId, roster, scheduleOrder),
  };
}

export function hoopLegacyFixtureSideHealth(
  health: HoopLegacyTeamHealthMap | undefined,
  fixture: { readonly homeFranchiseId: string; readonly awayFranchiseId: string },
): {
  readonly home?: FullCourtTeamHealth;
  readonly away?: FullCourtTeamHealth;
} {
  const rows = health === undefined ? [] : Object.entries(health);
  const home = rows.find(([teamId]) => teamId === fixture.homeFranchiseId)?.[1];
  const away = rows.find(([teamId]) => teamId === fixture.awayFranchiseId)?.[1];
  return {
    ...(home === undefined ? {} : { home }),
    ...(away === undefined ? {} : { away }),
  };
}

function futureFixtureDays(
  universe: HoopLegacyUniverse,
  franchiseId: string,
  afterScheduleOrder: number,
): number[] {
  const seasonNumber = universe.seasonNumber ?? 1;
  return hoopLegacyFutureGameDays(universe.fixtures, franchiseId, afterScheduleOrder).map((day) =>
    hoopLegacyRegularSeasonDayOffset(seasonNumber, day),
  );
}

/** Recomputes opener injury returns from facts when its old day value is ambiguous. */
export function hoopLegacyRebaseOpeningHealth(input: {
  readonly universe: HoopLegacyUniverse;
  readonly health: HoopLegacyTeamHealthMap;
  readonly openingFacts: HoopLegacyGameFacts;
}): HoopLegacyTeamHealthMap {
  const opener = input.universe.fixtures[0];
  if (
    opener === undefined ||
    opener.fixtureId !== input.openingFacts.fixtureId ||
    input.openingFacts.scheduleOrder !== 0 ||
    input.openingFacts.injuries.length === 0
  ) {
    return input.health;
  }
  const returnDays = new Map<string, Map<string, number>>();
  for (const injury of input.openingFacts.injuries) {
    const futureDays = futureFixtureDays(input.universe, injury.teamId, 0);
    const missedThrough = futureDays[injury.gamesMissed - 1];
    if (missedThrough === undefined) continue;
    const teamReturns = returnDays.get(injury.teamId) ?? new Map<string, number>();
    teamReturns.set(
      injury.playerId,
      Math.max(missedThrough + 1, teamReturns.get(injury.playerId) ?? 0),
    );
    returnDays.set(injury.teamId, teamReturns);
  }
  if (returnDays.size === 0) return input.health;

  const rebased = { ...input.health };
  for (const franchiseId of [opener.homeFranchiseId, opener.awayFranchiseId]) {
    const franchiseKey = franchiseIdSchema.parse(franchiseId);
    const previous = rebased[franchiseKey];
    if (previous === undefined || previous.throughDay !== input.openingFacts.dayOffset) continue;
    const players = { ...previous.players };
    for (const [playerId, availableFromDay] of returnDays.get(franchiseId) ?? []) {
      const player = players[playerId as PlayerId];
      if (player === undefined) continue;
      players[playerId as PlayerId] = { ...player, availableFromDay };
    }
    rebased[franchiseKey] = { ...previous, players };
  }
  return rebased;
}

function healthForRegularFixture(
  universe: HoopLegacyUniverse,
  fixture: HoopLegacyScheduledFixture,
  health: HoopLegacyTeamHealthMap | undefined,
): HoopLegacyTeamHealthMap | undefined {
  if (health === undefined) return undefined;
  const lastScheduleOrder = new Map<string, number>();
  for (let order = 0; order < fixture.scheduleOrder; order += 1) {
    const previous = universe.fixtures[order];
    if (previous === undefined) break;
    lastScheduleOrder.set(previous.homeFranchiseId, order);
    lastScheduleOrder.set(previous.awayFranchiseId, order);
  }
  const seasonNumber = universe.seasonNumber ?? 1;
  const rebased: HoopLegacyTeamHealthMap = {};
  for (const [franchiseId, snapshot] of Object.entries(health)) {
    const previousOrder = lastScheduleOrder.get(franchiseId);
    const normalized =
      previousOrder === undefined
        ? hoopLegacyRebaseCarriedSeasonHealth(snapshot, seasonNumber)
        : hoopLegacyRebaseRegularSeasonHealth(snapshot, seasonNumber, previousOrder);
    if (normalized !== null) rebased[franchiseIdSchema.parse(franchiseId)] = normalized;
  }
  return rebased;
}

export function buildHoopLegacyFixtureSimulationRequest(input: {
  readonly universe: HoopLegacyUniverse;
  readonly fixture: HoopLegacyScheduledFixture;
  readonly health?: HoopLegacyTeamHealthMap;
  readonly injuryProfiles?: FullCourtHealthProfileSet;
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
    home: teamInputOf(universe, fixture.homeFranchiseId, fixture.scheduleOrder),
    away: teamInputOf(universe, fixture.awayFranchiseId, fixture.scheduleOrder),
  };
  return {
    seasonKey: universe.seasonKey,
    fixture,
    input: fixtureInput,
    dayOffset: hoopLegacyRegularSeasonDayOffset(universe.seasonNumber ?? 1, fixture.scheduleOrder),
    futureGameDays: {
      home: futureFixtureDays(universe, fixture.homeFranchiseId, fixture.scheduleOrder),
      away: futureFixtureDays(universe, fixture.awayFranchiseId, fixture.scheduleOrder),
    },
    ...(input.health === undefined
      ? {}
      : { health: healthForRegularFixture(universe, fixture, input.health) ?? {} }),
    ...(input.injuryProfiles === undefined ? {} : { injuryProfiles: input.injuryProfiles }),
  };
}

export function hoopLegacyPlayerStatsOf(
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

/** The fixed award for a short-handed side: the opponent wins 2-0. */
export const HOOP_LEGACY_FORFEIT_POINTS = 2;

export function hoopLegacyInjuryFacts(
  injuries: readonly {
    readonly teamId: string;
    readonly playerId: PlayerId;
    readonly playerVersionId: string;
    readonly cohortId: string;
    readonly onsetDay: number;
    readonly gamesMissed: number;
    readonly availableFromDay: number;
    readonly projected: boolean;
    readonly inGame?: boolean;
    readonly period?: number;
    readonly clockSeconds?: number;
  }[],
): HoopLegacyGameFacts['injuries'] {
  return injuries.map((injury) => ({
    ...injury,
    teamId: franchiseIdSchema.parse(injury.teamId),
  }));
}

function forfeitSideOf(
  outcome: Extract<HoopLegacyAnyHealthOutcome, { kind: 'forfeit' }>,
): 'home' | 'away' {
  return outcome.winner ?? 'home';
}

function playedGameFacts(
  request: HoopLegacyFixtureSimulationRequest,
  simulation: Extract<HoopLegacyAnyHealthOutcome, { kind: 'played' }>,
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
  return {
    factsVersion: HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
    fixtureId: fixture.fixtureId,
    scheduleOrder: fixture.scheduleOrder,
    seasonKey,
    dayOffset: request.dayOffset,
    homeFranchiseId: fixture.homeFranchiseId,
    awayFranchiseId: fixture.awayFranchiseId,
    winnerFranchiseId: result.winner === 'home' ? fixture.homeFranchiseId : fixture.awayFranchiseId,
    homePoints: result.home.box.points,
    awayPoints: result.away.box.points,
    overtimePeriods: result.overtimePeriods,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: simulation.health,
    injuries: hoopLegacyInjuryFacts(simulation.injuries),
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
      home: hoopLegacyPlayerStatsOf(result.home.players),
      away: hoopLegacyPlayerStatsOf(result.away.players),
    },
  };
}

function forfeitGameFacts(
  request: HoopLegacyFixtureSimulationRequest,
  outcome: Extract<HoopLegacyAnyHealthOutcome, { kind: 'forfeit' }>,
): HoopLegacyGameFacts {
  const { fixture, seasonKey } = request;
  if (outcome.fixtureId !== fixture.fixtureId) {
    throw new Error('hoop legacy: forfeit does not match the requested fixture');
  }
  const winner = forfeitSideOf(outcome);
  const winnerId = winner === 'home' ? fixture.homeFranchiseId : fixture.awayFranchiseId;
  const homePoints = winner === 'home' ? HOOP_LEGACY_FORFEIT_POINTS : 0;
  const awayPoints = winner === 'away' ? HOOP_LEGACY_FORFEIT_POINTS : 0;
  return {
    factsVersion: HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
    fixtureId: fixture.fixtureId,
    scheduleOrder: fixture.scheduleOrder,
    seasonKey,
    dayOffset: request.dayOffset,
    homeFranchiseId: fixture.homeFranchiseId,
    awayFranchiseId: fixture.awayFranchiseId,
    winnerFranchiseId: winnerId,
    homePoints,
    awayPoints,
    overtimePeriods: 0,
    outcome: 'forfeit',
    forfeitFranchiseIds: outcome.sides.map((side) =>
      franchiseIdSchema.parse(side === 'home' ? fixture.homeFranchiseId : fixture.awayFranchiseId),
    ),
    health: outcome.health,
    injuries: [],
    teamStats: {
      home: {
        franchiseId: fixture.homeFranchiseId,
        points: homePoints,
        possessions: 0,
        periods: [homePoints, 0, 0, 0],
      },
      away: {
        franchiseId: fixture.awayFranchiseId,
        points: awayPoints,
        possessions: 0,
        periods: [awayPoints, 0, 0, 0],
      },
    },
    playerStats: { home: [], away: [] },
  };
}

/**
 * Projects the engine's audited game or forfeit into the compact durable facts
 * the save repository stores. Runs inside the worker so only the compact game
 * crosses back.
 */
export function hoopLegacyGameFactsFromSimulation(
  request: HoopLegacyFixtureSimulationRequest,
  outcome: HoopLegacyAnyHealthOutcome,
): HoopLegacyGameFacts {
  const facts =
    outcome.kind === 'forfeit'
      ? forfeitGameFacts(request, outcome)
      : playedGameFacts(request, outcome);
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
    parsed.awayFranchiseId !== fixture.awayFranchiseId ||
    parsed.dayOffset !== request.dayOffset
  ) {
    throw new Error('hoop legacy: game facts do not match the scheduled fixture');
  }
  if (parsed.health.home.teamId !== fixture.homeFranchiseId) {
    throw new Error('hoop legacy: home health does not match the fixture team');
  }
  if (parsed.health.away.teamId !== fixture.awayFranchiseId) {
    throw new Error('hoop legacy: away health does not match the fixture team');
  }
  const knownPlayers = new Set(
    [...input.home.roster, ...input.away.roster].map((player) => player.playerId),
  );
  for (const injury of parsed.injuries) {
    if (!knownPlayers.has(injury.playerId)) {
      throw new Error(`hoop legacy: injury names unknown player ${injury.playerId}`);
    }
  }
  assertSidePlayers('home', parsed.playerStats.home, input.home.roster);
  assertSidePlayers('away', parsed.playerStats.away, input.away.roster);
}

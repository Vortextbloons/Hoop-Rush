import { z } from 'zod';
import {
  checkFullCourtGameResult,
  cpuRotationFor,
  createEngineContext,
  ensurePositiveMinutes,
  moodAdjustedRatings,
  pickStarters,
  simulateFullCourtGame,
  universeScheduleForState,
  type FullCourtGameInput,
  type FullCourtGameOptions,
  type FullCourtGameResult,
  type FullCourtTeamGameInput,
  type LeagueRotationPlayer,
} from '@hoop-rush/engine';
import { seedFromString, seedSchema, type SimulationPlayer, type UniversePlayer, type UniverseState } from '@hoop-rush/data-contracts';
import { parseCount, UsageError } from '../args.ts';
import type { CliReport } from '../report.ts';
import { resolveEraProfile } from './data-loader.ts';
import { buildInitialUniverseLeague } from './lab-franchise-universe.ts';

const ZONE_ORDER = ['rim', 'shortMid', 'longMid', 'cornerThree', 'aboveBreakThree'] as const;
const ZONE_COUNT = ZONE_ORDER.length;
const TRIPS_PER_BBREF_POSSESSION = 0.93;

const round = (value: number, digits = 3): number => {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
};
const pct = (made: number, attempts: number): number => (attempts === 0 ? 0 : round(made / attempts, 4));
const mean = (values: readonly number[]): number =>
  values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

export interface CalibrationGameRow {
  readonly replicate: number;
  readonly gameId: string;
  readonly slot: number;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly overtimePeriods: number;
  readonly home: CalibrationTeamGameRow;
  readonly away: CalibrationTeamGameRow;
}

export interface CalibrationTeamGameRow {
  readonly teamId: string;
  readonly points: number;
  readonly trips: number;
  readonly estimatedPossessions: number;
  readonly fgm: number;
  readonly fga: number;
  readonly tpm: number;
  readonly tpa: number;
  readonly ftm: number;
  readonly fta: number;
  readonly orb: number;
  readonly drb: number;
  readonly ast: number;
  readonly tov: number;
  readonly fouls: number;
  readonly blocks: number;
  readonly steals: number;
  readonly zoneAttempts: readonly number[];
  readonly zoneMakes: readonly number[];
}

function teamGameRow(team: FullCourtGameResult['home'] | FullCourtGameResult['away']): CalibrationTeamGameRow {
  const box = team.box;
  const zoneAttempts = new Array<number>(ZONE_COUNT).fill(0);
  const zoneMakes = new Array<number>(ZONE_COUNT).fill(0);
  for (const player of team.players) {
    for (const zone of player.diagnostics.shotZones) {
      const index = ZONE_ORDER.indexOf(zone.zone);
      if (index < 0) continue;
      zoneAttempts[index] = (zoneAttempts[index] ?? 0) + zone.attempts;
      zoneMakes[index] = (zoneMakes[index] ?? 0) + zone.makes;
    }
  }
  return {
    teamId: team.teamId,
    points: box.points,
    trips: box.possessions,
    estimatedPossessions: round(box.fieldGoals.attempted + 0.44 * box.freeThrows.attempted + box.turnovers - box.rebounds.offensive, 3),
    fgm: box.fieldGoals.made,
    fga: box.fieldGoals.attempted,
    tpm: box.threes.made,
    tpa: box.threes.attempted,
    ftm: box.freeThrows.made,
    fta: box.freeThrows.attempted,
    orb: box.rebounds.offensive,
    drb: box.rebounds.defensive,
    ast: box.assists,
    tov: box.turnovers,
    fouls: box.fouls,
    blocks: box.blocks,
    steals: box.steals,
    zoneAttempts,
    zoneMakes,
  };
}

export function measureCalibrationGame(
  result: FullCourtGameResult,
  fixture: { readonly gameId: string; readonly slot: number },
  replicate: number,
): CalibrationGameRow {
  return {
    replicate,
    gameId: fixture.gameId,
    slot: fixture.slot,
    homeTeamId: result.home.teamId,
    awayTeamId: result.away.teamId,
    homePoints: result.home.box.points,
    awayPoints: result.away.box.points,
    overtimePeriods: result.overtimePeriods,
    home: teamGameRow(result.home),
    away: teamGameRow(result.away),
  };
}

export interface MarginVarianceDecomposition {
  readonly games: number;
  readonly matchups: number;
  readonly homeCourtIdentified: boolean;
  readonly homeCourtAdvantagePoints: number;
  readonly rawMarginSd: number;
  readonly venueAdjustedTotalSd: number;
  readonly venueAdjustedTotalVariance: number;
  readonly matchupMeansObservedSd: number;
  readonly matchupVarianceAdjusted: number;
  readonly matchupEffectSdAdjusted: number;
  readonly withinMatchupVariance: number;
  readonly withinMatchupSd: number;
  readonly reconstructedVariance: number;
  readonly reconstructedSd: number;
  readonly reconciliationVarianceDelta: number;
  readonly reconciliationSdDelta: number;
  readonly dfBetween: number;
  readonly dfWithin: number;
  readonly n0: number;
  readonly msb: number;
  readonly msw: number;
}

interface VarianceGame {
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homePoints: number;
  readonly awayPoints: number;
}

/**
 * Venue-adjusted one-way random-effects decomposition. Margins are expressed
 * from a canonical team ordering (lexically smaller team id) so home and away
 * meetings share the same sign; the home-court effect is removed by a
 * within-matchup OLS slope before separating matchup and within variance.
 */
export function decomposeMarginVariance(games: readonly VarianceGame[]): MarginVarianceDecomposition {
  const groups = new Map<string, { margins: number[]; homeSigns: number[] }>();
  for (const game of games) {
    const aIsHome = game.homeTeamId < game.awayTeamId;
    const teamA = aIsHome ? game.homeTeamId : game.awayTeamId;
    const teamB = aIsHome ? game.awayTeamId : game.homeTeamId;
    const marginA = aIsHome ? game.homePoints - game.awayPoints : game.awayPoints - game.homePoints;
    const homeSign = aIsHome ? 1 : -1;
    const key = `${teamA}\u0000${teamB}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = { margins: [], homeSigns: [] };
      groups.set(key, group);
    }
    group.margins.push(marginA);
    group.homeSigns.push(homeSign);
  }
  const pairs = [...groups.values()];
  const allMargins = pairs.flatMap((group) => group.margins);
  const n = allMargins.length;
  if (n === 0) {
    return {
      games: 0,
      matchups: 0,
      homeCourtIdentified: false,
      homeCourtAdvantagePoints: 0,
      rawMarginSd: 0,
      venueAdjustedTotalSd: 0,
      venueAdjustedTotalVariance: 0,
      matchupMeansObservedSd: 0,
      matchupVarianceAdjusted: 0,
      matchupEffectSdAdjusted: 0,
      withinMatchupVariance: 0,
      withinMatchupSd: 0,
      reconstructedVariance: 0,
      reconstructedSd: 0,
      reconciliationVarianceDelta: 0,
      reconciliationSdDelta: 0,
      dfBetween: 0,
      dfWithin: 0,
      n0: 0,
      msb: 0,
      msw: 0,
    };
  }

  let sxx = 0;
  let sxy = 0;
  for (const group of pairs) {
    const meanH = mean(group.homeSigns);
    const meanM = mean(group.margins);
    for (let i = 0; i < group.margins.length; i += 1) {
      const dh = (group.homeSigns[i] ?? 0) - meanH;
      const dm = (group.margins[i] ?? 0) - meanM;
      sxx += dh * dh;
      sxy += dh * dm;
    }
  }
  const homeCourtIdentified = sxx > 1e-12;
  const beta = homeCourtIdentified ? sxy / sxx : 0;
  const rawMarginSd = Math.sqrt(allMargins.reduce((sum, value) => sum + (value - mean(allMargins)) ** 2, 0) / Math.max(1, n - 1));

  const adjustedGroups = pairs.map((group) => {
    const adjusted = group.margins.map((margin, index) => margin - beta * (group.homeSigns[index] ?? 0));
    return { adjusted, mean: mean(adjusted), count: adjusted.length };
  });
  const adjustedAll = adjustedGroups.flatMap((group) => group.adjusted);
  const overallMean = mean(adjustedAll);
  const p = adjustedGroups.length;
  let ssb = 0;
  let ssw = 0;
  let sumNSquared = 0;
  for (const group of adjustedGroups) {
    ssb += group.count * (group.mean - overallMean) ** 2;
    sumNSquared += group.count * group.count;
    for (const value of group.adjusted) ssw += (value - group.mean) ** 2;
  }
  const dfBetween = Math.max(0, p - 1);
  // The fitted home-court slope consumes one residual degree of freedom.
  const dfWithin = Math.max(0, n - p - (homeCourtIdentified ? 1 : 0));
  const msb = dfBetween > 0 ? ssb / dfBetween : 0;
  const msw = dfWithin > 0 ? ssw / dfWithin : 0;
  const n0 = dfBetween > 0 ? (n - sumNSquared / n) / dfBetween : 0;
  const matchupVarianceAdjusted = n0 > 0 ? Math.max(0, (msb - msw) / n0) : 0;
  const withinMatchupVariance = msw;
  const totalVariance = n > 1 ? (ssb + ssw) / (n - 1) : 0;
  const reconstructedVariance = matchupVarianceAdjusted + withinMatchupVariance;
  const matchupMeans = adjustedGroups.map((group) => group.mean);
  const matchupMeansObservedSd = Math.sqrt(
    matchupMeans.reduce((sum, value) => sum + (value - mean(matchupMeans)) ** 2, 0) / Math.max(1, p - 1),
  );
  const venueAdjustedTotalSd = Math.sqrt(totalVariance);
  const reconstructedSd = Math.sqrt(reconstructedVariance);
  return {
    games: n,
    matchups: p,
    homeCourtIdentified,
    homeCourtAdvantagePoints: round(beta, 4),
    rawMarginSd: round(rawMarginSd, 4),
    venueAdjustedTotalSd: round(venueAdjustedTotalSd, 4),
    venueAdjustedTotalVariance: round(totalVariance, 4),
    matchupMeansObservedSd: round(matchupMeansObservedSd, 4),
    matchupVarianceAdjusted: round(matchupVarianceAdjusted, 4),
    matchupEffectSdAdjusted: round(Math.sqrt(matchupVarianceAdjusted), 4),
    withinMatchupVariance: round(withinMatchupVariance, 4),
    withinMatchupSd: round(Math.sqrt(withinMatchupVariance), 4),
    reconstructedVariance: round(reconstructedVariance, 4),
    reconstructedSd: round(reconstructedSd, 4),
    reconciliationVarianceDelta: round(reconstructedVariance - totalVariance, 4),
    reconciliationSdDelta: round(reconstructedSd - venueAdjustedTotalSd, 4),
    dfBetween,
    dfWithin,
    n0: round(n0, 4),
    msb: round(msb, 4),
    msw: round(msw, 4),
  };
}

function toSimulationPlayer(state: UniverseState, player: UniversePlayer): SimulationPlayer {
  const adjusted = moodAdjustedRatings(state, player);
  return {
    playerId: player.playerId,
    playerVersionId: player.playerVersionId,
    displayName: player.displayName,
    positions: [...player.positions.playable],
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    ratings: adjusted?.ratings ?? player.detailedRatings,
    tendencies: adjusted?.tendencies ?? player.tendencies,
    ...(player.anchors === undefined ? {} : { anchors: player.anchors }),
    ...(player.reconstructedThreePoint === undefined ? {} : { reconstructedThreePoint: player.reconstructedThreePoint }),
    overall: player.summaryRatings.overallRating,
  };
}

function rotationPlayerOf(player: UniversePlayer): LeagueRotationPlayer {
  return {
    playerId: player.playerId,
    positions: { playable: player.positions.playable, primary: player.positions.primary },
    summaryRatings: player.summaryRatings,
    anchors: player.anchors,
    stamina: player.stamina,
  };
}

function teamCalibrationInput(state: UniverseState, team: UniverseState['teams'][number]): FullCourtTeamGameInput {
  const rosterRaw = state.players
    .filter((player) => player.teamId === team.teamId)
    .sort((left, right) => left.playerId.localeCompare(right.playerId));
  if (rosterRaw.length < 5) throw new UsageError(`team ${team.teamId} has fewer than five players`);
  const roster = rosterRaw.map((player) => toSimulationPlayer(state, player));
  const rotation = cpuRotationFor(rosterRaw.map(rotationPlayerOf));
  ensurePositiveMinutes(rotation.allocation);
  const minuteTargets: Record<string, number> = {};
  rotation.selected.forEach((player, index) => {
    minuteTargets[player.playerId] = rotation.allocation[index] ?? 0;
  });
  const ranked = [...rotation.selected].sort(
    (left, right) =>
      (minuteTargets[right.playerId] ?? 0) - (minuteTargets[left.playerId] ?? 0) ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      left.playerId.localeCompare(right.playerId),
  );
  const starters = pickStarters(ranked);
  return {
    teamId: team.teamId,
    displayName: team.displayName,
    roster,
    rotation: { startingFive: starters, minuteTargets, substitutionPriority: minuteTargets },
    availability: rosterRaw.map((player) => ({
      playerId: player.playerId,
      available: true,
      energy: 1,
      staminaRating: player.stamina.rating,
    })),
  };
}

interface TeamAccumulator {
  teamId: string;
  games: number;
  points: number;
  oppPoints: number;
  trips: number;
  oppTrips: number;
  estPoss: number;
  oppEstPoss: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  orb: number;
  drb: number;
  oppOrb: number;
  oppDrb: number;
  ast: number;
  tov: number;
  fouls: number;
  zoneAttempts: number[];
  zoneMakes: number[];
}

function emptyTeamAccumulator(teamId: string): TeamAccumulator {
  return {
    teamId,
    games: 0,
    points: 0,
    oppPoints: 0,
    trips: 0,
    oppTrips: 0,
    estPoss: 0,
    oppEstPoss: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    orb: 0,
    drb: 0,
    oppOrb: 0,
    oppDrb: 0,
    ast: 0,
    tov: 0,
    fouls: 0,
    zoneAttempts: new Array<number>(ZONE_COUNT).fill(0),
    zoneMakes: new Array<number>(ZONE_COUNT).fill(0),
  };
}

function addTeamGame(accumulator: TeamAccumulator, own: CalibrationTeamGameRow, opponent: CalibrationTeamGameRow): void {
  accumulator.games += 1;
  accumulator.points += own.points;
  accumulator.oppPoints += opponent.points;
  accumulator.trips += own.trips;
  accumulator.oppTrips += opponent.trips;
  accumulator.estPoss += own.estimatedPossessions;
  accumulator.oppEstPoss += opponent.estimatedPossessions;
  accumulator.fgm += own.fgm;
  accumulator.fga += own.fga;
  accumulator.tpm += own.tpm;
  accumulator.tpa += own.tpa;
  accumulator.ftm += own.ftm;
  accumulator.fta += own.fta;
  accumulator.orb += own.orb;
  accumulator.drb += own.drb;
  accumulator.oppOrb += opponent.orb;
  accumulator.oppDrb += opponent.drb;
  accumulator.ast += own.ast;
  accumulator.tov += own.tov;
  accumulator.fouls += own.fouls;
  for (let index = 0; index < ZONE_COUNT; index += 1) {
    accumulator.zoneAttempts[index] = (accumulator.zoneAttempts[index] ?? 0) + (own.zoneAttempts[index] ?? 0);
    accumulator.zoneMakes[index] = (accumulator.zoneMakes[index] ?? 0) + (own.zoneMakes[index] ?? 0);
  }
}

function teamSummary(accumulator: TeamAccumulator) {
  const games = Math.max(1, accumulator.games);
  const trips = Math.max(1, accumulator.trips);
  const oppTrips = Math.max(1, accumulator.oppTrips);
  const estPoss = Math.max(1, accumulator.estPoss);
  const oppEstPoss = Math.max(1, accumulator.oppEstPoss);
  const ortgTrips = (accumulator.points / trips) * 100;
  const drtgTrips = (accumulator.oppPoints / oppTrips) * 100;
  const ortgBox = (accumulator.points / estPoss) * 100;
  const drtgBox = (accumulator.oppPoints / oppEstPoss) * 100;
  return {
    teamId: accumulator.teamId,
    games: accumulator.games,
    pointsPerGame: round(accumulator.points / games, 2),
    oppPointsPerGame: round(accumulator.oppPoints / games, 2),
    tripsPerGame: round(accumulator.trips / games, 2),
    estimatedPossessionsPerGame: round(accumulator.estPoss / games, 2),
    ortgPer100Trips: round(ortgTrips, 2),
    drtgPer100Trips: round(drtgTrips, 2),
    netRtgPer100Trips: round(ortgTrips - drtgTrips, 2),
    ortgPer100Box: round(ortgBox, 2),
    drtgPer100Box: round(drtgBox, 2),
    netRtgPer100Box: round(ortgBox - drtgBox, 2),
    fgPct: pct(accumulator.fgm, accumulator.fga),
    efgPct: pct(accumulator.fgm + 0.5 * accumulator.tpm, accumulator.fga),
    threePointPct: pct(accumulator.tpm, accumulator.tpa),
    threePointRate: pct(accumulator.tpa, accumulator.fga),
    freeThrowRate: pct(accumulator.fta, accumulator.fga),
    tovPct: pct(accumulator.tov, accumulator.fga + 0.44 * accumulator.fta + accumulator.tov),
    orbPct: pct(accumulator.orb, accumulator.orb + accumulator.oppDrb),
    rimRate: pct(accumulator.zoneAttempts[0] ?? 0, accumulator.fga),
    rimPct: pct(accumulator.zoneMakes[0] ?? 0, accumulator.zoneAttempts[0] ?? 0),
  };
}

export interface CalibrateLeagueArgs {
  readonly teams?: string;
  readonly seeds?: string;
  readonly slots?: string;
  readonly seed?: string;
  readonly manifest?: string;
  readonly blowouts?: boolean;
  readonly 'experiment-games'?: string;
}

export const calibrateLeaguePayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('calibrate league'),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  profileVersion: z.string().min(1).max(64),
  eraId: z.string().min(1).max(32),
  seasonYear: z.number().int(),
  teams: z.number().int().positive(),
  seeds: z.number().int().positive(),
  slots: z.number().int().positive(),
  games: z.number().int().nonnegative(),
  invariantFailures: z.number().int().nonnegative(),
  durationMs: z.number().nonnegative(),
  league: z.object({
    games: z.number().int(),
    teamGames: z.number().int(),
    pointsPerTeamGame: z.number(),
    oppPointsPerTeamGame: z.number(),
    tripsPerTeamGame: z.number(),
    estimatedPossessionsPerTeamGame: z.number(),
    boxToTripsRatio: z.number(),
    pace48Trips: z.number(),
    pace48Box: z.number(),
    pace48Converted: z.number(),
    totalLiveTeamSeconds: z.number().int(),
    ortgPer100Trips: z.number(),
    drtgPer100Trips: z.number(),
    netRtgPer100Trips: z.number(),
    ortgPer100Box: z.number(),
    drtgPer100Box: z.number(),
    netRtgPer100Box: z.number(),
    fgPct: z.number(),
    efgPct: z.number(),
    tsPct: z.number(),
    threePointPct: z.number(),
    threePointRate: z.number(),
    freeThrowRate: z.number(),
    freeThrowPct: z.number(),
    astPct: z.number(),
    tovPct: z.number(),
    orbPct: z.number(),
    drbPct: z.number(),
    foulsPerTeamGame: z.number(),
    ftaPerTeamGame: z.number(),
    rimPct: z.number(),
    rimRate: z.number(),
    homeWins: z.number().int(),
    homeWinPct: z.number(),
    overtimeGames: z.number().int(),
    overtimePct: z.number(),
    blowout20Games: z.number().int(),
    blowout20Pct: z.number(),
    blowout25Games: z.number().int(),
    blowout25Pct: z.number(),
    averageAbsoluteMargin: z.number(),
  }),
  zones: z.array(z.object({ zone: z.enum(ZONE_ORDER), attemptsPerTeamGame: z.number(), attemptShare: z.number(), fgPct: z.number() })),
  variance: z.object({
    games: z.number().int(),
    matchups: z.number().int(),
    homeCourtIdentified: z.boolean(),
    homeCourtAdvantagePoints: z.number(),
    rawMarginSd: z.number(),
    venueAdjustedTotalSd: z.number(),
    venueAdjustedTotalVariance: z.number(),
    matchupMeansObservedSd: z.number(),
    matchupVarianceAdjusted: z.number(),
    matchupEffectSdAdjusted: z.number(),
    withinMatchupVariance: z.number(),
    withinMatchupSd: z.number(),
    reconstructedVariance: z.number(),
    reconstructedSd: z.number(),
    reconciliationVarianceDelta: z.number(),
    reconciliationSdDelta: z.number(),
    dfBetween: z.number().int(),
    dfWithin: z.number().int(),
    n0: z.number(),
    msb: z.number(),
    msw: z.number(),
  }),
  teamRows: z.array(
    z.object({
      teamId: z.string(),
      games: z.number().int(),
      pointsPerGame: z.number(),
      oppPointsPerGame: z.number(),
      tripsPerGame: z.number(),
      estimatedPossessionsPerGame: z.number(),
      ortgPer100Trips: z.number(),
      drtgPer100Trips: z.number(),
      netRtgPer100Trips: z.number(),
      ortgPer100Box: z.number(),
      drtgPer100Box: z.number(),
      netRtgPer100Box: z.number(),
      fgPct: z.number(),
      efgPct: z.number(),
      threePointPct: z.number(),
      threePointRate: z.number(),
      freeThrowRate: z.number(),
      tovPct: z.number(),
      orbPct: z.number(),
      rimRate: z.number(),
      rimPct: z.number(),
    }),
  ),
  perGame: z.array(
    z.object({
      replicate: z.number().int(),
      gameId: z.string(),
      slot: z.number().int(),
      homeTeamId: z.string(),
      awayTeamId: z.string(),
      homePoints: z.number().int(),
      awayPoints: z.number().int(),
      overtimePeriods: z.number().int(),
      home: z.object({
        teamId: z.string(),
        points: z.number().int(),
        trips: z.number().int(),
        estimatedPossessions: z.number(),
        fgm: z.number().int(),
        fga: z.number().int(),
        tpm: z.number().int(),
        tpa: z.number().int(),
        ftm: z.number().int(),
        fta: z.number().int(),
        orb: z.number().int(),
        drb: z.number().int(),
        ast: z.number().int(),
        tov: z.number().int(),
        fouls: z.number().int(),
        blocks: z.number().int(),
        steals: z.number().int(),
        zoneAttempts: z.array(z.number().int()).length(ZONE_COUNT),
        zoneMakes: z.array(z.number().int()).length(ZONE_COUNT),
      }),
      away: z.object({
        teamId: z.string(),
        points: z.number().int(),
        trips: z.number().int(),
        estimatedPossessions: z.number(),
        fgm: z.number().int(),
        fga: z.number().int(),
        tpm: z.number().int(),
        tpa: z.number().int(),
        ftm: z.number().int(),
        fta: z.number().int(),
        orb: z.number().int(),
        drb: z.number().int(),
        ast: z.number().int(),
        tov: z.number().int(),
        fouls: z.number().int(),
        blocks: z.number().int(),
        steals: z.number().int(),
        zoneAttempts: z.array(z.number().int()).length(ZONE_COUNT),
        zoneMakes: z.array(z.number().int()).length(ZONE_COUNT),
      }),
    }),
  ),
});
export type CalibrateLeaguePayload = z.infer<typeof calibrateLeaguePayloadSchema>;

export const calibrateLeagueBlowoutPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('calibrate league'),
  suite: z.literal('blowout'),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  profileVersion: z.string().min(1).max(64),
  eraId: z.string().min(1).max(32),
  seasonYear: z.number().int(),
  baseTeamId: z.string(),
  baseTeamDisplayName: z.string(),
  seedBase: z.string().min(1).max(64),
  experimentGames: z.number().int().positive(),
  durationMs: z.number().nonnegative(),
  invariantFailures: z.number().int().nonnegative(),
  experiments: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      pairedControlId: z.string(),
      games: z.number().int().nonnegative(),
      marginSd: z.number(),
      venueAdjustedMarginSd: z.number(),
      homeCourtAdvantagePoints: z.number(),
      averageAbsoluteMargin: z.number(),
      blowout20Pct: z.number(),
      blowout25Pct: z.number(),
      overtimePct: z.number(),
      homeWinPct: z.number(),
      pointsPerTeamGame: z.number(),
      tripsPerTeamGame: z.number(),
      estimatedPossessionsPerTeamGame: z.number(),
      pace48Box: z.number(),
      pairedAbsMarginDelta: z.number(),
      pairedBlowout20PctDelta: z.number(),
    }),
  ),
});
export type CalibrateLeagueBlowoutPayload = z.infer<typeof calibrateLeagueBlowoutPayloadSchema>;

interface BlowoutGameResult {
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly overtimePeriods: number;
  readonly trips: number;
  readonly estimatedPossessions: number;
  readonly liveTeamSeconds: number;
  readonly absoluteMargin: number;
  readonly blowout20: boolean;
}

function cloneTeamInput(
  base: FullCourtTeamGameInput,
  teamId: string,
  overrides: {
    readonly roster?: readonly SimulationPlayer[];
    readonly rotation?: FullCourtTeamGameInput['rotation'];
    readonly availability?: FullCourtTeamGameInput['availability'];
  } = {},
): FullCourtTeamGameInput {
  const rotation = overrides.rotation ?? base.rotation;
  const availability = overrides.availability ?? base.availability;
  return {
    teamId,
    displayName: teamId,
    roster: overrides.roster ?? base.roster,
    ...(rotation === undefined ? {} : { rotation }),
    ...(availability === undefined ? {} : { availability }),
  };
}

function fivePlayerInput(base: FullCourtTeamGameInput): FullCourtTeamGameInput {
  const requested = base.rotation?.startingFive ?? [];
  const starterIds = new Set(requested);
  let five = base.roster.filter((player) => starterIds.has(player.playerId)).slice(0, 5);
  if (five.length < 5) {
    five = [...base.roster.slice(0, 5)];
  }
  const ids = five.map((player) => player.playerId);
  if (ids.length < 5) throw new UsageError(`team ${base.teamId} cannot field a five-player calibration lineup`);
  const minuteTargets = Object.fromEntries(ids.map((id) => [id, 48]));
  const idSet = new Set<string>(ids);
  return cloneTeamInput(base, base.teamId, {
    roster: five,
    rotation: { startingFive: ids, minuteTargets, substitutionPriority: minuteTargets },
    ...(base.availability === undefined ? {} : { availability: base.availability.filter((entry) => idSet.has(entry.playerId)) }),
  });
}

function equalizeLeagueInputs(teamInputs: ReadonlyMap<string, FullCourtTeamGameInput>): Map<string, FullCourtTeamGameInput> {
  const players = [...teamInputs.values()].flatMap((input) => input.roster);
  const first = players[0];
  if (first === undefined) return new Map();
  const ratingKeys = Object.keys(first.ratings) as Array<keyof SimulationPlayer['ratings']>;
  const meanRatings = Object.fromEntries(
    ratingKeys.map((key) => [key, round(players.reduce((sum, player) => sum + player.ratings[key], 0) / players.length, 2)]),
  ) as SimulationPlayer['ratings'];
  const meanOverall = round(players.reduce((sum, player) => sum + (player.overall ?? 70), 0) / players.length, 2);
  const result = new Map<string, FullCourtTeamGameInput>();
  for (const [teamId, input] of teamInputs) {
    const roster = input.roster.map((player) => {
      const { anchors: _anchors, reconstructedThreePoint: _reconstructed, ratingProfile: _profile, ...rest } = player;
      return { ...rest, ratings: { ...meanRatings }, overall: meanOverall };
    });
    result.set(teamId, cloneTeamInput(input, teamId, { roster }));
  }
  return result;
}

function runBlowoutSuite(args: CalibrateLeagueArgs, seedBase: string): CliReport {
  const started = performance.now();
  const teamCount = parseCount(args.teams, '--teams', 30);
  if (teamCount < 6 || teamCount > 30 || teamCount % 2 !== 0) {
    throw new UsageError(`--teams must be an even number from 6 to 30 (got "${String(teamCount)}")`);
  }
  const experimentGames = parseCount(args['experiment-games'], '--experiment-games', 500);
  if (experimentGames < 1) {
    throw new UsageError(`--experiment-games must be >= 1 (got "${String(experimentGames)}")`);
  }
  const baseSeed = seedSchema.parse(seedFromString(seedBase));
  const built = buildInitialUniverseLeague({
    ...(args.manifest === undefined ? {} : { manifest: args.manifest }),
    seed: baseSeed,
    teamCount,
    years: 4,
  });
  const state = built.state;
  const profile = resolveEraProfile(built.packaged, undefined, built.eraId);
  const baseTeam = state.teams[0];
  if (baseTeam === undefined) throw new Error('calibrate league: Universe state has no teams');
  const baseInput = teamCalibrationInput(state, baseTeam);
  const fivePlayer = fivePlayerInput(baseInput);
  const teamInputs = new Map<string, FullCourtTeamGameInput>();
  for (const team of state.teams) {
    teamInputs.set(team.teamId, teamCalibrationInput(state, team));
  }
  const equalizedInputs = equalizeLeagueInputs(teamInputs);
  const leagueFixtures = universeScheduleForState(state);
  if (leagueFixtures.length === 0) throw new Error('calibrate league: schedule produced no fixtures');
  const context = createEngineContext();
  let invariantFailures = 0;
  const failures: string[] = [];

  interface Variant {
    readonly id: string;
    readonly label: string;
    readonly pairedControlId: string;
    readonly template?: FullCourtTeamGameInput;
    readonly options?: FullCourtGameOptions;
  }
  const controlledVariants: readonly Variant[] = [
    { id: 'baseline', label: 'Identical teams, mirrored rotations', pairedControlId: 'baseline', template: baseInput },
    { id: 'five-player', label: 'Fixed five (no substitutions)', pairedControlId: 'baseline', template: fivePlayer },
    {
      id: 'no-fatigue',
      label: 'Fatigue disabled (fatigueScale 0)',
      pairedControlId: 'baseline',
      template: baseInput,
      options: { fatigueScale: 0 },
    },
    {
      id: 'neutral-venue',
      label: 'Neutral venue (home bonus off)',
      pairedControlId: 'baseline',
      template: baseInput,
      options: { neutralVenue: true },
    },
    {
      id: 'no-interaction',
      label: 'Interaction pass disabled',
      pairedControlId: 'baseline',
      template: baseInput,
      options: { interactionPass: false },
    },
  ];
  const resultsByVariant = new Map<string, BlowoutGameResult[]>();
  const rawExperiments: Array<{ readonly variant: Variant; readonly results: BlowoutGameResult[] }> = [];
  const recordResult = (variantId: string, index: number, result: FullCourtGameResult): BlowoutGameResult => {
    const issues = checkFullCourtGameResult(result);
    if (issues.length > 0) {
      invariantFailures += issues.length;
      if (failures.length < 12) failures.push(`${variantId}/${String(index)}: ${issues[0] ?? 'accounting failure'}`);
    }
    const homeRow = teamGameRow(result.home);
    const awayRow = teamGameRow(result.away);
    const absoluteMargin = Math.abs(homeRow.points - awayRow.points);
    return {
      homeTeamId: result.home.teamId,
      awayTeamId: result.away.teamId,
      homePoints: homeRow.points,
      awayPoints: awayRow.points,
      overtimePeriods: result.overtimePeriods,
      trips: homeRow.trips + awayRow.trips,
      estimatedPossessions: homeRow.estimatedPossessions + awayRow.estimatedPossessions,
      liveTeamSeconds: result.home.liveSeconds + result.away.liveSeconds,
      absoluteMargin,
      blowout20: absoluteMargin >= 20,
    };
  };
  for (const variant of controlledVariants) {
    if (variant.template === undefined) continue;
    const teamA = cloneTeamInput(variant.template, 'cal-a');
    const teamB = cloneTeamInput(variant.template, 'cal-b');
    const results: BlowoutGameResult[] = [];
    for (let index = 0; index < experimentGames; index += 1) {
      const teamAHome = index % 2 === 0;
      const home = teamAHome ? teamA : teamB;
      const away = teamAHome ? teamB : teamA;
      const input: FullCourtGameInput = {
        schemaVersion: 1,
        seed: seedSchema.parse(seedFromString(`${seedBase}:blowout:${String(index)}`)),
        gameNumber: (index % 82) + 1,
        dataVersion: built.packaged.manifest.dataVersion,
        profile,
        home,
        away,
      };
      const result = simulateFullCourtGame(input, context, variant.options ?? {});
      results.push(recordResult(variant.id, index, result));
    }
    resultsByVariant.set(variant.id, results);
    rawExperiments.push({ variant, results });
  }
  const leagueVenueOccurrences = new Map<string, number>();
  const leagueSample = Array.from({ length: experimentGames }, (_, index) => {
    const fixture = leagueFixtures[index % leagueFixtures.length];
    if (fixture === undefined) throw new Error('calibrate league: schedule produced no fixtures');
    const pairKey =
      fixture.homeTeamId < fixture.awayTeamId
        ? `${fixture.homeTeamId}\u0000${fixture.awayTeamId}`
        : `${fixture.awayTeamId}\u0000${fixture.homeTeamId}`;
    const occurrence = leagueVenueOccurrences.get(pairKey) ?? 0;
    leagueVenueOccurrences.set(pairKey, occurrence + 1);
    const swapped = occurrence % 2 === 1;
    return {
      fixture,
      homeTeamId: swapped ? fixture.awayTeamId : fixture.homeTeamId,
      awayTeamId: swapped ? fixture.homeTeamId : fixture.awayTeamId,
    };
  });
  const leagueVariants: readonly { readonly variant: Variant; readonly inputs: ReadonlyMap<string, FullCourtTeamGameInput> }[] = [
    {
      variant: { id: 'league-full', label: 'Full Universe league rosters (schedule sample)', pairedControlId: 'league-full' },
      inputs: teamInputs,
    },
    {
      variant: { id: 'league-equalized', label: 'Full league with equalized player talent', pairedControlId: 'league-full' },
      inputs: equalizedInputs,
    },
  ];
  for (const { variant, inputs } of leagueVariants) {
    const results: BlowoutGameResult[] = [];
    for (let index = 0; index < experimentGames; index += 1) {
      const sample = leagueSample[index];
      if (sample === undefined) break;
      const { fixture } = sample;
      const home = inputs.get(sample.homeTeamId);
      const away = inputs.get(sample.awayTeamId);
      if (home === undefined || away === undefined) {
        throw new Error(`calibrate league: missing team input for ${fixture.gameId}`);
      }
      const input: FullCourtGameInput = {
        schemaVersion: 1,
        seed: seedSchema.parse(seedFromString(`${seedBase}:league:${String(index)}`)),
        gameNumber: fixture.slot,
        dataVersion: built.packaged.manifest.dataVersion,
        profile,
        home,
        away,
      };
      const result = simulateFullCourtGame(input, context, variant.options ?? {});
      results.push(recordResult(variant.id, index, result));
    }
    resultsByVariant.set(variant.id, results);
    rawExperiments.push({ variant, results });
  }
  const experiments = rawExperiments.map(({ variant, results }) => {
    const controlResults = resultsByVariant.get(variant.pairedControlId) ?? results;
    const games = results.length;
    const teamGames = Math.max(1, games * 2);
    const variance = decomposeMarginVariance(results);
    const totalPoints = results.reduce((sum, row) => sum + row.homePoints + row.awayPoints, 0);
    const totalTrips = results.reduce((sum, row) => sum + row.trips, 0);
    const totalEst = results.reduce((sum, row) => sum + row.estimatedPossessions, 0);
    const totalLiveSeconds = results.reduce((sum, row) => sum + row.liveTeamSeconds, 0);
    const totalAbs = results.reduce((sum, row) => sum + row.absoluteMargin, 0);
    const blowout20 = results.filter((row) => row.blowout20).length;
    const blowout25 = results.filter((row) => row.absoluteMargin >= 25).length;
    const overtime = results.filter((row) => row.overtimePeriods > 0).length;
    const homeWins = results.filter((row) => row.homePoints > row.awayPoints).length;
    const pairedAbsMarginDelta =
      games === 0 || controlResults.length === 0
        ? 0
        : results.reduce(
            (sum, row, index) => sum + (row.absoluteMargin - (controlResults[index]?.absoluteMargin ?? row.absoluteMargin)),
            0,
          ) / games;
    const pairedBlowout20PctDelta =
      games === 0 || controlResults.length === 0
        ? 0
        : results.reduce(
            (sum, row, index) => sum + (Number(row.blowout20) - Number(controlResults[index]?.blowout20 ?? row.blowout20)),
            0,
          ) / games;
    return {
      id: variant.id,
      label: variant.label,
      pairedControlId: variant.pairedControlId,
      games,
      marginSd: variance.rawMarginSd,
      venueAdjustedMarginSd: variance.venueAdjustedTotalSd,
      homeCourtAdvantagePoints: variance.homeCourtAdvantagePoints,
      averageAbsoluteMargin: round(totalAbs / Math.max(1, games), 2),
      blowout20Pct: pct(blowout20, games),
      blowout25Pct: pct(blowout25, games),
      overtimePct: pct(overtime, games),
      homeWinPct: pct(homeWins, games),
      pointsPerTeamGame: round(totalPoints / teamGames, 2),
      tripsPerTeamGame: round(totalTrips / teamGames, 2),
      estimatedPossessionsPerTeamGame: round(totalEst / teamGames, 2),
      pace48Box: totalLiveSeconds > 0 ? round((totalEst * 48 * 60) / totalLiveSeconds, 2) : 0,
      pairedAbsMarginDelta: round(pairedAbsMarginDelta, 3),
      pairedBlowout20PctDelta: round(pairedBlowout20PctDelta, 4),
    };
  });
  const payload = calibrateLeagueBlowoutPayloadSchema.parse({
    schemaVersion: 1,
    command: 'calibrate league',
    suite: 'blowout',
    engineVersion: context.engineVersion,
    dataVersion: built.packaged.manifest.dataVersion,
    profileVersion: profile.profileVersion,
    eraId: profile.eraId,
    seasonYear: state.seasonYear,
    baseTeamId: baseTeam.teamId,
    baseTeamDisplayName: baseTeam.displayName,
    seedBase,
    experimentGames,
    durationMs: round(performance.now() - started, 1),
    invariantFailures,
    experiments,
  });
  const details = [
    `Blowout isolation suite: ${String(experimentGames)} paired games per experiment (mirrored venues, identical seeds) · base team ${baseTeam.displayName} · era ${profile.eraId}`,
    ...experiments.map(
      (experiment) =>
        `  ${experiment.id}: margin SD ${experiment.marginSd.toFixed(2)} (venue-adj ${experiment.venueAdjustedMarginSd.toFixed(2)}) · home edge ${experiment.homeCourtAdvantagePoints.toFixed(2)} · |margin| ${experiment.averageAbsoluteMargin.toFixed(2)} · 20+ ${(experiment.blowout20Pct * 100).toFixed(1)}% · 25+ ${(experiment.blowout25Pct * 100).toFixed(1)}% · OT ${(experiment.overtimePct * 100).toFixed(1)}% · home win ${(experiment.homeWinPct * 100).toFixed(1)}% · points ${experiment.pointsPerTeamGame.toFixed(1)} · trips ${experiment.tripsPerTeamGame.toFixed(1)} · box pace ${experiment.pace48Box.toFixed(1)} · paired Δ|margin| ${experiment.pairedAbsMarginDelta >= 0 ? '+' : ''}${experiment.pairedAbsMarginDelta.toFixed(2)} · Δ20+ ${experiment.pairedBlowout20PctDelta >= 0 ? '+' : ''}${(experiment.pairedBlowout20PctDelta * 100).toFixed(1)}pp`,
    ),
    `engine ${payload.engineVersion} · data ${payload.dataVersion} · profile ${payload.profileVersion} · ${payload.durationMs.toFixed(1)} ms${invariantFailures > 0 ? ` · ${String(invariantFailures)} invariant failure(s)` : ''}`,
  ];
  return {
    schemaVersion: 1,
    command: 'calibrate league',
    ok: failures.length === 0,
    exitCode: failures.length === 0 ? 0 : 1,
    input: { suite: 'blowout', teams: teamCount, seed: seedBase, experimentGames, manifest: args.manifest ?? null },
    details,
    failures,
    payload,
  };
}

export function calibrateLeague(args: CalibrateLeagueArgs = {}): CliReport {
  const started = performance.now();
  const seedBase = args.seed ?? 'league-calibration-1';
  if (seedBase.length === 0) throw new UsageError('--seed must not be empty');
  if (args.blowouts === true) return runBlowoutSuite(args, seedBase);
  const teamCount = parseCount(args.teams, '--teams', 30);
  if (teamCount < 6 || teamCount > 30 || teamCount % 2 !== 0) {
    throw new UsageError(`--teams must be an even number from 6 to 30 (got ${String(teamCount)})`);
  }
  const seedCount = parseCount(args.seeds, '--seeds', 3);
  if (seedCount < 1) throw new UsageError(`--seeds must be >= 1 (got ${String(seedCount)})`);
  const slotLimit = parseCount(args.slots, '--slots', 82);
  if (slotLimit < 1 || slotLimit > 82) throw new UsageError(`--slots must be in 1..82 (got ${String(slotLimit)})`);

  const baseSeed = seedSchema.parse(seedFromString(seedBase));
  const built = buildInitialUniverseLeague({
    ...(args.manifest === undefined ? {} : { manifest: args.manifest }),
    seed: baseSeed,
    teamCount,
    years: 4,
  });
  const state = built.state;
  const profile = resolveEraProfile(built.packaged, undefined, built.eraId);
  const fixtures = universeScheduleForState(state).filter((fixture) => fixture.slot <= slotLimit);
  if (fixtures.length === 0) throw new Error('calibrate league: schedule produced no fixtures');
  const teamInputs = new Map<string, FullCourtTeamGameInput>();
  for (const team of state.teams) {
    teamInputs.set(team.teamId, teamCalibrationInput(state, team));
  }

  const context = createEngineContext();
  const perGame: CalibrationGameRow[] = [];
  const failures: string[] = [];
  let invariantFailures = 0;
  // The base round-robin schedule is not home/away balanced for every pair,
  // so alternate the venue of repeated meetings across seeds. That keeps the
  // home-court regression identified from within-matchup variation instead of
  // folding venue edge into matchup strength.
  const venueOccurrences = new Map<string, number>();
  for (let replicate = 0; replicate < seedCount; replicate += 1) {
    for (const fixture of fixtures) {
      const pairKey =
        fixture.homeTeamId < fixture.awayTeamId
          ? `${fixture.homeTeamId}\u0000${fixture.awayTeamId}`
          : `${fixture.awayTeamId}\u0000${fixture.homeTeamId}`;
      const occurrence = venueOccurrences.get(pairKey) ?? 0;
      venueOccurrences.set(pairKey, occurrence + 1);
      const swapped = occurrence % 2 === 1;
      const homeTeamId = swapped ? fixture.awayTeamId : fixture.homeTeamId;
      const awayTeamId = swapped ? fixture.homeTeamId : fixture.awayTeamId;
      const home = teamInputs.get(homeTeamId);
      const away = teamInputs.get(awayTeamId);
      if (home === undefined || away === undefined) {
        throw new Error(`calibrate league: missing team input for ${fixture.gameId}`);
      }
      const input: FullCourtGameInput = {
        schemaVersion: 1,
        seed: seedSchema.parse(seedFromString(`${seedBase}:replica:${String(replicate)}:${fixture.gameId}`)),
        gameNumber: fixture.slot,
        dataVersion: built.packaged.manifest.dataVersion,
        profile,
        home,
        away,
      };
      const result = simulateFullCourtGame(input, context);
      const issues = checkFullCourtGameResult(result);
      if (issues.length > 0) {
        invariantFailures += issues.length;
        if (failures.length < 12) failures.push(`${fixture.gameId}: ${issues[0] ?? 'accounting failure'}`);
      }
      perGame.push(measureCalibrationGame(result, fixture, replicate));
    }
  }

  const teams = new Map<string, TeamAccumulator>();
  const ensureTeam = (teamId: string): TeamAccumulator => {
    let entry = teams.get(teamId);
    if (entry === undefined) {
      entry = emptyTeamAccumulator(teamId);
      teams.set(teamId, entry);
    }
    return entry;
  };
  let totalPoints = 0;
  let totalTrips = 0;
  let totalEstPoss = 0;
  let totalFgm = 0;
  let totalFga = 0;
  let totalTpm = 0;
  let totalTpa = 0;
  let totalFtm = 0;
  let totalFta = 0;
  let totalOrb = 0;
  let totalDrb = 0;
  let totalAst = 0;
  let totalTov = 0;
  let totalFouls = 0;
  let totalLiveTeamSeconds = 0;
  let homeWins = 0;
  let overtimeGames = 0;
  let blowout20Games = 0;
  let blowout25Games = 0;
  let totalAbsoluteMargin = 0;
  const zoneAttempts = new Array<number>(ZONE_COUNT).fill(0);
  const zoneMakes = new Array<number>(ZONE_COUNT).fill(0);
  for (const row of perGame) {
    const homeAcc = ensureTeam(row.homeTeamId);
    const awayAcc = ensureTeam(row.awayTeamId);
    addTeamGame(homeAcc, row.home, row.away);
    addTeamGame(awayAcc, row.away, row.home);
    for (const team of [row.home, row.away]) {
      totalPoints += team.points;
      totalTrips += team.trips;
      totalEstPoss += team.estimatedPossessions;
      totalFgm += team.fgm;
      totalFga += team.fga;
      totalTpm += team.tpm;
      totalTpa += team.tpa;
      totalFtm += team.ftm;
      totalFta += team.fta;
      totalOrb += team.orb;
      totalDrb += team.drb;
      totalAst += team.ast;
      totalTov += team.tov;
      totalFouls += team.fouls;
      for (let index = 0; index < ZONE_COUNT; index += 1) {
        zoneAttempts[index] = (zoneAttempts[index] ?? 0) + (team.zoneAttempts[index] ?? 0);
        zoneMakes[index] = (zoneMakes[index] ?? 0) + (team.zoneMakes[index] ?? 0);
      }
    }
    const margin = row.homePoints - row.awayPoints;
    const absMargin = Math.abs(margin);
    totalAbsoluteMargin += absMargin;
    if (row.homePoints > row.awayPoints) homeWins += 1;
    if (row.overtimePeriods > 0) overtimeGames += 1;
    if (absMargin >= 20) blowout20Games += 1;
    if (absMargin >= 25) blowout25Games += 1;
    totalLiveTeamSeconds += 2 * (48 * 60 + row.overtimePeriods * 5 * 60);
  }
  const games = perGame.length;
  const teamGames = Math.max(1, games * 2);
  const pointsFor = totalPoints;
  const pointsAllowed = totalPoints;
  const ortgTrips = (pointsFor / Math.max(1, totalTrips)) * 100;
  const drtgTrips = (pointsAllowed / Math.max(1, totalTrips)) * 100;
  const ortgBox = (pointsFor / Math.max(1, totalEstPoss)) * 100;
  const drtgBox = (pointsAllowed / Math.max(1, totalEstPoss)) * 100;
  const minuteScale = totalLiveTeamSeconds > 0 ? (48 * 60) / totalLiveTeamSeconds : 0;
  const tripsPerTeamGame = totalTrips / teamGames;
  const estimatedPossessionsPerTeamGame = totalEstPoss / teamGames;
  const pace48Trips = totalTrips * minuteScale;
  const pace48Box = totalEstPoss * minuteScale;
  const pace48Converted = (totalTrips / TRIPS_PER_BBREF_POSSESSION) * minuteScale;
  const variance = decomposeMarginVariance(perGame);
  const zoneRows = ZONE_ORDER.map((zone, index) => {
    const attempts = zoneAttempts[index] ?? 0;
    const makes = zoneMakes[index] ?? 0;
    return {
      zone,
      attemptsPerTeamGame: round(attempts / teamGames, 2),
      attemptShare: pct(attempts, totalFga),
      fgPct: pct(makes, attempts),
    };
  });
  const teamRows = [...teams.values()]
    .sort((left, right) => left.teamId.localeCompare(right.teamId))
    .map((accumulator) => teamSummary(accumulator));
  const payload = calibrateLeaguePayloadSchema.parse({
    schemaVersion: 1,
    command: 'calibrate league',
    engineVersion: context.engineVersion,
    dataVersion: built.packaged.manifest.dataVersion,
    profileVersion: profile.profileVersion,
    eraId: profile.eraId,
    seasonYear: state.seasonYear,
    teams: state.teams.length,
    seeds: seedCount,
    slots: slotLimit,
    games,
    invariantFailures,
    durationMs: round(performance.now() - started, 1),
    league: {
      games,
      teamGames,
      pointsPerTeamGame: round(pointsFor / teamGames, 2),
      oppPointsPerTeamGame: round(pointsAllowed / teamGames, 2),
      tripsPerTeamGame: round(tripsPerTeamGame, 2),
      estimatedPossessionsPerTeamGame: round(estimatedPossessionsPerTeamGame, 2),
      boxToTripsRatio: totalTrips === 0 ? 0 : round(totalEstPoss / totalTrips, 4),
      pace48Trips: round(pace48Trips, 2),
      pace48Box: round(pace48Box, 2),
      pace48Converted: round(pace48Converted, 2),
      totalLiveTeamSeconds,
      ortgPer100Trips: round(ortgTrips, 2),
      drtgPer100Trips: round(drtgTrips, 2),
      netRtgPer100Trips: round(ortgTrips - drtgTrips, 2),
      ortgPer100Box: round(ortgBox, 2),
      drtgPer100Box: round(drtgBox, 2),
      netRtgPer100Box: round(ortgBox - drtgBox, 2),
      fgPct: pct(totalFgm, totalFga),
      efgPct: pct(totalFgm + 0.5 * totalTpm, totalFga),
      tsPct: pct(pointsFor, 2 * (totalFga + 0.44 * totalFta)),
      threePointPct: pct(totalTpm, totalTpa),
      threePointRate: pct(totalTpa, totalFga),
      freeThrowRate: pct(totalFta, totalFga),
      freeThrowPct: pct(totalFtm, totalFta),
      astPct: pct(totalAst, totalFgm),
      tovPct: pct(totalTov, totalFga + 0.44 * totalFta + totalTov),
      orbPct: pct(totalOrb, totalOrb + totalDrb),
      drbPct: pct(totalDrb, totalOrb + totalDrb),
      foulsPerTeamGame: round(totalFouls / teamGames, 2),
      ftaPerTeamGame: round(totalFta / teamGames, 2),
      rimPct: pct(zoneMakes[0] ?? 0, zoneAttempts[0] ?? 0),
      rimRate: pct(zoneAttempts[0] ?? 0, totalFga),
      homeWins,
      homeWinPct: pct(homeWins, games),
      overtimeGames,
      overtimePct: pct(overtimeGames, games),
      blowout20Games,
      blowout20Pct: pct(blowout20Games, games),
      blowout25Games,
      blowout25Pct: pct(blowout25Games, games),
      averageAbsoluteMargin: round(totalAbsoluteMargin / Math.max(1, games), 2),
    },
    zones: zoneRows,
    variance,
    teamRows,
    perGame,
  });

  const details = [
    `Universe league: ${String(payload.games)} games (${String(seedCount)} seed(s) × ${String(fixtures.length)} scheduled games, ${String(payload.teams)} teams, ${String(payload.slots)} slots/season) · era ${payload.eraId} · season ${String(payload.seasonYear)}`,
    `Possession accounting: trips/team-game ${payload.league.tripsPerTeamGame.toFixed(2)} · box-estimated/team-game ${payload.league.estimatedPossessionsPerTeamGame.toFixed(2)} · box/trips ${payload.league.boxToTripsRatio.toFixed(3)} · Pace48 trips ${payload.league.pace48Trips.toFixed(2)} / box ${payload.league.pace48Box.toFixed(2)} / converted(0.93) ${payload.league.pace48Converted.toFixed(2)}`,
    `Scoring: ${payload.league.pointsPerTeamGame.toFixed(1)} PPG/team · ORtg ${payload.league.ortgPer100Trips.toFixed(1)} / DRtg ${payload.league.drtgPer100Trips.toFixed(1)} per 100 trips (box: ${payload.league.ortgPer100Box.toFixed(1)} / ${payload.league.drtgPer100Box.toFixed(1)}) · FG ${(payload.league.fgPct * 100).toFixed(1)}% · 3P ${(payload.league.threePointRate * 100).toFixed(1)}% @ ${(payload.league.threePointPct * 100).toFixed(1)}% · FT rate ${(payload.league.freeThrowRate * 100).toFixed(1)}% · ORB ${(payload.league.orbPct * 100).toFixed(1)}% · TOV ${(payload.league.tovPct * 100).toFixed(1)}%`,
    `Distribution: home ${(payload.league.homeWinPct * 100).toFixed(1)}% · OT ${(payload.league.overtimePct * 100).toFixed(2)}% · 20+ blowouts ${(payload.league.blowout20Pct * 100).toFixed(1)}% · 25+ ${(payload.league.blowout25Pct * 100).toFixed(1)}% · avg |margin| ${payload.league.averageAbsoluteMargin.toFixed(2)}`,
    `Zones: ${zoneRows.map((zone) => `${zone.zone} ${(zone.attemptShare * 100).toFixed(1)}% @ ${(zone.fgPct * 100).toFixed(1)}%`).join(' · ')}`,
    `Margin variance: home edge ${payload.variance.homeCourtAdvantagePoints.toFixed(2)}pts · total SD ${payload.variance.venueAdjustedTotalSd.toFixed(2)} (venue-adjusted) · matchup SD ${payload.variance.matchupEffectSdAdjusted.toFixed(2)} (adjusted) / ${payload.variance.matchupMeansObservedSd.toFixed(2)} (observed means) · within SD ${payload.variance.withinMatchupSd.toFixed(2)} · reconstructed SD ${payload.variance.reconstructedSd.toFixed(2)} (Δ ${payload.variance.reconciliationSdDelta.toFixed(2)}) · ${String(payload.variance.matchups)} matchups / ${String(payload.variance.games)} games`,
    `engine ${payload.engineVersion} · data ${payload.dataVersion} · profile ${payload.profileVersion} · ${payload.durationMs.toFixed(1)} ms${invariantFailures > 0 ? ` · ${String(invariantFailures)} invariant failure(s)` : ''}`,
  ];
  return {
    schemaVersion: 1,
    command: 'calibrate league',
    ok: failures.length === 0,
    exitCode: failures.length === 0 ? 0 : 1,
    input: { teams: teamCount, seeds: seedCount, slots: slotLimit, seed: seedBase },
    details,
    failures,
    payload,
  };
}

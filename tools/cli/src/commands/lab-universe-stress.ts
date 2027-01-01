import { z } from 'zod';
import {
  applyUniverseCommand,
  buildFranchiseState,
  createEngineContext,
  createUniverseRuntimeDriver,
  historicalCatalogFromDraftCatalog,
  historicalSeasonOf,
  universeEraProfileForSeason,
  type UniverseCommandEnvironment,
  type UniverseHistoricalCatalog,
  type UniverseHistoricalPlayer,
  type UniverseHistoricalTeam,
} from '@hoop-rush/engine';
import {
  seasonKeySchema,
  universeStateSchema,
  type FranchiseId,
  type Position,
  type SeasonDraftCandidate,
  type UniverseCommand,
  type UniverseGameSummary,
  type UniversePlayerSeasonStats,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { formatPercent } from '../stats.ts';
import { createPackagedData, eraIdForSeasonYear, resolveEraProfile, type PackagedData } from './data-loader.ts';
import { resolveCatalogPlayer } from './lab-dynamics.ts';
import { resolveUniverseSeed } from './lab-franchise-universe.ts';
import { buildCustomUniverseLeague, customRosterFileSchema, type CustomRosterFile } from './lab-franchise-universe-roster.ts';
import { loadUniverseHistoricalCatalogForLab } from './lab-franchise-universe-scenarios.ts';

/**
 * Franchise Universe stress tests, run through the shipped Universe harness
 * (buildFranchiseState / buildCustomUniverseLeague + applyUniverseCommand
 * with the living-AI runtime driver), stopped at the end of the regular
 * season so the leaderboard is a clean 82-game sample with no playoff or
 * offseason contamination and no user-team trades.
 *
 * Modes:
 * - a catalog seasonKey (e.g. 2018-19, 2023-24 from the Franchise Universe
 *   catalog; older seasons such as 2003-04 / 1961-62 fall back to the
 *   season draft catalog grouped by season through the same Franchise
 *   builder, with replacement-depth padding to the 12-man minimum),
 * - `custom`: a synthetic 30-team, 3-archetype lab (Solo-Carry / Big-3 /
 *   Balanced) built as 12-man Universe rosters,
 * - `wild`: the six torture lineups as eight Universe teams (the 5-out vs
 *   paint-beasts pair and two copies of the all-offense five), starters
 *   resolved from the draft catalog at their requested peak seasons with
 *   league-average bench fillers.
 */

const LAB_NOW_ISO = '2026-01-01T00:00:00.000Z';
const SLOT_POSITIONS: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

const round2 = (value: number): number => Math.round(value * 100) / 100;
const round1 = (value: number): number => Math.round(value * 10) / 10;
const ratio = (made: number, attempts: number): number => (attempts === 0 ? 0 : made / attempts);

// ---------------------------------------------------------------------------
// Regular-season summary (pure; unit-tested with fabricated states)
// ---------------------------------------------------------------------------

export interface StressTeamLine {
  readonly teamId: string;
  readonly displayName: string;
  readonly wins: number;
  readonly losses: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
  readonly pointsPerGame: number;
  readonly oppPointsPerGame: number;
  readonly threePaPerGame: number;
  readonly threePointRate: number;
  readonly threePointPct: number;
  readonly efgPct: number;
  readonly tsPct: number;
  readonly tovPerGame: number;
  readonly orbPerGame: number;
  readonly rebPerGame: number;
  readonly astPerGame: number;
  readonly stlPerGame: number;
  readonly paceEst: number;
}

export interface StressPlayerLine {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly overall: number | null;
  readonly gamesPlayed: number;
  readonly starts: number;
  readonly minutesPerGame: number;
  readonly pointsPerGame: number;
  readonly reboundsPerGame: number;
  readonly assistsPerGame: number;
  readonly stealsPerGame: number;
  readonly blocksPerGame: number;
  readonly turnoversPerGame: number;
  readonly fgaPerGame: number;
  readonly fgPct: number;
  readonly threePaPerGame: number;
  readonly threePointPct: number;
  readonly tsPct: number;
  readonly usagePct: number;
}

export interface StressLeagueSummary {
  readonly games: number;
  readonly pointsPerTeamGame: number;
  readonly paceEst: number;
  readonly threePointRate: number;
  readonly threePointPct: number;
  readonly efgPct: number;
  readonly tovPct: number;
  readonly orbPct: number;
  readonly topScorers: readonly StressPlayerLine[];
  readonly count20Ppg: number;
  readonly count30Ppg: number;
  readonly standings: readonly StressTeamLine[];
  readonly playersByTeam: ReadonlyMap<string, readonly StressPlayerLine[]>;
  readonly accountingDriftPoints: number;
}

interface SummaryPlayerRef {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly overall: number | null;
}

export function summarizeRegularSeason(args: {
  readonly games: readonly UniverseGameSummary[];
  readonly playerStats: readonly UniversePlayerSeasonStats[];
  readonly players: readonly SummaryPlayerRef[];
  readonly teams: readonly { readonly teamId: string; readonly displayName: string }[];
}): StressLeagueSummary {
  const teamNameById = new Map(args.teams.map((team) => [team.teamId as string, team.displayName]));
  const playerById = new Map(args.players.map((player) => [player.playerId as string, player]));

  const recordByTeam = new Map<string, { wins: number; losses: number; pf: number; pa: number }>();
  for (const team of args.teams) recordByTeam.set(team.teamId as string, { wins: 0, losses: 0, pf: 0, pa: 0 });
  let regularGames = 0;
  for (const game of args.games) {
    if (game.phase !== 'regular') continue;
    regularGames += 1;
    const home = recordByTeam.get(game.homeTeamId as string);
    const away = recordByTeam.get(game.awayTeamId as string);
    if (home !== undefined) {
      home.pf += game.homePoints;
      home.pa += game.awayPoints;
      if (game.homePoints > game.awayPoints) home.wins += 1;
      else home.losses += 1;
    }
    if (away !== undefined) {
      away.pf += game.awayPoints;
      away.pa += game.homePoints;
      if (game.awayPoints > game.homePoints) away.wins += 1;
      else away.losses += 1;
    }
  }

  interface TeamAgg {
    fgm: number;
    fga: number;
    tpm: number;
    tpa: number;
    ftm: number;
    fta: number;
    pts: number;
    reb: number;
    orb: number;
    ast: number;
    tov: number;
    stl: number;
    involvements: number;
  }
  const aggByTeam = new Map<string, TeamAgg>();
  const aggFor = (teamId: string): TeamAgg => {
    let agg = aggByTeam.get(teamId);
    if (agg === undefined) {
      agg = { fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, pts: 0, reb: 0, orb: 0, ast: 0, tov: 0, stl: 0, involvements: 0 };
      aggByTeam.set(teamId, agg);
    }
    return agg;
  };
  for (const row of args.playerStats) {
    const agg = aggFor(row.teamId as string);
    agg.fgm += row.fgm;
    agg.fga += row.fga;
    agg.tpm += row.tpm;
    agg.tpa += row.tpa;
    agg.ftm += row.ftm;
    agg.fta += row.fta;
    agg.pts += row.points;
    agg.reb += row.rebounds;
    agg.orb += row.offRebounds;
    agg.ast += row.assists;
    agg.tov += row.turnovers;
    agg.stl += row.steals;
    agg.involvements += row.fga + 0.44 * row.fta + row.turnovers;
  }

  const teamLines: StressTeamLine[] = args.teams.map((team) => {
    const teamId = team.teamId as string;
    const record = recordByTeam.get(teamId) ?? { wins: 0, losses: 0, pf: 0, pa: 0 };
    const agg = aggFor(teamId);
    const games = Math.max(1, record.wins + record.losses);
    return {
      teamId,
      displayName: team.displayName,
      wins: record.wins,
      losses: record.losses,
      pointsFor: record.pf,
      pointsAgainst: record.pa,
      pointsPerGame: round2(record.pf / games),
      oppPointsPerGame: round2(record.pa / games),
      threePaPerGame: round2(agg.tpa / games),
      threePointRate: round2(ratio(agg.tpa, agg.fga)),
      threePointPct: round2(ratio(agg.tpm, agg.tpa)),
      efgPct: round2(ratio(agg.fgm + 0.5 * agg.tpm, agg.fga)),
      tsPct: round2(ratio(agg.pts, 2 * (agg.fga + 0.44 * agg.fta))),
      tovPerGame: round2(agg.tov / games),
      orbPerGame: round2(agg.orb / games),
      rebPerGame: round2(agg.reb / games),
      astPerGame: round2(agg.ast / games),
      stlPerGame: round2(agg.stl / games),
      paceEst: round2((agg.fga + 0.44 * agg.fta + agg.tov - agg.orb) / games),
    };
  });
  teamLines.sort((a, b) => b.wins - a.wins || b.pointsFor - a.pointsFor || a.teamId.localeCompare(b.teamId));

  const players: StressPlayerLine[] = [];
  for (const row of args.playerStats) {
    if (row.gamesPlayed <= 0) continue;
    const ref = playerById.get(row.playerId as string);
    const teamId = row.teamId as string;
    const agg = aggFor(teamId);
    const gp = row.gamesPlayed;
    players.push({
      playerId: row.playerId as string,
      displayName: ref?.displayName ?? (row.playerId as string),
      teamId,
      teamName: teamNameById.get(teamId) ?? teamId,
      overall: ref?.overall ?? null,
      gamesPlayed: gp,
      starts: row.starts,
      minutesPerGame: round2(row.seconds / 60 / gp),
      pointsPerGame: round2(row.points / gp),
      reboundsPerGame: round2(row.rebounds / gp),
      assistsPerGame: round2(row.assists / gp),
      stealsPerGame: round2(row.steals / gp),
      blocksPerGame: round2(row.blocks / gp),
      turnoversPerGame: round2(row.turnovers / gp),
      fgaPerGame: round2(row.fga / gp),
      fgPct: round2(ratio(row.fgm, row.fga)),
      threePaPerGame: round2(row.tpa / gp),
      threePointPct: round2(ratio(row.tpm, row.tpa)),
      tsPct: round2(ratio(row.points, 2 * (row.fga + 0.44 * row.fta))),
      usagePct: round2(ratio(row.fga + 0.44 * row.fta + row.turnovers, agg.involvements)),
    });
  }
  const qualified = players.filter((player) => player.gamesPlayed >= 20);
  const topScorers = [...qualified].sort(
    (a, b) => b.pointsPerGame - a.pointsPerGame || b.gamesPlayed - a.gamesPlayed || a.playerId.localeCompare(b.playerId),
  );

  const playersByTeam = new Map<string, StressPlayerLine[]>();
  for (const player of players) {
    const list = playersByTeam.get(player.teamId) ?? [];
    list.push(player);
    playersByTeam.set(player.teamId, list);
  }
  for (const list of playersByTeam.values()) {
    list.sort((a, b) => b.minutesPerGame - a.minutesPerGame || b.pointsPerGame - a.pointsPerGame || a.playerId.localeCompare(b.playerId));
  }

  const totalAgg = [...aggByTeam.values()].reduce(
    (sum, agg) => ({
      fgm: sum.fgm + agg.fgm,
      fga: sum.fga + agg.fga,
      tpm: sum.tpm + agg.tpm,
      tpa: sum.tpa + agg.tpa,
      ftm: sum.ftm + agg.ftm,
      fta: sum.fta + agg.fta,
      pts: sum.pts + agg.pts,
      reb: sum.reb + agg.reb,
      orb: sum.orb + agg.orb,
      ast: sum.ast + agg.ast,
      tov: sum.tov + agg.tov,
      stl: sum.stl + agg.stl,
      involvements: sum.involvements + agg.involvements,
    }),
    { fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, pts: 0, reb: 0, orb: 0, ast: 0, tov: 0, stl: 0, involvements: 0 },
  );
  const teamGames = Math.max(1, regularGames * 2);
  const totalPointsFromGames = teamLines.reduce((sum, team) => sum + team.pointsFor, 0);

  return {
    games: regularGames,
    pointsPerTeamGame: round2(totalPointsFromGames / teamGames),
    paceEst: round2((totalAgg.fga + 0.44 * totalAgg.fta + totalAgg.tov - totalAgg.orb) / teamGames),
    threePointRate: round2(ratio(totalAgg.tpa, totalAgg.fga)),
    threePointPct: round2(ratio(totalAgg.tpm, totalAgg.tpa)),
    efgPct: round2(ratio(totalAgg.fgm + 0.5 * totalAgg.tpm, totalAgg.fga)),
    tovPct: round2(ratio(totalAgg.tov, totalAgg.fga + 0.44 * totalAgg.fta + totalAgg.tov)),
    orbPct: round2(ratio(totalAgg.orb, totalAgg.orb + (totalAgg.reb - totalAgg.orb))),
    topScorers: topScorers.slice(0, 25),
    count20Ppg: qualified.filter((player) => player.pointsPerGame >= 20).length,
    count30Ppg: qualified.filter((player) => player.pointsPerGame >= 30).length,
    standings: teamLines,
    playersByTeam,
    accountingDriftPoints: totalAgg.pts - totalPointsFromGames,
  };
}

// ---------------------------------------------------------------------------
// Universe harness drive: advance the regular season to slot 82, no trades
// ---------------------------------------------------------------------------

interface DrivenSeason {
  readonly state: UniverseState;
  readonly durationMs: number;
  readonly commands: number;
  readonly eraId: string;
  readonly profileVersion: string;
}

function driveRegularSeason(initialState: UniverseState, packaged: PackagedData): DrivenSeason {
  const started = performance.now();
  const eraId = eraIdForSeasonYear(packaged, initialState.seasonYear);
  const baseProfile = resolveEraProfile(packaged, undefined, eraId);
  const context = createEngineContext();
  let state: UniverseState = structuredClone(initialState);
  let counter = 0;
  const commandEnv = (): UniverseCommandEnvironment => ({
    nowIso: LAB_NOW_ISO,
    profile: universeEraProfileForSeason(baseProfile, { seasonYear: state.seasonYear, baseSeasonYear: state.header.startedSeasonYear }),
    context,
    experiment: createUniverseRuntimeDriver(state),
  });
  let guard = 0;
  while (state.phase === 'regular-season' && state.season.completedRegularSlots < 82 && guard < 40) {
    guard += 1;
    counter += 1;
    const slots = Math.max(1, Math.min(10, 82 - state.season.completedRegularSlots));
    const command = {
      type: 'advance-hot-seat-regular',
      slots,
      commandId: `cmd-${String(counter).padStart(4, '0')}`,
      runId: state.runId,
      expectedRevision: state.revision,
    } as UniverseCommand;
    const outcome = applyUniverseCommand(state, command, commandEnv());
    if (outcome.result.status !== 'accepted') {
      throw new Error(
        `universe-stress: advance-hot-seat-regular rejected (${outcome.result.rejection?.code ?? 'unknown'}): ${outcome.result.rejection?.message ?? 'no message'}`,
      );
    }
    state = outcome.state;
  }
  const validated = universeStateSchema.parse(state);
  return {
    state: validated,
    durationMs: round1(performance.now() - started),
    commands: counter,
    eraId: baseProfile.eraId,
    profileVersion: baseProfile.profileVersion,
  };
}

function summarizeState(state: UniverseState): StressLeagueSummary {
  return summarizeRegularSeason({
    games: state.season.games,
    playerStats: state.season.playerStats,
    players: state.players.map((player) => ({
      playerId: player.playerId as string,
      displayName: player.displayName,
      teamId: player.teamId as string,
      overall: player.summaryRatings.overallRating,
    })),
    teams: state.teams.map((team) => ({ teamId: team.teamId as string, displayName: team.displayName })),
  });
}

// ---------------------------------------------------------------------------
// Historical Franchise seasons
// ---------------------------------------------------------------------------

const SEASON_BENCHMARKS: Readonly<Record<string, string>> = {
  '2018-19':
    'Real 2018-19: Harden 36.1 PPG, George 28.0, #3-#10 between 25.6-27.7 (Giannis 27.7, Embiid 27.5, LeBron 27.4, Curry 27.3, Kawhi 26.6, Booker 26.6, Durant 26.0, Davis 25.9); Warriors shared Curry 27.3 / Durant 26.0 / Klay 21.5 on 57 wins.',
  '2023-24':
    'Real 2023-24: Doncic 33.9 PPG, Giannis 30.4, Gilgeous-Alexander 30.1, Brunson 28.7; 30+ players at 20+ PPG; league ~114.8 PPG/team at ~99.8 pace.',
  '2003-04':
    'Real 2003-04: McGrady 28.0 PPG, Peja & Garnett 24.2, only ~17 players at 20+ PPG; champion Pistons (54 wins) had zero 20-PPG scorers; league ~93.4 PPG/team at ~87.9 pace.',
  '1961-62':
    'Real 1961-62: Wilt 50.4 PPG / 25.7 RPG, Bellamy 31.6, Oscar Robertson 30.8/12.5/11.4 triple-double; 9 teams, extreme pace (~126 poss/48), no 3-point line.',
};

function buildHistoricalState(args: {
  seasonKey: string;
  seed: ReturnType<typeof resolveUniverseSeed>;
  manifest?: string;
  catalogPath?: string;
}): { state: UniverseState; packaged: PackagedData; source: string; eraId: string } {
  const packaged = createPackagedData(args.manifest);
  const universeCatalog = loadUniverseHistoricalCatalogForLab(args.catalogPath);
  const universeSeason = historicalSeasonOf(universeCatalog, args.seasonKey);
  let catalog: UniverseHistoricalCatalog;
  let source: string;
  if (universeSeason !== undefined) {
    catalog = universeCatalog;
    source = 'franchise-universe catalog (real 15-18 man rosters, trimmed/padded by the Franchise builder)';
  } else {
    const draftCatalog = historicalCatalogFromDraftCatalog(packaged.draftCatalog());
    const draftSeason = historicalSeasonOf(draftCatalog, args.seasonKey);
    if (draftSeason === undefined) {
      throw new UsageError(
        `--league "${args.seasonKey}" is not a season: use 2018-19, 2023-24, 2003-04, 1961-62, custom, wild, or all (Universe catalog seasons: ${universeCatalog.seasons.map((s) => s.seasonKey).join(', ')})`,
      );
    }
    // The Universe round-robin schedule needs an even team count; sparse
    // historical seasons can be odd (29 franchises in 2003-04, 9 in 1961-62).
    // Drop the thinnest catalog team (fewest rows, then lowest top overall)
    // so the league stays Universe-legal instead of inventing a franchise.
    const draftTeams = [...draftSeason.teams];
    const dropped: string[] = [];
    while (draftTeams.length % 2 === 1 && draftTeams.length > 2) {
      draftTeams.sort(
        (a, b) =>
          a.roster.length - b.roster.length ||
          Math.max(0, ...b.roster.map((p) => p.summaryRatings.overallRating)) -
            Math.max(0, ...a.roster.map((p) => p.summaryRatings.overallRating)) ||
          b.teamId.localeCompare(a.teamId),
      );
      dropped.push(draftTeams.shift()!.teamId as string);
    }
    catalog =
      dropped.length === 0
        ? draftCatalog
        : {
            ...draftCatalog,
            seasons: draftCatalog.seasons.map((s) =>
              s.seasonKey === draftSeason.seasonKey ? { ...s, teams: s.teams.filter((t) => !dropped.includes(t.teamId as string)) } : s,
            ),
          };
    source =
      'season draft catalog grouped by season (sparse historical rosters padded to the 12-man Universe minimum with replacement depth)' +
      (dropped.length > 0 ? `; dropped ${dropped.join(', ')} (thinnest catalog roster) for an even Universe schedule` : '');
  }
  const season = historicalSeasonOf(catalog, args.seasonKey)!;
  const userTeamId = [...season.teams].sort((a, b) => a.teamId.localeCompare(b.teamId))[0]!.teamId;
  const state = buildFranchiseState({
    setup: { kind: 'franchise', seasonKey: season.seasonKey, userTeamId },
    catalog,
    runId: `universe-stress-${args.seasonKey}-${args.seed.slice(0, 8)}`,
    runSeed: args.seed,
    nowIso: LAB_NOW_ISO,
  });
  return { state, packaged, source, eraId: eraIdForSeasonYear(packaged, state.seasonYear) };
}

// ---------------------------------------------------------------------------
// Custom 3-archetype lab
// ---------------------------------------------------------------------------

export type Archetype = 'solo-carry' | 'big-3' | 'balanced';
export const ARCHETYPES: readonly Archetype[] = ['solo-carry', 'big-3', 'balanced'];

const CONFERENCE_BY_FRANCHISE: Readonly<Record<string, 'east' | 'west'>> = {
  hawks: 'east',
  celtics: 'east',
  nets: 'east',
  hornets: 'east',
  bulls: 'east',
  cavaliers: 'east',
  pistons: 'east',
  heat: 'east',
  bucks: 'east',
  knicks: 'east',
  magic: 'east',
  sixers: 'east',
  pacers: 'east',
  raptors: 'east',
  wizards: 'east',
  mavericks: 'west',
  nuggets: 'west',
  warriors: 'west',
  rockets: 'west',
  clippers: 'west',
  lakers: 'west',
  grizzlies: 'west',
  timberwolves: 'west',
  pelicans: 'west',
  thunder: 'west',
  suns: 'west',
  blazers: 'west',
  kings: 'west',
  spurs: 'west',
  jazz: 'west',
};

const BIG3_COMBOS: readonly (readonly Position[])[] = [
  ['PG', 'SF', 'C'],
  ['PG', 'SG', 'PF'],
  ['SG', 'SF', 'C'],
  ['PG', 'SF', 'PF'],
];

export function buildCustomLabRosterFile(): { file: CustomRosterFile; archetypeByTeam: ReadonlyMap<string, Archetype> } {
  const packaged = createPackagedData();
  const franchises = packaged.manifest.modernFranchiseSlots.map((slot) => slot.franchiseId as string).sort((a, b) => a.localeCompare(b));
  const teams = franchises.map((teamId) => ({ teamId: teamId as FranchiseId, conference: CONFERENCE_BY_FRANCHISE[teamId] ?? 'east' }));
  const archetypeByTeam = new Map<string, Archetype>();
  const players: CustomRosterFile['players'] = [];
  const spec = (
    displayName: string,
    teamId: string,
    position: Position,
    overall: number,
    index: number,
    usageRate?: number,
  ): CustomRosterFile['players'][number] => ({
    displayName,
    teamId: teamId as FranchiseId,
    age: 24 + (index % 5),
    primaryPosition: position,
    positions: [position],
    overall,
    potentialOverall: overall,
    // Archetype shot-hunting is punched explicitly: the synthetic factory's
    // generic tendencies flatten a 96-OVR solo star toward league-average
    // usage, which would test the factory rather than the roster math.
    ...(usageRate === undefined ? {} : { tendencies: { usageRate } }),
  });

  franchises.forEach((teamId, teamIndex) => {
    const archetype = ARCHETYPES[teamIndex % ARCHETYPES.length]!;
    archetypeByTeam.set(teamId, archetype);
    if (archetype === 'solo-carry') {
      const starPosition = SLOT_POSITIONS[teamIndex % SLOT_POSITIONS.length]!;
      players.push(spec(`Lab Solo Star ${teamIndex + 1}`, teamId, starPosition, 96, teamIndex, 36));
      for (const position of SLOT_POSITIONS.filter((p) => p !== starPosition)) {
        players.push(spec(`Lab Solo Dog ${teamIndex + 1} ${position}`, teamId, position, 68, teamIndex, 13));
      }
      SLOT_POSITIONS.concat(['PG', 'C']).forEach((position, i) => {
        players.push(spec(`Lab Solo Bench ${teamIndex + 1} ${position}${String(i)}`, teamId, position, 68, teamIndex + i, 13));
      });
    } else if (archetype === 'big-3') {
      const starPositions = BIG3_COMBOS[teamIndex % BIG3_COMBOS.length]!;
      for (const position of starPositions) {
        players.push(spec(`Lab Big3 Star ${teamIndex + 1} ${position}`, teamId, position, 88, teamIndex, 27));
      }
      for (const position of SLOT_POSITIONS.filter((p) => !starPositions.includes(p))) {
        players.push(spec(`Lab Big3 Glue ${teamIndex + 1} ${position}`, teamId, position, 72, teamIndex, 16));
      }
      const benchOveralls = [72, 72, 70, 70, 68, 68, 66];
      benchOveralls.forEach((overall, i) => {
        const position = SLOT_POSITIONS[i % SLOT_POSITIONS.length]!;
        players.push(spec(`Lab Big3 Bench ${teamIndex + 1} ${position}${String(i)}`, teamId, position, overall, teamIndex + i));
      });
    } else {
      for (const position of SLOT_POSITIONS) {
        players.push(spec(`Lab Balanced ${teamIndex + 1} ${position}`, teamId, position, 80, teamIndex, 20));
      }
      const benchOveralls = [78, 78, 76, 76, 74, 72, 70];
      benchOveralls.forEach((overall, i) => {
        const position = SLOT_POSITIONS[(i + 2) % SLOT_POSITIONS.length]!;
        players.push(spec(`Lab Balanced Bench ${teamIndex + 1} ${position}${String(i)}`, teamId, position, overall, teamIndex + i));
      });
    }
  });

  const file = customRosterFileSchema.parse({
    seasonYear: 2023,
    userTeamId: franchises[0] as FranchiseId,
    teams,
    players,
    protectedPlayerNames: players.map((player) => player.displayName),
  });
  return { file, archetypeByTeam };
}

export interface ArchetypeGrade {
  readonly archetype: Archetype;
  readonly teamCount: number;
  readonly averageWins: number;
  readonly winsRange: readonly [number, number];
  readonly leadScorerPpgRange: readonly [number, number];
  readonly notes: readonly string[];
}

export function gradeCustomLab(summary: StressLeagueSummary, archetypeByTeam: ReadonlyMap<string, Archetype>): readonly ArchetypeGrade[] {
  const grades: ArchetypeGrade[] = [];
  for (const archetype of ARCHETYPES) {
    const teamIds = [...archetypeByTeam.entries()].filter(([, a]) => a === archetype).map(([teamId]) => teamId);
    const lines = summary.standings.filter((team) => teamIds.includes(team.teamId));
    const wins = lines.map((team) => team.wins);
    // Scoring bands grade by PPG order (the core five/th trio are the top
    // scorers), not MPG order: equal-overall bench players can out-minute a
    // starter on balanced teams and would pollute the band checks.
    const byMinutes = teamIds.map((teamId) =>
      [...(summary.playersByTeam.get(teamId) ?? [])].sort((a, b) => b.pointsPerGame - a.pointsPerGame),
    );
    const leadPpgs = byMinutes.map((players) => players[0]?.pointsPerGame ?? 0);
    const notes: string[] = [];
    if (archetype === 'solo-carry') {
      const inBand = leadPpgs.filter((ppg) => ppg >= 34 && ppg <= 38).length;
      const winsInBand = wins.filter((w) => w >= 38 && w <= 46).length;
      notes.push(
        `solo stars at 34-38 PPG: ${String(inBand)}/${String(teamIds.length)} · solo teams at 38-46 wins: ${String(winsInBand)}/${String(teamIds.length)}`,
      );
    } else if (archetype === 'big-3') {
      const trioInBand = byMinutes.filter((players) =>
        players.slice(0, 3).every((p) => p.pointsPerGame >= 20 && p.pointsPerGame <= 26),
      ).length;
      const wins55 = wins.filter((w) => w >= 55).length;
      notes.push(
        `all three stars at 20-26 PPG: ${String(trioInBand)}/${String(teamIds.length)} · teams at 55+ wins: ${String(wins55)}/${String(teamIds.length)}`,
      );
    } else {
      const spreadOk = byMinutes.filter((players) => {
        const top5 = players.slice(0, 5);
        return top5.length === 5 && top5.every((p) => p.pointsPerGame >= 14 && p.pointsPerGame <= 19);
      }).length;
      const winsInBand = wins.filter((w) => w >= 45 && w <= 52).length;
      notes.push(
        `five-man cores all at 14-19 PPG: ${String(spreadOk)}/${String(teamIds.length)} · teams at 45-52 wins: ${String(winsInBand)}/${String(teamIds.length)}`,
      );
    }
    grades.push({
      archetype,
      teamCount: teamIds.length,
      averageWins: round1(wins.reduce((s, w) => s + w, 0) / Math.max(1, wins.length)),
      winsRange: [wins.length === 0 ? 0 : Math.min(...wins), wins.length === 0 ? 0 : Math.max(...wins)],
      leadScorerPpgRange: [leadPpgs.length === 0 ? 0 : Math.min(...leadPpgs), leadPpgs.length === 0 ? 0 : Math.max(...leadPpgs)],
      notes,
    });
  }
  return grades;
}

// ---------------------------------------------------------------------------
// Wild lineups
// ---------------------------------------------------------------------------

interface WildStarterSpec {
  readonly name: string;
  readonly season: string;
}
interface WildTeamSpec {
  readonly id: string;
  readonly label: string;
  readonly franchiseId: string;
  readonly conference: 'east' | 'west';
  readonly watch: string;
  readonly starters: readonly WildStarterSpec[]; // PG, SG, SF, PF, C slot order
}

export const WILD_TEAMS: readonly WildTeamSpec[] = [
  {
    id: 'alpha-dogs',
    label: '1 Alpha + 4 Zero-Usage Dogs',
    franchiseId: 'cavaliers',
    conference: 'east',
    watch: 'Does the alpha climb to 35-42 PPG under heavy defensive attention, or do the dogs steal shots (Ben Wallace FGA)?',
    starters: [
      { name: 'Marcus Smart', season: '2019-20' },
      { name: 'Tony Allen', season: '2012-13' },
      { name: 'LeBron James', season: '2017-18' },
      { name: 'Dennis Rodman', season: '1995-96' },
      { name: 'Ben Wallace', season: '2001-02' },
    ],
  },
  {
    id: 'one-ball',
    label: "There's Only One Ball",
    franchiseId: 'rockets',
    conference: 'west',
    watch: 'Usage friction: nobody should average 32+ PPG, and five alphas must not combine for 160 points on elite efficiency.',
    starters: [
      { name: 'Russell Westbrook', season: '2014-15' },
      { name: 'Allen Iverson', season: '2000-01' },
      { name: 'Kobe Bryant', season: '2005-06' },
      { name: 'Luka Dončić', season: '2022-23' },
      { name: 'James Harden', season: '2018-19' },
    ],
  },
  {
    id: 'snipers',
    label: '5-Out Snipers',
    franchiseId: 'warriors',
    conference: 'west',
    watch: 'Should launch 45+ threes per game (3PAr >50%) and outrun the paint beasts from deep.',
    starters: [
      { name: 'Stephen Curry', season: '2015-16' },
      { name: 'Klay Thompson', season: '2014-15' },
      { name: 'Ray Allen', season: '2005-06' },
      { name: 'Kevin Durant', season: '2013-14' },
      { name: 'Dirk Nowitzki', season: '2010-11' },
    ],
  },
  {
    id: 'paint-beasts',
    label: 'All-Time Paint Beasts',
    franchiseId: 'lakers',
    conference: 'east',
    watch: 'Should crush the glass (+15 rebounding edge over the snipers) and dominate rim/paint points.',
    starters: [
      { name: 'Magic Johnson', season: '1986-87' },
      { name: 'Ben Simmons', season: '2019-20' },
      { name: 'Tim Duncan', season: '2004-05' },
      { name: "Shaquille O'Neal", season: '1999-00' },
      { name: 'Wilt Chamberlain', season: '1961-62' },
    ],
  },
  {
    id: 'point-center',
    label: 'Point-Center Inversion',
    franchiseId: 'nuggets',
    conference: 'east',
    watch: 'Can the center (Jokic) lead the team in assists at 9-11 APG, or does the PG slot siphon creation?',
    starters: [
      { name: 'Klay Thompson', season: '2014-15' },
      { name: 'Reggie Miller', season: '1994-95' },
      { name: 'Peja Stojakovic', season: '2003-04' },
      { name: 'Aaron Gordon', season: '2022-23' },
      { name: 'Nikola Jokić', season: '2021-22' },
    ],
  },
  {
    id: 'all-offense-a',
    label: 'All-Offense, Zero-Defense (copy A)',
    franchiseId: 'hawks',
    conference: 'west',
    watch: 'Scores should blow past 135-140 in the mirror matchup with wild efficiency; watch for an invisible ~110 ceiling.',
    starters: [
      { name: 'Trae Young', season: '2021-22' },
      { name: 'Steve Nash', season: '2004-05' },
      { name: 'Devin Booker', season: '2022-23' },
      { name: 'Dirk Nowitzki', season: '2010-11' },
      { name: 'Karl-Anthony Towns', season: '2022-23' },
    ],
  },
  {
    id: 'all-offense-b',
    label: 'All-Offense, Zero-Defense (copy B)',
    franchiseId: 'suns',
    conference: 'west',
    watch: 'Mirror copy of copy A (cloned player ids): identical talent, independent seeds and venues.',
    starters: [
      { name: 'Trae Young', season: '2021-22' },
      { name: 'Steve Nash', season: '2004-05' },
      { name: 'Devin Booker', season: '2022-23' },
      { name: 'Dirk Nowitzki', season: '2010-11' },
      { name: 'Karl-Anthony Towns', season: '2022-23' },
    ],
  },
  {
    id: 'clamps',
    label: '1990s Clamps Lockdown Five',
    franchiseId: 'bulls',
    conference: 'east',
    watch: 'Can an elite defensive five hold a normal team under 85-90 PPG and force 18+ turnovers?',
    starters: [
      { name: 'Gary Payton', season: '1999-00' },
      { name: 'Michael Jordan', season: '1992-93' },
      { name: 'Kawhi Leonard', season: '2016-17' },
      { name: 'Kevin Garnett', season: '2003-04' },
      { name: 'Hakeem Olajuwon', season: '1992-93' },
    ],
  },
];

export interface WildResolvedStarter {
  readonly name: string;
  readonly requestedSeason: string;
  readonly resolvedSeason: string;
  readonly overall: number;
  readonly substituted: boolean;
}

function cloneForTeam(candidate: SeasonDraftCandidate, teamTag: string): UniverseHistoricalPlayer {
  const playerId = `wild-${teamTag}-${candidate.playerId}`.slice(0, 80);
  return {
    ...candidate,
    playerId: playerId as SeasonDraftCandidate['playerId'],
    draftYear: null,
    draftPick: null,
    contractYearsRemaining: null,
    contractOption: null,
  };
}

function benchCandidates(data: PackagedData, teamTag: string, starters: readonly SeasonDraftCandidate[]): UniverseHistoricalPlayer[] {
  const catalog = data.draftCatalog();
  const usedNames = new Set(starters.map((p) => p.displayName));
  const usedIds = new Set(starters.map((p) => p.playerId));
  const bench: UniverseHistoricalPlayer[] = [];
  for (const position of ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'C'] as const) {
    const pool = catalog.candidates
      .filter(
        (c) =>
          c.seasonKey === '2023-24' &&
          c.positions.playable.includes(position) &&
          !usedIds.has(c.playerId) &&
          !usedNames.has(c.displayName) &&
          c.summaryRatings.overallRating >= 71 &&
          c.summaryRatings.overallRating <= 79,
      )
      .sort(
        (a, b) =>
          Math.abs(a.summaryRatings.overallRating - 75) - Math.abs(b.summaryRatings.overallRating - 75) ||
          a.playerId.localeCompare(b.playerId),
      );
    const pick = pool.find((c) => !bench.some((b) => b.displayName === c.displayName));
    if (pick !== undefined) {
      usedIds.add(pick.playerId);
      usedNames.add(pick.displayName);
      bench.push(cloneForTeam(pick, teamTag));
    }
  }
  return bench;
}

export function buildWildLineupCatalog(data: PackagedData): {
  catalog: UniverseHistoricalCatalog;
  resolved: ReadonlyMap<string, readonly WildResolvedStarter[]>;
} {
  const cache = new Map<string, SeasonDraftCandidate>();
  const teams: UniverseHistoricalTeam[] = [];
  const resolved = new Map<string, WildResolvedStarter[]>();
  for (const teamSpec of WILD_TEAMS) {
    const starters: SeasonDraftCandidate[] = [];
    const infos: WildResolvedStarter[] = [];
    for (const starter of teamSpec.starters) {
      const hit = resolveCatalogPlayer(data, { name: starter.name, season: starter.season }, cache);
      starters.push(hit.candidate);
      infos.push({
        name: starter.name,
        requestedSeason: starter.season,
        resolvedSeason: hit.candidate.seasonKey,
        overall: hit.candidate.summaryRatings.overallRating,
        substituted: hit.substituted,
      });
    }
    resolved.set(teamSpec.id, infos);
    const roster: UniverseHistoricalPlayer[] = [
      ...starters.map((candidate) => cloneForTeam(candidate, teamSpec.id)),
      ...benchCandidates(data, teamSpec.id, starters),
    ];
    teams.push({
      teamId: teamSpec.franchiseId as FranchiseId,
      displayName: teamSpec.label,
      abbreviation: teamSpec.franchiseId.slice(0, 3).toUpperCase(),
      conference: teamSpec.conference,
      roster,
    });
  }
  // The two sides of the clamped mirror and the snipers/beasts pair share
  // franchise ids only once each above; keep teamIds unique for the state.
  return {
    catalog: {
      schemaVersion: 1,
      catalogVersion: 'universe-stress-wild-v1',
      seasons: [{ seasonKey: seasonKeySchema.parse('2023-24'), seasonYear: 2023, teams }],
    },
    resolved,
  };
}

// ---------------------------------------------------------------------------
// Payload + rendering
// ---------------------------------------------------------------------------

const playerLineSchema = z.object({
  displayName: z.string(),
  teamId: z.string(),
  teamName: z.string(),
  overall: z.number().nullable(),
  gamesPlayed: z.number().int(),
  minutesPerGame: z.number(),
  pointsPerGame: z.number(),
  reboundsPerGame: z.number(),
  assistsPerGame: z.number(),
  fgaPerGame: z.number(),
  fgPct: z.number(),
  threePaPerGame: z.number(),
  threePointPct: z.number(),
  tsPct: z.number(),
  usagePct: z.number(),
});
const teamLineSchema = z.object({
  teamId: z.string(),
  displayName: z.string(),
  wins: z.number().int(),
  losses: z.number().int(),
  pointsPerGame: z.number(),
  oppPointsPerGame: z.number(),
  threePaPerGame: z.number(),
  threePointRate: z.number(),
  threePointPct: z.number(),
  efgPct: z.number(),
  tovPerGame: z.number(),
  rebPerGame: z.number(),
  astPerGame: z.number(),
  paceEst: z.number(),
});

export const universeStressPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab universe-stress'),
  seed: z.string(),
  runs: z.array(
    z.object({
      mode: z.enum(['historical', 'custom', 'wild']),
      label: z.string(),
      seasonKey: z.string(),
      eraId: z.string(),
      profileVersion: z.string(),
      source: z.string(),
      games: z.number().int(),
      durationMs: z.number(),
      commands: z.number().int(),
      accountingDriftPoints: z.number().int(),
      league: z.object({
        pointsPerTeamGame: z.number(),
        paceEst: z.number(),
        threePointRate: z.number(),
        threePointPct: z.number(),
        efgPct: z.number(),
        tovPct: z.number(),
        orbPct: z.number(),
        count20Ppg: z.number().int(),
        count30Ppg: z.number().int(),
      }),
      topScorers: z.array(playerLineSchema),
      standings: z.array(teamLineSchema),
      benchmark: z.string(),
      notes: z.array(z.string()),
      archetypes: z
        .array(
          z.object({
            archetype: z.string(),
            teamCount: z.number().int(),
            averageWins: z.number(),
            winsRange: z.tuple([z.number(), z.number()]),
            leadScorerPpgRange: z.tuple([z.number(), z.number()]),
            notes: z.array(z.string()),
          }),
        )
        .optional(),
      wildTeams: z
        .array(
          z.object({
            id: z.string(),
            label: z.string(),
            watch: z.string(),
            resolvedStarters: z.array(
              z.object({
                name: z.string(),
                requestedSeason: z.string(),
                resolvedSeason: z.string(),
                overall: z.number(),
                substituted: z.boolean(),
              }),
            ),
          }),
        )
        .optional(),
      headToHead: z
        .array(z.object({ homeTeamId: z.string(), awayTeamId: z.string(), homePoints: z.number().int(), awayPoints: z.number().int() }))
        .optional(),
    }),
  ),
  engineVersion: z.string(),
  dataVersion: z.string(),
});
export type UniverseStressPayload = z.infer<typeof universeStressPayloadSchema>;

function toPlayerPayload(player: StressPlayerLine) {
  return {
    displayName: player.displayName,
    teamId: player.teamId,
    teamName: player.teamName,
    overall: player.overall,
    gamesPlayed: player.gamesPlayed,
    minutesPerGame: player.minutesPerGame,
    pointsPerGame: player.pointsPerGame,
    reboundsPerGame: player.reboundsPerGame,
    assistsPerGame: player.assistsPerGame,
    fgaPerGame: player.fgaPerGame,
    fgPct: player.fgPct,
    threePaPerGame: player.threePaPerGame,
    threePointPct: player.threePointPct,
    tsPct: player.tsPct,
    usagePct: player.usagePct,
  };
}

interface RunArtifacts {
  readonly mode: 'historical' | 'custom' | 'wild';
  readonly label: string;
  readonly seasonKey: string;
  readonly source: string;
  readonly driven: DrivenSeason;
  readonly packaged: PackagedData;
  readonly benchmark: string;
  readonly notes: readonly string[];
  readonly archetypeByTeam?: ReadonlyMap<string, Archetype>;
  readonly wildResolved?: ReadonlyMap<string, readonly WildResolvedStarter[]>;
}

function renderRun(run: RunArtifacts): { payloadRun: UniverseStressPayload['runs'][number]; details: string[] } {
  const { state } = run.driven;
  const summary = summarizeState(state);
  const extra = run.mode === 'custom' && run.archetypeByTeam !== undefined ? gradeCustomLab(summary, run.archetypeByTeam) : undefined;
  const h2h =
    run.mode === 'wild'
      ? state.season.games
          .filter(
            (g) =>
              g.phase === 'regular' &&
              ((g.homeTeamId === 'warriors' && g.awayTeamId === 'lakers') ||
                (g.homeTeamId === 'lakers' && g.awayTeamId === 'warriors') ||
                (g.homeTeamId === 'hawks' && g.awayTeamId === 'suns') ||
                (g.homeTeamId === 'suns' && g.awayTeamId === 'hawks')),
          )
          .map((g) => ({
            homeTeamId: g.homeTeamId as string,
            awayTeamId: g.awayTeamId as string,
            homePoints: g.homePoints,
            awayPoints: g.awayPoints,
          }))
      : undefined;

  const details: string[] = [
    `${run.label} [${run.mode} · season ${run.seasonKey} · era ${run.driven.eraId} · profile ${run.driven.profileVersion}]`,
    `  Source: ${run.source}`,
    `  Games: ${String(summary.games)} regular-season games in ${run.driven.durationMs.toFixed(0)} ms (${String(run.driven.commands)} advance commands, no trades) · accounting drift ${String(summary.accountingDriftPoints)} pts`,
    `  League: ${summary.pointsPerTeamGame.toFixed(1)} PPG/team · pace(est) ${summary.paceEst.toFixed(1)} · 3PAr ${formatPercent(summary.threePointRate)} @ ${formatPercent(summary.threePointPct)} · eFG ${formatPercent(summary.efgPct)} · TOV ${formatPercent(summary.tovPct)} · ORB ${formatPercent(summary.orbPct)} · 20+ PPG: ${String(summary.count20Ppg)} · 30+ PPG: ${String(summary.count30Ppg)}`,
    `  Benchmark: ${run.benchmark}`,
    '  Top-10 PPG (20+ GP):',
  ];
  summary.topScorers.slice(0, 10).forEach((player, i) => {
    details.push(
      `    ${String(i + 1)}. ${player.displayName} (${player.teamId}${player.overall === null ? '' : `, ${String(player.overall)} OVR`}): ${player.pointsPerGame.toFixed(1)} PPG · ${player.reboundsPerGame.toFixed(1)} RPG · ${player.assistsPerGame.toFixed(1)} APG · ${player.minutesPerGame.toFixed(1)} MPG · GP ${String(player.gamesPlayed)} · FG ${formatPercent(player.fgPct)} TS ${formatPercent(player.tsPct)} · USG ${formatPercent(player.usagePct)}`,
    );
  });
  const best = summary.standings[0];
  const worst = summary.standings[summary.standings.length - 1];
  if (best !== undefined && worst !== undefined) {
    details.push(
      `  Standings: best ${best.displayName} ${String(best.wins)}-${String(best.losses)} · worst ${worst.displayName} ${String(worst.wins)}-${String(worst.losses)}`,
    );
  }
  if (run.mode === 'historical' && run.seasonKey === '2018-19') {
    const warriors = (summary.playersByTeam.get('warriors') ?? []).slice(0, 5);
    details.push(`  Warriors shares (by MPG): ${warriors.map((p) => `${p.displayName} ${p.pointsPerGame.toFixed(1)} PPG`).join(' · ')}`);
  }
  if (extra !== undefined) {
    for (const grade of extra) {
      details.push(
        `  Archetype ${grade.archetype}: avg ${grade.averageWins.toFixed(1)} wins (range ${String(grade.winsRange[0])}-${String(grade.winsRange[1])}) · lead-scorer PPG range ${grade.leadScorerPpgRange[0].toFixed(1)}-${grade.leadScorerPpgRange[1].toFixed(1)}`,
      );
      for (const note of grade.notes) details.push(`    ${note}`);
    }
  }
  if (run.mode === 'wild') {
    for (const team of summary.standings) {
      const top = (summary.playersByTeam.get(team.teamId) ?? []).slice(0, 5);
      details.push(
        `  ${team.displayName}: ${String(team.wins)}-${String(team.losses)} · ${team.pointsPerGame.toFixed(1)} PF / ${team.oppPointsPerGame.toFixed(1)} PA · 3PA ${team.threePaPerGame.toFixed(1)} · reb ${team.rebPerGame.toFixed(1)} · TOV ${team.tovPerGame.toFixed(1)} · STL ${team.stlPerGame.toFixed(1)}`,
      );
      details.push(
        `    core: ${top.map((p) => `${p.displayName} ${p.pointsPerGame.toFixed(1)}/${p.assistsPerGame.toFixed(1)} (${formatPercent(p.usagePct)} USG, ${p.fgaPerGame.toFixed(1)} FGA)`).join(' · ')}`,
      );
    }
    if (h2h !== undefined && h2h.length > 0) {
      details.push(
        `  Head-to-head (snipers/beasts + offense mirror): ${h2h.map((g) => `${g.homeTeamId} ${String(g.homePoints)}-${String(g.awayPoints)} ${g.awayTeamId}`).join(' · ')}`,
      );
    }
  }
  for (const note of run.notes) details.push(`  Note: ${note}`);

  return {
    payloadRun: {
      mode: run.mode,
      label: run.label,
      seasonKey: run.seasonKey,
      eraId: run.driven.eraId,
      profileVersion: run.driven.profileVersion,
      source: run.source,
      games: summary.games,
      durationMs: run.driven.durationMs,
      commands: run.driven.commands,
      accountingDriftPoints: summary.accountingDriftPoints,
      league: {
        pointsPerTeamGame: summary.pointsPerTeamGame,
        paceEst: summary.paceEst,
        threePointRate: summary.threePointRate,
        threePointPct: summary.threePointPct,
        efgPct: summary.efgPct,
        tovPct: summary.tovPct,
        orbPct: summary.orbPct,
        count20Ppg: summary.count20Ppg,
        count30Ppg: summary.count30Ppg,
      },
      topScorers: summary.topScorers.slice(0, 10).map(toPlayerPayload),
      standings: summary.standings.map((team) => ({
        teamId: team.teamId,
        displayName: team.displayName,
        wins: team.wins,
        losses: team.losses,
        pointsPerGame: team.pointsPerGame,
        oppPointsPerGame: team.oppPointsPerGame,
        threePaPerGame: team.threePaPerGame,
        threePointRate: team.threePointRate,
        threePointPct: team.threePointPct,
        efgPct: team.efgPct,
        tovPerGame: team.tovPerGame,
        rebPerGame: team.rebPerGame,
        astPerGame: team.astPerGame,
        paceEst: team.paceEst,
      })),
      benchmark: run.benchmark,
      notes: [...run.notes],
      ...(extra === undefined
        ? {}
        : {
            archetypes: extra.map((grade) => ({
              archetype: grade.archetype,
              teamCount: grade.teamCount,
              averageWins: grade.averageWins,
              winsRange: [grade.winsRange[0], grade.winsRange[1]],
              leadScorerPpgRange: [grade.leadScorerPpgRange[0], grade.leadScorerPpgRange[1]],
              notes: [...grade.notes],
            })),
          }),
      ...(run.mode === 'wild' && run.wildResolved !== undefined
        ? {
            wildTeams: WILD_TEAMS.map((team) => ({
              id: team.id,
              label: team.label,
              watch: team.watch,
              resolvedStarters: [...(run.wildResolved?.get(team.id) ?? [])],
            })),
            ...(h2h === undefined ? {} : { headToHead: h2h }),
          }
        : {}),
    },
    details,
  };
}

// ---------------------------------------------------------------------------
// Command entry
// ---------------------------------------------------------------------------

export interface UniverseStressArgs {
  readonly league?: string;
  readonly seed?: string;
  readonly manifest?: string;
  readonly catalog?: string;
}

const SEASON_KEY_PATTERN = /^\d{4}-\d{2}$/;

export function labUniverseStress(args: UniverseStressArgs = {}): CliReport {
  const started = performance.now();
  const leagueArg = (args.league ?? '2018-19').trim().toLowerCase();
  const seed = resolveUniverseSeed(args.seed);
  const runs: RunArtifacts[] = [];
  const failures: string[] = [];

  const runHistorical = (seasonKey: string): void => {
    const built = buildHistoricalState({
      seasonKey,
      seed,
      ...(args.manifest === undefined ? {} : { manifest: args.manifest }),
      ...(args.catalog === undefined ? {} : { catalogPath: args.catalog }),
    });
    const driven = driveRegularSeason(built.state, built.packaged);
    runs.push({
      mode: 'historical',
      label: `Franchise ${seasonKey}`,
      seasonKey,
      source: built.source,
      driven,
      packaged: built.packaged,
      benchmark:
        SEASON_BENCHMARKS[seasonKey] ??
        `Universe catalog season ${seasonKey} graded against the sections above: check the top-10 curve, 20+ PPG count, and pace against the real ${seasonKey} season.`,
      notes:
        seasonKey === '2003-04'
          ? [
              'Tracy McGrady and several rotation players have no 2003-04 draft-catalog row, so the Magic are replacement-depth thin and the scoring-title check runs without him.',
            ]
          : seasonKey === '1961-62'
            ? [
                'Oscar Robertson has no 1961-62 draft-catalog row (nearest 1964-65), so the triple-double check is a known catalog gap, not a sim result. Rosters are padded to 12 with replacement depth.',
              ]
            : [],
    });
  };

  const runCustom = (): void => {
    const { file, archetypeByTeam } = buildCustomLabRosterFile();
    const built = buildCustomUniverseLeague({
      roster: file,
      seed,
      ...(args.manifest === undefined ? {} : { manifest: args.manifest }),
      years: 1,
      variant: 'franchise',
      persistedMorale: true,
      nowIso: LAB_NOW_ISO,
    });
    const driven = driveRegularSeason(built.state, built.packaged);
    runs.push({
      mode: 'custom',
      label: '3-Archetype Lab (30 teams)',
      seasonKey: '2023-24-custom',
      source: `synthetic 12-man rosters via the Universe custom-roster builder (${String(built.customPlayerCount)} spec players, ${String(built.filledPlayerCount)} fillers); archetypes rotate across the 30 franchises`,
      driven,
      packaged: built.packaged,
      benchmark:
        'Passing grade: solo stars 34-38 PPG on 38-46 wins; Big-3 trios all at 20-26 PPG on 55+ wins; balanced cores five at 14-19 PPG on 45-52 wins.',
      notes: [
        'CPU rotations pick the top-10 by historical-MPG weight, so bench spec players share minutes with starters; grading reads each core by PPG order (solo lead scorer, Big-3 top three, balanced top five).',
      ],
      archetypeByTeam,
    });
  };

  const runWild = (): void => {
    const packaged = createPackagedData(args.manifest);
    const { catalog, resolved } = buildWildLineupCatalog(packaged);
    const season = catalog.seasons[0]!;
    const state = buildFranchiseState({
      setup: { kind: 'franchise', seasonKey: season.seasonKey, userTeamId: 'cavaliers' as FranchiseId },
      catalog,
      runId: `universe-stress-wild-${seed.slice(0, 8)}`,
      runSeed: seed,
      nowIso: LAB_NOW_ISO,
    });
    const driven = driveRegularSeason(state, packaged);
    const substitutedStarters = [...resolved.values()].flat().filter((s) => s.substituted);
    runs.push({
      mode: 'wild',
      label: 'Wild Lineups (8 Universe teams)',
      seasonKey: '2023-24-wild',
      source:
        'starters resolved from the season draft catalog at requested peak seasons (nearest-season substitutions listed in payload.wildTeams), padded to 12-man Universe rosters with league-average (71-79 OVR) bench from 2023-24; 2020s era profile',
      driven,
      packaged,
      benchmark:
        'Watch: alpha 35-42 PPG without dog shot-theft · one-ball caps every alpha below 32 PPG · snipers 45+ 3PA vs beasts +15 glass edge · Jokic team-high APG · all-offense mirror scores past 135 · clamps hold teams under 85-90 PPG.',
      notes: [
        ...substitutedStarters.map((s) => `${s.name}: requested ${s.requestedSeason} not in catalog, resolved ${s.resolvedSeason}`),
        'Head-to-head scores come from the regular-season game summaries; per-game 3PA/rebounds splits are not stored, so those checks read season totals.',
      ],
      wildResolved: resolved,
    });
  };

  if (leagueArg === 'all') {
    runHistorical('2018-19');
    runHistorical('2023-24');
    runHistorical('2003-04');
    runHistorical('1961-62');
    runCustom();
    runWild();
  } else if (leagueArg === 'custom') {
    runCustom();
  } else if (leagueArg === 'wild') {
    runWild();
  } else if (SEASON_KEY_PATTERN.test(leagueArg)) {
    runHistorical(leagueArg);
  } else {
    throw new UsageError(`--league must be a seasonKey (e.g. 2018-19), custom, wild, or all (got "${args.league ?? ''}")`);
  }

  const rendered = runs.map(renderRun);
  for (const run of runs) {
    if (run.driven.state.season.completedRegularSlots !== 82) {
      failures.push(`${run.label}: regular season stopped at ${String(run.driven.state.season.completedRegularSlots)} slots`);
    }
  }
  const context = createEngineContext();
  const payload = universeStressPayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab universe-stress',
    seed,
    runs: rendered.map((r) => r.payloadRun),
    engineVersion: context.engineVersion,
    dataVersion: runs[0]?.packaged.manifest.dataVersion ?? 'unknown',
  });
  const details = [
    `Universe stress test (${leagueArg}) · seed ${seed} · ${String(runs.length)} run(s) · ${(performance.now() - started).toFixed(0)} ms total`,
    'Every run is a real Franchise Universe regular season (82 slots, all teams CPU-rotated, no trades) stopped before the playoffs.',
    '',
    ...rendered.flatMap((r) => r.details),
    '',
    `engine ${payload.engineVersion} · data ${payload.dataVersion}`,
  ];
  return makeReport('lab universe-stress', { league: leagueArg, seed }, { details, failures, payload });
}

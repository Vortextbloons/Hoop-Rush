import type {
  RewriteGameResult,
  RewriteLeagueTeam,
  RewritePlayer,
  RewritePlayoffFinish,
  RewriteRunState,
  RewriteScenario,
} from '@hoop-rush/data-contracts';
import {
  PLAYOFF_FINISH_LABELS,
  PLAYOFF_FINISH_RANK,
  computeRewriteStandings,
  deriveUserPlayoffFinish,
  finishForLostRound,
  overallOf,
  playerById,
  realMinutesPerGame,
  realPointsPerGame,
  rewriteTeamOf,
  round1,
  round2,
  seriesNeededWins,
  seriesWinner,
  userPlayoffRecord,
  userRegularRecord,
  type RewriteStandingRowInternal,
} from './internal.ts';

export type RewriteStandingRow = RewriteStandingRowInternal;

/** W–L over the user's ten most recent regular-season games (fewer early in a run). */
export function rewriteLastTenRecord(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { wins: number; losses: number } {
  const userGames = state.games.filter(
    (game) =>
      game.phase === 'regular' &&
      (game.homeTeamId === scenario.teamId || game.awayTeamId === scenario.teamId),
  );
  let wins = 0;
  let losses = 0;
  for (const game of userGames.slice(-10)) {
    const userPoints = game.homeTeamId === scenario.teamId ? game.homePoints : game.awayPoints;
    const opponentPoints = game.homeTeamId === scenario.teamId ? game.awayPoints : game.homePoints;
    if (userPoints > opponentPoints) wins += 1;
    else losses += 1;
  }
  return { wins, losses };
}

function boxTotals(box: RewriteGameResult['home']): {
  fga: number;
  fta: number;
  turnovers: number;
  offRebounds: number;
  benchPoints: number;
} {
  let fga = 0;
  let fta = 0;
  let turnovers = 0;
  let offRebounds = 0;
  let benchPoints = 0;
  for (const player of box.players) {
    fga += player.fga;
    fta += player.fta;
    turnovers += player.turnovers;
    offRebounds += player.offRebounds;
    if (!player.started) benchPoints += player.points;
  }
  return { fga, fta, turnovers, offRebounds, benchPoints };
}

function possessionsOf(box: RewriteGameResult['home']): number {
  const totals = boxTotals(box);
  return totals.fga + 0.44 * totals.fta + totals.turnovers - totals.offRebounds;
}

export interface RewriteTeamStats {
  games: number;
  wins: number;
  losses: number;
  pace: number;
  offRtg: number;
  defRtg: number;
  netRtg: number;
  benchScoring: number;
  homeWins: number;
  homeLosses: number;
  awayWins: number;
  awayLosses: number;
  pointsFor: number;
  pointsAgainst: number;
}

export function rewriteTeamStats(state: RewriteRunState, teamId: string): RewriteTeamStats {
  let games = 0;
  let wins = 0;
  let losses = 0;
  let homeWins = 0;
  let homeLosses = 0;
  let awayWins = 0;
  let awayLosses = 0;
  let pointsFor = 0;
  let pointsAgainst = 0;
  let possFor = 0;
  let possAgainst = 0;
  let benchPoints = 0;
  for (const game of state.games) {
    if (game.phase !== 'regular') continue;
    const isHome = game.homeTeamId === teamId;
    const isAway = game.awayTeamId === teamId;
    if (!isHome && !isAway) continue;
    const ownBox = isHome ? game.home : game.away;
    const oppBox = isHome ? game.away : game.home;
    const ownPoints = isHome ? game.homePoints : game.awayPoints;
    const oppPoints = isHome ? game.awayPoints : game.homePoints;
    games += 1;
    pointsFor += ownPoints;
    pointsAgainst += oppPoints;
    possFor += possessionsOf(ownBox);
    possAgainst += possessionsOf(oppBox);
    benchPoints += boxTotals(ownBox).benchPoints;
    if (ownPoints > oppPoints) {
      wins += 1;
      if (isHome) homeWins += 1;
      else awayWins += 1;
    } else {
      losses += 1;
      if (isHome) homeLosses += 1;
      else awayLosses += 1;
    }
  }
  const pace = games === 0 ? 0 : round1(possFor / games);
  const offRtg = possFor === 0 ? 0 : round1((100 * pointsFor) / possFor);
  const defRtg = possAgainst === 0 ? 0 : round1((100 * pointsAgainst) / possAgainst);
  return {
    games,
    wins,
    losses,
    pace,
    offRtg,
    defRtg,
    netRtg: round1(offRtg - defRtg),
    benchScoring: games === 0 ? 0 : round1(benchPoints / games),
    homeWins,
    homeLosses,
    awayWins,
    awayLosses,
    pointsFor,
    pointsAgainst,
  };
}

export interface RewriteHistoryTracker {
  wins: number;
  losses: number;
  gamesPlayed: number;
  winPace: number;
  realWins: number;
  realLosses: number;
  realWinPace: number;
  paceLabel: string;
  realLabel: string;
  delta: number;
}

export function rewriteHistoryTracker(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteHistoryTracker {
  const record = userRegularRecord(state, scenario);
  const winPace = record.gamesPlayed === 0 ? 0 : round1((record.wins / record.gamesPlayed) * 82);
  const realTotal = scenario.realWins + scenario.realLosses;
  const realWinPace =
    realTotal === 0 ? scenario.realWins : round1((scenario.realWins / realTotal) * 82);
  return {
    wins: record.wins,
    losses: record.losses,
    gamesPlayed: record.gamesPlayed,
    winPace,
    realWins: scenario.realWins,
    realLosses: scenario.realLosses,
    realWinPace,
    paceLabel: `${winPace.toFixed(1)}-win pace`,
    realLabel: `${String(scenario.realWins)} real wins`,
    delta: round1(winPace - realWinPace),
  };
}

export interface RewritePlayerAggregate {
  playerId: string;
  playerExternalId: string;
  displayName: string;
  teamId: string;
  teamName: string;
  gamesPlayed: number;
  starts: number;
  seconds: number;
  points: number;
  rebounds: number;
  offRebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fouls: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  doubleDoubles: number;
  tripleDoubles: number;
  clutchGames: number;
  clutchProduction: number;
  clutchPoints: number;
}

type PlayerAggregate = RewritePlayerAggregate;

function emptyAggregate(
  playerId: string,
  displayName: string,
  team: RewriteLeagueTeam,
  playerExternalId = '',
): PlayerAggregate {
  return {
    playerId,
    playerExternalId,
    displayName,
    teamId: team.teamId,
    teamName: team.displayName,
    gamesPlayed: 0,
    starts: 0,
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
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
    doubleDoubles: 0,
    tripleDoubles: 0,
    clutchGames: 0,
    clutchProduction: 0,
    clutchPoints: 0,
  };
}

export interface RewritePlayerAggregatesOptions {
  phase: 'regular' | 'playoff';
  round?: number;
  teamIds?: ReadonlySet<string>;
}

/**
 * Per-player counting totals over recorded box scores. A game counts toward
 * gamesPlayed only when the player logged seconds, so DNP lines keep their
 * (zero) totals without inflating GP.
 */
export function rewritePlayerAggregates(
  state: RewriteRunState,
  scenario: RewriteScenario,
  options: RewritePlayerAggregatesOptions,
): RewritePlayerAggregate[] {
  const byKey = new Map<string, PlayerAggregate>();
  const teamById = new Map<string, RewriteLeagueTeam>(
    scenario.teams.map((team) => [team.teamId, team]),
  );
  for (const game of state.games) {
    if (game.phase !== options.phase) continue;
    if (options.round !== undefined && game.round !== options.round) continue;
    const decidedBy = Math.abs(game.homePoints - game.awayPoints) <= 5;
    for (const box of [game.home, game.away]) {
      if (options.teamIds !== undefined && !options.teamIds.has(box.teamId)) continue;
      const team = teamById.get(box.teamId);
      if (team === undefined) continue;
      for (const line of box.players) {
        const key = `${box.teamId}:${line.playerId}`;
        let agg = byKey.get(key);
        if (agg === undefined) {
          const known = team.roster.find((player) => player.playerId === line.playerId);
          agg = emptyAggregate(
            line.playerId,
            known?.displayName ?? line.playerId,
            team,
            known?.playerExternalId ?? '',
          );
          byKey.set(key, agg);
        }
        // DNP lines keep their (zero) aggregate entry but contribute no
        // counting stats, matching the old roster table's seconds>0 gate.
        if (line.seconds <= 0) continue;
        agg.gamesPlayed += 1;
        if (line.started) agg.starts += 1;
        agg.seconds += line.seconds;
        agg.points += line.points;
        agg.rebounds += line.rebounds;
        agg.offRebounds += line.offRebounds;
        agg.assists += line.assists;
        agg.steals += line.steals;
        agg.blocks += line.blocks;
        agg.turnovers += line.turnovers;
        agg.fouls += line.fouls;
        agg.fgm += line.fgm;
        agg.fga += line.fga;
        agg.tpm += line.tpm;
        agg.tpa += line.tpa;
        agg.ftm += line.ftm;
        agg.fta += line.fta;
        const categories = [line.points, line.rebounds, line.assists].filter(
          (value) => value >= 10,
        ).length;
        if (categories >= 3) agg.tripleDoubles += 1;
        else if (categories === 2) agg.doubleDoubles += 1;
        if (decidedBy) {
          agg.clutchGames += 1;
          agg.clutchProduction += line.points + line.rebounds + line.assists;
          agg.clutchPoints += line.points;
        }
      }
    }
  }
  return [...byKey.values()];
}

function maxTeamRegularGames(state: RewriteRunState): number {
  const counts = new Map<string, number>();
  for (const game of state.games) {
    if (game.phase !== 'regular') continue;
    counts.set(game.homeTeamId, (counts.get(game.homeTeamId) ?? 0) + 1);
    counts.set(game.awayTeamId, (counts.get(game.awayTeamId) ?? 0) + 1);
  }
  return Math.max(0, ...counts.values());
}

function gamesQualification(state: RewriteRunState): number {
  const maxGames = maxTeamRegularGames(state);
  return Math.max(1, Math.min(50, Math.round(0.6 * maxGames)));
}

function perGame(agg: PlayerAggregate, field: keyof PlayerAggregate): number {
  if (agg.gamesPlayed === 0) return 0;
  return (agg[field] as number) / agg.gamesPlayed;
}

function trueShooting(line: Pick<PlayerAggregate, 'points' | 'fga' | 'fta'>): number {
  return pctOf(line.points, 2 * (line.fga + 0.44 * line.fta));
}

function formatPct(value: number): string {
  if (value <= 0) return '.000';
  const text = value.toFixed(3);
  return text.startsWith('0.') ? text.slice(1) : text;
}

function pctOf(makes: number, attempts: number): number {
  return attempts === 0 ? 0 : makes / attempts;
}

const ROSTER_COUNTING_FIELDS = [
  'seconds',
  'points',
  'rebounds',
  'offRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
  'fgm',
  'fga',
  'tpm',
  'tpa',
  'ftm',
  'fta',
] as const satisfies readonly (keyof RewritePlayerAggregate)[];

/** Counting totals shared by a roster row and the team totals line. */
type RosterCountingStats = Pick<RewritePlayerAggregate, (typeof ROSTER_COUNTING_FIELDS)[number]>;

interface RosterRateStats {
  minutesPerGame: number;
  pointsPerGame: number;
  reboundsPerGame: number;
  assistsPerGame: number;
  stealsPerGame: number;
  blocksPerGame: number;
  turnoversPerGame: number;
  fieldGoalPct: number;
  threePointPct: number;
  freeThrowPct: number;
  trueShootingPct: number;
}

export interface RewriteRosterStatsRow
  extends
    Pick<
      RewritePlayerAggregate,
      'playerId' | 'playerExternalId' | 'displayName' | 'gamesPlayed' | 'starts'
    >,
    RosterCountingStats,
    RosterRateStats {
  pos: string;
}

export interface RewriteRosterStatsTotals extends RosterCountingStats, RosterRateStats {
  games: number;
}

function countingStatsOf(source: RosterCountingStats): RosterCountingStats {
  const counting = {} as RosterCountingStats;
  for (const field of ROSTER_COUNTING_FIELDS) counting[field] = source[field];
  return counting;
}

function rateStatsOf(line: RosterCountingStats, games: number): RosterRateStats {
  const perGameOf = (field: keyof RosterCountingStats): number =>
    games === 0 ? 0 : line[field] / games;
  return {
    minutesPerGame: perGameOf('seconds') / 60,
    pointsPerGame: perGameOf('points'),
    reboundsPerGame: perGameOf('rebounds'),
    assistsPerGame: perGameOf('assists'),
    stealsPerGame: perGameOf('steals'),
    blocksPerGame: perGameOf('blocks'),
    turnoversPerGame: perGameOf('turnovers'),
    fieldGoalPct: pctOf(line.fgm, line.fga),
    threePointPct: pctOf(line.tpm, line.tpa),
    freeThrowPct: pctOf(line.ftm, line.fta),
    trueShootingPct: trueShooting(line),
  };
}

export interface RewriteRosterStats {
  rows: RewriteRosterStatsRow[];
  totals: RewriteRosterStatsTotals;
}

/**
 * Roster-complete player stats for one team and phase. Every roster player is
 * present (DNP-only players keep GP 0), backed by the same aggregates that
 * feed leaderboards and awards. Percentages are ratios in 0..1.
 */
export function rewriteRosterStats(
  state: RewriteRunState,
  scenario: RewriteScenario,
  teamId: string,
  options?: { phase?: 'regular' | 'playoff' },
): RewriteRosterStats {
  const phase = options?.phase ?? 'regular';
  const team = rewriteTeamOf(scenario, teamId);
  let games = 0;
  for (const game of state.games) {
    if (game.phase !== phase) continue;
    if (game.homeTeamId === teamId || game.awayTeamId === teamId) games += 1;
  }
  const aggregates = rewritePlayerAggregates(state, scenario, {
    phase,
    teamIds: new Set([teamId]),
  });
  const byPlayerId = new Map(aggregates.map((agg) => [agg.playerId, agg]));

  const rows: RewriteRosterStatsRow[] = team.roster.map((player) => {
    const agg =
      byPlayerId.get(player.playerId) ??
      emptyAggregate(player.playerId, player.displayName, team, player.playerExternalId);
    return {
      playerId: agg.playerId,
      playerExternalId: player.playerExternalId,
      displayName: agg.displayName,
      pos: player.positions.playable[0] ?? 'SF',
      gamesPlayed: agg.gamesPlayed,
      starts: agg.starts,
      ...countingStatsOf(agg),
      ...rateStatsOf(agg, agg.gamesPlayed),
    };
  });

  // Team totals reuse the row counting shape; only the per-game denominator
  // differs (team games instead of the player's GP).
  const totalsCounting = countingStatsOf(emptyAggregate('', '', team));
  for (const agg of aggregates) {
    for (const field of ROSTER_COUNTING_FIELDS) totalsCounting[field] += agg[field];
  }
  const totals: RewriteRosterStatsTotals = {
    games,
    ...totalsCounting,
    ...rateStatsOf(totalsCounting, games),
  };

  return { rows, totals };
}

export interface RewriteLeaderboardEntry {
  rank: number;
  name: string;
  teamId: string;
  teamName: string;
  playerId: string | null;
  value: number;
  displayValue: string;
  secondary: string;
}

export interface RewriteLeaderboardBoard {
  id: string;
  label: string;
  group: 'per-game' | 'efficiency' | 'totals' | 'stocks' | 'ironman' | 'counting' | 'team';
  entries: RewriteLeaderboardEntry[];
}

function playerEntries(
  rows: Array<{ agg: PlayerAggregate; value: number; displayValue: string; secondary: string }>,
  ascending = false,
): RewriteLeaderboardEntry[] {
  const sorted = [...rows].sort((left, right) => {
    const diff = ascending ? left.value - right.value : right.value - left.value;
    if (diff !== 0) return diff;
    if (right.agg.points !== left.agg.points) return right.agg.points - left.agg.points;
    return left.agg.playerId < right.agg.playerId ? -1 : 1;
  });
  return sorted.slice(0, 15).map((row, index) => ({
    rank: index + 1,
    name: row.agg.displayName,
    teamId: row.agg.teamId,
    teamName: row.agg.teamName,
    playerId: row.agg.playerId,
    value: row.value,
    displayValue: row.displayValue,
    secondary: row.secondary,
  }));
}

export function rewriteLeaderboards(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteLeaderboardBoard[] {
  const aggregates = rewritePlayerAggregates(state, scenario, { phase: 'regular' });
  const qualGames = gamesQualification(state);
  const maxGames = maxTeamRegularGames(state);
  const ratio = maxGames / 82;
  const qualified = aggregates.filter((agg) => agg.gamesPlayed > 0 && agg.gamesPlayed >= qualGames);
  const played = aggregates.filter((agg) => agg.gamesPlayed > 0);
  const abbreviationOf = (teamId: string): string =>
    scenario.teams.find((team) => team.teamId === teamId)?.abbreviation ?? teamId;
  const gpSecondary = (agg: PlayerAggregate): string =>
    `${abbreviationOf(agg.teamId)} · ${String(agg.gamesPlayed)} GP`;

  const perGameBoard = (
    id: string,
    label: string,
    field: keyof PlayerAggregate,
  ): RewriteLeaderboardBoard => ({
    id,
    label,
    group: 'per-game' as const,
    entries: playerEntries(
      qualified.map((agg) => {
        const value = round2(perGame(agg, field));
        return { agg, value, displayValue: value.toFixed(1), secondary: gpSecondary(agg) };
      }),
    ),
  });
  const totalsBoard = (
    id: string,
    label: string,
    field: keyof PlayerAggregate,
  ): RewriteLeaderboardBoard => ({
    id,
    label,
    group: 'totals' as const,
    entries: playerEntries(
      played.map((agg) => ({
        agg,
        value: agg[field] as number,
        displayValue: String(agg[field] as number),
        secondary: gpSecondary(agg),
      })),
    ),
  });
  const efficiencyBoard = (
    id: string,
    label: string,
    pctOf: (agg: PlayerAggregate) => number,
    attemptsOf: (agg: PlayerAggregate) => number,
    makesOf: (agg: PlayerAggregate) => number,
    minAttempts: number,
  ): RewriteLeaderboardBoard => {
    const threshold = minAttempts * ratio;
    return {
      id,
      label,
      group: 'efficiency' as const,
      entries: playerEntries(
        qualified
          .filter((agg) => attemptsOf(agg) > 0 && attemptsOf(agg) >= threshold)
          .map((agg) => {
            const value = round2(pctOf(agg));
            return {
              agg,
              value,
              displayValue: formatPct(value),
              secondary: `${String(makesOf(agg))}/${String(attemptsOf(agg))}`,
            };
          }),
      ),
    };
  };

  const teamRows = scenario.teams.map((team) => ({
    team,
    stats: rewriteTeamStats(state, team.teamId),
  }));
  const teamBoard = (
    id: string,
    label: string,
    valueOf: (stats: RewriteTeamStats) => number,
    displayOf: (stats: RewriteTeamStats) => string,
    ascending = false,
  ): RewriteLeaderboardBoard => {
    const rows = teamRows
      .filter(({ stats }) => stats.games > 0)
      .map(({ team, stats }) => ({ team, stats, value: valueOf(stats) }))
      .sort((left, right) => {
        const diff = ascending ? left.value - right.value : right.value - left.value;
        if (diff !== 0) return diff;
        return left.team.teamId < right.team.teamId ? -1 : 1;
      });
    return {
      id,
      label,
      group: 'team' as const,
      entries: rows.slice(0, 15).map(({ team, stats, value }, index) => ({
        rank: index + 1,
        name: team.displayName,
        teamId: team.teamId,
        teamName: team.displayName,
        playerId: null,
        value: round2(value),
        displayValue: displayOf(stats),
        secondary: `${String(stats.wins)}-${String(stats.losses)}`,
      })),
    };
  };

  return [
    perGameBoard('points-per-game', 'Points', 'points'),
    perGameBoard('rebounds-per-game', 'Rebounds', 'rebounds'),
    perGameBoard('assists-per-game', 'Assists', 'assists'),
    perGameBoard('steals-per-game', 'Steals', 'steals'),
    perGameBoard('blocks-per-game', 'Blocks', 'blocks'),
    perGameBoard('threes-per-game', 'Threes', 'tpm'),
    efficiencyBoard(
      'ts-pct',
      'True Shooting %',
      trueShooting,
      (agg) => agg.fga + agg.fta,
      (agg) => agg.fgm,
      500,
    ),
    efficiencyBoard(
      'efg-pct',
      'Effective FG %',
      (agg) => (agg.fga === 0 ? 0 : (agg.fgm + 0.5 * agg.tpm) / agg.fga),
      (agg) => agg.fga,
      (agg) => agg.fgm,
      500,
    ),
    efficiencyBoard(
      'tp-pct',
      'Three-Point %',
      (agg) => (agg.tpa === 0 ? 0 : agg.tpm / agg.tpa),
      (agg) => agg.tpa,
      (agg) => agg.tpm,
      150,
    ),
    efficiencyBoard(
      'ft-pct',
      'Free-Throw %',
      (agg) => (agg.fta === 0 ? 0 : agg.ftm / agg.fta),
      (agg) => agg.fta,
      (agg) => agg.ftm,
      150,
    ),
    totalsBoard('total-points', 'Total Points', 'points'),
    totalsBoard('total-rebounds', 'Total Rebounds', 'rebounds'),
    totalsBoard('total-assists', 'Total Assists', 'assists'),
    totalsBoard('total-threes', 'Total Threes', 'tpm'),
    {
      id: 'stocks-per-game',
      label: 'Stocks',
      group: 'stocks' as const,
      entries: playerEntries(
        qualified.map((agg) => {
          const value = round2(perGame(agg, 'steals') + perGame(agg, 'blocks'));
          return { agg, value, displayValue: value.toFixed(1), secondary: gpSecondary(agg) };
        }),
      ),
    },
    {
      id: 'games-played',
      label: 'Games Played',
      group: 'ironman' as const,
      entries: playerEntries(
        played.map((agg) => ({
          agg,
          value: agg.gamesPlayed,
          displayValue: String(agg.gamesPlayed),
          secondary: gpSecondary(agg),
        })),
      ),
    },
    {
      id: 'total-minutes',
      label: 'Total Minutes',
      group: 'ironman' as const,
      entries: playerEntries(
        played.map((agg) => {
          const value = round1(agg.seconds / 60);
          return { agg, value, displayValue: value.toFixed(1), secondary: gpSecondary(agg) };
        }),
      ),
    },
    {
      id: 'double-doubles',
      label: 'Double-Doubles',
      group: 'counting' as const,
      entries: playerEntries(
        played
          .filter((agg) => agg.doubleDoubles + agg.tripleDoubles > 0)
          .map((agg) => ({
            agg,
            value: agg.doubleDoubles + agg.tripleDoubles,
            displayValue: String(agg.doubleDoubles + agg.tripleDoubles),
            secondary: gpSecondary(agg),
          })),
      ),
    },
    {
      id: 'triple-doubles',
      label: 'Triple-Doubles',
      group: 'counting' as const,
      entries: playerEntries(
        played
          .filter((agg) => agg.tripleDoubles > 0)
          .map((agg) => ({
            agg,
            value: agg.tripleDoubles,
            displayValue: String(agg.tripleDoubles),
            secondary: gpSecondary(agg),
          })),
      ),
    },
    teamBoard(
      'team-pace',
      'Team Pace',
      (stats) => stats.pace,
      (stats) => stats.pace.toFixed(1),
    ),
    teamBoard(
      'team-offensive-rating',
      'Offensive Rating',
      (stats) => stats.offRtg,
      (stats) => stats.offRtg.toFixed(1),
    ),
    teamBoard(
      'team-defensive-rating',
      'Defensive Rating',
      (stats) => stats.defRtg,
      (stats) => stats.defRtg.toFixed(1),
      true,
    ),
    teamBoard(
      'team-net-rating',
      'Net Rating',
      (stats) => stats.netRtg,
      (stats) => stats.netRtg.toFixed(1),
    ),
    teamBoard(
      'team-bench-scoring',
      'Bench Scoring',
      (stats) => stats.benchScoring,
      (stats) => stats.benchScoring.toFixed(1),
    ),
    teamBoard(
      'team-home-record',
      'Home Record',
      (stats) => stats.homeWins,
      (stats) => `${String(stats.homeWins)}-${String(stats.homeLosses)}`,
    ),
    teamBoard(
      'team-away-record',
      'Away Record',
      (stats) => stats.awayWins,
      (stats) => `${String(stats.awayWins)}-${String(stats.awayLosses)}`,
    ),
  ];
}

export interface RewriteAwardCandidate {
  playerId: string | null;
  displayName: string;
  teamId: string;
  teamName: string;
  isUserTeam: boolean;
  score: number;
  summary: string;
  statLine: string;
}

export interface RewriteAwardBoard {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  winner: RewriteAwardCandidate | null;
  finalists: RewriteAwardCandidate[];
  candidates: RewriteAwardCandidate[];
  decided: boolean;
}

function statLineOf(agg: PlayerAggregate): string {
  const line = (field: keyof PlayerAggregate): string => perGame(agg, field).toFixed(1);
  return `${line('points')} PTS · ${line('rebounds')} REB · ${line('assists')} AST · ${line('steals')} STL · ${line('blocks')} BLK`;
}

function candidateOf(
  scenario: RewriteScenario,
  agg: PlayerAggregate,
  score: number,
  summary: string,
  statLine = statLineOf(agg),
): RewriteAwardCandidate {
  return {
    playerId: agg.playerId,
    displayName: agg.displayName,
    teamId: agg.teamId,
    teamName: agg.teamName,
    isUserTeam: agg.teamId === scenario.teamId,
    score: round2(score),
    summary,
    statLine,
  };
}

function singleAwardBoard(
  scenario: RewriteScenario,
  standingsByTeam: ReadonlyMap<string, RewriteStandingRow>,
  input: {
    id: string;
    title: string;
    subtitle: string;
    description: string;
    candidates: RewriteAwardCandidate[];
    decided: boolean;
  },
): RewriteAwardBoard {
  void standingsByTeam;
  const candidates = input.candidates.slice(0, 5);
  return {
    id: input.id,
    title: input.title,
    subtitle: input.subtitle,
    description: input.description,
    winner: input.decided ? (candidates[0] ?? null) : null,
    finalists: candidates.slice(0, 3),
    candidates,
    decided: input.decided,
  };
}

function lineupAwardBoard(input: {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  picks: RewriteAwardCandidate[];
  decided: boolean;
}): RewriteAwardBoard {
  const candidates = input.picks.slice(0, 5);
  return {
    id: input.id,
    title: input.title,
    subtitle: input.subtitle,
    description: input.description,
    winner: input.decided ? (candidates[0] ?? null) : null,
    finalists: candidates.slice(0, 3),
    candidates,
    decided: input.decided,
  };
}

export function rewriteAwards(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { awards: RewriteAwardBoard[] } {
  const aggregates = rewritePlayerAggregates(state, scenario, { phase: 'regular' });
  const qualGames = gamesQualification(state);
  const regularDecided = state.completedRegularSlots >= 82;
  const standings = computeRewriteStandings(state, scenario);
  const standingsByTeam = new Map(
    [...standings.east, ...standings.west].map((row) => [row.teamId, row]),
  );
  const qualified = aggregates.filter((agg) => agg.gamesPlayed > 0 && agg.gamesPlayed >= qualGames);
  const playerKnown = (agg: PlayerAggregate): RewritePlayer | undefined =>
    playerById(scenario, agg.playerId)?.player;
  const teamRecordText = (teamId: string): string => {
    const row = standingsByTeam.get(teamId);
    return row === undefined ? '' : ` ${String(row.wins)}-${String(row.losses)} team record.`;
  };
  const mvpScore = (agg: PlayerAggregate): number => {
    const row = standingsByTeam.get(agg.teamId);
    const winPct = row?.winPct ?? 0.5;
    return (
      perGame(agg, 'points') +
      perGame(agg, 'rebounds') * 0.8 +
      perGame(agg, 'assists') * 0.9 +
      perGame(agg, 'steals') +
      perGame(agg, 'blocks') * 1.2 +
      (winPct - 0.5) * 14 +
      trueShooting(agg) * 6
    );
  };
  const defensiveScore = (agg: PlayerAggregate): number => {
    const row = standingsByTeam.get(agg.teamId);
    const teamDef = rewriteTeamStats(state, agg.teamId).defRtg;
    void row;
    const known = playerKnown(agg);
    const defenseRating = known?.summaryRatings.defenseRating ?? 70;
    return (
      perGame(agg, 'steals') * 1.6 +
      perGame(agg, 'blocks') * 2.1 +
      perGame(agg, 'rebounds') * 0.35 +
      (110 - (teamDef === 0 ? 108 : teamDef)) * 0.08 +
      defenseRating * 0.04
    );
  };
  const sortedCandidates = (
    pool: PlayerAggregate[],
    scoreOf: (agg: PlayerAggregate) => number,
    summaryOf: (agg: PlayerAggregate) => string,
  ): RewriteAwardCandidate[] =>
    [...pool]
      .sort(
        (left, right) =>
          scoreOf(right) - scoreOf(left) || (left.playerId < right.playerId ? -1 : 1),
      )
      .map((agg) => candidateOf(scenario, agg, scoreOf(agg), summaryOf(agg)));

  const mvpCandidates = sortedCandidates(
    qualified,
    mvpScore,
    (agg) => `Engine of the ${agg.teamName} attack.${teamRecordText(agg.teamId)}`,
  );
  const dpoyCandidates = sortedCandidates(
    qualified,
    defensiveScore,
    (agg) =>
      `Disrupts possessions at the point of attack and the rim.${teamRecordText(agg.teamId)}`,
  );
  const sixthCandidates = sortedCandidates(
    qualified.filter((agg) => agg.starts * 2 < agg.gamesPlayed),
    (agg) =>
      perGame(agg, 'points') + perGame(agg, 'rebounds') * 0.4 + perGame(agg, 'assists') * 0.4,
    (agg) =>
      `Relied on off the bench in ${String(agg.gamesPlayed - agg.starts)} of ${String(agg.gamesPlayed)} games.`,
  );
  const scoringCandidates = sortedCandidates(
    qualified,
    (agg) => perGame(agg, 'points'),
    (agg) => `Led qualified scorers at ${perGame(agg, 'points').toFixed(1)} points per game.`,
  );
  const rookieCandidates = sortedCandidates(
    qualified.filter((agg) => playerKnown(agg)?.isRookie === true),
    mvpScore,
    (agg) => `Top rookie production in a ${String(agg.gamesPlayed)}-game debut season.`,
  );
  const improvedCandidates = [...qualified]
    .map((agg) => ({
      agg,
      gap: perGame(agg, 'points') - realPointsPerGame(playerKnown(agg) ?? ({} as RewritePlayer)),
    }))
    .filter((row) => row.gap > 0 && playerKnown(row.agg) !== undefined)
    .sort((left, right) => right.gap - left.gap)
    .map(({ agg, gap }) =>
      candidateOf(
        scenario,
        agg,
        gap,
        `Up from ${realPointsPerGame(playerKnown(agg) as RewritePlayer).toFixed(1)} real points per game to ${perGame(agg, 'points').toFixed(1)}.`,
      ),
    );
  const clutchCandidates = [...qualified]
    .filter((agg) => agg.clutchGames > 0)
    .sort(
      (left, right) =>
        right.clutchProduction / Math.max(1, right.clutchGames) -
          left.clutchProduction / Math.max(1, left.clutchGames) ||
        right.clutchPoints - left.clutchPoints,
    )
    .map((agg) =>
      candidateOf(
        scenario,
        agg,
        agg.clutchProduction / Math.max(1, agg.clutchGames),
        `Produced ${(agg.clutchProduction / Math.max(1, agg.clutchGames)).toFixed(1)} points+rebounds+assists per game in ${String(agg.clutchGames)} games decided by five or fewer.`,
        `${(agg.clutchProduction / Math.max(1, agg.clutchGames)).toFixed(1)} clutch PTS+REB+AST · ${perGame(agg, 'points').toFixed(1)} PPG overall`,
      ),
    );

  // Coach of the year from roster-strength expectation.
  const strengths = new Map<string, number>();
  for (const team of scenario.teams) {
    let weighted = 0;
    let workload = 0;
    for (const player of team.roster) {
      const weight = realMinutesPerGame(player) + 1;
      weighted += overallOf(player) * weight;
      workload += weight;
    }
    strengths.set(team.teamId, workload === 0 ? 70 : weighted / workload);
  }
  const meanStrength =
    [...strengths.values()].reduce((sum, value) => sum + value, 0) / Math.max(1, strengths.size);
  const coachCandidates: RewriteAwardCandidate[] = scenario.teams
    .map((team) => {
      const stats = rewriteTeamStats(state, team.teamId);
      const expected = Math.round(
        Math.max(
          4,
          Math.min(78, 41 + ((strengths.get(team.teamId) ?? meanStrength) - meanStrength) * 2.4),
        ),
      );
      const paceWins = stats.games === 0 ? expected : round1((stats.wins / stats.games) * 82);
      return {
        team,
        stats,
        expected,
        paceWins,
        score: round1(paceWins - expected),
      };
    })
    .filter((row) => row.stats.games > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 5)
    .map((row) => ({
      playerId: null,
      displayName: row.team.teamId === scenario.teamId ? scenario.coachName : row.team.displayName,
      teamId: row.team.teamId,
      teamName: row.team.displayName,
      isUserTeam: row.team.teamId === scenario.teamId,
      score: row.score,
      summary: `${row.paceWins.toFixed(1)} pace wins against a ${String(row.expected)}-win roster-strength expectation.`,
      statLine: `${String(row.stats.wins)}-${String(row.stats.losses)} · ${row.paceWins.toFixed(1)} pace wins`,
    }));

  const pickPositional = (
    pool: PlayerAggregate[],
    scoreOf: (agg: PlayerAggregate) => number,
    summaryOf: (agg: PlayerAggregate) => string,
  ): RewriteAwardCandidate[] => {
    const groups = ['G', 'G', 'F', 'F', 'C'] as const;
    const remaining = [...pool];
    const picks: PlayerAggregate[] = [];
    const groupOf = (agg: PlayerAggregate): string[] => {
      const playable = playerKnown(agg)?.positions.playable ?? [];
      const groupsFound: string[] = [];
      if (playable.includes('PG') || playable.includes('SG')) groupsFound.push('G');
      if (playable.includes('SF') || playable.includes('PF')) groupsFound.push('F');
      if (playable.includes('C')) groupsFound.push('C');
      return groupsFound;
    };
    for (const group of groups) {
      remaining.sort((left, right) => scoreOf(right) - scoreOf(left));
      const index = remaining.findIndex((agg) => groupOf(agg).includes(group));
      const pick = index >= 0 ? remaining[index] : remaining[0];
      if (pick === undefined) break;
      picks.push(pick);
      remaining.splice(remaining.indexOf(pick), 1);
    }
    return picks.map((agg) => candidateOf(scenario, agg, scoreOf(agg), summaryOf(agg)));
  };

  const regularSummary = (agg: PlayerAggregate): string =>
    `${statLineOf(agg)} in ${String(agg.gamesPlayed)} games.${teamRecordText(agg.teamId)}`;
  const allLeaguePicks = pickPositional(qualified, mvpScore, regularSummary);
  const allDefensivePicks = pickPositional(qualified, defensiveScore, regularSummary);
  const allRookiePicks = pickPositional(
    qualified.filter((agg) => playerKnown(agg)?.isRookie === true),
    mvpScore,
    regularSummary,
  );

  const playoffAward = (
    id: string,
    title: string,
    subtitle: string,
    description: string,
    round: number,
    restrictTeamIds: ReadonlySet<string> | null,
    decided: boolean,
  ): RewriteAwardBoard => {
    if (!decided) {
      return {
        id,
        title,
        subtitle,
        description,
        winner: null,
        finalists: [],
        candidates: [],
        decided: false,
      };
    }
    const pool = rewritePlayerAggregates(state, scenario, {
      phase: 'playoff',
      round,
      ...(restrictTeamIds === null ? {} : { teamIds: restrictTeamIds }),
    }).filter((agg) => agg.gamesPlayed > 0);
    const candidates = [...pool]
      .sort(
        (left, right) =>
          right.points / Math.max(1, right.gamesPlayed) -
            left.points / Math.max(1, left.gamesPlayed) || right.assists - left.assists,
      )
      .slice(0, 5)
      .map((agg) =>
        candidateOf(
          scenario,
          agg,
          perGame(agg, 'points') + perGame(agg, 'rebounds') * 0.7 + perGame(agg, 'assists') * 0.7,
          `Best postseason production (${perGame(agg, 'points').toFixed(1)} points per game) of the deciding round.${teamRecordText(agg.teamId)}`,
        ),
      );
    return {
      id,
      title,
      subtitle,
      description,
      winner: candidates[0] ?? null,
      finalists: candidates.slice(0, 3),
      candidates,
      decided: true,
    };
  };

  const eastFinalSeries = state.playoffs.series.find((series) => series.seriesId === 'r3-e0');
  const westFinalSeries = state.playoffs.series.find((series) => series.seriesId === 'r3-w0');
  const eastFinalWinner =
    eastFinalSeries === undefined ? null : seriesWinner(scenario, eastFinalSeries);
  const westFinalWinner =
    westFinalSeries === undefined ? null : seriesWinner(scenario, westFinalSeries);
  const champion = state.playoffs.championTeamId;

  return {
    awards: [
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'mvp',
        title: 'League MVP',
        subtitle: 'Most Valuable Player',
        description: 'The season\u2019s most valuable player by production and team success.',
        candidates: mvpCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'dpoy',
        title: 'Defensive Player of the Year',
        subtitle: 'Defensive Player of the Year',
        description: 'The league\u2019s top defender by stocks, rebounding, and team defense.',
        candidates: dpoyCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'sixth-man',
        title: 'Sixth Man of the Year',
        subtitle: 'Sixth Man of the Year',
        description: 'The most productive player who rarely starts.',
        candidates: sixthCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'scoring-champ',
        title: 'Scoring Champion',
        subtitle: 'Scoring title',
        description: 'Highest qualified points-per-game average in the league.',
        candidates: scoringCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'rookie-of-the-year',
        title: 'Rookie of the Year',
        subtitle: 'Rookie of the Year',
        description: 'Best debut season among true rookies.',
        candidates: rookieCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'most-improved',
        title: 'Most Improved Player',
        subtitle: 'Most Improved',
        description: 'Largest points-per-game jump over the player\u2019s real season.',
        candidates: improvedCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'coach-of-the-year',
        title: 'Coach of the Year',
        subtitle: 'Coach of the Year',
        description: 'Biggest overperformance against roster-strength expectation.',
        candidates: coachCandidates,
        decided: regularDecided,
      }),
      lineupAwardBoard({
        id: 'all-league',
        title: 'All-League Team',
        subtitle: 'All-League First Team',
        description: 'The two guards, two forwards, and center who defined the season.',
        picks: allLeaguePicks,
        decided: regularDecided,
      }),
      lineupAwardBoard({
        id: 'all-defensive',
        title: 'All-Defensive Team',
        subtitle: 'All-Defensive First Team',
        description: 'The two guards, two forwards, and center who anchored the defenses.',
        picks: allDefensivePicks,
        decided: regularDecided,
      }),
      lineupAwardBoard({
        id: 'all-rookie',
        title: 'All-Rookie Team',
        subtitle: 'All-Rookie Team',
        description: 'The five best true rookies, picked by position group.',
        picks: allRookiePicks,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'clutch-player',
        title: 'Clutch Player of the Year',
        subtitle: 'Clutch Player',
        description: 'Best per-game production in games decided by five points or fewer.',
        candidates: clutchCandidates,
        decided: regularDecided,
      }),
      playoffAward(
        'conference-finals-mvp-east',
        'Eastern Conference Finals MVP',
        'East Finals MVP',
        'Most valuable player of the Eastern Conference Finals.',
        3,
        eastFinalWinner === null ? new Set() : new Set([eastFinalWinner]),
        eastFinalWinner !== null,
      ),
      playoffAward(
        'conference-finals-mvp-west',
        'Western Conference Finals MVP',
        'West Finals MVP',
        'Most valuable player of the Western Conference Finals.',
        3,
        westFinalWinner === null ? new Set() : new Set([westFinalWinner]),
        westFinalWinner !== null,
      ),
      playoffAward(
        'finals-mvp',
        'Finals MVP',
        'NBA Finals MVP',
        'Most valuable player of the Finals, from the championship team.',
        4,
        champion === null ? new Set() : new Set([champion]),
        champion !== null,
      ),
    ],
  };
}

export interface RewriteFidelityResult {
  grade: 'fell-short' | 'matched' | 'rewrote';
  directiveMet: boolean;
  revisionist: boolean;
  champion: boolean;
  banner: boolean;
  stamp: 'matched' | 'rewrote' | null;
  wins: number;
  losses: number;
  realWins: number;
  realLosses: number;
  playoffFinish: RewritePlayoffFinish;
  playoffWins: number;
  playoffLosses: number;
  realPlayoffFinish: RewriteScenario['realPlayoffFinish'];
  realPlayoffWins: number;
  realPlayoffLosses: number;
  playoffPointDifferential: number;
  realPlayoffPointDifferential: number;
  dominantPostseason: boolean;
  explanation: string;
}

export function rewriteFidelity(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteFidelityResult {
  const record = userRegularRecord(state, scenario);
  const playoffFinish = deriveUserPlayoffFinish(state, scenario);
  const playoff = userPlayoffRecord(state, scenario);
  const champion =
    state.playoffs.championTeamId === scenario.teamId || playoffFinish === 'champion';
  const finishRank = PLAYOFF_FINISH_RANK[playoffFinish];
  const realFinishRank = PLAYOFF_FINISH_RANK[scenario.realPlayoffFinish];
  const bothChampion = champion && scenario.realChampion;
  const rewrote =
    record.wins > scenario.realWins ||
    finishRank > realFinishRank ||
    (bothChampion &&
      (playoff.wins > scenario.realPlayoffWins ||
        (playoff.wins === scenario.realPlayoffWins &&
          playoff.pointDifferential > scenario.realPlayoffPointDifferential)));
  const matched =
    !rewrote &&
    (playoffFinish === scenario.realPlayoffFinish ||
      Math.abs(record.wins - scenario.realWins) <= scenario.fidelityMarginWins);
  const grade = rewrote ? 'rewrote' : matched ? 'matched' : 'fell-short';
  let directiveMet: boolean;
  if (scenario.realChampion) {
    directiveMet = champion;
  } else if (scenario.id === '2015-16-warriors') {
    directiveMet = record.wins > 73 || champion;
  } else if (scenario.id === '2023-24-spurs') {
    directiveMet = record.wins > 22 || champion;
  } else {
    directiveMet = champion || record.wins > scenario.realWins || finishRank > realFinishRank;
  }
  const dominantPostseason = champion && playoff.wins >= 12 && playoff.pointDifferential >= 75;
  const explanation =
    grade === 'rewrote'
      ? `${String(record.wins)}-${String(record.losses)} with a ${PLAYOFF_FINISH_LABELS[playoffFinish].toLowerCase()} finish beats the real ${String(scenario.realWins)}-${String(scenario.realLosses)} (${PLAYOFF_FINISH_LABELS[scenario.realPlayoffFinish].toLowerCase()}) — history rewritten.`
      : grade === 'matched'
        ? `${String(record.wins)}-${String(record.losses)} with a ${PLAYOFF_FINISH_LABELS[playoffFinish].toLowerCase()} finish tracks the real ${String(scenario.realWins)}-${String(scenario.realLosses)} (${PLAYOFF_FINISH_LABELS[scenario.realPlayoffFinish].toLowerCase()}) — history matched.`
        : `${String(record.wins)}-${String(record.losses)} with a ${PLAYOFF_FINISH_LABELS[playoffFinish].toLowerCase()} finish falls short of the real ${String(scenario.realWins)}-${String(scenario.realLosses)} (${PLAYOFF_FINISH_LABELS[scenario.realPlayoffFinish].toLowerCase()}).`;
  return {
    grade,
    directiveMet,
    revisionist: champion && state.coaching.systemId !== scenario.nativeSystem,
    champion,
    banner: champion,
    stamp: grade === 'fell-short' ? null : grade,
    wins: record.wins,
    losses: record.losses,
    realWins: scenario.realWins,
    realLosses: scenario.realLosses,
    playoffFinish,
    playoffWins: playoff.wins,
    playoffLosses: playoff.losses,
    realPlayoffFinish: scenario.realPlayoffFinish,
    realPlayoffWins: scenario.realPlayoffWins,
    realPlayoffLosses: scenario.realPlayoffLosses,
    playoffPointDifferential: playoff.pointDifferential,
    realPlayoffPointDifferential: scenario.realPlayoffPointDifferential,
    dominantPostseason,
    explanation,
  };
}

export interface RewriteRealVsSimRow {
  label: string;
  real: string;
  sim: string;
  highlight: boolean;
}

export interface RewriteRealVsSim {
  fidelity: RewriteFidelityResult;
  rows: RewriteRealVsSimRow[];
}

function signed(value: number): string {
  return value > 0 ? `+${String(value)}` : String(value);
}

export function rewriteRealVsSim(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteRealVsSim {
  const fidelity = rewriteFidelity(state, scenario);
  const userTeam = rewriteTeamOf(scenario, scenario.teamId);
  const simStats = rewriteTeamStats(state, scenario.teamId);
  const aggregates = rewritePlayerAggregates(state, scenario, { phase: 'regular' });
  const starAgg = aggregates.find(
    (agg) => agg.playerId === scenario.realStar.playerId && agg.teamId === scenario.teamId,
  );
  const starSimLine =
    starAgg !== undefined && starAgg.gamesPlayed > 0
      ? `${perGame(starAgg, 'points').toFixed(1)} PPG · ${perGame(starAgg, 'rebounds').toFixed(1)} RPG · ${perGame(starAgg, 'assists').toFixed(1)} APG`
      : 'No games yet';
  const starRealLine = `${scenario.realStar.ppg.toFixed(1)} PPG · ${scenario.realStar.rpg.toFixed(1)} RPG · ${scenario.realStar.apg.toFixed(1)} APG`;
  const row = (
    label: string,
    real: string,
    sim: string,
    highlight: boolean,
  ): RewriteRealVsSimRow => ({ label, real, sim, highlight });
  return {
    fidelity,
    rows: [
      row(
        'Record',
        `${String(scenario.realWins)}-${String(scenario.realLosses)}`,
        `${String(fidelity.wins)}-${String(fidelity.losses)}`,
        fidelity.wins !== scenario.realWins,
      ),
      row(
        'Playoff Finish',
        PLAYOFF_FINISH_LABELS[scenario.realPlayoffFinish],
        PLAYOFF_FINISH_LABELS[fidelity.playoffFinish],
        PLAYOFF_FINISH_RANK[fidelity.playoffFinish] !==
          PLAYOFF_FINISH_RANK[scenario.realPlayoffFinish],
      ),
      row(
        'Playoff Record',
        `${String(scenario.realPlayoffWins)}-${String(scenario.realPlayoffLosses)}`,
        `${String(fidelity.playoffWins)}-${String(fidelity.playoffLosses)}`,
        fidelity.playoffWins !== scenario.realPlayoffWins,
      ),
      row(
        'Playoff Point Differential',
        signed(scenario.realPlayoffPointDifferential),
        signed(fidelity.playoffPointDifferential),
        fidelity.playoffPointDifferential !== scenario.realPlayoffPointDifferential,
      ),
      row(scenario.realStar.displayName, starRealLine, starSimLine, starSimLine !== starRealLine),
      row(
        'Pace',
        userTeam.realStats.pace.toFixed(1),
        simStats.pace.toFixed(1),
        simStats.games > 0 && simStats.pace !== round1(userTeam.realStats.pace),
      ),
      row(
        'Offensive Rating',
        userTeam.realStats.offRtg.toFixed(1),
        simStats.offRtg.toFixed(1),
        simStats.games > 0 && simStats.offRtg !== round1(userTeam.realStats.offRtg),
      ),
      row(
        'Defensive Rating',
        userTeam.realStats.defRtg.toFixed(1),
        simStats.defRtg.toFixed(1),
        simStats.games > 0 && simStats.defRtg !== round1(userTeam.realStats.defRtg),
      ),
      row(
        'Net Rating',
        userTeam.realStats.netRtg.toFixed(1),
        simStats.netRtg.toFixed(1),
        simStats.games > 0 && simStats.netRtg !== round1(userTeam.realStats.netRtg),
      ),
      row(
        'Bench Scoring',
        userTeam.realStats.benchScoring.toFixed(1),
        simStats.benchScoring.toFixed(1),
        simStats.games > 0 && simStats.benchScoring !== round1(userTeam.realStats.benchScoring),
      ),
      row(
        'Home Record',
        `${String(userTeam.realStats.homeWins)}-${String(userTeam.realStats.homeLosses)}`,
        `${String(simStats.homeWins)}-${String(simStats.homeLosses)}`,
        simStats.homeWins !== userTeam.realStats.homeWins,
      ),
      row(
        'Away Record',
        `${String(userTeam.realStats.awayWins)}-${String(userTeam.realStats.awayLosses)}`,
        `${String(simStats.awayWins)}-${String(simStats.awayLosses)}`,
        simStats.awayWins !== userTeam.realStats.awayWins,
      ),
    ],
  };
}

export type RewriteStoryKind =
  | 'comeback'
  | 'injury-crisis'
  | 'breakout'
  | 'record-chase'
  | 'streak'
  | 'shootout'
  | 'playoff'
  | 'championship';

export interface RewriteStoryMoment {
  gameId: string;
  slot: number;
  round: number | null;
  kind: RewriteStoryKind;
  title: string;
  detail: string;
  gameLabel: string;
}

export function rewriteStoryMoments(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteStoryMoment[] {
  const userTeamId = scenario.teamId;
  const userGames = state.games.filter(
    (game) => game.homeTeamId === userTeamId || game.awayTeamId === userTeamId,
  );
  if (userGames.length === 0) return [];
  const userTeam = rewriteTeamOf(scenario, userTeamId);
  const opponentOf = (game: RewriteGameResult): RewriteLeagueTeam =>
    rewriteTeamOf(scenario, game.homeTeamId === userTeamId ? game.awayTeamId : game.homeTeamId);
  const labelOf = (game: RewriteGameResult): string => {
    const opponent = opponentOf(game);
    const at = game.homeTeamId === userTeamId ? 'vs' : 'at';
    return game.phase === 'regular'
      ? `Game ${String(game.slot)} · ${at} ${opponent.displayName}`
      : `Round ${String(game.round)} Game ${String(game.gameOrdinal)} · ${at} ${opponent.displayName}`;
  };
  const userWon = (game: RewriteGameResult): boolean =>
    game.homeTeamId === userTeamId
      ? game.homePoints > game.awayPoints
      : game.awayPoints > game.homePoints;
  const userPoints = (game: RewriteGameResult): number =>
    game.homeTeamId === userTeamId ? game.homePoints : game.awayPoints;
  const oppPoints = (game: RewriteGameResult): number =>
    game.homeTeamId === userTeamId ? game.awayPoints : game.homePoints;

  interface Candidate extends RewriteStoryMoment {
    order: number;
  }
  const candidates: Candidate[] = [];
  const seenKindGame = new Set<string>();
  const push = (
    kind: RewriteStoryKind,
    game: RewriteGameResult,
    title: string,
    detail: string,
  ): void => {
    const key = `${kind}:${game.gameId}`;
    if (seenKindGame.has(key)) return;
    seenKindGame.add(key);
    candidates.push({
      gameId: game.gameId,
      slot: game.slot,
      round: game.round,
      kind,
      title,
      detail,
      gameLabel: labelOf(game),
      order: state.games.indexOf(game),
    });
  };

  // Biggest comeback in a user win.
  let bestComeback: { game: RewriteGameResult; deficit: number } | null = null;
  for (const game of userGames) {
    if (!userWon(game)) continue;
    const deficit =
      game.homeTeamId === userTeamId ? game.largestDeficit.home : game.largestDeficit.away;
    if (bestComeback === null || deficit > bestComeback.deficit) bestComeback = { game, deficit };
  }
  if (bestComeback !== null && bestComeback.deficit >= 8) {
    push(
      'comeback',
      bestComeback.game,
      `${userTeam.displayName} comeback`,
      `Trailed by ${String(bestComeback.deficit)} points and won ${String(userPoints(bestComeback.game))}-${String(oppPoints(bestComeback.game))} against ${opponentOf(bestComeback.game).displayName}.`,
    );
  }
  // Largest win.
  let largestWin: RewriteGameResult | null = null;
  for (const game of userGames) {
    if (!userWon(game)) continue;
    if (
      largestWin === null ||
      userPoints(game) - oppPoints(game) > userPoints(largestWin) - oppPoints(largestWin)
    ) {
      largestWin = game;
    }
  }
  if (largestWin !== null) {
    push(
      'record-chase',
      largestWin,
      'Largest win of the season',
      `Beat ${opponentOf(largestWin).displayName} by ${String(userPoints(largestWin) - oppPoints(largestWin))} points, ${String(userPoints(largestWin))}-${String(oppPoints(largestWin))}.`,
    );
  }
  // Longest win streak.
  let streakBest: { length: number; endGame: RewriteGameResult | null } = {
    length: 0,
    endGame: null,
  };
  let currentStreak = 0;
  let currentEnd: RewriteGameResult | null = null;
  for (const game of userGames) {
    if (userWon(game)) {
      currentStreak += 1;
      currentEnd = game;
      if (currentStreak > streakBest.length) {
        streakBest = { length: currentStreak, endGame: game };
      }
    } else {
      currentStreak = 0;
      currentEnd = null;
    }
  }
  void currentEnd;
  if (streakBest.length >= 3 && streakBest.endGame !== null) {
    push(
      'streak',
      streakBest.endGame,
      `${String(streakBest.length)}-game win streak`,
      `Won ${String(streakBest.length)} straight games, capped by ${String(userPoints(streakBest.endGame))}-${String(oppPoints(streakBest.endGame))} against ${opponentOf(streakBest.endGame).displayName}.`,
    );
  }
  // Season-high team scoring.
  let teamHigh: RewriteGameResult | null = null;
  for (const game of userGames) {
    if (teamHigh === null || userPoints(game) > userPoints(teamHigh)) teamHigh = game;
  }
  if (teamHigh !== null) {
    push(
      'record-chase',
      teamHigh,
      'Season-high team scoring',
      `Scored ${String(userPoints(teamHigh))} points against ${opponentOf(teamHigh).displayName}.`,
    );
  }
  // 40-point nights by user players.
  let fortyNight: { game: RewriteGameResult; playerId: string; points: number } | null = null;
  for (const game of userGames) {
    const box = game.homeTeamId === userTeamId ? game.home : game.away;
    for (const line of box.players) {
      if (line.points >= 40 && (fortyNight === null || line.points > fortyNight.points)) {
        fortyNight = { game, playerId: line.playerId, points: line.points };
      }
    }
  }
  if (fortyNight !== null) {
    const known = playerById(scenario, fortyNight.playerId)?.player;
    push(
      'record-chase',
      fortyNight.game,
      '40-point night',
      `${known?.displayName ?? fortyNight.playerId} scored ${String(fortyNight.points)} points against ${opponentOf(fortyNight.game).displayName}.`,
    );
  }
  // Breakout: best non-star user scoring night well above his season average.
  const regularAgg = rewritePlayerAggregates(state, scenario, { phase: 'regular' });
  let breakout: { game: RewriteGameResult; playerId: string; points: number } | null = null;
  for (const game of userGames) {
    const box = game.homeTeamId === userTeamId ? game.home : game.away;
    for (const line of box.players) {
      if (line.playerId === scenario.realStar.playerId) continue;
      if (line.points < 25) continue;
      const agg = regularAgg.find(
        (entry) => entry.playerId === line.playerId && entry.teamId === userTeamId,
      );
      const seasonPpg = agg === undefined ? 0 : perGame(agg, 'points');
      if (line.points < seasonPpg + 10) continue;
      if (breakout === null || line.points > breakout.points) {
        breakout = { game, playerId: line.playerId, points: line.points };
      }
    }
  }
  if (breakout !== null) {
    const known = playerById(scenario, breakout.playerId)?.player;
    push(
      'breakout',
      breakout.game,
      'Breakout performance',
      `${known?.displayName ?? breakout.playerId} erupted for ${String(breakout.points)} points against ${opponentOf(breakout.game).displayName}.`,
    );
  }
  // Shootout.
  let shootout: RewriteGameResult | null = null;
  for (const game of userGames) {
    if (
      shootout === null ||
      game.homePoints + game.awayPoints > shootout.homePoints + shootout.awayPoints
    ) {
      shootout = game;
    }
  }
  if (shootout !== null && shootout.homePoints + shootout.awayPoints >= 235) {
    push(
      'shootout',
      shootout,
      'Shootout',
      `${String(shootout.homePoints)}-${String(shootout.awayPoints)} against ${opponentOf(shootout).displayName} cleared ${String(shootout.homePoints + shootout.awayPoints)} combined points.`,
    );
  }
  // Injury-crisis win: won while the real star didn't appear.
  let crisisWin: RewriteGameResult | null = null;
  for (const game of userGames) {
    if (!userWon(game)) continue;
    const box = game.homeTeamId === userTeamId ? game.home : game.away;
    const starLine = box.players.find((line) => line.playerId === scenario.realStar.playerId);
    if (starLine !== undefined && starLine.seconds > 0) continue;
    if (
      crisisWin === null ||
      userPoints(game) - oppPoints(game) > userPoints(crisisWin) - oppPoints(crisisWin)
    ) {
      crisisWin = game;
    }
  }
  if (crisisWin !== null) {
    push(
      'injury-crisis',
      crisisWin,
      'Won short-handed',
      `Beat ${opponentOf(crisisWin).displayName} ${String(userPoints(crisisWin))}-${String(oppPoints(crisisWin))} with ${scenario.realStar.displayName} unavailable.`,
    );
  }
  // Playoff clinchers and the championship.
  for (const series of state.playoffs.series) {
    if (series.highTeamId !== userTeamId && series.lowTeamId !== userTeamId) continue;
    if (seriesWinner(scenario, series) !== userTeamId) continue;
    const clincher = series.games[series.games.length - 1];
    if (clincher === undefined) continue;
    const game = state.games.find((entry) => entry.gameId === clincher.gameId);
    if (game === undefined) continue;
    if (series.round === 4) {
      push(
        'championship',
        game,
        'Championship clincher',
        `${userTeam.displayName} closed out ${opponentOf(game).displayName} to win the title.`,
      );
    } else {
      push(
        'playoff',
        game,
        'Series clincher',
        `Closed out the ${opponentOf(game).displayName} series in round ${String(series.round)}.`,
      );
    }
  }

  let selected = candidates;
  if (selected.length > 16) {
    const priority = [...selected]
      .sort((left, right) => {
        const rank = (kind: RewriteStoryKind): number =>
          kind === 'championship' ? 0 : kind === 'playoff' ? 1 : 2;
        return rank(left.kind) - rank(right.kind) || left.order - right.order;
      })
      .slice(0, 16);
    selected = priority.sort((left, right) => left.order - right.order);
  } else {
    selected = [...selected].sort((left, right) => left.order - right.order);
  }
  return selected.map((candidate) => ({
    gameId: candidate.gameId,
    slot: candidate.slot,
    round: candidate.round,
    kind: candidate.kind,
    title: candidate.title,
    detail: candidate.detail,
    gameLabel: candidate.gameLabel,
  }));
}

export interface RewriteRunSummaryResult {
  runId: string;
  scenarioId: RewriteScenario['id'];
  status: RewriteRunState['status'];
  wins: number;
  losses: number;
  playoffFinish: RewriteFidelityResult['playoffFinish'];
  champion: boolean;
  grade: RewriteFidelityResult['grade'];
  directiveMet: boolean;
  revisionist: boolean;
  stamp: RewriteFidelityResult['stamp'];
  winsPaceLabel: string;
}

export function rewriteRunSummary(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteRunSummaryResult {
  const fidelity = rewriteFidelity(state, scenario);
  const tracker = rewriteHistoryTracker(state, scenario);
  return {
    runId: state.runId,
    scenarioId: scenario.id,
    status: state.status,
    wins: fidelity.wins,
    losses: fidelity.losses,
    playoffFinish: fidelity.playoffFinish,
    champion: fidelity.champion,
    grade: fidelity.grade,
    directiveMet: fidelity.directiveMet,
    revisionist: fidelity.revisionist,
    stamp: fidelity.stamp,
    winsPaceLabel: tracker.paceLabel,
  };
}

export {
  computeRewriteStandings as rewriteStandings,
  finishForLostRound,
  seriesNeededWins as rewriteSeriesNeededWins,
  seriesWinner as rewriteSeriesWinner,
};

import type {
  RewriteLeagueTeam,
  RewriteRunState,
  RewriteScenario,
} from '@hoop-rush/data-contracts';
import {
  addBoxScoreCountingTotals,
  boxScoreCountingTotalsOf,
  type BoxScoreCountingField,
  effectiveFieldGoalPct,
  emptyBoxScoreCountingTotals,
  formatShootingPct,
  perGameValue,
  shootingPct,
  teamBoxTotalsOf,
  teamPaceRatingsOf,
  trueShootingPct,
} from '../../league/player-stats.ts';
import { teamRecordOfGames } from '../../league/standings.ts';
import {
  round1,
  round2,
  rewriteTeamOf,
  userRegularRecord,
  type RewriteStandingRowInternal,
} from './internal.ts';

export type RewriteStandingRow = RewriteStandingRowInternal;

/** W–L over the user's ten most recent regular-season games (fewer early in a run). */
export function rewriteLastTenRecord(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { wins: number; losses: number } {
  const record = teamRecordOfGames(state.games, scenario.teamId, { phase: 'regular', last: 10 });
  return { wins: record.wins, losses: record.losses };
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
    const ownTotals = teamBoxTotalsOf(ownBox.players);
    possFor += ownTotals.possessions;
    possAgainst += teamBoxTotalsOf(oppBox.players).possessions;
    benchPoints += ownTotals.benchPoints;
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
  const rawRatings = teamPaceRatingsOf({
    games,
    pointsFor,
    pointsAgainst,
    possessionsFor: possFor,
    possessionsAgainst: possAgainst,
  });
  const pace = round1(rawRatings.pace);
  const offRtg = round1(rawRatings.offRtg);
  const defRtg = round1(rawRatings.defRtg);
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

export type PlayerAggregate = RewritePlayerAggregate;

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
    ...emptyBoxScoreCountingTotals(),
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
        addBoxScoreCountingTotals(agg, line);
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

export function gamesQualification(state: RewriteRunState): number {
  const maxGames = maxTeamRegularGames(state);
  return Math.max(1, Math.min(50, Math.round(0.6 * maxGames)));
}

export function perGame(agg: PlayerAggregate, field: keyof PlayerAggregate): number {
  return perGameValue(agg[field] as number, agg.gamesPlayed);
}

/**
 * The one per-game display format for Rewrite (awards, leaderboards, roster
 * surfaces): round once to one decimal, then render. Pre-rounding to two
 * decimals before `toFixed(1)` double-rounds .x5 boundaries and drifts a
 * tenth of a point between boards.
 */
export function formatPerGame(value: number): string {
  return round1(value).toFixed(1);
}

export function trueShooting(line: Pick<PlayerAggregate, 'points' | 'fga' | 'fta'>): number {
  return trueShootingPct(line.points, line.fga, line.fta);
}

/** Counting totals shared by a roster row and the team totals line. */
type RosterCountingStats = Pick<RewritePlayerAggregate, BoxScoreCountingField | 'seconds'>;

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
  return { seconds: source.seconds, ...boxScoreCountingTotalsOf(source) };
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
    fieldGoalPct: shootingPct(line.fgm, line.fga),
    threePointPct: shootingPct(line.tpm, line.tpa),
    freeThrowPct: shootingPct(line.ftm, line.fta),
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
      pos: player.positions.primary,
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
    totalsCounting.seconds += agg.seconds;
    addBoxScoreCountingTotals(totalsCounting, agg);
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
        return {
          agg,
          value,
          displayValue: formatPerGame(perGame(agg, field)),
          secondary: gpSecondary(agg),
        };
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
        displayValue: String(agg[field]),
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
              displayValue: formatShootingPct(value),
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
      (agg) => effectiveFieldGoalPct(agg.fgm, agg.tpm, agg.fga),
      (agg) => agg.fga,
      (agg) => agg.fgm,
      500,
    ),
    efficiencyBoard(
      'tp-pct',
      'Three-Point %',
      (agg) => shootingPct(agg.tpm, agg.tpa),
      (agg) => agg.tpa,
      (agg) => agg.tpm,
      150,
    ),
    efficiencyBoard(
      'ft-pct',
      'Free-Throw %',
      (agg) => shootingPct(agg.ftm, agg.fta),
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
          return {
            agg,
            value,
            displayValue: formatPerGame(perGame(agg, 'steals') + perGame(agg, 'blocks')),
            secondary: gpSecondary(agg),
          };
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

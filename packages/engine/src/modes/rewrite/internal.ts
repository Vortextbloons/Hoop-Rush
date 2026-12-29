import {
  POSITION_SLOTS,
  type RewriteLeagueTeam,
  type RewritePlayoffFinish,
  type RewritePlayer,
  type RewriteRunState,
  type RewriteScenario,
} from '@hoop-rush/data-contracts';
import { canPlay } from '../../domain/positions.ts';
import { excessWorkloadMinutes, staminaStrainScale } from '../full-court/health.ts';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function rewriteTeamOf(scenario: RewriteScenario, teamId: string): RewriteLeagueTeam {
  const team = scenario.teams.find((candidate) => candidate.teamId === teamId);
  if (team === undefined) throw new Error(`rewrite: unknown team ${teamId}`);
  return team;
}

export function rewritePlayerOf(
  scenario: RewriteScenario,
  teamId: string,
  playerId: string,
): RewritePlayer {
  const team = rewriteTeamOf(scenario, teamId);
  const player = team.roster.find((candidate) => candidate.playerId === playerId);
  if (player === undefined) throw new Error(`rewrite: unknown player ${playerId} on ${teamId}`);
  return player;
}

export function realMinutesPerGame(player: RewritePlayer): number {
  return player.anchors?.minutesPerGame ?? player.stamina.historicalMpg;
}

export function rewriteGameStrain(player: RewritePlayer, minutes: number): number {
  const excess = excessWorkloadMinutes(minutes, realMinutesPerGame(player));
  return (minutes * 0.69 + excess * 1.65) * staminaStrainScale(player.stamina.rating);
}

export function recoverRewriteFatigue(
  fatigue: number,
  days: number,
  recoveryFocus: boolean,
): number {
  // Each night clears a share of accumulated strain plus a small amount of residual fatigue.
  for (let day = 0; day < days && fatigue > 0; day += 1) {
    fatigue = Math.max(0, fatigue * (recoveryFocus ? 0.68 : 0.76) - 2);
  }
  return round2(fatigue);
}

export function realPointsPerGame(player: RewritePlayer): number {
  return player.anchors?.pointsPerGame ?? 0;
}

export function overallOf(player: RewritePlayer): number {
  return player.summaryRatings.overallRating;
}

export function playerById(
  scenario: RewriteScenario,
  playerId: string,
): { player: RewritePlayer; team: RewriteLeagueTeam } | undefined {
  for (const team of scenario.teams) {
    const player = team.roster.find((candidate) => candidate.playerId === playerId);
    if (player !== undefined) return { player, team };
  }
  return undefined;
}

/**
 * Proportional integer allocation summing exactly to `total`, capped per
 * player. Excess over the cap is redistributed to uncapped players.
 */
export function allocateMinutes(weights: readonly number[], total = 240, cap = 36): number[] {
  const result = weights.map(() => 0);
  const active = weights
    .map((weight, index) => (weight > 0 ? index : -1))
    .filter((index) => index >= 0);
  if (active.length === 0) return result;
  const effectiveCap = Math.max(cap, Math.ceil(total / active.length));
  const raw = weights.map(() => 0);
  let remaining = total;
  let pool = [...active];
  for (let pass = 0; pass < active.length + 2 && remaining > 0 && pool.length > 0; pass += 1) {
    const weightTotal = pool.reduce((sum, index) => sum + (weights[index] ?? 0), 0);
    if (weightTotal <= 0) break;
    const capped: number[] = [];
    let assignedThisPass = 0;
    for (const index of pool) {
      const share = (remaining * (weights[index] ?? 0)) / weightTotal;
      raw[index] = (raw[index] ?? 0) + share;
      assignedThisPass += share;
      if ((raw[index] ?? 0) >= effectiveCap) capped.push(index);
    }
    remaining = total - raw.reduce((sum, value) => sum + value, 0);
    if (capped.length === 0) break;
    // Clamp capped players and redistribute the overflow next pass.
    let overflow = 0;
    for (const index of capped) {
      const excess = (raw[index] ?? 0) - effectiveCap;
      if (excess > 0) {
        raw[index] = effectiveCap;
        overflow += excess;
      }
    }
    remaining = overflow;
    pool = pool.filter((index) => !capped.includes(index));
    if (assignedThisPass <= 0) break;
  }
  for (let index = 0; index < result.length; index += 1) {
    result[index] = Math.floor(raw[index] ?? 0);
  }
  let assigned = result.reduce((sum, value) => sum + value, 0);
  const order = active
    .map((index) => ({ index, fraction: (raw[index] ?? 0) - Math.floor(raw[index] ?? 0) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
  for (const { index } of order) {
    if (assigned >= total) break;
    if ((result[index] ?? 0) >= effectiveCap) continue;
    result[index] = (result[index] ?? 0) + 1;
    assigned += 1;
  }
  while (assigned < total) {
    let best = -1;
    for (const index of active) {
      if ((result[index] ?? 0) >= effectiveCap) continue;
      if (best === -1 || (weights[index] ?? 0) > (weights[best] ?? 0)) best = index;
    }
    if (best === -1) break;
    result[best] = (result[best] ?? 0) + 1;
    assigned += 1;
  }
  return result;
}

export function rewriteCpuRotation(eligible: readonly RewritePlayer[]) {
  const rotation = eligible
    .map((player) => {
      // A handful of spot starts should not establish a season-long starter role.
      const games = player.anchors?.gamesPlayed ?? 20;
      const confidence = Math.sqrt(clamp(games / 20, 0, 1));
      return { player, minutes: clamp(realMinutesPerGame(player) * confidence, 1, 44) };
    })
    .sort(
      (left, right) =>
        right.minutes - left.minutes ||
        overallOf(right.player) - overallOf(left.player) ||
        (left.player.playerId < right.player.playerId ? -1 : 1),
    )
    .slice(0, 10);
  const weights = rotation.map(({ minutes }) => minutes);
  const total = weights.reduce((sum, minutes) => sum + minutes, 0);
  const cap = Math.max(38, Math.ceil(weights[0] ?? 0));
  // Full-season averages include games where teammates were missing. When all
  // are available, fit the bench into the minutes left by the five main roles.
  const core = weights.slice(0, 5);
  const coreMinutes = Math.round(core.reduce((sum, minutes) => sum + minutes, 0));
  const allocation =
    total > 240
      ? [
          ...allocateMinutes(core, coreMinutes, cap),
          ...allocateMinutes(weights.slice(5), 240 - coreMinutes, cap),
        ]
      : allocateMinutes(weights, 240, cap);
  return { selected: rotation.map(({ player }) => player), allocation };
}

/** Greedy positional five from a ranked list (best first), slots PG..C. */
export function pickStarters(
  ranked: readonly { playerId: string; positions: { playable: readonly string[] } }[],
): string[] {
  const used = new Set<string>();
  const starters: string[] = [];
  for (const slot of POSITION_SLOTS) {
    const pick =
      ranked.find(
        (player) => !used.has(player.playerId) && canPlay(player.positions.playable as never, slot),
      ) ?? ranked.find((player) => !used.has(player.playerId));
    if (pick !== undefined) {
      starters.push(pick.playerId);
      used.add(pick.playerId);
    }
  }
  return starters;
}

export const PLAYOFF_FINISH_RANK: Readonly<Record<RewritePlayoffFinish, number>> = {
  missed: 0,
  'first-round': 1,
  semifinals: 2,
  'conference-finals': 3,
  finals: 4,
  champion: 5,
};

export const PLAYOFF_FINISH_LABELS: Readonly<Record<RewritePlayoffFinish, string>> = {
  missed: 'Missed Playoffs',
  'first-round': 'First Round',
  semifinals: 'Semifinals',
  'conference-finals': 'Conference Finals',
  finals: 'Finals',
  champion: 'Champion',
};

export function finishForLostRound(round: number): RewritePlayoffFinish {
  switch (round) {
    case 1:
      return 'first-round';
    case 2:
      return 'semifinals';
    case 3:
      return 'conference-finals';
    default:
      return 'finals';
  }
}

export function seriesNeededWins(scenario: RewriteScenario, round: number): number {
  if (round === 1) return scenario.firstRoundBestOf === 5 ? 3 : 4;
  return 4;
}

export interface RewriteSeriesState {
  round: number;
  highTeamId: string;
  lowTeamId: string;
  games: readonly { winnerTeamId: string }[];
}

export function seriesWins(series: RewriteSeriesState, teamId: string): number {
  return series.games.filter((game) => game.winnerTeamId === teamId).length;
}

export function seriesWinner(scenario: RewriteScenario, series: RewriteSeriesState): string | null {
  const needed = seriesNeededWins(scenario, series.round);
  if (seriesWins(series, series.highTeamId) >= needed) return series.highTeamId;
  if (seriesWins(series, series.lowTeamId) >= needed) return series.lowTeamId;
  return null;
}

/** Home team for a 1-based playoff ordinal: 2-2-1 (bo5) or 2-2-1-1-1 (bo7). */
export function playoffHomeTeamId(
  scenario: RewriteScenario,
  series: { round: number; highTeamId: string; lowTeamId: string },
  ordinal: number,
): string {
  const highHomes =
    series.round === 1 && scenario.firstRoundBestOf === 5
      ? [true, true, false, false, true]
      : [true, true, false, false, true, false, true];
  return highHomes[ordinal - 1] === false ? series.lowTeamId : series.highTeamId;
}

export interface RewriteStandingRowInternal {
  teamId: string;
  displayName: string;
  abbreviation: string;
  conference: 'east' | 'west';
  isUserTeam: boolean;
  wins: number;
  losses: number;
  gamesPlayed: number;
  winPct: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifferential: number;
  realWins: number;
  realLosses: number;
  realWinPct: number;
  seed: number;
  qualified: boolean;
  streak: number;
}

export function computeRewriteStandings(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { east: RewriteStandingRowInternal[]; west: RewriteStandingRowInternal[] } {
  const rows = new Map<string, RewriteStandingRowInternal>();
  for (const team of scenario.teams) {
    rows.set(team.teamId, {
      teamId: team.teamId,
      displayName: team.displayName,
      abbreviation: team.abbreviation,
      conference: team.conference,
      isUserTeam: team.teamId === scenario.teamId,
      wins: 0,
      losses: 0,
      gamesPlayed: 0,
      winPct: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      pointDifferential: 0,
      realWins: team.realWins,
      realLosses: team.realLosses,
      realWinPct: team.realWinPct,
      seed: 0,
      qualified: false,
      streak: 0,
    });
  }
  const streakSign = new Map<string, number>();
  for (const game of state.games) {
    if (game.phase !== 'regular') continue;
    const home = rows.get(game.homeTeamId);
    const away = rows.get(game.awayTeamId);
    if (home === undefined || away === undefined) continue;
    home.gamesPlayed += 1;
    away.gamesPlayed += 1;
    home.pointsFor += game.homePoints;
    home.pointsAgainst += game.awayPoints;
    away.pointsFor += game.awayPoints;
    away.pointsAgainst += game.homePoints;
    const homeWon = game.homePoints > game.awayPoints;
    if (homeWon) {
      home.wins += 1;
      away.losses += 1;
    } else {
      away.wins += 1;
      home.losses += 1;
    }
    streakSign.set(home.teamId, homeWon ? 1 : -1);
    streakSign.set(away.teamId, homeWon ? -1 : 1);
    // Recompute streaks incrementally from the sign sequence below instead:
    // track runs per team.
    updateStreak(home, homeWon ? 1 : -1);
    updateStreak(away, homeWon ? -1 : 1);
    void streakSign;
  }
  for (const row of rows.values()) {
    row.winPct = row.gamesPlayed === 0 ? 0 : Math.round((row.wins / row.gamesPlayed) * 1000) / 1000;
    row.pointDifferential = row.pointsFor - row.pointsAgainst;
  }
  const byConference = (conference: 'east' | 'west'): RewriteStandingRowInternal[] => {
    const conferenceRows = [...rows.values()]
      .filter((row) => row.conference === conference)
      .sort(
        (left, right) =>
          right.winPct - left.winPct ||
          right.pointDifferential - left.pointDifferential ||
          right.pointsFor - left.pointsFor ||
          (left.teamId < right.teamId ? -1 : left.teamId > right.teamId ? 1 : 0),
      );
    conferenceRows.forEach((row, index) => {
      row.seed = index + 1;
      row.qualified = row.seed <= 8;
    });
    return conferenceRows;
  };
  return { east: byConference('east'), west: byConference('west') };
}

function updateStreak(row: RewriteStandingRowInternal, result: 1 | -1): void {
  if (row.streak === 0) {
    row.streak = result;
  } else if (Math.sign(row.streak) === result) {
    row.streak += result;
  } else {
    row.streak = result;
  }
}

export function userRegularRecord(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { wins: number; losses: number; gamesPlayed: number } {
  let wins = 0;
  let losses = 0;
  for (const game of state.games) {
    if (game.phase !== 'regular') continue;
    if (game.homeTeamId === scenario.teamId) {
      if (game.homePoints > game.awayPoints) wins += 1;
      else losses += 1;
    } else if (game.awayTeamId === scenario.teamId) {
      if (game.awayPoints > game.homePoints) wins += 1;
      else losses += 1;
    }
  }
  return { wins, losses, gamesPlayed: wins + losses };
}

export function deriveUserPlayoffFinish(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewritePlayoffFinish {
  if (state.playoffs.userFinish !== null) return state.playoffs.userFinish;
  if (state.playoffs.championTeamId === scenario.teamId) return 'champion';
  // Lost series already decided?
  for (const series of state.playoffs.series) {
    if (series.highTeamId !== scenario.teamId && series.lowTeamId !== scenario.teamId) continue;
    const winner = seriesWinner(scenario, series);
    if (winner !== null && winner !== scenario.teamId) {
      return finishForLostRound(series.round);
    }
    if (winner === scenario.teamId && series.round === 4) return 'champion';
  }
  if (state.completedRegularSlots >= 82 && state.playoffs.series.length > 0) {
    const inPlayoffs = state.playoffs.series.some(
      (series) => series.highTeamId === scenario.teamId || series.lowTeamId === scenario.teamId,
    );
    if (!inPlayoffs) return 'missed';
  }
  return 'missed';
}

export function userPlayoffRecord(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { wins: number; losses: number; pointDifferential: number } {
  let wins = 0;
  let losses = 0;
  let pointDifferential = 0;
  for (const game of state.games) {
    if (game.phase !== 'playoff') continue;
    if (game.homeTeamId === scenario.teamId) {
      pointDifferential += game.homePoints - game.awayPoints;
      if (game.homePoints > game.awayPoints) wins += 1;
      else losses += 1;
    } else if (game.awayTeamId === scenario.teamId) {
      pointDifferential += game.awayPoints - game.homePoints;
      if (game.awayPoints > game.homePoints) wins += 1;
      else losses += 1;
    }
  }
  return { wins, losses, pointDifferential };
}

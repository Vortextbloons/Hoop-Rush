import {
  POSITION_SLOTS,
  type RewriteLeagueTeam,
  type RewritePlayoffFinish,
  type RewritePlayer,
  type RewriteRunState,
  type RewriteScenario,
} from '@hoop-rush/data-contracts';
import { clamp, round1, round2 } from '../../domain/math.ts';
import { canPlay } from '../../domain/positions.ts';
import {
  playoffHomeTeamIdOf,
  seriesWinnerOf,
  seriesWinsOf,
  winsNeededForBestOf,
} from '../../league/playoffs.ts';
import {
  compareSimpleStandings,
  createTeamTotals,
  nextStreakValue,
  recordPlayed,
  teamRecordOfGames,
  winPctRounded,
  type TeamTotals,
} from '../../league/standings.ts';
import { excessWorkloadMinutes, staminaStrainScale } from '../full-court/health.ts';

export { clamp, round1, round2 };

export function rewriteTeamOf(scenario: RewriteScenario, teamId: string): RewriteLeagueTeam {
  const team = scenario.teams.find((candidate) => candidate.teamId === teamId);
  if (team === undefined) throw new Error(`rewrite: unknown team ${teamId}`);
  return team;
}

export function realMinutesPerGame(player: RewritePlayer): number {
  return player.anchors?.minutesPerGame ?? player.stamina.historicalMpg;
}

export function rewriteGameStrain(player: RewritePlayer, minutes: number): number {
  const excess = excessWorkloadMinutes(minutes, realMinutesPerGame(player));
  return (minutes * 0.69 + excess * 1.65) * staminaStrainScale(player.stamina.rating);
}

/**
 * Postgame injury probability for one appearance. Calibrated so a starter at
 * his historical workload carries roughly a 1% per-game risk (about one
 * episode per season), rising steeply with fatigue, minutes over 30, short
 * turnarounds, heavy training load, and a low durability rating.
 */
export function rewriteInjuryProbability(
  player: RewritePlayer,
  minutes: number,
  fatigue: number,
  gapDays: number,
  trainingLoadHigh: boolean,
): number {
  let probability = 0.007 + Math.max(0, fatigue - 40) * 0.00035;
  probability += Math.max(0, minutes - 30) * 0.0011;
  if (gapDays === 1 && minutes > 25) probability += 0.005;
  if (trainingLoadHigh) probability += 0.004;
  const durabilityFactor = clamp(1 + (75 - player.durability.rating) * 0.012, 0.7, 1.45);
  return clamp(probability * durabilityFactor, 0, 0.04);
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
 *
 * This is deliberately not Full Court's `allocateSeconds`: that allocator
 * floors each pass and throws when the cap cannot fit the total, while
 * Rewrite's lifts the effective cap to fit and settles remainders by
 * largest fractional part — different projections for the same weights.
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

/** Lifts zero-minute players to one minute, taken from the largest donor. */
export function ensurePositiveMinutes(targets: number[]): void {
  for (let index = 0; index < targets.length; index += 1) {
    if ((targets[index] ?? 0) > 0) continue;
    let donor = -1;
    for (let candidate = 0; candidate < targets.length; candidate += 1) {
      if (
        (targets[candidate] ?? 0) > 1 &&
        (donor === -1 || (targets[candidate] ?? 0) > (targets[donor] ?? 0))
      ) {
        donor = candidate;
      }
    }
    if (donor === -1) break;
    targets[donor] = (targets[donor] ?? 0) - 1;
    targets[index] = 1;
  }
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

/**
 * Optimal positional five from a ranked list (best first), slots PG..C.
 * Maximizes the summed rank weight of the five starters (so heavy-minute
 * players start whenever a legal assignment includes them), then primary-
 * position fits. A greedy PG-first pass could bench a 31-MPG guard because a
 * higher-minute wing with SG eligibility filled the slot first; the DP over
 * slot masks picks the best legal assignment instead. Falls back to the
 * greedy pass when no legal assignment exists.
 */
export function pickStarters(
  ranked: readonly {
    playerId: string;
    positions: { playable: readonly string[]; primary?: string };
  }[],
): string[] {
  interface State {
    value: number;
    fits: number;
    slots: number[];
  }
  const slotCount = POSITION_SLOTS.length;
  let dp: (State | undefined)[] = Array.from({ length: 1 << slotCount }, () => undefined);
  dp[0] = { value: 0, fits: 0, slots: [] };
  for (let index = 0; index < ranked.length; index += 1) {
    const player = ranked[index];
    if (player === undefined) continue;
    const weight = ranked.length - index;
    const next = [...dp];
    for (let mask = 0; mask < dp.length; mask += 1) {
      const current = dp[mask];
      if (current === undefined) continue;
      for (let slot = 0; slot < slotCount; slot += 1) {
        if ((mask & (1 << slot)) !== 0) continue;
        const position = POSITION_SLOTS[slot];
        if (position === undefined || !canPlay(player.positions.playable as never, position)) {
          continue;
        }
        const slots = [...current.slots];
        slots[slot] = index;
        const candidate: State = {
          value: current.value + weight,
          fits: current.fits + (player.positions.primary === position ? 1 : 0),
          slots,
        };
        const previous = next[mask | (1 << slot)];
        if (
          previous === undefined ||
          candidate.value > previous.value ||
          (candidate.value === previous.value && candidate.fits > previous.fits)
        ) {
          next[mask | (1 << slot)] = candidate;
        }
      }
    }
    dp = next;
  }
  const best = dp[(1 << slotCount) - 1];
  if (best !== undefined) {
    return POSITION_SLOTS.map((_, slot) => {
      const player = ranked[best.slots[slot] ?? -1];
      if (player === undefined) throw new Error('rewrite: starter assignment missing a slot');
      return player.playerId;
    });
  }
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
  return winsNeededForBestOf(round === 1 ? scenario.firstRoundBestOf : 7);
}

export interface RewriteSeriesState {
  round: number;
  highTeamId: string;
  lowTeamId: string;
  games: readonly { winnerTeamId: string }[];
}

export function seriesWins(series: RewriteSeriesState, teamId: string): number {
  return seriesWinsOf(series, teamId);
}

export function seriesWinner(scenario: RewriteScenario, series: RewriteSeriesState): string | null {
  return seriesWinnerOf(series, seriesNeededWins(scenario, series.round));
}

/** Home team for a 1-based playoff ordinal: 2-2-1 (bo5) or 2-2-1-1-1 (bo7). */
export function playoffHomeTeamId(
  scenario: RewriteScenario,
  series: { round: number; highTeamId: string; lowTeamId: string },
  ordinal: number,
): string {
  const bestOf = series.round === 1 ? scenario.firstRoundBestOf : 7;
  return playoffHomeTeamIdOf(series.highTeamId, series.lowTeamId, ordinal, bestOf);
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
  // Shared league totals accumulate wins and points (Rewrite scenarios have
  // no divisions, so the conference stands in as the alignment division).
  // Ordering stays Rewrite's historical simple order — win percentage, point
  // differential, points scored, team id — rather than the league
  // head-to-head tiebreak chain, so seeded playoffs are unchanged.
  const totals = new Map<string, TeamTotals<'east' | 'west'>>();
  for (const team of scenario.teams) {
    totals.set(
      team.teamId,
      createTeamTotals(team, { conference: team.conference, division: team.conference }),
    );
  }
  const streaks = new Map<string, number>();
  for (const game of state.games) {
    if (game.phase !== 'regular') continue;
    const home = totals.get(game.homeTeamId);
    const away = totals.get(game.awayTeamId);
    if (home === undefined || away === undefined) continue;
    recordPlayed(home, away, game.homePoints, game.awayPoints);
    const homeWon = game.homePoints > game.awayPoints;
    streaks.set(home.teamId, nextStreakValue(streaks.get(home.teamId) ?? 0, homeWon ? 1 : -1));
    streaks.set(away.teamId, nextStreakValue(streaks.get(away.teamId) ?? 0, homeWon ? -1 : 1));
  }
  const rows = scenario.teams.map((team): RewriteStandingRowInternal => {
    const total = totals.get(team.teamId);
    const wins = total?.wins ?? 0;
    const losses = total?.losses ?? 0;
    const gamesPlayed = wins + losses;
    return {
      teamId: team.teamId,
      displayName: team.displayName,
      abbreviation: team.abbreviation,
      conference: team.conference,
      isUserTeam: team.teamId === scenario.teamId,
      wins,
      losses,
      gamesPlayed,
      winPct: winPctRounded(wins, gamesPlayed),
      pointsFor: total?.pointsFor ?? 0,
      pointsAgainst: total?.pointsAgainst ?? 0,
      pointDifferential: (total?.pointsFor ?? 0) - (total?.pointsAgainst ?? 0),
      realWins: team.realWins,
      realLosses: team.realLosses,
      realWinPct: team.realWinPct,
      seed: 0,
      qualified: false,
      streak: streaks.get(team.teamId) ?? 0,
    };
  });
  const byConference = (conference: 'east' | 'west'): RewriteStandingRowInternal[] => {
    const conferenceRows = rows
      .filter((row) => row.conference === conference)
      .sort(compareSimpleStandings);
    conferenceRows.forEach((row, index) => {
      row.seed = index + 1;
      row.qualified = row.seed <= 8;
    });
    return conferenceRows;
  };
  return { east: byConference('east'), west: byConference('west') };
}

export function userRegularRecord(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { wins: number; losses: number; gamesPlayed: number } {
  const record = teamRecordOfGames(state.games, scenario.teamId, { phase: 'regular' });
  return { wins: record.wins, losses: record.losses, gamesPlayed: record.gamesPlayed };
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
  const record = teamRecordOfGames(state.games, scenario.teamId, { phase: 'playoff' });
  return {
    wins: record.wins,
    losses: record.losses,
    pointDifferential: record.pointDifferential,
  };
}

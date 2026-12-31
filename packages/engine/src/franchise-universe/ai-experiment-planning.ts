import type { UniversePlayer, UniverseState, UniverseTrainingFocus, TradeGmPersonality } from '@hoop-rush/data-contracts';
import { minutesBaselineOf } from '../league/rotation.ts';
import { createRng } from '../sim/rng.ts';
import { compareIds } from './util.ts';
import { mean } from '../domain/math.ts';
import { UNIVERSE_TEAM_TIMELINES, type UniverseTeamTimeline } from './ai-experiment-model.ts';
import { teamRoster } from './ai-experiment-roles.ts';
import { teamGamesPlayed } from './systems/util.ts';
export { teamGamesPlayed as teamRecordFromGames };

function rotationCoreOf(roster: readonly UniversePlayer[]): UniversePlayer[] {
  return [...roster]
    .sort(
      (left, right) =>
        minutesBaselineOf(right) - minutesBaselineOf(left) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )
    .slice(0, 8);
}

function focusMetricsForPlayer(
  player: UniversePlayer,
): Record<UniverseTrainingFocus, number> & { turnoverRate: number; postUpRate: number; isolationRate: number; transitionRate: number } {
  const r = player.detailedRatings;
  return {
    shooting: (r.threePoint + r.midrange + r.freeThrow) / 3,
    defense: (r.perimeterDefense + r.interiorDefense + r.defensiveIq + r.steal + r.block) / 5,
    playmaking: (r.ballHandling + r.passing + r.offensiveIq) / 3,
    rebounding: (r.offensiveRebound + r.defensiveRebound) / 2,
    athleticism: (r.speed + r.vertical + r.strength) / 3,
    iq: (r.offensiveIq + r.defensiveIq) / 2,
    turnoverRate: player.tendencies.turnoverRate,
    postUpRate: player.tendencies.postUpRate,
    isolationRate: player.tendencies.isolationRate,
    transitionRate: player.tendencies.transitionRate,
  };
}

export interface FocusLeagueProfile {
  readonly mean: Record<UniverseTrainingFocus, number>;
  readonly sd: Record<UniverseTrainingFocus, number>;
  readonly tendencyMean: {
    readonly turnoverRate: number;
    readonly postUpRate: number;
    readonly isolationRate: number;
    readonly transitionRate: number;
  };
}

export function buildFocusLeagueProfile(initialState: UniverseState): FocusLeagueProfile {
  const samples: Array<ReturnType<typeof focusMetricsForPlayer>> = [];
  for (const team of initialState.teams) {
    for (const player of rotationCoreOf(teamRoster(initialState, team.teamId))) {
      samples.push(focusMetricsForPlayer(player));
    }
  }
  const keys: readonly UniverseTrainingFocus[] = ['shooting', 'defense', 'playmaking', 'rebounding', 'athleticism', 'iq'];
  const means = {} as Record<UniverseTrainingFocus, number>;
  const sds = {} as Record<UniverseTrainingFocus, number>;
  for (const key of keys) {
    const values = samples.map((sample) => sample[key]);
    const average = mean(values);
    means[key] = average;
    const variance = mean(values.map((value) => (value - average) ** 2));
    sds[key] = Math.max(1, Math.sqrt(variance));
  }
  return {
    mean: means,
    sd: sds,
    tendencyMean: {
      turnoverRate: mean(samples.map((sample) => sample.turnoverRate)),
      postUpRate: mean(samples.map((sample) => sample.postUpRate)),
      isolationRate: mean(samples.map((sample) => sample.isolationRate)),
      transitionRate: mean(samples.map((sample) => sample.transitionRate)),
    },
  };
}

export function chooseTrainingFocusForTeam(input: {
  readonly roster: readonly UniversePlayer[];
  readonly timeline: UniverseTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
  readonly runSeed: string;
  readonly seasonYear: number;
  readonly teamId: string;
  readonly week: number;
  readonly profile: FocusLeagueProfile;
  readonly focusShares: Readonly<Record<UniverseTrainingFocus, number>>;
}): UniverseTrainingFocus {
  const rotation = rotationCoreOf(input.roster);
  if (rotation.length === 0) return 'defense';
  const keys: readonly UniverseTrainingFocus[] = ['shooting', 'defense', 'playmaking', 'rebounding', 'athleticism', 'iq'];
  let shooting = 0;
  let defense = 0;
  let playmaking = 0;
  let rebounding = 0;
  let athleticism = 0;
  let iq = 0;
  let turnoverRate = 0;
  let postUpRate = 0;
  let isolationRate = 0;
  let transitionRate = 0;
  let ageSum = 0;
  let youngGuards = 0;
  for (let index = 0; index < rotation.length; index += 1) {
    const player = rotation[index]!;
    const r = player.detailedRatings;
    shooting += (r.threePoint + r.midrange + r.freeThrow) / 3;
    defense += (r.perimeterDefense + r.interiorDefense + r.defensiveIq + r.steal + r.block) / 5;
    playmaking += (r.ballHandling + r.passing + r.offensiveIq) / 3;
    rebounding += (r.offensiveRebound + r.defensiveRebound) / 2;
    athleticism += (r.speed + r.vertical + r.strength) / 3;
    iq += (r.offensiveIq + r.defensiveIq) / 2;
    const tendencies = player.tendencies;
    turnoverRate += tendencies.turnoverRate;
    postUpRate += tendencies.postUpRate;
    isolationRate += tendencies.isolationRate;
    transitionRate += tendencies.transitionRate;
    ageSum += player.age;
    if (player.age <= 24 && (player.positions.playable.includes('PG') || player.positions.playable.includes('SG'))) {
      youngGuards += 1;
    }
  }
  const count = rotation.length;
  const avg = {
    shooting: shooting / count,
    defense: defense / count,
    playmaking: playmaking / count,
    rebounding: rebounding / count,
    athleticism: athleticism / count,
    iq: iq / count,
    turnoverRate: turnoverRate / count,
    postUpRate: postUpRate / count,
    isolationRate: isolationRate / count,
    transitionRate: transitionRate / count,
  };
  const scores = {} as Record<UniverseTrainingFocus, number>;
  for (const key of keys) {
    const deficiency = (input.profile.mean[key] - avg[key]) / input.profile.sd[key];
    scores[key] = deficiency;
  }
  const avgAge = ageSum / count;
  const turnoverHeavy = avg.turnoverRate >= input.profile.tendencyMean.turnoverRate * 1.03;
  if (youngGuards >= 2 && turnoverHeavy) scores.playmaking += 0.55;
  else if (turnoverHeavy) scores.playmaking += 0.25;
  const veteranTeam = avgAge >= 27.5;
  if (veteranTeam) scores.iq += 0.45;
  const halfCourtTeam =
    avg.postUpRate >= input.profile.tendencyMean.postUpRate ||
    avg.isolationRate >= input.profile.tendencyMean.isolationRate * 1.04 ||
    avg.transitionRate <= input.profile.tendencyMean.transitionRate * 0.92;
  if (avgAge >= 25.5 && halfCourtTeam) scores.iq += 0.32;
  const contenderLike = input.timeline === 'all-in-contender' || input.timeline === 'playoff-hopeful';
  if (avgAge <= 24.5) scores.athleticism += contenderLike ? 0.2 : 0.45;
  if (input.timeline === 'full-tank' || input.timeline === 'soft-retool') {
    scores.shooting += 0.25;
    scores.playmaking += 0.2;
    scores.athleticism += 0.22;
    scores.defense -= 0.05;
    scores.iq -= 0.08;
  } else if (input.timeline === 'all-in-contender') {
    scores.shooting += 0.32;
    scores.defense += 0.32;
    scores.iq += 0.42;
    scores.athleticism -= 0.2;
    scores.playmaking -= 0.05;
  } else if (input.timeline === 'playoff-hopeful') {
    scores.shooting += 0.24;
    scores.defense += 0.26;
    scores.iq += 0.34;
    scores.athleticism -= 0.12;
  }
  if (input.gmPersonality === 'tank-commander') {
    scores.shooting += 0.18;
    scores.athleticism += 0.12;
  } else if (input.gmPersonality === 'analytics-lab') {
    scores.playmaking += 0.08;
    scores.iq += 0.08;
  } else if (input.gmPersonality === 'win-now-desperate') {
    if (scores.defense > 0.15) scores.defense += 0.12;
    if (scores.iq > 0.15) scores.iq += 0.12;
  } else if (input.gmPersonality === 'chaos-gm') {
    const rng = createRng(`${input.runSeed}:chaos-focus:${String(input.seasonYear)}:${input.teamId}:${String(input.week)}`);
    scores[rng.pick(keys)] += 0.35;
  }
  const fairShare = 1 / keys.length;
  for (const key of keys) {
    const overuse = Math.max(0, (input.focusShares[key] ?? 0) - fairShare);
    scores[key] -= overuse * 1.6;
  }
  let best: UniverseTrainingFocus = keys[0] ?? 'defense';
  let bestScore = -Infinity;
  for (const key of keys) {
    if (scores[key] > bestScore + 1e-9) {
      best = key;
      bestScore = scores[key];
    }
  }
  return best;
}

export function talentScoreOf(roster: readonly UniversePlayer[]): number {
  const overalls = roster.map((player) => player.summaryRatings.overallRating).sort((left, right) => right - left);
  const top5 = mean(overalls.slice(0, 5));
  const depth = mean(overalls.slice(5, Math.min(10, overalls.length)));
  const young = roster.filter((player) => player.age <= 23).reduce((best, player) => Math.max(best, player.potentialOverall), 0);
  return 0.72 * top5 + 0.2 * (depth || top5) + 0.08 * (young || top5);
}

export function timelineCountsFor(teamCount: number): { contender: number; hopeful: number; stuck: number; retool: number; tank: number } {
  const counts = {
    contender: Math.max(1, Math.round(teamCount * 0.17)),
    hopeful: Math.max(1, Math.round(teamCount * 0.27)),
    stuck: Math.max(1, Math.round(teamCount * 0.23)),
    retool: Math.max(1, Math.round(teamCount * 0.17)),
    tank: Math.max(1, Math.round(teamCount * 0.16)),
  };
  const keys: Array<keyof typeof counts> = ['hopeful', 'stuck', 'retool', 'contender', 'tank'];
  let total = counts.contender + counts.hopeful + counts.stuck + counts.retool + counts.tank;
  let cursor = 0;
  while (total > teamCount) {
    const key = keys[cursor % keys.length] ?? 'hopeful';
    if (counts[key] > 1) {
      counts[key] -= 1;
      total -= 1;
    }
    cursor += 1;
    if (cursor > 100) break;
  }
  cursor = 0;
  while (total < teamCount) {
    const key = keys[cursor % keys.length] ?? 'hopeful';
    counts[key] += 1;
    total += 1;
    cursor += 1;
  }
  return counts;
}

export function tierForRank(rank: number, counts: ReturnType<typeof timelineCountsFor>): UniverseTeamTimeline {
  if (rank <= counts.contender) return 'all-in-contender';
  if (rank <= counts.contender + counts.hopeful) return 'playoff-hopeful';
  if (rank <= counts.contender + counts.hopeful + counts.stuck) return 'stuck-in-the-middle';
  if (rank <= counts.contender + counts.hopeful + counts.stuck + counts.retool) {
    return 'soft-retool';
  }
  return 'full-tank';
}

export function rankRangeForTier(
  timeline: UniverseTeamTimeline,
  counts: ReturnType<typeof timelineCountsFor>,
): { min: number; max: number } {
  const contenderMin = 1;
  const contenderMax = counts.contender;
  const hopefulMin = contenderMax + 1;
  const hopefulMax = hopefulMin + counts.hopeful - 1;
  const stuckMin = hopefulMax + 1;
  const stuckMax = stuckMin + counts.stuck - 1;
  const retoolMin = stuckMax + 1;
  const retoolMax = retoolMin + counts.retool - 1;
  switch (timeline) {
    case 'all-in-contender':
      return { min: contenderMin, max: contenderMax };
    case 'playoff-hopeful':
      return { min: hopefulMin, max: hopefulMax };
    case 'stuck-in-the-middle':
      return { min: stuckMin, max: stuckMax };
    case 'soft-retool':
      return { min: retoolMin, max: retoolMax };
    case 'full-tank':
      return { min: retoolMax + 1, max: retoolMax + counts.tank };
  }
}

export function timelineIndex(timeline: UniverseTeamTimeline): number {
  return UNIVERSE_TEAM_TIMELINES.indexOf(timeline);
}

export function tradeWindowForSlot(slot: number, deadline: number): 'early' | 'ramp-up' | 'deadline-week' | 'deadline-day' {
  if (slot >= deadline) return 'deadline-day';
  if (slot >= deadline - 6) return 'deadline-week';
  if (slot >= deadline - 12) return 'ramp-up';
  return 'early';
}

export function tradeCheckpointSlots(deadline: number): readonly number[] {
  const slots = new Set<number>([28, deadline - 12, deadline - 9, deadline - 6]);
  for (let slot = deadline - 4; slot <= deadline; slot += 1) slots.add(slot);
  return [...slots].filter((slot) => slot >= 1 && slot <= deadline).sort((a, b) => a - b);
}

export function recentFormByTeam(state: UniverseState): Map<string, { wins: number; games: number }> {
  const games = state.season.games;
  // Simulations append games in slot/day order; scan once with a 10-game ring
  // per team instead of grouping and sorting every team's full schedule.
  let sorted = true;
  let previousSlot = -Infinity;
  let previousDay = -Infinity;
  for (let index = 0; index < games.length; index += 1) {
    const game = games[index]!;
    if (game.phase !== 'regular') continue;
    if (game.slot < previousSlot || (game.slot === previousSlot && game.dayOffset < previousDay)) {
      sorted = false;
      break;
    }
    previousSlot = game.slot;
    previousDay = game.dayOffset;
  }
  if (sorted) {
    interface FormWindow {
      wins: number;
      games: number;
      ring: boolean[];
      next: number;
    }
    const windows = new Map<string, FormWindow>();
    const record = (teamId: string, won: boolean): void => {
      let window = windows.get(teamId);
      if (window === undefined) {
        window = { wins: 0, games: 0, ring: [], next: 0 };
        windows.set(teamId, window);
      }
      if (window.games < 10) {
        window.ring.push(won);
        window.games += 1;
        if (won) window.wins += 1;
      } else {
        if (window.ring[window.next]) window.wins -= 1;
        window.ring[window.next] = won;
        window.next = (window.next + 1) % 10;
        if (won) window.wins += 1;
      }
    };
    for (let index = 0; index < games.length; index += 1) {
      const game = games[index]!;
      if (game.phase !== 'regular') continue;
      const homeWon = game.homePoints > game.awayPoints;
      record(game.homeTeamId, homeWon);
      record(game.awayTeamId, !homeWon);
    }
    const form = new Map<string, { wins: number; games: number }>();
    for (const [teamId, window] of windows) form.set(teamId, { wins: window.wins, games: window.games });
    return form;
  }
  const byTeam = new Map<string, Array<{ slot: number; dayOffset: number; won: boolean }>>();
  for (const game of games) {
    if (game.phase !== 'regular') continue;
    const homeWon = game.homePoints > game.awayPoints;
    const entries: Array<[string, boolean]> = [
      [game.homeTeamId, homeWon],
      [game.awayTeamId, !homeWon],
    ];
    for (const [teamId, won] of entries) {
      const list = byTeam.get(teamId) ?? [];
      list.push({ slot: game.slot, dayOffset: game.dayOffset, won });
      byTeam.set(teamId, list);
    }
  }
  const form = new Map<string, { wins: number; games: number }>();
  for (const [teamId, list] of byTeam) {
    list.sort((left, right) => left.slot - right.slot || left.dayOffset - right.dayOffset);
    const window = list.slice(-10);
    form.set(teamId, { wins: window.filter((game) => game.won).length, games: window.length });
  }
  return form;
}

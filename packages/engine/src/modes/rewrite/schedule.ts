import type { RewriteScenario, Seed } from '@hoop-rush/data-contracts';
import {
  REWRITE_SCHEDULE_SEED_NAMESPACE,
  buildLeagueSeasonSchedule,
} from '../../league/schedule.ts';

export interface RewriteScheduleGame {
  gameId: string;
  slot: number;
  homeTeamId: string;
  awayTeamId: string;
  dayOffset: number;
}

export function rewriteDayOffsetForSlot(slot: number): number {
  return slot * 3 - (slot % 11 === 0 ? 2 : 0);
}

export function rewritePlayoffDayOffset(round: number, ordinal: number): number {
  return 246 + (round - 1) * 20 + ordinal * 3;
}

const scheduleCache = new WeakMap<object, Map<string, RewriteScheduleGame[]>>();

export function buildRewriteSchedule(
  scenario: RewriteScenario,
  runSeed: Seed,
): { games: RewriteScheduleGame[] } {
  let bySeed = scheduleCache.get(scenario);
  if (bySeed === undefined) {
    bySeed = new Map();
    scheduleCache.set(scenario, bySeed);
  }
  const cacheKey = `${runSeed}|${scenario.teams.map((team) => `${team.teamId}:${team.conference}`).join(',')}`;
  const cached = bySeed.get(cacheKey);
  if (cached !== undefined) {
    return { games: cached.map((game) => ({ ...game })) };
  }
  const games = buildLeagueSeasonSchedule({
    teams: scenario.teams,
    runSeed,
    gameIdPrefix: 'rw',
    dayOffsetForSlot: rewriteDayOffsetForSlot,
    seedNamespace: REWRITE_SCHEDULE_SEED_NAMESPACE,
  }).games;
  bySeed.set(cacheKey, games);
  return { games: games.map((game) => ({ ...game })) };
}

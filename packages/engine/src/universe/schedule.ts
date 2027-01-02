import type { FranchiseId, Seed, UniverseRegularGamePlan } from '@hoop-rush/data-contracts';
import {
  UNIVERSE_EDITION_FRANCHISES,
  UNIVERSE_EDITION_FRANCHISE_IDS,
  canonicalJson,
  universeLeagueGameId,
  universeRegularScheduleSchema,
} from '@hoop-rush/data-contracts';
import { buildRoundRobinSeasonSchedule, seasonScheduleDayOffset } from '../league/schedule-season.ts';
import { universeEditionGameSeed, universeEditionScheduleSeed } from './seeds.ts';
import { universeDigest } from './digest.ts';

export function universeScheduleDigest(schedule: readonly UniverseRegularGamePlan[]): string {
  return universeDigest(canonicalJson({ version: 'universe-schedule-v1', games: schedule }));
}

export function buildUniverseRegularSchedule(input: {
  readonly runSeed: Seed;
  readonly userTeamId: FranchiseId;
}): UniverseRegularGamePlan[] {
  if (!UNIVERSE_EDITION_FRANCHISE_IDS.includes(input.userTeamId)) {
    throw new Error(`universe schedule: unknown user franchise ${input.userTeamId}`);
  }
  const teams = UNIVERSE_EDITION_FRANCHISES.map((franchise) => ({ teamId: franchise.franchiseId }));
  const { games } = buildRoundRobinSeasonSchedule({
    teams,
    runSeed: universeEditionScheduleSeed(input.runSeed),
    slots: 82,
    gameIdPrefix: 'ug',
    dayOffsetForSlot: seasonScheduleDayOffset,
  });
  const plans: UniverseRegularGamePlan[] = games.map((game) => {
    const gameId = universeLeagueGameId(game.slot, game.homeTeamId, game.awayTeamId);
    if (gameId !== game.gameId) {
      throw new Error(`universe schedule: legacy schedule game id ${game.gameId} does not match stable id ${gameId}`);
    }
    return {
      phase: 'regular' as const,
      gameId,
      round: game.slot,
      slot: game.slot,
      homeTeamId: game.homeTeamId as FranchiseId,
      awayTeamId: game.awayTeamId as FranchiseId,
      dayOffset: game.dayOffset,
      isUserGame: game.homeTeamId === input.userTeamId || game.awayTeamId === input.userTeamId,
      seed: universeEditionGameSeed(input.runSeed, gameId),
    };
  });
  plans.sort((left, right) => left.slot - right.slot || (left.gameId < right.gameId ? -1 : left.gameId > right.gameId ? 1 : 0));
  return universeRegularScheduleSchema.parse(plans);
}

export function universeUserGameForRound(schedule: readonly UniverseRegularGamePlan[], round: number): UniverseRegularGamePlan {
  const game = schedule.find((entry) => entry.round === round && entry.isUserGame);
  if (game === undefined) throw new Error(`universe schedule: no user game for round ${String(round)}`);
  return game;
}

export function universeCpuSchedule(schedule: readonly UniverseRegularGamePlan[]): UniverseRegularGamePlan[] {
  return schedule.filter((game) => !game.isUserGame);
}

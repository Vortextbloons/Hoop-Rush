import { seasonDigestHex, type SimulationRatings, type UniversePlayer, type UniverseState, type Seed } from '@hoop-rush/data-contracts';
import { buildRoundRobinSeasonSchedule, type SeasonScheduleGame } from '../../league/schedule.ts';
import { universeScheduleSeed } from '../seeds.ts';

import { clamp, compareIds, mean, round1, round2 } from '../../domain/math.ts';
export { clamp, compareIds, round1, round2 };
export { mean as average };

/**
 * Deterministic seed stream for franchise systems. The seed domain keeps
 * its original value so tuned staff/crisis/coaching outcomes stay stable
 * across the promotion from prototype to shipped systems.
 */
export function franchiseSeed(runSeed: Seed, ...parts: readonly (string | number)[]): Seed {
  return seasonDigestHex(['hoop-rush-franchise-lab-v1', runSeed, ...parts.map(String)].join('\u0000')) as Seed;
}

export function teamRoster(state: UniverseState, teamId: string): UniversePlayer[] {
  return state.players.filter((player) => player.teamId === teamId).sort((left, right) => compareIds(left.playerId, right.playerId));
}

export function projectMinutes(player: UniversePlayer): number {
  return player.anchors?.minutesPerGame ?? player.stamina.historicalMpg ?? 20;
}

export function teamGamesPlayed(state: UniverseState, teamId: string): { wins: number; losses: number } {
  let wins = 0;
  let losses = 0;
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    if (game.homeTeamId === teamId) {
      if (game.homePoints > game.awayPoints) wins += 1;
      else losses += 1;
    } else if (game.awayTeamId === teamId) {
      if (game.awayPoints > game.homePoints) wins += 1;
      else losses += 1;
    }
  }
  return { wins, losses };
}

export function teamNameOf(state: UniverseState, teamId: string): string {
  return state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
}

export function scheduleForState(state: UniverseState): SeasonScheduleGame[] {
  return buildRoundRobinSeasonSchedule({
    teams: state.teams,
    runSeed: universeScheduleSeed(state.runSeed, state.seasonYear),
    slots: 82,
    gameIdPrefix: 'hs',
  }).games;
}

export function skillsOf(ratings: SimulationRatings) {
  const clampRating = (value: number): number => Math.round(clamp(value, 20, 99));
  return {
    shooting: clampRating(ratings.threePoint * 0.45 + ratings.midrange * 0.3 + ratings.freeThrow * 0.25),
    creation: clampRating(ratings.ballHandling * 0.4 + ratings.passing * 0.35 + ratings.offensiveIq * 0.25),
    defense: clampRating((ratings.perimeterDefense + ratings.interiorDefense + ratings.defensiveIq) / 3),
    rebounding: clampRating((ratings.offensiveRebound + ratings.defensiveRebound) / 2),
    athleticism: clampRating((ratings.speed + ratings.strength + ratings.vertical) / 3),
  };
}

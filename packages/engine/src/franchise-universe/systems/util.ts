import {
  seedSchema,
  seasonDigestHex,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';

import { clamp, compareIds, mean, round1, round2 } from '../../domain/math.ts';
export { clamp, compareIds, round1, round2 };
export { mean as average };

/**
 * Deterministic seed stream for franchise systems. The seed domain keeps
 * its original value so tuned staff/crisis/coaching outcomes stay stable
 * across the promotion from prototype to shipped systems.
 */
export function franchiseSeed(runSeed: Seed, ...parts: readonly (string | number)[]): Seed {
  return seedSchema.parse(
    seasonDigestHex(['hoop-rush-franchise-lab-v1', runSeed, ...parts.map(String)].join('\u0000')),
  );
}

export function teamRoster(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
}

export function projectMinutes(player: HotSeatPlayer): number {
  return player.anchors?.minutesPerGame ?? player.stamina.historicalMpg ?? 20;
}

export function teamGamesPlayed(
  state: HotSeatState,
  teamId: string,
): { wins: number; losses: number } {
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

 {
  const games = state.season.games
    .filter(
      (game) =>
        game.phase === 'regular' && (game.homeTeamId === teamId || game.awayTeamId === teamId),
    )
    .slice(-lastGames);
  let wins = 0;
  let losses = 0;
  for (const game of games) {
    const home = game.homeTeamId === teamId;
    const won = home ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    if (won) wins += 1;
    else losses += 1;
  }
  return { wins, losses };
}


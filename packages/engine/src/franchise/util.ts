import {
  seedSchema,
  seasonDigestHex,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function average(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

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

export function rosterTopTalent(roster: readonly HotSeatPlayer[], count = 5): number {
  const top = [...roster]
    .map((player) => player.summaryRatings.overallRating)
    .sort((left, right) => right - left)
    .slice(0, count);
  return top.length === 0 ? 0 : average(top);
}

export function rosterAverageAge(roster: readonly HotSeatPlayer[]): number {
  if (roster.length === 0) return 0;
  return average(roster.map((player) => player.age));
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

export function recentTeamRecord(
  state: HotSeatState,
  teamId: string,
  lastGames = 10,
): { wins: number; losses: number } {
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

export function healthInjuryGames(state: HotSeatState, teamId: string, playerId: string): number {
  return state.season.health[teamId]?.players[playerId]?.injuryGamesRemaining ?? 0;
}

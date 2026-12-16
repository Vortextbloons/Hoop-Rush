/** Minimal frame shape the live scoreboard reads; Full Court frames satisfy it. */
export interface GamecastLiveScoreFrame {
  readonly homeScore: number;
  readonly awayScore: number;
}

/** Minimal recorded-result shape the final scoreboard reads. */
export interface GamecastLiveScoreResult {
  readonly home: { readonly box: { readonly points: number } };
  readonly away: { readonly box: { readonly points: number } };
}

export interface GamecastLiveScore {
  readonly userScore: number;
  readonly opponentScore: number;
  readonly leader: 'local' | 'opponent' | null;
}

/**
 * Live/final scoreboard derivation shared by the Full Court and Hoop Legacy
 * gamecasts: the frame score while live, the audited box points once
 * finished, swapped when the user is the away team.
 */
export function gamecastLiveScore(
  result: GamecastLiveScoreResult,
  userSide: 'home' | 'away',
  frame: GamecastLiveScoreFrame | undefined,
  finished: boolean,
): GamecastLiveScore {
  const opponentSide = userSide === 'home' ? 'away' : 'home';
  const userScore = finished
    ? result[userSide].box.points
    : userSide === 'home'
      ? (frame?.homeScore ?? 0)
      : (frame?.awayScore ?? 0);
  const opponentScore = finished
    ? result[opponentSide].box.points
    : userSide === 'home'
      ? (frame?.awayScore ?? 0)
      : (frame?.homeScore ?? 0);
  const leader =
    userScore === opponentScore ? null : userScore > opponentScore ? 'local' : 'opponent';
  return { userScore, opponentScore, leader };
}

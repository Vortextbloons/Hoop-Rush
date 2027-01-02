import { describe, expect, test } from 'bun:test';
import { universeGameSummarySchema, type UniverseGameSummary } from '@hoop-rush/data-contracts';
import { buildUniverseGameDayModel } from './universe-game-day-model.ts';
import { buildTestLeague } from './universe-test-league.ts';

function playedGame(
  gameId: string,
  slot: number,
  homeTeamId: string,
  awayTeamId: string,
  homePoints: number,
  awayPoints: number,
): UniverseGameSummary {
  return universeGameSummarySchema.parse({
    gameId,
    phase: 'regular',
    slot,
    round: null,
    seriesId: null,
    gameOrdinal: null,
    dayOffset: slot,
    homeTeamId,
    awayTeamId,
    homePoints,
    awayPoints,
    overtimePeriods: 0,
  });
}

describe('buildUniverseGameDayModel matchup storylines', () => {
  test('a team with no regular-season games is not ranked as an elite defense', () => {
    const state = buildTestLeague();
    function modelWithGames(games: UniverseGameSummary[]) {
      const run = { ...state, season: { ...state.season, games } };
      return buildUniverseGameDayModel({ run, standings: null, busy: false, selectedEntryKey: null, inspectorDismissed: false });
    }
    const base = modelWithGames([]);
    const nextOpponent = base.nextOpponent;
    if (nextOpponent === null) throw new Error('expected a next opponent');
    const playedOpponent = state.teams.find((team) => team.teamId !== state.userTeamId && team.teamId !== nextOpponent.teamId);
    if (playedOpponent === undefined) throw new Error('expected a third team');

    // The user team owns the league's best per-game offense; the next
    // opponent has played nobody, so its 0 points allowed must not rank.
    const userBlowout = playedGame('test-user-blowout', 1, state.userTeamId, playedOpponent.teamId, 130, 100);
    const withoutOpponentGames = modelWithGames([userBlowout]);
    expect(withoutOpponentGames.nextOpponent?.teamId).toBe(nextOpponent.teamId);
    expect(withoutOpponentGames.nextStorylines.some((line) => line.startsWith('Elite offense vs elite defense'))).toBe(false);

    // Once that opponent has actually defended at an elite per-game rate,
    // the existing narrative is preserved.
    const opponentWall = playedGame('test-opponent-wall', 2, nextOpponent.teamId, playedOpponent.teamId, 90, 80);
    const withOpponentGames = modelWithGames([userBlowout, opponentWall]);
    expect(withOpponentGames.nextStorylines).toContain(
      `Elite offense vs elite defense: your attack draws ${nextOpponent.displayName}'s wall.`,
    );
  });
});

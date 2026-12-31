import { describe, expect, test } from 'bun:test';
import { leaguePulseForRun } from './universe-league-pulse.ts';
import { buildTestLeague } from './universe-test-league.ts';

describe('leaguePulseForRun', () => {
  test('a settled league reads all-clear on your desk and calm in the room', () => {
    const state = buildTestLeague();
    const pulse = leaguePulseForRun(state);
    const desk = pulse.find((item) => item.id === 'your-desk');
    expect(desk?.tone).toBe('positive');
    expect(desk?.detail).toContain('All clear');
    const room = pulse.find((item) => item.id === 'locker-room');
    expect(room?.tone).toBe('positive');
    expect(room?.detail).toContain('calm');
  });

  test('a fracturing star turns your desk danger-red and sorts first', () => {
    const state = buildTestLeague();
    const star = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
    if (star === undefined) throw new Error('missing user star');
    star.starPatience = 28;

    const pulse = leaguePulseForRun(state);
    expect(pulse[0]?.id).toBe('your-desk');
    expect(pulse[0]?.tone).toBe('danger');
    expect(pulse[0]?.detail).toContain(star.displayName);
  });

  test('a must-move rival shows up in the trade-market line', () => {
    const state = buildTestLeague();
    const rivalTeam = state.teams.find((team) => team.teamId !== state.userTeamId);
    if (rivalTeam === undefined) throw new Error('missing rival team');
    const rivalStar = state.players
      .filter((player) => player.teamId === rivalTeam.teamId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
    if (rivalStar === undefined) throw new Error('missing rival star');
    state.livingAi = {
      tradeAvailability: [{ playerId: rivalStar.playerId, teamId: rivalTeam.teamId, tier: 'must-move', reason: 'test' }],
    } as never;

    const pulse = leaguePulseForRun(state);
    const market = pulse.find((item) => item.id === 'trade-market');
    expect(market?.detail).toContain('1 likely seller');
  });
});

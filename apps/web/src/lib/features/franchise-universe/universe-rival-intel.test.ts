import { describe, expect, test } from 'bun:test';
import { buildTestLeague } from './universe-test-league.ts';
import { rivalIntelForTeam } from './universe-rival-intel.ts';

describe('rivalIntelForTeam', () => {
  test('a closing-window rival on a losing pace reads as a seller with reasons', () => {
    const state = buildTestLeague();
    const rivalTeam = state.teams.find((team) => team.teamId !== state.userTeamId);
    if (rivalTeam === undefined) throw new Error('missing rival team');
    const rivalRoster = state.players.filter((player) => player.teamId === rivalTeam.teamId);
    const unhappyStar = [...rivalRoster].sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
    if (unhappyStar === undefined) throw new Error('missing rival star');

    // 20 games played at a .300 clip against a 50-win expectation.
    for (let index = 0; index < 20; index += 1) {
      const won = index < 6;
      state.season.games.push({
        phase: 'regular',
        homeTeamId: rivalTeam.teamId,
        awayTeamId: state.userTeamId,
        homePoints: won ? 110 : 95,
        awayPoints: won ? 100 : 108,
      } as never);
    }

    state.livingAi = {
      organizationalPlans: [
        {
          teamId: rivalTeam.teamId,
          direction: 'contend-now',
          startedSeasonYear: 2026,
          evaluationYear: 2028,
          protectedPlayerIds: [],
          patienceRemaining: 1,
          primaryNeed: 'rim protection',
          championshipWindow: 'closing',
          expectedWins: 50,
          lastSeasonWins: 47,
          directionSummary: 'All in.',
        },
      ],
      preseasonExpectations: [{ teamId: rivalTeam.teamId, expectedWins: 50, window: 'closing' }],
      tradeAvailability: [
        {
          playerId: unhappyStar.playerId,
          teamId: rivalTeam.teamId,
          tier: 'must-move',
          reason: 'Star dissatisfaction pushing trade talks.',
        },
      ],
    } as never;

    const intel = rivalIntelForTeam(state, rivalTeam.teamId);
    expect(intel).not.toBeNull();
    expect(intel?.headline).toBe('Window closing');
    expect(intel?.urgency).toBe('seller');
    expect(intel?.lines.join(' ')).toContain('on pace for 25');
    expect(intel?.lines.join(' ')).toContain('Listening on unhappy stars');
    expect(intel?.lines.join(' ')).toContain('rim protection');
  });

  test('expiring star money and acquired firsts join the briefing', () => {
    const state = buildTestLeague();
    const rivalTeam = state.teams.find((team) => team.teamId !== state.userTeamId);
    if (rivalTeam === undefined) throw new Error('missing rival team');
    const rivalRoster = state.players.filter((player) => player.teamId === rivalTeam.teamId);
    const topPlayer = [...rivalRoster].sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
    if (topPlayer === undefined) throw new Error('missing rival star');
    topPlayer.contract.yearsRemaining = 1;
    topPlayer.contract.rookieScale = false;
    state.draftAssets.push({
      pickId: 'pick-acquired-rival-2028-r1',
      kind: 'pick',
      round: 1,
      draftYear: 2028,
      protection: 'unprotected',
      ownerTeamId: rivalTeam.teamId,
      originalTeamId: state.userTeamId,
    } as never);

    const intel = rivalIntelForTeam(state, rivalTeam.teamId);
    expect(intel?.lines.join(' ')).toContain('expires this summer');
    expect(intel?.lines.join(' ')).toContain('extra first-round pick');
  });

  test('a tank-commander GM with losing form reads as a seller', () => {
    const state = buildTestLeague();
    const rivalTeam = state.teams.find((team) => team.teamId === 'team-01');
    if (rivalTeam === undefined) throw new Error('missing rival team');
    expect(rivalTeam.gmPersonality).toBe('tank-commander');
    for (let index = 0; index < 12; index += 1) {
      state.season.games.push({
        phase: 'regular',
        homeTeamId: rivalTeam.teamId,
        awayTeamId: state.userTeamId,
        homePoints: index < 2 ? 110 : 95,
        awayPoints: index < 2 ? 100 : 108,
      } as never);
    }
    state.livingAi = undefined;

    const intel = rivalIntelForTeam(state, rivalTeam.teamId);
    expect(intel?.urgency).toBe('seller');
    expect(intel?.lines.join(' ')).toContain('Tank-commander');
  });

  test('no plan and no form means no briefing', () => {
    const state = buildTestLeague();
    const rivalTeam = state.teams.find((team) => team.teamId !== state.userTeamId);
    if (rivalTeam === undefined) throw new Error('missing rival team');
    for (const player of state.players) player.starPatience = 90;
    state.livingAi = undefined;
    expect(rivalIntelForTeam(state, rivalTeam.teamId)).toBeNull();
  });
});

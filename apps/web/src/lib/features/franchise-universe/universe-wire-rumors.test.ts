import { describe, expect, test } from 'bun:test';
import { buildTestLeague } from './universe-test-league.ts';
import { wireLeagueRumors, wireRumorsForState } from './universe-wire-rumors.ts';

describe('wireRumorsForState variety', () => {
  test('a quiet league shows no award, coaching, or lottery tags', () => {
    const state = buildTestLeague();
    const tags = wireRumorsForState(state, 10).map((rumor) => rumor.tag);
    expect(tags).not.toContain('Award race');
    expect(tags).not.toContain('Coaching');
    expect(tags).not.toContain('Lottery watch');
  });

  test('the scoring leader becomes an Award race rumor', () => {
    const state = buildTestLeague();
    const leader = state.players.find((player) => player.teamId !== state.userTeamId);
    if (leader === undefined) throw new Error('missing rival player');
    state.season.regularPlayerStats = [{ playerId: leader.playerId, teamId: leader.teamId, gamesPlayed: 20, points: 620 }] as never;

    const rumors = wireRumorsForState(state, 10);
    const race = rumors.find((rumor) => rumor.tag === 'Award race');
    expect(race).toBeDefined();
    expect(race?.text).toContain(leader.displayName);
    expect(race?.text).toContain('31.0');
  });

  test('the stocks leader becomes a defensive award-race rumor', () => {
    const state = buildTestLeague();
    const defender = state.players.find((player) => player.teamId !== state.userTeamId);
    if (defender === undefined) throw new Error('missing rival player');
    state.season.regularPlayerStats = [
      { playerId: defender.playerId, teamId: defender.teamId, gamesPlayed: 20, points: 200, steals: 40, blocks: 30 },
    ] as never;

    const rumors = wireRumorsForState(state, 10);
    const race = rumors.filter((rumor) => rumor.tag === 'Award race');
    expect(race.some((rumor) => rumor.text.includes('stocks per game'))).toBe(true);
    expect(race.find((rumor) => rumor.text.includes('stocks per game'))?.text).toContain(defender.displayName);
  });

  test('a team dropping almost everything gets a Coaching hot-seat rumor', () => {
    const state = buildTestLeague();
    const rivalTeam = state.teams.find((team) => team.teamId !== state.userTeamId);
    if (rivalTeam === undefined) throw new Error('missing rival team');
    for (let index = 0; index < 22; index += 1) {
      state.season.games.push({
        phase: 'regular',
        homeTeamId: rivalTeam.teamId,
        awayTeamId: state.userTeamId,
        homePoints: index < 2 ? 110 : 95,
        awayPoints: index < 2 ? 100 : 108,
      } as never);
    }

    const rumors = wireRumorsForState(state, 10);
    const seat = rumors.find((rumor) => rumor.tag === 'Coaching');
    expect(seat).toBeDefined();
    expect(seat?.teamId).toBe(rivalTeam.teamId);
    expect(seat?.text).toContain('seat is warming');
  });

  test('confirmed deals still lead the wire above the generated whispers', () => {
    const state = buildTestLeague();
    state.leagueTransactions.push({
      transactionId: 'txn-1',
      summary: 'Team 1 acquired a future second-round pick.',
      teamAId: state.userTeamId,
      teamAName: 'Team 0',
      slot: state.season.completedRegularSlots,
      seasonKey: state.seasonKey,
    } as never);

    const rumors = wireLeagueRumors(state, 7);
    expect(rumors[0]?.tag).toBe('League deal');
    // Ages come from the simulated calendar now, not a static tag.
    expect(rumors[0]?.ageLabel).toBe('Today');
  });
});

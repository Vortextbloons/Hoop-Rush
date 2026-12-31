import { describe, expect, test } from 'bun:test';
import { buildTestLeague } from './universe-test-league.ts';
import { lockerPressureForRun } from './universe-locker-pressure.ts';

describe('lockerPressureForRun', () => {
  test('a settled room reports calm instead of silence', () => {
    const state = buildTestLeague();
    const items = lockerPressureForRun(state);
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe('room-calm');
    expect(items[0]?.severity).toBe('positive');
    expect(items[0]?.title).toContain('calm');
  });

  test('a press leak outranks a minutes grievance, and actions point at the fix', () => {
    const state = buildTestLeague();
    const roster = state.players.filter((player) => player.teamId === state.userTeamId);
    const leaker = roster[0];
    const shorted = roster[1];
    if (leaker === undefined || shorted === undefined) throw new Error('missing fixture players');

    leaker.demandStage = 'press-leak';
    leaker.starPatience = 24;
    leaker.persistedMood = 31;
    shorted.age = 23;
    shorted.persistedMood = 44;
    state.persistedMorale = {
      teamChemistry: { [state.userTeamId]: 58 },
      losingSlots: { [state.userTeamId]: 3 },
      shortMinutesBlocks: { [shorted.playerId]: 3 },
      pressLeakBlocks: { [leaker.playerId]: 2 },
    } as never;

    const items = lockerPressureForRun(state);
    expect(items[0]?.id).toBe(`press-leak:${leaker.playerId}`);
    expect(items[0]?.severity).toBe('danger');
    expect(items[0]?.frontOfficeSection).toBe('trade');

    const minutesItem = items.find((item) => item.id === `short-minutes:${shorted.playerId}`);
    expect(minutesItem?.severity).toBe('warning');
    expect(minutesItem?.teamSection).toBe('rotation');
  });

  test('legacy saves without a persisted-morale store still surface formal demands', () => {
    const state = buildTestLeague();
    const star = state.players.filter((player) => player.teamId === state.userTeamId)[0];
    if (star === undefined) throw new Error('missing fixture star');
    star.demandStage = 'formal-demand';
    star.persistedMood = undefined;
    state.persistedMorale = undefined;

    const items = lockerPressureForRun(state);
    expect(items[0]?.id).toContain('formal-demand');
    expect(items[0]?.title).toContain(star.displayName);
  });

  test('an injured player shorted on minutes is exempt from the minutes alert', () => {
    const state = buildTestLeague();
    const hurt = state.players.filter((player) => player.teamId === state.userTeamId)[0];
    if (hurt === undefined) throw new Error('missing fixture player');
    hurt.age = 22;
    hurt.persistedMood = 40;
    const health = (state.season.health[state.userTeamId] ??= { teamId: state.userTeamId, players: {}, trainingLoad: 20 });
    health.players[hurt.playerId] = { injuryGamesRemaining: 9 } as never;
    state.persistedMorale = {
      teamChemistry: {},
      losingSlots: {},
      shortMinutesBlocks: { [hurt.playerId]: 5 },
      pressLeakBlocks: {},
    } as never;

    const items = lockerPressureForRun(state);
    expect(items.some((item) => item.id === `short-minutes:${hurt.playerId}`)).toBe(false);
  });
});

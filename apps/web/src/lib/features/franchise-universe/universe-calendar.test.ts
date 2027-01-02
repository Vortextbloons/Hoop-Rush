import { describe, expect, test } from 'bun:test';
import { universeGameSummarySchema, type UniverseState } from '@hoop-rush/data-contracts';
import { buildUniverseCalendar } from './universe-calendar.ts';
import { buildTestLeague } from './universe-test-league.ts';

describe('buildUniverseCalendar memoization', () => {
  test('repeated calls with the same state share one model', () => {
    const state = buildTestLeague();

    const first = buildUniverseCalendar(state);
    const second = buildUniverseCalendar(state);

    expect(second).toBe(first);
    expect(second.games).toBe(first.games);
    expect(first.nextGame).not.toBeNull();
    expect(first.games[0]?.isNextGame).toBe(true);
  });

  test('a replacement state with a played game advances the next game and keeps the old snapshot', () => {
    const state = buildTestLeague();
    const before = buildUniverseCalendar(state);
    const firstFixture = before.games[0];
    const secondFixture = before.games[1];
    if (firstFixture === undefined || secondFixture === undefined) throw new Error('expected at least two user fixtures');

    // A user win over the first opponent, regardless of venue.
    const userPoints = 110;
    const opponentPoints = 100;
    const homeTeamId = firstFixture.isHome === true ? state.userTeamId : firstFixture.opponentTeamId;
    const awayTeamId = firstFixture.isHome === true ? firstFixture.opponentTeamId : state.userTeamId;
    const playedGame = universeGameSummarySchema.parse({
      gameId: firstFixture.key,
      phase: 'regular',
      slot: firstFixture.slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: firstFixture.dayOffset,
      homeTeamId,
      awayTeamId,
      homePoints: firstFixture.isHome === true ? userPoints : opponentPoints,
      awayPoints: firstFixture.isHome === true ? opponentPoints : userPoints,
      overtimePeriods: 1,
    });

    const replacement: UniverseState = { ...state, season: { ...state.season, games: [playedGame] } };
    const after = buildUniverseCalendar(replacement);

    // The replacement is a new model, and it is itself memoized.
    expect(after).not.toBe(before);
    expect(buildUniverseCalendar(replacement)).toBe(after);

    // The played fixture now carries its result; the next game advanced.
    const played = after.games[0];
    expect(played?.playedGame).toBe(playedGame);
    expect(played?.result).toBe('win');
    expect(played?.scoreLabel).toBe(`${String(userPoints)}–${String(opponentPoints)} OT`);
    expect(played?.overtimePeriods).toBe(1);
    expect(played?.isNextGame).toBe(false);
    expect(after.latestGame?.key).toBe(firstFixture.key);

    expect(after.nextGame?.key).toBe(secondFixture.key);
    expect(after.games[1]?.isNextGame).toBe(true);
    expect(after.games[1]?.playedGame).toBeNull();

    // The original snapshot is untouched by the replacement.
    expect(before.nextGame?.key).toBe(firstFixture.key);
    expect(before.games[0]?.playedGame).toBeNull();
    expect(before.games[0]?.result).toBeNull();
    expect(before.games[0]?.scoreLabel).toBeNull();
    expect(before.games[0]?.isNextGame).toBe(true);
    expect(before.latestGame).toBeNull();
  });
});

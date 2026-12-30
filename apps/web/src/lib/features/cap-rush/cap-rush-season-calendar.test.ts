import { describe, expect, test } from 'bun:test';
import type { CapRushGameSummary, CapRushScheduleEntry } from '@hoop-rush/data-contracts';
import { buildCapRushSeasonCalendar } from './cap-rush-season-calendar.ts';

const schedule: CapRushScheduleEntry[] = Array.from({ length: 82 }, (_, index) => ({
  gameNumber: index + 1,
  opponentId: index % 3 === 0 ? 'opp-a' : 'opp-b',
  humanHome: index % 2 === 0,
}));

function summary(gameNumber: number, won: boolean): CapRushGameSummary {
  return {
    gameNumber,
    opponentId: schedule[gameNumber - 1]?.opponentId ?? 'opp-b',
    humanHome: schedule[gameNumber - 1]?.humanHome ?? true,
    humanPoints: won ? 112 : 98,
    opponentPoints: won ? 108 : 110,
    won,
    overtimePeriods: 0,
    inputDigest: 'a'.repeat(64),
    resultDigest: 'b'.repeat(64),
  };
}

describe('buildCapRushSeasonCalendar', () => {
  test('maps schedule and summaries onto shared calendar games', () => {
    const calendar = buildCapRushSeasonCalendar({
      schedule,
      summaries: [summary(1, true), summary(2, false)],
      opponentNameOf: (opponentId) => (opponentId === 'opp-a' ? 'Alpha' : 'Beta'),
      selectedGameNumber: 2,
      justPlayedGameNumber: 2,
    });
    expect(calendar.games).toHaveLength(82);
    expect(calendar.games[0]).toMatchObject({
      gameNumber: 1,
      dateLabel: 'Oct 27',
      opponentDisplayName: 'Alpha',
      isHome: true,
      scoreLabel: '112–108',
      result: 'win',
      slotLabel: 'G1',
    });
    expect(calendar.games[1]).toMatchObject({
      result: 'loss',
      selected: true,
      justPlayed: true,
      isHome: false,
    });
    expect(calendar.nextGame?.gameNumber).toBe(3);
    expect(calendar.latestGame?.gameNumber).toBe(2);
  });

  test('marks the first unplayed game next and derives month tabs with W-L meta', () => {
    const empty = buildCapRushSeasonCalendar({
      schedule,
      summaries: [],
      opponentNameOf: () => 'Beta',
    });
    expect(empty.nextGame?.gameNumber).toBe(1);
    expect(empty.latestGame).toBeNull();
    expect(empty.months[0]?.meta).toMatch(/^\d+G$/);

    const played = buildCapRushSeasonCalendar({
      schedule,
      summaries: [summary(1, true)],
      opponentNameOf: () => 'Beta',
    });
    expect(played.months[0]).toMatchObject({ key: '2024-10', shortLabel: 'Oct', meta: '1–0' });
    expect(played.months.map((month) => month.key)).toContain('2025-04');
  });

  test('passes opponent identity and season through for crests', () => {
    const calendar = buildCapRushSeasonCalendar({
      schedule,
      summaries: [],
      opponentNameOf: () => 'Beta',
      opponentTeamOf: () => ({
        teamId: 'lakers',
        abbreviation: 'LAL',
        colors: { primary: '#552583', secondary: '#fdb927' },
      }),
      opponentSeasonOf: () => '1995-96',
    });
    expect(calendar.games[0]).toMatchObject({
      opponentTeam: { abbreviation: 'LAL' },
      seasonKey: '1995-96',
    });
  });
});

import { describe, expect, test } from 'bun:test';
import {
  buildSeasonCalendarBoard,
  buildSeasonCalendarModel,
  buildSeasonMonths,
  formatSeasonSimStatus,
  seasonGameAriaLabel,
  seasonGameOpponentPrefix,
  seasonGameVenue,
  seasonGameVenueLabel,
  type SeasonCalendarGame,
} from './season-calendar.ts';
import {
  formatSeasonMonthYear,
  formatSeasonShortDate,
  seasonCalendarDate,
  seasonGameDayOffsetForSlot,
  seasonMonthKey,
  seasonYearFromKey,
} from '../../season-calendar-dates.ts';

const lakers = {
  teamId: 'lal',
  abbreviation: 'LAL',
  colors: { primary: '#552583', secondary: '#fdb927' },
};

function game(day: number, overrides: Partial<SeasonCalendarGame> = {}): SeasonCalendarGame {
  return {
    key: `g-${String(day)}`,
    day,
    dateLabel: `Oct ${String(day)}`,
    opponentDisplayName: 'Los Angeles Lakers',
    opponentTeam: lakers,
    isHome: true,
    slotLabel: `G${String(day)}`,
    ...overrides,
  };
}

describe('buildSeasonCalendarBoard', () => {
  const october = { key: '2024-10', label: 'October 2024', shortLabel: 'Oct', meta: '1G' };
  const november = { key: '2024-11', label: 'November 2024', shortLabel: 'Nov', meta: '1G' };

  test('flows one week grid across month boundaries without month resets', () => {
    const board = buildSeasonCalendarBoard({
      months: [october, november],
      games: [
        game(22, { key: 'oct-22', monthKey: '2024-10' }),
        game(5, { key: 'nov-5', monthKey: '2024-11', dateLabel: 'Nov 5' }),
      ],
    });
    // Oct 20 (Sun) through Nov 9 (Sat) = 3 full weeks.
    expect(board.cells).toHaveLength(21);
    expect(board.cells.map((cell) => cell.key)).toEqual([
      '2024-10-20',
      '2024-10-21',
      '2024-10-22',
      '2024-10-23',
      '2024-10-24',
      '2024-10-25',
      '2024-10-26',
      '2024-10-27',
      '2024-10-28',
      '2024-10-29',
      '2024-10-30',
      '2024-10-31',
      '2024-11-1',
      '2024-11-2',
      '2024-11-3',
      '2024-11-4',
      '2024-11-5',
      '2024-11-6',
      '2024-11-7',
      '2024-11-8',
      '2024-11-9',
    ]);
    // Every cell carries a unique date key — no per-month padding or resets.
    expect(new Set(board.cells.map((cell) => cell.key)).size).toBe(board.cells.length);
    const gameKeys = board.cells.flatMap((cell) =>
      cell.kind === 'game' ? cell.games.map((entry) => entry.key) : [],
    );
    expect(gameKeys).toEqual(['oct-22', 'nov-5']);
    expect(board.cells[11]).toMatchObject({ kind: 'off', monthKey: '2024-10', day: 31 });
    expect(board.cells[12]).toMatchObject({
      kind: 'off',
      monthKey: '2024-11',
      day: 1,
      dateLabel: 'Nov 1',
    });
    expect(board.cells[13]).toMatchObject({
      kind: 'off',
      monthKey: '2024-11',
      day: 2,
      dateLabel: 'Nov 2',
    });
    expect(board.cells[16]).toMatchObject({
      kind: 'game',
      monthKey: '2024-11',
      day: 5,
      games: [{ key: 'nov-5' }],
    });
    expect(board.monthAnchors).toEqual({ '2024-10': '2024-10-20', '2024-11': '2024-11-1' });
  });

  test('trims whole weeks before the first game and after the last game', () => {
    // Oct 22 2024 is a Tuesday; Oct 24 is a Thursday.
    const board = buildSeasonCalendarBoard({
      months: [october],
      games: [game(22, { monthKey: '2024-10' }), game(24, { monthKey: '2024-10' })],
    });
    expect(board.cells).toHaveLength(7);
    expect(board.cells[0]).toMatchObject({ kind: 'off', day: 20, dateLabel: 'Oct 20' });
    const gameCells = board.cells.filter((cell) => cell.kind === 'game');
    expect(gameCells.map((cell) => cell.day)).toEqual([22, 24]);
  });

  test('groups two games on the same day and ignores out-of-month days', () => {
    // Oct 5 2024 is a Saturday, so the week starts on Sunday Sep 29.
    const board = buildSeasonCalendarBoard({
      months: [october],
      games: [
        game(0, { monthKey: '2024-10' }),
        game(32, { monthKey: '2024-10' }),
        game(5, { monthKey: '2024-10' }),
        game(5, {
          key: 'g-dup',
          monthKey: '2024-10',
          opponentDisplayName: 'Boston Celtics',
          opponentTeam: { ...lakers, teamId: 'bos', abbreviation: 'BOS' },
        }),
      ],
      offDayTitle: ({ label }) => `Practice ${label}`,
    });
    expect(board.cells.map((cell) => cell.key)).toEqual([
      '2024-09-29',
      '2024-09-30',
      '2024-10-1',
      '2024-10-2',
      '2024-10-3',
      '2024-10-4',
      '2024-10-5',
    ]);
    const gameCells = board.cells.filter((cell) => cell.kind === 'game');
    // Two games on Oct 5 share a single day cell; out-of-month games drop out.
    expect(gameCells).toHaveLength(1);
    expect(gameCells[0]).toMatchObject({ day: 5, dateLabel: 'Oct 5' });
    expect(gameCells[0]?.kind === 'game' ? gameCells[0].games.map((g) => g.key) : []).toEqual([
      'g-5',
      'g-dup',
    ]);
    expect(
      gameCells[0]?.kind === 'game' ? gameCells[0].games.map((g) => g.opponentDisplayName) : [],
    ).toEqual(['Los Angeles Lakers', 'Boston Celtics']);
    const off = board.cells.find((cell) => cell.kind === 'off' && cell.day === 4);
    expect(off).toMatchObject({ title: 'Practice Oct 4' });
    expect(board.cells[0]).toMatchObject({ kind: 'off', dateLabel: 'Sep 29', monthKey: '2024-09' });
  });

  test('handles leap-year February lengths across the month boundary', () => {
    const board = buildSeasonCalendarBoard({
      months: [
        { key: '2024-02', label: 'February 2024', shortLabel: 'Feb', meta: '1G' },
        { key: '2024-03', label: 'March 2024', shortLabel: 'Mar', meta: '1G' },
      ],
      games: [
        game(28, { monthKey: '2024-02', dateLabel: 'Feb 28' }),
        game(1, { monthKey: '2024-03', dateLabel: 'Mar 1' }),
      ],
    });
    expect(board.cells.map((cell) => cell.key)).toContain('2024-02-29');
    const feb28 = board.cells.findIndex((cell) => cell.key === '2024-02-28');
    expect(board.cells[feb28]).toMatchObject({ kind: 'game', day: 28 });
    expect(board.cells[feb28 + 1]).toMatchObject({ kind: 'off', monthKey: '2024-02', day: 29 });
    expect(board.cells[feb28 + 2]).toMatchObject({ kind: 'game', monthKey: '2024-03', day: 1 });
  });

  test('renders the requested months in full when there are no dated games', () => {
    const board = buildSeasonCalendarBoard({ months: [october], games: [] });
    // Sep 29 (Sun) through Nov 2 (Sat): 5 weeks for October 2024.
    expect(board.cells).toHaveLength(35);
    expect(board.cells.every((cell) => cell.kind === 'off')).toBe(true);
    expect(board.monthAnchors).toEqual({ '2024-10': '2024-10-1' });
  });

  test('passes month context through to off-day titles', () => {
    const board = buildSeasonCalendarBoard({
      months: [october],
      games: [game(22, { monthKey: '2024-10' })],
      offDayTitle: ({ monthKey, day }) => `${monthKey} day ${String(day)}`,
    });
    const cell = board.cells.find((entry) => entry.kind === 'off' && entry.day === 21);
    expect(cell).toMatchObject({ kind: 'off', day: 21, title: '2024-10 day 21' });
  });
});

describe('season calendar dates', () => {
  test('anchors on Oct 24 UTC and rolls across months and years', () => {
    expect(seasonCalendarDate(2024, 0).toISOString()).toBe('2024-10-24T00:00:00.000Z');
    expect(formatSeasonShortDate(2024, 0)).toBe('Oct 24');
    expect(formatSeasonShortDate(2024, 8)).toBe('Nov 1');
    expect(seasonMonthKey(2024, 8)).toBe('2024-11');
    expect(formatSeasonMonthYear(2024, 69)).toBe('January 2025');
    expect(seasonMonthKey(1995, 0)).toBe('1995-10');
  });

  test('parses the season start year from a season key', () => {
    expect(seasonYearFromKey('1995-96')).toBe(1995);
    expect(seasonYearFromKey('2024-25')).toBe(2024);
    expect(seasonYearFromKey('bogus')).toBe(2024);
  });

  test('mirrors the Rewrite slot spacing for display', () => {
    expect(seasonGameDayOffsetForSlot(1)).toBe(3);
    expect(seasonGameDayOffsetForSlot(11)).toBe(31);
    expect(seasonGameDayOffsetForSlot(22)).toBe(64);
    expect(seasonGameDayOffsetForSlot(82)).toBe(246);
  });
});

describe('buildSeasonCalendarModel', () => {
  test('derives day/dateLabel/monthKey, buckets months, and resolves next/latest', () => {
    const model = buildSeasonCalendarModel({
      entries: [
        {
          date: seasonCalendarDate(2024, seasonGameDayOffsetForSlot(1)),
          key: 'g1',
          gameNumber: 1,
          opponentDisplayName: 'Boston Celtics',
          result: 'win',
          scoreLabel: '112–108',
        },
        {
          date: seasonCalendarDate(2024, seasonGameDayOffsetForSlot(2)),
          key: 'g2',
          gameNumber: 2,
          opponentDisplayName: 'Miami Heat',
          result: null,
        },
      ],
    });
    expect(model.games[0]).toMatchObject({
      gameNumber: 1,
      day: 27,
      dateLabel: 'Oct 27',
      monthKey: '2024-10',
    });
    expect(model.months).toEqual([
      { key: '2024-10', label: 'October 2024', shortLabel: 'Oct', meta: '1–0' },
    ]);
    expect(model.nextGame?.gameNumber).toBe(2);
    expect(model.latestGame?.gameNumber).toBe(1);
  });

  test('honours an explicit null next game instead of the first unplayed slot', () => {
    const model = buildSeasonCalendarModel({
      entries: [
        {
          date: seasonCalendarDate(2024, 0),
          key: 'g1',
          opponentDisplayName: 'Boston Celtics',
          result: null,
        },
      ],
      nextGameOf: () => null,
    });
    expect(model.nextGame).toBeNull();
    expect(model.latestGame).toBeNull();
  });
});

describe('buildSeasonMonths', () => {
  test('buckets in first-appearance order with W-L meta once played', () => {
    const months = buildSeasonMonths([
      { monthKey: '2024-10', result: 'win' },
      { monthKey: '2024-10', result: 'win' },
      { monthKey: '2024-10', result: 'loss' },
      { monthKey: '2024-11', result: null },
      { monthKey: '2024-11', result: null },
    ]);
    expect(months).toEqual([
      { key: '2024-10', label: 'October 2024', shortLabel: 'Oct', meta: '2–1' },
      { key: '2024-11', label: 'November 2024', shortLabel: 'Nov', meta: '2G' },
    ]);
  });

  test('keeps owner-supplied labels', () => {
    const months = buildSeasonMonths([
      { monthKey: '1995-10', monthLabel: 'October 1995', monthShortLabel: 'OCT', result: 'loss' },
    ]);
    expect(months[0]).toMatchObject({ label: 'October 1995', shortLabel: 'OCT', meta: '0–1' });
  });
});

describe('buildSeasonCalendarBoard anchors', () => {
  const october = { key: '2024-10', label: 'October 2024', shortLabel: 'Oct', meta: '1G' };

  test('skips games without a month key and anchors only requested months', () => {
    const board = buildSeasonCalendarBoard({
      months: [october],
      games: [
        game(22, { key: 'oct-22', monthKey: '2024-10' }),
        game(5, { key: 'nov-5', monthKey: '2024-11', dateLabel: 'Nov 5' }),
        game(6, { key: 'no-month' }),
      ],
    });
    const keysIn = board.cells.flatMap((cell) =>
      cell.kind === 'game' ? cell.games.map((entry) => entry.key) : [],
    );
    expect(keysIn).toEqual(['oct-22', 'nov-5']);
    expect(board.cells.map((cell) => cell.key)).toContain('2024-11-5');
    expect(board.monthAnchors).toEqual({ '2024-10': '2024-10-20' });
  });
});

describe('neutral venue (isHome omitted)', () => {
  test('reports neutral venue with no prefix or badge', () => {
    const neutral = game(22, { isHome: undefined });
    expect(seasonGameVenue(neutral)).toBe('neutral');
    expect(seasonGameVenueLabel(neutral)).toBeNull();
    expect(seasonGameOpponentPrefix(neutral)).toBe('');
    expect(seasonGameVenue(game(22, { isHome: true }))).toBe('home');
    expect(seasonGameVenue(game(22, { isHome: false }))).toBe('away');
    expect(seasonGameVenueLabel(game(22, { isHome: false }))).toBe('AWAY');
  });

  test('aria label drops vs/at for neutral fixtures', () => {
    expect(seasonGameAriaLabel(game(22, { isHome: undefined }))).toBe(
      'Oct 22, Los Angeles Lakers G22',
    );
    expect(
      seasonGameAriaLabel(game(22, { isHome: null, result: 'loss', scoreLabel: '98–110' })),
    ).toBe('Oct 22, Los Angeles Lakers lost 98–110');
  });
});

describe('formatSeasonSimStatus', () => {
  test('composes the live line and stays silent when idle', () => {
    expect(
      formatSeasonSimStatus({
        simulating: true,
        statusLabel: 'Game 12 of 82',
        recordLabel: '7–4',
        latest: { won: true, label: 'BOS', scoreLabel: '112–108' },
      }),
    ).toBe('SIMULATING · Game 12 of 82 · 7–4 · W BOS 112–108');
    expect(formatSeasonSimStatus({ simulating: false })).toBeNull();
    expect(formatSeasonSimStatus({ simulating: true, explicitLine: 'SIMULATING · CUSTOM' })).toBe(
      'SIMULATING · CUSTOM',
    );
  });
});

describe('seasonGameAriaLabel', () => {
  test('describes venue, result and score', () => {
    expect(seasonGameAriaLabel(game(22))).toBe('Oct 22, vs Los Angeles Lakers G22');
    expect(
      seasonGameAriaLabel(game(22, { result: 'win', scoreLabel: '112–108', isHome: false })),
    ).toBe('Oct 22, at Los Angeles Lakers won 112–108');
    expect(seasonGameAriaLabel(game(22, { isNext: true }))).toBe(
      'Oct 22, vs Los Angeles Lakers next game',
    );
  });
});

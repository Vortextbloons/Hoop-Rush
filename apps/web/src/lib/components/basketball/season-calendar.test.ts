import { describe, expect, test } from 'bun:test';
import {
  buildSeasonCalendarSections,
  buildSeasonMonthCells,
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

describe('buildSeasonMonthCells', () => {
  test('pads the opening week and trims weeks before the first / after the last game', () => {
    // Oct 2024 starts on a Tuesday (weekday 2); the first-game week (Sun Oct 20
    // through Sat Oct 26) is also the last-game week here, so earlier weeks trim away.
    const cells = buildSeasonMonthCells({
      monthKey: '2024-10',
      shortLabel: 'Oct',
      games: [game(22), game(24)],
    });
    expect(cells).toHaveLength(7);
    expect(cells[0]).toMatchObject({ kind: 'off', day: 20, dateLabel: 'Oct 20' });
    const gameCells = cells.filter((cell) => cell.kind === 'game');
    expect(gameCells.map((cell) => cell.day)).toEqual([22, 24]);
  });

  test('renders a full month when there are no games', () => {
    const cells = buildSeasonMonthCells({ monthKey: '2024-10', shortLabel: 'Oct', games: [] });
    // 2 leading pads + 31 days + 2 trailing pads = 35 cells (5 weeks).
    expect(cells).toHaveLength(35);
    expect(cells.some((cell) => cell.kind === 'game')).toBe(false);
  });

  test('groups two games on the same day in one cell and ignores out-of-month days', () => {
    const cells = buildSeasonMonthCells({
      monthKey: '2024-10',
      shortLabel: 'Oct',
      games: [
        game(0),
        game(32),
        game(5),
        game(5, {
          key: 'g-dup',
          opponentDisplayName: 'Boston Celtics',
          opponentTeam: { ...lakers, teamId: 'bos', abbreviation: 'BOS' },
        }),
      ],
      offDayTitle: ({ label }) => `Practice ${label}`,
    });
    const gameCells = cells.filter((cell) => cell.kind === 'game');
    // Two games on Oct 5 share a single day cell; out-of-month games drop out.
    expect(gameCells).toHaveLength(1);
    expect(cells).toHaveLength(7);
    expect(gameCells[0]).toMatchObject({ day: 5, dateLabel: 'Oct 5' });
    expect(gameCells[0]?.kind === 'game' ? gameCells[0].games.map((g) => g.key) : []).toEqual([
      'g-5',
      'g-dup',
    ]);
    expect(
      gameCells[0]?.kind === 'game' ? gameCells[0].games.map((g) => g.opponentDisplayName) : [],
    ).toEqual(['Los Angeles Lakers', 'Boston Celtics']);
    const off = cells.find((cell) => cell.kind === 'off' && cell.day === 4);
    expect(off).toMatchObject({ title: 'Practice Oct 4' });
  });

  test('handles leap-year February lengths', () => {
    const feb2024 = buildSeasonMonthCells({ monthKey: '2024-02', shortLabel: 'Feb', games: [] });
    expect(feb2024.filter((cell) => cell.kind === 'off')).toHaveLength(29);
    const feb2025 = buildSeasonMonthCells({ monthKey: '2025-02', shortLabel: 'Feb', games: [] });
    expect(feb2025.filter((cell) => cell.kind === 'off')).toHaveLength(28);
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

describe('buildSeasonCalendarSections', () => {
  const october = { key: '2024-10', label: 'October 2024', shortLabel: 'Oct', meta: '1G' };
  const november = { key: '2024-11', label: 'November 2024', shortLabel: 'Nov', meta: '1G' };

  test('buckets every game by monthKey into one continuous calendar', () => {
    const sections = buildSeasonCalendarSections({
      months: [october, november],
      games: [
        game(22, { key: 'oct-22', monthKey: '2024-10' }),
        game(5, { key: 'nov-5', monthKey: '2024-11', dateLabel: 'Nov 5' }),
        game(6, { key: 'no-month' }),
      ],
    });
    const keysIn = (section: (typeof sections)[number] | undefined): string[] =>
      (section?.cells ?? []).flatMap((cell) =>
        cell.kind === 'game' ? cell.games.map((entry) => entry.key) : [],
      );
    expect(sections).toHaveLength(2);
    expect(sections[0]?.month.key).toBe('2024-10');
    expect(keysIn(sections[0])).toEqual(['oct-22']);
    expect(keysIn(sections[1])).toEqual(['nov-5']);
  });

  test('passes month context through to off-day titles', () => {
    const sections = buildSeasonCalendarSections({
      months: [october],
      games: [game(22, { monthKey: '2024-10' })],
      offDayTitle: ({ monthKey, day }) => `${monthKey} day ${String(day)}`,
    });
    const cell = sections[0]?.cells.find((entry) => entry.kind === 'off' && entry.day === 21);
    expect(cell).toMatchObject({ kind: 'off', day: 21, title: '2024-10 day 21' });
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

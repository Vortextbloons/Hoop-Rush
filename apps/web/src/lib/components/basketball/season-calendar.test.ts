import { describe, expect, test } from 'bun:test';
import {
  buildSeasonMonthCells,
  seasonGameAriaLabel,
  type SeasonCalendarGame,
} from './season-calendar.ts';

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

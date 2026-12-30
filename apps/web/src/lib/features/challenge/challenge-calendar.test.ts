import { describe, expect, it } from 'bun:test';
import { bracketOpponentSchema } from '@hoop-rush/data-contracts';
import { buildChallengeRun } from '@hoop-rush/test-fixtures';
import { buildSeasonCalendarBoard } from '#lib/components/basketball/season-calendar.ts';
import { buildChallengeCalendar } from './challenge-calendar.ts';

describe('buildChallengeCalendar', () => {
  it('anchors every game on one synthetic season despite historical opponent season keys', () => {
    const base = buildChallengeRun();
    const run = {
      ...base,
      bracket: {
        ...base.bracket,
        opponents: base.bracket.opponents.map((opponent, index) =>
          bracketOpponentSchema.parse({
            ...opponent,
            seasonKey: index % 2 === 0 ? '1991-92' : '2015-16',
          }),
        ),
      },
    };
    const calendar = buildChallengeCalendar(run);

    expect(calendar.games).toHaveLength(82);
    expect(calendar.months.map((month) => month.key)).toEqual([
      '2024-10',
      '2024-11',
      '2024-12',
      '2025-01',
      '2025-02',
      '2025-03',
      '2025-04',
      '2025-05',
      '2025-06',
    ]);
    expect(calendar.games[0]).toMatchObject({ monthKey: '2024-10', dateLabel: 'Oct 27' });
    expect(calendar.games[81]).toMatchObject({ monthKey: '2025-06', dateLabel: 'Jun 27' });

    const monthKeys = calendar.games.map((game) => game.monthKey);
    expect(monthKeys).toEqual([...monthKeys].sort());

    const board = buildSeasonCalendarBoard({ months: calendar.months, games: calendar.games });
    expect(board.cells.length).toBeLessThan(300);
    expect(board.cells[0]?.monthKey).toBe('2024-10');
  });
});

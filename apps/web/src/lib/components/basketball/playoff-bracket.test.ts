import { describe, expect, test } from 'bun:test';
import {
  bracketSeriesWinner,
  bracketSeriesWins,
  defaultBracketPlacement,
  type BracketSeries,
} from './playoff-bracket.ts';

function series(round: number, seriesSlot: number, winners: readonly string[]): BracketSeries {
  return {
    seriesId: `s-${String(round)}-${String(seriesSlot)}`,
    round,
    seriesSlot,
    highTeamId: 'high',
    lowTeamId: 'low',
    games: winners.map((winnerTeamId) => ({ winnerTeamId })),
  };
}

describe('bracket series winners', () => {
  test('needs four wins by default and honors a custom needed-wins rule', () => {
    const threeWins = series(1, 0, ['high', 'high', 'low', 'high']);
    expect(bracketSeriesWins(threeWins, 'high')).toBe(3);
    expect(bracketSeriesWinner(threeWins)).toBeNull();
    expect(bracketSeriesWinner(threeWins, () => 3)).toBe('high');
    expect(bracketSeriesWinner(series(1, 0, ['high', 'low', 'high', 'high']))).toBeNull();
    expect(bracketSeriesWinner(series(4, 0, ['low', 'low', 'low', 'low']))).toBe('low');
  });
});

describe('default bracket placement', () => {
  test('maps Cap Rush slots to west/east columns in order', () => {
    expect(defaultBracketPlacement({ round: 1, seriesSlot: 0 })).toEqual({
      conference: 'west',
      order: 0,
    });
    expect(defaultBracketPlacement({ round: 1, seriesSlot: 7 })).toEqual({
      conference: 'east',
      order: 3,
    });
    expect(defaultBracketPlacement({ round: 2, seriesSlot: 3 })).toEqual({
      conference: 'east',
      order: 1,
    });
    expect(defaultBracketPlacement({ round: 3, seriesSlot: 1 })).toEqual({
      conference: 'east',
      order: 0,
    });
    expect(defaultBracketPlacement({ round: 4, seriesSlot: 0 })).toEqual({
      conference: 'finals',
      order: 0,
    });
    expect(defaultBracketPlacement({ round: 1, seriesSlot: 8 })).toBeNull();
  });
});

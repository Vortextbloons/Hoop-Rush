import { describe, expect, it } from 'bun:test';
import type { HavocGameSummary } from '@hoop-rush/data-contracts';
import { buildHavocCalendar } from './havoc-calendar.ts';

function summary(gameNumber: number, outcome: 'win' | 'loss'): HavocGameSummary {
  return {
    gameNumber,
    outcome,
    humanSide: gameNumber % 2 === 0 ? 'away' : 'home',
    humanScore: outcome === 'win' ? 112 : 98,
    opponentScore: outcome === 'win' ? 104 : 109,
  } as HavocGameSummary;
}

describe('buildHavocCalendar', () => {
  it('maps played summaries to results and marks the next fixture', () => {
    const calendar = buildHavocCalendar({
      summaries: [summary(1, 'win'), summary(2, 'loss')],
      throughGame: 2,
      nextOpponentDisplayName: 'Boston Celtics',
      nextHumanHome: false,
    });
    expect(calendar.games).toHaveLength(82);
    expect(calendar.games[0]?.result).toBe('win');
    expect(calendar.games[0]?.scoreLabel).toBe('112–104');
    expect(calendar.games[0]?.isHome).toBe(true);
    expect(calendar.games[1]?.result).toBe('loss');
    expect(calendar.games[1]?.isHome).toBe(false);
    expect(calendar.nextGame?.gameNumber).toBe(3);
    expect(calendar.nextGame?.opponentDisplayName).toBe('Boston Celtics');
    expect(calendar.nextGame?.isHome).toBe(false);
    expect(calendar.months.length).toBeGreaterThan(3);
    expect(calendar.games[0]?.monthKey).toMatch(/^\d{4}-\d{2}$/);
  });

  it('marks accepted games without leaking results while they are pending', () => {
    const calendar = buildHavocCalendar({ summaries: [], throughGame: 5 });
    expect(calendar.games.slice(0, 5).every((game) => game.detailLabel === 'Played')).toBe(true);
    expect(calendar.games.slice(0, 5).every((game) => game.result === null)).toBe(true);
    expect(calendar.nextGame?.gameNumber).toBe(6);
  });

  it('has no next game once the pass is complete', () => {
    const calendar = buildHavocCalendar({ summaries: [], throughGame: 82 });
    expect(calendar.nextGame).toBeNull();
  });
});

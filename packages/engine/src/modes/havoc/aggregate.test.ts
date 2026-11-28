import { describe, expect, it } from 'bun:test';
import { buildHavocGameSummary } from '@hoop-rush/test-fixtures';
import { FoldHavocAggregate, zeroHavocSeasonAggregate } from './aggregate.ts';

describe('havoc aggregate folding', () => {
  it('sums games, wins, losses, points, and adjustments from a zeroed aggregate', () => {
    const win = buildHavocGameSummary({
      gameNumber: 1,
      humanScore: 110,
      opponentScore: 100,
      outcome: 'win',
      adjustments: 8,
    });
    const loss = buildHavocGameSummary({
      gameNumber: 2,
      humanScore: 90,
      opponentScore: 101,
      outcome: 'loss',
      adjustments: -4,
    });
    const afterWin = FoldHavocAggregate(zeroHavocSeasonAggregate(), win);
    expect(afterWin).toEqual({
      games: 1,
      wins: 1,
      losses: 0,
      pointsFor: 110,
      pointsAgainst: 100,
      adjustments: 8,
    });
    const afterLoss = FoldHavocAggregate(afterWin, loss);
    expect(afterLoss).toEqual({
      games: 2,
      wins: 1,
      losses: 1,
      pointsFor: 200,
      pointsAgainst: 201,
      adjustments: 4,
    });
  });

  it('keeps negative scores and adjustments honest', () => {
    const negative = buildHavocGameSummary({
      humanScore: -6,
      opponentScore: -12,
      outcome: 'win',
      adjustments: -30,
    });
    expect(FoldHavocAggregate(zeroHavocSeasonAggregate(), negative)).toEqual({
      games: 1,
      wins: 1,
      losses: 0,
      pointsFor: -6,
      pointsAgainst: -12,
      adjustments: -30,
    });
  });
});

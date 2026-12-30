import { describe, expect, it } from 'bun:test';
import { seedSchema } from '@hoop-rush/data-contracts';
import {
  advancePlayoffRound,
  nextPlayoffGamePlan,
  playoffHomeTeamIdOf,
  seriesWinnerOf,
  winsNeededForBestOf,
  type PlayoffSeriesLike,
} from './playoffs.ts';

const SEED = seedSchema.parse('1111111111111111');

function seriesWithGames(count: number, round = 1): PlayoffSeriesLike {
  return {
    seriesId: `crs-${String(round)}-0`,
    round,
    seriesSlot: 0,
    highTeamId: 'high',
    lowTeamId: 'low',
    highSeed: 1,
    lowSeed: 8,
    games: Array.from({ length: count }, () => ({})),
  };
}

describe('shared playoff game plan', () => {
  it('uses the 1-2-5-7 home pattern and marks the finals round', () => {
    for (let ordinal = 1; ordinal <= 7; ordinal += 1) {
      const plan = nextPlayoffGamePlan({
        series: seriesWithGames(ordinal - 1),
        seed: SEED,
        userTeamId: 'low',
        finalsRound: 4,
      });
      const highHome = [1, 2, 5, 7].includes(ordinal);
      expect(plan.gameOrdinal).toBe(ordinal);
      expect(plan.homeTeamId).toBe(highHome ? 'high' : 'low');
      expect(plan.awayTeamId).toBe(highHome ? 'low' : 'high');
      expect(plan.homeSeed).toBe(highHome ? 1 : 8);
      expect(plan.awaySeed).toBe(highHome ? 8 : 1);
      expect(plan.userSide).toBe(highHome ? 'away' : 'home');
      expect(plan.isFinals).toBe(false);
      expect(plan.seed).toBe(SEED);
    }

    const finals = nextPlayoffGamePlan({
      series: seriesWithGames(0, 4),
      seed: SEED,
      userTeamId: 'missing',
      finalsRound: 4,
    });
    expect(finals.isFinals).toBe(true);
    expect(finals.userSide).toBeNull();
  });
});

describe('generic series math', () => {
  const evidence = (winners: readonly string[]) => ({
    highTeamId: 'high',
    lowTeamId: 'low',
    games: winners.map((winnerTeamId) => ({ winnerTeamId })),
  });

  it('derives wins needed from the series length', () => {
    expect(winsNeededForBestOf(5)).toBe(3);
    expect(winsNeededForBestOf(7)).toBe(4);
    expect(seriesWinnerOf(evidence(['high', 'low', 'high', 'high']), 3)).toBe('high');
    expect(seriesWinnerOf(evidence(['high', 'low', 'high', 'high']), 4)).toBeNull();
    expect(seriesWinnerOf(evidence(['low', 'low', 'high', 'low', 'low']), 4)).toBe('low');
  });

  it('uses 2-2-1 home patterns for best-of-five and 2-2-1-1-1 for best-of-seven', () => {
    const homeByOrdinal = (bestOf: number, ordinals: number): string[] =>
      Array.from({ length: ordinals }, (_, index) =>
        playoffHomeTeamIdOf('high', 'low', index + 1, bestOf),
      );
    expect(homeByOrdinal(5, 5)).toEqual(['high', 'high', 'low', 'low', 'high']);
    expect(homeByOrdinal(7, 7)).toEqual(['high', 'high', 'low', 'low', 'high', 'low', 'high']);
    expect(playoffHomeTeamIdOf('high', 'low', 8, 7)).toBe('high');
  });

  it('advances a best-of-five winner through a custom winner rule', () => {
    // A 3-0 lead clinches a best-of-five but not the fixed-length default.
    const previous = [
      {
        seriesId: 's0',
        round: 1,
        seriesSlot: 0,
        highTeamId: 'a',
        lowTeamId: 'b',
        highSeed: 1,
        lowSeed: 8,
        games: [{ winnerTeamId: 'a' }, { winnerTeamId: 'a' }, { winnerTeamId: 'a' }],
      },
      {
        seriesId: 's1',
        round: 1,
        seriesSlot: 1,
        highTeamId: 'c',
        lowTeamId: 'd',
        highSeed: 4,
        lowSeed: 5,
        games: [{ winnerTeamId: 'd' }, { winnerTeamId: 'd' }, { winnerTeamId: 'd' }],
      },
    ];
    const rows = [
      { teamId: 'a', seed: 1 },
      { teamId: 'b', seed: 8 },
      { teamId: 'c', seed: 4 },
      { teamId: 'd', seed: 5 },
    ];
    expect(() =>
      advancePlayoffRound({
        round: 2,
        previous,
        rows,
        finalsRound: 4,
        seriesOf: (round, seriesSlot, high, low) => ({
          seriesId: `n${String(seriesSlot)}`,
          round,
          seriesSlot,
          highTeamId: high.teamId,
          lowTeamId: low.teamId,
          highSeed: high.seed,
          lowSeed: low.seed,
          games: [],
        }),
      }),
    ).toThrow();
    const next = advancePlayoffRound({
      round: 2,
      previous,
      rows,
      finalsRound: 4,
      winnerOf: (series) => seriesWinnerOf(series, 3),
      seriesOf: (round, seriesSlot, high, low) => ({
        seriesId: `n${String(seriesSlot)}`,
        round,
        seriesSlot,
        highTeamId: high.teamId,
        lowTeamId: low.teamId,
        highSeed: high.seed,
        lowSeed: low.seed,
        games: [],
      }),
    });
    expect(next).toHaveLength(1);
    expect(next[0]?.highTeamId).toBe('a');
    expect(next[0]?.lowTeamId).toBe('d');
  });
});

import { describe, expect, it } from 'bun:test';
import {
  addBoxScoreCountingTotals,
  effectiveFieldGoalPct,
  emptyBoxScoreCountingTotals,
  formatShootingPct,
  possessionsFromTotals,
  shootingPct,
  teamBoxTotalsOf,
  teamPaceRatingsOf,
  trueShootingPct,
} from './player-stats.ts';

describe('league box-score formulas', () => {
  it('estimates possessions as FGA + 0.44 FTA + TOV - OREB', () => {
    expect(possessionsFromTotals({ fga: 80, fta: 20, turnovers: 12, offRebounds: 10 })).toBeCloseTo(
      90.8,
    );
  });

  it('totals a team box with bench scoring from non-starters', () => {
    const totals = teamBoxTotalsOf([
      { fga: 10, fta: 2, turnovers: 1, offRebounds: 2, points: 20, started: true },
      { fga: 6, fta: 0, turnovers: 1, offRebounds: 1, points: 8, started: false },
    ]);
    expect(totals).toMatchObject({ fga: 16, turnovers: 2, offRebounds: 3, benchPoints: 8 });
    expect(totals.possessions).toBeCloseTo(16 + 0.44 * 2 + 2 - 3);
  });

  it('computes shooting percentages and display strings', () => {
    expect(shootingPct(3, 0)).toBe(0);
    expect(shootingPct(45, 100)).toBe(0.45);
    expect(trueShootingPct(30, 20, 5)).toBeCloseTo(30 / (2 * (20 + 0.44 * 5)));
    expect(trueShootingPct(10, 0, 0)).toBe(0);
    expect(effectiveFieldGoalPct(40, 10, 80)).toBe(45 / 80);
    expect(formatShootingPct(0)).toBe('.000');
    expect(formatShootingPct(0.5423)).toBe('.542');
    expect(formatShootingPct(1)).toBe('1.000');
  });

  it('reports raw pace and ratings, zero when nothing was played', () => {
    expect(
      teamPaceRatingsOf({
        games: 2,
        pointsFor: 220,
        pointsAgainst: 200,
        possessionsFor: 200,
        possessionsAgainst: 190,
      }),
    ).toEqual({ pace: 100, offRtg: 110, defRtg: (100 * 200) / 190 });
    expect(
      teamPaceRatingsOf({
        games: 0,
        pointsFor: 0,
        pointsAgainst: 0,
        possessionsFor: 0,
        possessionsAgainst: 0,
      }),
    ).toEqual({ pace: 0, offRtg: 0, defRtg: 0 });
  });

  it('accumulates counting totals field by field', () => {
    const totals = emptyBoxScoreCountingTotals();
    addBoxScoreCountingTotals(totals, {
      points: 20,
      rebounds: 8,
      offRebounds: 2,
      assists: 5,
      steals: 1,
      blocks: 1,
      turnovers: 2,
      fouls: 3,
      fgm: 7,
      fga: 14,
      tpm: 2,
      tpa: 6,
      ftm: 4,
      fta: 5,
    });
    addBoxScoreCountingTotals(totals, totals);
    expect(totals).toMatchObject({ points: 40, rebounds: 16, fga: 28, fta: 10 });
  });
});

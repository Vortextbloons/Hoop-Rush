import { describe, expect, it } from 'bun:test';
import type { PlayoffPerformance, SimulationAnchors } from '@hoop-rush/data-contracts';
import { SIMULATION_TENDENCIES } from '@hoop-rush/data-contracts';
import {
  PLAYOFF_EFFECT_FORMULA,
  adjustedAnchors,
  adjustedTendencies,
  playoffEffectOf,
  playoffIsNeutral,
  playoffSampleWeight,
} from './playoff-performance.ts';

function unadjustedProfile(): PlayoffPerformance {
  const regular = {
    gamesPlayed: 70,
    minutes: 2400,
    points: 1400,
    assists: 350,
    rebounds: 500,
    turnovers: 200,
    fga: 1100,
    fta: 400,
    tsPct: 0.56,
  };
  return {
    season: '2015-16',
    regularSeason: regular,
    playoffs: {
      playerExternalId: '2544',
      gamesPlayed: 12,
      minutes: 400,
      points: 240,
      assists: 60,
      rebounds: 90,
      offensiveRebounds: null,
      defensiveRebounds: null,
      steals: null,
      blocks: null,
      turnovers: 35,
      fga: 190,
      fta: 70,
      tsPct: 0.64,
    },
    differences: {
      tsPct: 0.08,
      pointsPer36: 3,
      assistsPer36: 2,
      reboundsPer36: 2,
      turnoversPer36: 1,
    },
  };
}

function adjustedProfile(): PlayoffPerformance {
  const rates = {
    tsPct: 0.6,
    pointsPer100: 30,
    assistsPer100: 8,
    reboundsPer100: 10,
    turnoversPer100: 3,
  };
  return {
    ...unadjustedProfile(),
    adjustment: {
      modelVersion: 'opponent-pace-v1',
      sources: ['https://stats.nba.com'],
      possessions: 500,
      opponents: 2,
      expected: rates,
      actual: rates,
      differences: {
        tsPct: 0.02,
        pointsPer36: 2,
        assistsPer36: 1,
        reboundsPer36: -1,
        turnoversPer36: -0.5,
      },
      weights: {
        tsPct: 0.2,
        pointsPer36: 0.6,
        assistsPer36: 0.5,
        reboundsPer36: 0.4,
        turnoversPer36: 0.3,
      },
    },
  };
}

describe('shared playoff performance', () => {
  it('keeps unadjusted evidence neutral', () => {
    const applied = playoffEffectOf({
      profile: unadjustedProfile(),
      authoritativeChannels: [],
      observedFieldGoalAttemptsPerGame: 12,
    });
    expect(playoffIsNeutral(applied)).toBe(true);
  });

  it('maps adjusted residuals through the bounded formula', () => {
    const applied = playoffEffectOf({
      profile: adjustedProfile(),
      authoritativeChannels: [],
      observedFieldGoalAttemptsPerGame: 12,
    });
    expect(applied.fieldGoalPct).toBeCloseTo(0.02 * 0.2 * PLAYOFF_EFFECT_FORMULA.tsPctSlope, 10);
    expect(applied.fieldGoalAttemptsPerGame).toBeCloseTo(
      2 * 0.6 * PLAYOFF_EFFECT_FORMULA.pointsPer36Slope,
      10,
    );
    expect(playoffIsNeutral(applied)).toBe(false);
  });

  it('shrinks small samples toward neutral', () => {
    expect(playoffSampleWeight(0)).toBe(0);
    expect(playoffSampleWeight(400)).toBeGreaterThan(0);
    expect(playoffSampleWeight(400)).toBeLessThan(1);
  });

  it('shifts anchors and tendencies from their own bases without going negative', () => {
    const anchors: SimulationAnchors = {
      gamesPlayed: 70,
      minutesPerGame: 34,
      pointsPerGame: 20,
      fieldGoalAttemptsPerGame: 15,
      reboundsPerGame: 7,
      offensiveReboundsPerGame: 2,
      defensiveReboundsPerGame: 5,
      assistsPerGame: 5,
      stealsPerGame: 1,
      blocksPerGame: 0.5,
      turnoversPerGame: 3,
      fieldGoalPct: 0.48,
      threePointPct: 0.36,
      freeThrowPct: 0.8,
      threePointAttemptRate: 0.35,
      freeThrowAttemptRate: 0.2,
    };
    const applied = playoffEffectOf({
      profile: adjustedProfile(),
      authoritativeChannels: [],
      observedFieldGoalAttemptsPerGame: 12,
    });
    const nextAnchors = adjustedAnchors(anchors, applied);
    expect(nextAnchors.assistsPerGame).toBeGreaterThan(anchors.assistsPerGame);
    expect(nextAnchors.fieldGoalAttemptsPerGame).toBeGreaterThan(
      anchors.fieldGoalAttemptsPerGame ?? 0,
    );
    const tendencies = adjustedTendencies(SIMULATION_TENDENCIES, applied);
    expect(tendencies.passRate).toBeGreaterThanOrEqual(0);
    expect(tendencies.passRate).toBeLessThanOrEqual(100);
    expect(anchors.assistsPerGame).toBe(5);
  });
});

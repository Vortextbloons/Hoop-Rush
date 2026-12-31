import { describe, expect, it } from 'bun:test';
import {
  PROGRESSION_TENDENCY_KEYS,
  PROGRESSION_TRAJECTORIES,
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  playerIdSchema,
  positionUnionSchema,
  seedFromString,
  seedSchema,
  simulationTendenciesSchema,
  type ProgressionPlayerInput,
  type ProgressionTrajectory,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  PROGRESSION_SKILL_FAMILIES,
  SKILL_FAMILY_RATINGS,
  progressionBaseDelta,
} from './families.ts';
import { retirementProbability } from './retirement.ts';
import { progressionRoleOf, progressionSummaryOf, simulatePlayerProgression } from './simulate.ts';
import { applyPlaystyleReinvention, type RatingRecord, type TendencyRecord } from './tendencies.ts';
import {
  assignProgressionTrajectory,
  growthHeadroomFactor,
  minutesGrowthMultiplier,
  peakPaceFactor,
  resolveCareerTrajectoryProfile,
} from './trajectories.ts';

function seedOf(value: string): Seed {
  return seedSchema.parse(seedFromString(value));
}

const SEED_A = seedOf('player-progression-test-a');
const SEED_B = seedOf('player-progression-test-b');
const SLASHER_TENDENCIES: TendencyRecord = {
  ...SIMULATION_TENDENCIES,
  usageRate: 26,
  passRate: 10,
  shotRate: 24,
  driveRate: 42,
  postUpRate: 4,
  rimFrequency: 48,
  shortMidFrequency: 14,
  longMidFrequency: 8,
  cornerThreeFrequency: 2,
  aboveBreakThreeFrequency: 2,
  threePointRate: 4,
  freeThrowRate: 34,
  turnoverRate: 12,
  isolationRate: 12,
  pickAndRollBallHandlerRate: 20,
  pickAndRollRollManRate: 6,
  spotUpRate: 6,
  transitionRate: 30,
  cutRate: 26,
};
const SLASHER_RATINGS: RatingRecord = {
  ...SIMULATION_RATINGS,
  insideScoring: 78,
  closeShot: 70,
  midrange: 58,
  threePoint: 45,
  freeThrow: 68,
  ballHandling: 64,
  passing: 52,
  offensiveIq: 55,
  offensiveRebound: 55,
  defensiveRebound: 58,
  perimeterDefense: 66,
  interiorDefense: 58,
  steal: 64,
  block: 52,
  defensiveIq: 60,
  speed: 60,
  strength: 66,
  vertical: 62,
};

function prospect(overrides: Partial<ProgressionPlayerInput> = {}): ProgressionPlayerInput {
  return {
    playerId: playerIdSchema.parse('p-progression-prospect'),
    displayName: 'Test Prospect',
    positions: positionUnionSchema.parse(['SG', 'PG']),
    age: 19,
    ratings: { ...SIMULATION_RATINGS },
    tendencies: { ...SIMULATION_TENDENCIES },
    minutesPerGame: 28,
    baselineSummary: { overallRating: 72, offenseRating: 70, defenseRating: 74 },
    ...overrides,
  };
}

describe('progression skill-family curves', () => {
  it('covers every rating and tendency exactly once', () => {
    const declaredKeys: string[] = [...PROGRESSION_TENDENCY_KEYS].sort();
    expect(declaredKeys).toEqual(Object.keys(simulationTendenciesSchema.shape).sort());
    const allRatings: string[] = PROGRESSION_SKILL_FAMILIES.flatMap((family) => [
      ...SKILL_FAMILY_RATINGS[family],
    ]);
    expect(allRatings).toHaveLength(18);
    expect(new Set(allRatings).size).toBe(18);
  });

  it('peaks athletics around 27-28, shooting late, and IQ latest with graceful decline', () => {
    expect(progressionBaseDelta('athleticism', 22)).toBeGreaterThan(0);
    expect(progressionBaseDelta('athleticism', 25)).toBeGreaterThan(0);
    expect(progressionBaseDelta('athleticism', 28)).toBeLessThan(0);
    expect(progressionBaseDelta('shooting', 29)).toBeGreaterThan(0);
    expect(progressionBaseDelta('shooting', 33)).toBeGreaterThan(-0.2);
    expect(progressionBaseDelta('iq', 33)).toBeGreaterThanOrEqual(0);
    expect(progressionBaseDelta('athleticism', 35)).toBeLessThan(
      progressionBaseDelta('athleticism', 30),
    );
    expect(progressionBaseDelta('shooting', 38)).toBeGreaterThan(
      progressionBaseDelta('athleticism', 38),
    );
    expect(progressionBaseDelta('iq', 38)).toBeGreaterThan(progressionBaseDelta('shooting', 38));
  });

  it('grows heavily used prospects and ages veterans along their athletic curve', () => {
    const young = simulatePlayerProgression({
      seed: SEED_A,
      years: 5,
      player: prospect({ age: 19, minutesPerGame: 32, trajectory: 'Steady' }),
    });
    expect(young.rows[0]?.overall).toBe(72);
    expect(young.rows).toHaveLength(6);
    expect(young.rows[5]?.overall).toBeGreaterThan(young.rows[0]?.overall ?? 0);
    expect(young.rows[5]?.familyScores.athleticism).toBeGreaterThan(
      young.rows[0]?.familyScores.athleticism ?? 0,
    );

    const veteran = simulatePlayerProgression({
      seed: SEED_A,
      years: 6,
      player: prospect({
        age: 31,
        minutesPerGame: 26,
        trajectory: 'Steady',
        baselineSummary: { overallRating: 80, offenseRating: 80, defenseRating: 80 },
      }),
    });
    const last = veteran.rows[veteran.rows.length - 1];
    expect(last).toBeDefined();
    expect(last?.familyScores.athleticism).toBeLessThan(
      veteran.rows[0]?.familyScores.athleticism ?? 0,
    );
    expect(last?.familyDeltas.athleticism ?? 0).toBeLessThan(0);
    const strengthLoss = (veteran.rows[0]?.ratings.strength ?? 0) - (last?.ratings.strength ?? 0);
    const speedLoss = (veteran.rows[0]?.ratings.speed ?? 0) - (last?.ratings.speed ?? 0);
    expect(strengthLoss).toBeLessThan(speedLoss);
  });
});

describe('hidden career trajectories', () => {
  it('assigns the same seeded arc deterministically and covers all trajectories', () => {
    expect(assignProgressionTrajectory(SEED_A, 'p-hidden')).toBe(
      assignProgressionTrajectory(SEED_A, 'p-hidden'),
    );
    const seen = new Set<ProgressionTrajectory>();
    for (let index = 0; index < 500; index += 1) {
      seen.add(assignProgressionTrajectory(seedOf(`trajectory-${String(index)}`), 'p-hidden'));
    }
    expect([...seen].sort()).toEqual([...PROGRESSION_TRAJECTORIES].sort());
  });

  it('shapes ceilings, declines, and boom-or-bust variance', () => {
    const prodigy = resolveCareerTrajectoryProfile(SEED_A, 'p-hidden', 'Prodigy');
    const steady = resolveCareerTrajectoryProfile(SEED_A, 'p-hidden', 'Steady');
    const ironman = resolveCareerTrajectoryProfile(SEED_A, 'p-hidden', 'Ageless Ironman');
    expect(prodigy.ceilingMultiplier).toBeGreaterThan(steady.ceilingMultiplier);
    expect(ironman.declineMultiplier).toBeLessThan(steady.declineMultiplier);
    expect(ironman.longevityYears).toBeGreaterThan(0);
    const boomBustProfiles = Array.from({ length: 40 }, (_, index) =>
      resolveCareerTrajectoryProfile(
        seedOf(`boom-bust-${String(index)}`),
        'p-hidden',
        'Boom-or-Bust',
      ),
    );
    const boom = boomBustProfiles.find((profile) => profile.boomOrBustOutcome === 'boom');
    const bust = boomBustProfiles.find((profile) => profile.boomOrBustOutcome === 'bust');
    expect(boom).toBeDefined();
    expect(bust).toBeDefined();
    expect(boom?.ceilingMultiplier ?? 0).toBeGreaterThan(steady.ceilingMultiplier);
    expect(bust?.ceilingMultiplier ?? 1).toBeLessThan(steady.ceilingMultiplier);
    // Busts stall near their draft level; they do not actively regress
    // through their age-23 window.
    expect(bust?.growthMultiplier ?? 0).toBeGreaterThan(0);
    expect(boom?.varianceMultiplier ?? 0).toBeGreaterThan(steady.varianceMultiplier);
    expect(bust?.varianceMultiplier ?? 0).toBeGreaterThan(steady.varianceMultiplier);

    const prodigyArc = simulatePlayerProgression({
      seed: SEED_A,
      years: 5,
      player: prospect({ age: 19, minutesPerGame: 32, trajectory: 'Prodigy' }),
    });
    const steadyArc = simulatePlayerProgression({
      seed: SEED_A,
      years: 5,
      player: prospect({ age: 19, minutesPerGame: 32, trajectory: 'Steady' }),
    });
    expect(prodigyArc.potentialOverall).toBeGreaterThan(steadyArc.potentialOverall);
    expect(prodigyArc.rows[5]?.overall).toBeGreaterThan(steadyArc.rows[5]?.overall ?? 0);
  });

  it('allows boom-or-bust bust rolls to stall or regress below starting overall', () => {
    let regressed = 0;
    for (let index = 0; index < 40; index += 1) {
      const seed = seedOf(`bust-regression-${String(index)}`);
      const profile = resolveCareerTrajectoryProfile(
        seed,
        'p-progression-prospect',
        'Boom-or-Bust',
      );
      if (profile.boomOrBustOutcome !== 'bust') continue;
      const result = simulatePlayerProgression({
        seed,
        years: 5,
        player: prospect({ age: 19, minutesPerGame: 30, trajectory: 'Boom-or-Bust' }),
      });
      if ((result.rows[5]?.overall ?? 99) < (result.rows[0]?.overall ?? 0)) regressed += 1;
    }
    expect(regressed).toBeGreaterThan(0);
  });
});

describe('minutes, mentorship, and role factors', () => {
  it('stalls buried prospects and accelerates heavily used ones', () => {
    const buried = simulatePlayerProgression({
      seed: SEED_A,
      years: 5,
      player: prospect({ age: 19, minutesPerGame: 6, trajectory: 'Steady' }),
    });
    const heavy = simulatePlayerProgression({
      seed: SEED_A,
      years: 5,
      player: prospect({ age: 19, minutesPerGame: 36, trajectory: 'Steady' }),
    });
    expect(heavy.rows[5]?.overall).toBeGreaterThan(buried.rows[5]?.overall ?? 0);
    expect(heavy.rows[5]?.familyScores.athleticism).toBeGreaterThan(
      buried.rows[5]?.familyScores.athleticism ?? 0,
    );
  });

  it('applies veteran mentorship boosts only to young players', () => {
    const none = simulatePlayerProgression({
      seed: SEED_A,
      years: 5,
      player: prospect({ age: 19, minutesPerGame: 28, trajectory: 'Steady', mentorship: 'none' }),
    });
    const elite = simulatePlayerProgression({
      seed: SEED_A,
      years: 5,
      player: prospect({
        age: 19,
        minutesPerGame: 28,
        trajectory: 'Steady',
        mentorship: 'elite',
      }),
    });
    expect(elite.rows[5]?.overall).toBeGreaterThan(none.rows[5]?.overall ?? 0);
    expect(elite.rows[5]?.familyScores.iq).toBeGreaterThan(none.rows[5]?.familyScores.iq ?? 0);

    const veteranNone = simulatePlayerProgression({
      seed: SEED_A,
      years: 3,
      player: prospect({
        age: 33,
        minutesPerGame: 26,
        trajectory: 'Steady',
        mentorship: 'none',
        baselineSummary: { overallRating: 80, offenseRating: 80, defenseRating: 80 },
      }),
    });
    const veteranElite = simulatePlayerProgression({
      seed: SEED_A,
      years: 3,
      player: prospect({
        age: 33,
        minutesPerGame: 26,
        trajectory: 'Steady',
        mentorship: 'elite',
        baselineSummary: { overallRating: 80, offenseRating: 80, defenseRating: 80 },
      }),
    });
    expect(veteranElite.rows[3]?.overall).toBe(veteranNone.rows[3]?.overall ?? -1);
  });

  it('derives roles from minutes and overall', () => {
    expect(progressionRoleOf(90, 34)).toBe('star');
    expect(progressionRoleOf(78, 30)).toBe('starter');
    expect(progressionRoleOf(72, 22)).toBe('rotation');
    expect(progressionRoleOf(68, 10)).toBe('bench');
  });
});

describe('young-player development pace', () => {
  it('floors low-minutes growth for young players without touching veterans', () => {
    expect(minutesGrowthMultiplier(20, 8)).toBeGreaterThanOrEqual(0.5);
    expect(minutesGrowthMultiplier(20, 14)).toBeGreaterThanOrEqual(0.7);
    expect(minutesGrowthMultiplier(20, 26)).toBeGreaterThanOrEqual(1.2);
    expect(minutesGrowthMultiplier(32, 8)).toBe(1);
  });

  it('gives played young prospects visible year-one and three-year gains across seeds', () => {
    const oneYearGains: number[] = [];
    const threeYearGains: number[] = [];
    for (let index = 0; index < 48; index += 1) {
      const seed = seedOf(`pace-floor-${String(index)}`);
      const oneYear = simulatePlayerProgression({
        seed,
        years: 1,
        player: prospect({ age: 20, minutesPerGame: 26, trajectory: 'Steady' }),
      });
      oneYearGains.push((oneYear.rows[1]?.overall ?? 0) - (oneYear.rows[0]?.overall ?? 0));
      const threeYear = simulatePlayerProgression({
        seed,
        years: 3,
        player: prospect({ age: 20, minutesPerGame: 26, trajectory: 'Steady' }),
      });
      threeYearGains.push((threeYear.rows[3]?.overall ?? 0) - (threeYear.rows[0]?.overall ?? 0));
    }
    const mean = (values: readonly number[]): number =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(mean(oneYearGains)).toBeGreaterThanOrEqual(1.75);
    expect(
      oneYearGains.filter((gain) => gain <= 0).length / oneYearGains.length,
    ).toBeLessThanOrEqual(0.15);
    expect(mean(threeYearGains)).toBeGreaterThanOrEqual(4.5);
  });

  it('scales growth with the remaining gap and the deadline to peak start', () => {
    expect(growthHeadroomFactor(65, 66)).toBeLessThan(0.5);
    expect(growthHeadroomFactor(70, 85)).toBeGreaterThan(1.2);
    expect(growthHeadroomFactor(70, 95)).toBeGreaterThan(growthHeadroomFactor(70, 85));
    const steady = resolveCareerTrajectoryProfile(SEED_A, 'p-hidden', 'Steady');
    expect(peakPaceFactor(steady, 21, 18)).toBeGreaterThan(1.2);
    expect(peakPaceFactor(steady, steady.peakStartAge, 10)).toBe(0.6);
    expect(peakPaceFactor(steady, steady.peakEndAge + 1, 10)).toBe(0.5);
  });

  it('assigns seeded per-player peak windows by trajectory', () => {
    for (let index = 0; index < 20; index += 1) {
      const seed = seedOf(`peak-window-${String(index)}`);
      const prodigy = resolveCareerTrajectoryProfile(seed, 'p-hidden', 'Prodigy');
      expect(prodigy.peakStartAge).toBeGreaterThanOrEqual(24);
      expect(prodigy.peakStartAge).toBeLessThanOrEqual(26);
      expect(prodigy.peakEndAge).toBeGreaterThan(prodigy.peakStartAge);
      const late = resolveCareerTrajectoryProfile(seed, 'p-hidden', 'Late Bloomer');
      expect(late.peakStartAge).toBeGreaterThanOrEqual(27);
      expect(late.peakStartAge).toBeLessThanOrEqual(29);
      const boomBust = resolveCareerTrajectoryProfile(seed, 'p-hidden', 'Boom-or-Bust');
      if (boomBust.boomOrBustOutcome === 'boom') {
        expect(boomBust.peakStartAge).toBeGreaterThanOrEqual(26);
      } else {
        expect(boomBust.peakStartAge).toBeLessThanOrEqual(25);
      }
    }
  });

  it('varies development by player: temperament spread and late-bloomer timing', () => {
    const temperaments: number[] = [];
    for (let index = 0; index < 100; index += 1) {
      const profile = resolveCareerTrajectoryProfile(
        seedOf(`temperament-${String(index)}`),
        'p-hidden',
        'Steady',
      );
      temperaments.push(profile.growthTemperament);
      expect(profile.growthTemperament).toBeGreaterThanOrEqual(0.78);
      expect(profile.growthTemperament).toBeLessThanOrEqual(1.22);
    }
    const temperamentMean =
      temperaments.reduce((sum, value) => sum + value, 0) / temperaments.length;
    expect(temperamentMean).toBeGreaterThanOrEqual(0.95);
    expect(temperamentMean).toBeLessThanOrEqual(1.05);

    const gainsOf = (trajectory: 'Steady' | 'Late Bloomer', years: number): number[] =>
      Array.from({ length: 48 }, (_, index) => {
        const result = simulatePlayerProgression({
          seed: seedOf(`variance-timing-${String(index)}`),
          years,
          player: prospect({
            age: 19,
            minutesPerGame: 28,
            trajectory,
            potentialOverall: 86,
          }),
        });
        return (result.rows[years]?.overall ?? 0) - (result.rows[0]?.overall ?? 0);
      });
    const meanOf = (values: readonly number[]): number =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const steadyAge22 = gainsOf('Steady', 3);
    const lateAge22 = gainsOf('Late Bloomer', 3);
    // Late bloomers visibly lag at 22, then catch up by 29.
    expect(meanOf(lateAge22)).toBeLessThanOrEqual(meanOf(steadyAge22) - 2);
    expect(meanOf(gainsOf('Late Bloomer', 10))).toBeGreaterThanOrEqual(
      meanOf(gainsOf('Steady', 10)) - 1,
    );
    // Same-trajectory players spread out mid-development (P90-P10 at 23).
    const sorted = [...gainsOf('Steady', 4)].sort((a, b) => a - b);
    const p10 = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
    const p90 = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
    expect(p90 - p10).toBeGreaterThanOrEqual(2);
  });

  it('lets young players exceed seeded potential rarely, by a couple points at most', () => {
    let exceeded = 0;
    let maxOver = 0;
    for (let index = 0; index < 60; index += 1) {
      const result = simulatePlayerProgression({
        seed: seedOf(`ceiling-break-${String(index)}`),
        years: 6,
        player: prospect({
          age: 19,
          minutesPerGame: 30,
          trajectory: 'Steady',
          potentialOverall: 78,
        }),
      });
      const peakRow = Math.max(...result.rows.map((row) => row.overall));
      maxOver = Math.max(maxOver, peakRow - 78);
      if (peakRow > 78) exceeded += 1;
      // A broken ceiling is reflected in the reported potential, never +3.
      expect(result.potentialOverall).toBeLessThanOrEqual(80);
      expect(result.potentialOverall).toBeGreaterThanOrEqual(78);
    }
    expect(exceeded).toBeGreaterThan(0);
    expect(exceeded).toBeLessThanOrEqual(18);
    expect(maxOver).toBeLessThanOrEqual(3);
  });
});

describe('organic playstyle reinvention', () => {
  it('shifts a rim-pressure slasher toward perimeter skill past age 30', () => {
    const reinvention = applyPlaystyleReinvention({
      tendencies: SLASHER_TENDENCIES,
      ratings: SLASHER_RATINGS,
      positions: ['SG', 'SF'],
      age: 34,
      athleticDelta: -3.5,
      reinventionMultiplier: 1,
    });
    expect(reinvention.style).toBe('slasher');
    expect(reinvention.tendencies.driveRate).toBeLessThan(SLASHER_TENDENCIES.driveRate);
    expect(reinvention.tendencies.rimFrequency).toBeLessThan(SLASHER_TENDENCIES.rimFrequency);
    expect(reinvention.tendencies.spotUpRate).toBeGreaterThan(SLASHER_TENDENCIES.spotUpRate);
    expect(
      reinvention.tendencies.longMidFrequency > SLASHER_TENDENCIES.longMidFrequency ||
        reinvention.tendencies.threePointRate > SLASHER_TENDENCIES.threePointRate,
    ).toBe(true);
    expect(reinvention.topShift).not.toBeNull();
  });

  it('shifts a passing slasher toward playmaking and leaves younger players untouched', () => {
    const playmaker = applyPlaystyleReinvention({
      tendencies: SLASHER_TENDENCIES,
      ratings: {
        ...SLASHER_RATINGS,
        passing: 74,
        offensiveIq: 70,
        ballHandling: 72,
      },
      positions: ['PG', 'SG'],
      age: 35,
      athleticDelta: -4,
      reinventionMultiplier: 1,
    });
    expect(playmaker.tendencies.driveRate).toBeLessThan(SLASHER_TENDENCIES.driveRate);
    expect(playmaker.tendencies.passRate).toBeGreaterThan(SLASHER_TENDENCIES.passRate);
    expect(playmaker.tendencies.pickAndRollBallHandlerRate).toBeGreaterThan(
      SLASHER_TENDENCIES.pickAndRollBallHandlerRate,
    );

    const young = applyPlaystyleReinvention({
      tendencies: SLASHER_TENDENCIES,
      ratings: SLASHER_RATINGS,
      positions: ['SG', 'SF'],
      age: 29,
      athleticDelta: -2,
      reinventionMultiplier: 1,
    });
    expect(young.tendencies).toEqual(SLASHER_TENDENCIES);
    expect(young.topShift).toBeNull();
  });

  it('develops tendencies before age 30 when shooting and IQ grow', () => {
    const dev = applyPlaystyleReinvention({
      tendencies: SLASHER_TENDENCIES,
      ratings: SLASHER_RATINGS,
      positions: ['SG', 'SF'],
      age: 21,
      athleticDelta: 0.8,
      shootingDelta: 1.4,
      iqDelta: 1.0,
      reinventionMultiplier: 1,
    });
    expect(dev.style).toBeNull();
    expect(dev.tendencies.spotUpRate).toBeGreaterThan(SLASHER_TENDENCIES.spotUpRate);
    expect(dev.tendencies.threePointRate).toBeGreaterThan(SLASHER_TENDENCIES.threePointRate);
    expect(dev.tendencies.passRate).toBeGreaterThan(SLASHER_TENDENCIES.passRate);
    expect(dev.topShift).not.toBeNull();
  });

  it('records a top tendency shift in simulated veteran seasons', () => {
    const result = simulatePlayerProgression({
      seed: SEED_A,
      years: 5,
      player: prospect({
        age: 31,
        minutesPerGame: 28,
        trajectory: 'Steady',
        tendencies: { ...SLASHER_TENDENCIES },
        ratings: { ...SLASHER_RATINGS },
        baselineSummary: { overallRating: 78, offenseRating: 76, defenseRating: 80 },
      }),
    });
    const agedRows = result.rows.filter((row) => row.year >= 1);
    expect(agedRows.some((row) => row.topTendencyShift !== null)).toBe(true);
    expect(agedRows[agedRows.length - 1]?.tendencies.driveRate).toBeLessThan(
      SLASHER_TENDENCIES.driveRate,
    );
  });
});

describe('offseason retirement and determinism', () => {
  it('is deterministic for the same seed across a 10-year arc', () => {
    const first = simulatePlayerProgression({ seed: SEED_A, years: 10, player: prospect() });
    const second = simulatePlayerProgression({ seed: SEED_A, years: 10, player: prospect() });
    expect(first).toEqual(second);
    expect(first.rows).toHaveLength(11);
    expect(first.retirementYear).toBe(first.retirement?.year ?? null);

    const other = simulatePlayerProgression({ seed: SEED_B, years: 10, player: prospect() });
    expect(other).not.toEqual(first);
  });

  it('raises retirement probability with age, drop-off, and a reduced role', () => {
    const base = {
      age: 34,
      overall: 78,
      previousOverall: 78,
      peakOverall: 78,
      role: 'starter' as const,
    };
    expect(retirementProbability({ ...base, age: 29 })).toBe(0);
    expect(retirementProbability({ ...base, age: 32, overall: 89, previousOverall: 89 })).toBe(0);
    expect(retirementProbability({ ...base, age: 31 })).toBeLessThan(
      retirementProbability({ ...base, age: 38 }),
    );
    expect(retirementProbability({ ...base, role: 'bench' })).toBeGreaterThan(
      retirementProbability({ ...base, role: 'star' }),
    );
    expect(
      retirementProbability({ ...base, previousOverall: 83, overall: 74, peakOverall: 86 }),
    ).toBeGreaterThan(retirementProbability(base));
    expect(
      retirementProbability({
        age: 45,
        overall: 70,
        previousOverall: 72,
        peakOverall: 80,
        role: 'bench',
      }),
    ).toBe(1);
  });

  it('retires an aging bench veteran and ends the arc on the retirement offseason', () => {
    const result = simulatePlayerProgression({
      seed: SEED_A,
      years: 10,
      player: prospect({
        age: 38,
        minutesPerGame: 14,
        trajectory: 'Steady',
        baselineSummary: { overallRating: 68, offenseRating: 66, defenseRating: 70 },
      }),
    });
    expect(result.retirement).not.toBeNull();
    expect(result.retirementYear).toBe(result.retirement?.year ?? null);
    expect(result.rows[result.rows.length - 1]?.retired).toBe(true);
    expect(result.rows).toHaveLength((result.retirementYear ?? 0) + 1);
    const summary = progressionSummaryOf(
      result.rows[0]?.ratings ?? SIMULATION_RATINGS,
      result.rows[0]?.tendencies ?? SIMULATION_TENDENCIES,
      result.positions,
    );
    expect(summary.overall).toBeGreaterThan(0);
  });
});

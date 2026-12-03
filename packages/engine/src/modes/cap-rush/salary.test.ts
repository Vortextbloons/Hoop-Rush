import { describe, expect, it } from 'bun:test';
import {
  CAP_RUSH_CAP_LINE_DOLLARS,
  CAP_RUSH_FIRST_APRON_DOLLARS,
  CAP_RUSH_HARD_LIMIT_DOLLARS,
  CAP_RUSH_SALARY_ANCHORS,
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
} from '@hoop-rush/data-contracts';
import {
  capRushApronPreview,
  capRushApronProgress,
  capRushApronReductions,
  capRushEffectiveRatings,
  capRushPayrollStatus,
  capRushSalaryDollars,
  capRushSalaryThousands,
} from './salary.ts';

describe('cap rush salary curve', () => {
  it('matches every supplied anchor exactly', () => {
    for (const anchor of CAP_RUSH_SALARY_ANCHORS) {
      expect(capRushSalaryThousands(anchor.overall)).toBe(anchor.thousands);
      expect(capRushSalaryDollars(anchor.overall, '2010-11')).toBe(
        Math.round(anchor.thousands * 1.15) * 1_000,
      );
    }
  });

  it('interpolates and rounds half up in integer thousands', () => {
    expect(capRushSalaryThousands(41)).toBe(1_200);
    expect(capRushSalaryThousands(50)).toBe(2_100);
    expect(capRushSalaryThousands(59)).toBe(3_000);
    expect(capRushSalaryThousands(76)).toBe(9_200);
    expect(capRushSalaryThousands(86)).toBe(21_960);
    expect(capRushSalaryThousands(96)).toBe(46_833);
    expect(capRushSalaryThousands(97)).toBe(51_667);
  });

  it('prices seasons by decade and rounds the combined adjustment to thousands', () => {
    expect(capRushSalaryDollars(85, '1959-60')).toBe(23_230_000);
    expect(capRushSalaryDollars(85, '1960-61')).toBe(16_261_000);
    expect(capRushSalaryDollars(85, '1969-70')).toBe(16_261_000);
    expect(capRushSalaryDollars(85, '1970-71')).toBe(19_746_000);
    expect(capRushSalaryDollars(85, '1980-81')).toBe(20_907_000);
    expect(capRushSalaryDollars(85, '1990-91')).toBe(22_069_000);
    expect(capRushSalaryDollars(85, '2000-01')).toBe(22_533_000);
    expect(capRushSalaryDollars(85, '2009-10')).toBe(22_533_000);
    expect(capRushSalaryDollars(85, '2010-11')).toBe(23_230_000);
    expect(capRushSalaryDollars(96, '1989-90')).toBe(48_472_000);
  });

  it('is strictly monotone across the draft range', () => {
    for (let overall = 40; overall < 99; overall += 1) {
      expect(capRushSalaryThousands(overall + 1)).toBeGreaterThan(capRushSalaryThousands(overall));
    }
  });

  it('rejects overalls outside the draft range', () => {
    expect(() => capRushSalaryThousands(39)).toThrow();
    expect(() => capRushSalaryThousands(101)).toThrow();
    expect(() => capRushSalaryThousands(80.5)).toThrow();
  });

  it('prices 100 OVR at the top salary tier', () => {
    expect(capRushSalaryThousands(100)).toBe(capRushSalaryThousands(99));
  });
});

describe('cap rush payroll boundaries', () => {
  it('uses continuous apron thresholds', () => {
    expect(capRushPayrollStatus(CAP_RUSH_CAP_LINE_DOLLARS)).toBe('under-cap');
    expect(capRushPayrollStatus(CAP_RUSH_CAP_LINE_DOLLARS + 1)).toBe('first-apron');
    expect(capRushPayrollStatus(CAP_RUSH_FIRST_APRON_DOLLARS)).toBe('first-apron');
    expect(capRushPayrollStatus(CAP_RUSH_FIRST_APRON_DOLLARS + 1)).toBe('second-apron');
    expect(capRushPayrollStatus(CAP_RUSH_HARD_LIMIT_DOLLARS)).toBe('second-apron');
    expect(capRushPayrollStatus(CAP_RUSH_HARD_LIMIT_DOLLARS + 1)).toBe('illegal');
  });

  it('rejects fractional and negative payrolls', () => {
    expect(() => capRushPayrollStatus(-1)).toThrow();
    expect(() => capRushPayrollStatus(1.5)).toThrow();
  });
});

describe('cap rush apron progress', () => {
  it('runs from the cap line to the hard limit', () => {
    expect(capRushApronProgress(CAP_RUSH_CAP_LINE_DOLLARS)).toBe(0);
    expect(capRushApronProgress(CAP_RUSH_FIRST_APRON_DOLLARS)).toBe(0.5);
    expect(capRushApronProgress(CAP_RUSH_HARD_LIMIT_DOLLARS)).toBe(1);
  });

  it('clamps outside the apron band and rejects bad input', () => {
    expect(capRushApronProgress(0)).toBe(0);
    expect(capRushApronProgress(CAP_RUSH_HARD_LIMIT_DOLLARS + 1)).toBe(1);
    expect(() => capRushApronProgress(-1)).toThrow();
    expect(() => capRushApronProgress(1.5)).toThrow();
  });
});

describe('cap rush apron ratings', () => {
  it('scales the flat field cuts halfway at the first-apron boundary', () => {
    const reduced = capRushEffectiveRatings(SIMULATION_RATINGS, CAP_RUSH_FIRST_APRON_DOLLARS);
    expect(reduced.passing).toBe(SIMULATION_RATINGS.passing - 2);
    expect(reduced.ballHandling).toBe(SIMULATION_RATINGS.ballHandling - 2);
    expect(reduced.offensiveIq).toBe(SIMULATION_RATINGS.offensiveIq - 2);
    expect(reduced.defensiveIq).toBe(SIMULATION_RATINGS.defensiveIq - 2);
    expect(reduced.perimeterDefense).toBe(SIMULATION_RATINGS.perimeterDefense - 2);
    expect(reduced.interiorDefense).toBe(SIMULATION_RATINGS.interiorDefense - 2);
    expect(reduced.threePoint).toBe(SIMULATION_RATINGS.threePoint - 1);
    expect(reduced.midrange).toBe(SIMULATION_RATINGS.midrange - 1);
    expect(reduced.insideScoring).toBe(SIMULATION_RATINGS.insideScoring - 1);
    expect(reduced.closeShot).toBe(SIMULATION_RATINGS.closeShot - 1);
    expect(reduced.offensiveRebound).toBe(SIMULATION_RATINGS.offensiveRebound - 1);
    expect(reduced.defensiveRebound).toBe(SIMULATION_RATINGS.defensiveRebound - 1);
  });

  it('uses the full flat field at the hard limit', () => {
    const reduced = capRushEffectiveRatings(SIMULATION_RATINGS, CAP_RUSH_HARD_LIMIT_DOLLARS);
    expect(reduced.passing).toBe(SIMULATION_RATINGS.passing - 4);
    expect(reduced.ballHandling).toBe(SIMULATION_RATINGS.ballHandling - 3);
    expect(reduced.offensiveIq).toBe(SIMULATION_RATINGS.offensiveIq - 4);
    expect(reduced.defensiveIq).toBe(SIMULATION_RATINGS.defensiveIq - 4);
    expect(reduced.perimeterDefense).toBe(SIMULATION_RATINGS.perimeterDefense - 3);
    expect(reduced.interiorDefense).toBe(SIMULATION_RATINGS.interiorDefense - 3);
    expect(reduced.threePoint).toBe(SIMULATION_RATINGS.threePoint - 2);
    expect(reduced.midrange).toBe(SIMULATION_RATINGS.midrange - 2);
    expect(reduced.insideScoring).toBe(SIMULATION_RATINGS.insideScoring - 2);
    expect(reduced.closeShot).toBe(SIMULATION_RATINGS.closeShot - 2);
    expect(reduced.offensiveRebound).toBe(SIMULATION_RATINGS.offensiveRebound - 1);
    expect(reduced.defensiveRebound).toBe(SIMULATION_RATINGS.defensiveRebound - 1);
  });

  it('leaves ratings untouched at the cap line', () => {
    expect(capRushEffectiveRatings(SIMULATION_RATINGS, CAP_RUSH_CAP_LINE_DOLLARS)).toEqual(
      SIMULATION_RATINGS,
    );
  });

  it('floors reduced ratings at zero', () => {
    const ratings = {
      ...SIMULATION_RATINGS,
      passing: 4,
      ballHandling: 2,
      threePoint: 2,
    };
    const reduced = capRushEffectiveRatings(ratings, CAP_RUSH_HARD_LIMIT_DOLLARS);
    expect(reduced.passing).toBe(0);
    expect(reduced.ballHandling).toBe(0);
    expect(reduced.threePoint).toBe(0);
  });

  it('lists only the fields that are actually cut', () => {
    const atCap = capRushApronReductions(CAP_RUSH_CAP_LINE_DOLLARS);
    expect(atCap).toEqual([]);
    const atHardLimit = capRushApronReductions(CAP_RUSH_HARD_LIMIT_DOLLARS);
    expect(atHardLimit).toHaveLength(12);
    expect(atHardLimit.find((entry) => entry.field === 'passing')?.reduction).toBe(4);
  });

  it('previews the first/second boundary and the hard limit without mutating the original', () => {
    const profile = {
      ratings: { ...SIMULATION_RATINGS },
      tendencies: { ...SIMULATION_TENDENCIES },
    };
    const preview = capRushApronPreview(profile);
    expect(preview.firstApron.passing).toBe(SIMULATION_RATINGS.passing - 2);
    expect(preview.secondApron.passing).toBe(SIMULATION_RATINGS.passing - 4);
    expect(profile.ratings.passing).toBe(SIMULATION_RATINGS.passing);
  });
});

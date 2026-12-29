import { describe, expect, it } from 'bun:test';
import { SIMULATION_RATINGS } from '@hoop-rush/data-contracts';
import {
  effectiveRatings,
  payrollStatusFor,
  playerSalaryDollars,
  playerSalaryThousands,
} from './salary.ts';

describe('shared salary curve', () => {
  it('prices the top of the range at the top anchor and applies the era adjustment', () => {
    expect(playerSalaryThousands(100)).toBe(playerSalaryThousands(99));
    expect(playerSalaryDollars(85, '1960-61')).toBeLessThan(playerSalaryDollars(85, '2010-11'));
    expect(() => playerSalaryThousands(39)).toThrow();
  });
});

describe('shared payroll status', () => {
  const thresholds = {
    capLineDollars: 140_000_000,
    firstApronDollars: 157_000_000,
    hardLimitDollars: 178_000_000,
  };

  it('maps payroll onto the apron bands from the supplied thresholds', () => {
    expect(payrollStatusFor(thresholds.capLineDollars, thresholds)).toBe('under-cap');
    expect(payrollStatusFor(thresholds.capLineDollars + 1, thresholds)).toBe('first-apron');
    expect(payrollStatusFor(thresholds.firstApronDollars, thresholds)).toBe('first-apron');
    expect(payrollStatusFor(thresholds.hardLimitDollars, thresholds)).toBe('second-apron');
    expect(payrollStatusFor(thresholds.hardLimitDollars + 1, thresholds)).toBe('illegal');
  });

  it('rejects fractional and negative payrolls', () => {
    expect(() => payrollStatusFor(-1, thresholds)).toThrow();
    expect(() => payrollStatusFor(1.5, thresholds)).toThrow();
  });
});

describe('shared apron ratings', () => {
  const money = { capLineDollars: 140_000_000, hardLimitDollars: 178_000_000 };

  it('leaves ratings untouched at the cap line and cuts them at the hard limit', () => {
    expect(effectiveRatings(SIMULATION_RATINGS, money.capLineDollars, money)).toEqual(
      SIMULATION_RATINGS,
    );
    const reduced = effectiveRatings(SIMULATION_RATINGS, money.hardLimitDollars, money);
    expect(reduced.passing).toBe(SIMULATION_RATINGS.passing - 4);
    expect(reduced.ballHandling).toBe(SIMULATION_RATINGS.ballHandling - 3);
  });
});

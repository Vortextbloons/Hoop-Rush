import type {
  CapRushPayrollStatus,
  CapRushPlayerProfile,
  SimulationRatings,
} from '@hoop-rush/data-contracts';
import {
  CAP_RUSH_CAP_LINE_DOLLARS,
  CAP_RUSH_FIRST_APRON_DOLLARS,
  CAP_RUSH_HARD_LIMIT_DOLLARS,
} from '@hoop-rush/data-contracts';
import {
  apronPreview,
  apronProgress,
  apronReductions,
  effectiveRatings,
  payrollStatusFor,
  type ApronMoney,
  type ApronPreview,
  type ApronReduction,
} from '../shared/salary.ts';

export {
  playerSalaryDollars as capRushSalaryDollars,
  playerSalaryThousands as capRushSalaryThousands,
} from '../shared/salary.ts';

export type CapRushApronMoney = ApronMoney;
export type CapRushApronPreview = ApronPreview;
export type CapRushApronReduction = ApronReduction;

export const CAP_RUSH_APRON_MONEY: CapRushApronMoney = {
  capLineDollars: CAP_RUSH_CAP_LINE_DOLLARS,
  hardLimitDollars: CAP_RUSH_HARD_LIMIT_DOLLARS,
};

export function capRushPayrollStatus(payrollDollars: number): CapRushPayrollStatus {
  return payrollStatusFor(payrollDollars, {
    capLineDollars: CAP_RUSH_CAP_LINE_DOLLARS,
    firstApronDollars: CAP_RUSH_FIRST_APRON_DOLLARS,
    hardLimitDollars: CAP_RUSH_HARD_LIMIT_DOLLARS,
  });
}

export function capRushApronProgress(
  payrollDollars: number,
  money: CapRushApronMoney = CAP_RUSH_APRON_MONEY,
): number {
  return apronProgress(payrollDollars, money);
}

export function capRushEffectiveRatings(
  ratings: SimulationRatings,
  payrollDollars: number,
  money: CapRushApronMoney = CAP_RUSH_APRON_MONEY,
): SimulationRatings {
  return effectiveRatings(ratings, payrollDollars, money);
}

export function capRushApronReductions(
  payrollDollars: number,
  money: CapRushApronMoney = CAP_RUSH_APRON_MONEY,
): readonly CapRushApronReduction[] {
  return apronReductions(payrollDollars, money);
}

/** First-apron preview at the first/second boundary, second-apron preview at the hard limit. */
export function capRushApronPreview(profile: CapRushPlayerProfile): CapRushApronPreview {
  return apronPreview(profile);
}

import type { CapRushPayrollStatus, SimulationRatings } from '@hoop-rush/data-contracts';
import {
  CAP_RUSH_MAX_OVERALL,
  CAP_RUSH_MIN_OVERALL,
  CAP_RUSH_SALARY_ANCHORS,
} from '@hoop-rush/data-contracts';

type RatingField = keyof SimulationRatings;

const APRON_MAX_REDUCTIONS: Partial<Record<RatingField, number>> = {
  passing: 4,
  ballHandling: 3,
  offensiveIq: 4,
  defensiveIq: 4,
  perimeterDefense: 3,
  interiorDefense: 3,
  threePoint: 2,
  midrange: 2,
  insideScoring: 2,
  closeShot: 2,
  offensiveRebound: 1,
  defensiveRebound: 1,
};

export interface ApronMoney {
  readonly capLineDollars: number;
  readonly hardLimitDollars: number;
}

export interface PayrollThresholds {
  readonly capLineDollars: number;
  readonly firstApronDollars: number;
  readonly hardLimitDollars: number;
}

function roundHalfUp(numerator: number, denominator: number): number {
  const whole = Math.floor(numerator / denominator);
  const remainder = numerator - whole * denominator;
  return remainder * 2 >= denominator ? whole + 1 : whole;
}

export function playerSalaryThousands(overall: number): number {
  if (
    !Number.isInteger(overall) ||
    overall < CAP_RUSH_MIN_OVERALL ||
    overall > CAP_RUSH_MAX_OVERALL
  ) {
    throw new Error(
      `salary requires an integer overall in ${String(CAP_RUSH_MIN_OVERALL)}..${String(CAP_RUSH_MAX_OVERALL)} (got ${String(overall)})`,
    );
  }
  for (let index = 1; index < CAP_RUSH_SALARY_ANCHORS.length; index += 1) {
    const low = CAP_RUSH_SALARY_ANCHORS[index - 1];
    const high = CAP_RUSH_SALARY_ANCHORS[index];
    if (low === undefined || high === undefined) break;
    if (overall > high.overall) continue;
    const steps = overall - low.overall;
    const span = high.overall - low.overall;
    const rise = high.thousands - low.thousands;
    return low.thousands + roundHalfUp(steps * rise, span);
  }
  const last = CAP_RUSH_SALARY_ANCHORS[CAP_RUSH_SALARY_ANCHORS.length - 1];
  if (last === undefined) throw new Error('salary curve has no anchors');
  return last.thousands;
}

export function playerSalaryDollars(overall: number, seasonKey: string): number {
  const year = Number(seasonKey.slice(0, 4));
  const eraPercent =
    year >= 1960 && year < 1970
      ? 70
      : year >= 1970 && year < 1980
        ? 85
        : year >= 1980 && year < 1990
          ? 90
          : year >= 1990 && year < 2000
            ? 95
            : year >= 2000 && year < 2010
              ? 97
              : 100;
  return roundHalfUp(playerSalaryThousands(overall) * 115 * eraPercent, 10_000) * 1_000;
}

export function payrollStatusFor(
  payrollDollars: number,
  thresholds: PayrollThresholds,
): CapRushPayrollStatus {
  if (!Number.isInteger(payrollDollars) || payrollDollars < 0) {
    throw new Error(
      `payroll must be a nonnegative integer dollar amount (got ${String(payrollDollars)})`,
    );
  }
  if (payrollDollars <= thresholds.capLineDollars) return 'under-cap';
  if (payrollDollars <= thresholds.firstApronDollars) return 'first-apron';
  if (payrollDollars <= thresholds.hardLimitDollars) return 'second-apron';
  return 'illegal';
}

function roundHalfUpValue(value: number): number {
  return Math.floor(value + 0.5);
}

export function apronProgress(payrollDollars: number, money: ApronMoney): number {
  if (!Number.isInteger(payrollDollars) || payrollDollars < 0) {
    throw new Error(
      `apron progress requires a nonnegative integer dollar payroll (got ${String(payrollDollars)})`,
    );
  }
  const span = money.hardLimitDollars - money.capLineDollars;
  if (span <= 0) {
    throw new Error('apron money requires a hard limit above the cap line');
  }
  return Math.min(1, Math.max(0, (payrollDollars - money.capLineDollars) / span));
}

function apronReductionsAtProgress(progress: number): Partial<Record<RatingField, number>> {
  const table: Partial<Record<RatingField, number>> = {};
  for (const field of Object.keys(APRON_MAX_REDUCTIONS) as RatingField[]) {
    table[field] = roundHalfUpValue(progress * (APRON_MAX_REDUCTIONS[field] ?? 0));
  }
  return table;
}

function reducedRatings(
  ratings: SimulationRatings,
  reductions: Partial<Record<RatingField, number>>,
): SimulationRatings {
  const next = { ...ratings };
  for (const key of Object.keys(reductions) as RatingField[]) {
    const reduction = reductions[key];
    if (reduction === undefined) continue;
    next[key] = Math.max(0, next[key] - reduction);
  }
  return next;
}

export function effectiveRatings(
  ratings: SimulationRatings,
  payrollDollars: number,
  money: ApronMoney,
): SimulationRatings {
  return reducedRatings(ratings, apronReductionsAtProgress(apronProgress(payrollDollars, money)));
}

export interface ApronPreview {
  readonly firstApron: SimulationRatings;
  readonly secondApron: SimulationRatings;
}

export interface ApronReduction {
  readonly field: RatingField;
  readonly reduction: number;
}

export function apronReductions(
  payrollDollars: number,
  money: ApronMoney,
): readonly ApronReduction[] {
  const table = apronReductionsAtProgress(apronProgress(payrollDollars, money));
  return (Object.keys(table) as RatingField[])
    .map((field) => ({ field, reduction: table[field] ?? 0 }))
    .filter((entry) => entry.reduction > 0);
}

/** First-apron preview at the first/second boundary, second-apron preview at the hard limit. */
export function apronPreview(profile: { readonly ratings: SimulationRatings }): ApronPreview {
  return {
    firstApron: reducedRatings(profile.ratings, apronReductionsAtProgress(0.5)),
    secondApron: reducedRatings(profile.ratings, apronReductionsAtProgress(1)),
  };
}

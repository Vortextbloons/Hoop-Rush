import type {
  OffseasonContractType,
  OffseasonHardCap,
  OffseasonPayrollTier,
} from '@hoop-rush/data-contracts';
import { OFFSEASON_CAP_BASE_SEASON_YEAR } from '@hoop-rush/data-contracts';
import { assertSeasonYear, offseasonCapRulesFor, offseasonPayrollTierFor } from './cap-rules.ts';

export interface OffseasonLuxuryTaxBracket {
  readonly label: string;
  readonly fromOverTaxDollars: number;
  readonly toOverTaxDollars: number | null;
  readonly taxableDollars: number;
  readonly rate: number;
  readonly taxDollars: number;
}

export interface OffseasonLuxuryTaxResult {
  readonly taxLineDollars: number;
  readonly taxablePayrollDollars: number;
  readonly overTaxDollars: number;
  readonly billDollars: number;
  readonly repeater: boolean;
  readonly brackets: readonly OffseasonLuxuryTaxBracket[];
}

const LUXURY_TAX_STEP_DOLLARS = 5_000_000;
const LUXURY_TAX_FIRST_RATES = [1.5, 1.75, 2.5, 3.25] as const;
const LUXURY_TAX_TOP_RATE = 4.25;
const LUXURY_TAX_REPEATER_ADDON = 1;

function luxuryTaxRateForStep(step: number, repeater: boolean): number {
  const base =
    step < LUXURY_TAX_FIRST_RATES.length
      ? (LUXURY_TAX_FIRST_RATES[step] ?? LUXURY_TAX_TOP_RATE)
      : LUXURY_TAX_TOP_RATE + (step - LUXURY_TAX_FIRST_RATES.length) * 0.5;
  return base + (repeater ? LUXURY_TAX_REPEATER_ADDON : 0);
}

function luxuryTaxBracketLabel(step: number): string {
  const fromMillions = (step * LUXURY_TAX_STEP_DOLLARS) / 1_000_000;
  const toMillions = fromMillions + LUXURY_TAX_STEP_DOLLARS / 1_000_000;
  if (step >= LUXURY_TAX_FIRST_RATES.length) return `$${String(fromMillions)}M+ over tax`;
  return `$${String(fromMillions)}M-$${String(toMillions)}M over tax`;
}

export function offseasonLuxuryTaxFor(
  payrollDollars: number,
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  options: { readonly repeater?: boolean } = {},
): OffseasonLuxuryTaxResult {
  if (!Number.isInteger(payrollDollars) || payrollDollars < 0) {
    throw new Error(
      `offseason payroll must be a nonnegative integer dollar amount (got ${String(payrollDollars)})`,
    );
  }
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  const overTaxDollars = Math.max(0, payrollDollars - rules.taxLineDollars);
  const repeater = options.repeater === true;
  const brackets: OffseasonLuxuryTaxBracket[] = [];
  let remaining = overTaxDollars;
  let step = 0;
  let billDollars = 0;
  while (remaining > 0) {
    const taxableDollars = Math.min(LUXURY_TAX_STEP_DOLLARS, remaining);
    const rate = luxuryTaxRateForStep(step, repeater);
    const taxDollars = Math.round(taxableDollars * rate);
    const from = step * LUXURY_TAX_STEP_DOLLARS;
    const isTop = step >= LUXURY_TAX_FIRST_RATES.length;
    brackets.push({
      label: luxuryTaxBracketLabel(step),
      fromOverTaxDollars: from,
      toOverTaxDollars: isTop ? null : from + LUXURY_TAX_STEP_DOLLARS,
      taxableDollars,
      rate,
      taxDollars,
    });
    billDollars += taxDollars;
    remaining -= taxableDollars;
    step += 1;
  }
  return {
    taxLineDollars: rules.taxLineDollars,
    taxablePayrollDollars: payrollDollars,
    overTaxDollars,
    billDollars,
    repeater,
    brackets,
  };
}

export interface OffseasonApronPenalty {
  readonly hardCappedAt: OffseasonHardCap;
  readonly blockedContractTypes: readonly OffseasonContractType[];
  readonly tradeAggregationBlocked: boolean;
  readonly draftPickPenalty: 'none' | 'frozen-first-rounder';
  readonly draftPickPenaltyYear: number | null;
  readonly description: string;
}

export function offseasonApronPenaltyFor(
  tier: OffseasonPayrollTier,
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): OffseasonApronPenalty {
  assertSeasonYear(seasonYear);
  if (tier === 'above-second-apron') {
    return {
      hardCappedAt: 'second-apron',
      blockedContractTypes: [
        'cap-space',
        'room-exception',
        'full-mle',
        'taxpayer-mle',
        'rookie-scale',
      ],
      tradeAggregationBlocked: true,
      draftPickPenalty: 'frozen-first-rounder',
      draftPickPenaltyYear: seasonYear + 1,
      description: `Hard-capped at the second apron: no MLEs, no salary aggregation in trades, and the ${String(seasonYear + 1)} first-round pick is frozen to the end of round one.`,
    };
  }
  if (tier === 'between-aprons') {
    return {
      hardCappedAt: 'first-apron',
      blockedContractTypes: ['cap-space', 'room-exception', 'full-mle'],
      tradeAggregationBlocked: false,
      draftPickPenalty: 'none',
      draftPickPenaltyYear: null,
      description:
        'Hard-capped at the first apron: no Full MLE or Room Exception, and incoming salary must match dollar-for-dollar in trades.',
    };
  }
  return {
    hardCappedAt: 'none',
    blockedContractTypes: [],
    tradeAggregationBlocked: false,
    draftPickPenalty: 'none',
    draftPickPenaltyYear: null,
    description: 'No apron hard cap or draft-pick penalty.',
  };
}

export function offseasonApronPenaltyForPayroll(
  payrollDollars: number,
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): OffseasonApronPenalty {
  return offseasonApronPenaltyFor(
    offseasonPayrollTierFor(payrollDollars, seasonYear, baseSeasonYear),
    seasonYear,
  );
}

import type { OffseasonContractOption, OffseasonContractType, OffseasonHardCap, OffseasonPayrollTier } from '@hoop-rush/data-contracts';
import {
  OFFSEASON_BIRD_MAX_CONTRACT_YEARS,
  OFFSEASON_BIRD_MAX_RAISE_PERCENT,
  OFFSEASON_CAP_BASE_SEASON_YEAR,
  OFFSEASON_CAP_GROWTH_RATE,
  OFFSEASON_CAP_LINE_DOLLARS,
  OFFSEASON_FIRST_APRON_DOLLARS,
  OFFSEASON_FULL_MLE_DOLLARS,
  OFFSEASON_MAX_CONTRACT_YEARS,
  OFFSEASON_NON_BIRD_MAX_RAISE_PERCENT,
  OFFSEASON_ROOKIE_SCALE_MAX_DOLLARS,
  OFFSEASON_ROOM_EXCEPTION_DOLLARS,
  OFFSEASON_SECOND_APRON_DOLLARS,
  OFFSEASON_TAX_LINE_DOLLARS,
  OFFSEASON_TAXPAYER_MLE_DOLLARS,
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  offseasonContractGuaranteedDollarsFor,
  offseasonContractTotalDollarsFor,
  offseasonContractYearlySalariesFor,
} from '@hoop-rush/data-contracts';
import { fairSalaryDollarsFor } from '../trade/valuation.ts';

export const OFFSEASON_CONTRACT_TYPE_LABELS: Readonly<Record<OffseasonContractType, string>> = {
  'cap-space': 'Cap Space',
  'bird-rights': 'Bird Rights',
  'room-exception': 'Room Exception',
  'full-mle': 'Full MLE',
  'taxpayer-mle': 'Taxpayer MLE',
  'veteran-minimum': 'Veteran Minimum',
  'rookie-scale': 'Rookie Scale',
};
export const OFFSEASON_HARD_CAP_LABELS: Readonly<Record<OffseasonHardCap, string>> = {
  none: 'No hard cap',
  'first-apron': 'Hard-capped at 1st apron',
  'second-apron': 'Hard-capped at 2nd apron',
};

export const OFFSEASON_ONE_TIME_TOOLS: readonly OffseasonContractType[] = ['room-exception', 'full-mle', 'taxpayer-mle'];

export const OFFSEASON_NO_TRADE_CLAUSE_MIN_SERVICE_YEARS = 8;

export function formatOffseasonMoneyCompact(dollars: number): string {
  const rounded = Math.round(dollars);
  const sign = rounded < 0 ? '-' : '';
  const millions = Math.abs(rounded) / 1_000_000;
  if (millions >= 100) return `${sign}$${millions.toFixed(1)}M`;
  return `${sign}$${millions.toFixed(1)}M`;
}

export function roundToHundredThousands(value: number): number {
  return Math.round(value / 100_000) * 100_000;
}

export function clampDollars(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function assertSeasonYear(seasonYear: number, label = 'season year'): void {
  if (!Number.isInteger(seasonYear) || seasonYear < 1900 || seasonYear > 2100) {
    throw new Error(`${label} must be four-digit (got ${String(seasonYear)})`);
  }
}

export interface OffseasonCapRules {
  readonly seasonYear: number;
  readonly baseSeasonYear: number;
  readonly growthFactor: number;
  readonly salaryCapDollars: number;
  readonly taxLineDollars: number;
  readonly firstApronDollars: number;
  readonly secondApronDollars: number;
  readonly maxSalaryDollars: number;
  readonly maxSalaryTiers: { readonly zeroToSix: number; readonly sevenToNine: number; readonly tenPlus: number };
  readonly fullMleDollars: number;
  readonly taxpayerMleDollars: number;
  readonly roomExceptionDollars: number;
  readonly veteranMinimumDollars: number;
  readonly rookieScaleMaxDollars: number;
  readonly nonBirdMaxYears: number;
  readonly birdMaxYears: number;
  readonly nonBirdMaxRaisePercent: number;
  readonly birdMaxRaisePercent: number;
}

/**
 * Modern cap rules grow deterministically from the run's opening season so
 * historical scenarios keep their normalized $125M opening cap while every
 * later season gets a larger cap, tax line, apron and max scale.
 */
export function offseasonCapRulesFor(
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): OffseasonCapRules {
  assertSeasonYear(seasonYear);
  assertSeasonYear(baseSeasonYear, 'base season year');
  const growthFactor = Math.pow(1 + OFFSEASON_CAP_GROWTH_RATE, seasonYear - baseSeasonYear);
  const salaryCapDollars = roundToHundredThousands(OFFSEASON_CAP_LINE_DOLLARS * growthFactor);
  const taxRatio = OFFSEASON_TAX_LINE_DOLLARS / OFFSEASON_CAP_LINE_DOLLARS;
  const firstApronRatio = OFFSEASON_FIRST_APRON_DOLLARS / OFFSEASON_CAP_LINE_DOLLARS;
  const secondApronRatio = OFFSEASON_SECOND_APRON_DOLLARS / OFFSEASON_CAP_LINE_DOLLARS;
  const taxLineDollars = roundToHundredThousands(salaryCapDollars * taxRatio);
  const firstApronDollars = roundToHundredThousands(salaryCapDollars * firstApronRatio);
  const secondApronDollars = roundToHundredThousands(salaryCapDollars * secondApronRatio);
  const maxSalaryTiers = {
    zeroToSix: Math.round(salaryCapDollars * 0.25),
    sevenToNine: Math.round(salaryCapDollars * 0.3),
    tenPlus: Math.round(salaryCapDollars * 0.35),
  };
  return {
    seasonYear,
    baseSeasonYear,
    growthFactor,
    salaryCapDollars,
    taxLineDollars,
    firstApronDollars,
    secondApronDollars,
    maxSalaryDollars: maxSalaryTiers.tenPlus,
    maxSalaryTiers,
    fullMleDollars: roundToHundredThousands(OFFSEASON_FULL_MLE_DOLLARS * growthFactor),
    taxpayerMleDollars: roundToHundredThousands(OFFSEASON_TAXPAYER_MLE_DOLLARS * growthFactor),
    roomExceptionDollars: roundToHundredThousands(OFFSEASON_ROOM_EXCEPTION_DOLLARS * growthFactor),
    veteranMinimumDollars: roundToHundredThousands(OFFSEASON_VETERAN_MINIMUM_DOLLARS * growthFactor),
    rookieScaleMaxDollars: roundToHundredThousands(OFFSEASON_ROOKIE_SCALE_MAX_DOLLARS * growthFactor),
    nonBirdMaxYears: OFFSEASON_MAX_CONTRACT_YEARS,
    birdMaxYears: OFFSEASON_BIRD_MAX_CONTRACT_YEARS,
    nonBirdMaxRaisePercent: OFFSEASON_NON_BIRD_MAX_RAISE_PERCENT,
    birdMaxRaisePercent: OFFSEASON_BIRD_MAX_RAISE_PERCENT,
  };
}

/**
 * Era backtrack scale for salary pricing. Older catalogs carry fewer,
 * shallower rotations, so their opening payrolls land at 0.65-0.95x the
 * normalized cap instead of the real ~1.1-1.25x band modern seasons
 * hit. This smooth per-era multiplier (applied on top of the 6% scaling
 * growth relative to a run's opening season) brings every era's opening
 * market into the same real band; it is 1.0 from 2020 onward.
 */
const OFFSEASON_ERA_SALARY_SCALE_ANCHORS = [
  { year: 1960, scale: 1.32 },
  { year: 1970, scale: 1.35 },
  { year: 1980, scale: 1.3 },
  { year: 1990, scale: 1.24 },
  { year: 2000, scale: 1.18 },
  { year: 2010, scale: 1.06 },
  { year: 2020, scale: 1.0 },
] as const;

export function offseasonEraSalaryScaleForYear(seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR): number {
  assertSeasonYear(seasonYear);
  const anchors = OFFSEASON_ERA_SALARY_SCALE_ANCHORS;
  const first = anchors[0]!;
  const last = anchors[anchors.length - 1]!;
  if (seasonYear <= first.year) return first.scale;
  if (seasonYear >= last.year) return last.scale;
  const upper = anchors.find((anchor) => anchor.year >= seasonYear) ?? last;
  let lower: (typeof anchors)[number] = first;
  for (const anchor of anchors) {
    if (anchor.year < seasonYear) lower = anchor;
  }
  const span = Math.max(1, upper.year - lower.year);
  return lower.scale + ((upper.scale - lower.scale) * (seasonYear - lower.year)) / span;
}

export function offseasonPayrollTierFor(
  payrollDollars: number,
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): OffseasonPayrollTier {
  if (!Number.isInteger(payrollDollars) || payrollDollars < 0) {
    throw new Error(`offseason payroll must be a nonnegative integer dollar amount (got ${String(payrollDollars)})`);
  }
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  if (payrollDollars <= rules.salaryCapDollars) return 'under-cap';
  if (payrollDollars <= rules.firstApronDollars) return 'over-cap-below-first-apron';
  if (payrollDollars <= rules.secondApronDollars) return 'between-aprons';
  return 'above-second-apron';
}

export function hardCapForOffseasonTier(tier: OffseasonPayrollTier): OffseasonHardCap {
  if (tier === 'between-aprons') return 'first-apron';
  if (tier === 'above-second-apron') return 'second-apron';
  return 'none';
}

export type OffseasonMaxSalaryTier = '25-percent' | '30-percent' | '35-percent';

export const OFFSEASON_MAX_SALARY_TIER_LABELS: Readonly<Record<OffseasonMaxSalaryTier, string>> = {
  '25-percent': '25% max (0-6 years)',
  '30-percent': '30% max (7-9 years)',
  '35-percent': '35% max (10+ years)',
};

export function maxSalaryTierForServiceYears(yearsOfService: number): OffseasonMaxSalaryTier {
  const service = Math.max(0, Math.round(yearsOfService));
  if (service <= 6) return '25-percent';
  if (service <= 9) return '30-percent';
  return '35-percent';
}

export function maxSalaryPercentForServiceYears(yearsOfService: number): number {
  const tier = maxSalaryTierForServiceYears(yearsOfService);
  if (tier === '25-percent') return 0.25;
  if (tier === '30-percent') return 0.3;
  return 0.35;
}

export interface OffseasonServicePlayerInfo {
  readonly age: number;
  readonly draftYear?: number | null;
  readonly yearsOfService?: number;
}

/** Prefer explicit league service, then draft year, then a deterministic age curve. */
export function yearsOfServiceForPlayer(player: OffseasonServicePlayerInfo, seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR): number {
  if (player.yearsOfService !== undefined && Number.isFinite(player.yearsOfService)) {
    return Math.max(0, Math.min(30, Math.round(player.yearsOfService)));
  }
  if (player.draftYear !== undefined && player.draftYear !== null) {
    return Math.max(0, Math.min(30, Math.round(seasonYear - player.draftYear)));
  }
  return Math.max(0, Math.min(30, Math.round(player.age) - 19));
}

export function maxSalaryDollarsFor(
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  yearsOfService?: number,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): number {
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  if (yearsOfService === undefined) return rules.maxSalaryDollars;
  return Math.round(rules.salaryCapDollars * maxSalaryPercentForServiceYears(yearsOfService));
}

export function maxSalaryDollarsForServiceYears(
  seasonYear: number,
  yearsOfService: number,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): number {
  return maxSalaryDollarsFor(seasonYear, yearsOfService, baseSeasonYear);
}

export function maxSalaryDollarsForPlayer(
  player: OffseasonServicePlayerInfo,
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): number {
  return maxSalaryDollarsForServiceYears(seasonYear, yearsOfServiceForPlayer(player, seasonYear), baseSeasonYear);
}

function rookieScaleBaseDollarsForPick(pickNumber: number): number {
  if (!Number.isInteger(pickNumber) || pickNumber < 1 || pickNumber > 60) {
    throw new Error(`rookie scale pick must be 1..60 (got ${String(pickNumber)})`);
  }
  if (pickNumber <= 14) {
    return roundToHundredThousands(9_000_000 - ((pickNumber - 1) / 13) * 5_000_000);
  }
  if (pickNumber <= 30) {
    return roundToHundredThousands(3_900_000 - ((pickNumber - 15) / 15) * 1_400_000);
  }
  return roundToHundredThousands(2_500_000 - ((pickNumber - 31) / 29) * 700_000);
}

/** Rookie scale first-year salary by draft pick (1-60), grown with the cap. */
export function rookieScaleDollarsForPick(
  pickNumber: number,
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): number {
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  return roundToHundredThousands(
    rookieScaleBaseDollarsForPick(pickNumber) * rules.growthFactor * offseasonEraSalaryScaleForYear(seasonYear),
  );
}

/**
 * Legacy overall-based scale (used by undrafted/unsigned rookies and old
 * saves). Pass a draft pick to price a drafted rookie on the pick scale.
 */
export function rookieScaleDollarsFor(
  overall: number,
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  pickNumber?: number | null,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): number {
  if (pickNumber !== undefined && pickNumber !== null) {
    return rookieScaleDollarsForPick(pickNumber, seasonYear, baseSeasonYear);
  }
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  // Base-season anchors scale with the cap growth factor (scaling cap)
  // and the era backtrack scale for older seasons.
  const fair = fairSalaryDollarsFor(overall, seasonYear) * rules.growthFactor * offseasonEraSalaryScaleForYear(seasonYear);
  return roundToHundredThousands(Math.max(1_500_000, Math.min(rules.rookieScaleMaxDollars, fair * 0.45)));
}

export function maxContractYearsForContractType(type: OffseasonContractType): number {
  return type === 'bird-rights' ? OFFSEASON_BIRD_MAX_CONTRACT_YEARS : OFFSEASON_MAX_CONTRACT_YEARS;
}

export function maxRaisePercentForContractType(type: OffseasonContractType): number {
  return type === 'bird-rights' ? OFFSEASON_BIRD_MAX_RAISE_PERCENT : OFFSEASON_NON_BIRD_MAX_RAISE_PERCENT;
}

export function contractYearlySalariesFor(firstYearSalaryDollars: number, years: number, raisePercent = 0): number[] {
  return offseasonContractYearlySalariesFor(firstYearSalaryDollars, years, raisePercent);
}

export function contractTotalDollarsFor(firstYearSalaryDollars: number, years: number, raisePercent = 0): number {
  return offseasonContractTotalDollarsFor(firstYearSalaryDollars, years, raisePercent);
}

export function contractGuaranteedDollarsFor(
  firstYearSalaryDollars: number,
  years: number,
  option: OffseasonContractOption,
  raisePercent = 0,
): number {
  return offseasonContractGuaranteedDollarsFor(firstYearSalaryDollars, years, option, raisePercent);
}
/** Current-and-future salary schedule for a stored Hot Seat/Trade contract. */
export function contractSalaryScheduleDollars(contract: {
  readonly salaryDollars: number;
  readonly yearsRemaining: number;
  readonly salaryScheduleDollars?: readonly number[];
}): number[] {
  const years = Math.max(1, Math.min(5, Math.round(contract.yearsRemaining)));
  const stored = contract.salaryScheduleDollars;
  if (stored !== undefined && stored.length > 0) {
    const schedule = stored.slice(0, years).map((value) => Math.max(0, Math.round(value)));
    while (schedule.length < years) {
      schedule.push(schedule[schedule.length - 1] ?? contract.salaryDollars);
    }
    return schedule;
  }
  return Array.from({ length: years }, () => contract.salaryDollars);
}

export interface NoTradeClauseEligibilityInput {
  readonly yearsOfService?: number;
  readonly age?: number;
  readonly draftYear?: number | null;
  readonly birdRights?: boolean;
  readonly incumbentTeamId?: string | null;
  readonly teamId?: string;
  readonly contractType?: OffseasonContractType;
  readonly seasonYear?: number;
}

/** A no-trade clause belongs to long-tenured Bird-rights veterans. */
export function isNoTradeClauseEligible(input: NoTradeClauseEligibilityInput): boolean {
  const service =
    input.yearsOfService !== undefined
      ? input.yearsOfService
      : input.age !== undefined
        ? yearsOfServiceForPlayer(
            { age: input.age, ...(input.draftYear === undefined ? {} : { draftYear: input.draftYear }) },
            input.seasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR,
          )
        : 0;
  if (service < OFFSEASON_NO_TRADE_CLAUSE_MIN_SERVICE_YEARS) return false;
  if (input.birdRights === false) return false;
  if (input.incumbentTeamId !== undefined && input.teamId !== undefined && input.incumbentTeamId !== input.teamId) {
    return false;
  }
  if (input.contractType !== undefined && input.contractType !== 'bird-rights') return false;
  return true;
}

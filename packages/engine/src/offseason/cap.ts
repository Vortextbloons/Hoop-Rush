import type {
  OffseasonCapSheet,
  OffseasonContractOffer,
  OffseasonContractOption,
  OffseasonContractType,
  OffseasonHardCap,
  OffseasonPayrollTier,
  OffseasonSigningTool,
} from '@hoop-rush/data-contracts';
import {
  OFFSEASON_BIRD_MAX_CONTRACT_YEARS,
  OFFSEASON_BIRD_MAX_RAISE_PERCENT,
  OFFSEASON_CAP_BASE_SEASON_YEAR,
  OFFSEASON_CAP_GROWTH_RATE,
  OFFSEASON_CAP_LINE_DOLLARS,
  OFFSEASON_FIRST_APRON_DOLLARS,
  OFFSEASON_FULL_MLE_DOLLARS,
  OFFSEASON_FULL_MLE_MAX_YEARS,
  OFFSEASON_MAX_CONTRACT_YEARS,
  OFFSEASON_MAX_OFFER_YEARS,
  OFFSEASON_MAX_SALARY_DOLLARS,
  OFFSEASON_NON_BIRD_MAX_RAISE_PERCENT,
  OFFSEASON_ROOKIE_SCALE_MAX_AGE,
  OFFSEASON_ROOKIE_SCALE_MAX_DOLLARS,
  OFFSEASON_ROOKIE_SCALE_MAX_YEARS,
  OFFSEASON_ROOM_EXCEPTION_DOLLARS,
  OFFSEASON_ROOM_EXCEPTION_MAX_YEARS,
  OFFSEASON_SECOND_APRON_DOLLARS,
  OFFSEASON_TAX_LINE_DOLLARS,
  OFFSEASON_TAXPAYER_MLE_DOLLARS,
  OFFSEASON_TAXPAYER_MLE_MAX_YEARS,
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  OFFSEASON_VETERAN_MINIMUM_MAX_YEARS,
  offseasonCapSheetSchema,
  offseasonContractGuaranteedDollarsFor,
  offseasonContractGuaranteedYears,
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

export const OFFSEASON_PAYROLL_TIER_LABELS: Readonly<Record<OffseasonPayrollTier, string>> = {
  'under-cap': 'Under cap',
  'over-cap-below-first-apron': 'Over cap, below 1st apron',
  'between-aprons': 'Between 1st and 2nd apron',
  'above-second-apron': 'Above 2nd apron',
};

export const OFFSEASON_HARD_CAP_LABELS: Readonly<Record<OffseasonHardCap, string>> = {
  none: 'No hard cap',
  'first-apron': 'Hard-capped at 1st apron',
  'second-apron': 'Hard-capped at 2nd apron',
};

export const OFFSEASON_ONE_TIME_TOOLS: readonly OffseasonContractType[] = [
  'room-exception',
  'full-mle',
  'taxpayer-mle',
];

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

function assertSeasonYear(seasonYear: number, label = 'season year'): void {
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
  readonly maxSalaryTiers: {
    readonly zeroToSix: number;
    readonly sevenToNine: number;
    readonly tenPlus: number;
  };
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
    veteranMinimumDollars: roundToHundredThousands(
      OFFSEASON_VETERAN_MINIMUM_DOLLARS * growthFactor,
    ),
    rookieScaleMaxDollars: roundToHundredThousands(
      OFFSEASON_ROOKIE_SCALE_MAX_DOLLARS * growthFactor,
    ),
    nonBirdMaxYears: OFFSEASON_MAX_CONTRACT_YEARS,
    birdMaxYears: OFFSEASON_BIRD_MAX_CONTRACT_YEARS,
    nonBirdMaxRaisePercent: OFFSEASON_NON_BIRD_MAX_RAISE_PERCENT,
    birdMaxRaisePercent: OFFSEASON_BIRD_MAX_RAISE_PERCENT,
  };
}

export function offseasonPayrollTierFor(
  payrollDollars: number,
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): OffseasonPayrollTier {
  if (!Number.isInteger(payrollDollars) || payrollDollars < 0) {
    throw new Error(
      `offseason payroll must be a nonnegative integer dollar amount (got ${String(payrollDollars)})`,
    );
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

export const OFFSEASON_MAX_SALARY_TIER_LABELS: Readonly<
  Record<OffseasonMaxSalaryTier, string>
> = {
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
export function yearsOfServiceForPlayer(
  player: OffseasonServicePlayerInfo,
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): number {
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
  return maxSalaryDollarsForServiceYears(
    seasonYear,
    yearsOfServiceForPlayer(player, seasonYear),
    baseSeasonYear,
  );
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
  return roundToHundredThousands(rookieScaleBaseDollarsForPick(pickNumber) * rules.growthFactor);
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
  const fair = fairSalaryDollarsFor(overall, seasonYear);
  return roundToHundredThousands(
    Math.max(1_500_000, Math.min(rules.rookieScaleMaxDollars, fair * 0.45)),
  );
}

export function maxContractYearsForContractType(type: OffseasonContractType): number {
  return type === 'bird-rights' ? OFFSEASON_BIRD_MAX_CONTRACT_YEARS : OFFSEASON_MAX_CONTRACT_YEARS;
}

export function maxRaisePercentForContractType(type: OffseasonContractType): number {
  return type === 'bird-rights'
    ? OFFSEASON_BIRD_MAX_RAISE_PERCENT
    : OFFSEASON_NON_BIRD_MAX_RAISE_PERCENT;
}

export function contractYearlySalariesFor(
  firstYearSalaryDollars: number,
  years: number,
  raisePercent = 0,
): number[] {
  return offseasonContractYearlySalariesFor(firstYearSalaryDollars, years, raisePercent);
}

export function contractTotalDollarsFor(
  firstYearSalaryDollars: number,
  years: number,
  raisePercent = 0,
): number {
  return offseasonContractTotalDollarsFor(firstYearSalaryDollars, years, raisePercent);
}

export function contractGuaranteedDollarsFor(
  firstYearSalaryDollars: number,
  years: number,
  option: OffseasonContractOption,
  raisePercent = 0,
): number {
  return offseasonContractGuaranteedDollarsFor(
    firstYearSalaryDollars,
    years,
    option,
    raisePercent,
  );
}

export function offerGuaranteedYears(option: OffseasonContractOption, years: number): number {
  return offseasonContractGuaranteedYears(option, years);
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
            {
              age: input.age,
              ...(input.draftYear === undefined ? {} : { draftYear: input.draftYear }),
            },
            input.seasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR,
          )
        : 0;
  if (service < OFFSEASON_NO_TRADE_CLAUSE_MIN_SERVICE_YEARS) return false;
  if (input.birdRights === false) return false;
  if (
    input.incumbentTeamId !== undefined &&
    input.teamId !== undefined &&
    input.incumbentTeamId !== input.teamId
  ) {
    return false;
  }
  if (input.contractType !== undefined && input.contractType !== 'bird-rights') return false;
  return true;
}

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

export function isOneTimeOffseasonTool(tool: OffseasonContractType): boolean {
  return OFFSEASON_ONE_TIME_TOOLS.includes(tool);
}

function signingTool(
  tool: OffseasonContractType,
  available: boolean,
  maxSalaryDollars: number,
  maxYears: number,
  reason: string,
): OffseasonSigningTool {
  return {
    tool,
    available,
    maxSalaryDollars: Math.max(0, Math.round(maxSalaryDollars)),
    maxYears: Math.min(OFFSEASON_MAX_OFFER_YEARS, Math.max(1, maxYears)),
    maxRaisePercent: maxRaisePercentForContractType(tool),
    reason,
  };
}

export interface OffseasonSigningToolsInput {
  readonly tier: OffseasonPayrollTier;
  readonly capSpaceDollars: number;
  readonly usedTools?: readonly OffseasonContractType[];
  readonly hasBirdRightsFreeAgents: boolean;
  readonly seasonYear?: number;
  readonly baseSeasonYear?: number;
}

export function buildOffseasonSigningTools(
  input: OffseasonSigningToolsInput,
): OffseasonSigningTool[] {
  const rules = offseasonCapRulesFor(
    input.seasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR,
    input.baseSeasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR,
  );
  const used = new Set(input.usedTools ?? []);
  const underCap = input.tier === 'under-cap';
  const tools: OffseasonSigningTool[] = [];

  const capSpaceTool = signingTool(
    'cap-space',
    underCap && input.capSpaceDollars > 0,
    underCap ? input.capSpaceDollars : 0,
    rules.nonBirdMaxYears,
    underCap
      ? input.capSpaceDollars > 0
        ? `Under the cap with ${formatOffseasonMoneyCompact(input.capSpaceDollars)} in cap space.`
        : 'No cap space remaining.'
      : 'Only teams under the cap can sign with cap space.',
  );
  tools.push(capSpaceTool);

  const usedRoom = used.has('room-exception');
  tools.push(
    signingTool(
      'room-exception',
      underCap && !usedRoom,
      rules.roomExceptionDollars,
      OFFSEASON_ROOM_EXCEPTION_MAX_YEARS,
      !underCap
        ? 'Only teams under the cap have the Room Exception.'
        : usedRoom
          ? 'Room Exception already used this offseason.'
          : 'Under-cap Room Exception (up to 2 years).',
    ),
  );

  const usedFullMle = used.has('full-mle');
  tools.push(
    signingTool(
      'full-mle',
      input.tier === 'over-cap-below-first-apron' && !usedFullMle,
      rules.fullMleDollars,
      OFFSEASON_FULL_MLE_MAX_YEARS,
      input.tier === 'under-cap'
        ? 'Under the cap: use cap space or the Room Exception.'
        : input.tier === 'between-aprons'
          ? 'Buyout and Full MLE tools are blocked above the first apron; Taxpayer MLE only.'
          : input.tier === 'above-second-apron'
            ? 'Blocked above the second apron: no MLE is available.'
            : usedFullMle
              ? 'Full MLE already used this offseason.'
              : 'Over cap, below the first apron: Full Non-Taxpayer MLE (up to 4 years).',
    ),
  );

  const usedTaxpayerMle = used.has('taxpayer-mle');
  tools.push(
    signingTool(
      'taxpayer-mle',
      input.tier === 'between-aprons' && !usedTaxpayerMle,
      rules.taxpayerMleDollars,
      OFFSEASON_TAXPAYER_MLE_MAX_YEARS,
      input.tier === 'above-second-apron'
        ? 'Blocked above the second apron: no MLE is available.'
        : input.tier === 'under-cap'
          ? 'Only teams between the first and second aprons have the Taxpayer MLE.'
          : input.tier === 'over-cap-below-first-apron'
            ? 'Below the first apron: use the Full MLE instead.'
            : usedTaxpayerMle
              ? 'Taxpayer MLE already used this offseason.'
              : 'Between the aprons: Taxpayer MLE (up to 2 years).',
    ),
  );

  tools.push(
    signingTool(
      'veteran-minimum',
      true,
      rules.veteranMinimumDollars,
      OFFSEASON_VETERAN_MINIMUM_MAX_YEARS,
      'Available to every team (up to 2 years).',
    ),
  );

  tools.push(
    signingTool(
      'bird-rights',
      input.hasBirdRightsFreeAgents,
      rules.maxSalaryDollars,
      rules.birdMaxYears,
      input.hasBirdRightsFreeAgents
        ? 'Re-sign your own Bird Rights free agents above the cap (up to 5 years).'
        : 'No Bird Rights free agents to re-sign.',
    ),
  );

  tools.push(
    signingTool(
      'rookie-scale',
      underCap && input.capSpaceDollars > 0,
      underCap
        ? Math.min(rules.rookieScaleMaxDollars, input.capSpaceDollars)
        : rules.rookieScaleMaxDollars,
      OFFSEASON_ROOKIE_SCALE_MAX_YEARS,
      underCap
        ? input.capSpaceDollars > 0
          ? `Under-cap Rookie Scale deal (age ${String(OFFSEASON_ROOKIE_SCALE_MAX_AGE)} or younger, up to 4 years).`
          : 'No cap space remaining for a Rookie Scale deal.'
        : 'Only teams under the cap with cap space can sign Rookie Scale deals.',
    ),
  );

  return tools;
}

export interface OffseasonCapSheetInput {
  readonly teamId: string;
  readonly payrollDollars: number;
  readonly birdRightsFreeAgentIds?: readonly string[];
  readonly usedTools?: readonly OffseasonContractType[];
  readonly tier?: OffseasonPayrollTier;
  readonly capHoldDollars?: number;
  readonly seasonYear?: number;
  readonly baseSeasonYear?: number;
  readonly deadMoneyDollars?: number;
}

export function buildOffseasonCapSheet(input: OffseasonCapSheetInput): OffseasonCapSheet {
  if (!Number.isInteger(input.payrollDollars) || input.payrollDollars < 0) {
    throw new Error(
      `offseason cap sheet payroll must be a nonnegative integer (got ${String(input.payrollDollars)})`,
    );
  }
  const capHoldDollars = input.capHoldDollars ?? 0;
  if (!Number.isInteger(capHoldDollars) || capHoldDollars < 0) {
    throw new Error(
      `offseason cap hold must be a nonnegative integer (got ${String(capHoldDollars)})`,
    );
  }
  const seasonYear = input.seasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR;
  const baseSeasonYear = input.baseSeasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR;
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  const committedDollars = input.payrollDollars + capHoldDollars;
  const tier = input.tier ?? offseasonPayrollTierFor(committedDollars, seasonYear, baseSeasonYear);
  const capSpaceDollars = Math.max(0, rules.salaryCapDollars - committedDollars);
  const birdRightsFreeAgentIds = [...(input.birdRightsFreeAgentIds ?? [])];
  const tools = buildOffseasonSigningTools({
    tier,
    capSpaceDollars,
    usedTools: input.usedTools,
    hasBirdRightsFreeAgents: birdRightsFreeAgentIds.length > 0,
    seasonYear,
    baseSeasonYear,
  });
  const luxuryTax = offseasonLuxuryTaxFor(input.payrollDollars, seasonYear, baseSeasonYear);
  const penalty = offseasonApronPenaltyFor(tier, seasonYear);
  return offseasonCapSheetSchema.parse({
    teamId: input.teamId,
    payrollDollars: input.payrollDollars,
    capSpaceDollars,
    tier,
    hardCappedAt: hardCapForOffseasonTier(tier),
    tools,
    birdRightsFreeAgentIds,
    seasonYear,
    baseSeasonYear,
    taxLineDollars: rules.taxLineDollars,
    firstApronDollars: rules.firstApronDollars,
    secondApronDollars: rules.secondApronDollars,
    maxSalaryDollars: rules.maxSalaryDollars,
    luxuryTaxDollars: luxuryTax.billDollars,
    deadMoneyDollars: Math.max(0, Math.round(input.deadMoneyDollars ?? 0)),
    apronPickPenaltyYear: penalty.draftPickPenaltyYear,
    apronPenaltyNote: penalty.description,
  });
}

export type OffseasonOfferViolationCode =
  | 'team-mismatch'
  | 'player-mismatch'
  | 'invalid-years'
  | 'invalid-option'
  | 'offer-arithmetic'
  | 'roster-full'
  | 'tool-unavailable'
  | 'exception-already-used'
  | 'apron-tool-blocked'
  | 'salary-above-tool-max'
  | 'salary-above-player-max'
  | 'years-above-tool-max'
  | 'raise-above-tool-max'
  | 'no-trade-clause-ineligible'
  | 'vet-minimum-salary-fixed'
  | 'bird-rights-ineligible'
  | 'rookie-scale-ineligible'
  | 'rookie-option-invalid'
  | 'rookie-scale-salary';

export interface OffseasonOfferViolation {
  readonly code: OffseasonOfferViolationCode;
  readonly message: string;
}

export interface OffseasonOfferPlayerInfo {
  readonly playerId: string;
  readonly age: number;
  readonly overall: number;
  readonly incumbentTeamId: string | null;
  readonly birdRights: boolean;
  readonly yearsOfService?: number;
  readonly draftYear?: number | null;
  readonly rookieScalePick?: number | null;
}

export interface OffseasonOfferLegalityInput {
  readonly capSheet: OffseasonCapSheet;
  readonly offer: OffseasonContractOffer;
  readonly player: OffseasonOfferPlayerInfo;
  readonly seasonYear: number;
  readonly baseSeasonYear?: number;
  readonly usedTools?: readonly OffseasonContractType[];
  readonly rosterSize?: number;
  readonly rosterMaxSize?: number;
}

export interface OffseasonOfferLegalityResult {
  readonly legal: boolean;
  readonly violations: readonly OffseasonOfferViolation[];
}

export function evaluateOfferLegality(
  input: OffseasonOfferLegalityInput,
): OffseasonOfferLegalityResult {
  const { capSheet, offer, player } = input;
  const baseSeasonYear =
    input.baseSeasonYear ??
    capSheet.baseSeasonYear ??
    OFFSEASON_CAP_BASE_SEASON_YEAR;
  const rules = offseasonCapRulesFor(input.seasonYear, baseSeasonYear);
  const violations: OffseasonOfferViolation[] = [];
  const add = (code: OffseasonOfferViolationCode, message: string): void => {
    violations.push({ code, message });
  };
  const typeLabel = OFFSEASON_CONTRACT_TYPE_LABELS[offer.contractType];
  const tool = capSheet.tools.find((entry) => entry.tool === offer.contractType);
  const raisePercent = offer.raisePercent ?? 0;

  if (offer.teamId !== capSheet.teamId) {
    add(
      'team-mismatch',
      `Offer team ${offer.teamId} does not match cap sheet team ${capSheet.teamId}.`,
    );
  }
  if (offer.playerId !== player.playerId) {
    add(
      'player-mismatch',
      `Offer player ${offer.playerId} does not match evaluated player ${player.playerId}.`,
    );
  }
  const yearsValid =
    Number.isInteger(offer.years) &&
    offer.years >= 1 &&
    offer.years <= OFFSEASON_MAX_OFFER_YEARS;
  if (!yearsValid) {
    add(
      'invalid-years',
      `Offseason contracts must be 1-${String(OFFSEASON_MAX_OFFER_YEARS)} years (got ${String(offer.years)}).`,
    );
  }
  if (offer.option !== 'none' && (!yearsValid || offer.years < 2)) {
    add('invalid-option', 'Team/player/early-termination options require at least 2 years.');
  }
  const expectedTotal = offseasonContractTotalDollarsFor(
    offer.firstYearSalaryDollars,
    offer.years,
    raisePercent,
  );
  const expectedGuaranteed = offseasonContractGuaranteedDollarsFor(
    offer.firstYearSalaryDollars,
    offer.years,
    offer.option,
    raisePercent,
  );
  if (offer.totalDollars !== expectedTotal || offer.guaranteedDollars !== expectedGuaranteed) {
    add('offer-arithmetic', 'Offer total and guaranteed dollars must match the annual raise schedule.');
  }
  const maxRaisePercent = maxRaisePercentForContractType(offer.contractType);
  if (raisePercent > maxRaisePercent) {
    add(
      'raise-above-tool-max',
      `${typeLabel} raises cap at ${String(maxRaisePercent)}% per year (offer ${String(raisePercent)}%).`,
    );
  }
  if (offer.noTradeClause === true) {
    if (
      !isNoTradeClauseEligible({
        yearsOfService: yearsOfServiceForPlayer(player, input.seasonYear),
        birdRights: player.birdRights,
        incumbentTeamId: player.incumbentTeamId,
        teamId: capSheet.teamId,
        contractType: offer.contractType,
      })
    ) {
      add(
        'no-trade-clause-ineligible',
        'A no-trade clause requires Bird Rights, 8+ years of service, and a re-signing with his own team.',
      );
    }
  }

  if (
    input.rosterSize !== undefined &&
    input.rosterMaxSize !== undefined &&
    input.rosterSize >= input.rosterMaxSize
  ) {
    add(
      'roster-full',
      `Roster is full (${String(input.rosterSize)}/${String(input.rosterMaxSize)}).`,
    );
  }

  if (offer.contractType === 'full-mle' && capSheet.tier === 'between-aprons') {
    add(
      'apron-tool-blocked',
      'Buyout and Full MLE tools are blocked above the first apron; use the Taxpayer MLE (up to 2 years) or Veteran Minimums.',
    );
  } else if (
    capSheet.tier === 'above-second-apron' &&
    offer.contractType !== 'veteran-minimum' &&
    offer.contractType !== 'bird-rights'
  ) {
    add(
      'apron-tool-blocked',
      `${typeLabel} is blocked above the second apron; only Veteran Minimums and Bird Rights re-signings are allowed.`,
    );
  }

  if (offer.contractType === 'bird-rights') {
    if (player.incumbentTeamId !== capSheet.teamId || !player.birdRights) {
      add(
        'bird-rights-ineligible',
        `Bird Rights only apply to ${capSheet.teamId}'s own free agents with Bird Rights.`,
      );
    }
  }

  if (offer.contractType === 'rookie-scale') {
    if (player.age > OFFSEASON_ROOKIE_SCALE_MAX_AGE) {
      add(
        'rookie-scale-ineligible',
        `Rookie Scale deals require age ${String(OFFSEASON_ROOKIE_SCALE_MAX_AGE)} or younger (age ${String(player.age)}).`,
      );
    }
    if (offer.option === 'player' || offer.option === 'early-termination') {
      add('rookie-option-invalid', 'Rookie Scale deals may only carry a team option.');
    }
    const scaleMax =
      player.rookieScalePick !== undefined && player.rookieScalePick !== null
        ? rookieScaleDollarsForPick(player.rookieScalePick, input.seasonYear, baseSeasonYear)
        : rookieScaleDollarsFor(player.overall, input.seasonYear, null, baseSeasonYear);
    if (offer.firstYearSalaryDollars > scaleMax) {
      add(
        'rookie-scale-salary',
        player.rookieScalePick !== undefined && player.rookieScalePick !== null
          ? `Rookie Scale salary for pick #${String(player.rookieScalePick)} is capped at ${formatOffseasonMoneyCompact(scaleMax)}.`
          : `Rookie Scale salary for ${String(player.overall)} OVR is capped at ${formatOffseasonMoneyCompact(scaleMax)}.`,
      );
    }
  }

  const fixedMinimum = rules.veteranMinimumDollars;
  if (offer.contractType === 'veteran-minimum') {
    if (offer.firstYearSalaryDollars !== fixedMinimum) {
      add(
        'vet-minimum-salary-fixed',
        `Veteran Minimum deals must pay exactly ${formatOffseasonMoneyCompact(fixedMinimum)} in year one.`,
      );
    }
  }

  const serviceYears = yearsOfServiceForPlayer(player, input.seasonYear);
  const playerMaxSalary = maxSalaryDollarsForServiceYears(
    input.seasonYear,
    serviceYears,
    baseSeasonYear,
  );
  if (
    offer.contractType !== 'veteran-minimum' &&
    offer.contractType !== 'rookie-scale' &&
    offer.firstYearSalaryDollars > playerMaxSalary &&
    (tool === undefined || offer.firstYearSalaryDollars <= tool.maxSalaryDollars)
  ) {
    add(
      'salary-above-player-max',
      `${String(serviceYears)} years of service caps this player at ${formatOffseasonMoneyCompact(playerMaxSalary)} (${OFFSEASON_MAX_SALARY_TIER_LABELS[maxSalaryTierForServiceYears(serviceYears)]}); offer is ${formatOffseasonMoneyCompact(offer.firstYearSalaryDollars)}.`,
    );
  }

  const used = new Set(input.usedTools ?? []);
  if (tool === undefined) {
    add('tool-unavailable', `Unknown signing tool ${offer.contractType}.`);
    return { legal: false, violations };
  }
  if (isOneTimeOffseasonTool(offer.contractType) && used.has(offer.contractType)) {
    add('exception-already-used', `${typeLabel} has already been used this offseason.`);
  } else if (!tool.available) {
    add('tool-unavailable', `${typeLabel} is unavailable: ${tool.reason}`);
  }

  if (
    offer.contractType !== 'veteran-minimum' &&
    offer.firstYearSalaryDollars > tool.maxSalaryDollars
  ) {
    add(
      'salary-above-tool-max',
      `${typeLabel} max salary is ${formatOffseasonMoneyCompact(tool.maxSalaryDollars)} (offer ${formatOffseasonMoneyCompact(offer.firstYearSalaryDollars)}).`,
    );
  }
  if (offer.years > tool.maxYears) {
    add(
      'years-above-tool-max',
      `${typeLabel} max length is ${String(tool.maxYears)} years (offer ${String(offer.years)}).`,
    );
  }

  return { legal: violations.length === 0, violations };
}

export function toolFor(
  capSheet: OffseasonCapSheet,
  tool: OffseasonContractType,
): OffseasonSigningTool | undefined {
  return capSheet.tools.find((entry) => entry.tool === tool);
}

export function availableToolsFor(capSheet: OffseasonCapSheet): readonly OffseasonSigningTool[] {
  return capSheet.tools.filter((entry) => entry.available);
}

// Kept for callers that only need the fixed 35% max constant at the base year.
export const OFFSEASON_MAX_SALARY_BASE_DOLLARS = OFFSEASON_MAX_SALARY_DOLLARS;

import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, playerIdSchema } from './ids.ts';
import { positionSchema } from './positions.ts';
/** Base cap line the offseason apron/tax lines scale from (2026 dollars). */
const CAP_LINE_DOLLARS = 125_000_000;
export const OFFSEASON_CAP_BASE_SEASON_YEAR = 2026;
/**
 * Scaling cap: the offseason cap line (and every line derived from it)
 * grows at the typical contract-raise rate, so payroll/cap ratios stay
 * stable over a multi-season run instead of drifting every team above
 * the aprons. Market salaries scale by the same growth factor (see
 * `offseasonCapRulesFor`), keeping new deals priced against the cap.
 */
export const OFFSEASON_CAP_GROWTH_RATE = 0.06;
/**
 * Real NBA line ratios (2024-25/2025-26 announced figures): the luxury
 * tax line sits at ~1.215x the cap, the first apron at ~1.267x and the
 * second apron at ~1.344x. The mean real opening-night payroll is
 * ~1.22x the cap, so these ratios put a minority of teams over the
 * first apron and only a handful over the second.
 */
export const OFFSEASON_TAX_LINE_RATIO = 1.22;
export const OFFSEASON_FIRST_APRON_RATIO = 1.267;
export const OFFSEASON_SECOND_APRON_RATIO = 1.344;

export const OFFSEASON_CAP_LINE_DOLLARS = CAP_LINE_DOLLARS;
/** Cap lines are rounded to $100k, matching `offseasonCapRulesFor`. */
const roundCapLineDollars = (amount: number): number => Math.round(amount / 100_000) * 100_000;
export const OFFSEASON_TAX_LINE_DOLLARS = roundCapLineDollars(CAP_LINE_DOLLARS * OFFSEASON_TAX_LINE_RATIO);
/** Offseason aprons are decoupled from Cap Rush's tighter 1.2x/1.4x lines. */
export const OFFSEASON_FIRST_APRON_DOLLARS = roundCapLineDollars(CAP_LINE_DOLLARS * OFFSEASON_FIRST_APRON_RATIO);
export const OFFSEASON_SECOND_APRON_DOLLARS = roundCapLineDollars(CAP_LINE_DOLLARS * OFFSEASON_SECOND_APRON_RATIO);

/** Real exception sizes as cap shares (2024-25: full MLE 9.1% of cap). */
export const OFFSEASON_FULL_MLE_DOLLARS = 11_400_000;
export const OFFSEASON_FULL_MLE_MAX_YEARS = 4;
export const OFFSEASON_TAXPAYER_MLE_DOLLARS = 4_600_000;
export const OFFSEASON_TAXPAYER_MLE_MAX_YEARS = 2;
export const OFFSEASON_ROOM_EXCEPTION_DOLLARS = 6_800_000;
export const OFFSEASON_ROOM_EXCEPTION_MAX_YEARS = 2;
export const OFFSEASON_VETERAN_MINIMUM_DOLLARS = 2_500_000;
export const OFFSEASON_VETERAN_MINIMUM_MAX_YEARS = 2;
/** Non-Bird/exception contracts top out at four years. */
export const OFFSEASON_MAX_CONTRACT_YEARS = 4;
/** Bird Rights contracts can run a fifth year. */
export const OFFSEASON_BIRD_MAX_CONTRACT_YEARS = 5;
/** Hard schema ceiling for any offer; tool legality enforces the per-type limit. */
export const OFFSEASON_MAX_OFFER_YEARS = 5;
export const OFFSEASON_NON_BIRD_MAX_RAISE_PERCENT = 5;
export const OFFSEASON_BIRD_MAX_RAISE_PERCENT = 8;
export const OFFSEASON_MAX_SALARY_DOLLARS = Math.round(CAP_LINE_DOLLARS * 0.35);
export const OFFSEASON_ROOKIE_SCALE_MAX_DOLLARS = 15_000_000;
export const OFFSEASON_ROOKIE_SCALE_MAX_AGE = 23;
export const OFFSEASON_ROOKIE_SCALE_MAX_YEARS = 4;
export const OFFSEASON_DEFAULT_ROSTER_MAX_SIZE = 10;

export const OFFSEASON_MOTIVATION_TAGS = ['ring-chaser', 'bag-chaser', 'spotlight-seeker', 'loyalist'] as const;
export const offseasonMotivationSchema = z.enum(OFFSEASON_MOTIVATION_TAGS);
export type OffseasonMotivation = z.infer<typeof offseasonMotivationSchema>;

export const offseasonPayrollTierSchema = z.enum(['under-cap', 'over-cap-below-first-apron', 'between-aprons', 'above-second-apron']);
export type OffseasonPayrollTier = z.infer<typeof offseasonPayrollTierSchema>;

export const offseasonHardCapSchema = z.enum(['none', 'first-apron', 'second-apron']);
export type OffseasonHardCap = z.infer<typeof offseasonHardCapSchema>;

export const OFFSEASON_CONTRACT_TYPES = [
  'cap-space',
  'bird-rights',
  'room-exception',
  'full-mle',
  'taxpayer-mle',
  'veteran-minimum',
  'rookie-scale',
] as const;
export const offseasonContractTypeSchema = z.enum(OFFSEASON_CONTRACT_TYPES);
export type OffseasonContractType = z.infer<typeof offseasonContractTypeSchema>;

export const offseasonContractOptionSchema = z.enum(['none', 'team', 'player', 'early-termination']);
export type OffseasonContractOption = z.infer<typeof offseasonContractOptionSchema>;

export function offseasonContractYearlySalariesFor(firstYearSalaryDollars: number, years: number, raisePercent = 0): number[] {
  return Array.from({ length: Math.max(0, years) }, (_, index) => Math.round(firstYearSalaryDollars * (1 + (index * raisePercent) / 100)));
}

export function offseasonContractGuaranteedYears(option: OffseasonContractOption, years: number): number {
  return Math.max(1, years - (option === 'none' ? 0 : 1));
}

export function offseasonContractTotalDollarsFor(firstYearSalaryDollars: number, years: number, raisePercent = 0): number {
  return offseasonContractYearlySalariesFor(firstYearSalaryDollars, years, raisePercent).reduce((sum, salary) => sum + salary, 0);
}

export function offseasonContractGuaranteedDollarsFor(
  firstYearSalaryDollars: number,
  years: number,
  option: OffseasonContractOption,
  raisePercent = 0,
): number {
  const guaranteedYears = offseasonContractGuaranteedYears(option, years);
  return offseasonContractYearlySalariesFor(firstYearSalaryDollars, years, raisePercent)
    .slice(0, guaranteedYears)
    .reduce((sum, salary) => sum + salary, 0);
}

export const offseasonWaveSchema = z.enum(['wave-1-star', 'wave-2-starter', 'wave-3-roster-fill']);
export type OffseasonWave = z.infer<typeof offseasonWaveSchema>;

export const offseasonContractOfferSchema = z
  .object({
    offerId: z.string().min(1).max(160),
    teamId: franchiseIdSchema,
    playerId: playerIdSchema,
    contractType: offseasonContractTypeSchema,
    firstYearSalaryDollars: z.number().int().positive(),
    years: z.number().int().min(1).max(OFFSEASON_MAX_OFFER_YEARS),
    option: offseasonContractOptionSchema,
    raisePercent: z.number().min(0).max(OFFSEASON_BIRD_MAX_RAISE_PERCENT).optional(),
    noTradeClause: z.boolean().optional(),
    totalDollars: z.number().int().positive(),
    guaranteedDollars: z.number().int().positive(),
  })
  .superRefine((offer, ctx) => {
    const schedule = offseasonContractYearlySalariesFor(offer.firstYearSalaryDollars, offer.years, offer.raisePercent ?? 0);
    const expectedTotal = schedule.reduce((sum, salary) => sum + salary, 0);
    if (offer.totalDollars !== expectedTotal) {
      addIssue(ctx, ['totalDollars'], 'totalDollars must equal the sum of the annual salary schedule');
    }
    const guaranteedYears = offseasonContractGuaranteedYears(offer.option, offer.years);
    const expectedGuaranteed = schedule.slice(0, guaranteedYears).reduce((sum, salary) => sum + salary, 0);
    if (offer.guaranteedDollars !== expectedGuaranteed) {
      addIssue(ctx, ['guaranteedDollars'], 'guaranteedDollars must equal the guaranteed years of the annual salary schedule');
    }
    if (offer.option !== 'none' && offer.years < 2) {
      addIssue(ctx, ['option'], 'an option year requires a multi-year contract');
    }
  });
export type OffseasonContractOffer = z.infer<typeof offseasonContractOfferSchema>;

export const offseasonSigningToolSchema = z.object({
  tool: offseasonContractTypeSchema,
  available: z.boolean(),
  maxSalaryDollars: z.number().int().nonnegative(),
  maxYears: z.number().int().min(1).max(OFFSEASON_MAX_OFFER_YEARS),
  maxRaisePercent: z.number().min(0).max(OFFSEASON_BIRD_MAX_RAISE_PERCENT).optional(),
  reason: z.string().min(1).max(240),
});
export type OffseasonSigningTool = z.infer<typeof offseasonSigningToolSchema>;

export const offseasonCapSheetSchema = z.object({
  teamId: franchiseIdSchema,
  payrollDollars: z.number().int().nonnegative(),
  capSpaceDollars: z.number().int().nonnegative(),
  tier: offseasonPayrollTierSchema,
  hardCappedAt: offseasonHardCapSchema,
  tools: z.array(offseasonSigningToolSchema).min(1),
  birdRightsFreeAgentIds: z.array(playerIdSchema),
  seasonYear: z.number().int().min(1900).max(2100).optional(),
  baseSeasonYear: z.number().int().min(1900).max(2100).optional(),
  taxLineDollars: z.number().int().nonnegative().optional(),
  firstApronDollars: z.number().int().nonnegative().optional(),
  secondApronDollars: z.number().int().nonnegative().optional(),
  maxSalaryDollars: z.number().int().nonnegative().optional(),
  luxuryTaxDollars: z.number().int().nonnegative().optional(),
  deadMoneyDollars: z.number().int().nonnegative().optional(),
  apronPickPenaltyYear: z.number().int().min(1900).max(2100).nullable().optional(),
  apronPenaltyNote: z.string().min(1).max(320).optional(),
});
export type OffseasonCapSheet = z.infer<typeof offseasonCapSheetSchema>;

export const offseasonOptionTypeSchema = z.enum(['team', 'player', 'early-termination']);
export type OffseasonOptionType = z.infer<typeof offseasonOptionTypeSchema>;

export const offseasonOptionDecisionSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  optionType: offseasonOptionTypeSchema,
  salaryDollars: z.number().int().nonnegative(),
  exercised: z.boolean(),
  reason: z.string().min(1).max(320),
});
export type OffseasonOptionDecision = z.infer<typeof offseasonOptionDecisionSchema>;

export const offseasonExtensionSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(0).max(100),
  previousSalaryDollars: z.number().int().nonnegative(),
  newSalaryDollars: z.number().int().nonnegative(),
  previousYearsRemaining: z.number().int().min(1).max(5),
  newYearsRemaining: z.number().int().min(1).max(5),
  accepted: z.boolean(),
  patience: z.number().int().min(0).max(100),
  reason: z.string().min(1).max(320),
});
export type OffseasonExtension = z.infer<typeof offseasonExtensionSchema>;

export const offseasonSigningSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  overall: z.number().int().min(0).max(100),
  age: z.number().int().min(18).max(45),
  positions: z.array(positionSchema).min(1).max(5),
  motivation: offseasonMotivationSchema,
  wave: offseasonWaveSchema,
  incumbentTeamId: franchiseIdSchema.nullable(),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  contract: offseasonContractOfferSchema,
  runnerUpTeamId: franchiseIdSchema.nullable(),
  runnerUpTeamName: z.string().min(1).max(96).nullable(),
  runnerUpContract: offseasonContractOfferSchema.nullable(),
  playerScore: z.number(),
  runnerUpScore: z.number().nullable(),
  reason: z.string().min(1).max(320),
  offersConsidered: z.number().int().positive(),
});
export type OffseasonSigning = z.infer<typeof offseasonSigningSchema>;

export const offseasonWaveSummarySchema = z.object({
  wave: offseasonWaveSchema,
  freeAgentCount: z.number().int().nonnegative(),
  offerCount: z.number().int().nonnegative(),
  signingCount: z.number().int().nonnegative(),
  totalGuaranteedDollars: z.number().int().nonnegative(),
});
export type OffseasonWaveSummary = z.infer<typeof offseasonWaveSummarySchema>;

export const STAR_PATIENCE_BANDS = ['content', 'restless', 'extension-refusal', 'trade-demand'] as const;
export const starPatienceBandSchema = z.enum(STAR_PATIENCE_BANDS);
export type StarPatienceBand = z.infer<typeof starPatienceBandSchema>;

export const STAR_PATIENCE_CONTENT_MIN = 65;
export const STAR_PATIENCE_RESTLESS_MIN = 45;
export const STAR_PATIENCE_EXTENSION_REFUSAL_MIN = 25;
export const STAR_PATIENCE_INITIAL = 70;

export const STAR_PLAYOFF_RESULTS = ['missed-playoffs', 'first-round', 'second-round', 'conference-finals', 'finals', 'champion'] as const;
export const starPlayoffResultSchema = z.enum(STAR_PLAYOFF_RESULTS);
export type StarPlayoffResult = z.infer<typeof starPlayoffResultSchema>;

export const STAR_PATIENCE_EVENT_KINDS = ['leak-rumor', 'extension-refusal', 'trade-demand'] as const;
export const starPatienceEventKindSchema = z.enum(STAR_PATIENCE_EVENT_KINDS);
export type StarPatienceEventKind = z.infer<typeof starPatienceEventKindSchema>;

export const starPatienceFactValueSchema = z.union([z.number(), z.string().min(1).max(256), z.boolean()]);
export type StarPatienceFactValue = z.infer<typeof starPatienceFactValueSchema>;

export const starPatienceEventSchema = z.object({
  eventId: z.string().min(1).max(160),
  kind: starPatienceEventKindSchema,
  playerId: playerIdSchema,
  playerName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  seasonYear: z.number().int().min(1900).max(2100),
  patience: z.number().int().min(0).max(100),
  previousPatience: z.number().int().min(0).max(100),
  band: starPatienceBandSchema,
  previousBand: starPatienceBandSchema,
  summary: z.string().min(1).max(320),
  facts: z.record(z.string().min(1).max(48), starPatienceFactValueSchema),
});
export type StarPatienceEvent = z.infer<typeof starPatienceEventSchema>;

export const starPatienceExtensionOutcomeSchema = z.enum(['none', 'accepted', 'refused']);
export const starPatienceTimelineRowSchema = z.object({
  seasonYear: z.number().int().min(1900).max(2100),
  teamWins: z.number().int().min(0).max(82),
  teamLosses: z.number().int().min(0).max(82),
  winPct: z.number().min(0).max(1),
  playoffResult: starPlayoffResultSchema,
  roleRank: z.number().int().min(1),
  projectedMinutes: z.number().min(0).max(48),
  usageRate: z.number().min(0).max(1),
  contractYearsRemaining: z.number().int().min(0).max(5),
  previousPatience: z.number().int().min(0).max(100),
  patience: z.number().int().min(0).max(100),
  previousBand: starPatienceBandSchema,
  band: starPatienceBandSchema,
  delta: z.number().int(),
  winDelta: z.number(),
  playoffDelta: z.number(),
  roleDelta: z.number(),
  contractDelta: z.number(),
  extensionOffered: z.boolean(),
  extensionOutcome: starPatienceExtensionOutcomeSchema,
  extensionReason: z.string().min(1).max(320).nullable(),
  eventKinds: z.array(starPatienceEventKindSchema),
});
export type StarPatienceTimelineRow = z.infer<typeof starPatienceTimelineRowSchema>;

export const starPatienceTimelineSchema = z.object({
  scenarioId: z.string().min(1).max(96),
  scenarioLabel: z.string().min(1).max(160),
  playerId: playerIdSchema,
  playerName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  overall: z.number().int().min(0).max(100),
  age: z.number().int().min(18).max(45),
  initialPatience: z.number().int().min(0).max(100),
  finalPatience: z.number().int().min(0).max(100),
  finalBand: starPatienceBandSchema,
  rows: z.array(starPatienceTimelineRowSchema).min(1),
  events: z.array(starPatienceEventSchema),
  extensionAccepted: z.boolean(),
  extensionRefused: z.boolean(),
  tradeDemanded: z.boolean(),
});
export type StarPatienceTimeline = z.infer<typeof starPatienceTimelineSchema>;

export const starPatienceCheckSchema = z.object({
  playerId: playerIdSchema,
  playerName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  overall: z.number().int().min(0).max(100),
  age: z.number().int().min(18).max(45),
  teamWins: z.number().int().min(0).max(82),
  teamLosses: z.number().int().min(0).max(82),
  playoffResult: starPlayoffResultSchema,
  previousPatience: z.number().int().min(0).max(100),
  patience: z.number().int().min(0).max(100),
  band: starPatienceBandSchema,
  delta: z.number().int(),
  events: z.array(starPatienceEventSchema),
});
export type StarPatienceCheck = z.infer<typeof starPatienceCheckSchema>;

import { z } from 'zod';
import { franchiseIdSchema, playerIdSchema } from './ids.ts';
import { positionSchema } from './positions.ts';
import { tradeOfferSchema, tradeProposalSchema } from './trade.ts';
import {
  offseasonCapSheetSchema,
  starPatienceBandSchema,
  starPatienceEventKindSchema,
} from './offseason.ts';
import { pickProtectionSchema } from './draft-lab.ts';
import { prospectPortraitDescriptorSchema } from './prospect-portrait.ts';
import { hotSeatInjurySeveritySchema } from './hot-seat-health.ts';
import { hotSeatIncomingTradeOfferSchema, hotSeatTradeRumorSchema } from './hot-seat.ts';
import {
  hotSeatCounterAskSchema,
  hotSeatFrozenFinancialsSchema,
  hotSeatFrozenOutcomeSchema,
  hotSeatFrozenRosterPlayerSchema,
  hotSeatGradeSchema,
  hotSeatMandateSchema,
  hotSeatNegotiationStatusSchema,
  hotSeatReportCardSchema,
  hotSeatRequirementResultSchema,
  hotSeatRoleExpectationSchema,
  hotSeatRolePromiseSchema,
  hotSeatScenarioIdSchema,
  hotSeatSeatAssessmentSchema,
  hotSeatSeatStatusSchema,
} from './hot-seat.ts';

const idString = z.string().min(1).max(96);
const nonnegativeInt = z.number().int().nonnegative();

export const hotSeatRotationPlayerSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  overall: z.number().int().min(0).max(100),
  projectedMinutes: z.number().int().min(0).max(48),
  starter: z.boolean(),
  injured: z.boolean(),
  fatigue: z.number().min(0).max(100),
  developmentFocus: z.boolean(),
  resting: z.boolean().optional(),
  injurySeverity: hotSeatInjurySeveritySchema.nullable().optional(),
  returnGamesRemaining: nonnegativeInt.optional(),
  returnRust: z.number().min(0).max(100).optional(),
  minutesLimit: z.number().int().min(0).max(48).nullable().optional(),
  /** Dealt deck portrait for generated players (see HotSeatPlayer.portrait). */
  portrait: prospectPortraitDescriptorSchema.optional(),
});
export type HotSeatRotationPlayer = z.infer<typeof hotSeatRotationPlayerSchema>;

export const hotSeatRotationProjectionSchema = z.object({
  starters: z.array(playerIdSchema).max(5),
  players: z.array(hotSeatRotationPlayerSchema),
  minuteTotal: nonnegativeInt,
  trainingIntensity: z.enum(['light', 'standard', 'heavy']),
  warnings: z.array(z.string().min(1).max(240)).max(8),
});
export type HotSeatRotationProjection = z.infer<typeof hotSeatRotationProjectionSchema>;

export const hotSeatTradeShopTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('player'), playerId: playerIdSchema }),
  z.object({ kind: z.literal('draft-asset'), assetId: z.string().min(1).max(80) }),
]);
export type HotSeatTradeShopTarget = z.infer<typeof hotSeatTradeShopTargetSchema>;

export const hotSeatTradeShopRequestSchema = z.object({
  teamId: franchiseIdSchema,
  target: hotSeatTradeShopTargetSchema,
  maxOffers: z.number().int().min(1).max(5).optional(),
});
export type HotSeatTradeShopRequest = z.infer<typeof hotSeatTradeShopRequestSchema>;

export const hotSeatTradeCounterSchema = z.object({
  counterId: idString,
  kind: z.enum(['partner-package', 'add-sweetener', 'three-team-package']),
  partnerTeamId: franchiseIdSchema,
  partnerTeamName: z.string().min(1).max(96),
  proposal: tradeProposalSchema,
  userNetGain: z.number(),
  partnerNetGain: z.number(),
  summary: z.string().min(1).max(320),
  reason: z.string().min(1).max(320),
});
export type HotSeatTradeCounter = z.infer<typeof hotSeatTradeCounterSchema>;

/**
 * Direction-aware market tags on the user's trade block. `untouchable` /
 * `franchise-core` mark pieces rivals should not expect; `available`,
 * `expiring`, `salary-match`, and `demand-watch` mark realistic movement;
 * `rival-interest` means a pending rival offer already targets the piece.
 */
export const HOT_SEAT_TRADE_BLOCK_TAGS = [
  'untouchable',
  'franchise-core',
  'available',
  'expiring',
  'win-now-chip',
  'rebuild-chip',
  'sweetener',
  'salary-match',
  'demand-watch',
  'rival-interest',
] as const;
export const hotSeatTradeBlockTagSchema = z.enum(HOT_SEAT_TRADE_BLOCK_TAGS);
export type HotSeatTradeBlockTag = z.infer<typeof hotSeatTradeBlockTagSchema>;

export const HOT_SEAT_TRADE_DIRECTIONS = [
  'contender',
  'playoff-chase',
  'treadmill',
  'rebuilder',
] as const;
export const hotSeatTradeDirectionSchema = z.object({
  direction: z.enum(HOT_SEAT_TRADE_DIRECTIONS),
  label: z.string().min(1).max(48),
  summary: z.string().min(1).max(320),
  winPct: z.number().min(0).max(1),
});
export type HotSeatTradeDirection = z.infer<typeof hotSeatTradeDirectionSchema>;

export const hotSeatTradeBlockPlayerSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(40).max(100),
  salaryDollars: nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  tradeValue: z.number(),
  surplusDollars: z.number(),
  tags: z.array(hotSeatTradeBlockTagSchema).max(4).default([]),
});
export type HotSeatTradeBlockPlayer = z.infer<typeof hotSeatTradeBlockPlayerSchema>;

export const hotSeatTradeBlockAssetSchema = z.object({
  assetId: z.string().min(1).max(80),
  kind: z.enum(['pick', 'swap']),
  round: z.union([z.literal(1), z.literal(2)]),
  draftYear: z.number().int().min(1900).max(2100),
  protection: pickProtectionSchema,
  originalTeamId: franchiseIdSchema,
  counterpartyTeamId: franchiseIdSchema.nullable(),
  label: z.string().min(1).max(120),
  tradeValue: z.number(),
  tags: z.array(hotSeatTradeBlockTagSchema).max(4).default([]),
});
export type HotSeatTradeBlockAsset = z.infer<typeof hotSeatTradeBlockAssetSchema>;

export const hotSeatTradeBlockSchema = z.object({
  userTeamId: franchiseIdSchema,
  players: z.array(hotSeatTradeBlockPlayerSchema),
  assets: z.array(hotSeatTradeBlockAssetSchema),
  incomingOffers: z.array(tradeOfferSchema).max(5),
  direction: hotSeatTradeDirectionSchema.default({
    direction: 'treadmill',
    label: 'Treadmill',
    summary: 'Balanced books with no clear timeline edge.',
    winPct: 0.5,
  }),
  rumors: z.array(hotSeatTradeRumorSchema).max(8).default([]),
  pendingOffers: z.array(hotSeatIncomingTradeOfferSchema).max(5).default([]),
});
export type HotSeatTradeBlock = z.infer<typeof hotSeatTradeBlockSchema>;

export const hotSeatLotteryRevealedPickSchema = z.object({
  finalPick: z.number().int().min(1).max(14),
  preLotterySlot: z.number().int().min(1).max(14),
  teamId: franchiseIdSchema,
  displayName: z.string().min(1).max(64),
  oddsPct: z.number().min(0).max(100),
  movement: z.number().int(),
  ownerTeamId: franchiseIdSchema,
  protectedRetained: z.boolean(),
});
export type HotSeatLotteryRevealedPick = z.infer<typeof hotSeatLotteryRevealedPickSchema>;

export const hotSeatLotteryRevealViewSchema = z.object({
  draftYear: z.number().int().min(1900).max(2100),
  revealCount: z.number().int().min(0).max(14),
  totalEntries: z.number().int().min(1).max(14),
  fullyRevealed: z.boolean(),
  picks: z.array(hotSeatLotteryRevealedPickSchema).max(14),
  conveyances: z.array(
    z.object({
      pickId: z.string().min(1).max(64),
      finalPick: z.number().int().min(1).max(14),
      originalTeamId: franchiseIdSchema,
      holderTeamId: franchiseIdSchema,
      outcome: z.enum(['conveyed', 'protected-retained', 'swapped', 'swap-declined']),
      note: z.string().min(1).max(320),
    }),
  ),
  firstRoundObligations: z.array(
    z.object({
      pickId: z.string().min(1).max(64),
      originalTeamId: franchiseIdSchema,
      ownerTeamId: franchiseIdSchema,
      protection: pickProtectionSchema,
      kind: z.enum(['pick', 'swap']),
      counterpartyTeamId: franchiseIdSchema.nullable(),
    }),
  ),
});
export type HotSeatLotteryRevealView = z.infer<typeof hotSeatLotteryRevealViewSchema>;

export const hotSeatOfferViolationSchema = z.object({
  code: z.string().min(1).max(64),
  message: z.string().min(1).max(320),
});
export type HotSeatOfferViolation = z.infer<typeof hotSeatOfferViolationSchema>;

export const hotSeatOfferInterestSchema = z.object({
  legal: z.boolean(),
  violations: z.array(hotSeatOfferViolationSchema).max(8),
  interestScore: z.number(),
  interestLabel: z.enum(['cold', 'warm', 'strong', 'frontrunner']),
  summary: z.string().min(1).max(320),
  rivalTeamId: franchiseIdSchema.nullable(),
  rivalTeamName: z.string().min(1).max(96).nullable(),
});
export type HotSeatOfferInterest = z.infer<typeof hotSeatOfferInterestSchema>;

export const hotSeatOffseasonExtensionCandidateSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(40).max(100),
  salaryDollars: nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  expectedSalaryDollars: nonnegativeInt,
  offeredYearsRemaining: z.number().int().min(1).max(5),
  patience: z.number().int().min(0).max(100),
  band: starPatienceBandSchema,
  offered: z.boolean(),
  accepted: z.boolean().nullable(),
  reason: z.string().min(1).max(320),
});
export type HotSeatOffseasonExtensionCandidate = z.infer<
  typeof hotSeatOffseasonExtensionCandidateSchema
>;

export const hotSeatOffseasonOfferSchema = z.object({
  contractType: z.enum([
    'cap-space',
    'bird-rights',
    'room-exception',
    'full-mle',
    'taxpayer-mle',
    'veteran-minimum',
    'rookie-scale',
  ]),
  firstYearSalaryDollars: nonnegativeInt,
  years: z.number().int().min(1).max(5),
  option: z.enum(['none', 'team', 'player', 'early-termination']),
  raisePercent: z.number().min(0).max(8).optional(),
  noTradeClause: z.boolean().optional(),
});
export type HotSeatOffseasonOffer = z.infer<typeof hotSeatOffseasonOfferSchema>;

const pitchScoreSchema = z.number().int().min(0).max(100);

/** How the user's club pitches to one camp, dimension by dimension (0-100). */
export const hotSeatPitchViewSchema = z.object({
  money: pitchScoreSchema,
  role: pitchScoreSchema,
  contender: pitchScoreSchema,
  loyalty: pitchScoreSchema,
  development: pitchScoreSchema,
  city: pitchScoreSchema,
  headline: z.string().min(1).max(320),
});
export type HotSeatPitchView = z.infer<typeof hotSeatPitchViewSchema>;

export const hotSeatNegotiationViewSchema = z.object({
  status: hotSeatNegotiationStatusSchema,
  meetings: nonnegativeInt,
  revisedBids: nonnegativeInt,
  lastDay: nonnegativeInt,
  role: hotSeatRoleExpectationSchema.optional(),
  minutes: z.number().int().min(0).max(48).optional(),
  counterAsk: hotSeatCounterAskSchema.optional(),
  agentNote: z.string().min(1).max(320),
});
export type HotSeatNegotiationView = z.infer<typeof hotSeatNegotiationViewSchema>;

export const hotSeatRecentSigningViewSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  overall: z.number().int().min(40).max(100),
  age: z.number().int().min(18).max(45),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  salaryDollars: nonnegativeInt,
  years: z.number().int().min(1).max(5),
  wave: z.enum(['wave-1-star', 'wave-2-starter', 'wave-3-roster-fill']),
  day: nonnegativeInt.optional(),
  kind: z.enum(['signing', 'sign-and-trade', 'rfa-match']),
  userTeam: z.boolean(),
  reason: z.string().min(1).max(320),
});
export type HotSeatRecentSigningView = z.infer<typeof hotSeatRecentSigningViewSchema>;

export const hotSeatOffseasonFreeAgentViewSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(40).max(100),
  positions: z.array(positionSchema).min(1).max(5),
  motivation: z.enum(['ring-chaser', 'bag-chaser', 'spotlight-seeker', 'loyalist']),
  wave: z.enum(['wave-1-star', 'wave-2-starter', 'wave-3-roster-fill']),
  incumbentTeamId: franchiseIdSchema,
  incumbentTeamName: z.string().min(1).max(96),
  birdRights: z.boolean(),
  restricted: z.boolean(),
  expectedSalaryDollars: nonnegativeInt,
  franchisePatience: z.number().int().min(0).max(100),
  signed: z.boolean(),
  userOffer: hotSeatOffseasonOfferSchema.nullable(),
  pitch: hotSeatPitchViewSchema.optional(),
  negotiation: hotSeatNegotiationViewSchema.nullable().optional(),
  rolePromise: hotSeatRolePromiseSchema.optional(),
});
export type HotSeatOffseasonFreeAgentView = z.infer<typeof hotSeatOffseasonFreeAgentViewSchema>;

export const hotSeatOffseasonBoardSchema = z.object({
  stage: z.enum(['options-and-extensions', 'free-agency', 'completed']),
  currentWave: z.enum(['wave-1-star', 'wave-2-starter', 'wave-3-roster-fill']).nullable(),
  wavesCompleted: nonnegativeInt,
  delegated: z.boolean(),
  completed: z.boolean(),
  capSheet: offseasonCapSheetSchema,
  pendingOptions: z.array(
    z.object({
      playerId: playerIdSchema,
      displayName: z.string().min(1).max(96),
      optionType: z.enum(['team', 'player', 'early-termination']),
      salaryDollars: nonnegativeInt,
      recommendation: z.string().min(1).max(320),
    }),
  ),
  extensionCandidates: z.array(hotSeatOffseasonExtensionCandidateSchema),
  freeAgents: z.array(hotSeatOffseasonFreeAgentViewSchema),
  freeAgencyDay: nonnegativeInt.optional(),
  waveProcessedCount: nonnegativeInt.optional(),
  waveCandidateCount: nonnegativeInt.optional(),
  recentSignings: z.array(hotSeatRecentSigningViewSchema).optional(),
});
export type HotSeatOffseasonBoard = z.infer<typeof hotSeatOffseasonBoardSchema>;

export const hotSeatPatienceAlertSchema = z.object({
  playerId: playerIdSchema,
  playerName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  kind: starPatienceEventKindSchema,
  summary: z.string().min(1).max(320),
  patience: z.number().int().min(0).max(100),
  band: starPatienceBandSchema,
});
export type HotSeatPatienceAlert = z.infer<typeof hotSeatPatienceAlertSchema>;

export const hotSeatPatiencePlayerSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  overall: z.number().int().min(40).max(100),
  age: z.number().int().min(18).max(45),
  patience: z.number().int().min(0).max(100),
  band: starPatienceBandSchema,
  tradeDemanded: z.boolean(),
  extensionRefused: z.boolean(),
  summary: z.string().min(1).max(320),
});
export type HotSeatPatiencePlayer = z.infer<typeof hotSeatPatiencePlayerSchema>;

export const hotSeatPatienceBoardSchema = z.object({
  players: z.array(hotSeatPatiencePlayerSchema),
  alerts: z.array(hotSeatPatienceAlertSchema),
});
export type HotSeatPatienceBoard = z.infer<typeof hotSeatPatienceBoardSchema>;

export const hotSeatSeatOutlookSchema = z.object({
  scenarioId: hotSeatScenarioIdSchema.nullable(),
  seasonIndex: z.number().int().min(1).max(60),
  seasonsRemaining: z.number().int().min(0).max(60),
  warningLevel: z.number().int().min(0).max(4),
  seatStatus: hotSeatSeatStatusSchema,
  expectationLabel: z.string().min(1).max(96),
  expectationDetail: z.string().min(1).max(320),
  onTrack: z.boolean(),
  headline: z.string().min(1).max(160),
  requirements: z.array(hotSeatRequirementResultSchema).min(1).max(8),
});
export type HotSeatSeatOutlook = z.infer<typeof hotSeatSeatOutlookSchema>;

export const hotSeatOutcomeViewSchema = z.object({
  frozen: z.boolean(),
  graded: z.boolean(),
  reportCard: hotSeatReportCardSchema,
  frozenOutcome: hotSeatFrozenOutcomeSchema.nullable(),
  finalAssessment: hotSeatSeatAssessmentSchema.nullable(),
  assessments: z.array(hotSeatSeatAssessmentSchema),
  canContinue: z.boolean(),
  finalRoster: z.array(hotSeatFrozenRosterPlayerSchema).optional(),
  finalMandate: hotSeatMandateSchema.nullable().optional(),
  finalFinancials: hotSeatFrozenFinancialsSchema.nullable().optional(),
  finalGrade: hotSeatGradeSchema.optional(),
});
export type HotSeatOutcomeView = z.infer<typeof hotSeatOutcomeViewSchema>;

export const hotSeatContractSummarySchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  salaryDollars: nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  optionType: z.enum(['none', 'team', 'player', 'early-termination']),
  rookieScale: z.boolean(),
  birdRights: z.boolean(),
  contractType: z
    .enum([
      'cap-space',
      'bird-rights',
      'room-exception',
      'full-mle',
      'taxpayer-mle',
      'veteran-minimum',
      'rookie-scale',
    ])
    .optional(),
  salaryScheduleDollars: z.array(nonnegativeInt).min(1).max(5).optional(),
  annualRaisePercent: z.number().min(0).max(8).optional(),
  noTradeClause: z.boolean().optional(),
  rookieScalePick: z.number().int().min(1).max(60).optional(),
  yearsOfService: z.number().int().min(0).max(30).optional(),
  maxSalaryDollars: nonnegativeInt.optional(),
});
export type HotSeatContractSummary = z.infer<typeof hotSeatContractSummarySchema>;

export const hotSeatCapSummarySchema = z.object({
  payrollDollars: nonnegativeInt,
  capSpaceDollars: nonnegativeInt,
  tier: z.enum(['under-cap', 'over-cap-below-first-apron', 'between-aprons', 'above-second-apron']),
  contracts: z.array(hotSeatContractSummarySchema),
  expiringPlayerIds: z.array(playerIdSchema),
  youngCorePlayerIds: z.array(playerIdSchema),
  /** Waive/buyout dead money due this season, already inside `payrollDollars`. */
  deadMoneyDollars: nonnegativeInt.optional(),
  seasonYear: z.number().int().min(1900).max(2100).optional(),
  capLineDollars: nonnegativeInt.optional(),
  taxLineDollars: nonnegativeInt.optional(),
  firstApronDollars: nonnegativeInt.optional(),
  secondApronDollars: nonnegativeInt.optional(),
  maxSalaryDollars: nonnegativeInt.optional(),
  luxuryTaxDollars: nonnegativeInt.optional(),
  hardCappedAt: z.enum(['none', 'first-apron', 'second-apron']).optional(),
  apronPickPenaltyYear: z.number().int().min(1900).max(2100).nullable().optional(),
  apronPenaltyNote: z.string().min(1).max(320).optional(),
});
export type HotSeatCapSummary = z.infer<typeof hotSeatCapSummarySchema>;

export const hotSeatGradeOptionSchema = z.object({
  grade: hotSeatGradeSchema,
  minScore: z.number().min(0).max(100),
});
export type HotSeatGradeOption = z.infer<typeof hotSeatGradeOptionSchema>;

export const hotSeatOffseasonOfferResultSchema = z.object({
  board: hotSeatOffseasonBoardSchema,
  interest: hotSeatOfferInterestSchema,
});
export type HotSeatOffseasonOfferResult = z.infer<typeof hotSeatOffseasonOfferResultSchema>;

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
import { universeInjurySeveritySchema } from './universe-health.ts';
import { universeIncomingTradeOfferSchema, universeTradeRumorSchema } from './universe.ts';
import {
  universeCounterAskSchema,
  hotSeatFrozenFinancialsSchema,
  hotSeatFrozenOutcomeSchema,
  hotSeatFrozenRosterPlayerSchema,
  hotSeatGradeSchema,
  hotSeatMandateSchema,
  universeNegotiationStatusSchema,
  universeReportCardSchema,
  universeRequirementResultSchema,
  universeRoleExpectationSchema,
  universeRolePromiseSchema,
  hotSeatScenarioIdSchema,
  hotSeatSeatAssessmentSchema,
  hotSeatSeatStatusSchema,
} from './universe.ts';

const idString = z.string().min(1).max(96);
const nonnegativeInt = z.number().int().nonnegative();

export const universeRotationPlayerSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  overall: z.number().int().min(0).max(100),
  projectedMinutes: z.number().int().min(0).max(48),
  starter: z.boolean(),
  injured: z.boolean(),
  fatigue: z.number().min(0).max(100),
  developmentFocus: z.boolean(),
  resting: z.boolean().optional(),
  injurySeverity: universeInjurySeveritySchema.nullable().optional(),
  returnGamesRemaining: nonnegativeInt.optional(),
  returnRust: z.number().min(0).max(100).optional(),
  minutesLimit: z.number().int().min(0).max(48).nullable().optional(),
  /** Dealt deck portrait for generated players (see UniversePlayer.portrait). */
  portrait: prospectPortraitDescriptorSchema.optional(),
});
export type UniverseRotationPlayer = z.infer<typeof universeRotationPlayerSchema>;

export const universeRotationProjectionSchema = z.object({
  starters: z.array(playerIdSchema).max(5),
  players: z.array(universeRotationPlayerSchema),
  minuteTotal: nonnegativeInt,
  trainingIntensity: z.enum(['light', 'standard', 'heavy']),
  warnings: z.array(z.string().min(1).max(240)).max(8),
});
export type UniverseRotationProjection = z.infer<typeof universeRotationProjectionSchema>;

export const universeTradeShopTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('player'), playerId: playerIdSchema }),
  z.object({ kind: z.literal('draft-asset'), assetId: z.string().min(1).max(80) }),
]);
export type UniverseTradeShopTarget = z.infer<typeof universeTradeShopTargetSchema>;

export const universeTradeShopRequestSchema = z.object({
  teamId: franchiseIdSchema,
  target: universeTradeShopTargetSchema,
  maxOffers: z.number().int().min(1).max(5).optional(),
});
export type UniverseTradeShopRequest = z.infer<typeof universeTradeShopRequestSchema>;

export const universeTradeCounterSchema = z.object({
  counterId: idString,
  kind: z.enum(['partner-package', 'add-sweetener', 'three-team-package']),
  partnerTeamId: franchiseIdSchema,
  partnerTeamName: z.string().min(1).max(96),
  proposal: tradeProposalSchema,
  userNetGain: z.number(),
  partnerNetGain: z.number(),
  summary: z.string().min(1).max(320),
});
export type UniverseTradeCounter = z.infer<typeof universeTradeCounterSchema>;

/**
 * Direction-aware market tags on the user's trade block. `untouchable` /
 * `franchise-core` mark pieces rivals should not expect; `available`,
 * `expiring`, `salary-match`, and `demand-watch` mark realistic movement;
 * `rival-interest` means a pending rival offer already targets the piece.
 */
export const UNIVERSE_TRADE_BLOCK_TAGS = [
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
export const universeTradeBlockTagSchema = z.enum(UNIVERSE_TRADE_BLOCK_TAGS);
export type UniverseTradeBlockTag = z.infer<typeof universeTradeBlockTagSchema>;

export const UNIVERSE_TRADE_DIRECTIONS = [
  'contender',
  'playoff-chase',
  'treadmill',
  'rebuilder',
] as const;
export const universeTradeDirectionSchema = z.object({
  direction: z.enum(UNIVERSE_TRADE_DIRECTIONS),
  label: z.string().min(1).max(48),
  summary: z.string().min(1).max(320),
  winPct: z.number().min(0).max(1),
});
export type UniverseTradeDirection = z.infer<typeof universeTradeDirectionSchema>;

export const universeTradeBlockPlayerSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(40).max(100),
  salaryDollars: nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  tradeValue: z.number(),
  surplusDollars: z.number(),
  tags: z.array(universeTradeBlockTagSchema).max(4).default([]),
});
export type UniverseTradeBlockPlayer = z.infer<typeof universeTradeBlockPlayerSchema>;

export const universeTradeBlockAssetSchema = z.object({
  assetId: z.string().min(1).max(80),
  kind: z.enum(['pick', 'swap']),
  round: z.union([z.literal(1), z.literal(2)]),
  draftYear: z.number().int().min(1900).max(2100),
  protection: pickProtectionSchema,
  originalTeamId: franchiseIdSchema,
  counterpartyTeamId: franchiseIdSchema.nullable(),
  label: z.string().min(1).max(120),
  tradeValue: z.number(),
  tags: z.array(universeTradeBlockTagSchema).max(4).default([]),
});
export type UniverseTradeBlockAsset = z.infer<typeof universeTradeBlockAssetSchema>;

export const universeTradeBlockSchema = z.object({
  userTeamId: franchiseIdSchema,
  players: z.array(universeTradeBlockPlayerSchema),
  assets: z.array(universeTradeBlockAssetSchema),
  incomingOffers: z.array(tradeOfferSchema).max(5),
  direction: universeTradeDirectionSchema.default({
    direction: 'treadmill',
    label: 'Treadmill',
    summary: 'Balanced books with no clear timeline edge.',
    winPct: 0.5,
  }),
  rumors: z.array(universeTradeRumorSchema).max(8).default([]),
  pendingOffers: z.array(universeIncomingTradeOfferSchema).max(5).default([]),
});
export type UniverseTradeBlock = z.infer<typeof universeTradeBlockSchema>;

export const universeLotteryRevealedPickSchema = z.object({
  finalPick: z.number().int().min(1).max(14),
  preLotterySlot: z.number().int().min(1).max(14),
  teamId: franchiseIdSchema,
  displayName: z.string().min(1).max(64),
  oddsPct: z.number().min(0).max(100),
  movement: z.number().int(),
  ownerTeamId: franchiseIdSchema,
  protectedRetained: z.boolean(),
});
export type UniverseLotteryRevealedPick = z.infer<typeof universeLotteryRevealedPickSchema>;

export const universeLotteryRevealViewSchema = z.object({
  draftYear: z.number().int().min(1900).max(2100),
  revealCount: z.number().int().min(0).max(14),
  totalEntries: z.number().int().min(1).max(14),
  fullyRevealed: z.boolean(),
  picks: z.array(universeLotteryRevealedPickSchema).max(14),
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
export type UniverseLotteryRevealView = z.infer<typeof universeLotteryRevealViewSchema>;

export const universeOfferViolationSchema = z.object({
  code: z.string().min(1).max(64),
  message: z.string().min(1).max(320),
});
export type UniverseOfferViolation = z.infer<typeof universeOfferViolationSchema>;

export const universeOfferInterestSchema = z.object({
  legal: z.boolean(),
  violations: z.array(universeOfferViolationSchema).max(8),
  interestScore: z.number(),
  interestLabel: z.enum(['cold', 'warm', 'strong', 'frontrunner']),
  summary: z.string().min(1).max(320),
  rivalTeamId: franchiseIdSchema.nullable(),
  rivalTeamName: z.string().min(1).max(96).nullable(),
});
export type UniverseOfferInterest = z.infer<typeof universeOfferInterestSchema>;

export const universeOffseasonExtensionCandidateSchema = z.object({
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
export type UniverseOffseasonExtensionCandidate = z.infer<
  typeof universeOffseasonExtensionCandidateSchema
>;

export const universeOffseasonOfferSchema = z.object({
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
export type UniverseOffseasonOffer = z.infer<typeof universeOffseasonOfferSchema>;

const pitchScoreSchema = z.number().int().min(0).max(100);

/** How the user's club pitches to one camp, dimension by dimension (0-100). */
export const universePitchViewSchema = z.object({
  money: pitchScoreSchema,
  role: pitchScoreSchema,
  contender: pitchScoreSchema,
  loyalty: pitchScoreSchema,
  development: pitchScoreSchema,
  city: pitchScoreSchema,
  headline: z.string().min(1).max(320),
});
export type UniversePitchView = z.infer<typeof universePitchViewSchema>;

export const universeNegotiationViewSchema = z.object({
  status: universeNegotiationStatusSchema,
  meetings: nonnegativeInt,
  revisedBids: nonnegativeInt,
  lastDay: nonnegativeInt,
  role: universeRoleExpectationSchema.optional(),
  minutes: z.number().int().min(0).max(48).optional(),
  counterAsk: universeCounterAskSchema.optional(),
  agentNote: z.string().min(1).max(320),
});
export type UniverseNegotiationView = z.infer<typeof universeNegotiationViewSchema>;

export const universeRecentSigningViewSchema = z.object({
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
export type UniverseRecentSigningView = z.infer<typeof universeRecentSigningViewSchema>;

export const universeOffseasonFreeAgentViewSchema = z.object({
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
  userOffer: universeOffseasonOfferSchema.nullable(),
  pitch: universePitchViewSchema.optional(),
  negotiation: universeNegotiationViewSchema.nullable().optional(),
  rolePromise: universeRolePromiseSchema.optional(),
});
export type UniverseOffseasonFreeAgentView = z.infer<typeof universeOffseasonFreeAgentViewSchema>;

export const universeOffseasonBoardSchema = z.object({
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
  extensionCandidates: z.array(universeOffseasonExtensionCandidateSchema),
  freeAgents: z.array(universeOffseasonFreeAgentViewSchema),
  freeAgencyDay: nonnegativeInt.optional(),
  waveProcessedCount: nonnegativeInt.optional(),
  waveCandidateCount: nonnegativeInt.optional(),
  recentSignings: z.array(universeRecentSigningViewSchema).optional(),
});
export type UniverseOffseasonBoard = z.infer<typeof universeOffseasonBoardSchema>;

export const universePatienceAlertSchema = z.object({
  playerId: playerIdSchema,
  playerName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  kind: starPatienceEventKindSchema,
  summary: z.string().min(1).max(320),
  patience: z.number().int().min(0).max(100),
  band: starPatienceBandSchema,
});
export type UniversePatienceAlert = z.infer<typeof universePatienceAlertSchema>;

export const universePatiencePlayerSchema = z.object({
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
export type UniversePatiencePlayer = z.infer<typeof universePatiencePlayerSchema>;

export const universePatienceBoardSchema = z.object({
  players: z.array(universePatiencePlayerSchema),
  alerts: z.array(universePatienceAlertSchema),
});
export type UniversePatienceBoard = z.infer<typeof universePatienceBoardSchema>;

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
  requirements: z.array(universeRequirementResultSchema).min(1).max(8),
});
export type HotSeatSeatOutlook = z.infer<typeof hotSeatSeatOutlookSchema>;

export const hotSeatOutcomeViewSchema = z.object({
  frozen: z.boolean(),
  graded: z.boolean(),
  reportCard: universeReportCardSchema,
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

export const universeContractSummarySchema = z.object({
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
export type UniverseContractSummary = z.infer<typeof universeContractSummarySchema>;

export const universeCapSummarySchema = z.object({
  payrollDollars: nonnegativeInt,
  capSpaceDollars: nonnegativeInt,
  tier: z.enum(['under-cap', 'over-cap-below-first-apron', 'between-aprons', 'above-second-apron']),
  contracts: z.array(universeContractSummarySchema),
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
export type UniverseCapSummary = z.infer<typeof universeCapSummarySchema>;

export const hotSeatGradeOptionSchema = z.object({
  grade: hotSeatGradeSchema,
  minScore: z.number().min(0).max(100),
});
export type HotSeatGradeOption = z.infer<typeof hotSeatGradeOptionSchema>;

export const universeOffseasonOfferResultSchema = z.object({
  board: universeOffseasonBoardSchema,
  interest: universeOfferInterestSchema,
});
export type UniverseOffseasonOfferResult = z.infer<typeof universeOffseasonOfferResultSchema>;

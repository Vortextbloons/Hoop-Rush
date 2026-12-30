import { z } from 'zod';
import { franchiseIdSchema, idSchema, playerIdSchema, seedSchema } from './ids.ts';
import { hotSeatCommandResultSchema, hotSeatCommandSchema } from './hot-seat-commands.ts';
import {
  HOT_SEAT_MAX_PLAYER_MINUTES,
  hotSeatDraftOrderSlotSchema,
  hotSeatDraftPickResultSchema,
  hotSeatRoleExpectationSchema,
  hotSeatScenarioIdSchema,
  hotSeatScoutReportSchema,
  hotSeatStateSchema,
  hotSeatSummerLeagueLineSchema,
} from './hot-seat.ts';
import {
  hotSeatCapSummarySchema,
  hotSeatLotteryRevealViewSchema,
  hotSeatOffseasonBoardSchema,
  hotSeatOffseasonOfferResultSchema,
  hotSeatOutcomeViewSchema,
  hotSeatPatienceBoardSchema,
  hotSeatRotationProjectionSchema,
  hotSeatSeatOutlookSchema,
  hotSeatTradeBlockSchema,
  hotSeatTradeCounterSchema,
  hotSeatTradeShopRequestSchema,
} from './hot-seat-gameplay.ts';
import { tradeGmPersonalitySchema, tradeOfferSchema, tradeProposalSchema } from './trade.ts';
import { scoutedProspectSchema, scoutingLevelSchema } from './draft-lab.ts';
import { wireFeedSchema } from './story-sparks.ts';
import { offseasonContractOptionSchema, offseasonContractTypeSchema } from './offseason.ts';

export const HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION = 1 as const;

const boundedRequestId = z.string().min(1).max(64);
const assetUrl = z.string().min(1).max(2048);
const isoDateTime = z.string().min(1).max(64);
const stateTokenSchema = z.string().min(1).max(128);
const stateRefFields = {
  state: hotSeatStateSchema.optional(),
  stateToken: stateTokenSchema.optional(),
};

function requireStateRef<T extends z.ZodObject<z.ZodRawShape>>(schema: T): T {
  return schema.superRefine((value, ctx) => {
    const ref = value as { state?: unknown; stateToken?: unknown };
    if (ref.state === undefined && ref.stateToken === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['state'],
        message: 'state or stateToken is required',
      });
    }
  });
}

const workerBase = z.object({
  schemaVersion: z.literal(HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION),
  requestId: boundedRequestId,
  catalogUrl: assetUrl,
  manifestUrl: assetUrl,
});

export const hotSeatCreateRunRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-create-run'),
  scenarioId: hotSeatScenarioIdSchema,
  runId: idSchema,
  runSeed: seedSchema,
  nowIso: isoDateTime,
});
export type HotSeatCreateRunWorkerRequest = z.infer<typeof hotSeatCreateRunRequestSchema>;

export const hotSeatWarmRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-warm'),
  seasonYear: z.number().int().min(1900).max(2100).optional(),
  loadCatalog: z.boolean().optional(),
});
export type HotSeatWarmWorkerRequest = z.infer<typeof hotSeatWarmRequestSchema>;

export const hotSeatDispatchRequestSchema = requireStateRef(
  workerBase.extend({
    type: z.literal('hot-seat-dispatch'),
    ...stateRefFields,
    command: hotSeatCommandSchema,
    nowIso: isoDateTime,
  }),
);
export type HotSeatDispatchWorkerRequest = z.infer<typeof hotSeatDispatchRequestSchema>;

const queryBase = workerBase;

export const hotSeatDraftBoardQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-draft-board-query'),
    ...stateRefFields,
  }),
);
export type HotSeatDraftBoardQuery = z.infer<typeof hotSeatDraftBoardQuerySchema>;

export const hotSeatLotteryViewQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-lottery-view-query'),
    ...stateRefFields,
  }),
);

export const hotSeatTradeBlockQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-trade-block-query'),
    ...stateRefFields,
  }),
);

export const hotSeatShopTradeQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-shop-trade-query'),
    ...stateRefFields,
    shopRequest: hotSeatTradeShopRequestSchema,
  }),
);

export const hotSeatTradeEvaluationQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-trade-evaluation-query'),
    ...stateRefFields,
    proposal: tradeProposalSchema,
  }),
);

/** Draft-aware preview: prices live slots and future assets like execution would. */
export const hotSeatDraftTradePreviewQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-draft-trade-preview-query'),
    ...stateRefFields,
    proposal: tradeProposalSchema,
  }),
);
export type HotSeatDraftTradePreviewQuery = z.infer<typeof hotSeatDraftTradePreviewQuerySchema>;

export const hotSeatTradeCountersQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-trade-counters-query'),
    ...stateRefFields,
    proposal: tradeProposalSchema,
    maxCounters: z.number().int().min(1).max(10).optional(),
  }),
);

export const hotSeatRotationQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-rotation-query'),
    ...stateRefFields,
  }),
);

export const hotSeatCapSummaryQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-cap-summary-query'),
    ...stateRefFields,
  }),
);

export const hotSeatStandingsQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-standings-query'),
    ...stateRefFields,
  }),
);

export const hotSeatOffseasonBoardQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-offseason-board-query'),
    ...stateRefFields,
  }),
);

export const hotSeatOffseasonOfferPreviewQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-offseason-offer-preview-query'),
    ...stateRefFields,
    playerId: playerIdSchema,
    offer: z.object({
      contractType: offseasonContractTypeSchema,
      firstYearSalaryDollars: z.number().int().positive(),
      years: z.number().int().min(1).max(5),
      option: offseasonContractOptionSchema,
      role: hotSeatRoleExpectationSchema.optional(),
      minutes: z.number().int().min(0).max(HOT_SEAT_MAX_PLAYER_MINUTES).optional(),
      raisePercent: z.number().min(0).max(8).optional(),
      noTradeClause: z.boolean().optional(),
    }),
  }),
);
export type HotSeatOffseasonOfferPreviewQuery = z.infer<
  typeof hotSeatOffseasonOfferPreviewQuerySchema
>;

export const hotSeatPatienceBoardQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-patience-board-query'),
    ...stateRefFields,
  }),
);

export const hotSeatSeatOutlookQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-seat-outlook-query'),
    ...stateRefFields,
  }),
);

export const hotSeatOutcomeViewQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-outcome-view-query'),
    ...stateRefFields,
  }),
);

export const hotSeatWireFeedQuerySchema = requireStateRef(
  queryBase.extend({
    type: z.literal('hot-seat-wire-feed-query'),
    ...stateRefFields,
    maxSparks: z.number().int().min(1).max(12).optional(),
  }),
);

export const hotSeatWorkerRequestSchema = z.discriminatedUnion('type', [
  hotSeatCreateRunRequestSchema,
  hotSeatWarmRequestSchema,
  hotSeatDispatchRequestSchema,
  hotSeatDraftBoardQuerySchema,
  hotSeatLotteryViewQuerySchema,
  hotSeatTradeBlockQuerySchema,
  hotSeatShopTradeQuerySchema,
  hotSeatTradeEvaluationQuerySchema,
  hotSeatDraftTradePreviewQuerySchema,
  hotSeatTradeCountersQuerySchema,
  hotSeatRotationQuerySchema,
  hotSeatCapSummaryQuerySchema,
  hotSeatStandingsQuerySchema,
  hotSeatOffseasonBoardQuerySchema,
  hotSeatOffseasonOfferPreviewQuerySchema,
  hotSeatPatienceBoardQuerySchema,
  hotSeatSeatOutlookQuerySchema,
  hotSeatOutcomeViewQuerySchema,
  hotSeatWireFeedQuerySchema,
  z.object({
    schemaVersion: z.literal(HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION),
    requestId: boundedRequestId,
    type: z.literal('hot-seat-cancel'),
    targetRequestId: boundedRequestId,
  }),
]);
export type HotSeatWorkerRequest = z.infer<typeof hotSeatWorkerRequestSchema>;
export type HotSeatWorkerCancelRequest = Extract<HotSeatWorkerRequest, { type: 'hot-seat-cancel' }>;

/** One scouted board row: the scouted view only, never true ratings. */
export const hotSeatDraftBoardEntrySchema = z.object({
  scouted: scoutedProspectSchema,
  historicalPlayerId: z.string().min(1).max(80).optional(),
  drafted: z.boolean(),
  draftedPickNumber: z.number().int().min(1).max(60).nullable(),
  /** Fogged identity report (strengths, character, health, combine). */
  report: hotSeatScoutReportSchema.optional(),
  /** True once this prospect is in the post-draft UDFA pool. */
  undrafted: z.boolean().optional(),
  /** True once the user invited this prospect to summer league. */
  summerLeagueInvited: z.boolean().optional(),
  /** True once the user signed this UDFA to a roster spot. */
  udfaSigned: z.boolean().optional(),
});
export type HotSeatDraftBoardEntry = z.infer<typeof hotSeatDraftBoardEntrySchema>;

export const hotSeatDraftBoardViewSchema = z.object({
  draftYear: z.number().int().min(1900).max(2100),
  scoutingLevel: scoutingLevelSchema,
  completed: z.boolean(),
  lotteryFullyRevealed: z.boolean(),
  onClock: z.boolean(),
  currentPickNumber: z.number().int().min(1).max(60).nullable(),
  currentPickTeamId: franchiseIdSchema.nullable(),
  nextUserPickNumber: z.number().int().min(1).max(60).nullable(),
  workoutsUsed: z.number().int().min(0).max(3),
  workoutsRemaining: z.number().int().min(0).max(3),
  order: z.array(hotSeatDraftOrderSlotSchema).min(2).max(60),
  picks: z.array(hotSeatDraftPickResultSchema).max(60),
  entries: z.array(hotSeatDraftBoardEntrySchema).min(1).max(220),
  summerLeagueInviteIds: z.array(z.string().min(1).max(80)).max(10).optional(),
  summerLeagueLines: z.array(hotSeatSummerLeagueLineSchema).max(10).optional(),
  udfaSignedProspectIds: z.array(z.string().min(1).max(80)).max(3).optional(),
  /** Picks the user owns in the live order (for draft-night trades). */
  userPickIds: z.array(z.string().min(1).max(80)).max(60).optional(),
  /** Real historical prospects in this class (0 for a fully synthetic class). */
  historicalProspectCount: z.number().int().min(0).max(60).optional(),
});
export type HotSeatDraftBoardView = z.infer<typeof hotSeatDraftBoardViewSchema>;

const tradeRefsSchema = z.object({
  playerIds: z.array(playerIdSchema).max(15),
  assetIds: z.array(z.string().min(1).max(80)).max(15),
});

export const hotSeatTeamTradeEvaluationViewSchema = z.object({
  teamId: franchiseIdSchema,
  personality: tradeGmPersonalitySchema,
  incoming: tradeRefsSchema,
  outgoing: tradeRefsSchema,
  incomingValue: z.number(),
  outgoingValue: z.number(),
  netGain: z.number(),
  requiredNetGain: z.number(),
  threshold: z.number(),
  accepted: z.boolean(),
  vetoes: z.array(z.string().min(1).max(320)).max(16),
});
export type HotSeatTeamTradeEvaluationView = z.infer<typeof hotSeatTeamTradeEvaluationViewSchema>;

export const hotSeatTradeEvaluationViewSchema = z.object({
  proposal: tradeProposalSchema,
  legal: z.boolean(),
  violations: z
    .array(
      z.object({
        code: z.string().min(1).max(64),
        teamId: franchiseIdSchema.nullable(),
        message: z.string().min(1).max(320),
      }),
    )
    .max(32),
  user: hotSeatTeamTradeEvaluationViewSchema.nullable(),
  partner: hotSeatTeamTradeEvaluationViewSchema.nullable(),
  others: z.array(hotSeatTeamTradeEvaluationViewSchema).max(2).default([]),
  partnerAccepted: z.boolean(),
  acceptedByAll: z.boolean(),
});
export type HotSeatTradeEvaluationView = z.infer<typeof hotSeatTradeEvaluationViewSchema>;

/** Read-only draft-night package verdict (same gates as execution). */
export const hotSeatDraftTradePreviewViewSchema = z.object({
  legal: z.boolean(),
  executable: z.boolean(),
  partnerAccepted: z.boolean().nullable(),
  partnerTeamId: franchiseIdSchema.nullable(),
  reasons: z.array(z.string().min(1).max(320)).max(16),
  violations: z
    .array(
      z.object({
        code: z.string().min(1).max(64),
        message: z.string().min(1).max(320),
      }),
    )
    .max(16),
  rosterCountsAfter: z
    .array(
      z.object({
        teamId: franchiseIdSchema,
        standard: z.number().int().min(0).max(30),
        twoWay: z.number().int().min(0).max(10),
      }),
    )
    .max(2),
});
export type HotSeatDraftTradePreviewView = z.infer<typeof hotSeatDraftTradePreviewViewSchema>;

export const hotSeatStandingRowViewSchema = z.object({
  teamId: franchiseIdSchema,
  displayName: z.string().min(1).max(96),
  abbreviation: z.string().min(1).max(8),
  conference: z.enum(['east', 'west']),
  wins: z.number().int().nonnegative(),
  losses: z.number().int().nonnegative(),
  gamesPlayed: z.number().int().nonnegative(),
  winPct: z.number().min(0).max(1),
  pointsFor: z.number().int().nonnegative(),
  pointsAgainst: z.number().int().nonnegative(),
  pointDifferential: z.number().int(),
  seed: z.number().int().min(1).max(30),
  qualified: z.boolean(),
  streak: z.number().int(),
});
export type HotSeatStandingRowView = z.infer<typeof hotSeatStandingRowViewSchema>;

const responseBase = z.object({
  schemaVersion: z.literal(HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION),
  requestId: boundedRequestId,
});

export const hotSeatWorkerMessageSchema = z.discriminatedUnion('type', [
  responseBase.extend({
    type: z.literal('hot-seat-warmed'),
  }),
  responseBase.extend({
    type: z.literal('hot-seat-created'),
    state: hotSeatStateSchema,
    stateToken: stateTokenSchema.optional(),
  }),
  responseBase.extend({
    type: z.literal('hot-seat-dispatched'),
    state: hotSeatStateSchema,
    stateToken: stateTokenSchema.optional(),
    result: hotSeatCommandResultSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-draft-board'),
    board: hotSeatDraftBoardViewSchema.nullable(),
  }),
  responseBase.extend({
    type: z.literal('hot-seat-lottery-view'),
    view: hotSeatLotteryRevealViewSchema.nullable(),
  }),
  responseBase.extend({
    type: z.literal('hot-seat-trade-block'),
    block: hotSeatTradeBlockSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-shop-trade'),
    offers: z.array(tradeOfferSchema).max(5),
  }),
  responseBase.extend({
    type: z.literal('hot-seat-trade-evaluation'),
    evaluation: hotSeatTradeEvaluationViewSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-draft-trade-preview'),
    preview: hotSeatDraftTradePreviewViewSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-trade-counters'),
    counters: z.array(hotSeatTradeCounterSchema).max(10),
  }),
  responseBase.extend({
    type: z.literal('hot-seat-rotation'),
    projection: hotSeatRotationProjectionSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-cap-summary'),
    summary: hotSeatCapSummarySchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-standings'),
    east: z.array(hotSeatStandingRowViewSchema).max(30),
    west: z.array(hotSeatStandingRowViewSchema).max(30),
  }),
  responseBase.extend({
    type: z.literal('hot-seat-offseason-board'),
    board: hotSeatOffseasonBoardSchema.nullable(),
  }),
  responseBase.extend({
    type: z.literal('hot-seat-offseason-offer-preview'),
    result: hotSeatOffseasonOfferResultSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-patience-board'),
    board: hotSeatPatienceBoardSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-seat-outlook'),
    outlook: hotSeatSeatOutlookSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-outcome-view'),
    view: hotSeatOutcomeViewSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-wire-feed'),
    feed: wireFeedSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-error'),
    code: z.enum(['cancelled', 'invalid-query', 'assets-unavailable', 'internal']),
    message: z.string().min(1).max(512),
  }),
]);
export type HotSeatWorkerMessage = z.infer<typeof hotSeatWorkerMessageSchema>;
export type HotSeatWorkerErrorCode = Extract<
  HotSeatWorkerMessage,
  { type: 'hot-seat-error' }
>['code'];

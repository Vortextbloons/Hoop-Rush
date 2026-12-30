import { z } from 'zod';
import { franchiseIdSchema, idSchema, playerIdSchema, seedSchema } from './ids.ts';
import { hotSeatCommandResultSchema, hotSeatCommandSchema } from './hot-seat-commands.ts';
import {
  hotSeatDraftOrderSlotSchema,
  hotSeatDraftPickResultSchema,
  hotSeatScenarioIdSchema,
  hotSeatStateSchema,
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

export const hotSeatDispatchRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-dispatch'),
  state: hotSeatStateSchema,
  command: hotSeatCommandSchema,
  nowIso: isoDateTime,
});
export type HotSeatDispatchWorkerRequest = z.infer<typeof hotSeatDispatchRequestSchema>;

const queryBase = workerBase;

export const hotSeatDraftBoardQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-draft-board-query'),
  state: hotSeatStateSchema,
});
export type HotSeatDraftBoardQuery = z.infer<typeof hotSeatDraftBoardQuerySchema>;

export const hotSeatLotteryViewQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-lottery-view-query'),
  state: hotSeatStateSchema,
});

export const hotSeatTradeBlockQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-trade-block-query'),
  state: hotSeatStateSchema,
});

export const hotSeatShopTradeQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-shop-trade-query'),
  state: hotSeatStateSchema,
  shopRequest: hotSeatTradeShopRequestSchema,
});

export const hotSeatTradeEvaluationQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-trade-evaluation-query'),
  state: hotSeatStateSchema,
  proposal: tradeProposalSchema,
});

export const hotSeatTradeCountersQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-trade-counters-query'),
  state: hotSeatStateSchema,
  proposal: tradeProposalSchema,
  maxCounters: z.number().int().min(1).max(10).optional(),
});

export const hotSeatRotationQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-rotation-query'),
  state: hotSeatStateSchema,
});

export const hotSeatCapSummaryQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-cap-summary-query'),
  state: hotSeatStateSchema,
});

export const hotSeatStandingsQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-standings-query'),
  state: hotSeatStateSchema,
});

export const hotSeatOffseasonBoardQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-offseason-board-query'),
  state: hotSeatStateSchema,
});

export const hotSeatOffseasonOfferPreviewQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-offseason-offer-preview-query'),
  state: hotSeatStateSchema,
  playerId: playerIdSchema,
  offer: z.object({
    contractType: offseasonContractTypeSchema,
    firstYearSalaryDollars: z.number().int().positive(),
    years: z.number().int().min(1).max(4),
    option: offseasonContractOptionSchema,
  }),
});
export type HotSeatOffseasonOfferPreviewQuery = z.infer<
  typeof hotSeatOffseasonOfferPreviewQuerySchema
>;

export const hotSeatPatienceBoardQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-patience-board-query'),
  state: hotSeatStateSchema,
});

export const hotSeatSeatOutlookQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-seat-outlook-query'),
  state: hotSeatStateSchema,
});

export const hotSeatOutcomeViewQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-outcome-view-query'),
  state: hotSeatStateSchema,
});

export const hotSeatWireFeedQuerySchema = queryBase.extend({
  type: z.literal('hot-seat-wire-feed-query'),
  state: hotSeatStateSchema,
  maxSparks: z.number().int().min(1).max(12).optional(),
});

export const hotSeatWorkerRequestSchema = z.discriminatedUnion('type', [
  hotSeatCreateRunRequestSchema,
  hotSeatDispatchRequestSchema,
  hotSeatDraftBoardQuerySchema,
  hotSeatLotteryViewQuerySchema,
  hotSeatTradeBlockQuerySchema,
  hotSeatShopTradeQuerySchema,
  hotSeatTradeEvaluationQuerySchema,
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
  entries: z.array(hotSeatDraftBoardEntrySchema).min(1).max(200),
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
  partnerAccepted: z.boolean(),
  acceptedByAll: z.boolean(),
});
export type HotSeatTradeEvaluationView = z.infer<typeof hotSeatTradeEvaluationViewSchema>;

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
    type: z.literal('hot-seat-created'),
    state: hotSeatStateSchema,
  }),
  responseBase.extend({
    type: z.literal('hot-seat-dispatched'),
    state: hotSeatStateSchema,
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

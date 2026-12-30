import { z } from 'zod';
import { franchiseIdSchema, idSchema, playerIdSchema, seasonKeySchema, seedSchema } from './ids.ts';
import { myNbaSetupSchema } from './mynba-setup.ts';
import { positionSchema } from './positions.ts';
import { hotSeatCommandResultSchema, hotSeatCommandSchema } from './hot-seat-commands.ts';
import {
  HOT_SEAT_MAX_PLAYER_MINUTES,
  hotSeatDraftOrderSlotSchema,
  hotSeatDraftPickResultSchema,
  hotSeatRoleExpectationSchema,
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
import { prospectPortraitDescriptorSchema } from './prospect-portrait.ts';
import { prospectHypeTagSchema } from './prospect-gen.ts';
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
  /** Rewrite catalog asset, loaded only for historical MyNBA starts/lists. */
  rewriteCatalogUrl: assetUrl.optional(),
});

export const hotSeatCreateMyNbaRunRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-create-my-nba-run'),
  setup: myNbaSetupSchema,
  runId: idSchema,
  runSeed: seedSchema,
  nowIso: isoDateTime,
});
export type HotSeatCreateMyNbaRunWorkerRequest = z.infer<typeof hotSeatCreateMyNbaRunRequestSchema>;

/** Stateless catalog lists for the MyNBA setup pickers (worker-loaded). */
export const hotSeatStartingSeasonsRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-starting-seasons-query'),
});
export type HotSeatStartingSeasonsQuery = z.infer<typeof hotSeatStartingSeasonsRequestSchema>;

export const hotSeatDraftPlayersRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-draft-players-query'),
  seasonKey: seasonKeySchema,
});
export type HotSeatDraftPlayersQuery = z.infer<typeof hotSeatDraftPlayersRequestSchema>;

export const hotSeatHistoricalScenariosRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-historical-scenarios-query'),
});
export type HotSeatHistoricalScenariosQuery = z.infer<
  typeof hotSeatHistoricalScenariosRequestSchema
>;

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

function queryRequest<const T extends string>(
  type: T,
): z.ZodObject<typeof workerBase.shape & { type: z.ZodLiteral<T> } & typeof stateRefFields>;
function queryRequest<const T extends string, S extends z.ZodRawShape>(
  type: T,
  shape: S,
): z.ZodObject<typeof workerBase.shape & { type: z.ZodLiteral<T> } & typeof stateRefFields & S>;
function queryRequest(type: string, shape?: z.ZodRawShape): unknown {
  return requireStateRef(
    queryBase.extend({
      type: z.literal(type),
      ...stateRefFields,
      ...(shape ?? {}),
    }),
  );
}

export const hotSeatDraftBoardQuerySchema = queryRequest('hot-seat-draft-board-query');
export type HotSeatDraftBoardQuery = z.infer<typeof hotSeatDraftBoardQuerySchema>;

export const hotSeatLotteryViewQuerySchema = queryRequest('hot-seat-lottery-view-query');

export const hotSeatTradeBlockQuerySchema = queryRequest('hot-seat-trade-block-query');

export const hotSeatShopTradeQuerySchema = queryRequest('hot-seat-shop-trade-query', {
  shopRequest: hotSeatTradeShopRequestSchema,
});

export const hotSeatTradeEvaluationQuerySchema = queryRequest('hot-seat-trade-evaluation-query', {
  proposal: tradeProposalSchema,
});

/** Draft-aware preview: prices live slots and future assets like execution would. */
export const hotSeatDraftTradePreviewQuerySchema = queryRequest(
  'hot-seat-draft-trade-preview-query',
  { proposal: tradeProposalSchema },
);
export type HotSeatDraftTradePreviewQuery = z.infer<typeof hotSeatDraftTradePreviewQuerySchema>;

export const hotSeatTradeCountersQuerySchema = queryRequest('hot-seat-trade-counters-query', {
  proposal: tradeProposalSchema,
  maxCounters: z.number().int().min(1).max(10).optional(),
});

export const hotSeatRotationQuerySchema = queryRequest('hot-seat-rotation-query');

export const hotSeatCapSummaryQuerySchema = queryRequest('hot-seat-cap-summary-query');

export const hotSeatStandingsQuerySchema = queryRequest('hot-seat-standings-query');

export const hotSeatOffseasonBoardQuerySchema = queryRequest('hot-seat-offseason-board-query');

export const hotSeatOffseasonOfferPreviewQuerySchema = queryRequest(
  'hot-seat-offseason-offer-preview-query',
  {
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
  },
);
export type HotSeatOffseasonOfferPreviewQuery = z.infer<
  typeof hotSeatOffseasonOfferPreviewQuerySchema
>;

export const hotSeatPatienceBoardQuerySchema = queryRequest('hot-seat-patience-board-query');

export const hotSeatSeatOutlookQuerySchema = queryRequest('hot-seat-seat-outlook-query');

export const hotSeatOutcomeViewQuerySchema = queryRequest('hot-seat-outcome-view-query');

export const hotSeatWireFeedQuerySchema = queryRequest('hot-seat-wire-feed-query', {
  maxSparks: z.number().int().min(1).max(12).optional(),
});

export const hotSeatWorkerRequestSchema = z.discriminatedUnion('type', [
  hotSeatCreateMyNbaRunRequestSchema,
  hotSeatStartingSeasonsRequestSchema,
  hotSeatDraftPlayersRequestSchema,
  hotSeatHistoricalScenariosRequestSchema,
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
  /** Dealt deck portrait for synthetic prospects (historicals resolve photos). */
  portrait: prospectPortraitDescriptorSchema.optional(),
  /**
   * Generated-profile flavor for synthetic prospects (nickname, hometown,
   * bio, flags, comps). Absent on historical prospects and older boards.
   * Hidden career arc/intentionally-hidden fields are never included.
   */
  nickname: z.string().min(1).max(64).nullable().optional(),
  hometown: z.string().min(1).max(64).optional(),
  country: z.string().min(1).max(48).optional(),
  hypeTag: prospectHypeTagSchema.optional(),
  scoutingBio: z.string().min(1).max(180).optional(),
  greenFlag: z.string().min(1).max(96).optional(),
  redFlag: z.string().min(1).max(96).optional(),
  shadesOf: z.array(z.string().min(1).max(64)).min(1).max(2).optional(),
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

/** One team choice in the MyNBA season/team picker. */
export const hotSeatStartingSeasonTeamSchema = z.object({
  teamId: franchiseIdSchema,
  name: z.string().min(1).max(96),
});
export type HotSeatStartingSeasonTeam = z.infer<typeof hotSeatStartingSeasonTeamSchema>;

export const hotSeatStartingSeasonSchema = z.object({
  seasonKey: seasonKeySchema,
  teams: z.array(hotSeatStartingSeasonTeamSchema).min(1).max(30),
});
export type HotSeatStartingSeason = z.infer<typeof hotSeatStartingSeasonSchema>;

/** One fantasy-draft pool row (primary position plus every playable slot). */
export const hotSeatDraftPlayerViewSchema = z.object({
  playerId: playerIdSchema,
  name: z.string().min(1).max(96),
  displayName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  position: positionSchema,
  playable: z.array(positionSchema).min(1).max(5),
  overall: z.number().int().min(0).max(100),
  /** Simulation-dollar salary the run builder will assign (fantasy preview). */
  salaryDollars: z.number().int().nonnegative().optional(),
});
export type HotSeatDraftPlayerView = z.infer<typeof hotSeatDraftPlayerViewSchema>;

/** One historical (Rewrite) season choice for the MyNBA setup shelf. */
export const hotSeatHistoricalScenarioSummarySchema = z.object({
  scenarioId: z.string().min(1).max(64),
  seasonKey: seasonKeySchema,
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  title: z.string().min(1).max(128),
  premise: z.string().min(1).max(512),
});
export type HotSeatHistoricalScenarioSummary = z.infer<
  typeof hotSeatHistoricalScenarioSummarySchema
>;

const responseBase = z.object({
  schemaVersion: z.literal(HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION),
  requestId: boundedRequestId,
});

function queryResponse<const T extends string, S extends z.ZodRawShape>(
  type: T,
  shape: S,
): z.ZodObject<typeof responseBase.shape & { type: z.ZodLiteral<T> } & S> {
  return responseBase.extend({ type: z.literal(type), ...shape });
}

export const hotSeatWorkerMessageSchema = z.discriminatedUnion('type', [
  queryResponse('hot-seat-warmed', {}),
  queryResponse('hot-seat-created', {
    state: hotSeatStateSchema,
    stateToken: stateTokenSchema.optional(),
  }),
  queryResponse('hot-seat-dispatched', {
    state: hotSeatStateSchema,
    stateToken: stateTokenSchema.optional(),
    result: hotSeatCommandResultSchema,
  }),
  queryResponse('hot-seat-draft-board', { board: hotSeatDraftBoardViewSchema.nullable() }),
  queryResponse('hot-seat-lottery-view', { view: hotSeatLotteryRevealViewSchema.nullable() }),
  queryResponse('hot-seat-trade-block', { block: hotSeatTradeBlockSchema }),
  queryResponse('hot-seat-shop-trade', { offers: z.array(tradeOfferSchema).max(5) }),
  queryResponse('hot-seat-trade-evaluation', { evaluation: hotSeatTradeEvaluationViewSchema }),
  queryResponse('hot-seat-draft-trade-preview', { preview: hotSeatDraftTradePreviewViewSchema }),
  queryResponse('hot-seat-trade-counters', {
    counters: z.array(hotSeatTradeCounterSchema).max(10),
  }),
  queryResponse('hot-seat-rotation', { projection: hotSeatRotationProjectionSchema }),
  queryResponse('hot-seat-cap-summary', { summary: hotSeatCapSummarySchema }),
  queryResponse('hot-seat-standings', {
    east: z.array(hotSeatStandingRowViewSchema).max(30),
    west: z.array(hotSeatStandingRowViewSchema).max(30),
  }),
  queryResponse('hot-seat-offseason-board', { board: hotSeatOffseasonBoardSchema.nullable() }),
  queryResponse('hot-seat-offseason-offer-preview', { result: hotSeatOffseasonOfferResultSchema }),
  queryResponse('hot-seat-patience-board', { board: hotSeatPatienceBoardSchema }),
  queryResponse('hot-seat-seat-outlook', { outlook: hotSeatSeatOutlookSchema }),
  queryResponse('hot-seat-outcome-view', { view: hotSeatOutcomeViewSchema }),
  queryResponse('hot-seat-wire-feed', { feed: wireFeedSchema }),
  queryResponse('hot-seat-starting-seasons', {
    seasons: z.array(hotSeatStartingSeasonSchema).max(100),
  }),
  queryResponse('hot-seat-draft-players', {
    players: z.array(hotSeatDraftPlayerViewSchema).max(1000),
  }),
  queryResponse('hot-seat-historical-scenarios', {
    scenarios: z.array(hotSeatHistoricalScenarioSummarySchema).max(64),
  }),
  queryResponse('hot-seat-error', {
    code: z.enum(['cancelled', 'invalid-query', 'assets-unavailable', 'internal']),
    message: z.string().min(1).max(512),
  }),
]);
export type HotSeatWorkerMessage = z.infer<typeof hotSeatWorkerMessageSchema>;
export type HotSeatWorkerErrorCode = Extract<
  HotSeatWorkerMessage,
  { type: 'hot-seat-error' }
>['code'];

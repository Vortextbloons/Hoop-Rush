import { z } from 'zod';
import { franchiseIdSchema, idSchema, playerIdSchema, seasonKeySchema, seedSchema } from './ids.ts';
import { universeSetupSchema } from './franchise-universe-setup.ts';
import { positionSchema } from './positions.ts';
import { universeCommandResultSchema, universeCommandSchema } from './universe-commands.ts';
import {
  UNIVERSE_MAX_PLAYER_MINUTES,
  universeDraftOrderSlotSchema,
  universeDraftPickResultSchema,
  universeRoleExpectationSchema,
  universeScoutReportSchema,
  universeStateSchema,
  universeSummerLeagueLineSchema,
} from './universe.ts';
import {
  universeCapSummarySchema,
  universeLotteryRevealViewSchema,
  universeOffseasonBoardSchema,
  universeOffseasonOfferResultSchema,
  hotSeatOutcomeViewSchema,
  universePatienceBoardSchema,
  universeRotationProjectionSchema,
  hotSeatSeatOutlookSchema,
  universeTradeBlockSchema,
  universeTradeCounterSchema,
  universeTradeShopRequestSchema,
} from './universe-gameplay.ts';
import { tradeGmPersonalitySchema, tradeOfferSchema, tradeProposalSchema } from './trade.ts';
import { scoutedProspectSchema, scoutingLevelSchema } from './draft-lab.ts';
import { prospectPortraitDescriptorSchema } from './prospect-portrait.ts';
import { prospectHypeTagSchema } from './prospect-gen.ts';
import { wireFeedSchema } from './story-sparks.ts';
import { offseasonContractOptionSchema, offseasonContractTypeSchema } from './offseason.ts';

export const UNIVERSE_WORKER_WIRE_SCHEMA_VERSION = 1 as const;

const boundedRequestId = z.string().min(1).max(64);
const assetUrl = z.string().min(1).max(2048);
const isoDateTime = z.string().min(1).max(64);
const stateTokenSchema = z.string().min(1).max(128);
const stateRefFields = {
  state: universeStateSchema.optional(),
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
  schemaVersion: z.literal(UNIVERSE_WORKER_WIRE_SCHEMA_VERSION),
  requestId: boundedRequestId,
  catalogUrl: assetUrl,
  manifestUrl: assetUrl,
});

export const universeCreateUniverseRunRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-create-my-nba-run'),
  setup: universeSetupSchema,
  runId: idSchema,
  runSeed: seedSchema,
  nowIso: isoDateTime,
});
export type UniverseCreateUniverseRunWorkerRequest = z.infer<
  typeof universeCreateUniverseRunRequestSchema
>;

/** Stateless catalog lists for the MyNBA setup pickers (worker-loaded). */
export const universeStartingSeasonsRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-starting-seasons-query'),
});
export type UniverseStartingSeasonsQuery = z.infer<typeof universeStartingSeasonsRequestSchema>;

export const universeDraftPlayersRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-draft-players-query'),
  seasonKey: seasonKeySchema,
});
export type UniverseDraftPlayersQuery = z.infer<typeof universeDraftPlayersRequestSchema>;

export const universeWarmRequestSchema = workerBase.extend({
  type: z.literal('hot-seat-warm'),
  seasonYear: z.number().int().min(1900).max(2100).optional(),
  loadCatalog: z.boolean().optional(),
});
export type UniverseWarmWorkerRequest = z.infer<typeof universeWarmRequestSchema>;

export const universeDispatchRequestSchema = requireStateRef(
  workerBase.extend({
    type: z.literal('hot-seat-dispatch'),
    ...stateRefFields,
    command: universeCommandSchema,
    nowIso: isoDateTime,
  }),
);
export type UniverseDispatchWorkerRequest = z.infer<typeof universeDispatchRequestSchema>;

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

export const universeDraftBoardQuerySchema = queryRequest('hot-seat-draft-board-query');
export type UniverseDraftBoardQuery = z.infer<typeof universeDraftBoardQuerySchema>;

export const universeLotteryViewQuerySchema = queryRequest('hot-seat-lottery-view-query');

export const universeTradeBlockQuerySchema = queryRequest('hot-seat-trade-block-query');

export const universeShopTradeQuerySchema = queryRequest('hot-seat-shop-trade-query', {
  shopRequest: universeTradeShopRequestSchema,
});

export const universeTradeEvaluationQuerySchema = queryRequest('hot-seat-trade-evaluation-query', {
  proposal: tradeProposalSchema,
});

/** Draft-aware preview: prices live slots and future assets like execution would. */
export const universeDraftTradePreviewQuerySchema = queryRequest(
  'hot-seat-draft-trade-preview-query',
  { proposal: tradeProposalSchema },
);
export type UniverseDraftTradePreviewQuery = z.infer<typeof universeDraftTradePreviewQuerySchema>;

export const universeTradeCountersQuerySchema = queryRequest('hot-seat-trade-counters-query', {
  proposal: tradeProposalSchema,
  maxCounters: z.number().int().min(1).max(10).optional(),
});

export const universeRotationQuerySchema = queryRequest('hot-seat-rotation-query');

export const universeCapSummaryQuerySchema = queryRequest('hot-seat-cap-summary-query');

export const universeStandingsQuerySchema = queryRequest('hot-seat-standings-query');

export const universeOffseasonBoardQuerySchema = queryRequest('hot-seat-offseason-board-query');

export const universeOffseasonOfferPreviewQuerySchema = queryRequest(
  'hot-seat-offseason-offer-preview-query',
  {
    playerId: playerIdSchema,
    offer: z.object({
      contractType: offseasonContractTypeSchema,
      firstYearSalaryDollars: z.number().int().positive(),
      years: z.number().int().min(1).max(5),
      option: offseasonContractOptionSchema,
      role: universeRoleExpectationSchema.optional(),
      minutes: z.number().int().min(0).max(UNIVERSE_MAX_PLAYER_MINUTES).optional(),
      raisePercent: z.number().min(0).max(8).optional(),
      noTradeClause: z.boolean().optional(),
    }),
  },
);
export type UniverseOffseasonOfferPreviewQuery = z.infer<
  typeof universeOffseasonOfferPreviewQuerySchema
>;

export const universePatienceBoardQuerySchema = queryRequest('hot-seat-patience-board-query');

export const hotSeatSeatOutlookQuerySchema = queryRequest('hot-seat-seat-outlook-query');

export const hotSeatOutcomeViewQuerySchema = queryRequest('hot-seat-outcome-view-query');

export const universeWireFeedQuerySchema = queryRequest('hot-seat-wire-feed-query', {
  maxSparks: z.number().int().min(1).max(12).optional(),
});

export const universeWorkerRequestSchema = z.discriminatedUnion('type', [
  universeCreateUniverseRunRequestSchema,
  universeStartingSeasonsRequestSchema,
  universeDraftPlayersRequestSchema,
  universeWarmRequestSchema,
  universeDispatchRequestSchema,
  universeDraftBoardQuerySchema,
  universeLotteryViewQuerySchema,
  universeTradeBlockQuerySchema,
  universeShopTradeQuerySchema,
  universeTradeEvaluationQuerySchema,
  universeDraftTradePreviewQuerySchema,
  universeTradeCountersQuerySchema,
  universeRotationQuerySchema,
  universeCapSummaryQuerySchema,
  universeStandingsQuerySchema,
  universeOffseasonBoardQuerySchema,
  universeOffseasonOfferPreviewQuerySchema,
  universePatienceBoardQuerySchema,
  hotSeatSeatOutlookQuerySchema,
  hotSeatOutcomeViewQuerySchema,
  universeWireFeedQuerySchema,
  z.object({
    schemaVersion: z.literal(UNIVERSE_WORKER_WIRE_SCHEMA_VERSION),
    requestId: boundedRequestId,
    type: z.literal('hot-seat-cancel'),
    targetRequestId: boundedRequestId,
  }),
]);
export type UniverseWorkerRequest = z.infer<typeof universeWorkerRequestSchema>;
export type UniverseWorkerCancelRequest = Extract<
  UniverseWorkerRequest,
  { type: 'hot-seat-cancel' }
>;

/** One scouted board row: the scouted view only, never true ratings. */
export const universeDraftBoardEntrySchema = z.object({
  scouted: scoutedProspectSchema,
  historicalPlayerId: z.string().min(1).max(80).optional(),
  drafted: z.boolean(),
  draftedPickNumber: z.number().int().min(1).max(60).nullable(),
  /** Fogged identity report (strengths, character, health, combine). */
  report: universeScoutReportSchema.optional(),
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
export type UniverseDraftBoardEntry = z.infer<typeof universeDraftBoardEntrySchema>;

export const universeDraftBoardViewSchema = z.object({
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
  order: z.array(universeDraftOrderSlotSchema).min(2).max(60),
  picks: z.array(universeDraftPickResultSchema).max(60),
  entries: z.array(universeDraftBoardEntrySchema).min(1).max(220),
  summerLeagueInviteIds: z.array(z.string().min(1).max(80)).max(10).optional(),
  summerLeagueLines: z.array(universeSummerLeagueLineSchema).max(10).optional(),
  udfaSignedProspectIds: z.array(z.string().min(1).max(80)).max(3).optional(),
  /** Picks the user owns in the live order (for draft-night trades). */
  userPickIds: z.array(z.string().min(1).max(80)).max(60).optional(),
  /** Real historical prospects in this class (0 for a fully synthetic class). */
  historicalProspectCount: z.number().int().min(0).max(60).optional(),
});
export type UniverseDraftBoardView = z.infer<typeof universeDraftBoardViewSchema>;

const tradeRefsSchema = z.object({
  playerIds: z.array(playerIdSchema).max(15),
  assetIds: z.array(z.string().min(1).max(80)).max(15),
});

export const universeTeamTradeEvaluationViewSchema = z.object({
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
export type UniverseTeamTradeEvaluationView = z.infer<typeof universeTeamTradeEvaluationViewSchema>;

export const universeTradeEvaluationViewSchema = z.object({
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
  user: universeTeamTradeEvaluationViewSchema.nullable(),
  partner: universeTeamTradeEvaluationViewSchema.nullable(),
  others: z.array(universeTeamTradeEvaluationViewSchema).max(2).default([]),
  partnerAccepted: z.boolean(),
  acceptedByAll: z.boolean(),
});
export type UniverseTradeEvaluationView = z.infer<typeof universeTradeEvaluationViewSchema>;

/** Read-only draft-night package verdict (same gates as execution). */
export const universeDraftTradePreviewViewSchema = z.object({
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
export type UniverseDraftTradePreviewView = z.infer<typeof universeDraftTradePreviewViewSchema>;

export const universeStandingRowViewSchema = z.object({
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
export type UniverseStandingRowView = z.infer<typeof universeStandingRowViewSchema>;

/** One team choice in the MyNBA season/team picker. */
export const universeStartingSeasonTeamSchema = z.object({
  teamId: franchiseIdSchema,
  name: z.string().min(1).max(96),
  /** Catalog star preview so the picker choice is informed; optional for older producers. */
  starPlayerName: z.string().min(1).max(96).nullable().optional(),
  topOverall: z.number().min(0).max(100).nullable().optional(),
  coreOverall: z.number().min(0).max(100).nullable().optional(),
});
export type UniverseStartingSeasonTeam = z.infer<typeof universeStartingSeasonTeamSchema>;

export const universeStartingSeasonSchema = z.object({
  seasonKey: seasonKeySchema,
  teams: z.array(universeStartingSeasonTeamSchema).min(1).max(30),
});
export type UniverseStartingSeason = z.infer<typeof universeStartingSeasonSchema>;

/** One fantasy-draft pool row (primary position plus every playable slot). */
export const universeDraftPlayerViewSchema = z.object({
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
export type UniverseDraftPlayerView = z.infer<typeof universeDraftPlayerViewSchema>;

const responseBase = z.object({
  schemaVersion: z.literal(UNIVERSE_WORKER_WIRE_SCHEMA_VERSION),
  requestId: boundedRequestId,
});

function queryResponse<const T extends string, S extends z.ZodRawShape>(
  type: T,
  shape: S,
): z.ZodObject<typeof responseBase.shape & { type: z.ZodLiteral<T> } & S> {
  return responseBase.extend({ type: z.literal(type), ...shape });
}

export const universeWorkerMessageSchema = z.discriminatedUnion('type', [
  queryResponse('hot-seat-warmed', {}),
  queryResponse('hot-seat-created', {
    state: universeStateSchema,
    stateToken: stateTokenSchema.optional(),
  }),
  queryResponse('hot-seat-dispatched', {
    state: universeStateSchema,
    stateToken: stateTokenSchema.optional(),
    result: universeCommandResultSchema,
  }),
  queryResponse('hot-seat-draft-board', { board: universeDraftBoardViewSchema.nullable() }),
  queryResponse('hot-seat-lottery-view', { view: universeLotteryRevealViewSchema.nullable() }),
  queryResponse('hot-seat-trade-block', { block: universeTradeBlockSchema }),
  queryResponse('hot-seat-shop-trade', { offers: z.array(tradeOfferSchema).max(5) }),
  queryResponse('hot-seat-trade-evaluation', { evaluation: universeTradeEvaluationViewSchema }),
  queryResponse('hot-seat-draft-trade-preview', { preview: universeDraftTradePreviewViewSchema }),
  queryResponse('hot-seat-trade-counters', {
    counters: z.array(universeTradeCounterSchema).max(10),
  }),
  queryResponse('hot-seat-rotation', { projection: universeRotationProjectionSchema }),
  queryResponse('hot-seat-cap-summary', { summary: universeCapSummarySchema }),
  queryResponse('hot-seat-standings', {
    east: z.array(universeStandingRowViewSchema).max(30),
    west: z.array(universeStandingRowViewSchema).max(30),
  }),
  queryResponse('hot-seat-offseason-board', { board: universeOffseasonBoardSchema.nullable() }),
  queryResponse('hot-seat-offseason-offer-preview', { result: universeOffseasonOfferResultSchema }),
  queryResponse('hot-seat-patience-board', { board: universePatienceBoardSchema }),
  queryResponse('hot-seat-seat-outlook', { outlook: hotSeatSeatOutlookSchema }),
  queryResponse('hot-seat-outcome-view', { view: hotSeatOutcomeViewSchema }),
  queryResponse('hot-seat-wire-feed', { feed: wireFeedSchema }),
  queryResponse('hot-seat-starting-seasons', {
    seasons: z.array(universeStartingSeasonSchema).max(100),
  }),
  queryResponse('hot-seat-draft-players', {
    players: z.array(universeDraftPlayerViewSchema).max(1000),
  }),
  queryResponse('hot-seat-error', {
    code: z.enum(['cancelled', 'invalid-query', 'assets-unavailable', 'internal']),
    message: z.string().min(1).max(512),
  }),
]);
export type UniverseWorkerMessage = z.infer<typeof universeWorkerMessageSchema>;
export type UniverseWorkerErrorCode = Extract<
  UniverseWorkerMessage,
  { type: 'hot-seat-error' }
>['code'];

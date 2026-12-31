import { z } from 'zod';
import { franchiseTimelineSchema } from './universe-systems.ts';
import { universeTrainingFocusSchema, universeTrainingIntensitySchema } from './universe-coaching.ts';
import { tradeGmPersonalitySchema } from './trade.ts';

/**
 * Serialized memory for the in-game living franchise AI. Persisted on
 * `UniverseState.livingAi` for standard Hot Seat, Franchise, and Fantasy
 * Draft runs; one-season Historical challenges omit it. Every field is
 * plain JSON so saves, workers, and reloads reconstruct the same runtime.
 */
const snapshotIdSchema = z.string().min(1).max(64);

const focusMetricRecordSchema = z.object({
  shooting: z.number(),
  defense: z.number(),
  playmaking: z.number(),
  rebounding: z.number(),
  athleticism: z.number(),
  iq: z.number(),
});

export const universeLivingAiPlanSchema = z.object({
  teamId: snapshotIdSchema,
  timeline: franchiseTimelineSchema,
  baseTimeline: franchiseTimelineSchema,
  timelineReason: z.string().max(240),
  gmPersonality: tradeGmPersonalitySchema,
  trainingIntensity: universeTrainingIntensitySchema,
  trainingFocus: universeTrainingFocusSchema.nullable(),
  developmentPlayerId: snapshotIdSchema.nullable(),
  rotationSize: z.number().int().min(5).max(15),
  seller: z.boolean(),
  buyer: z.boolean(),
  wins: z.number().int().min(0).max(200),
  losses: z.number().int().min(0).max(200),
  winPct: z.number().min(0).max(1),
  last10Pct: z.number().min(0).max(1),
});
const teamTimelineSchema = z.object({ teamId: snapshotIdSchema, timeline: franchiseTimelineSchema });

const teamRanksSchema = z.object({ teamId: snapshotIdSchema, rank: z.number().int().min(1).max(64) });

const playerCountSchema = z.object({ playerId: snapshotIdSchema, count: z.number().int().min(0).max(999) });

const teamCountSchema = z.object({ teamId: snapshotIdSchema, count: z.number().int().min(0).max(999) });

const teamSlotSchema = z.object({ teamId: snapshotIdSchema, slot: z.number().int().min(0).max(500) });

const teamTrainingKeySchema = z.object({ teamId: snapshotIdSchema, key: z.string().max(200) });

export const UNIVERSE_ORG_DIRECTIONS = ['build-around-youth', 'contend-now', 'retool', 'cap-reset', 'evaluate'] as const;
export const universeOrgDirectionSchema = z.enum(UNIVERSE_ORG_DIRECTIONS);
export type UniverseOrgDirection = z.infer<typeof universeOrgDirectionSchema>;

export const UNIVERSE_CHAMPIONSHIP_WINDOWS = ['open', 'closing', 'emerging', 'rebuilding', 'stalled'] as const;
export const universeChampionshipWindowSchema = z.enum(UNIVERSE_CHAMPIONSHIP_WINDOWS);
export type UniverseChampionshipWindow = z.infer<typeof universeChampionshipWindowSchema>;

export const UNIVERSE_TRADE_AVAILABILITY_TIERS = [
  'cornerstone',
  'transformative-only',
  'listening',
  'actively-shopping',
  'must-move',
  'salary-dump',
] as const;
export const universeTradeAvailabilityTierSchema = z.enum(UNIVERSE_TRADE_AVAILABILITY_TIERS);
export type UniverseTradeAvailabilityTier = z.infer<typeof universeTradeAvailabilityTierSchema>;

export const universeOrganizationalPlanSchema = z.object({
  teamId: snapshotIdSchema,
  direction: universeOrgDirectionSchema,
  startedSeasonYear: z.number().int().min(1900).max(2200),
  evaluationYear: z.number().int().min(1900).max(2200),
  protectedPlayerIds: z.array(snapshotIdSchema).max(6),
  patienceRemaining: z.number().int().min(0).max(6),
  primaryNeed: z.string().min(1).max(64),
  championshipWindow: universeChampionshipWindowSchema,
  expectedWins: z.number().int().min(0).max(82),
  lastSeasonWins: z.number().int().min(0).max(82).nullable(),
  directionSummary: z.string().min(1).max(200),
});
export type UniverseOrganizationalPlan = z.infer<typeof universeOrganizationalPlanSchema>;

export const universePreseasonExpectationSchema = z.object({
  teamId: snapshotIdSchema,
  expectedWins: z.number().int().min(0).max(82),
  expectedWinPct: z.number().min(0).max(1),
  label: z.string().min(1).max(80),
  window: universeChampionshipWindowSchema,
});
export type UniversePreseasonExpectation = z.infer<typeof universePreseasonExpectationSchema>;

export const universePlayerTradeAvailabilitySchema = z.object({
  playerId: snapshotIdSchema,
  teamId: snapshotIdSchema,
  tier: universeTradeAvailabilityTierSchema,
  reason: z.string().min(1).max(160),
});
export type UniversePlayerTradeAvailability = z.infer<typeof universePlayerTradeAvailabilitySchema>;

export const universeLivingAiSnapshotSchema = z.object({
  version: z.literal(1),
  seasonYear: z.number().int().min(1900).max(2200),
  baseTimelines: z.array(teamTimelineSchema).max(64),
  initialTalentRanks: z.array(teamRanksSchema).max(64),
  focusProfile: z.object({
    mean: focusMetricRecordSchema,
    sd: focusMetricRecordSchema,
    tendencyMean: z.object({ turnoverRate: z.number(), postUpRate: z.number(), isolationRate: z.number(), transitionRate: z.number() }),
  }),
  plans: z.array(universeLivingAiPlanSchema).max(64),
  signedPlayerIds: z.array(snapshotIdSchema).max(400),
  callupCounts: z.array(playerCountSchema).max(400),
  coveredInjuries: z.array(z.object({ teamId: snapshotIdSchema, playerIds: z.array(snapshotIdSchema).max(40) })).max(64),
  replacementForInjury: z
    .array(z.object({ teamId: snapshotIdSchema, pairs: z.array(z.tuple([snapshotIdSchema, snapshotIdSchema])).max(40) }))
    .max(64),
  lastRestSlots: z.array(z.object({ playerId: snapshotIdSchema, slot: z.number().int().min(0).max(500) })).max(400),
  tradePairs: z.array(z.string().max(200)).max(200),
  proposalKeys: z.array(z.string().max(4000)).max(200),
  acquiredPlayerIds: z.array(snapshotIdSchema).max(400),
  teamTradeCounts: z.array(teamCountSchema).max(64),
  seasonTradeCount: z.number().int().min(0).max(999),
  lastTimelineChangeSlots: z.array(teamSlotSchema).max(64),
  lastTrainingKeys: z.array(teamTrainingKeySchema).max(64),
  /** Multi-year organizational memory carried across season boundaries. */
  organizationalPlans: z.array(universeOrganizationalPlanSchema).max(64).optional(),
  /** Season-opening win expectations for every franchise. */
  preseasonExpectations: z.array(universePreseasonExpectationSchema).max(64).optional(),
  /** Notable player-specific trade availability classifications. */
  tradeAvailability: z.array(universePlayerTradeAvailabilitySchema).max(200).optional(),
});
export type UniverseLivingAiSnapshot = z.infer<typeof universeLivingAiSnapshotSchema>;

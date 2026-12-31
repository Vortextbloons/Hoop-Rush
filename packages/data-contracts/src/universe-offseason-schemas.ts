import { z } from 'zod';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import {
  offseasonContractOfferSchema,
  offseasonContractOptionSchema,
  offseasonExtensionSchema,
  offseasonMotivationSchema,
  offseasonOptionDecisionSchema,
  offseasonHardCapSchema,
  offseasonOptionTypeSchema,
  offseasonSigningSchema,
  offseasonWaveSchema,
  offseasonWaveSummarySchema,
} from './offseason.ts';
import { _shortName } from './hot-seat-core.ts';
import { hotSeatPlayerSchema } from './hot-seat-player.ts';
import {
  HOT_SEAT_MAX_PLAYER_MINUTES,
  hotSeatRoleExpectationSchema,
  hotSeatRolePromiseSchema,
} from './hot-seat-coaching.ts';

export const hotSeatOffseasonFreeAgentSchema = z.object({
  player: hotSeatPlayerSchema,
  incumbentTeamId: franchiseIdSchema,
  incumbentTeamName: _shortName,
  birdRights: z.boolean(),
  motivation: offseasonMotivationSchema,
  wave: offseasonWaveSchema,
  expectedSalaryDollars: z.number().int().positive(),
  franchisePatience: z.number().int().min(0).max(100),
});
export type HotSeatOffseasonFreeAgent = z.infer<typeof hotSeatOffseasonFreeAgentSchema>;

export const hotSeatOffseasonOptionPromptSchema = z.object({
  playerId: playerIdSchema,
  displayName: _shortName,
  teamId: franchiseIdSchema,
  optionType: offseasonOptionTypeSchema,
  salaryDollars: z.number().int().nonnegative(),
  recommendation: z.string().min(1).max(320),
});
export type HotSeatOffseasonOptionPrompt = z.infer<typeof hotSeatOffseasonOptionPromptSchema>;

export const HOT_SEAT_OFFSEASON_STAGES = [
  'options-and-extensions',
  'free-agency',
  'completed',
] as const;
export const hotSeatOffseasonStageSchema = z.enum(HOT_SEAT_OFFSEASON_STAGES);
export type HotSeatOffseasonStage = z.infer<typeof hotSeatOffseasonStageSchema>;

/**
 * The camp's counter-ask after a bid: the terms the agent says would get
 * the deal done. It is a negotiation position, not a legal contract — the
 * user still has to submit a bid the cap sheet accepts.
 */
export const hotSeatCounterAskSchema = z.object({
  salaryDollars: z.number().int().positive(),
  years: z.number().int().min(1).max(5),
  option: offseasonContractOptionSchema,
  role: hotSeatRoleExpectationSchema.optional(),
  minutes: z.number().int().min(0).max(HOT_SEAT_MAX_PLAYER_MINUTES).optional(),
  note: z.string().min(1).max(320),
});
export type HotSeatCounterAsk = z.infer<typeof hotSeatCounterAskSchema>;

export const HOT_SEAT_NEGOTIATION_STATUSES = [
  'meeting',
  'bid-live',
  'countered',
  'offer-sheet',
  'sign-and-trade',
  'matched',
  'won',
  'lost',
  'closed',
] as const;
export const hotSeatNegotiationStatusSchema = z.enum(HOT_SEAT_NEGOTIATION_STATUSES);
export type HotSeatNegotiationStatus = z.infer<typeof hotSeatNegotiationStatusSchema>;

/**
 * One agent negotiation thread between the user club and a free agent's
 * camp. Persisted on the offseason session (optional there so pre-negotiation
 * saves parse unchanged); the accepted bid's role promise is promoted onto
 * `HotSeatState.rolePromises` when the player actually signs.
 */
export const hotSeatNegotiationSchema = z.object({
  playerId: playerIdSchema,
  teamId: franchiseIdSchema,
  status: hotSeatNegotiationStatusSchema,
  meetings: z.number().int().min(0).max(20),
  revisedBids: z.number().int().min(0).max(20),
  lastDay: z.number().int().min(0).max(60),
  rolePromise: hotSeatRolePromiseSchema.optional(),
  counterAsk: hotSeatCounterAskSchema.optional(),
  agentNote: z.string().min(1).max(320),
});
export type HotSeatNegotiation = z.infer<typeof hotSeatNegotiationSchema>;

/** Which free agents each market day has already processed (day-by-day FA). */
export const hotSeatDailySigningSchema = z.object({
  playerId: playerIdSchema,
  day: z.number().int().min(0).max(60),
  teamId: franchiseIdSchema.nullable(),
  kind: z.enum(['signing', 'sign-and-trade', 'rfa-match']),
});
export type HotSeatDailySigning = z.infer<typeof hotSeatDailySigningSchema>;

/** Running totals for the wave currently being resolved day by day. */
export const hotSeatWaveProgressSchema = z.object({
  wave: offseasonWaveSchema,
  processedCount: z.number().int().min(0).max(400),
  offerCount: z.number().int().min(0).max(10000),
  signingCount: z.number().int().min(0).max(400),
  totalGuaranteedDollars: z.number().int().min(0),
});
export type HotSeatWaveProgress = z.infer<typeof hotSeatWaveProgressSchema>;

/** Season-scoped hard-cap lock acquired outside the payroll tier (e.g. sign-and-trade). */
export const hotSeatHardCapLockSchema = z.object({
  teamId: franchiseIdSchema,
  seasonKey: seasonKeySchema,
  hardCap: offseasonHardCapSchema,
  reason: z.string().min(1).max(240).optional(),
});
export type HotSeatHardCapLock = z.infer<typeof hotSeatHardCapLockSchema>;

/**
 * A first-round pick frozen by the second-apron penalty: the original
 * team's pick for `draftYear` drops to the end of round one and cannot
 * be traded while the freeze is active. Persisted so the freeze survives
 * reloads and keeps applying after payroll dips below the second apron.
 */
export const hotSeatFrozenFirstPickSchema = z.object({
  originalTeamId: franchiseIdSchema,
  draftYear: z.number().int().min(1900).max(2100),
});
export type HotSeatFrozenFirstPick = z.infer<typeof hotSeatFrozenFirstPickSchema>;

export const hotSeatOffseasonStateSchema = z.object({
  optionDecisions: z.array(offseasonOptionDecisionSchema),
  extensions: z.array(offseasonExtensionSchema),
  signings: z.array(offseasonSigningSchema),
  waves: z.array(offseasonWaveSummarySchema),
  expiredPlayerIds: z.array(playerIdSchema),
  unsignedPlayerIds: z.array(playerIdSchema),
  completed: z.boolean(),
  stage: hotSeatOffseasonStageSchema.default('completed'),
  delegated: z.boolean().default(false),
  pendingOptions: z.array(hotSeatOffseasonOptionPromptSchema).max(30).default([]),
  freeAgents: z.array(hotSeatOffseasonFreeAgentSchema).max(400).default([]),
  userOffers: z.array(offseasonContractOfferSchema).max(60).default([]),
  freeAgencyDay: z.number().int().min(0).max(60).optional(),
  negotiations: z.array(hotSeatNegotiationSchema).max(60).optional(),
  dailySignings: z.array(hotSeatDailySigningSchema).max(400).optional(),
  dayProcessedPlayerIds: z.array(playerIdSchema).max(400).optional(),
  waveProgress: hotSeatWaveProgressSchema.optional(),
});
export type HotSeatOffseasonState = z.infer<typeof hotSeatOffseasonStateSchema>;

export const hotSeatRetirementRecordSchema = z.object({
  playerId: playerIdSchema,
  displayName: _shortName,
  teamId: franchiseIdSchema.nullable(),
  age: z.number().int().min(16).max(60),
  overall: z.number().int().min(0).max(100),
  seasonKey: seasonKeySchema,
  reason: z.string().min(1).max(120).optional(),
});
export type HotSeatRetirementRecord = z.infer<typeof hotSeatRetirementRecordSchema>;

export const hotSeatProgressionStateSchema = z.object({
  completed: z.boolean(),
  retirements: z.array(hotSeatRetirementRecordSchema),
});
export type HotSeatProgressionState = z.infer<typeof hotSeatProgressionStateSchema>;

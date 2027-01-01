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
import { _shortName } from './universe-core.ts';
import { universePlayerSchema } from './universe-player.ts';
import { UNIVERSE_MAX_PLAYER_MINUTES, universeRoleExpectationSchema, universeRolePromiseSchema } from './universe-coaching.ts';

export const universeOffseasonFreeAgentSchema = z.object({
  player: universePlayerSchema,
  incumbentTeamId: franchiseIdSchema,
  incumbentTeamName: _shortName,
  birdRights: z.boolean(),
  motivation: offseasonMotivationSchema,
  wave: offseasonWaveSchema,
  expectedSalaryDollars: z.number().int().positive(),
  franchisePatience: z.number().int().min(0).max(100),
});
export type UniverseOffseasonFreeAgent = z.infer<typeof universeOffseasonFreeAgentSchema>;

export const universeOffseasonOptionPromptSchema = z.object({
  playerId: playerIdSchema,
  displayName: _shortName,
  teamId: franchiseIdSchema,
  optionType: offseasonOptionTypeSchema,
  salaryDollars: z.number().int().nonnegative(),
  recommendation: z.string().min(1).max(320),
});
export type UniverseOffseasonOptionPrompt = z.infer<typeof universeOffseasonOptionPromptSchema>;

export const UNIVERSE_OFFSEASON_STAGES = ['options-and-extensions', 'free-agency', 'completed'] as const;
export const universeOffseasonStageSchema = z.enum(UNIVERSE_OFFSEASON_STAGES);
/**
 * The camp's counter-ask after a bid: the terms the agent says would get
 * the deal done. It is a negotiation position, not a legal contract — the
 * user still has to submit a bid the cap sheet accepts.
 */
export const universeCounterAskSchema = z.object({
  salaryDollars: z.number().int().positive(),
  years: z.number().int().min(1).max(5),
  option: offseasonContractOptionSchema,
  role: universeRoleExpectationSchema.optional(),
  minutes: z.number().int().min(0).max(UNIVERSE_MAX_PLAYER_MINUTES).optional(),
  note: z.string().min(1).max(320),
});
export const UNIVERSE_NEGOTIATION_STATUSES = [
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
export const universeNegotiationStatusSchema = z.enum(UNIVERSE_NEGOTIATION_STATUSES);
/**
 * One agent negotiation thread between the user club and a free agent's
 * camp. Persisted on the offseason session (optional there so pre-negotiation
 * saves parse unchanged); the accepted bid's role promise is promoted onto
 * `UniverseState.rolePromises` when the player actually signs.
 */
export const universeNegotiationSchema = z.object({
  playerId: playerIdSchema,
  teamId: franchiseIdSchema,
  status: universeNegotiationStatusSchema,
  meetings: z.number().int().min(0).max(20),
  revisedBids: z.number().int().min(0).max(20),
  lastDay: z.number().int().min(0).max(60),
  rolePromise: universeRolePromiseSchema.optional(),
  counterAsk: universeCounterAskSchema.optional(),
  agentNote: z.string().min(1).max(320),
});
export type UniverseNegotiation = z.infer<typeof universeNegotiationSchema>;

/** Which free agents each market day has already processed (day-by-day FA). */
export const universeDailySigningSchema = z.object({
  playerId: playerIdSchema,
  day: z.number().int().min(0).max(60),
  teamId: franchiseIdSchema.nullable(),
  kind: z.enum(['signing', 'sign-and-trade', 'rfa-match']),
});
/** Running totals for the wave currently being resolved day by day. */
export const universeWaveProgressSchema = z.object({
  wave: offseasonWaveSchema,
  processedCount: z.number().int().min(0).max(400),
  offerCount: z.number().int().min(0).max(10000),
  signingCount: z.number().int().min(0).max(400),
  totalGuaranteedDollars: z.number().int().min(0),
});
/** Season-scoped hard-cap lock acquired outside the payroll tier (e.g. sign-and-trade). */
export const universeHardCapLockSchema = z.object({
  teamId: franchiseIdSchema,
  seasonKey: seasonKeySchema,
  hardCap: offseasonHardCapSchema,
  reason: z.string().min(1).max(240).optional(),
});
export type UniverseHardCapLock = z.infer<typeof universeHardCapLockSchema>;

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

/**
 * A mandatory retained Rebuild Rush player's one-year guarantee renewal:
 * recorded instead of a free-agency entry so the offseason timeline and
 * command receipts can explain why the player stayed.
 */
export const universeOffseasonProtectedRenewalSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(96),
  salaryDollars: z.number().int().nonnegative(),
  reason: z.string().min(1).max(320),
});
export type UniverseOffseasonProtectedRenewal = z.infer<typeof universeOffseasonProtectedRenewalSchema>;

export const universeOffseasonStateSchema = z.object({
  optionDecisions: z.array(offseasonOptionDecisionSchema),
  extensions: z.array(offseasonExtensionSchema),
  signings: z.array(offseasonSigningSchema),
  waves: z.array(offseasonWaveSummarySchema),
  expiredPlayerIds: z.array(playerIdSchema),
  unsignedPlayerIds: z.array(playerIdSchema),
  completed: z.boolean(),
  stage: universeOffseasonStageSchema.default('completed'),
  delegated: z.boolean().default(false),
  pendingOptions: z.array(universeOffseasonOptionPromptSchema).max(30).default([]),
  freeAgents: z.array(universeOffseasonFreeAgentSchema).max(400).default([]),
  userOffers: z.array(offseasonContractOfferSchema).max(60).default([]),
  freeAgencyDay: z.number().int().min(0).max(60).optional(),
  negotiations: z.array(universeNegotiationSchema).max(60).optional(),
  dailySignings: z.array(universeDailySigningSchema).max(400).optional(),
  dayProcessedPlayerIds: z.array(playerIdSchema).max(400).optional(),
  waveProgress: universeWaveProgressSchema.optional(),
  protectedRenewals: z.array(universeOffseasonProtectedRenewalSchema).max(30).optional(),
});
export type UniverseOffseasonState = z.infer<typeof universeOffseasonStateSchema>;

export const universeRetirementRecordSchema = z.object({
  playerId: playerIdSchema,
  displayName: _shortName,
  teamId: franchiseIdSchema.nullable(),
  age: z.number().int().min(16).max(60),
  overall: z.number().int().min(0).max(100),
  seasonKey: seasonKeySchema,
  reason: z.string().min(1).max(120).optional(),
});
export type UniverseRetirementRecord = z.infer<typeof universeRetirementRecordSchema>;

export const universeProgressionStateSchema = z.object({ completed: z.boolean(), retirements: z.array(universeRetirementRecordSchema) });

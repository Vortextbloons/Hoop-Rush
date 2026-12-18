import { z } from 'zod';
import { workerEnvelopeShape } from './command-envelope.ts';
import { opponentBracketCoreSchema } from './bracket.ts';
import { eraSimulationProfileSchema } from './era-sim-profile.ts';
import { seedSchema } from './ids.ts';
import { leagueRecordSchema } from './league.ts';

export const LEAGUE_WORKER_WIRE_SCHEMA_VERSION = 1 as const;

export const leagueWorkerComputeRequestSchema = z.object({
  ...workerEnvelopeShape(LEAGUE_WORKER_WIRE_SCHEMA_VERSION, 'compute'),
  seed: seedSchema,
  bracket: opponentBracketCoreSchema,
  profile: eraSimulationProfileSchema,
});
export type LeagueWorkerComputeRequest = z.infer<typeof leagueWorkerComputeRequestSchema>;

export const leagueWorkerCancelRequestSchema = z.object({
  ...workerEnvelopeShape(LEAGUE_WORKER_WIRE_SCHEMA_VERSION, 'cancel'),
});

export const leagueWorkerRequestSchema = z.discriminatedUnion('type', [
  leagueWorkerComputeRequestSchema,
  leagueWorkerCancelRequestSchema,
]);

export const leagueWorkerProgressMessageSchema = z.object({
  ...workerEnvelopeShape(LEAGUE_WORKER_WIRE_SCHEMA_VERSION, 'progress'),
  gamesDone: z.number().int().nonnegative(),
  gamesTotal: z.number().int().positive(),
});

export const leagueWorkerResultMessageSchema = z.object({
  ...workerEnvelopeShape(LEAGUE_WORKER_WIRE_SCHEMA_VERSION, 'result'),
  record: leagueRecordSchema,
});

export const leagueWorkerErrorMessageSchema = z.object({
  ...workerEnvelopeShape(LEAGUE_WORKER_WIRE_SCHEMA_VERSION, 'error'),
  message: z.string().min(1).max(512),
});

export const leagueWorkerMessageSchema = z.discriminatedUnion('type', [
  leagueWorkerProgressMessageSchema,
  leagueWorkerResultMessageSchema,
  leagueWorkerErrorMessageSchema,
]);
export type LeagueWorkerMessage = z.infer<typeof leagueWorkerMessageSchema>;

import { z } from 'zod';
import { workerEnvelopeShape } from './command-envelope.ts';
import { eraSimulationProfileSchema } from './era-sim-profile.ts';
import { challengeRunSchema } from './run.ts';
import { gameResultSchema } from './result.ts';
export const WORKER_WIRE_SCHEMA_VERSION = 1 as const;
export const workerSimulateRequestSchema = z.object({
  ...workerEnvelopeShape(WORKER_WIRE_SCHEMA_VERSION, 'simulate'),
  run: challengeRunSchema,
  startGameNumber: z.number().int().min(1).max(82),
  profile: eraSimulationProfileSchema,
  engineVersion: z.string().min(1).max(64),
});
export const workerCancelRequestSchema = z.object({
  ...workerEnvelopeShape(WORKER_WIRE_SCHEMA_VERSION, 'cancel'),
});
export const workerRequestSchema = z.discriminatedUnion('type', [
  workerSimulateRequestSchema,
  workerCancelRequestSchema,
]);
export const workerResultsMessageSchema = z.object({
  ...workerEnvelopeShape(WORKER_WIRE_SCHEMA_VERSION, 'results'),
  fromGameNumber: z.number().int().min(1).max(82),
  // Bounded by the season length, not the worker's batch size: batch tuning
  // in the challenge worker must never make its first message unparseable.
  results: z.array(gameResultSchema).min(1).max(82),
});
export const workerCompleteMessageSchema = z.object({
  ...workerEnvelopeShape(WORKER_WIRE_SCHEMA_VERSION, 'complete'),
  gamesDelivered: z.number().int().nonnegative(),
  cancelled: z.boolean(),
});
export const workerErrorMessageSchema = z.object({
  ...workerEnvelopeShape(WORKER_WIRE_SCHEMA_VERSION, 'error'),
  message: z.string().min(1).max(512),
});
export const workerMessageSchema = z.discriminatedUnion('type', [
  workerResultsMessageSchema,
  workerCompleteMessageSchema,
  workerErrorMessageSchema,
]);

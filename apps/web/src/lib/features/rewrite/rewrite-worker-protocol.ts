import {
  REWRITE_WORKER_WIRE_SCHEMA_VERSION,
  eraSimulationProfileSchema,
  rewriteRunStateSchema,
  rewriteScenarioSchema,
} from '@hoop-rush/data-contracts';
import { z } from 'zod';

export { REWRITE_WORKER_WIRE_SCHEMA_VERSION };

const boundedString64Schema = z.string().min(1).max(64);

const rewriteWorkerBase = z.object({
  schemaVersion: z.literal(REWRITE_WORKER_WIRE_SCHEMA_VERSION),
  requestId: boundedString64Schema,
});

export const rewriteSimulateRegularRequestSchema = rewriteWorkerBase.extend({
  type: z.literal('rewrite-simulate-regular'),
  state: rewriteRunStateSchema,
  scenario: rewriteScenarioSchema,
  profile: eraSimulationProfileSchema,
  count: z.number().int().min(1).max(10),
});

export const rewriteSimulatePlayoffRequestSchema = rewriteWorkerBase.extend({
  type: z.literal('rewrite-simulate-playoff'),
  state: rewriteRunStateSchema,
  scenario: rewriteScenarioSchema,
  profile: eraSimulationProfileSchema,
});

export const rewriteCancelRequestSchema = rewriteWorkerBase.extend({
  type: z.literal('rewrite-cancel'),
});

export const rewriteWorkerRequestSchema = z.discriminatedUnion('type', [
  rewriteSimulateRegularRequestSchema,
  rewriteSimulatePlayoffRequestSchema,
  rewriteCancelRequestSchema,
]);
export type RewriteWorkerCancelRequest = z.infer<typeof rewriteCancelRequestSchema>;
export type RewriteWorkerRegularRequest = z.infer<typeof rewriteSimulateRegularRequestSchema>;

export const rewriteWorkerLatestSchema = z.object({
  slot: z.number().int().min(0).max(82),
  userGameId: z.string().min(1).max(80),
  opponentAbbreviation: z.string().min(1).max(8),
  userPoints: z.number().int().nonnegative(),
  opponentPoints: z.number().int().nonnegative(),
  won: z.boolean(),
});

export const rewriteWorkerProgressSchema = rewriteWorkerBase.extend({
  type: z.literal('rewrite-progress'),
  completed: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  latest: rewriteWorkerLatestSchema.optional(),
});

/** Progress handed to callers: the wire envelope minus routing fields. */
export interface RewriteProgress {
  readonly completed: number;
  readonly total: number;
  readonly latest?: z.infer<typeof rewriteWorkerLatestSchema>;
}

export const rewriteWorkerSimulatedSchema = rewriteWorkerBase.extend({
  type: z.literal('rewrite-simulated'),
  state: rewriteRunStateSchema,
});

export const rewriteWorkerErrorSchema = rewriteWorkerBase.extend({
  type: z.literal('rewrite-error'),
  code: z.string().min(1).max(64),
  message: z.string().min(1).max(512),
});

export const rewriteWorkerMessageSchema = z.discriminatedUnion('type', [
  rewriteWorkerProgressSchema,
  rewriteWorkerSimulatedSchema,
  rewriteWorkerErrorSchema,
]);
export type RewriteWorkerMessage = z.infer<typeof rewriteWorkerMessageSchema>;

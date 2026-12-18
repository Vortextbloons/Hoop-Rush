import { z } from 'zod';
import { workerEnvelopeShape } from './command-envelope.ts';
import { addIssue } from './validation-issue.ts';
import { idSchema } from './ids.ts';
import { HAVOC_WORKER_WIRE_SCHEMA_VERSION, havocDigestSchema } from './havoc-versions.ts';
import { havocLockedInputsSchema } from './havoc-run.ts';
import {
  havocGameResultSchema,
  havocGameSummarySchema,
  havocGameTapeSchema,
  havocVariantSchema,
} from './havoc-game.ts';

const havocWorkerRequestBase = {
  schemaVersion: z.literal(HAVOC_WORKER_WIRE_SCHEMA_VERSION),
  requestId: z.string().min(1).max(64),
  runId: idSchema,
  revision: z.number().int().nonnegative(),
  inputDigest: havocDigestSchema,
};

/** Small durable acceptance groups keep one transaction per group. */
export const HAVOC_GAME_BATCH_LIMIT = 8;
export const HAVOC_GAME_BATCH_TARGET_MIN = 4;

/**
 * Greedy split of a requested game count into batches of 4-8 games, except
 * when the request itself is shorter than the target minimum.
 */
export function havocNextGameBatchSize(remaining: number): number {
  if (!Number.isInteger(remaining) || remaining <= 0) return 0;
  if (remaining <= HAVOC_GAME_BATCH_LIMIT) return remaining;
  const tail = remaining - HAVOC_GAME_BATCH_LIMIT;
  if (tail < HAVOC_GAME_BATCH_TARGET_MIN) {
    return remaining - HAVOC_GAME_BATCH_TARGET_MIN;
  }
  return HAVOC_GAME_BATCH_LIMIT;
}

export const havocWorkerSimulateRequestSchema = z
  .object({
    ...havocWorkerRequestBase,
    type: z.literal('havoc-simulate'),
    variant: havocVariantSchema,
    cursor: z.number().int().min(0).max(82),
    count: z.number().int().min(1).max(82),
    locked: havocLockedInputsSchema,
  })
  .superRefine((request, ctx) => {
    if (request.cursor + request.count > 82) {
      addIssue(ctx, 'simulation range exceeds 82 games');
    }
  });
export type HavocWorkerSimulateRequest = z.infer<typeof havocWorkerSimulateRequestSchema>;

export const havocWorkerTapeRequestSchema = z.object({
  ...havocWorkerRequestBase,
  type: z.literal('havoc-tape'),
  variant: havocVariantSchema,
  gameNumber: z.number().int().min(1).max(82),
  locked: havocLockedInputsSchema,
});
export type HavocWorkerTapeRequest = z.infer<typeof havocWorkerTapeRequestSchema>;

export const havocWorkerCancelRequestSchema = z.object({
  ...workerEnvelopeShape(HAVOC_WORKER_WIRE_SCHEMA_VERSION, 'havoc-cancel'),
});

export const havocWorkerRequestSchema = z.discriminatedUnion('type', [
  havocWorkerSimulateRequestSchema,
  havocWorkerTapeRequestSchema,
  havocWorkerCancelRequestSchema,
]);

/** One simulated game inside a delivered batch. */
export const havocWorkerGameResultSchema = z.object({
  variant: havocVariantSchema,
  cursor: z.number().int().min(1).max(82),
  inputDigest: havocDigestSchema,
  resultDigest: havocDigestSchema,
  summary: havocGameSummarySchema,
  result: havocGameResultSchema,
});
export type HavocWorkerGameResult = z.infer<typeof havocWorkerGameResultSchema>;

export const havocWorkerGameMessageSchema = havocWorkerGameResultSchema.extend({
  ...workerEnvelopeShape(HAVOC_WORKER_WIRE_SCHEMA_VERSION, 'havoc-game'),
});
export type HavocWorkerGameMessage = z.infer<typeof havocWorkerGameMessageSchema>;

export const havocWorkerGameBatchMessageSchema = z
  .object({
    ...workerEnvelopeShape(HAVOC_WORKER_WIRE_SCHEMA_VERSION, 'havoc-game-batch'),
    variant: havocVariantSchema,
    games: z.array(havocWorkerGameResultSchema).min(1).max(HAVOC_GAME_BATCH_LIMIT),
  })
  .superRefine((message, ctx) => {
    let previousCursor: number | null = null;
    message.games.forEach((game, index) => {
      if (game.variant !== message.variant) {
        addIssue(ctx, `batch game ${String(index)} variant does not match the batch`);
      }
      if (game.summary.gameNumber !== game.cursor) {
        addIssue(ctx, `batch game ${String(index)} summary does not match its cursor`);
      }
      if (game.result.gameNumber !== game.cursor) {
        addIssue(ctx, `batch game ${String(index)} result does not match its cursor`);
      }
      if (previousCursor !== null && game.cursor !== previousCursor + 1) {
        addIssue(ctx, 'batch games must be contiguous and ordered');
      }
      previousCursor = game.cursor;
    });
  });
export type HavocWorkerGameBatchMessage = z.infer<typeof havocWorkerGameBatchMessageSchema>;

export const havocWorkerProgressMessageSchema = z.object({
  ...workerEnvelopeShape(HAVOC_WORKER_WIRE_SCHEMA_VERSION, 'havoc-progress'),
  variant: havocVariantSchema,
  gamesCompleted: z.number().int().nonnegative(),
  gamesTotal: z.number().int().min(1).max(82),
});
export type HavocWorkerProgressMessage = z.infer<typeof havocWorkerProgressMessageSchema>;

export const havocWorkerCompleteMessageSchema = z.object({
  ...workerEnvelopeShape(HAVOC_WORKER_WIRE_SCHEMA_VERSION, 'havoc-complete'),
  variant: havocVariantSchema,
  gamesDelivered: z.number().int().nonnegative(),
  cancelled: z.boolean(),
  lastCursor: z.number().int().min(0).max(82),
});
export type HavocWorkerCompleteMessage = z.infer<typeof havocWorkerCompleteMessageSchema>;

export const havocWorkerTapeMessageSchema = z.object({
  ...workerEnvelopeShape(HAVOC_WORKER_WIRE_SCHEMA_VERSION, 'havoc-tape'),
  variant: havocVariantSchema,
  gameNumber: z.number().int().min(1).max(82),
  inputDigest: havocDigestSchema,
  resultDigest: havocDigestSchema,
  tapeDigest: havocDigestSchema,
  summary: havocGameSummarySchema,
  result: havocGameResultSchema,
  tape: havocGameTapeSchema,
});
export type HavocWorkerTapeMessage = z.infer<typeof havocWorkerTapeMessageSchema>;

export const havocWorkerErrorCodeSchema = z.enum([
  'invariant-failure',
  'audit-failure',
  'cancelled',
  'internal',
]);
export type HavocWorkerErrorCode = z.infer<typeof havocWorkerErrorCodeSchema>;

export const havocWorkerErrorMessageSchema = z.object({
  ...workerEnvelopeShape(HAVOC_WORKER_WIRE_SCHEMA_VERSION, 'havoc-error'),
  code: havocWorkerErrorCodeSchema,
  message: z.string().min(1).max(512),
  gameNumber: z.number().int().min(1).max(82).nullable(),
});
export type HavocWorkerErrorMessage = z.infer<typeof havocWorkerErrorMessageSchema>;

export const havocWorkerMessageSchema = z.discriminatedUnion('type', [
  havocWorkerGameMessageSchema,
  havocWorkerGameBatchMessageSchema,
  havocWorkerProgressMessageSchema,
  havocWorkerCompleteMessageSchema,
  havocWorkerTapeMessageSchema,
  havocWorkerErrorMessageSchema,
]);
export type HavocWorkerMessage = z.infer<typeof havocWorkerMessageSchema>;

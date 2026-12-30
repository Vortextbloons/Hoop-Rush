import { z } from 'zod';
import { capRushApronFactSchema } from './cap-rush-apron.ts';
import { CAP_RUSH_GAME_COUNT, capRushDigestSchema } from './cap-rush-versions.ts';
import { idSchema } from './ids.ts';
import { capRushGameSummarySchema } from './cap-rush-season.ts';
import { capRushLockedInputsSchema } from './cap-rush-lock.ts';
import { capRushLeagueGameSchema } from './cap-rush-league.ts';
import {
  capRushPlayoffGamePlanSchema,
  capRushStoredPlayoffGameSchema,
} from './cap-rush-postseason.ts';
import {
  havocGameAuditSchema,
  havocGameInputSchema,
  havocGameResultSchema,
  havocGameTapeSchema,
} from './havoc-game.ts';
import { havocBattleInputSchema, havocBattleTapeSchema } from './havoc-battle.ts';
import { workerEnvelopeShape } from './command-envelope.ts';

export const CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION = 6;

/**
 * A job either carries the validated locked inputs (the first job on a worker)
 * or references the lock the same worker hydrated earlier by run id. Locked
 * inputs are immutable for a run, so a worker may reuse one hydrated copy for
 * every subsequent request and never re-parse the ~1 MB payload.
 */
const capRushWorkerLockRequest = {
  locked: capRushLockedInputsSchema.optional(),
  runId: idSchema.optional(),
};

export const capRushWorkerSimulateRequestSchema = z.object({
  ...workerEnvelopeShape(CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION, 'cap-rush-simulate'),
  ...capRushWorkerLockRequest,
  startGame: z.number().int().min(1).max(CAP_RUSH_GAME_COUNT),
  count: z.number().int().min(1).max(CAP_RUSH_GAME_COUNT),
  includeTape: z.boolean().optional(),
  leagueOnly: z.boolean().optional(),
  partition: z.number().int().min(0).max(3).optional(),
  partitionCount: z.number().int().min(2).max(4).optional(),
  backfillLeagueFrom: z.number().int().min(1).max(CAP_RUSH_GAME_COUNT).optional(),
  backfillLeagueTo: z.number().int().min(1).max(CAP_RUSH_GAME_COUNT).optional(),
});

export const capRushWorkerPlayoffsRequestSchema = z.object({
  ...workerEnvelopeShape(CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION, 'cap-rush-playoffs'),
  ...capRushWorkerLockRequest,
  games: z.array(capRushPlayoffGamePlanSchema).min(1).max(8),
  includeTape: z.boolean().optional(),
});

export const capRushWorkerCancelRequestSchema = z.object({
  ...workerEnvelopeShape(CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION, 'cap-rush-cancel'),
});

export const capRushWorkerRequestSchema = z
  .discriminatedUnion('type', [
    capRushWorkerSimulateRequestSchema,
    capRushWorkerPlayoffsRequestSchema,
    capRushWorkerCancelRequestSchema,
  ])
  .refine(
    (request) =>
      request.type === 'cap-rush-cancel' ||
      (request.locked === undefined
        ? request.runId !== undefined
        : request.runId === undefined || request.runId === request.locked.runId),
    'provide locked inputs or the matching run id',
  )
  .refine(
    (request) =>
      request.type !== 'cap-rush-simulate' ||
      (request.partition === undefined
        ? request.partitionCount === undefined
        : request.partition < (request.partitionCount ?? 2)),
    'provide a valid league partition index and count',
  );
export type CapRushWorkerRequest = z.infer<typeof capRushWorkerRequestSchema>;

export const capRushWorkerGameMessageSchema = z.object({
  ...workerEnvelopeShape(CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION, 'cap-rush-game'),
  cursor: z.number().int().min(1).max(CAP_RUSH_GAME_COUNT),
  inputDigest: capRushDigestSchema,
  resultDigest: capRushDigestSchema,
  isolations: z.number().int().nonnegative(),
  strikes: z.number().int().nonnegative(),
  summary: capRushGameSummarySchema,
  audit: havocGameAuditSchema,
  result: havocGameResultSchema,
  leagueGames: z.array(capRushLeagueGameSchema).max(15).optional(),
  playback: z
    .object({
      input: havocGameInputSchema,
      tape: havocGameTapeSchema,
      facts: z.array(capRushApronFactSchema),
    })
    .optional(),
});
export type CapRushWorkerGameMessage = z.infer<typeof capRushWorkerGameMessageSchema>;

export const capRushWorkerLeagueGamesMessageSchema = z.object({
  ...workerEnvelopeShape(CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION, 'cap-rush-league-games'),
  slot: z.number().int().min(1).max(CAP_RUSH_GAME_COUNT),
  leagueGames: z.array(capRushLeagueGameSchema).min(1).max(15),
});
export type CapRushWorkerLeagueGamesMessage = z.infer<typeof capRushWorkerLeagueGamesMessageSchema>;

export const capRushWorkerPlayoffGameMessageSchema = z.object({
  ...workerEnvelopeShape(CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION, 'cap-rush-playoff-game'),
  game: capRushStoredPlayoffGameSchema,
  playback: z
    .object({
      input: havocBattleInputSchema,
      tape: havocBattleTapeSchema,
      facts: z.array(capRushApronFactSchema),
    })
    .optional(),
});
export type CapRushWorkerPlayoffGameMessage = z.infer<typeof capRushWorkerPlayoffGameMessageSchema>;

export const capRushWorkerProgressMessageSchema = z.object({
  ...workerEnvelopeShape(CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION, 'cap-rush-progress'),
  gamesCompleted: z.number().int().nonnegative(),
  gamesTotal: z.number().int().min(1),
});
export type CapRushWorkerProgressMessage = z.infer<typeof capRushWorkerProgressMessageSchema>;

export const capRushWorkerCompleteMessageSchema = z.object({
  ...workerEnvelopeShape(CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION, 'cap-rush-complete'),
  gamesDelivered: z.number().int().nonnegative(),
  cancelled: z.boolean(),
  lastCursor: z.number().int().min(0).max(CAP_RUSH_GAME_COUNT),
});
export type CapRushWorkerCompleteMessage = z.infer<typeof capRushWorkerCompleteMessageSchema>;

export const capRushWorkerPlayoffsCompleteMessageSchema = z.object({
  ...workerEnvelopeShape(CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION, 'cap-rush-playoffs-complete'),
  gamesDelivered: z.number().int().nonnegative(),
  cancelled: z.boolean(),
});
export type CapRushWorkerPlayoffsCompleteMessage = z.infer<
  typeof capRushWorkerPlayoffsCompleteMessageSchema
>;

export const capRushWorkerErrorCodeSchema = z.enum([
  'audit-failure',
  'stale-job',
  'cancelled',
  'lock-missing',
  'internal',
]);
export const capRushWorkerErrorMessageSchema = z.object({
  ...workerEnvelopeShape(CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION, 'cap-rush-error'),
  code: capRushWorkerErrorCodeSchema,
  message: z.string().min(1).max(512),
  gameNumber: z.number().int().min(1).max(CAP_RUSH_GAME_COUNT).nullable(),
});

export const capRushWorkerMessageSchema = z.discriminatedUnion('type', [
  capRushWorkerGameMessageSchema,
  capRushWorkerLeagueGamesMessageSchema,
  capRushWorkerPlayoffGameMessageSchema,
  capRushWorkerProgressMessageSchema,
  capRushWorkerCompleteMessageSchema,
  capRushWorkerPlayoffsCompleteMessageSchema,
  capRushWorkerErrorMessageSchema,
]);
export type CapRushWorkerMessage = z.infer<typeof capRushWorkerMessageSchema>;

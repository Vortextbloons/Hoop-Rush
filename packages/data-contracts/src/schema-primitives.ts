import { z } from 'zod';
import { commandIdSchema, contentHashSchema, idSchema } from './ids.ts';

export const nonnegativeIntegerSchema = z.number().int().nonnegative();
export const integerSchema = z.number().int();
export const boundedString64Schema = z.string().min(1).max(64);

export const madeAttemptedBoxSchema = z.object({
  made: nonnegativeIntegerSchema,
  attempted: nonnegativeIntegerSchema,
});

export const shootingTrioShape = {
  fieldGoals: madeAttemptedBoxSchema,
  threes: madeAttemptedBoxSchema,
  freeThrows: madeAttemptedBoxSchema,
};

export const reboundsBoxSchema = z.object({
  total: nonnegativeIntegerSchema,
  offensive: nonnegativeIntegerSchema,
  defensive: nonnegativeIntegerSchema,
});

export const teamReboundsBoxSchema = z.object({
  total: nonnegativeIntegerSchema,
  offensive: nonnegativeIntegerSchema,
  defensive: nonnegativeIntegerSchema,
  team: nonnegativeIntegerSchema,
});

export const boxCountingTailShape = {
  assists: nonnegativeIntegerSchema,
  steals: nonnegativeIntegerSchema,
  blocks: nonnegativeIntegerSchema,
  turnovers: nonnegativeIntegerSchema,
  fouls: nonnegativeIntegerSchema,
};

export const playerCountingTotalsShape = {
  rebounds: nonnegativeIntegerSchema,
  offRebounds: nonnegativeIntegerSchema,
  defRebounds: nonnegativeIntegerSchema,
  assists: nonnegativeIntegerSchema,
  steals: nonnegativeIntegerSchema,
  blocks: nonnegativeIntegerSchema,
  turnovers: nonnegativeIntegerSchema,
  fouls: nonnegativeIntegerSchema,
  fgm: nonnegativeIntegerSchema,
  fga: nonnegativeIntegerSchema,
  tpm: nonnegativeIntegerSchema,
  tpa: nonnegativeIntegerSchema,
  ftm: nonnegativeIntegerSchema,
  fta: nonnegativeIntegerSchema,
};

export const leagueValueTotalsShape = {
  games: nonnegativeIntegerSchema,
  totalValueBase: z.number(),
  totalValueBaseSquared: z.number(),
  totalShots: z.number(),
  totalShotsSquared: z.number(),
  totalValueShots: z.number(),
  totalPoints: nonnegativeIntegerSchema,
  totalRebounds: nonnegativeIntegerSchema,
  totalAssists: nonnegativeIntegerSchema,
  totalSteals: nonnegativeIntegerSchema,
  totalBlocks: nonnegativeIntegerSchema,
  totalGameScore: z.number(),
  totalTrueShooting: z.number(),
};

export const capRushParticipantCountingShape = {
  minutes: nonnegativeIntegerSchema,
  points: integerSchema,
  rebounds: nonnegativeIntegerSchema,
  offensiveRebounds: nonnegativeIntegerSchema,
  defensiveRebounds: nonnegativeIntegerSchema,
  assists: nonnegativeIntegerSchema,
  steals: nonnegativeIntegerSchema,
  blocks: nonnegativeIntegerSchema,
  turnovers: nonnegativeIntegerSchema,
  fouls: nonnegativeIntegerSchema,
  fieldGoalsMade: nonnegativeIntegerSchema,
  fieldGoalsAttempted: nonnegativeIntegerSchema,
};

export const versionLockTailShape = {
  engineVersion: boundedString64Schema,
  profileVersion: boundedString64Schema,
  dataVersion: boundedString64Schema,
  catalogVersion: boundedString64Schema,
  catalogHash: contentHashSchema,
  bracketHash: contentHashSchema,
  profileHash: contentHashSchema,
};

export const roomCommandReceiptShape = {
  roomId: idSchema,
  commandId: commandIdSchema,
  ordinal: nonnegativeIntegerSchema,
  accepted: z.boolean(),
  rejectionCode: boundedString64Schema.nullable(),
  revision: nonnegativeIntegerSchema,
};

export const durableRoomErrorCodeValues = [
  'authorization',
  'membership',
  'phase',
  'turn',
  'stale-revision',
  'expiry',
  'rate-limit',
  'duplicate-command',
  'invalid-code',
  'code-expired',
  'room-full',
  'outdated-room',
  'payload-too-large',
  'illegal-move',
  'claim-taken',
  'not-ready',
  'already-locked',
  'generation-failed',
  'integrity-failed',
] as const;

export const tapeStatFieldValues = [
  'points',
  'fieldGoalMakes',
  'fieldGoalAttempts',
  'threeMakes',
  'threeAttempts',
  'freeThrowMakes',
  'freeThrowAttempts',
  'offensiveRebounds',
  'defensiveRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
] as const;

import { z } from 'zod';
import { positionSchema } from './positions.ts';
import { playerIdSchema } from './ids.ts';
import { havocInstanceIdSchema } from './havoc-profile.ts';
import { CAP_RUSH_SCHEMA_VERSION, capRushPayrollStatusSchema, type CapRushPayrollStatus } from './cap-rush-versions.ts';
export const capRushIsolationReasonSchema = z.enum(['give-me-the-ball', 'hero-ball']);
export type CapRushIsolationReason = z.infer<typeof capRushIsolationReasonSchema>;

export const capRushApronSideSchema = z.enum(['home', 'away']);

export const capRushIsolationFactSchema = z.object({
  schemaVersion: z.literal(CAP_RUSH_SCHEMA_VERSION),
  kind: z.literal('isolation'),
  side: capRushApronSideSchema,
  possessionOrdinal: z.number().int().min(1),
  reason: capRushIsolationReasonSchema,
  targetInstanceId: havocInstanceIdSchema,
  targetSlot: positionSchema,
  payrollStatus: capRushPayrollStatusSchema,
});

export const capRushStrikeFactSchema = z.object({
  schemaVersion: z.literal(CAP_RUSH_SCHEMA_VERSION),
  kind: z.literal('strike'),
  side: capRushApronSideSchema,
  possessionOrdinal: z.number().int().min(1),
  targetInstanceId: havocInstanceIdSchema,
  targetSlot: positionSchema,
});

export const capRushPassInterceptionFactSchema = z.object({
  schemaVersion: z.literal(CAP_RUSH_SCHEMA_VERSION),
  kind: z.literal('pass-interception'),
  side: capRushApronSideSchema,
  possessionOrdinal: z.number().int().min(1),
  passerPlayerId: playerIdSchema,
  defenderPlayerId: playerIdSchema,
});

export const capRushApronFactSchema = z.discriminatedUnion('kind', [
  capRushIsolationFactSchema,
  capRushStrikeFactSchema,
  capRushPassInterceptionFactSchema,
]);
export type CapRushApronFact = z.infer<typeof capRushApronFactSchema>;

export interface CapRushApronRules {
  readonly payrollStatus: Extract<CapRushPayrollStatus, 'first-apron' | 'second-apron'>;
}

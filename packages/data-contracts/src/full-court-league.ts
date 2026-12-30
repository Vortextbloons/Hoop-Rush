import { z } from 'zod';
import {
  FULL_COURT_MAX_ROTATION_PLAYERS,
  fullCourtCoachingRulesSchema,
} from './full-court-coaching.ts';

export const fullCourtAvailabilityReasonSchema = z.enum(['injury', 'rest', 'suspension', 'other']);
export type FullCourtAvailabilityReason = z.infer<typeof fullCourtAvailabilityReasonSchema>;

export const fullCourtAvailabilitySchema = z.object({
  playerId: z.string().min(1).max(64),
  available: z.boolean(),
  reason: fullCourtAvailabilityReasonSchema.optional(),
  energy: z.number().min(0).max(1).optional(),
  staminaRating: z.number().min(0).max(100).optional(),
  stamina: z.number().min(0).max(1).optional(),
});
export type FullCourtAvailabilityEntry = z.infer<typeof fullCourtAvailabilitySchema>;

export const fullCourtRotationUnitInputSchema = z.object({
  name: z.string().min(1).max(64),
  playerIds: z.array(z.string().min(1).max(64)).min(1).max(FULL_COURT_MAX_ROTATION_PLAYERS),
  plannedMinutes: z.number().int().min(0).optional(),
});
export type FullCourtRotationUnitInput = z.infer<typeof fullCourtRotationUnitInputSchema>;

export const fullCourtRotationPlanInputSchema = z.object({
  startingFive: z.array(z.string().min(1).max(64)).max(5).optional(),
  minuteTargets: z.record(z.string().min(1).max(64), z.number().nonnegative()).optional(),
  minuteLimits: z.record(z.string().min(1).max(64), z.number().nonnegative()).optional(),
  substitutionPriority: z.record(z.string().min(1).max(64), z.number()).optional(),
  closingFive: z.array(z.string().min(1).max(64)).max(5).optional(),
  units: z.array(fullCourtRotationUnitInputSchema).max(20).optional(),
  rules: fullCourtCoachingRulesSchema.optional(),
  staggerStars: z.boolean().optional(),
});
export type FullCourtRotationPlanInput = z.infer<typeof fullCourtRotationPlanInputSchema>;

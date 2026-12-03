import { z } from 'zod';
import { hoopLegacyRiseRatingKeySchema } from './hoop-legacy-career-entry.ts';
import { commandIdSchema, franchiseIdSchema, idSchema, seasonKeySchema } from './ids.ts';

/**
 * V1.5 career cap breakers. Starting breakers allocate caps during creation;
 * these facts describe the rare breakers a career can earn or receive from a
 * contract after entry. A grant is an entitlement: it is spent once by raising
 * one chosen development cap by one point and never changes a current rating.
 */
export const HOOP_LEGACY_CAP_BREAKER_RULES_VERSION = 'hoop-legacy-cap-breakers-v1';

export const HOOP_LEGACY_EARNED_CAP_BREAKER_ACTIVITIES = [
  'perimeter-defense',
  'rim-protection',
  'rebounding',
  'playmaking',
  'scoring',
  'spacing',
  'interior-scoring',
] as const;
export const hoopLegacyEarnedCapBreakerActivitySchema = z.enum(
  HOOP_LEGACY_EARNED_CAP_BREAKER_ACTIVITIES,
);
export type HoopLegacyEarnedCapBreakerActivity = z.infer<
  typeof hoopLegacyEarnedCapBreakerActivitySchema
>;

export const hoopLegacyCapBreakerSourceSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('earned'),
      seasonKey: seasonKeySchema,
      activity: hoopLegacyEarnedCapBreakerActivitySchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('contract'),
      seasonKey: seasonKeySchema,
      offerId: idSchema,
      franchiseId: franchiseIdSchema,
    })
    .strict(),
]);
export type HoopLegacyCapBreakerSource = z.infer<typeof hoopLegacyCapBreakerSourceSchema>;

/** The saved spend of one grant; a grant is spent exactly once. */
export const hoopLegacyCapBreakerGrantSpendSchema = z
  .object({
    rating: hoopLegacyRiseRatingKeySchema,
    atIso: z.iso.datetime(),
    commandId: commandIdSchema,
    revisionAfter: z.number().int().positive(),
    capBefore: z.number().int().min(0).max(100),
    capAfter: z.number().int().min(0).max(100),
  })
  .strict()
  .refine((spend) => spend.capAfter === spend.capBefore + 1, {
    message: 'spending a cap breaker must raise exactly one cap point',
  })
  .refine((spend) => spend.capAfter <= 99, {
    message: 'a cap breaker cannot raise a cap above the 99 ceiling',
  });
export type HoopLegacyCapBreakerGrantSpend = z.infer<typeof hoopLegacyCapBreakerGrantSpendSchema>;

export const hoopLegacyCapBreakerGrantSchema = z
  .object({
    grantId: idSchema,
    source: hoopLegacyCapBreakerSourceSchema,
    label: z.string().min(1).max(160),
    grantedAtIso: z.iso.datetime(),
    spent: hoopLegacyCapBreakerGrantSpendSchema.nullable(),
  })
  .strict();
export type HoopLegacyCapBreakerGrant = z.infer<typeof hoopLegacyCapBreakerGrantSchema>;

/**
 * Claims the completed current season's earned breaker. The command carries no
 * evidence: the application recomputes the role-specific qualification from the
 * saved summary and committed career facts, so a retry cannot invent an award.
 */
export const hoopLegacyEarnedCapBreakerCommandSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    seasonKey: seasonKeySchema,
    committedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyEarnedCapBreakerCommand = z.infer<
  typeof hoopLegacyEarnedCapBreakerCommandSchema
>;

/** Spends one saved grant by naming it and the single attribute to raise. */
export const hoopLegacyCapBreakerSpendCommandSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    grantId: idSchema,
    rating: hoopLegacyRiseRatingKeySchema,
    committedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyCapBreakerSpendCommand = z.infer<
  typeof hoopLegacyCapBreakerSpendCommandSchema
>;

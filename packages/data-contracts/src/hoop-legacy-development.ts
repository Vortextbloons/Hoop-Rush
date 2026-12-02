import { z } from 'zod';
import { hoopLegacyRiseRatingKeySchema } from './hoop-legacy-career-entry.ts';
import { franchiseIdSchema, idSchema, playerIdSchema, seasonKeySchema } from './ids.ts';

/**
 * V1.5 in-season skill development.
 *
 * One durable offer is queued beside the existing meaningful-game pregame
 * decision, so in-season growth adds no extra simulation stops. The player
 * selects one offered skill with the same pregame choice command; the engine
 * applies the block after that fixture and the next fixture reads the saved
 * ratings and overall.
 */
export const hoopLegacyDevelopmentOptionSchema = z
  .object({
    rating: hoopLegacyRiseRatingKeySchema,
    current: z.number().int().min(0).max(100),
    cap: z.number().int().min(0).max(100),
    headroom: z.number().int().min(0).max(100),
    /** Rating points this development block would add, never past the cap. */
    points: z.number().int().min(1).max(12),
  })
  .strict()
  .superRefine((option, context) => {
    if (option.headroom !== Math.max(0, option.cap - option.current)) {
      context.addIssue({
        code: 'custom',
        path: ['headroom'],
        message: 'a development option must report its real remaining headroom',
      });
    }
    if (option.points > option.headroom) {
      context.addIssue({
        code: 'custom',
        path: ['points'],
        message: 'a development option cannot promise more points than its cap allows',
      });
    }
  });
export type HoopLegacyDevelopmentOption = z.infer<typeof hoopLegacyDevelopmentOptionSchema>;

export const hoopLegacyDevelopmentOfferSchema = z
  .object({
    offerId: idSchema,
    playerId: playerIdSchema,
    franchiseId: franchiseIdSchema,
    seasonKey: seasonKeySchema,
    fixtureId: idSchema,
    scheduleOrder: z.number().int().min(0),
    /** The controlled athlete's appearance number at the queued fixture. */
    gameNumber: z.number().int().min(1),
    /** False when the athlete is unavailable for the fixture through injury. */
    available: z.boolean(),
    options: z.array(hoopLegacyDevelopmentOptionSchema).min(1).max(4),
    createdAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((offer, context) => {
    const ratings = new Set(offer.options.map((option) => option.rating));
    if (ratings.size !== offer.options.length) {
      context.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'a development offer cannot repeat a skill',
      });
    }
  });
export type HoopLegacyDevelopmentOffer = z.infer<typeof hoopLegacyDevelopmentOfferSchema>;

export const hoopLegacyDevelopmentReasonSchema = z.enum(['applied', 'capped']);
export type HoopLegacyDevelopmentReason = z.infer<typeof hoopLegacyDevelopmentReasonSchema>;

export const hoopLegacyDevelopmentOutcomeSchema = z
  .object({
    offerId: idSchema,
    playerId: playerIdSchema,
    rating: hoopLegacyRiseRatingKeySchema,
    before: z.number().int().min(0).max(100),
    after: z.number().int().min(0).max(100),
    cap: z.number().int().min(0).max(100),
    points: z.number().int().min(0).max(12),
    overallBefore: z.number().int().min(0).max(100),
    overallAfter: z.number().int().min(0).max(100),
    applied: z.boolean(),
    reason: hoopLegacyDevelopmentReasonSchema,
  })
  .strict()
  .superRefine((outcome, context) => {
    if (outcome.after > outcome.cap) {
      context.addIssue({
        code: 'custom',
        path: ['after'],
        message: 'a committed skill gain cannot pass its development cap',
      });
    }
    if (outcome.after < outcome.before) {
      context.addIssue({
        code: 'custom',
        path: ['after'],
        message: 'in-season development cannot lower a rating',
      });
    }
    if (outcome.applied) {
      if (outcome.after === outcome.before || outcome.points !== outcome.after - outcome.before) {
        context.addIssue({
          code: 'custom',
          path: ['points'],
          message: 'an applied gain must record the points it actually added',
        });
      }
      if (outcome.reason !== 'applied') {
        context.addIssue({
          code: 'custom',
          path: ['reason'],
          message: 'an applied gain needs the applied reason',
        });
      }
    } else if (
      outcome.after !== outcome.before ||
      outcome.points !== 0 ||
      outcome.overallAfter !== outcome.overallBefore ||
      outcome.reason !== 'capped'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['applied'],
        message: 'a capped skill cannot invent a rating or overall change',
      });
    }
  });
export type HoopLegacyDevelopmentOutcome = z.infer<typeof hoopLegacyDevelopmentOutcomeSchema>;

/** The saved recap of one resolved in-season development block. */
export const hoopLegacyDevelopmentRecapSchema = hoopLegacyDevelopmentOutcomeSchema
  .extend({
    scheduleOrder: z.number().int().min(0),
    committedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyDevelopmentRecap = z.infer<typeof hoopLegacyDevelopmentRecapSchema>;

/** One saved selection in the shared pregame choice command. */
export const hoopLegacyDevelopmentSelectionSchema = z
  .object({
    offerId: idSchema,
    rating: hoopLegacyRiseRatingKeySchema,
  })
  .strict();
export type HoopLegacyDevelopmentSelection = z.infer<typeof hoopLegacyDevelopmentSelectionSchema>;

import { z } from 'zod';
import { hoopLegacyRiseRatingKeySchema } from './hoop-legacy-career-entry.ts';

/**
 * Versioned naming for the offseason plan catalog. Saved training-camp
 * outcomes pin this version so an older reveal keeps its recorded wording and
 * targets after the catalog is revised.
 */
export const HOOP_LEGACY_OFFSEASON_PLAN_CATALOG_VERSION = 'hoop-legacy-offseason-plan-v1';

export const HOOP_LEGACY_OFFSEASON_PLAN_IDS = [
  'run-the-second-unit',
  'earn-a-closing-spot',
  'get-your-legs-back',
  'custom',
] as const;
export const hoopLegacyOffseasonPlanIdSchema = z.enum(HOOP_LEGACY_OFFSEASON_PLAN_IDS);
export type HoopLegacyOffseasonPlanId = z.infer<typeof hoopLegacyOffseasonPlanIdSchema>;

/**
 * The controlled athlete's summer choice. Named plans own their targeted
 * skills; `custom` carries one to three individual skills within the same
 * training limits.
 */
export const hoopLegacyOffseasonPlanSelectionSchema = z
  .object({
    planId: hoopLegacyOffseasonPlanIdSchema,
    focus: z.array(hoopLegacyRiseRatingKeySchema).min(1).max(3).optional(),
  })
  .strict()
  .superRefine((selection, context) => {
    if (selection.planId === 'custom') {
      if (selection.focus === undefined) {
        context.addIssue({
          code: 'custom',
          path: ['focus'],
          message: 'a custom plan must name its individual skills',
        });
      }
    } else if (selection.focus !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['focus'],
        message: 'only a custom plan chooses individual skills',
      });
    }
    if (selection.focus !== undefined && new Set(selection.focus).size !== selection.focus.length) {
      context.addIssue({
        code: 'custom',
        path: ['focus'],
        message: 'a plan cannot target the same skill twice',
      });
    }
  });
export type HoopLegacyOffseasonPlanSelection = z.infer<
  typeof hoopLegacyOffseasonPlanSelectionSchema
>;

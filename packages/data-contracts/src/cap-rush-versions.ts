import { z } from 'zod';
import { contentHashSchema } from './ids.ts';

export const CAP_RUSH_SCHEMA_VERSION = 1;
export const CAP_RUSH_RULES_VERSION = 'cap-rush-rules-v6';
export const CAP_RUSH_SALARY_CURVE_VERSION = 'cap-rush-salary-v4';
export const CAP_RUSH_SEED_DERIVATION_VERSION = 'cap-rush-seeds-v1';
export const CAP_RUSH_REPORT_VERSION = 'cap-rush-report-v1';
/**
 * Current Cap Rush save envelope.
 *
 * Version 5 drops older save compatibility. Version 4 stored the immutable
 * extended-draft `locked` inputs once in their own record and kept only a
 * `{ runId, digest }` reference in the active draft progress row. Older runs
 * report an unsupported save so the player can abandon them without losing
 * profiles.
 */
export const CAP_RUSH_SAVE_SCHEMA_VERSION = 5;
export const CAP_RUSH_GAME_COUNT = 82;
export const CAP_RUSH_DRAFT_ROUNDS = 5;
export const CAP_RUSH_OFFER_SIZE = 10;
export const CAP_RUSH_REROLL_LIMIT = 2;
export const CAP_RUSH_MIN_OVERALL = 40;
export const CAP_RUSH_MAX_OVERALL = 100;
export const CAP_RUSH_CAP_LINE_DOLLARS = 125_000_000;
export const CAP_RUSH_FIRST_APRON_DOLLARS = CAP_RUSH_CAP_LINE_DOLLARS * 1.2;
export const CAP_RUSH_HARD_LIMIT_DOLLARS = CAP_RUSH_CAP_LINE_DOLLARS * 1.4;
export const CAP_RUSH_SEED_ROOT = 'cap-rush-v1';

export const capRushVariantSchema = z.enum(['clash', 'roulette']);
export type CapRushVariant = z.infer<typeof capRushVariantSchema>;

export const capRushPayrollStatusSchema = z.enum([
  'under-cap',
  'first-apron',
  'second-apron',
  'illegal',
]);
export type CapRushPayrollStatus = z.infer<typeof capRushPayrollStatusSchema>;

export const capRushBucketSchema = z.enum([
  'elite',
  'star',
  'strong',
  'rotation',
  'budget',
  'wildcard',
]);
export type CapRushBucket = z.infer<typeof capRushBucketSchema>;

export interface CapRushSalaryAnchor {
  readonly overall: number;
  readonly thousands: number;
}

export const CAP_RUSH_SALARY_ANCHORS: readonly CapRushSalaryAnchor[] = [
  { overall: 40, thousands: 1_100 },
  { overall: 60, thousands: 3_100 },
  { overall: 65, thousands: 4_100 },
  { overall: 70, thousands: 5_200 },
  { overall: 75, thousands: 8_200 },
  { overall: 80, thousands: 13_200 },
  { overall: 85, thousands: 20_200 },
  { overall: 90, thousands: 29_000 },
  { overall: 95, thousands: 42_000 },
  { overall: 98, thousands: 56_500 },
  { overall: 99, thousands: 60_870 },
];

export interface CapRushOfferBucketRule {
  readonly bucket: CapRushBucket;
  readonly count: number;
  readonly minOverall: number;
  readonly maxOverall: number;
}

export const CAP_RUSH_OFFER_RECIPE: readonly CapRushOfferBucketRule[] = [
  { bucket: 'elite', count: 1, minOverall: 95, maxOverall: CAP_RUSH_MAX_OVERALL },
  { bucket: 'star', count: 1, minOverall: 90, maxOverall: CAP_RUSH_MAX_OVERALL },
  { bucket: 'strong', count: 2, minOverall: 80, maxOverall: 89 },
  { bucket: 'rotation', count: 2, minOverall: 75, maxOverall: 79 },
  { bucket: 'budget', count: 2, minOverall: 60, maxOverall: 74 },
  { bucket: 'wildcard', count: 2, minOverall: 40, maxOverall: CAP_RUSH_MAX_OVERALL },
];

export interface CapRushSpinPurchase {
  readonly priceDollars: number;
  readonly maxEligiblePayrollDollars: number;
  readonly tierOdds: {
    readonly 1: number;
    readonly 2: number;
    readonly 3: number;
  };
}

export const CAP_RUSH_SPIN_PURCHASES = {
  standard: {
    priceDollars: 10_000_000,
    maxEligiblePayrollDollars: CAP_RUSH_CAP_LINE_DOLLARS - 10_000_000,
    tierOdds: { 1: 0.7, 2: 0.3, 3: 0 },
  },
  surge: {
    priceDollars: 35_000_000,
    maxEligiblePayrollDollars: CAP_RUSH_CAP_LINE_DOLLARS - 35_000_000,
    tierOdds: { 1: 0.6, 2: 0.3, 3: 0.1 },
  },
} as const satisfies Record<'standard' | 'surge', CapRushSpinPurchase>;

export const capRushSpinPurchaseSchema = z.enum(['standard', 'surge']);
export type CapRushSpinPurchaseId = z.infer<typeof capRushSpinPurchaseSchema>;

export const capRushOfferIdSchema = z.string().regex(/^cro-[0-9a-f]{32}$/);
export const capRushCardIdSchema = z.string().regex(/^crc-[0-9a-f]{32}$/);

export const capRushDigestSchema = z.string().regex(/^[0-9a-f]{32}$/);

export const capRushVersionSetSchema = z.object({
  schemaVersion: z.literal(CAP_RUSH_SCHEMA_VERSION),
  rulesVersion: z.literal(CAP_RUSH_RULES_VERSION),
  salaryCurveVersion: z.literal(CAP_RUSH_SALARY_CURVE_VERSION),
  seedDerivationVersion: z.literal(CAP_RUSH_SEED_DERIVATION_VERSION),
  engineVersion: z.string().min(1).max(64),
  profileVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  catalogVersion: z.string().min(1).max(64),
  catalogHash: contentHashSchema,
  bracketHash: contentHashSchema,
  profileHash: contentHashSchema,
});
export type CapRushVersionSet = z.infer<typeof capRushVersionSetSchema>;

export const capRushCatalogSourceSchema = z.object({
  catalogVersion: z.string().min(1).max(64),
  catalogHash: z.string().regex(/^[0-9a-f]{64}$/),
  dataVersion: z.string().min(1).max(64),
  ratingsVersion: z.string().min(1).max(64),
  playerVersionIdVersion: z.string().min(1).max(64),
  positionNormalizationVersion: z.string().min(1).max(64),
});
export type CapRushCatalogSource = z.infer<typeof capRushCatalogSourceSchema>;

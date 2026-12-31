import { z } from 'zod';

export {
  HOT_SEAT_DRAFT_CLASS_VERSION,
  HOT_SEAT_DRAFT_WORKOUT_LIMIT,
  HOT_SEAT_MAX_HISTORY_SEASONS,
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  HOT_SEAT_STATE_SCHEMA_VERSION,
  HOT_SEAT_BUYOUT_DISCOUNT_RATE,
  HOT_SEAT_SUMMER_LEAGUE_INVITE_LIMIT,
  HOT_SEAT_TEN_DAY_MAX_CONSECUTIVE_STINTS,
  HOT_SEAT_TEN_DAY_SLOTS,
  HOT_SEAT_TRADE_DEADLINE_SLOT,
  HOT_SEAT_TWO_WAY_GAME_LIMIT,
  HOT_SEAT_TWO_WAY_MAX,
  HOT_SEAT_UDFA_POOL_SIZE,
  HOT_SEAT_UDFA_SIGN_LIMIT,
} from './hot-seat-versions.ts';

export const _idString = z.string().min(1).max(64);
export const _shortName = z.string().min(1).max(96);
export const _nonnegativeInt = z.number().int().nonnegative();
export const _isoDateTime = z.string().min(1).max(64);
export const _assetIdSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9._:-]*$/);

/**
 * Every scenario id a saved state may carry. `phi-2013` is retired from the
 * shelf (its ground-up rebuild is superseded by `det-2023`) but stays here
 * so existing saves keep validating; it is no longer startable.
 */
export const HOT_SEAT_SCENARIO_IDS = [
  'okc-2012',
  'phi-2013',
  'bkn-2013',
  'sas-2023',
  'det-2023',
] as const;
export const hotSeatScenarioIdSchema = z.enum(HOT_SEAT_SCENARIO_IDS);
export type HotSeatScenarioId = z.infer<typeof hotSeatScenarioIdSchema>;

/** Scenarios a new run may start in (setup validation, CLI lab ids). */
export const HOT_SEAT_STARTABLE_SCENARIO_IDS = [
  'okc-2012',
  'bkn-2013',
  'sas-2023',
  'det-2023',
] as const;
export const hotSeatStartableScenarioIdSchema = z.enum(HOT_SEAT_STARTABLE_SCENARIO_IDS);
export type HotSeatStartableScenarioId = z.infer<typeof hotSeatStartableScenarioIdSchema>;

/** Starting conditions a MyNBA run keeps after creation. */
export const MYNBA_RUN_VARIANTS = ['franchise', 'hot-seat', 'historical', 'fantasy-draft'] as const;
export const myNbaRunVariantSchema = z.enum(MYNBA_RUN_VARIANTS);
export type MyNbaRunVariant = z.infer<typeof myNbaRunVariantSchema>;

export const HOT_SEAT_PHASES = [
  'regular-season',
  'playoffs',
  'lottery-and-draft',
  'options-extensions-fa',
  'progression-and-retirements',
  'next-season-setup',
] as const;
export const hotSeatPhaseSchema = z.enum(HOT_SEAT_PHASES);
export type HotSeatPhase = z.infer<typeof hotSeatPhaseSchema>;

export const HOT_SEAT_STATUSES = ['active', 'completed', 'fired', 'continued'] as const;
export const hotSeatStatusSchema = z.enum(HOT_SEAT_STATUSES);
export type HotSeatStatus = z.infer<typeof hotSeatStatusSchema>;

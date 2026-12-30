import { z } from 'zod';
import { HOT_SEAT_MAX_HISTORY_SEASONS, HOT_SEAT_STATE_SCHEMA_VERSION } from './hot-seat-versions.ts';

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

export const HOT_SEAT_SCENARIO_IDS = ['okc-2012', 'phi-2013', 'bkn-2013', 'sas-2023'] as const;
export const hotSeatScenarioIdSchema = z.enum(HOT_SEAT_SCENARIO_IDS);
export type HotSeatScenarioId = z.infer<typeof hotSeatScenarioIdSchema>;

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

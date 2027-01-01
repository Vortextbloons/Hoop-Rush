import { z } from 'zod';

export {
  UNIVERSE_DRAFT_CLASS_VERSION,
  UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS,
  UNIVERSE_DRAFT_CLASS_VERSION_LEGACY,
  UNIVERSE_DRAFT_WORKOUT_LIMIT,
  UNIVERSE_MAX_HISTORY_SEASONS,
  UNIVERSE_MAX_ROSTER_SIZE,
  UNIVERSE_MIN_ROSTER_SIZE,
  UNIVERSE_STATE_SCHEMA_VERSION,
  UNIVERSE_BUYOUT_DISCOUNT_RATE,
  UNIVERSE_SUMMER_LEAGUE_INVITE_LIMIT,
  UNIVERSE_TEN_DAY_MAX_CONSECUTIVE_STINTS,
  UNIVERSE_TEN_DAY_SLOTS,
  UNIVERSE_TRADE_DEADLINE_SLOT,
  UNIVERSE_TWO_WAY_GAME_LIMIT,
  UNIVERSE_TWO_WAY_MAX,
  UNIVERSE_UDFA_POOL_SIZE,
  UNIVERSE_UDFA_SIGN_LIMIT,
} from './universe-versions.ts';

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
 * Legacy Hot Seat scenario ids. Retired from new-game selection; kept so
 * existing saves and persisted scenario records keep validating and
 * presenting under the legacy rule set.
 */
export const HOT_SEAT_SCENARIO_IDS = ['okc-2012', 'phi-2013', 'bkn-2013', 'sas-2023', 'det-2023'] as const;
export const hotSeatScenarioIdSchema = z.enum(HOT_SEAT_SCENARIO_IDS);
export type HotSeatScenarioId = z.infer<typeof hotSeatScenarioIdSchema>;

/** Rebuild Rush launch scenario ids. */
export const REBUILD_RUSH_SCENARIO_IDS = [
  'start-with-nothing',
  'generational-debt',
  'five-foot-franchise',
  'daddys-money',
  'the-lebron-paradox',
  'public-enemy-number-one',
  'the-pawn-shop',
  'the-basketball-academy',
] as const;
export const rebuildRushScenarioIdSchema = z.enum(REBUILD_RUSH_SCENARIO_IDS);
export type RebuildRushScenarioId = z.infer<typeof rebuildRushScenarioIdSchema>;

/** Every scenario id a saved state or scenario record may carry. */
export const UNIVERSE_SCENARIO_IDS = [...HOT_SEAT_SCENARIO_IDS, ...REBUILD_RUSH_SCENARIO_IDS] as const;
export const universeScenarioIdSchema = z.enum(UNIVERSE_SCENARIO_IDS);
export type UniverseScenarioId = z.infer<typeof universeScenarioIdSchema>;

/**
 * Scenario ids accepted by setup validation. Legacy startable Hot Seat ids
 * remain accepted for replay/testing/save compatibility (retired `phi-2013`
 * stays save-only); the new-game UI only offers the Rebuild Rush catalog.
 */
export const UNIVERSE_STARTABLE_SCENARIO_IDS = ['okc-2012', 'bkn-2013', 'sas-2023', 'det-2023', ...REBUILD_RUSH_SCENARIO_IDS] as const;
export const universeStartableScenarioIdSchema = z.enum(UNIVERSE_STARTABLE_SCENARIO_IDS);
export type UniverseStartableScenarioId = z.infer<typeof universeStartableScenarioIdSchema>;

/** Starting conditions a MyNBA run keeps after creation. */
export const UNIVERSE_RUN_VARIANTS = ['franchise', 'hot-seat', 'fantasy-draft'] as const;
export const universeRunVariantSchema = z.enum(UNIVERSE_RUN_VARIANTS);
export type UniverseRunVariant = z.infer<typeof universeRunVariantSchema>;

export const UNIVERSE_PHASES = [
  'regular-season',
  'playoffs',
  'lottery-and-draft',
  'options-extensions-fa',
  'progression-and-retirements',
  'next-season-setup',
] as const;
export const universePhaseSchema = z.enum(UNIVERSE_PHASES);
export type UniversePhase = z.infer<typeof universePhaseSchema>;

export const UNIVERSE_STATUSES = ['active', 'completed', 'fired', 'continued'] as const;
export const universeStatusSchema = z.enum(UNIVERSE_STATUSES);
export type UniverseStatus = z.infer<typeof universeStatusSchema>;

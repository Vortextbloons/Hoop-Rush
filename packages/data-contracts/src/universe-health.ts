import { z } from 'zod';

/** Longest injury absence Hot Seat tracks (a full season-ending absence). */
export const UNIVERSE_MAX_INJURY_GAMES = 82 as const;

export const UNIVERSE_INJURY_SEVERITIES = [
  'day-to-day',
  'short-term',
  'long-term',
  'season-ending',
] as const;
export const universeInjurySeveritySchema = z.enum(UNIVERSE_INJURY_SEVERITIES);
export type UniverseInjurySeverity = z.infer<typeof universeInjurySeveritySchema>;

export const UNIVERSE_TRAINING_STAFF_QUALITIES = [
  'basic',
  'standard',
  'advanced',
  'elite',
] as const;
export const universeTrainingStaffQualitySchema = z.enum(UNIVERSE_TRAINING_STAFF_QUALITIES);
export type UniverseTrainingStaffQuality = z.infer<typeof universeTrainingStaffQualitySchema>;

/** Arcade-friendly default (55% of the baseline injury rate). */
export const UNIVERSE_INJURY_FREQUENCY_DEFAULT = 55 as const;
export const UNIVERSE_INJURY_FREQUENCY_MAX = 150 as const;
export const UNIVERSE_MAX_REST_DAYS = 14 as const;

export const universeHealthSettingsSchema = z.object({
  injuryFrequency: z
    .number()
    .int()
    .min(0)
    .max(UNIVERSE_INJURY_FREQUENCY_MAX)
    .default(UNIVERSE_INJURY_FREQUENCY_DEFAULT),
  trainingStaffQuality: universeTrainingStaffQualitySchema.default('standard'),
});
export type UniverseHealthSettings = z.infer<typeof universeHealthSettingsSchema>;

export const UNIVERSE_DEFAULT_HEALTH_SETTINGS: UniverseHealthSettings = {
  injuryFrequency: UNIVERSE_INJURY_FREQUENCY_DEFAULT,
  trainingStaffQuality: 'standard',
};

export const universeRecentLoadSchema = z.object({
  dayOffset: z.number().int().nonnegative(),
  minutes: z.number().min(0).max(96),
});
export type UniverseRecentLoad = z.infer<typeof universeRecentLoadSchema>;

import { z } from 'zod';

/** Longest injury absence Hot Seat tracks (a full season-ending absence). */
export const HOT_SEAT_MAX_INJURY_GAMES = 82 as const;

export const HOT_SEAT_INJURY_SEVERITIES = [
  'day-to-day',
  'short-term',
  'long-term',
  'season-ending',
] as const;
export const hotSeatInjurySeveritySchema = z.enum(HOT_SEAT_INJURY_SEVERITIES);
export type HotSeatInjurySeverity = z.infer<typeof hotSeatInjurySeveritySchema>;

export const HOT_SEAT_TRAINING_STAFF_QUALITIES = [
  'basic',
  'standard',
  'advanced',
  'elite',
] as const;
export const hotSeatTrainingStaffQualitySchema = z.enum(HOT_SEAT_TRAINING_STAFF_QUALITIES);
export type HotSeatTrainingStaffQuality = z.infer<typeof hotSeatTrainingStaffQualitySchema>;

/** Arcade-friendly default (55% of the baseline injury rate). */
export const HOT_SEAT_INJURY_FREQUENCY_DEFAULT = 55 as const;
export const HOT_SEAT_INJURY_FREQUENCY_MAX = 150 as const;
export const HOT_SEAT_MAX_REST_DAYS = 14 as const;

export const hotSeatHealthSettingsSchema = z.object({
  injuryFrequency: z
    .number()
    .int()
    .min(0)
    .max(HOT_SEAT_INJURY_FREQUENCY_MAX)
    .default(HOT_SEAT_INJURY_FREQUENCY_DEFAULT),
  trainingStaffQuality: hotSeatTrainingStaffQualitySchema.default('standard'),
});
export type HotSeatHealthSettings = z.infer<typeof hotSeatHealthSettingsSchema>;

export const HOT_SEAT_DEFAULT_HEALTH_SETTINGS: HotSeatHealthSettings = {
  injuryFrequency: HOT_SEAT_INJURY_FREQUENCY_DEFAULT,
  trainingStaffQuality: 'standard',
};

export const hotSeatRecentLoadSchema = z.object({
  dayOffset: z.number().int().nonnegative(),
  minutes: z.number().min(0).max(96),
});
export type HotSeatRecentLoad = z.infer<typeof hotSeatRecentLoadSchema>;

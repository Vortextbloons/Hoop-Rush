import { z } from 'zod';

/**
 * Compact per-player counting totals for one season split. The Legacy career
 * and season edition records share this shape so historical facts can be
 * recomputed without a second accumulator.
 */
export const hoopLegacyPlayerTotalsSchema = z
  .object({
    gamesPlayed: z.number().int().nonnegative(),
    gamesStarted: z.number().int().nonnegative(),
    seconds: z.number().int().nonnegative(),
    points: z.number().int().nonnegative(),
    rebounds: z.number().int().nonnegative(),
    offRebounds: z.number().int().nonnegative(),
    defRebounds: z.number().int().nonnegative(),
    assists: z.number().int().nonnegative(),
    steals: z.number().int().nonnegative(),
    blocks: z.number().int().nonnegative(),
    turnovers: z.number().int().nonnegative(),
    fouls: z.number().int().nonnegative(),
    fgm: z.number().int().nonnegative(),
    fga: z.number().int().nonnegative(),
    tpm: z.number().int().nonnegative(),
    tpa: z.number().int().nonnegative(),
    ftm: z.number().int().nonnegative(),
    fta: z.number().int().nonnegative(),
  })
  .strict();
export type HoopLegacyPlayerTotals = z.infer<typeof hoopLegacyPlayerTotalsSchema>;

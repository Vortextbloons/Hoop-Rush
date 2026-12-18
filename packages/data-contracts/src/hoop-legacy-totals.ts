import { z } from 'zod';
import { playerCountingTotalsShape } from './schema-primitives.ts';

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
    ...playerCountingTotalsShape,
  })
  .strict();
export type HoopLegacyPlayerTotals = z.infer<typeof hoopLegacyPlayerTotalsSchema>;

import { z } from 'zod';
import { tapeStatFieldValues } from './schema-primitives.ts';

const tapeStatSchema = z.number().int().min(0).max(10000);
export const gameTapeStatLineSchema = z.tuple([
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
  tapeStatSchema,
]);
export type GameTapeStatLine = z.infer<typeof gameTapeStatLineSchema>;
export const GAME_TAPE_STAT_FIELDS = [...tapeStatFieldValues, 'teamRebounds'] as const;
export const gameTapeTripSchema = z.object({
  kind: z.literal('trip'),
  index: z.number().int().nonnegative(),
  period: z.number().int().min(1).max(40),
  clockSeconds: z.number().min(0).max(3600),
  offense: z.union([z.literal(0), z.literal(1)]),
  ended: z.boolean(),
  secondsElapsed: z.number().min(0).max(3600),
  homeScore: z.number().int().nonnegative(),
  awayScore: z.number().int().nonnegative(),
  homeDeltas: z.array(gameTapeStatLineSchema).length(5),
  awayDeltas: z.array(gameTapeStatLineSchema).length(5),
  homeTeamDeltas: gameTapeStatLineSchema,
  awayTeamDeltas: gameTapeStatLineSchema,
});
export type GameTapeTrip = z.infer<typeof gameTapeTripSchema>;
export const gameTapePeriodSchema = z.object({
  kind: z.literal('period'),
  index: z.number().int().nonnegative(),
  period: z.number().int().min(1).max(40),
  homeScore: z.number().int().nonnegative(),
  awayScore: z.number().int().nonnegative(),
});
export const gameTapeEventSchema = z.discriminatedUnion('kind', [
  gameTapeTripSchema,
  gameTapePeriodSchema,
]);
export type GameTapeEvent = z.infer<typeof gameTapeEventSchema>;

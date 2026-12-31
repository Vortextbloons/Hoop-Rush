import { z } from 'zod';

export const modeIdSchema = z.enum([
  'franchise-universe',
  'classic',
  'havoc',
  'cap-rush',
  'hot-seat',
]);
export type ModeId = z.infer<typeof modeIdSchema>;
export const multiplayerFormatIdSchema = z.enum(['season', 'duel', 'havoc', 'cap-rush']);
export type MultiplayerFormatId = z.infer<typeof multiplayerFormatIdSchema>;
export const fixedFiveSetupSchema = z.object({
  sourceMode: z.enum(['classic', 'sandbox']),
  variant: z.enum(['ratings', 'ball-knowledge']),
});
export const havocSetupSchema = z.object({ variant: z.enum(['standard', 'curated']) });
export type MultiplayerSetup = Record<string, string>;

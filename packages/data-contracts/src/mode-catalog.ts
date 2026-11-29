import { z } from 'zod';

export const modeIdSchema = z.enum([
  'classic',
  'sandbox',
  'havoc',
  'draft-duel',
  'cap-rush',
  'full-court',
  'hoop-legacy',
]);
export type ModeId = z.infer<typeof modeIdSchema>;
export const multiplayerFormatIdSchema = z.enum([
  'season',
  'duel',
  'draft-duel',
  'havoc',
  'cap-rush',
]);
export type MultiplayerFormatId = z.infer<typeof multiplayerFormatIdSchema>;
export const fixedFiveSetupSchema = z.object({
  sourceMode: z.enum(['classic', 'sandbox']),
  variant: z.enum(['ratings', 'ball-knowledge']),
});
export const draftDuelSetupSchema = z.object({
  fairness: z.enum(['fair', 'unfair']),
  variant: z.enum(['ratings', 'ball-knowledge']),
});
export const havocSetupSchema = z.object({ variant: z.enum(['standard', 'curated']) });
export type MultiplayerSetup = Record<string, string>;

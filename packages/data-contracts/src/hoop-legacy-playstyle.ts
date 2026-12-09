import { z } from 'zod';
import { commandIdSchema, idSchema } from './ids.ts';

/**
 * The player-facing Hoop Legacy playstyle controls: a small set of tendencies
 * the athlete can set independently of ratings. Each key names a value the
 * shared simulation already consumes when it prepares a game (controlled
 * career players carry no anchors or offensive-load evidence, so their
 * tendencies are the source):
 *
 * - `shotRate`: finishing demand (more/fewer of the team's shots) in
 *   `finishingDemand`.
 * - `threePointRate`: the three-point share of attempts, spacing weight, and
 *   the scouting spacing evidence in `threePointTarget` / `spacingScore`.
 * - `rimFrequency`: the rim share of the two-point shot mix in
 *   `blendedZoneWeights`, plus the rim-runner archetype threshold.
 * - `passRate`: pass probability and creation responsibility in
 *   `passProbability` / `creationResponsibility`.
 * - `isolationRate`: isolation action share and the on-ball creation style
 *   factor in `actionWeights` / `creationResponsibility`.
 *
 * Neighboring tendencies are deliberately not controls here: `usageRate`
 * overlaps `shotRate` as a volume dial, `driveRate` only feeds a capped
 * secondary rim pull inside isolation/pick-and-roll zone weights, and the
 * `spotUp` action weight mostly routes initiation to a teammate finisher
 * rather than the athlete's own catch-and-shoot attempts (own catch-and-shoot
 * volume follows `threePointRate` through the spacing weight).
 */
export const HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS = [
  'shotRate',
  'threePointRate',
  'rimFrequency',
  'passRate',
  'isolationRate',
] as const;
export const hoopLegacyPlaystyleTendencyKeySchema = z.enum(HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS);
export type HoopLegacyPlaystyleTendencyKey = z.infer<typeof hoopLegacyPlaystyleTendencyKeySchema>;

const hoopLegacyPlaystyleTendencyValueSchema = z.number().min(0).max(100);

/** The changed playstyle values; at least one control must be present. */
export const hoopLegacyPlaystyleTendenciesSchema = z
  .object({
    shotRate: hoopLegacyPlaystyleTendencyValueSchema.optional(),
    threePointRate: hoopLegacyPlaystyleTendencyValueSchema.optional(),
    rimFrequency: hoopLegacyPlaystyleTendencyValueSchema.optional(),
    passRate: hoopLegacyPlaystyleTendencyValueSchema.optional(),
    isolationRate: hoopLegacyPlaystyleTendencyValueSchema.optional(),
  })
  .strict()
  .refine(
    (tendencies) =>
      HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS.some((key) => tendencies[key] !== undefined),
    { message: 'a playstyle update must set at least one tendency' },
  );
export type HoopLegacyPlaystyleTendencies = z.infer<typeof hoopLegacyPlaystyleTendenciesSchema>;

/**
 * Sets the controlled athlete's playstyle tendencies during a career. The
 * command carries absolute values for only the named controls; ratings,
 * development caps, role, and overall never move, and the stored draft facts
 * (prospect, scouting evidence) are history and never rewritten.
 */
export const hoopLegacyPlaystyleCommandSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    tendencies: hoopLegacyPlaystyleTendenciesSchema,
    committedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyPlaystyleCommand = z.infer<typeof hoopLegacyPlaystyleCommandSchema>;

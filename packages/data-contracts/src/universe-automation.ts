import { z } from 'zod';

/**
 * Run-level staff delegation policy for MyNBA / Hot Seat. Absent on older
 * saves: readers merge the missing field over UNIVERSE_DEFAULT_AUTOMATION_SETTINGS.
 */
export const UNIVERSE_INCOMING_OFFER_POLICIES = [
  'review',
  'decline-unneeded',
  'decline-all',
] as const;
export const universeIncomingOfferPolicySchema = z.enum(UNIVERSE_INCOMING_OFFER_POLICIES);
export type UniverseIncomingOfferPolicy = z.infer<typeof universeIncomingOfferPolicySchema>;

export const universeAutomationSettingsSchema = z.object({
  /** Staff decides your pending team options when the offseason desk opens. */
  offseasonOptions: z.boolean().default(false),
  /** Staff handles early-extension decisions for eligible players on your roster. */
  offseasonExtensions: z.boolean().default(false),
  /** Staff submits free-agent bids during each free-agency wave. */
  offseasonFreeAgency: z.boolean().default(false),
  /** Staff advances the offseason desk automatically through delegated duties. */
  autoCompleteOffseason: z.boolean().default(false),
  /** Staff runs player progression and retirements automatically. */
  autoProgression: z.boolean().default(false),
  /** Staff rolls into the next season automatically after progression. */
  autoNextSeason: z.boolean().default(false),
  /** Incoming trade offers policy: always review, filter by need, or decline all. */
  incomingOffers: universeIncomingOfferPolicySchema.default('review'),
  /** Whether live rival offers stop interactive sim batches (default: pause). */
  pauseOnLiveOffer: z.boolean().default(true),
  /** Staff reveals the lottery and runs the rookie draft, including your picks. */
  autoDraft: z.boolean().default(false),
  /** Staff keeps your rotation, minutes, and best-fit system in sync with the roster. */
  autoRotation: z.boolean().default(false),
  /** Staff manages training load and rests heavily fatigued players before games. */
  autoHealth: z.boolean().default(false),
});
export type UniverseAutomationSettings = z.infer<typeof universeAutomationSettingsSchema>;

export const UNIVERSE_DEFAULT_AUTOMATION_SETTINGS: UniverseAutomationSettings = {
  offseasonOptions: false,
  offseasonExtensions: false,
  offseasonFreeAgency: false,
  autoCompleteOffseason: false,
  autoProgression: false,
  autoNextSeason: false,
  incomingOffers: 'review',
  pauseOnLiveOffer: true,
  autoDraft: false,
  autoRotation: false,
  autoHealth: false,
};

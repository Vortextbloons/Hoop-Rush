import { z } from 'zod';

/**
 * Run-level staff delegation policy for MyNBA / Hot Seat. Absent on older
 * saves: readers merge the missing field over UNIVERSE_DEFAULT_AUTOMATION_SETTINGS.
 */
export const UNIVERSE_INCOMING_OFFER_POLICIES = ['review', 'decline-unneeded', 'decline-all', 'auto-accept'] as const;
export const universeIncomingOfferPolicySchema = z.enum(UNIVERSE_INCOMING_OFFER_POLICIES);

/** How boldly staff act on the fuzzy thresholds (rest, need, value floors). */
export const UNIVERSE_STAFF_AGGRESSIVENESS = ['conservative', 'balanced', 'aggressive'] as const;
export const universeStaffAggressivenessSchema = z.enum(UNIVERSE_STAFF_AGGRESSIVENESS);
export type UniverseStaffAggressiveness = z.infer<typeof universeStaffAggressivenessSchema>;

/** Phases where delegated automation pauses for a manual decision. */
export const UNIVERSE_AUTOMATION_CHECKPOINT_PHASES = ['lottery-and-draft', 'progression-and-retirements'] as const;
export const universeAutomationCheckpointPhaseSchema = z.enum(UNIVERSE_AUTOMATION_CHECKPOINT_PHASES);
export type UniverseAutomationCheckpointPhase = z.infer<typeof universeAutomationCheckpointPhaseSchema>;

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
  /** Incoming trade offers policy: always review, filter by need, decline all, or auto-accept bargains. */
  incomingOffers: universeIncomingOfferPolicySchema.default('review'),
  /** Minimum net-gain ratio (net gain ÷ outgoing value) for auto-accepted offers. */
  autoAcceptMinRatio: z.number().min(-0.5).max(1).default(0.1),
  /** Staff aggressiveness: scales rest/need/value thresholds around today's balanced read. */
  aggressiveness: universeStaffAggressivenessSchema.default('balanced'),
  /** Staff never auto-declines or auto-accepts packages involving your first-round picks. */
  protectFirstRoundPicks: z.boolean().default(true),
  /** Staff never rests star regulars (82+ OVR) during the playoffs. */
  playoffStarProtection: z.boolean().default(false),
  /** Delegated automation pauses at these phases instead of walking through them. */
  checkpointPhases: z.array(universeAutomationCheckpointPhaseSchema).max(2).default([]),
  /** Staff keeps the development focus on your highest-upside young regular. */
  autoDevelopmentFocus: z.boolean().default(false),
  /** Staff assigns remaining draft workouts to the top of your board. */
  autoWorkouts: z.boolean().default(false),
  /** Whether live rival offers stop interactive sim batches (default: pause). */
  pauseOnLiveOffer: z.boolean().default(true),
  /** Staff reveals the lottery and runs the rookie draft, including your picks. */
  autoDraft: z.boolean().default(false),
  /** Staff keeps your rotation, minutes, and best-fit system in sync with the roster. */
  autoRotation: z.boolean().default(false),
  /** Staff manages training load and rests heavily fatigued players before games. */
  autoHealth: z.boolean().default(false),
  /** Staff signs undrafted free agents into open roster spots after the draft. Works without autoDraft. */
  autoUdfaSignings: z.boolean().default(false),
  /** Staff invites your drafted rookies (and best remaining prospects) to summer league. */
  autoSummerLeagueInvites: z.boolean().default(false),
  /** Staff sets the training focus and offseason program from your roster profile. */
  autoCoachingPlan: z.boolean().default(false),
  /** Staff never auto-declines or auto-accepts packages shipping an 85+ OVR player. */
  protectStarPlayers: z.boolean().default(true),
  /** Auto-rotation keeps promised minutes whole where health allows. */
  respectRolePromises: z.boolean().default(true),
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
  autoAcceptMinRatio: 0.1,
  aggressiveness: 'balanced',
  protectFirstRoundPicks: true,
  playoffStarProtection: false,
  checkpointPhases: [],
  autoDevelopmentFocus: false,
  autoWorkouts: false,
  pauseOnLiveOffer: true,
  autoDraft: false,
  autoRotation: false,
  autoHealth: false,
  autoUdfaSignings: false,
  autoSummerLeagueInvites: false,
  autoCoachingPlan: false,
  protectStarPlayers: true,
  respectRolePromises: true,
};

export const UNIVERSE_AUTOMATION_PRESET_IDS = ['manual', 'balanced-staff', 'hands-off'] as const;
export type UniverseAutomationPresetId = (typeof UNIVERSE_AUTOMATION_PRESET_IDS)[number];

export interface UniverseAutomationPreset {
  readonly id: UniverseAutomationPresetId;
  readonly label: string;
  readonly description: string;
  /** Complete settings bundle: applying a preset replaces the whole policy. */
  readonly settings: UniverseAutomationSettings;
}

/**
 * One-click staff policies. Presets are bundles of the same individual
 * settings the Advanced section edits — there is no second state to keep
 * in sync, and any manual tweak simply reads back as a custom mix.
 */
export const UNIVERSE_AUTOMATION_PRESETS: readonly UniverseAutomationPreset[] = [
  {
    id: 'manual',
    label: 'My call',
    description: 'No delegated duties. Every decision waits for you; offers pause the sim by default.',
    settings: { ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS },
  },
  {
    id: 'balanced-staff',
    label: 'Balanced staff',
    description:
      'Staff runs health, rotation, development focus, and UDFA signings; the trade desk filters by need. Everything else stays manual.',
    settings: {
      ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS,
      autoHealth: true,
      autoRotation: true,
      autoDevelopmentFocus: true,
      autoUdfaSignings: true,
      incomingOffers: 'decline-unneeded',
    },
  },
  {
    id: 'hands-off',
    label: 'Hands-off GM',
    description:
      'Staff runs everything — draft, offseason, progression, next season — and executes clear bargain trades. Guardrails still protect first-round picks and star players.',
    settings: {
      ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS,
      offseasonOptions: true,
      offseasonExtensions: true,
      offseasonFreeAgency: true,
      autoCompleteOffseason: true,
      autoProgression: true,
      autoNextSeason: true,
      incomingOffers: 'auto-accept',
      pauseOnLiveOffer: false,
      autoDraft: true,
      autoWorkouts: true,
      autoRotation: true,
      autoDevelopmentFocus: true,
      autoHealth: true,
      autoUdfaSignings: true,
      autoSummerLeagueInvites: true,
      autoCoachingPlan: true,
    },
  },
];

/** Which preset a settings object exactly matches, or `'custom'` when the player has tuned individual duties. */
export function universeAutomationPresetIdOf(settings: UniverseAutomationSettings): UniverseAutomationPresetId | 'custom' {
  for (const preset of UNIVERSE_AUTOMATION_PRESETS) {
    const matches = (Object.keys(preset.settings) as (keyof UniverseAutomationSettings)[]).every((key) => {
      const expected = preset.settings[key];
      const actual = settings[key];
      if (Array.isArray(expected) && Array.isArray(actual)) {
        return expected.length === actual.length && expected.every((value, index) => value === actual[index]);
      }
      return expected === actual;
    });
    if (matches) return preset.id;
  }
  return 'custom';
}

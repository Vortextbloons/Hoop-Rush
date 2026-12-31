import { z } from 'zod';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { universeStartableScenarioIdSchema } from './universe.ts';
import { universeSettingsSchema } from './universe-settings.ts';
import { universeAutomationSettingsSchema } from './universe-automation.ts';
import { addIssue } from './validation-issue.ts';

export const UNIVERSE_SETUP_KINDS = ['franchise', 'hot-seat', 'fantasy-draft'] as const;

/**
 * Legacy injury-frequency preset (0–150, league default 55) seeded at run
 * creation. New setups send the full Universe Settings registry instead;
 * when both are present they must agree (see the setup refinement below).
 */
const injuryFrequencySchema = z.number().int().min(0).max(150).optional();

/** How strongly real players' sim careers anchor to their real catalog arcs. */
export const UNIVERSE_DESTINY_MODES = ['true-history', 'alternate-timeline', 'wild-card'] as const;
export const universeDestinyModeSchema = z.enum(UNIVERSE_DESTINY_MODES);
export type UniverseDestinyMode = z.infer<typeof universeDestinyModeSchema>;

/** History-drift slider position each legacy destiny mode maps to. */
export const UNIVERSE_HISTORY_DRIFT_BY_DESTINY: Readonly<Record<UniverseDestinyMode, number>> = {
  'true-history': 0,
  'alternate-timeline': 50,
  'wild-card': 100,
};

/**
 * How a MyNBA run starts. Every variant shares the Hot Seat league state and
 * gameplay; `kind` selects the starting conditions and challenge rules.
 */
export const universeSetupSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('franchise'),
      seasonKey: seasonKeySchema,
      userTeamId: franchiseIdSchema,
      injuryFrequency: injuryFrequencySchema,
      destiny: universeDestinyModeSchema.optional(),
      settings: universeSettingsSchema.optional(),
      /** Staff delegation preset chosen at creation; missing fields stay manual. */
      automation: universeAutomationSettingsSchema.partial().optional(),
    }),
    z.object({
      kind: z.literal('hot-seat'),
      scenarioId: universeStartableScenarioIdSchema,
      injuryFrequency: injuryFrequencySchema,
      destiny: universeDestinyModeSchema.optional(),
      settings: universeSettingsSchema.optional(),
      automation: universeAutomationSettingsSchema.partial().optional(),
    }),
    z.object({
      kind: z.literal('fantasy-draft'),
      seasonKey: seasonKeySchema,
      userTeamId: franchiseIdSchema,
      playerIds: z.array(playerIdSchema).min(1),
      injuryFrequency: injuryFrequencySchema,
      destiny: universeDestinyModeSchema.optional(),
      settings: universeSettingsSchema.optional(),
      automation: universeAutomationSettingsSchema.partial().optional(),
    }),
  ])
  .superRefine((setup, ctx) => {
    // Legacy destiny/injury fields and the new settings registry may both be
    // sent (older callers, replays) — but never with conflicting values.
    if (setup.settings !== undefined && setup.destiny !== undefined) {
      if (setup.settings.historyDrift !== UNIVERSE_HISTORY_DRIFT_BY_DESTINY[setup.destiny]) {
        addIssue(ctx, ['settings', 'historyDrift'], 'settings.historyDrift conflicts with destiny');
      }
    }
    if (setup.settings !== undefined && setup.injuryFrequency !== undefined) {
      if (setup.settings.injuryFrequency !== setup.injuryFrequency) {
        addIssue(ctx, ['settings', 'injuryFrequency'], 'settings.injuryFrequency conflicts with injuryFrequency');
      }
    }
    if (setup.kind !== 'fantasy-draft') return;
    if (new Set(setup.playerIds).size !== setup.playerIds.length) {
      addIssue(ctx, ['playerIds'], 'playerIds cannot repeat');
    }
  });

export type UniverseSetup = z.infer<typeof universeSetupSchema>;
export type UniverseSetupKind = UniverseSetup['kind'];
export type UniverseFranchiseSetup = Extract<UniverseSetup, { kind: 'franchise' }>;
export type UniverseFantasyDraftSetup = Extract<UniverseSetup, { kind: 'fantasy-draft' }>;

import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { UNIVERSE_RULES_VERSION } from './universe-edition-versions.ts';

export const universePresetIdSchema = z.enum(['franchise', 'classic', 'sandbox', 'havoc', 'rebuild-rush']);
export type UniversePresetId = z.infer<typeof universePresetIdSchema>;

export const universeRuleCategorySchema = z.enum(['league', 'roster', 'simulation', 'arcade', 'health', 'economy', 'progression']);
export type UniverseRuleCategory = z.infer<typeof universeRuleCategorySchema>;

export const universeRuleEditPolicySchema = z.enum(['preset-locked', 'creation-only', 'editable']);
export type UniverseRuleEditPolicy = z.infer<typeof universeRuleEditPolicySchema>;

export const universeRuleEffectiveTimingSchema = z.enum(['creation-only', 'next-game', 'next-new-injury', 'next-progression']);
export type UniverseRuleEffectiveTiming = z.infer<typeof universeRuleEffectiveTimingSchema>;

export const universeRulePersistenceSchema = z.enum(['frozen-in-run', 'editable-in-save']);
export type UniverseRulePersistence = z.infer<typeof universeRulePersistenceSchema>;

export const universeRuleVisibilitySchema = z.enum(['visible', 'advanced']);
export type UniverseRuleVisibility = z.infer<typeof universeRuleVisibilitySchema>;

export const universeRuleValueTypeSchema = z.enum(['boolean', 'integer', 'enum']);
export type UniverseRuleValueType = z.infer<typeof universeRuleValueTypeSchema>;

const leagueRulesSchema = z
  .object({ playoffTeamsPerConference: z.literal(8), playoffSeriesBestOf: z.union([z.literal(5), z.literal(7)]) })
  .strict();
const rosterRulesSchema = z
  .object({ mode: z.enum(['five-player', 'full-roster']), draftFormat: z.enum(['classic-roll', 'free-build', 'havoc-roll', 'none']) })
  .strict();
const simulationRulesSchema = z.object({ cpuPrecompute: z.boolean() }).strict();
const arcadeRulesSchema = z.object({ mutations: z.boolean(), comparisonBaseline: z.boolean() }).strict();
const healthRulesSchema = z
  .object({
    enabled: z.boolean(),
    injuryFrequency: z.number().int().min(0).max(150),
    injurySeverity: z.number().int().min(0).max(100),
    injuryDuration: z.number().int().min(0).max(100),
    fatigueAccumulation: z.number().int().min(0).max(100),
  })
  .strict();
const economyRulesSchema = z
  .object({
    enabled: z.boolean(),
    incomingTradeOffers: z.number().int().min(0).max(100),
    rivalTradeStandards: z.number().int().min(0).max(100),
  })
  .strict();
const progressionRulesSchema = z
  .object({
    enabled: z.boolean(),
    multiSeason: z.boolean(),
    historyDrift: z.number().int().min(0).max(100),
    playerGrowth: z.number().int().min(0).max(100),
    draftClassQuality: z.number().int().min(0).max(100),
  })
  .strict();

export type UniverseRules = {
  readonly league: { readonly playoffTeamsPerConference: number; readonly playoffSeriesBestOf: 5 | 7 };
  readonly roster: {
    readonly mode: 'five-player' | 'full-roster';
    readonly draftFormat: 'classic-roll' | 'free-build' | 'havoc-roll' | 'none';
  };
  readonly simulation: { readonly cpuPrecompute: boolean };
  readonly arcade: { readonly mutations: boolean; readonly comparisonBaseline: boolean };
  readonly health: {
    readonly enabled: boolean;
    readonly injuryFrequency: number;
    readonly injurySeverity: number;
    readonly injuryDuration: number;
    readonly fatigueAccumulation: number;
  };
  readonly economy: { readonly enabled: boolean; readonly incomingTradeOffers: number; readonly rivalTradeStandards: number };
  readonly progression: {
    readonly enabled: boolean;
    readonly multiSeason: boolean;
    readonly historyDrift: number;
    readonly playerGrowth: number;
    readonly draftClassQuality: number;
  };
};

export const universeRulesSchema = z
  .object({
    league: leagueRulesSchema,
    roster: rosterRulesSchema,
    simulation: simulationRulesSchema,
    arcade: arcadeRulesSchema,
    health: healthRulesSchema,
    economy: economyRulesSchema,
    progression: progressionRulesSchema,
  })
  .strict()
  .superRefine((rules, ctx) => {
    for (const issue of validateUniverseRules(rules as UniverseRules)) {
      addIssue(ctx, [...issue.path], issue.message);
    }
  });

export interface UniverseRuleValidationIssue {
  readonly path: readonly string[];
  readonly message: string;
}
export function validateUniverseRules(rules: UniverseRules): UniverseRuleValidationIssue[] {
  const issues: UniverseRuleValidationIssue[] = [];
  const fail = (path: readonly string[], message: string): void => {
    issues.push({ path, message });
  };
  const fivePlayer = rules.roster.mode === 'five-player';
  if (fivePlayer && rules.simulation.cpuPrecompute !== true) {
    fail(['simulation', 'cpuPrecompute'], 'five-player modes require frozen CPU precompute');
  }
  if (!fivePlayer && rules.simulation.cpuPrecompute) {
    fail(['simulation', 'cpuPrecompute'], 'full-roster modes simulate live and cannot use CPU precompute');
  }
  if (fivePlayer) {
    if (rules.health.enabled) fail(['health', 'enabled'], 'five-player modes do not run the health system');
    if (rules.economy.enabled) fail(['economy', 'enabled'], 'five-player modes do not run contracts or the economy');
    if (rules.progression.enabled || rules.progression.multiSeason) {
      fail(['progression', 'enabled'], 'five-player modes are single-season and do not run progression');
    }
    if (rules.roster.draftFormat === 'none') fail(['roster', 'draftFormat'], 'five-player modes require an arcade draft format');
  } else {
    if (rules.roster.draftFormat !== 'none') {
      fail(['roster', 'draftFormat'], 'full-roster modes build rosters directly and use draftFormat none');
    }
    if (!rules.progression.multiSeason) {
      fail(['progression', 'multiSeason'], 'full-roster modes are persistent multi-season runs');
    }
    if (rules.progression.enabled && !rules.progression.multiSeason) {
      fail(['progression', 'enabled'], 'progression requires multi-season play');
    }
    if (rules.arcade.mutations || rules.arcade.comparisonBaseline) {
      fail(['arcade', 'mutations'], 'Havoc arcade mutations are only compatible with five-player modes');
    }
  }
  if (rules.arcade.mutations && rules.roster.draftFormat !== 'havoc-roll') {
    fail(['arcade', 'mutations'], 'Havoc mutations require the havoc-roll draft format');
  }
  if (rules.arcade.comparisonBaseline && (!rules.arcade.mutations || !rules.simulation.cpuPrecompute)) {
    fail(['arcade', 'comparisonBaseline'], 'comparison baseline requires Havoc mutations and CPU precompute');
  }
  if (rules.roster.draftFormat === 'havoc-roll' && !rules.arcade.mutations) {
    fail(['roster', 'draftFormat'], 'havoc-roll draft format requires arcade mutations');
  }
  if (rules.progression.enabled && rules.progression.multiSeason !== true) {
    fail(['progression', 'enabled'], 'progression requires multi-season play');
  }
  if (rules.league.playoffSeriesBestOf !== 5 && rules.league.playoffSeriesBestOf !== 7) {
    fail(['league', 'playoffSeriesBestOf'], 'playoff series must be best-of-5 or best-of-7');
  }
  if (rules.league.playoffTeamsPerConference !== 8) {
    fail(['league', 'playoffTeamsPerConference'], 'playoff teams per conference is fixed at 8 (8-team bracket)');
  }
  return issues;
}

export const universeRulesPatchSchema = z
  .object({
    league: leagueRulesSchema.partial().strict().optional(),
    roster: rosterRulesSchema.partial().strict().optional(),
    simulation: simulationRulesSchema.partial().strict().optional(),
    arcade: arcadeRulesSchema.partial().strict().optional(),
    health: healthRulesSchema.partial().strict().optional(),
    economy: economyRulesSchema.partial().strict().optional(),
    progression: progressionRulesSchema.partial().strict().optional(),
  })
  .strict();
export type UniverseRulesPatch = z.infer<typeof universeRulesPatchSchema>;

export const universeRuleSnapshotSchema = z
  .object({ version: z.literal(UNIVERSE_RULES_VERSION), rules: universeRulesSchema, digest: z.string().regex(/^[0-9a-f]{64}$/) })
  .strict();
export type UniverseRuleSnapshot = z.infer<typeof universeRuleSnapshotSchema>;

export const UNIVERSE_RULE_IDS = [
  'league.playoffTeamsPerConference',
  'league.playoffSeriesBestOf',
  'roster.mode',
  'roster.draftFormat',
  'simulation.cpuPrecompute',
  'arcade.mutations',
  'arcade.comparisonBaseline',
  'health.enabled',
  'health.injuryFrequency',
  'health.injurySeverity',
  'health.injuryDuration',
  'health.fatigueAccumulation',
  'economy.enabled',
  'economy.incomingTradeOffers',
  'economy.rivalTradeStandards',
  'progression.enabled',
  'progression.multiSeason',
  'progression.historyDrift',
  'progression.playerGrowth',
  'progression.draftClassQuality',
] as const;
export type UniverseRuleId = (typeof UNIVERSE_RULE_IDS)[number];

export interface UniverseRuleDefinition {
  readonly id: UniverseRuleId;
  readonly category: UniverseRuleCategory;
  readonly label: string;
  readonly description: string;
  readonly valueType: UniverseRuleValueType;
  readonly defaultValue: boolean | number | string;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: string;
  readonly options?: readonly (string | number)[];
  readonly dependencies: readonly UniverseRuleId[];
  readonly validation: readonly string[];
  readonly visibility: UniverseRuleVisibility;
  readonly visibleInPresets: readonly UniversePresetId[];
  readonly editPolicy: UniverseRuleEditPolicy;
  readonly effectiveTiming: UniverseRuleEffectiveTiming;
  readonly persistence: UniverseRulePersistence;
  readonly simulationImplications: string;
}

const ALL_PRESETS: readonly UniversePresetId[] = ['franchise', 'classic', 'sandbox', 'havoc', 'rebuild-rush'];
const FULL_ROSTER_PRESETS: readonly UniversePresetId[] = ['franchise', 'rebuild-rush'];

export const UNIVERSE_RULE_DEFINITIONS: readonly UniverseRuleDefinition[] = Object.freeze([
  {
    id: 'league.playoffTeamsPerConference',
    category: 'league',
    label: 'Playoff teams per conference',
    description:
      'Number of teams from each conference that qualify for the postseason. Fixed at 8: the bracket is an 8-team-per-conference bracket.',
    valueType: 'integer',
    defaultValue: 8,
    min: 8,
    max: 8,
    step: 1,
    options: [8],
    dependencies: [],
    validation: ['fixed at 8'],
    visibility: 'advanced',
    visibleInPresets: ALL_PRESETS,
    editPolicy: 'preset-locked',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'Controls the conference playoff cutoff and bracket size.',
  },
  {
    id: 'league.playoffSeriesBestOf',
    category: 'league',
    label: 'Playoff series length',
    description: 'Games in each playoff series (first team to 4 wins for best-of-7).',
    valueType: 'enum',
    defaultValue: 7,
    options: [5, 7],
    dependencies: [],
    validation: ['options 5 or 7'],
    visibility: 'advanced',
    visibleInPresets: ALL_PRESETS,
    editPolicy: 'creation-only',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'Controls series duration and home-court pattern.',
  },
  {
    id: 'roster.mode',
    category: 'roster',
    label: 'Roster simulation mode',
    description: 'Five-player arcade lineups or full-roster league simulation.',
    valueType: 'enum',
    defaultValue: 'five-player',
    options: ['five-player', 'full-roster'],
    dependencies: [],
    validation: ['five-player requires CPU precompute', 'full-roster forbids CPU precompute'],
    visibility: 'visible',
    visibleInPresets: ALL_PRESETS,
    editPolicy: 'preset-locked',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'Five-player plays 48 minutes with no bench; full-roster runs rotations, injuries, and fouls-out.',
  },
  {
    id: 'roster.draftFormat',
    category: 'roster',
    label: 'Roster build format',
    description: 'How the user roster is assembled before the season.',
    valueType: 'enum',
    defaultValue: 'classic-roll',
    options: ['classic-roll', 'free-build', 'havoc-roll', 'none'],
    dependencies: ['roster.mode'],
    validation: [
      'classic-roll and free-build require five-player',
      'none required for full-roster',
      'havoc-roll requires arcade.mutations',
    ],
    visibility: 'visible',
    visibleInPresets: ALL_PRESETS,
    editPolicy: 'preset-locked',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'Selects the draft command family and catalog filtering.',
  },
  {
    id: 'simulation.cpuPrecompute',
    category: 'simulation',
    label: 'Frozen CPU precompute',
    description: 'Precompute all CPU-only results before the user plays and persist them hidden.',
    valueType: 'boolean',
    defaultValue: true,
    dependencies: ['roster.mode'],
    validation: ['requires five-player', 'forbidden for full-roster'],
    visibility: 'advanced',
    visibleInPresets: ALL_PRESETS,
    editPolicy: 'preset-locked',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'CPU results are sealed and revealed only through the round cutoff; full-roster modes simulate live.',
  },
  {
    id: 'arcade.mutations',
    category: 'arcade',
    label: 'Havoc mutations',
    description: 'Enable participant mutations and Havoc comparisons for user games.',
    valueType: 'boolean',
    defaultValue: false,
    dependencies: ['roster.mode', 'roster.draftFormat'],
    validation: ['requires five-player and havoc-roll'],
    visibility: 'visible',
    visibleInPresets: ['havoc'],
    editPolicy: 'preset-locked',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'User games apply mutation packages; CPU games remain unmutated and outcome-independent.',
  },
  {
    id: 'arcade.comparisonBaseline',
    category: 'arcade',
    label: 'Havoc comparison baseline',
    description: 'Simulate 82 unmutated user games against the same schedule and seeds for comparison.',
    valueType: 'boolean',
    defaultValue: false,
    dependencies: ['arcade.mutations', 'simulation.cpuPrecompute'],
    validation: ['requires arcade.mutations and CPU precompute'],
    visibility: 'advanced',
    visibleInPresets: ['havoc'],
    editPolicy: 'preset-locked',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'Adds a matched baseline series paired game-for-game by schedule entry and seed.',
  },
  {
    id: 'health.enabled',
    category: 'health',
    label: 'Health and injuries',
    description: 'Run injuries, recovery, and fatigue for full-roster seasons.',
    valueType: 'boolean',
    defaultValue: true,
    dependencies: ['roster.mode'],
    validation: ['forbidden for five-player modes'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'creation-only',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'When disabled no health payload or injury events exist in state.',
  },
  {
    id: 'health.injuryFrequency',
    category: 'health',
    label: 'Injury frequency',
    description: 'How often players are injured across the league (100% is baseline).',
    valueType: 'integer',
    defaultValue: 55,
    min: 0,
    max: 150,
    step: 1,
    unit: '%',
    dependencies: ['health.enabled'],
    validation: ['range 0..150', '0 disables new injuries'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'editable',
    effectiveTiming: 'next-game',
    persistence: 'editable-in-save',
    simulationImplications: 'Scales per-game injury hazard in the health system.',
  },
  {
    id: 'health.injurySeverity',
    category: 'health',
    label: 'Injury severity',
    description: 'How likely an injury is to be serious once it happens.',
    valueType: 'integer',
    defaultValue: 50,
    min: 0,
    max: 100,
    step: 1,
    dependencies: ['health.enabled'],
    validation: ['range 0..100'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'editable',
    effectiveTiming: 'next-new-injury',
    persistence: 'editable-in-save',
    simulationImplications: 'Shifts severity distribution for newly rolled injuries only.',
  },
  {
    id: 'health.injuryDuration',
    category: 'health',
    label: 'Injury duration',
    description: 'How many games an injury of a given type keeps a player out.',
    valueType: 'integer',
    defaultValue: 50,
    min: 0,
    max: 100,
    step: 1,
    dependencies: ['health.enabled'],
    validation: ['range 0..100'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'editable',
    effectiveTiming: 'next-new-injury',
    persistence: 'editable-in-save',
    simulationImplications: 'Scales recovery length for newly rolled injuries; season-ending outcomes stay locked.',
  },
  {
    id: 'health.fatigueAccumulation',
    category: 'health',
    label: 'Fatigue accumulation',
    description: 'How much game minutes add fatigue.',
    valueType: 'integer',
    defaultValue: 50,
    min: 0,
    max: 100,
    step: 1,
    dependencies: ['health.enabled'],
    validation: ['range 0..100'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'editable',
    effectiveTiming: 'next-game',
    persistence: 'editable-in-save',
    simulationImplications: 'Scales fatigue gained during full-roster games.',
  },
  {
    id: 'economy.enabled',
    category: 'economy',
    label: 'Contracts and economy',
    description: 'Run salaries, contracts, trades, and cap rules.',
    valueType: 'boolean',
    defaultValue: true,
    dependencies: ['roster.mode'],
    validation: ['forbidden for five-player modes'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'creation-only',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'When disabled no contracts or cap payloads exist in state.',
  },
  {
    id: 'economy.incomingTradeOffers',
    category: 'economy',
    label: 'Incoming trade offers',
    description:
      'How often rival teams approach you with a trade. Applies at the next eligible market check (legacy next-market-check timing).',
    valueType: 'integer',
    defaultValue: 50,
    min: 0,
    max: 100,
    step: 1,
    dependencies: ['economy.enabled'],
    validation: ['range 0..100'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'editable',
    effectiveTiming: 'next-game',
    persistence: 'editable-in-save',
    simulationImplications: 'Scales the chance rivals initiate incoming trade offers at market checks; 0 disables unsolicited offers.',
  },
  {
    id: 'economy.rivalTradeStandards',
    category: 'economy',
    label: 'Rival trade standards',
    description:
      'How lopsided a deal rival front offices will stomach. Applies at the next eligible market check (legacy next-market-check timing).',
    valueType: 'integer',
    defaultValue: 50,
    min: 0,
    max: 100,
    step: 1,
    dependencies: ['economy.enabled'],
    validation: ['range 0..100'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'editable',
    effectiveTiming: 'next-game',
    persistence: 'editable-in-save',
    simulationImplications: 'Loose rivals accept poor returns and swing big; strict rivals hold out for fair value in trade evaluation.',
  },
  {
    id: 'progression.enabled',
    category: 'progression',
    label: 'Player progression',
    description: 'Run offseason growth, decline, and development.',
    valueType: 'boolean',
    defaultValue: true,
    dependencies: ['roster.mode', 'progression.multiSeason'],
    validation: ['forbidden for five-player modes', 'requires progression.multiSeason'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'creation-only',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'When disabled no progression payloads exist in state.',
  },
  {
    id: 'progression.multiSeason',
    category: 'progression',
    label: 'Persistent multi-season run',
    description: 'Carry the league into additional seasons.',
    valueType: 'boolean',
    defaultValue: true,
    dependencies: ['roster.mode'],
    validation: ['required for full-roster', 'forbidden for five-player'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'creation-only',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'Controls whether seasons roll over and history accumulates.',
  },
  {
    id: 'progression.historyDrift',
    category: 'progression',
    label: 'History drift',
    description: 'How far real-player careers may stray from history.',
    valueType: 'integer',
    defaultValue: 50,
    min: 0,
    max: 100,
    step: 1,
    dependencies: ['progression.enabled'],
    validation: ['range 0..100'],
    visibility: 'advanced',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'creation-only',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'Seeds career paths and potential at run creation.',
  },
  {
    id: 'progression.playerGrowth',
    category: 'progression',
    label: 'Player growth',
    description: 'How quickly players develop across offseasons, league-wide. Veteran decline and retirement curves are unchanged.',
    valueType: 'integer',
    defaultValue: 50,
    min: 0,
    max: 100,
    step: 1,
    dependencies: ['progression.enabled'],
    validation: ['range 0..100'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'editable',
    effectiveTiming: 'next-progression',
    persistence: 'editable-in-save',
    simulationImplications: 'Scales offseason growth at the next progression phase (0.5x at 0, 1x at 50, 2x at 100).',
  },
  {
    id: 'progression.draftClassQuality',
    category: 'progression',
    label: 'Draft class quality',
    description: 'How strong generated rookies are when they enter the league. Historical classes are unchanged.',
    valueType: 'integer',
    defaultValue: 50,
    min: 0,
    max: 100,
    step: 1,
    dependencies: ['progression.enabled'],
    validation: ['range 0..100'],
    visibility: 'visible',
    visibleInPresets: FULL_ROSTER_PRESETS,
    editPolicy: 'creation-only',
    effectiveTiming: 'creation-only',
    persistence: 'frozen-in-run',
    simulationImplications: 'Shifts generated prospect target overall (-6 at 0, 0 at 50, +6 at 100) for classes generated in this run.',
  },
]);

const definitionsById = new Map<string, UniverseRuleDefinition>(UNIVERSE_RULE_DEFINITIONS.map((definition) => [definition.id, definition]));
export function universeRuleDefinitionOf(id: UniverseRuleId): UniverseRuleDefinition {
  const definition = definitionsById.get(id);
  if (definition === undefined) throw new Error(`universe rules: unknown rule ${id}`);
  return definition;
}

export const UNIVERSE_PRESET_LAUNCH_CATEGORIES = ['full-roster-persistent', 'five-player-single-season'] as const;
export const universePresetLaunchCategorySchema = z.enum(UNIVERSE_PRESET_LAUNCH_CATEGORIES);
export type UniversePresetLaunchCategory = z.infer<typeof universePresetLaunchCategorySchema>;

const PRESET_RULES: Record<UniversePresetId, UniverseRules> = {
  franchise: {
    league: { playoffTeamsPerConference: 8, playoffSeriesBestOf: 7 },
    roster: { mode: 'full-roster', draftFormat: 'none' },
    simulation: { cpuPrecompute: false },
    arcade: { mutations: false, comparisonBaseline: false },
    health: { enabled: true, injuryFrequency: 55, injurySeverity: 50, injuryDuration: 50, fatigueAccumulation: 50 },
    economy: { enabled: true, incomingTradeOffers: 50, rivalTradeStandards: 50 },
    progression: { enabled: true, multiSeason: true, historyDrift: 50, playerGrowth: 50, draftClassQuality: 50 },
  },
  classic: {
    league: { playoffTeamsPerConference: 8, playoffSeriesBestOf: 7 },
    roster: { mode: 'five-player', draftFormat: 'classic-roll' },
    simulation: { cpuPrecompute: true },
    arcade: { mutations: false, comparisonBaseline: false },
    health: { enabled: false, injuryFrequency: 55, injurySeverity: 50, injuryDuration: 50, fatigueAccumulation: 50 },
    economy: { enabled: false, incomingTradeOffers: 50, rivalTradeStandards: 50 },
    progression: { enabled: false, multiSeason: false, historyDrift: 50, playerGrowth: 50, draftClassQuality: 50 },
  },
  sandbox: {
    league: { playoffTeamsPerConference: 8, playoffSeriesBestOf: 7 },
    roster: { mode: 'five-player', draftFormat: 'free-build' },
    simulation: { cpuPrecompute: true },
    arcade: { mutations: false, comparisonBaseline: false },
    health: { enabled: false, injuryFrequency: 55, injurySeverity: 50, injuryDuration: 50, fatigueAccumulation: 50 },
    economy: { enabled: false, incomingTradeOffers: 50, rivalTradeStandards: 50 },
    progression: { enabled: false, multiSeason: false, historyDrift: 50, playerGrowth: 50, draftClassQuality: 50 },
  },
  havoc: {
    league: { playoffTeamsPerConference: 8, playoffSeriesBestOf: 7 },
    roster: { mode: 'five-player', draftFormat: 'havoc-roll' },
    simulation: { cpuPrecompute: true },
    arcade: { mutations: true, comparisonBaseline: true },
    health: { enabled: false, injuryFrequency: 55, injurySeverity: 50, injuryDuration: 50, fatigueAccumulation: 50 },
    economy: { enabled: false, incomingTradeOffers: 50, rivalTradeStandards: 50 },
    progression: { enabled: false, multiSeason: false, historyDrift: 50, playerGrowth: 50, draftClassQuality: 50 },
  },
  'rebuild-rush': {
    league: { playoffTeamsPerConference: 8, playoffSeriesBestOf: 7 },
    roster: { mode: 'full-roster', draftFormat: 'none' },
    simulation: { cpuPrecompute: false },
    arcade: { mutations: false, comparisonBaseline: false },
    health: { enabled: true, injuryFrequency: 55, injurySeverity: 50, injuryDuration: 50, fatigueAccumulation: 50 },
    economy: { enabled: true, incomingTradeOffers: 50, rivalTradeStandards: 50 },
    progression: { enabled: true, multiSeason: true, historyDrift: 50, playerGrowth: 50, draftClassQuality: 50 },
  },
};

export const universePresetSchema = z
  .object({
    id: universePresetIdSchema,
    label: z.string().min(1).max(64),
    description: z.string().min(1).max(240),
    launchCategory: universePresetLaunchCategorySchema,
    defaultRules: universeRulesSchema,
  })
  .strict()
  .superRefine((preset, ctx) => {
    const mode = preset.defaultRules.roster.mode;
    if (preset.launchCategory === 'five-player-single-season' && mode !== 'five-player') {
      addIssue(ctx, ['launchCategory'], 'five-player presets require five-player roster mode');
    }
    if (preset.launchCategory === 'full-roster-persistent' && mode !== 'full-roster') {
      addIssue(ctx, ['launchCategory'], 'full-roster presets require full-roster mode');
    }
  });
export type UniversePreset = z.infer<typeof universePresetSchema>;

const PRESET_META: Record<UniversePresetId, { label: string; description: string; launchCategory: UniversePresetLaunchCategory }> = {
  franchise: {
    label: 'Franchise',
    description: 'Persistent multi-season full-roster league with contracts, health, and progression.',
    launchCategory: 'full-roster-persistent',
  },
  classic: {
    label: 'Classic',
    description: 'Five-player single-season league with the rolled historical classic draft.',
    launchCategory: 'five-player-single-season',
  },
  sandbox: {
    label: 'Sandbox',
    description: 'Five-player single-season league with a free-build historical lineup.',
    launchCategory: 'five-player-single-season',
  },
  havoc: {
    label: 'Hoop Havoc',
    description: 'Five-player single-season league with mutated user games, frozen CPU results, and comparison baselines.',
    launchCategory: 'five-player-single-season',
  },
  'rebuild-rush': {
    label: 'Rebuild Rush',
    description: 'Persistent multi-season full-roster scenario challenge.',
    launchCategory: 'full-roster-persistent',
  },
};

export const UNIVERSE_PRESETS: Readonly<Record<UniversePresetId, UniversePreset>> = Object.freeze(
  Object.fromEntries(
    (['franchise', 'classic', 'sandbox', 'havoc', 'rebuild-rush'] as const).map((id) => [
      id,
      universePresetSchema.parse({ id, ...PRESET_META[id], defaultRules: PRESET_RULES[id] }),
    ]),
  ) as Record<UniversePresetId, UniversePreset>,
);

export function universePresetOf(id: UniversePresetId): UniversePreset {
  return universePresetSchema.parse(UNIVERSE_PRESETS[id]);
}
export const UNIVERSE_PRESET_LIST: readonly UniversePreset[] = Object.freeze(
  (['franchise', 'classic', 'sandbox', 'havoc', 'rebuild-rush'] as const).map((id) => UNIVERSE_PRESETS[id]),
);

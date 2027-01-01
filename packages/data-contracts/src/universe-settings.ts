import { z } from 'zod';
import { UNIVERSE_INJURY_FREQUENCY_DEFAULT, UNIVERSE_INJURY_FREQUENCY_MAX } from './universe-health.ts';

/**
 * The Universe run rules. One typed registry owns presentation metadata
 * (labels, ranges, defaults, edit policy, effective timing); the engine owns
 * every probability/RNG calculation that consumes these values. Keys are the
 * stable saved identifiers — display copy may change without touching saves.
 */
export const UNIVERSE_SETTING_KEYS = [
  'historyDrift',
  'injuryFrequency',
  'injurySeverity',
  'injuryDuration',
  'fatigueAccumulation',
  'incomingTradeOffers',
  'draftClassQuality',
  'playerGrowth',
  'rivalTradeStandards',
] as const;
export type UniverseSettingKey = (typeof UNIVERSE_SETTING_KEYS)[number];

export const UNIVERSE_SETTING_CATEGORIES = [
  { id: 'careers-draft', label: 'Careers & Draft' },
  { id: 'health', label: 'Health' },
  { id: 'trade-offers', label: 'Trade Offers' },
] as const;
export type UniverseSettingCategoryId = (typeof UNIVERSE_SETTING_CATEGORIES)[number]['id'];

export type UniverseSettingEditPolicy = 'creation-only' | 'editable';
export type UniverseSettingEffectiveTiming = 'creation-only' | 'next-game' | 'next-new-injury' | 'next-market-check' | 'next-progression';

export interface UniverseSettingNamedStop {
  readonly value: number;
  readonly label: string;
}

export interface UniverseSettingDefinition {
  readonly key: UniverseSettingKey;
  readonly category: UniverseSettingCategoryId;
  readonly label: string;
  readonly help: string;
  readonly minLabel: string;
  readonly maxLabel: string;
  readonly unit?: string;
  readonly control: 'slider';
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly default: number;
  readonly editPolicy: UniverseSettingEditPolicy;
  readonly effectiveTiming: UniverseSettingEffectiveTiming;
  readonly namedStops?: readonly UniverseSettingNamedStop[];
}

export const UNIVERSE_SETTING_DEFINITIONS: readonly UniverseSettingDefinition[] = [
  {
    key: 'historyDrift',
    category: 'careers-draft',
    label: 'History drift',
    help: 'How far real players’ careers can stray from history. This seeds their career paths and potential at creation — it does not replay real standings, trades or injuries. True History still has uncertainty.',
    minLabel: 'True History',
    maxLabel: 'Wild Card',
    control: 'slider',
    min: 0,
    max: 100,
    step: 1,
    default: 50,
    editPolicy: 'creation-only',
    effectiveTiming: 'creation-only',
    namedStops: [
      { value: 0, label: 'True History' },
      { value: 50, label: 'Alternate Timeline' },
      { value: 100, label: 'Wild Card' },
    ],
  },
  {
    key: 'injuryFrequency',
    category: 'health',
    label: 'Injury frequency',
    help: 'How often players get hurt across the whole league. The default 100% is the realistic baseline risk — it is not a 100% chance of injury.',
    minLabel: '0% · Off',
    maxLabel: '150% · High',
    unit: '%',
    control: 'slider',
    min: 0,
    max: UNIVERSE_INJURY_FREQUENCY_MAX,
    step: 1,
    default: UNIVERSE_INJURY_FREQUENCY_DEFAULT,
    editPolicy: 'editable',
    effectiveTiming: 'next-game',
    namedStops: [
      { value: 0, label: 'Off' },
      { value: UNIVERSE_INJURY_FREQUENCY_DEFAULT, label: 'League default' },
      { value: UNIVERSE_INJURY_FREQUENCY_MAX, label: 'High' },
    ],
  },
  {
    key: 'injurySeverity',
    category: 'health',
    label: 'Injury severity',
    help: 'How likely an injury is to be serious once a player gets hurt. Severe injuries can have lasting consequences.',
    minLabel: 'Mostly minor',
    maxLabel: 'Frequent major injuries',
    control: 'slider',
    min: 0,
    max: 100,
    step: 1,
    default: 50,
    editPolicy: 'editable',
    effectiveTiming: 'next-new-injury',
    namedStops: [
      { value: 0, label: 'Mostly minor' },
      { value: 50, label: 'Current mix' },
      { value: 100, label: 'Frequent major injuries' },
    ],
  },
  {
    key: 'injuryDuration',
    category: 'health',
    label: 'Injury duration',
    help: 'How many games a player misses for an injury of the same type. Season-ending injuries are never shortened.',
    minLabel: 'Shortest within type',
    maxLabel: 'Longest within type',
    control: 'slider',
    min: 0,
    max: 100,
    step: 1,
    default: 50,
    editPolicy: 'editable',
    effectiveTiming: 'next-new-injury',
    namedStops: [
      { value: 0, label: 'Shortest within type' },
      { value: 50, label: 'Current recovery' },
      { value: 100, label: 'Longest within type' },
    ],
  },
  {
    key: 'fatigueAccumulation',
    category: 'health',
    label: 'Fatigue accumulation',
    help: 'How much fatigue players gain from game minutes. Higher settings put more pressure on rotation and rest.',
    minLabel: 'No game strain',
    maxLabel: 'Double strain',
    control: 'slider',
    min: 0,
    max: 100,
    step: 1,
    default: 50,
    editPolicy: 'editable',
    effectiveTiming: 'next-game',
    namedStops: [
      { value: 0, label: 'No game strain' },
      { value: 50, label: 'Normal' },
      { value: 100, label: 'Double strain' },
    ],
  },
  {
    key: 'incomingTradeOffers',
    category: 'trade-offers',
    label: 'Incoming trade offers',
    help: 'How often rival teams approach you with a trade. These are chances to try finding a legal offer — a quiet inbox can still happen.',
    minLabel: 'No unsolicited offers',
    maxLabel: 'Up to 4× attempts',
    control: 'slider',
    min: 0,
    max: 100,
    step: 1,
    default: 50,
    editPolicy: 'editable',
    effectiveTiming: 'next-market-check',
    namedStops: [
      { value: 0, label: 'No unsolicited offers' },
      { value: 50, label: 'Normal' },
      { value: 100, label: 'Up to 4× attempts' },
    ],
  },
  {
    key: 'draftClassQuality',
    category: 'careers-draft',
    label: 'Draft class quality',
    help: 'How strong generated rookies are when they enter the league. Historical classes — including their filler — are unchanged, so a historical start may delay this effect until generated classes arrive.',
    minLabel: '−6 target OVR',
    maxLabel: '+6 target OVR',
    control: 'slider',
    min: 0,
    max: 100,
    step: 1,
    default: 50,
    editPolicy: 'creation-only',
    effectiveTiming: 'creation-only',
    namedStops: [
      { value: 0, label: '−6 target OVR' },
      { value: 50, label: 'Normal' },
      { value: 100, label: '+6 target OVR' },
    ],
  },
  {
    key: 'playerGrowth',
    category: 'careers-draft',
    label: 'Player growth',
    help: 'How quickly players develop across offseasons, league-wide. Higher speeds breakouts and skill climbs; veteran decline and retirement curves are unchanged. The middle is today’s game exactly.',
    minLabel: 'Slow burn · 0.5×',
    maxLabel: 'Fast track · 2×',
    control: 'slider',
    min: 0,
    max: 100,
    step: 1,
    default: 50,
    editPolicy: 'editable',
    effectiveTiming: 'next-progression',
    namedStops: [
      { value: 0, label: 'Slow burn' },
      { value: 50, label: 'Normal' },
      { value: 100, label: 'Fast track' },
    ],
  },
  {
    key: 'rivalTradeStandards',
    category: 'trade-offers',
    label: 'Rival trade standards',
    help: 'How lopsided a deal rival front offices will stomach. Loose rivals accept poor returns and swing big; strict rivals hold out for fair value. Your own judgment calls never change.',
    minLabel: 'Loose — rivals cave',
    maxLabel: 'Strict — fair value only',
    control: 'slider',
    min: 0,
    max: 100,
    step: 1,
    default: 50,
    editPolicy: 'editable',
    effectiveTiming: 'next-market-check',
    namedStops: [
      { value: 0, label: 'Loose' },
      { value: 50, label: 'Normal' },
      { value: 100, label: 'Strict' },
    ],
  },
];

const DEFINITION_BY_KEY: ReadonlyMap<UniverseSettingKey, UniverseSettingDefinition> = new Map(
  UNIVERSE_SETTING_DEFINITIONS.map((definition) => [definition.key, definition]),
);

export function universeSettingDefinitionFor(key: UniverseSettingKey): UniverseSettingDefinition {
  const definition = DEFINITION_BY_KEY.get(key);
  if (definition === undefined) throw new Error(`universe settings: missing definition for ${key}`);
  return definition;
}

/** Player-facing name for an exact slider stop (0/50/100, or 0/100/150 for injuries). */
export function labelForUniverseSettingValue(definition: UniverseSettingDefinition, value: number): string | null {
  return definition.namedStops?.find((stop) => stop.value === value)?.label ?? null;
}

/**
 * Every settings schema/default derives from the registry above — adding a
 * slider is one definition plus its engine calculation, never a second
 * hand-written shape. (The registry lives in this module, so the field
 * schemas are generated from it in declaration order.)
 */
const settingsShape: Record<UniverseSettingKey, z.ZodNumber> = Object.fromEntries(
  UNIVERSE_SETTING_DEFINITIONS.map((definition) => [definition.key, z.number().int().min(definition.min).max(definition.max)]),
) as Record<UniverseSettingKey, z.ZodNumber>;

/** Fully resolved run rules used at creation. Strict: unknown keys are rejected. */
export const universeSettingsSchema = z.object(settingsShape).strict();
export type UniverseSettings = z.infer<typeof universeSettingsSchema>;

/**
 * Persisted run rules inside a save. Deliberately partial: a field added by
 * a later build is simply absent from older saves and resolves to its
 * registry default at runtime, so introducing a slider can never invalidate
 * existing saves at load. `historyDrift` carries extra meaning here — its
 * absence is the permanent record that a legacy save never recorded a
 * history choice (unknown/locked), as opposed to a recorded 50.
 */
export const universeSettingsStorageSchema = universeSettingsSchema.partial();
export type PersistedUniverseSettings = z.infer<typeof universeSettingsStorageSchema>;

/** Changed-values-only patch for live edits: the storage shape, with at least one key. */
export const universeSettingsPatchSchema = universeSettingsStorageSchema.superRefine((patch, ctx) => {
  if (UNIVERSE_SETTING_KEYS.every((key) => patch[key] === undefined)) {
    ctx.addIssue({ code: 'custom', path: [], message: 'settings patch needs at least one value to change' });
  }
});
export type UniverseSettingsPatch = z.infer<typeof universeSettingsPatchSchema>;

export const UNIVERSE_DEFAULT_SETTINGS: UniverseSettings = Object.fromEntries(
  UNIVERSE_SETTING_DEFINITIONS.map((definition) => [definition.key, definition.default]),
) as UniverseSettings;

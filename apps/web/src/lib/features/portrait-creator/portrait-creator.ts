import { generatePlayerAppearance } from '@hoop-rush/engine';
import {
  APPEARANCE_ACCESSORY_IDS,
  APPEARANCE_BODY_IDS,
  APPEARANCE_EAR_IDS,
  APPEARANCE_EYE_IDS,
  APPEARANCE_EYE_LINE_IDS,
  APPEARANCE_EYEBROW_IDS,
  APPEARANCE_FACIAL_HAIR_IDS,
  APPEARANCE_GLASSES_IDS,
  APPEARANCE_HAIR_COLORS,
  APPEARANCE_HAIR_IDS,
  APPEARANCE_HAIR_BG_IDS,
  APPEARANCE_HEAD_IDS,
  APPEARANCE_JERSEY_IDS,
  APPEARANCE_MISC_LINE_IDS,
  APPEARANCE_MOUTH_IDS,
  APPEARANCE_NOSE_IDS,
  APPEARANCE_SKIN_TONE_PALETTES,
  APPEARANCE_SMILE_LINE_IDS,
  NEUTRAL_JERSEY_COLORS,
  playerAppearanceConfigSchema,
  type AppearanceAccessoryId,
  type AppearanceBodyId,
  type AppearanceEarId,
  type AppearanceEyeId,
  type AppearanceEyeLineId,
  type AppearanceEyebrowId,
  type AppearanceFacialHairId,
  type AppearanceGlassesId,
  type AppearanceHairBgId,
  type AppearanceHairId,
  type AppearanceHeadId,
  type AppearanceJerseyId,
  type AppearanceMiscLineId,
  type AppearanceMouthId,
  type AppearanceNoseId,
  type AppearanceSkinToneBucket,
  type AppearanceSmileLineId,
  type PlayerAppearanceConfig,
} from '@hoop-rush/data-contracts';
import { z } from 'zod';

/**
 * Character Creator foundation (Phase 1): a Faces.js appearance is the
 * editable character. The engine's seeded generator is the Randomize
 * button, per-feature patches are the customization menus,
 * `appearanceCompatibilityIssues` (via the schema) is validation, the
 * shared SVG renderer is the live preview, and a serialized look is an
 * importable/exportable preset. The full creator UI for playable
 * created players builds on this surface later.
 */

export const CREATOR_STORAGE_KEY = 'hoop-rush:photo-creator:v2' as const;

export interface CreatorLook {
  readonly displayName: string;
  readonly appearance: PlayerAppearanceConfig;
}

export const creatorLookSchema = z.object({ displayName: z.string().min(1).max(96), appearance: playerAppearanceConfigSchema }).strict();

export {
  APPEARANCE_ACCESSORY_IDS,
  APPEARANCE_BODY_IDS,
  APPEARANCE_EAR_IDS,
  APPEARANCE_EYE_IDS,
  APPEARANCE_EYE_LINE_IDS,
  APPEARANCE_EYEBROW_IDS,
  APPEARANCE_FACIAL_HAIR_IDS,
  APPEARANCE_GLASSES_IDS,
  APPEARANCE_HAIR_BG_IDS,
  APPEARANCE_HEAD_IDS,
  APPEARANCE_JERSEY_IDS,
  APPEARANCE_MISC_LINE_IDS,
  APPEARANCE_MOUTH_IDS,
  APPEARANCE_NOSE_IDS,
  APPEARANCE_SMILE_LINE_IDS,
};
export type {
  AppearanceAccessoryId,
  AppearanceBodyId,
  AppearanceEarId,
  AppearanceEyeId,
  AppearanceEyeLineId,
  AppearanceEyebrowId,
  AppearanceFacialHairId,
  AppearanceGlassesId,
  AppearanceHairBgId,
  AppearanceHairId,
  AppearanceHeadId,
  AppearanceJerseyId,
  AppearanceMiscLineId,
  AppearanceMouthId,
  AppearanceNoseId,
  AppearanceSmileLineId,
};

/** Feature catalogs for the customization menus, in display order. */
export const CREATOR_ACCESSORY_IDS = APPEARANCE_ACCESSORY_IDS;
export const CREATOR_BODY_IDS = APPEARANCE_BODY_IDS;
export const CREATOR_EAR_IDS = APPEARANCE_EAR_IDS;
export const CREATOR_EYE_IDS = APPEARANCE_EYE_IDS;
export const CREATOR_EYE_LINE_IDS = APPEARANCE_EYE_LINE_IDS;
export const CREATOR_EYEBROW_IDS = APPEARANCE_EYEBROW_IDS;
export const CREATOR_FACIAL_HAIR_IDS = APPEARANCE_FACIAL_HAIR_IDS;
export const CREATOR_GLASSES_IDS = APPEARANCE_GLASSES_IDS;
export const CREATOR_HAIR_BG_IDS = APPEARANCE_HAIR_BG_IDS;
export const CREATOR_HAIR_IDS = APPEARANCE_HAIR_IDS;
export const CREATOR_HEAD_IDS = APPEARANCE_HEAD_IDS;
export const CREATOR_JERSEY_IDS = APPEARANCE_JERSEY_IDS;
export const CREATOR_MISC_LINE_IDS = APPEARANCE_MISC_LINE_IDS;
export const CREATOR_MOUTH_IDS = APPEARANCE_MOUTH_IDS;
export const CREATOR_NOSE_IDS = APPEARANCE_NOSE_IDS;
export const CREATOR_SMILE_LINE_IDS = APPEARANCE_SMILE_LINE_IDS;

export interface SkinToneSwatch {
  readonly bucket: AppearanceSkinToneBucket;
  readonly hex: string;
}

export const SKIN_TONE_SWATCHES: readonly SkinToneSwatch[] = (
  Object.entries(APPEARANCE_SKIN_TONE_PALETTES) as [AppearanceSkinToneBucket, readonly string[]][]
).flatMap(([bucket, hexes]) => hexes.map((hex) => ({ bucket, hex })));

export interface HairColorSwatch {
  readonly key: string;
  readonly label: string;
  readonly hex: string;
}

export const HAIR_COLOR_SWATCHES: readonly HairColorSwatch[] = Object.entries(APPEARANCE_HAIR_COLORS).map(([key, hex]) => ({
  key,
  label: prettyFeatureId(key),
  hex,
}));

export interface JerseyPreset {
  readonly id: string;
  readonly label: string;
  readonly colors: readonly [string, string, string];
}

export const JERSEY_PRESETS: readonly JerseyPreset[] = [
  { id: 'neutral', label: 'Neutral', colors: NEUTRAL_JERSEY_COLORS },
  { id: 'crimson', label: 'Crimson', colors: ['#8a1626', '#f3f1eb', '#14060a'] },
  { id: 'royal', label: 'Royal', colors: ['#1d3fae', '#f3f1eb', '#0a1230'] },
  { id: 'forest', label: 'Forest', colors: ['#14532d', '#f3f1eb', '#06180e'] },
  { id: 'gold', label: 'Gold', colors: ['#c9a227', '#3a2c07', '#f3f1eb'] },
  { id: 'sky', label: 'Sky', colors: ['#3d7ea6', '#f3f1eb', '#0d2233'] },
  { id: 'midnight', label: 'Midnight', colors: ['#171a21', '#8b93a5', '#f3f1eb'] },
];

export function defaultAppearance(): PlayerAppearanceConfig {
  return generatePlayerAppearance({ seed: 'creator-default', age: 23 });
}

/** Randomize: a fresh seeded draw from the same generator that deals league faces. */
export function randomAppearance(seed: string): PlayerAppearanceConfig {
  return generatePlayerAppearance({ seed, age: 19 + Math.floor(Math.random() * 14) });
}

/** Validate a candidate look; returns human-readable issues (empty = savable). */
export function validateAppearance(appearance: PlayerAppearanceConfig): string[] {
  const result = playerAppearanceConfigSchema.safeParse(appearance);
  if (result.success) return [];
  return result.error.issues.map((issue) => issue.message);
}

export function serializeCreatorLook(look: CreatorLook): string {
  return JSON.stringify(creatorLookSchema.parse(look), null, 2);
}

export function parseStoredCreatorLook(raw: string | null): CreatorLook | null {
  if (raw === null || raw.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = creatorLookSchema.safeParse(parsed);
  return result.success ? result.data : null;
}

/** Import a bare appearance config (or a full CreatorLook) pasted as JSON. */
export function parseAppearanceJson(raw: string): { readonly appearance: PlayerAppearanceConfig } | { readonly error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: 'That is not valid JSON.' };
  }
  const asLook = creatorLookSchema.safeParse(parsed);
  if (asLook.success) return { appearance: asLook.data.appearance };
  const asConfig = playerAppearanceConfigSchema.safeParse(parsed);
  if (asConfig.success) return { appearance: asConfig.data };
  const issues = asConfig.error.issues.map((issue) => issue.message).join('; ');
  return { error: `This appearance does not validate: ${issues}` };
}

export function prettyFeatureId(id: string): string {
  return id
    .split('-')
    .map((part) => {
      if (part === '') return part;
      // Faces.js ids camel-case compounds (cropFade, glasses1-primary…).
      return part
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .split(' ')
        .map((word) => word[0]!.toUpperCase() + word.slice(1))
        .join(' ');
    })
    .join(' ');
}

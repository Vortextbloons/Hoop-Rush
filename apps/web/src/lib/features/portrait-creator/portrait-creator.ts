import { createMockPortraitDeckManifest } from '@hoop-rush/engine';
import {
  PORTRAIT_COLLAR_VIBES,
  PORTRAIT_CROP_VARIANTS,
  PORTRAIT_ERA_FILTERS,
  PORTRAIT_LIGHTING_MOODS,
  prospectPortraitDescriptorSchema,
  type PortraitAppearance,
  type PortraitBuildVibe,
  type PortraitDeckManifest,
  type PortraitDeckSlot,
  type PortraitFaceGear,
  type PortraitHairColor,
  type PortraitNoseShape,
  type PortraitRecipe,
  type PortraitRegionBucket,
  type PortraitSkinTone,
  type PortraitStyleTag,
  type PortraitTier,
  type ProspectPortraitDescriptor,
} from '@hoop-rush/data-contracts';
import { z } from 'zod';
import { staticAsset } from '#lib/asset-url.js';
import { fictionalFaceSourceFor } from './fictional-face-sources.js';

/**
 * Photo Creator v1: pick a base face from the portrait deck and tune the
 * recipe (crop, collar, lighting, era, face gear, mirror). The result is a
 * plain `ProspectPortraitDescriptor` — the same record the prospect dealer
 * stamps onto generated rookies — so a creator look can later be attached
 * to a user-created player with no format change.
 *
 * Every deck slot is a fictional synthetic face (SFHQ dataset; see
 * `fictional-face-sources.ts` and `static/portraits/README.md`) served
 * from the local pack at `/portraits/{portraitId}.webp` — no real
 * players. Each face carries derived appearance traits (skin tone,
 * hair color, nose shape) used for creator filters and customization;
 * the traits chosen for a look persist on the descriptor's optional
 * `appearance`. Slots without an imported face render as a monogram well.
 */

export const CREATOR_STORAGE_KEY = 'hoop-rush:photo-creator:v1' as const;

export const DEFAULT_CREATOR_RECIPE: PortraitRecipe = {
  mirror: false,
  cropVariant: 'standard',
  collarVibe: 'tank',
  lightingMood: 'team-glow',
  eraFilter: '2020s',
  faceGear: 'none',
  rimTintTeamId: null,
};

export interface CreatorLook {
  readonly displayName: string;
  readonly descriptor: ProspectPortraitDescriptor;
}

export const creatorLookSchema = z
  .object({
    displayName: z.string().min(1).max(96),
    descriptor: prospectPortraitDescriptorSchema,
  })
  .strict();
export type CreatorLookInput = z.infer<typeof creatorLookSchema>;

export interface CreatorFilters {
  readonly tier: 'all' | PortraitTier;
  readonly buildVibe: 'any' | PortraitBuildVibe;
  readonly regionBucket: 'any' | PortraitRegionBucket;
  readonly styleTag: 'any' | PortraitStyleTag;
  readonly skinTone: 'any' | PortraitSkinTone;
  /** 'none' matches faces with no visible hair color (bald/thin). */
  readonly hairColor: 'any' | PortraitHairColor | 'none';
  readonly noseShape: 'any' | PortraitNoseShape;
  readonly faceGearReady: boolean;
}

export const EMPTY_CREATOR_FILTERS: CreatorFilters = {
  tier: 'all',
  buildVibe: 'any',
  regionBucket: 'any',
  styleTag: 'any',
  skinTone: 'any',
  hairColor: 'any',
  noseShape: 'any',
  faceGearReady: false,
};

export function creatorDeckManifest(): PortraitDeckManifest {
  return createMockPortraitDeckManifest();
}

export function filterDeckSlots(
  manifest: PortraitDeckManifest,
  filters: CreatorFilters,
): PortraitDeckSlot[] {
  return manifest.slots.filter((slot) => {
    if (filters.tier !== 'all' && slot.tier !== filters.tier) return false;
    if (filters.buildVibe !== 'any' && slot.buildVibe !== filters.buildVibe) return false;
    if (filters.regionBucket !== 'any' && slot.regionBucket !== filters.regionBucket) return false;
    if (filters.styleTag !== 'any' && slot.styleTag !== filters.styleTag) return false;
    if (filters.faceGearReady && !slot.supportsFaceGear) return false;
    if (filters.skinTone !== 'any' || filters.hairColor !== 'any' || filters.noseShape !== 'any') {
      const source = fictionalFaceSourceFor(slot.portraitId);
      if (source === null) return false;
      if (filters.skinTone !== 'any' && source.skinTone !== filters.skinTone) return false;
      if (filters.hairColor !== 'any') {
        const wanted = filters.hairColor === 'none' ? null : filters.hairColor;
        if (source.hairColor !== wanted) return false;
      }
      if (filters.noseShape !== 'any' && source.noseShape !== filters.noseShape) return false;
    }
    return true;
  });
}

export function findDeckSlot(
  manifest: PortraitDeckManifest,
  portraitId: string,
): PortraitDeckSlot | null {
  return manifest.slots.find((slot) => slot.portraitId === portraitId) ?? null;
}

/**
 * Clamp a recipe to what the slot can actually render: mirroring needs a
 * symmetrical face, face gear needs a gear-ready slot that lists the gear.
 * Mirrors the descriptor schema's own superRefine rules.
 */
export function sanitizeRecipeForSlot(
  slot: Pick<PortraitDeckSlot, 'symmetrical' | 'supportsFaceGear' | 'compatibleFaceGear'>,
  recipe: PortraitRecipe,
): PortraitRecipe {
  const faceGear: PortraitFaceGear =
    recipe.faceGear !== 'none' &&
    slot.supportsFaceGear &&
    slot.compatibleFaceGear.includes(recipe.faceGear)
      ? recipe.faceGear
      : 'none';
  return {
    ...recipe,
    mirror: slot.symmetrical && recipe.mirror,
    faceGear,
  };
}

/** Derived appearance traits for a slot's fictional face, if imported. */
export function appearanceForSlot(portraitId: string): PortraitAppearance | undefined {
  const source = fictionalFaceSourceFor(portraitId);
  if (source === null) return undefined;
  return {
    skinTone: source.skinTone,
    hairColor: source.hairColor,
    noseShape: source.noseShape,
  };
}

/** True when a deck slot has an imported fictional face. */
export function hasFictionalFace(portraitId: string): boolean {
  return fictionalFaceSourceFor(portraitId) !== null;
}

/**
 * Find the deck slot whose fictional face best matches the desired
 * appearance traits, preferring the current slot's tier/region/build/
 * age/hair so a trait tweak swaps in the closest matching face instead
 * of restarting from scratch. Returns null when no face matches every
 * specified trait (`hairColor: null` means no visible hair).
 */
export function findSlotForAppearance(
  manifest: PortraitDeckManifest,
  currentSlot: PortraitDeckSlot,
  desired: Partial<PortraitAppearance>,
): PortraitDeckSlot | null {
  let best: PortraitDeckSlot | null = null;
  let bestScore = -1;
  for (const slot of manifest.slots) {
    const appearance = appearanceForSlot(slot.portraitId);
    if (appearance === undefined) continue;
    if (desired.skinTone !== undefined && appearance.skinTone !== desired.skinTone) continue;
    if (desired.hairColor !== undefined && appearance.hairColor !== desired.hairColor) continue;
    if (desired.noseShape !== undefined && appearance.noseShape !== desired.noseShape) continue;
    let score = 0;
    if (slot.tier === currentSlot.tier) score += 32;
    if (slot.regionBucket === currentSlot.regionBucket) score += 16;
    if (slot.buildVibe === currentSlot.buildVibe) score += 8;
    if (slot.ageLook === currentSlot.ageLook) score += 4;
    if (slot.styleTag !== null && slot.styleTag === currentSlot.styleTag) score += 2;
    if (slot.portraitId === currentSlot.portraitId) score += 1;
    if (
      score > bestScore ||
      (score === bestScore && best !== null && slot.portraitId < best.portraitId)
    ) {
      best = slot;
      bestScore = score;
    }
  }
  return best;
}

export function slotToDescriptor(
  slot: PortraitDeckSlot,
  recipePatch: Partial<PortraitRecipe> = {},
  appearanceOverride?: PortraitAppearance,
): ProspectPortraitDescriptor {
  const recipe = sanitizeRecipeForSlot(slot, { ...DEFAULT_CREATOR_RECIPE, ...recipePatch });
  const appearance = appearanceOverride ?? appearanceForSlot(slot.portraitId);
  return prospectPortraitDescriptorSchema.parse({
    portraitId: slot.portraitId,
    tier: slot.tier,
    buildVibe: slot.buildVibe,
    ageLook: slot.ageLook,
    regionBucket: slot.regionBucket,
    symmetrical: slot.symmetrical,
    supportsFaceGear: slot.supportsFaceGear,
    styleTag: slot.styleTag,
    familyPoolTag: slot.familyPoolTag,
    recipe,
    ...(appearance === undefined ? {} : { appearance }),
    bloodlinePoolTag: null,
    source: slot.source,
  });
}

/**
 * Unvalidated preview descriptor for picker thumbnails. Cheap enough to
 * build for every slot in a grid; the selected face always goes through
 * `slotToDescriptor` for schema validation.
 */
export function slotPreviewDescriptor(slot: PortraitDeckSlot): ProspectPortraitDescriptor {
  const appearance = appearanceForSlot(slot.portraitId);
  return {
    portraitId: slot.portraitId,
    tier: slot.tier,
    buildVibe: slot.buildVibe,
    ageLook: slot.ageLook,
    regionBucket: slot.regionBucket,
    symmetrical: slot.symmetrical,
    supportsFaceGear: slot.supportsFaceGear,
    styleTag: slot.styleTag,
    familyPoolTag: slot.familyPoolTag,
    recipe: DEFAULT_CREATOR_RECIPE,
    ...(appearance === undefined ? {} : { appearance }),
    bloodlinePoolTag: null,
    source: slot.source,
  };
}

export function withRecipePatch(
  slot: PortraitDeckSlot,
  descriptor: ProspectPortraitDescriptor,
  patch: Partial<PortraitRecipe>,
): ProspectPortraitDescriptor {
  return slotToDescriptor(slot, { ...descriptor.recipe, ...patch }, descriptor.appearance);
}

export function randomCreatorLook(
  manifest: PortraitDeckManifest,
  rng: () => number,
): { slot: PortraitDeckSlot; descriptor: ProspectPortraitDescriptor } {
  const pick = <T>(options: readonly T[]): T => {
    const index = Math.min(options.length - 1, Math.max(0, Math.floor(rng() * options.length)));
    return options[index] as T;
  };
  const slot = pick(manifest.slots);
  const faceGear: PortraitFaceGear =
    slot.supportsFaceGear && slot.compatibleFaceGear.length > 0 && rng() < 0.35
      ? pick(slot.compatibleFaceGear)
      : 'none';
  const descriptor = slotToDescriptor(slot, {
    mirror: slot.symmetrical && rng() < 0.38,
    cropVariant: pick(PORTRAIT_CROP_VARIANTS),
    collarVibe: pick(PORTRAIT_COLLAR_VIBES),
    lightingMood: pick(PORTRAIT_LIGHTING_MOODS),
    eraFilter: pick(PORTRAIT_ERA_FILTERS),
    faceGear,
  });
  return { slot, descriptor };
}

export function portraitImageSrc(portraitId: string): string {
  return staticAsset(`/portraits/${portraitId}.webp`);
}

export { fictionalFaceSourceFor };

export function gearOverlaySrc(faceGear: Exclude<PortraitFaceGear, 'none'>): string {
  return staticAsset(`/portraits/gear/${faceGear}.png`);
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

export function prettyPortraitTag(tag: string): string {
  return tag
    .split('-')
    .map((part) => (part.length === 0 ? part : part[0]!.toUpperCase() + part.slice(1)))
    .join(' ');
}

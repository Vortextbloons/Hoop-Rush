import { createMockPortraitDeckManifest } from '@hoop-rush/engine';
import {
  PORTRAIT_COLLAR_VIBES,
  PORTRAIT_CROP_VARIANTS,
  PORTRAIT_ERA_FILTERS,
  PORTRAIT_LIGHTING_MOODS,
  prospectPortraitDescriptorSchema,
  type PortraitBuildVibe,
  type PortraitDeckManifest,
  type PortraitDeckSlot,
  type PortraitFaceGear,
  type PortraitRecipe,
  type PortraitRegionBucket,
  type PortraitStyleTag,
  type PortraitTier,
  type ProspectPortraitDescriptor,
} from '@hoop-rush/data-contracts';
import { z } from 'zod';
import { staticAsset } from '#lib/asset-url.js';
import { deckPhotoSourceFor } from './deck-photo-sources.js';

/**
 * Photo Creator v1: pick a base face from the portrait deck and tune the
 * recipe (crop, collar, lighting, era, face gear, mirror). The result is a
 * plain `ProspectPortraitDescriptor` — the same record the prospect dealer
 * stamps onto generated rookies — so a creator look can later be attached
 * to a user-created player with no format change.
 *
 * Every deck slot resolves to a real headshot via `deckPortraitUrls`:
 * the slot's catalog source player (see `deck-photo-sources.ts`, one
 * player per slot, matched by birthplace region and height build vibe)
 * on the NBA CDN, falling back to their Basketball-Reference portrait,
 * then to a locally imported pack at `/portraits/{portraitId}.webp`.
 * Slots without a source render as a monogram well.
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
  readonly faceGearReady: boolean;
}

export const EMPTY_CREATOR_FILTERS: CreatorFilters = {
  tier: 'all',
  buildVibe: 'any',
  regionBucket: 'any',
  styleTag: 'any',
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

export function slotToDescriptor(
  slot: PortraitDeckSlot,
  recipePatch: Partial<PortraitRecipe> = {},
): ProspectPortraitDescriptor {
  const recipe = sanitizeRecipeForSlot(slot, { ...DEFAULT_CREATOR_RECIPE, ...recipePatch });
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
    bloodlinePoolTag: null,
    source: slot.source,
  };
}

export function withRecipePatch(
  slot: PortraitDeckSlot,
  descriptor: ProspectPortraitDescriptor,
  patch: Partial<PortraitRecipe>,
): ProspectPortraitDescriptor {
  return slotToDescriptor(slot, { ...descriptor.recipe, ...patch });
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

export { deckPhotoSourceFor };

/** True when a deck slot has a real-player headshot source. */
export function hasDeckPhoto(portraitId: string): boolean {
  return deckPhotoSourceFor(portraitId) !== null;
}

/**
 * Headshot fallback chain for one deck slot: the source player's NBA CDN
 * headshot (small, then large), their Basketball-Reference portrait,
 * and finally a locally imported pack image. Players without an NBA
 * CDN headshot (the CDN serves a silhouette placeholder for them) go
 * straight to Basketball-Reference.
 */
export function deckPortraitUrls(portraitId: string): string[] {
  const source = deckPhotoSourceFor(portraitId);
  const urls: string[] = [];
  if (source !== null && source.nbaHeadshotAvailable && source.playerExternalId !== null) {
    urls.push(`https://cdn.nba.com/headshots/nba/latest/260x190/${source.playerExternalId}.png`);
    urls.push(`https://cdn.nba.com/headshots/nba/latest/1040x760/${source.playerExternalId}.png`);
  }
  if (source !== null && source.bbref !== null) {
    urls.push(
      `https://www.basketball-reference.com/req/20200617/images/headshots/${source.bbref}.jpg`,
    );
  }
  urls.push(portraitImageSrc(portraitId));
  return urls;
}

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

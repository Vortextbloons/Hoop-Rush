import { z } from 'zod';
import { addIssue } from './validation-issue.ts';

export const PROSPECT_PORTRAIT_DECK_VERSION = 'prospect-portrait-deck-v1' as const;

export const PROSPECT_PORTRAIT_STYLE_SPEC =
  'Dark-jersey studio cutouts on pure #000000 black, upper-right rim light, no text, logos, numbers, or watermarks.' as const;

export const PORTRAIT_TIERS = ['standard', 'hero'] as const;
export const portraitTierSchema = z.enum(PORTRAIT_TIERS);
export type PortraitTier = z.infer<typeof portraitTierSchema>;

export const PORTRAIT_BUILD_TAGS = ['guard', 'wing', 'big'] as const;
export const portraitBuildTagSchema = z.enum(PORTRAIT_BUILD_TAGS);
export type PortraitBuildTag = z.infer<typeof portraitBuildTagSchema>;

export const PORTRAIT_AGE_LOOKS = ['rookie', 'prime', 'vet'] as const;
export const portraitAgeLookSchema = z.enum(PORTRAIT_AGE_LOOKS);
export type PortraitAgeLook = z.infer<typeof portraitAgeLookSchema>;

export const PORTRAIT_HERITAGE_BUCKETS = [
  'north-american',
  'african',
  'european',
  'mediterranean',
  'latino',
  'east-asian',
  'pacific-islander',
] as const;
export const portraitHeritageBucketSchema = z.enum(PORTRAIT_HERITAGE_BUCKETS);
export type PortraitHeritageBucket = z.infer<typeof portraitHeritageBucketSchema>;

export const PORTRAIT_GEAR_TAGS = ['headband', 'goggles', 'mask'] as const;
export const portraitGearTagSchema = z.enum(PORTRAIT_GEAR_TAGS);
export type PortraitGearTag = z.infer<typeof portraitGearTagSchema>;

export const PORTRAIT_CROP_VARIANTS = ['bust', 'waist', 'three-quarter'] as const;
export const portraitCropVariantSchema = z.enum(PORTRAIT_CROP_VARIANTS);
export type PortraitCropVariant = z.infer<typeof portraitCropVariantSchema>;

export const PORTRAIT_COLLAR_VIBES = ['v-neck', 'crew', 'warmup-zip', 'tunnel-fit'] as const;
export const portraitCollarVibeSchema = z.enum(PORTRAIT_COLLAR_VIBES);
export type PortraitCollarVibe = z.infer<typeof portraitCollarVibeSchema>;

export const PORTRAIT_LIGHTING_MOODS = [
  'rim-crisp',
  'rim-warm',
  'rim-cool',
  'dramatic-shadow',
] as const;
export const portraitLightingMoodSchema = z.enum(PORTRAIT_LIGHTING_MOODS);
export type PortraitLightingMood = z.infer<typeof portraitLightingMoodSchema>;

export const PORTRAIT_ERA_FILTERS = ['1990s', '2000s', '2010s', '2020s', '2030s', '2040s'] as const;
export const portraitEraFilterSchema = z.enum(PORTRAIT_ERA_FILTERS);
export type PortraitEraFilter = z.infer<typeof portraitEraFilterSchema>;

const portraitIdPattern = /^pp-(std|hero)-[0-9]{3,4}$/;
const lookFamilyPattern = /^[a-z0-9][a-z0-9-]*$/;

export const portraitDeckSlotSchema = z
  .object({
    portraitId: z.string().regex(portraitIdPattern),
    tier: portraitTierSchema,
    build: portraitBuildTagSchema,
    ageLook: portraitAgeLookSchema,
    heritage: portraitHeritageBucketSchema,
    lookFamily: z.string().regex(lookFamilyPattern).max(48),
    compatibleGear: z.array(portraitGearTagSchema).max(PORTRAIT_GEAR_TAGS.length),
    agingPairId: z.string().min(1).max(48).nullable(),
  })
  .strict()
  .superRefine((slot, ctx) => {
    const prefix = slot.tier === 'hero' ? 'pp-hero-' : 'pp-std-';
    if (!slot.portraitId.startsWith(prefix)) {
      addIssue(ctx, ['portraitId'], `portraitId ${slot.portraitId} must start with ${prefix}`);
    }
    if (new Set(slot.compatibleGear).size !== slot.compatibleGear.length) {
      addIssue(ctx, ['compatibleGear'], 'compatibleGear tags cannot repeat');
    }
  });
export type PortraitDeckSlot = z.infer<typeof portraitDeckSlotSchema>;

export const portraitDeckManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    manifestVersion: z.literal(PROSPECT_PORTRAIT_DECK_VERSION),
    styleSpec: z.string().min(1).max(240),
    standardCount: z.number().int().nonnegative(),
    heroCount: z.number().int().nonnegative(),
    slots: z.array(portraitDeckSlotSchema).min(1),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    const ids = new Set<string>();
    let standard = 0;
    let hero = 0;
    for (const slot of manifest.slots) {
      if (ids.has(slot.portraitId)) {
        addIssue(ctx, ['slots'], `duplicate portraitId ${slot.portraitId}`);
      }
      ids.add(slot.portraitId);
      if (slot.tier === 'hero') hero += 1;
      else standard += 1;
    }
    if (manifest.standardCount !== standard) {
      addIssue(ctx, ['standardCount'], 'standardCount must match the number of standard slots');
    }
    if (manifest.heroCount !== hero) {
      addIssue(ctx, ['heroCount'], 'heroCount must match the number of hero slots');
    }
    if (manifest.slots.length !== standard + hero) {
      addIssue(ctx, ['slots'], 'slot count must equal standardCount + heroCount');
    }
  });
export type PortraitDeckManifest = z.infer<typeof portraitDeckManifestSchema>;

export const portraitRecipeSchema = z
  .object({
    mirror: z.boolean(),
    cropVariant: portraitCropVariantSchema,
    collarVibe: portraitCollarVibeSchema,
    lightingMood: portraitLightingMoodSchema,
    eraFilter: portraitEraFilterSchema,
    gear: portraitGearTagSchema.nullable(),
    agingPairId: z.string().min(1).max(48).nullable(),
  })
  .strict();
export type PortraitRecipe = z.infer<typeof portraitRecipeSchema>;

export const prospectPortraitDescriptorSchema = z
  .object({
    portraitId: z.string().regex(portraitIdPattern),
    tier: portraitTierSchema,
    build: portraitBuildTagSchema,
    ageLook: portraitAgeLookSchema,
    heritage: portraitHeritageBucketSchema,
    lookFamily: z.string().regex(lookFamilyPattern).max(48),
    recipe: portraitRecipeSchema,
    bloodlinePoolTag: z.string().min(1).max(64).nullable(),
  })
  .strict()
  .superRefine((descriptor, ctx) => {
    const prefix = descriptor.tier === 'hero' ? 'pp-hero-' : 'pp-std-';
    if (!descriptor.portraitId.startsWith(prefix)) {
      addIssue(
        ctx,
        ['portraitId'],
        `portraitId ${descriptor.portraitId} must start with ${prefix}`,
      );
    }
  });
export type ProspectPortraitDescriptor = z.infer<typeof prospectPortraitDescriptorSchema>;

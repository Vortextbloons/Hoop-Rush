import { z } from 'zod';
import { addIssue } from './validation-issue.ts';

export const PROSPECT_PORTRAIT_DECK_VERSION = 'prospect-portrait-deck-v2' as const;
export const PROSPECT_PORTRAIT_DECK_SCHEMA_VERSION = 2 as const;

export const PROSPECT_PORTRAIT_STYLE_SPEC =
  'Dark-jersey studio cutouts on pure #000000 black, upper-right rim light, no text, logos, numbers, or watermarks.' as const;

export const PROSPECT_PORTRAIT_HERO_FRAMING_SPEC =
  'Straight-on hero framing, centered, matched eye-line height, consistent head scale, neutral confident expression; transparent face-gear overlays align cleanly.' as const;

export const PORTRAIT_PROMPT_TEMPLATES = {
  base: 'Photorealistic NBA-style media day headshot of a {ageLook} {buildVibe} basketball player with {regionBucket} features and varied natural hair, isolated cutout on pure solid #000000 black background, dramatic upper-right arena spotlight and rim light, deep charcoal shadows, plain unbranded dark-charcoal jersey, no logos, no jersey numbers, no text, no letters, no NBA marks, no watermarks, head and shoulders, straight-on, centered, sharp focus, natural skin texture, realistic proportions.',
  hero: 'Photorealistic straight-on NBA-style media day hero headshot of a {ageLook} {buildVibe} basketball player with {regionBucket} features and varied natural hair, centered and symmetrical with eyes at a fixed matched eye-line height and consistent head scale, neutral confident expression, isolated cutout on pure solid #000000 black background, dramatic upper-right arena spotlight and rim light, deep charcoal shadows, plain unbranded dark-charcoal jersey, no logos, no jersey numbers, no text, no letters, no NBA marks, no watermarks, head and shoulders, sharp focus, natural skin texture, realistic proportions.',
} as const;

export const PORTRAIT_TIERS = ['standard', 'hero'] as const;
export const portraitTierSchema = z.enum(PORTRAIT_TIERS);
export type PortraitTier = z.infer<typeof portraitTierSchema>;

export const PORTRAIT_BUILD_VIBES = ['guard', 'wing', 'big'] as const;
export const portraitBuildVibeSchema = z.enum(PORTRAIT_BUILD_VIBES);
export type PortraitBuildVibe = z.infer<typeof portraitBuildVibeSchema>;
export const PORTRAIT_BUILD_TAGS = PORTRAIT_BUILD_VIBES;
export const portraitBuildTagSchema = portraitBuildVibeSchema;
export type PortraitBuildTag = PortraitBuildVibe;

export const PORTRAIT_AGE_LOOKS = ['rookie', 'prime', 'vet'] as const;
export const portraitAgeLookSchema = z.enum(PORTRAIT_AGE_LOOKS);
export type PortraitAgeLook = z.infer<typeof portraitAgeLookSchema>;

export const PORTRAIT_REGION_BUCKETS = [
  'north-american',
  'african',
  'european',
  'mediterranean',
  'latino',
  'east-asian',
  'pacific-islander',
] as const;
export const portraitRegionBucketSchema = z.enum(PORTRAIT_REGION_BUCKETS);
export type PortraitRegionBucket = z.infer<typeof portraitRegionBucketSchema>;
export const PORTRAIT_HERITAGE_BUCKETS = PORTRAIT_REGION_BUCKETS;
export const portraitHeritageBucketSchema = portraitRegionBucketSchema;
export type PortraitHeritageBucket = PortraitRegionBucket;

export const PORTRAIT_FACE_GEAR_TAGS = [
  'none',
  'terry-headband',
  'ninja-headband',
  'rec-spec-goggles',
  'tinted-shades',
  'clear-mask',
  'black-mask',
  'earring',
  'nose-tape',
] as const;
export const portraitFaceGearSchema = z.enum(PORTRAIT_FACE_GEAR_TAGS);
export type PortraitFaceGear = z.infer<typeof portraitFaceGearSchema>;

export const PORTRAIT_OVERLAY_FACE_GEAR_TAGS = [
  'terry-headband',
  'ninja-headband',
  'rec-spec-goggles',
  'tinted-shades',
  'clear-mask',
  'black-mask',
  'earring',
  'nose-tape',
] as const;
export const portraitOverlayFaceGearSchema = z.enum(PORTRAIT_OVERLAY_FACE_GEAR_TAGS);
export type PortraitOverlayFaceGear = z.infer<typeof portraitOverlayFaceGearSchema>;
export const PORTRAIT_GEAR_TAGS = PORTRAIT_OVERLAY_FACE_GEAR_TAGS;
export const portraitGearTagSchema = portraitOverlayFaceGearSchema;
export type PortraitGearTag = PortraitOverlayFaceGear;

export const PORTRAIT_CROP_VARIANTS = ['tight', 'standard', 'wide'] as const;
export const portraitCropVariantSchema = z.enum(PORTRAIT_CROP_VARIANTS);
export type PortraitCropVariant = z.infer<typeof portraitCropVariantSchema>;

export const PORTRAIT_COLLAR_VIBES = [
  'tank',
  'compression-tee',
  'hoodie',
  'draft-suit-cap',
] as const;
export const portraitCollarVibeSchema = z.enum(PORTRAIT_COLLAR_VIBES);
export type PortraitCollarVibe = z.infer<typeof portraitCollarVibeSchema>;

export const PORTRAIT_LIGHTING_MOODS = [
  'team-glow',
  '90s-flash',
  'cold-villain-red',
  'midnight-ice',
] as const;
export const portraitLightingMoodSchema = z.enum(PORTRAIT_LIGHTING_MOODS);
export type PortraitLightingMood = z.infer<typeof portraitLightingMoodSchema>;

export const PORTRAIT_ERA_FILTERS = ['1990s', '2000s', '2010s', '2020s', '2030s', '2040s'] as const;
export const portraitEraFilterSchema = z.enum(PORTRAIT_ERA_FILTERS);
export type PortraitEraFilter = z.infer<typeof portraitEraFilterSchema>;

export const PORTRAIT_STYLE_TAGS = [
  'short-fade',
  'buzz-cut',
  'locs',
  'braids',
  'curls',
  'afro',
  'swept-back',
  'bald',
  'waves',
] as const;
export const portraitStyleTagSchema = z.enum(PORTRAIT_STYLE_TAGS);
export type PortraitStyleTag = z.infer<typeof portraitStyleTagSchema>;

/**
 * Derived appearance traits of a fictional deck face, used by Photo
 * Creator to filter/customize skin tone, hair color, and nose shape.
 * Optional on the descriptor so older saves and engine-dealt portraits
 * without it remain valid; renderers derive defaults from the portrait
 * when it is absent.
 */
export const PORTRAIT_SKIN_TONES = ['light', 'medium', 'tan', 'brown', 'deep'] as const;
export const portraitSkinToneSchema = z.enum(PORTRAIT_SKIN_TONES);
export type PortraitSkinTone = z.infer<typeof portraitSkinToneSchema>;

export const PORTRAIT_HAIR_COLORS = [
  'black',
  'dark-brown',
  'brown',
  'blonde',
  'red',
  'gray',
] as const;
export const portraitHairColorSchema = z.enum(PORTRAIT_HAIR_COLORS);
export type PortraitHairColor = z.infer<typeof portraitHairColorSchema>;

export const PORTRAIT_NOSE_SHAPES = ['small', 'button', 'straight', 'wide', 'long'] as const;
export const portraitNoseShapeSchema = z.enum(PORTRAIT_NOSE_SHAPES);
export type PortraitNoseShape = z.infer<typeof portraitNoseShapeSchema>;

export const portraitAppearanceSchema = z
  .object({
    skinTone: portraitSkinToneSchema,
    hairColor: portraitHairColorSchema.nullable(),
    noseShape: portraitNoseShapeSchema,
  })
  .strict();
export type PortraitAppearance = z.infer<typeof portraitAppearanceSchema>;

export const PORTRAIT_SOURCE_KINDS = [
  'deck',
  'local-upload',
  'one-time-ai',
  'external-pack-ref',
] as const;
export const portraitSourceKindSchema = z.enum(PORTRAIT_SOURCE_KINDS);
export type PortraitSourceKind = z.infer<typeof portraitSourceKindSchema>;

export const portraitSourceSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('deck'),
      deckId: z.string().min(1).max(64),
    })
    .strict(),
  z
    .object({
      kind: z.literal('local-upload'),
      assetRef: z.string().min(1).max(128),
    })
    .strict(),
  z
    .object({
      kind: z.literal('one-time-ai'),
      cacheKey: z.string().min(1).max(128),
      promptTemplateId: z.string().min(1).max(64).nullable(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('external-pack-ref'),
      packRef: z.string().min(1).max(128),
      assetId: z.string().min(1).max(128),
    })
    .strict(),
]);
export type PortraitSource = z.infer<typeof portraitSourceSchema>;

export const PORTRAIT_FALLBACK_REASONS = [
  'age-look-relaxed',
  'region-bucket-relaxed',
  'build-vibe-relaxed',
  'lookalike-guard-relaxed',
  'cooldown-relaxed',
  'active-collision-forced',
] as const;
export const portraitFallbackReasonSchema = z.enum(PORTRAIT_FALLBACK_REASONS);
export type PortraitFallbackReason = z.infer<typeof portraitFallbackReasonSchema>;

const portraitIdPattern = /^pp-(std|hero)-[0-9]{3,4}$/;
const familyPoolTagPattern = /^[a-z0-9][a-z0-9-]*$/;

export const portraitDeckSlotSchema = z
  .object({
    portraitId: z.string().regex(portraitIdPattern),
    tier: portraitTierSchema,
    buildVibe: portraitBuildVibeSchema,
    ageLook: portraitAgeLookSchema,
    regionBucket: portraitRegionBucketSchema,
    symmetrical: z.boolean(),
    supportsFaceGear: z.boolean(),
    styleTag: portraitStyleTagSchema.nullable(),
    familyPoolTag: z.string().regex(familyPoolTagPattern).max(48),
    compatibleFaceGear: z
      .array(portraitOverlayFaceGearSchema)
      .max(PORTRAIT_OVERLAY_FACE_GEAR_TAGS.length),
    source: portraitSourceSchema,
  })
  .strict()
  .superRefine((slot, ctx) => {
    const prefix = slot.tier === 'hero' ? 'pp-hero-' : 'pp-std-';
    if (!slot.portraitId.startsWith(prefix)) {
      addIssue(ctx, ['portraitId'], `portraitId ${slot.portraitId} must start with ${prefix}`);
    }
    if (new Set(slot.compatibleFaceGear).size !== slot.compatibleFaceGear.length) {
      addIssue(ctx, ['compatibleFaceGear'], 'compatibleFaceGear tags cannot repeat');
    }
    if (slot.tier === 'hero' && !slot.supportsFaceGear) {
      addIssue(ctx, ['supportsFaceGear'], 'hero portrait slots must support face gear');
    }
    if (!slot.supportsFaceGear && slot.compatibleFaceGear.length > 0) {
      addIssue(
        ctx,
        ['compatibleFaceGear'],
        'non-face-gear portrait slots cannot list compatibleFaceGear',
      );
    }
  });
export type PortraitDeckSlot = z.infer<typeof portraitDeckSlotSchema>;

export const portraitDeckManifestSchema = z
  .object({
    schemaVersion: z.literal(PROSPECT_PORTRAIT_DECK_SCHEMA_VERSION),
    manifestVersion: z.literal(PROSPECT_PORTRAIT_DECK_VERSION),
    styleSpec: z.string().min(1).max(240),
    heroFramingSpec: z.string().min(1).max(320),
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
    faceGear: portraitFaceGearSchema,
    rimTintTeamId: z.string().min(1).max(64).nullable(),
  })
  .strict();
export type PortraitRecipe = z.infer<typeof portraitRecipeSchema>;

export const prospectPortraitDescriptorSchema = z
  .object({
    portraitId: z.string().regex(portraitIdPattern),
    tier: portraitTierSchema,
    buildVibe: portraitBuildVibeSchema,
    ageLook: portraitAgeLookSchema,
    regionBucket: portraitRegionBucketSchema,
    symmetrical: z.boolean(),
    supportsFaceGear: z.boolean(),
    styleTag: portraitStyleTagSchema.nullable(),
    familyPoolTag: z.string().regex(familyPoolTagPattern).max(48),
    recipe: portraitRecipeSchema,
    appearance: portraitAppearanceSchema.optional(),
    bloodlinePoolTag: z.string().min(1).max(64).nullable(),
    source: portraitSourceSchema,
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
    if (descriptor.recipe.mirror && !descriptor.symmetrical) {
      addIssue(ctx, ['recipe', 'mirror'], 'mirror requires a symmetrical portrait slot');
    }
    if (descriptor.recipe.faceGear !== 'none' && !descriptor.supportsFaceGear) {
      addIssue(
        ctx,
        ['recipe', 'faceGear'],
        'face gear requires a portrait slot with supportsFaceGear',
      );
    }
  });
export type ProspectPortraitDescriptor = z.infer<typeof prospectPortraitDescriptorSchema>;

export const portraitDealRecordSchema = z
  .object({
    portraitId: z.string().regex(portraitIdPattern),
    prospectId: z.string().min(1).max(64),
    classYear: z.number().int().min(1990).max(2049),
    pickRank: z.number().int().min(1).max(80),
    lotteryPick: z.boolean(),
    division: z.string().min(1).max(32),
    projectedStarter: z.boolean(),
    familyPoolTag: z.string().regex(familyPoolTagPattern).max(48),
    ageAtDraft: z.number().int().min(18).max(30),
    retireAge: z.number().int().min(29).max(44),
    retireAtYear: z.number().int(),
    retiredYear: z.number().int().nullable(),
    fallbackReasons: z.array(portraitFallbackReasonSchema),
  })
  .strict();
export type PortraitDealRecord = z.infer<typeof portraitDealRecordSchema>;

export const portraitDeckStateSchema = z
  .object({
    cooldownYears: z.number().int().min(20).max(25),
    deals: z.array(portraitDealRecordSchema),
  })
  .strict();
export type PortraitDeckState = z.infer<typeof portraitDeckStateSchema>;

export const portraitGenerationBucketSchema = z
  .object({
    tier: portraitTierSchema,
    buildVibe: portraitBuildVibeSchema,
    regionBucket: portraitRegionBucketSchema,
    ageLook: portraitAgeLookSchema,
    demandCount: z.number().int().nonnegative(),
    assignedCount: z.number().int().nonnegative(),
    recommendedCount: z.number().int().nonnegative(),
    promptTemplateId: z.enum(['base-headshot-v1', 'hero-headshot-v1']),
  })
  .strict();
export type PortraitGenerationBucket = z.infer<typeof portraitGenerationBucketSchema>;

export const portraitGenerationBlueprintSchema = z
  .object({
    schemaVersion: z.literal(1),
    deckVersion: z.literal(PROSPECT_PORTRAIT_DECK_VERSION),
    styleSpec: z.string().min(1).max(240),
    heroFramingSpec: z.string().min(1).max(320),
    basePromptTemplate: z.string().min(1).max(1200),
    heroPromptTemplate: z.string().min(1).max(1200),
    safetyHeadroomPct: z.number().int().min(0).max(100),
    buckets: z.array(portraitGenerationBucketSchema).min(1),
    totalRecommendedBase: z.number().int().nonnegative(),
    totalRecommendedHero: z.number().int().nonnegative(),
  })
  .strict();
export type PortraitGenerationBlueprint = z.infer<typeof portraitGenerationBlueprintSchema>;

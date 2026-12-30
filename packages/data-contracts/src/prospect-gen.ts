import { z } from 'zod';
import { offseasonMotivationSchema } from './offseason.ts';
import { positionSchema } from './positions.ts';
import { prospectSkillRatingsSchema } from './draft-lab.ts';
import {
  portraitHeritageBucketSchema,
  prospectPortraitDescriptorSchema,
} from './prospect-portrait.ts';
import { summaryRatingsSchema } from './player-season.ts';
import { simulationRatingsSchema, simulationTendenciesSchema } from './simulation.ts';
import { addIssue } from './validation-issue.ts';

export const PROSPECT_GEN_VERSION = 'prospect-gen-v1' as const;

export const PROSPECT_REGIONS = [
  'us-south',
  'us-east',
  'us-midwest',
  'us-west',
  'balkans',
  'france',
  'west-africa',
  'central-africa',
  'spain-latam',
  'canada',
  'australia-nz',
  'baltic-nordic',
  'greece',
  'east-asia',
  'uk-europe',
] as const;
export const prospectRegionSchema = z.enum(PROSPECT_REGIONS);
export type ProspectRegion = z.infer<typeof prospectRegionSchema>;

export const PROSPECT_ORIGIN_PATHS = [
  'one-and-done',
  'four-year-college',
  'overseas-pro',
  'prep-academy',
  'late-bloomer',
  'bloodline',
] as const;
export const prospectOriginPathSchema = z.enum(PROSPECT_ORIGIN_PATHS);
export type ProspectOriginPath = z.infer<typeof prospectOriginPathSchema>;

export const PROSPECT_CLASS_THEMES = [
  'standard',
  'golden-generation',
  'land-of-the-giants',
  'international-wave',
  'guard-factory',
  'defensive-slugfest',
  'weak-raw-class',
] as const;
export const prospectClassThemeSchema = z.enum(PROSPECT_CLASS_THEMES);
export type ProspectClassTheme = z.infer<typeof prospectClassThemeSchema>;

export const PROSPECT_CLASS_STRENGTH_TIERS = [
  'generational',
  'strong',
  'average',
  'weak',
  'raw',
] as const;
export const prospectClassStrengthTierSchema = z.enum(PROSPECT_CLASS_STRENGTH_TIERS);
export type ProspectClassStrengthTier = z.infer<typeof prospectClassStrengthTierSchema>;

export const PROSPECT_HIDDEN_ARCS = [
  'Prodigy',
  'Steady',
  'Late Bloomer',
  'Boom-or-Bust',
  'Flash in the Pan',
  'Ageless Ironman',
] as const;
export const prospectHiddenArcSchema = z.enum(PROSPECT_HIDDEN_ARCS);
export type ProspectHiddenArc = z.infer<typeof prospectHiddenArcSchema>;

export const PROSPECT_HYPE_TAGS = [
  'Generational Unicorn',
  'Top-Three Lock',
  'Blue-Chip Phenom',
  'Lottery Lock',
  'International Intrigue',
  'Sleeper Special',
  'Ready-Made Rotation',
  'Boom-or-Bust Swing',
  'Raw Project',
  'Cult Hero',
  'Draft-Night Darling',
  'Hometown Hero',
] as const;
export const prospectHypeTagSchema = z.enum(PROSPECT_HYPE_TAGS);
export type ProspectHypeTag = z.infer<typeof prospectHypeTagSchema>;

export const PROSPECT_BLOODLINE_RELATIONS = ['son', 'nephew', 'younger-brother', 'cousin'] as const;
export const prospectBloodlineRelationSchema = z.enum(PROSPECT_BLOODLINE_RELATIONS);
export type ProspectBloodlineRelation = z.infer<typeof prospectBloodlineRelationSchema>;

export const bloodlineParentSchema = z
  .object({
    parentId: z.string().min(1).max(64),
    displayName: z.string().min(1).max(96),
    surname: z.string().min(1).max(48),
    region: prospectRegionSchema,
    regionBucket: portraitHeritageBucketSchema,
    primaryPosition: positionSchema,
    signatureTrait: z.string().min(1).max(64),
    eraLabel: z.string().min(1).max(48),
    familyPoolTag: z.string().min(1).max(48).nullable(),
    portraitId: z.string().min(1).max(64).nullable(),
  })
  .strict();
export type BloodlineParent = z.infer<typeof bloodlineParentSchema>;

export const prospectBloodlineSchema = z
  .object({
    parentPlayerId: z.string().min(1).max(64).nullable(),
    parentName: z.string().min(1).max(96),
    relation: prospectBloodlineRelationSchema,
    inheritedTrait: z.string().min(1).max(64),
    lookalikePoolTag: z.string().min(1).max(64),
    eraLabel: z.string().min(1).max(48),
  })
  .strict();
export type ProspectBloodline = z.infer<typeof prospectBloodlineSchema>;

export const prospectProfileSchema = z
  .object({
    prospectId: z.string().min(1).max(64),
    classYear: z.number().int().min(1990).max(2049),
    displayName: z.string().min(1).max(96),
    firstName: z.string().min(1).max(48),
    lastName: z.string().min(1).max(64),
    suffix: z.string().min(1).max(8).nullable(),
    nickname: z.string().min(1).max(64).nullable(),
    hometown: z.string().min(1).max(64),
    country: z.string().min(1).max(48),
    region: prospectRegionSchema,
    heritageBucket: portraitHeritageBucketSchema,
    age: z.number().int().min(18).max(26),
    primaryPosition: positionSchema,
    playablePositions: z.array(positionSchema).min(1).max(5),
    heightInches: z.number().int().min(59).max(96),
    weightLbs: z.number().int().min(120).max(400),
    originPath: prospectOriginPathSchema,
    originDetail: z.string().min(1).max(96),
    scoutingBio: z.string().min(1).max(180),
    hypeTag: prospectHypeTagSchema,
    motivation: offseasonMotivationSchema,
    greenFlag: z.string().min(1).max(96),
    redFlag: z.string().min(1).max(96),
    bloodline: prospectBloodlineSchema.nullable(),
    hiddenArc: prospectHiddenArcSchema,
    isGenerationalUnicorn: z.boolean(),
    ratings: simulationRatingsSchema,
    tendencies: simulationTendenciesSchema,
    summaryRatings: summaryRatingsSchema,
    trueOverall: z.number().int().min(40).max(99),
    trueFloorOverall: z.number().int().min(40).max(99),
    trueCeilingOverall: z.number().int().min(40).max(99),
    draftSkills: prospectSkillRatingsSchema,
    compArchetype: z.string().min(1).max(48),
    shadesOf: z.array(z.string().min(1).max(64)).min(1).max(2),
    portrait: prospectPortraitDescriptorSchema,
  })
  .strict()
  .superRefine((prospect, ctx) => {
    if (prospect.trueFloorOverall > prospect.trueOverall) {
      addIssue(ctx, ['trueFloorOverall'], 'trueFloorOverall must be <= trueOverall');
    }
    if (prospect.trueOverall > prospect.trueCeilingOverall) {
      addIssue(ctx, ['trueCeilingOverall'], 'trueOverall must be <= trueCeilingOverall');
    }
    if (!prospect.playablePositions.includes(prospect.primaryPosition)) {
      addIssue(ctx, ['playablePositions'], 'playablePositions must include primaryPosition');
    }
    if (new Set(prospect.playablePositions).size !== prospect.playablePositions.length) {
      addIssue(ctx, ['playablePositions'], 'playablePositions cannot repeat');
    }
    if ((prospect.originPath === 'bloodline') !== (prospect.bloodline !== null)) {
      addIssue(ctx, ['bloodline'], 'bloodline must be set exactly for the bloodline origin path');
    }
    if (prospect.isGenerationalUnicorn && prospect.portrait.tier !== 'hero') {
      addIssue(ctx, ['portrait'], 'generational unicorns must use a hero portrait slot');
    }
    if (
      prospect.displayName !==
      [prospect.firstName, prospect.lastName, prospect.suffix ?? ''].filter(Boolean).join(' ')
    ) {
      addIssue(ctx, ['displayName'], 'displayName must be assembled from name parts');
    }
  });
export type ProspectProfile = z.infer<typeof prospectProfileSchema>;

export const prospectDraftClassSchema = z
  .object({
    classYear: z.number().int().min(1990).max(2049),
    seed: z.string().min(1).max(128),
    theme: prospectClassThemeSchema,
    strengthTier: prospectClassStrengthTierSchema,
    unicornCount: z.number().int().min(0).max(3),
    prospects: z.array(prospectProfileSchema).min(1).max(80),
  })
  .strict()
  .superRefine((draftClass, ctx) => {
    const ids = new Set<string>();
    const names = new Set<string>();
    let unicorns = 0;
    for (const prospect of draftClass.prospects) {
      if (ids.has(prospect.prospectId)) {
        addIssue(ctx, ['prospects'], `duplicate prospectId ${prospect.prospectId}`);
      }
      ids.add(prospect.prospectId);
      if (names.has(prospect.displayName)) {
        addIssue(ctx, ['prospects'], `duplicate displayName ${prospect.displayName}`);
      }
      names.add(prospect.displayName);
      if (prospect.classYear !== draftClass.classYear) {
        addIssue(ctx, ['prospects'], 'prospect classYear must match the draft class year');
      }
      if (prospect.isGenerationalUnicorn) unicorns += 1;
    }
    if (unicorns !== draftClass.unicornCount) {
      addIssue(ctx, ['unicornCount'], 'unicornCount must match the unicorn prospects');
    }
  });
export type ProspectDraftClass = z.infer<typeof prospectDraftClassSchema>;

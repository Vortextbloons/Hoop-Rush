import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { positionSchema } from './positions.ts';
import { summaryRatingsSchema } from './player-season.ts';
import { simulationRatingsSchema, simulationTendenciesSchema } from './simulation.ts';
import { seasonDraftCandidateDurabilitySchema, seasonDraftCandidateStaminaSchema } from './season-draft-catalog.ts';
import { pickProtectionSchema, prospectSkillRatingsSchema } from './draft-lab.ts';
import { tradeGmPersonalitySchema } from './trade.ts';
import { appearanceFromLegacyPortrait, playerAppearanceConfigSchema } from './player-appearance.ts';
import { portraitHeritageBucketSchema, prospectPortraitDescriptorSchema } from './prospect-portrait.ts';
import {
  prospectBloodlineSchema,
  prospectHiddenArcSchema,
  prospectHypeTagSchema,
  prospectOriginPathSchema,
  prospectRegionSchema,
} from './prospect-gen.ts';
import { offseasonMotivationSchema } from './offseason.ts';
import { _assetIdSchema, _nonnegativeInt, _shortName } from './universe-core.ts';
import { universePlayerIdentitySchema } from './universe-player.ts';

/** Dead money left behind when a team waives or buys out a rostered player. */
export const universeBuyoutSchema = z.object({
  buyoutId: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  playerId: playerIdSchema,
  displayName: _shortName,
  seasonKey: seasonKeySchema,
  slot: z.number().int().min(0).max(200).nullable(),
  negotiated: z.boolean(),
  remainingGuaranteedDollars: _nonnegativeInt,
  buyoutDollars: _nonnegativeInt,
  dueThisSeasonDollars: _nonnegativeInt,
});
export type UniverseBuyout = z.infer<typeof universeBuyoutSchema>;

export const universeTeamSchema = z.object({
  teamId: franchiseIdSchema,
  displayName: _shortName,
  abbreviation: z.string().min(1).max(8),
  conference: z.enum(['east', 'west']),
  gmPersonality: tradeGmPersonalitySchema,
});
export type FranchiseUniverseTeam = z.infer<typeof universeTeamSchema>;

const draftAssetBaseShape = {
  pickId: _assetIdSchema,
  round: z.union([z.literal(1), z.literal(2)]),
  draftYear: z.number().int().min(1900).max(2100),
  protection: pickProtectionSchema,
  ownerTeamId: franchiseIdSchema,
};

export const universeDraftPickAssetSchema = z.object({
  ...draftAssetBaseShape,
  kind: z.literal('pick'),
  originalTeamId: franchiseIdSchema,
});
export type UniverseDraftPickAsset = z.infer<typeof universeDraftPickAssetSchema>;

export const universeDraftSwapAssetSchema = z.object({
  ...draftAssetBaseShape,
  kind: z.literal('swap'),
  counterpartyTeamId: franchiseIdSchema,
});
export const universeDraftAssetSchema = z.discriminatedUnion('kind', [universeDraftPickAssetSchema, universeDraftSwapAssetSchema]);
export type UniverseDraftAsset = z.infer<typeof universeDraftAssetSchema>;

export const universeProspectSchema = z
  .object({
    prospectId: _assetIdSchema,
    displayName: _shortName,
    primaryPosition: positionSchema,
    playablePositions: z.array(positionSchema).min(1).max(5),
    age: z.number().int().min(18).max(30),
    trueOverall: z.number().int().min(40).max(99),
    trueFloorOverall: z.number().int().min(40).max(99),
    trueCeilingOverall: z.number().int().min(40).max(99),
    skills: prospectSkillRatingsSchema,
    compArchetype: z.string().min(1).max(48),
    offensiveRole: z.string().min(1).max(32).optional(),
    defensiveRole: z.string().min(1).max(32).optional(),
    ruleBreaker: z.string().min(1).max(32).optional(),
    flaw: z.string().min(1).max(32).optional(),
    detailedRatings: simulationRatingsSchema,
    tendencies: simulationTendenciesSchema,
    summaryRatings: summaryRatingsSchema,
    stamina: seasonDraftCandidateStaminaSchema,
    durability: seasonDraftCandidateDurabilitySchema,
    heightInches: z.number().int().min(60).max(96).nullable(),
    weightLbs: z.number().int().min(120).max(400).nullable(),
    historicalPlayerId: z.string().min(1).max(80).optional(),
    identity: universePlayerIdentitySchema.optional(),
    /** Permanent Faces.js appearance for synthetic prospects; historical prospects use photos. */
    appearance: playerAppearanceConfigSchema.optional(),
    /** Legacy dealt portrait (pre-Faces.js saves); migrated to `appearance` by the schema transform. */
    portrait: prospectPortraitDescriptorSchema.optional(),
    /**
     * Rich generated-profile flavor (prospect-gen). Present on prospects from
     * the enhanced synthetic factory; absent on historical prospects and on
     * prospects persisted by older saves.
     */
    region: prospectRegionSchema.optional(),
    hometown: z.string().min(1).max(64).optional(),
    country: z.string().min(1).max(48).optional(),
    nickname: z.string().min(1).max(64).nullable().optional(),
    originPath: prospectOriginPathSchema.optional(),
    originDetail: z.string().min(1).max(96).optional(),
    scoutingBio: z.string().min(1).max(180).optional(),
    hypeTag: prospectHypeTagSchema.optional(),
    hiddenArc: prospectHiddenArcSchema.optional(),
    motivation: offseasonMotivationSchema.optional(),
    greenFlag: z.string().min(1).max(96).optional(),
    redFlag: z.string().min(1).max(96).optional(),
    shadesOf: z.array(z.string().min(1).max(64)).min(1).max(2).optional(),
    bloodline: prospectBloodlineSchema.nullable().optional(),
    heritageBucket: portraitHeritageBucketSchema.optional(),
    isGenerationalUnicorn: z.boolean().optional(),
  })
  .superRefine((prospect, ctx) => {
    if (prospect.trueFloorOverall > prospect.trueOverall) {
      addIssue(ctx, ['trueFloorOverall'], 'trueFloorOverall must be <= trueOverall');
    }
    if (prospect.trueOverall > prospect.trueCeilingOverall) {
      addIssue(ctx, ['trueCeilingOverall'], 'trueOverall must be <= trueCeilingOverall');
    }
    if (!prospect.playablePositions.includes(prospect.primaryPosition)) {
      addIssue(ctx, ['playablePositions'], 'playable positions must include the primary position');
    }
  })
  .transform((prospect) => {
    if (prospect.portrait === undefined) return prospect;
    const { portrait, ...rest } = prospect;
    return { ...rest, appearance: prospect.appearance ?? appearanceFromLegacyPortrait(portrait, prospect.prospectId) };
  });
export type UniverseProspect = z.infer<typeof universeProspectSchema>;

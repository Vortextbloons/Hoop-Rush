import {
  PORTRAIT_AGE_LOOKS,
  PORTRAIT_BUILD_VIBES,
  PORTRAIT_PROMPT_TEMPLATES,
  PORTRAIT_REGION_BUCKETS,
  PORTRAIT_TIERS,
  PROSPECT_PORTRAIT_DECK_VERSION,
  PROSPECT_PORTRAIT_HERO_FRAMING_SPEC,
  PROSPECT_PORTRAIT_STYLE_SPEC,
  portraitGenerationBlueprintSchema,
  type PortraitAgeLook,
  type PortraitBuildVibe,
  type PortraitGenerationBlueprint,
  type PortraitGenerationBucket,
  type PortraitRegionBucket,
  type PortraitTier,
  type ProspectDraftClass,
} from '@hoop-rush/data-contracts';
import { ageLookForAge, buildTagFor } from './util.ts';

export const DEFAULT_PORTRAIT_BLUEPRINT_HEADROOM_PCT = 25;

export interface BuildPortraitGenerationBlueprintInput {
  readonly classes: readonly ProspectDraftClass[];
  readonly safetyHeadroomPct?: number;
}

interface BucketDemand {
  demandCount: number;
  assignedCount: number;
}

function bucketKey(
  tier: PortraitTier,
  buildVibe: PortraitBuildVibe,
  regionBucket: PortraitRegionBucket,
  ageLook: PortraitAgeLook,
): string {
  return `${tier}|${buildVibe}|${regionBucket}|${ageLook}`;
}

function sortBucketEntries(
  left: PortraitGenerationBucket,
  right: PortraitGenerationBucket,
): number {
  return (
    PORTRAIT_TIERS.indexOf(left.tier) - PORTRAIT_TIERS.indexOf(right.tier) ||
    PORTRAIT_BUILD_VIBES.indexOf(left.buildVibe) - PORTRAIT_BUILD_VIBES.indexOf(right.buildVibe) ||
    PORTRAIT_REGION_BUCKETS.indexOf(left.regionBucket) -
      PORTRAIT_REGION_BUCKETS.indexOf(right.regionBucket) ||
    PORTRAIT_AGE_LOOKS.indexOf(left.ageLook) - PORTRAIT_AGE_LOOKS.indexOf(right.ageLook)
  );
}

export function buildPortraitGenerationBlueprint(
  input: BuildPortraitGenerationBlueprintInput,
): PortraitGenerationBlueprint {
  const safetyHeadroomPct = input.safetyHeadroomPct ?? DEFAULT_PORTRAIT_BLUEPRINT_HEADROOM_PCT;
  if (!Number.isInteger(safetyHeadroomPct) || safetyHeadroomPct < 0 || safetyHeadroomPct > 100) {
    throw new Error(
      `portrait blueprint safetyHeadroomPct must be an integer in 0..100 (got ${String(safetyHeadroomPct)})`,
    );
  }
  const demandByKey = new Map<string, BucketDemand>();
  const touch = (
    tier: PortraitTier,
    buildVibe: PortraitBuildVibe,
    regionBucket: PortraitRegionBucket,
    ageLook: PortraitAgeLook,
  ): BucketDemand => {
    const key = bucketKey(tier, buildVibe, regionBucket, ageLook);
    const existing = demandByKey.get(key);
    if (existing !== undefined) return existing;
    const created = { demandCount: 0, assignedCount: 0 };
    demandByKey.set(key, created);
    return created;
  };

  for (const draftClass of input.classes) {
    for (const prospect of draftClass.prospects) {
      const tier: PortraitTier = prospect.isGenerationalUnicorn ? 'hero' : 'standard';
      const buildVibe = buildTagFor(prospect.primaryPosition, prospect.heightInches);
      const ageLook = ageLookForAge(prospect.age);
      const requestedRegion = prospect.heritageBucket;
      const assignedRegion = prospect.portrait.regionBucket;
      touch(tier, buildVibe, requestedRegion, ageLook).demandCount += 1;
      const assigned = touch(tier, buildVibe, assignedRegion, ageLook);
      assigned.assignedCount += 1;
    }
  }

  const buckets: PortraitGenerationBucket[] = [];
  for (const [key, counts] of demandByKey.entries()) {
    const [tierRaw, buildRaw, regionRaw, ageRaw] = key.split('|');
    const tier = tierRaw as PortraitTier;
    const buildVibe = buildRaw as PortraitBuildVibe;
    const regionBucket = regionRaw as PortraitRegionBucket;
    const ageLook = ageRaw as PortraitAgeLook;
    const baseDemand = Math.max(counts.demandCount, counts.assignedCount);
    const headroom = Math.ceil((baseDemand * safetyHeadroomPct) / 100);
    const minimum = tier === 'hero' ? 2 : 1;
    const recommendedCount = Math.max(minimum, baseDemand + headroom + (tier === 'hero' ? 2 : 1));
    buckets.push({
      tier,
      buildVibe,
      regionBucket,
      ageLook,
      demandCount: counts.demandCount,
      assignedCount: counts.assignedCount,
      recommendedCount,
      promptTemplateId: tier === 'hero' ? 'hero-headshot-v1' : 'base-headshot-v1',
    });
  }
  buckets.sort(sortBucketEntries);
  const totalRecommendedBase = buckets
    .filter((bucket) => bucket.tier === 'standard')
    .reduce((sum, bucket) => sum + bucket.recommendedCount, 0);
  const totalRecommendedHero = buckets
    .filter((bucket) => bucket.tier === 'hero')
    .reduce((sum, bucket) => sum + bucket.recommendedCount, 0);

  return portraitGenerationBlueprintSchema.parse({
    schemaVersion: 1,
    deckVersion: PROSPECT_PORTRAIT_DECK_VERSION,
    styleSpec: PROSPECT_PORTRAIT_STYLE_SPEC,
    heroFramingSpec: PROSPECT_PORTRAIT_HERO_FRAMING_SPEC,
    basePromptTemplate: PORTRAIT_PROMPT_TEMPLATES.base,
    heroPromptTemplate: PORTRAIT_PROMPT_TEMPLATES.hero,
    safetyHeadroomPct,
    buckets,
    totalRecommendedBase,
    totalRecommendedHero,
  });
}

export function fillPortraitPromptTemplate(
  template: string,
  bucket: Pick<PortraitGenerationBucket, 'ageLook' | 'buildVibe' | 'regionBucket'>,
): string {
  return template
    .replaceAll('{ageLook}', bucket.ageLook)
    .replaceAll('{buildVibe}', bucket.buildVibe)
    .replaceAll('{regionBucket}', bucket.regionBucket.replaceAll('-', ' '));
}

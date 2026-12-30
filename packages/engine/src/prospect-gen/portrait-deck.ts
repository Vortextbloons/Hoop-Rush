import {
  PORTRAIT_COLLAR_VIBES,
  PORTRAIT_CROP_VARIANTS,
  PORTRAIT_FALLBACK_REASONS,
  PORTRAIT_LIGHTING_MOODS,
  PORTRAIT_REGION_BUCKETS,
  PORTRAIT_STYLE_TAGS,
  fnv1a32,
  portraitDeckStateSchema,
  type PortraitAgeLook,
  type PortraitBuildVibe,
  type PortraitCollarVibe,
  type PortraitCropVariant,
  type PortraitDealRecord,
  type PortraitDeckManifest,
  type PortraitDeckSlot,
  type PortraitDeckState,
  type PortraitFallbackReason,
  type PortraitFaceGear,
  type PortraitLightingMood,
  type PortraitRegionBucket,
  type PortraitSourceKind,
  type PortraitStyleTag,
  type Position,
  type ProspectPortraitDescriptor,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import type { Rng } from '../sim/rng.ts';
import { createRng } from '../sim/rng.ts';
import { ageLookForAge, buildTagFor, eraFilterForYear, seededRngSeed } from './util.ts';

export type { PortraitDealRecord, PortraitDeckState } from '@hoop-rush/data-contracts';

export const REGION_BUCKET_FALLBACK_ORDER: Readonly<
  Record<PortraitRegionBucket, readonly PortraitRegionBucket[]>
> = {
  'north-american': [
    'north-american',
    'african',
    'latino',
    'european',
    'mediterranean',
    'pacific-islander',
    'east-asian',
  ],
  african: [
    'african',
    'north-american',
    'latino',
    'european',
    'mediterranean',
    'pacific-islander',
    'east-asian',
  ],
  european: [
    'european',
    'north-american',
    'mediterranean',
    'latino',
    'african',
    'pacific-islander',
    'east-asian',
  ],
  mediterranean: [
    'mediterranean',
    'european',
    'latino',
    'north-american',
    'african',
    'pacific-islander',
    'east-asian',
  ],
  latino: [
    'latino',
    'north-american',
    'mediterranean',
    'european',
    'african',
    'pacific-islander',
    'east-asian',
  ],
  'east-asian': [
    'east-asian',
    'north-american',
    'pacific-islander',
    'european',
    'latino',
    'african',
    'mediterranean',
  ],
  'pacific-islander': [
    'pacific-islander',
    'north-american',
    'east-asian',
    'latino',
    'european',
    'african',
    'mediterranean',
  ],
};
export const HERITAGE_FALLBACK_ORDER = REGION_BUCKET_FALLBACK_ORDER;

const AGE_FALLBACK_ORDER: Readonly<Record<PortraitAgeLook, readonly PortraitAgeLook[]>> = {
  rookie: ['rookie', 'prime', 'vet'],
  prime: ['prime', 'rookie', 'vet'],
  vet: ['vet', 'prime', 'rookie'],
};

const BUILD_FALLBACK_ORDER: Readonly<Record<PortraitBuildVibe, readonly PortraitBuildVibe[]>> = {
  guard: ['guard', 'wing', 'big'],
  wing: ['wing', 'guard', 'big'],
  big: ['big', 'wing', 'guard'],
};

export interface PortraitDealCandidate {
  readonly prospectId: string;
  readonly pickRank: number;
  readonly classYear: number;
  readonly lotteryPick: boolean;
  readonly age: number;
  readonly primaryPosition: Position;
  readonly heightInches: number;
  readonly heritageBucket: PortraitRegionBucket;
  readonly isUnicorn: boolean;
  readonly division: string;
  readonly projectedStarter: boolean;
  readonly retireAge: number;
  readonly bloodlineParentFamily: string | null;
  readonly compArchetype?: string;
  readonly tendencies?: Partial<SimulationTendencies>;
  readonly draftTeamId?: string | null;
}

export interface DealClassPortraitsInput {
  readonly seed: string;
  readonly manifest: PortraitDeckManifest;
  readonly state: PortraitDeckState;
  readonly candidates: readonly PortraitDealCandidate[];
  readonly cooldownYears?: number;
}

export interface PortraitFallbackEvent {
  readonly prospectId: string;
  readonly classYear: number;
  readonly portraitId: string;
  readonly reasons: readonly PortraitFallbackReason[];
}

export interface DealClassPortraitsResult {
  readonly descriptors: ReadonlyMap<string, ProspectPortraitDescriptor>;
  readonly nextState: PortraitDeckState;
  readonly heroDeals: number;
  readonly bloodlineLookalikeMatches: number;
  readonly recycledSlots: number;
  readonly buildVibeFallbacks: number;
  readonly regionBucketFallbacks: number;
  readonly ageLookFallbacks: number;
  readonly exhaustionFallbacks: number;
  readonly cooldownRelaxedDeals: number;
  readonly activeCollisionForcedDeals: number;
  readonly fallbackCounts: Readonly<Record<PortraitFallbackReason, number>>;
  readonly fallbackEvents: readonly PortraitFallbackEvent[];
}

export function lotteryPickCountFor(classSize: number): number {
  return Math.min(14, Math.max(3, Math.ceil(classSize * 0.25)));
}

export function createPortraitDeckState(cooldownYears = 22): PortraitDeckState {
  if (!Number.isInteger(cooldownYears) || cooldownYears < 20 || cooldownYears > 25) {
    throw new Error(
      `portrait deck cooldownYears must be an integer between 20 and 25 (got ${String(cooldownYears)})`,
    );
  }
  return portraitDeckStateSchema.parse({ cooldownYears, deals: [] });
}

export function retirePortraitDealsBeforeYear(
  state: PortraitDeckState,
  classYear: number,
): PortraitDeckState {
  const deals = state.deals.map((deal) => {
    if (deal.retiredYear === null && deal.retireAtYear <= classYear) {
      return { ...deal, retiredYear: deal.retireAtYear };
    }
    return deal;
  });
  return { ...state, deals };
}

function isDealActiveAtYear(deal: PortraitDealRecord, classYear: number): boolean {
  const endYear = deal.retiredYear ?? deal.retireAtYear;
  return deal.classYear <= classYear && endYear > classYear;
}

function isDealOnCooldownAtYear(
  deal: PortraitDealRecord,
  classYear: number,
  cooldownYears: number,
): boolean {
  if (isDealActiveAtYear(deal, classYear)) return true;
  const endYear = deal.retiredYear ?? deal.retireAtYear;
  return classYear - endYear < cooldownYears;
}

function rollWeighted<T>(rng: Rng, items: readonly T[], weights: readonly number[]): T {
  return rng.weightedPick(items, weights);
}

function clampWeight(value: number): number {
  return Math.max(0.01, value);
}

interface SwagProfile {
  readonly ruggedBig: boolean;
  readonly flashyScorer: boolean;
  readonly lottery: boolean;
  readonly isUnicorn: boolean;
}

function swagProfileOf(candidate: PortraitDealCandidate): SwagProfile {
  const archetype = candidate.compArchetype ?? '';
  const tendencies = candidate.tendencies;
  const postUpRate = tendencies?.postUpRate ?? 0;
  const crashGlass = tendencies?.crashOffensiveGlassRate ?? 0;
  const usageRate = tendencies?.usageRate ?? 0;
  const threePointRate = tendencies?.threePointRate ?? 0;
  const driveRate = tendencies?.driveRate ?? 0;
  const ruggedBig =
    ['Post Anchor', 'Interior Big', 'Rim Runner', 'Glass Cleaner'].includes(archetype) ||
    postUpRate >= 12 ||
    ((candidate.primaryPosition === 'PF' || candidate.primaryPosition === 'C') && crashGlass >= 18);
  const flashyScorer =
    ['Primary Creator', 'Transition Athlete', 'Floor Spacer', '3-and-D Wing'].includes(archetype) ||
    usageRate >= 24 ||
    threePointRate >= 32 ||
    driveRate >= 24;
  return {
    ruggedBig,
    flashyScorer,
    lottery: candidate.pickRank <= 5,
    isUnicorn: candidate.isUnicorn,
  };
}

function collarWeightsFor(profile: SwagProfile): number[] {
  const weights = [0.34, 0.24, 0.2, 0.22];
  if (profile.ruggedBig) {
    weights[0] = (weights[0] ?? 0) + 0.08;
    weights[1] = (weights[1] ?? 0) + 0.22;
    weights[2] = (weights[2] ?? 0) - 0.1;
    weights[3] = (weights[3] ?? 0) - 0.05;
  }
  if (profile.flashyScorer) {
    weights[0] = (weights[0] ?? 0) + 0.05;
    weights[1] = (weights[1] ?? 0) - 0.05;
    weights[2] = (weights[2] ?? 0) + 0.12;
    weights[3] = (weights[3] ?? 0) + 0.02;
  }
  if (profile.lottery) {
    weights[0] = (weights[0] ?? 0) - 0.05;
    weights[3] = (weights[3] ?? 0) + 0.18;
  }
  return weights.map(clampWeight);
}

function lightingWeightsFor(profile: SwagProfile): number[] {
  const weights = [0.32, 0.2, 0.2, 0.28];
  if (profile.ruggedBig) {
    weights[0] = (weights[0] ?? 0) - 0.04;
    weights[1] = (weights[1] ?? 0) + 0.12;
    weights[2] = (weights[2] ?? 0) + 0.08;
    weights[3] = (weights[3] ?? 0) - 0.06;
  }
  if (profile.flashyScorer) {
    weights[0] = (weights[0] ?? 0) + 0.12;
    weights[1] = (weights[1] ?? 0) - 0.05;
    weights[2] = (weights[2] ?? 0) + 0.08;
    weights[3] = (weights[3] ?? 0) - 0.04;
  }
  if (profile.isUnicorn) {
    weights[0] = (weights[0] ?? 0) + 0.1;
    weights[1] = (weights[1] ?? 0) - 0.12;
    weights[3] = (weights[3] ?? 0) + 0.18;
  }
  return weights.map(clampWeight);
}

function cropWeightsFor(profile: SwagProfile): number[] {
  const weights = [0.28, 0.48, 0.24];
  if (profile.ruggedBig) {
    weights[0] = (weights[0] ?? 0) - 0.04;
    weights[2] = (weights[2] ?? 0) + 0.08;
  }
  if (profile.flashyScorer) {
    weights[0] = (weights[0] ?? 0) + 0.06;
    weights[2] = (weights[2] ?? 0) - 0.04;
  }
  return weights.map(clampWeight);
}

function rollFaceGear(rng: Rng, slot: PortraitDeckSlot): PortraitFaceGear {
  if (!slot.supportsFaceGear || slot.compatibleFaceGear.length === 0) return 'none';
  const chance = slot.tier === 'hero' ? 0.5 : 0.28;
  if (!rng.chance(chance)) return 'none';
  return rng.pick(slot.compatibleFaceGear);
}

export function rollPortraitRecipe(input: {
  readonly seed: string;
  readonly slot: PortraitDeckSlot;
  readonly candidate: PortraitDealCandidate;
}): ProspectPortraitDescriptor['recipe'] {
  const rng = createRng(
    seededRngSeed(input.seed, 'recipe', input.candidate.classYear, input.candidate.prospectId),
  );
  const profile = swagProfileOf(input.candidate);
  const cropVariant = rollWeighted<PortraitCropVariant>(
    rng,
    PORTRAIT_CROP_VARIANTS,
    cropWeightsFor(profile),
  );
  const collarVibe = rollWeighted<PortraitCollarVibe>(
    rng,
    PORTRAIT_COLLAR_VIBES,
    collarWeightsFor(profile),
  );
  const lightingMood = rollWeighted<PortraitLightingMood>(
    rng,
    PORTRAIT_LIGHTING_MOODS,
    lightingWeightsFor(profile),
  );
  return {
    mirror: input.slot.symmetrical && rng.chance(0.38),
    cropVariant,
    collarVibe,
    lightingMood,
    eraFilter: eraFilterForYear(input.candidate.classYear),
    faceGear: rollFaceGear(rng, input.slot),
    rimTintTeamId: input.candidate.draftTeamId ?? null,
  };
}

interface SlotEvaluation {
  readonly slot: PortraitDeckSlot;
  readonly buildRank: number;
  readonly regionRank: number;
  readonly ageRank: number;
  readonly bloodlineRank: number;
  readonly unusedRank: number;
  readonly lastDealYear: number;
  readonly tieBreaker: number;
}

function compareSlotCandidates(left: SlotEvaluation, right: SlotEvaluation): number {
  return (
    left.bloodlineRank - right.bloodlineRank ||
    left.unusedRank - right.unusedRank ||
    left.lastDealYear - right.lastDealYear ||
    left.buildRank - right.buildRank ||
    left.regionRank - right.regionRank ||
    left.ageRank - right.ageRank ||
    left.tieBreaker - right.tieBreaker ||
    (left.slot.portraitId < right.slot.portraitId ? -1 : 1)
  );
}

function canonicalReasons(reasons: ReadonlySet<PortraitFallbackReason>): PortraitFallbackReason[] {
  return PORTRAIT_FALLBACK_REASONS.filter((reason) => reasons.has(reason));
}

function emptyFallbackCounts(): Record<PortraitFallbackReason, number> {
  const counts = {} as Record<PortraitFallbackReason, number>;
  for (const reason of PORTRAIT_FALLBACK_REASONS) counts[reason] = 0;
  return counts;
}

export function dealClassPortraits(input: DealClassPortraitsInput): DealClassPortraitsResult {
  const cooldownYears = input.cooldownYears ?? input.state.cooldownYears;
  if (!Number.isInteger(cooldownYears) || cooldownYears < 20 || cooldownYears > 25) {
    throw new Error(
      `portrait deck cooldownYears must be an integer between 20 and 25 (got ${String(cooldownYears)})`,
    );
  }
  const sortedCandidates = [...input.candidates].sort(
    (left, right) =>
      left.pickRank - right.pickRank ||
      (left.prospectId < right.prospectId ? -1 : left.prospectId > right.prospectId ? 1 : 0),
  );
  const deals = [...input.state.deals];
  const descriptors = new Map<string, ProspectPortraitDescriptor>();
  const everDealt = new Set(deals.map((deal) => deal.portraitId));
  const fallbackCounts = emptyFallbackCounts();
  const fallbackEvents: PortraitFallbackEvent[] = [];
  let heroDeals = 0;
  let bloodlineLookalikeMatches = 0;
  let recycledSlots = 0;
  let buildVibeFallbacks = 0;
  let regionBucketFallbacks = 0;
  let ageLookFallbacks = 0;
  let exhaustionFallbacks = 0;
  let cooldownRelaxedDeals = 0;
  let activeCollisionForcedDeals = 0;

  const tierSlots = (tier: 'standard' | 'hero'): PortraitDeckSlot[] =>
    input.manifest.slots.filter((slot) => slot.tier === tier);

  for (const candidate of sortedCandidates) {
    if (candidate.isUnicorn && candidate.pickRank > 3) {
      throw new Error(
        `portrait deck: unicorn ${candidate.prospectId} must be a top-3 pick (got #${String(candidate.pickRank)})`,
      );
    }
    const tier = candidate.isUnicorn ? 'hero' : 'standard';
    const allTierSlots = tierSlots(tier);
    if (allTierSlots.length === 0) {
      throw new Error(
        `portrait deck: manifest has no ${tier} portrait slots for ${candidate.prospectId}`,
      );
    }
    const buildVibe = buildTagFor(candidate.primaryPosition, candidate.heightInches);
    const ageLook = ageLookForAge(candidate.age);
    const regionBucket = candidate.heritageBucket;
    const buildOrder = BUILD_FALLBACK_ORDER[buildVibe];
    const regionOrder = REGION_BUCKET_FALLBACK_ORDER[regionBucket];
    const ageOrder = AGE_FALLBACK_ORDER[ageLook];
    const seed = seededRngSeed(input.seed, 'portrait', candidate.classYear, candidate.prospectId);
    const sameClassLotteryFamilies = new Set(
      deals
        .filter((deal) => deal.classYear === candidate.classYear && deal.lotteryPick)
        .map((deal) => deal.familyPoolTag),
    );
    const activeDivisionStarterFamilies = new Set(
      deals
        .filter(
          (deal) =>
            deal.division === candidate.division &&
            deal.projectedStarter &&
            isDealActiveAtYear(deal, candidate.classYear),
        )
        .map((deal) => deal.familyPoolTag),
    );
    const priorDealsByPortrait = new Map<string, PortraitDealRecord[]>();
    for (const deal of deals) {
      const list = priorDealsByPortrait.get(deal.portraitId) ?? [];
      list.push(deal);
      priorDealsByPortrait.set(deal.portraitId, list);
    }

    const evaluateSlot = (slot: PortraitDeckSlot): SlotEvaluation => {
      const prior = priorDealsByPortrait.get(slot.portraitId) ?? [];
      const lastDealYear =
        prior.length === 0 ? -1 : Math.max(...prior.map((deal) => deal.classYear));
      return {
        slot,
        buildRank: buildOrder.indexOf(slot.buildVibe),
        regionRank: regionOrder.indexOf(slot.regionBucket),
        ageRank: ageOrder.indexOf(slot.ageLook),
        bloodlineRank:
          candidate.bloodlineParentFamily !== null &&
          slot.familyPoolTag === candidate.bloodlineParentFamily
            ? 0
            : 1,
        unusedRank: prior.length === 0 ? 0 : 1,
        lastDealYear,
        tieBreaker: fnv1a32(`${seed}|${slot.portraitId}`) >>> 0,
      };
    };

    const guardsAllow = (slot: PortraitDeckSlot, enforceLookalikeGuards: boolean): boolean => {
      if (!enforceLookalikeGuards) return true;
      if (candidate.lotteryPick && sameClassLotteryFamilies.has(slot.familyPoolTag)) return false;
      if (candidate.projectedStarter && activeDivisionStarterFamilies.has(slot.familyPoolTag)) {
        return false;
      }
      return true;
    };

    const availableAllow = (
      slot: PortraitDeckSlot,
      options: { readonly enforceActive: boolean; readonly enforceCooldown: boolean },
    ): boolean => {
      const prior = priorDealsByPortrait.get(slot.portraitId) ?? [];
      if (
        options.enforceActive &&
        prior.some((deal) => isDealActiveAtYear(deal, candidate.classYear))
      ) {
        return false;
      }
      if (
        options.enforceCooldown &&
        prior.some((deal) => isDealOnCooldownAtYear(deal, candidate.classYear, cooldownYears))
      ) {
        return false;
      }
      return true;
    };

    const pickBest = (
      predicate: (slot: PortraitDeckSlot) => boolean,
      mode: 'standard' | 'oldest-first',
    ): SlotEvaluation | null => {
      const pool = allTierSlots.filter(predicate).map(evaluateSlot);
      if (pool.length === 0) return null;
      pool.sort((left, right) => {
        if (mode === 'oldest-first') {
          return (
            left.lastDealYear - right.lastDealYear ||
            left.tieBreaker - right.tieBreaker ||
            (left.slot.portraitId < right.slot.portraitId ? -1 : 1)
          );
        }
        return compareSlotCandidates(left, right);
      });
      return pool[0] ?? null;
    };

    let chosen: SlotEvaluation | null = null;
    const reasons = new Set<PortraitFallbackReason>();

    // 1. Exact bucket, all guards and availability respected.
    chosen = pickBest(
      (slot) =>
        slot.buildVibe === buildVibe &&
        slot.ageLook === ageLook &&
        slot.regionBucket === regionBucket &&
        guardsAllow(slot, true) &&
        availableAllow(slot, { enforceActive: true, enforceCooldown: true }),
      'standard',
    );

    // 2. Relax ageLook only.
    if (chosen === null) {
      chosen = pickBest(
        (slot) =>
          slot.buildVibe === buildVibe &&
          slot.regionBucket === regionBucket &&
          slot.ageLook !== ageLook &&
          guardsAllow(slot, true) &&
          availableAllow(slot, { enforceActive: true, enforceCooldown: true }),
        'standard',
      );
      if (chosen !== null) reasons.add('age-look-relaxed');
    }

    // 3. Relax regionBucket (and ageLook if needed).
    if (chosen === null) {
      chosen = pickBest(
        (slot) =>
          slot.buildVibe === buildVibe &&
          (slot.regionBucket !== regionBucket || slot.ageLook !== ageLook) &&
          guardsAllow(slot, true) &&
          availableAllow(slot, { enforceActive: true, enforceCooldown: true }),
        'standard',
      );
      if (chosen !== null) {
        if (chosen.slot.ageLook !== ageLook) reasons.add('age-look-relaxed');
        if (chosen.slot.regionBucket !== regionBucket) reasons.add('region-bucket-relaxed');
      }
    }

    // 4. Relax buildVibe (and age/region if needed).
    if (chosen === null) {
      chosen = pickBest(
        (slot) =>
          slot.buildVibe !== buildVibe &&
          guardsAllow(slot, true) &&
          availableAllow(slot, { enforceActive: true, enforceCooldown: true }),
        'standard',
      );
      if (chosen !== null) {
        if (chosen.slot.ageLook !== ageLook) reasons.add('age-look-relaxed');
        if (chosen.slot.regionBucket !== regionBucket) reasons.add('region-bucket-relaxed');
        reasons.add('build-vibe-relaxed');
      }
    }

    // 5. Relax same-class / same-division lookalike guards, still active-safe and cooled down.
    if (chosen === null) {
      chosen = pickBest(
        (slot) => availableAllow(slot, { enforceActive: true, enforceCooldown: true }),
        'oldest-first',
      );
      if (chosen !== null) {
        if (chosen.slot.buildVibe !== buildVibe) reasons.add('build-vibe-relaxed');
        if (chosen.slot.ageLook !== ageLook) reasons.add('age-look-relaxed');
        if (chosen.slot.regionBucket !== regionBucket) reasons.add('region-bucket-relaxed');
        reasons.add('lookalike-guard-relaxed');
      }
    }

    // 6. Fall back to the oldest non-active ID, relaxing cooldown with a diagnostic.
    if (chosen === null) {
      chosen = pickBest(
        (slot) => availableAllow(slot, { enforceActive: true, enforceCooldown: false }),
        'oldest-first',
      );
      if (chosen !== null) {
        if (chosen.slot.buildVibe !== buildVibe) reasons.add('build-vibe-relaxed');
        if (chosen.slot.ageLook !== ageLook) reasons.add('age-look-relaxed');
        if (chosen.slot.regionBucket !== regionBucket) reasons.add('region-bucket-relaxed');
        reasons.add('cooldown-relaxed');
      }
    }

    // 7. Last resort: reuse the oldest ID in the tier, recording the forced collision.
    if (chosen === null) {
      chosen = pickBest(() => true, 'oldest-first');
      if (chosen !== null) {
        if (chosen.slot.buildVibe !== buildVibe) reasons.add('build-vibe-relaxed');
        if (chosen.slot.ageLook !== ageLook) reasons.add('age-look-relaxed');
        if (chosen.slot.regionBucket !== regionBucket) reasons.add('region-bucket-relaxed');
        reasons.add('cooldown-relaxed');
        reasons.add('active-collision-forced');
      }
    }

    if (chosen === null) {
      throw new Error(
        `portrait deck: no ${tier} slot could be assigned to ${candidate.prospectId} (${String(candidate.classYear)})`,
      );
    }

    const slot = chosen.slot;
    const fallbackReasons = canonicalReasons(reasons);
    const recipe = rollPortraitRecipe({ seed: input.seed, slot, candidate });
    const bloodlinePoolTag =
      candidate.bloodlineParentFamily === null
        ? null
        : `bloodline:${candidate.bloodlineParentFamily}`.slice(0, 64);
    const descriptor: ProspectPortraitDescriptor = {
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
      bloodlinePoolTag,
      source: slot.source,
    };
    descriptors.set(candidate.prospectId, descriptor);
    if (slot.tier === 'hero') heroDeals += 1;
    if (
      candidate.bloodlineParentFamily !== null &&
      slot.familyPoolTag === candidate.bloodlineParentFamily
    ) {
      bloodlineLookalikeMatches += 1;
    }
    if (everDealt.has(slot.portraitId)) recycledSlots += 1;
    everDealt.add(slot.portraitId);
    if (slot.buildVibe !== buildVibe) buildVibeFallbacks += 1;
    if (slot.regionBucket !== regionBucket) regionBucketFallbacks += 1;
    if (slot.ageLook !== ageLook) ageLookFallbacks += 1;
    if (fallbackReasons.length > 0) {
      exhaustionFallbacks += 1;
      fallbackEvents.push({
        prospectId: candidate.prospectId,
        classYear: candidate.classYear,
        portraitId: slot.portraitId,
        reasons: fallbackReasons,
      });
      for (const reason of fallbackReasons) fallbackCounts[reason] += 1;
    }
    if (reasons.has('cooldown-relaxed')) cooldownRelaxedDeals += 1;
    if (reasons.has('active-collision-forced')) activeCollisionForcedDeals += 1;
    const retireAtYear = candidate.classYear + Math.max(1, candidate.retireAge - candidate.age);
    deals.push({
      portraitId: slot.portraitId,
      prospectId: candidate.prospectId,
      classYear: candidate.classYear,
      pickRank: candidate.pickRank,
      lotteryPick: candidate.lotteryPick,
      division: candidate.division,
      projectedStarter: candidate.projectedStarter,
      familyPoolTag: slot.familyPoolTag,
      ageAtDraft: candidate.age,
      retireAge: candidate.retireAge,
      retireAtYear,
      retiredYear: null,
      fallbackReasons,
    });
  }

  return {
    descriptors,
    nextState: portraitDeckStateSchema.parse({ cooldownYears, deals }),
    heroDeals,
    bloodlineLookalikeMatches,
    recycledSlots,
    buildVibeFallbacks,
    regionBucketFallbacks,
    ageLookFallbacks,
    exhaustionFallbacks,
    cooldownRelaxedDeals,
    activeCollisionForcedDeals,
    fallbackCounts,
    fallbackEvents,
  };
}

export function countPortraitDeckTags(manifest: PortraitDeckManifest): {
  readonly standard: number;
  readonly hero: number;
  readonly byBuildVibe: Readonly<Record<PortraitBuildVibe, number>>;
  readonly byAgeLook: Readonly<Record<PortraitAgeLook, number>>;
  readonly byRegionBucket: Readonly<Record<PortraitRegionBucket, number>>;
  readonly byStyleTag: Readonly<Record<PortraitStyleTag, number>>;
  readonly bySourceKind: Readonly<Record<PortraitSourceKind, number>>;
  readonly symmetricalSlots: number;
  readonly supportsFaceGearSlots: number;
  readonly compatibleFaceGearSlots: number;
  readonly familyPoolTags: number;
} {
  const byBuildVibe: Record<PortraitBuildVibe, number> = { guard: 0, wing: 0, big: 0 };
  const byAgeLook: Record<PortraitAgeLook, number> = { rookie: 0, prime: 0, vet: 0 };
  const byRegionBucket = Object.fromEntries(
    PORTRAIT_REGION_BUCKETS.map((bucket) => [bucket, 0]),
  ) as Record<PortraitRegionBucket, number>;
  const byStyleTag = Object.fromEntries(PORTRAIT_STYLE_TAGS.map((tag) => [tag, 0])) as Record<
    PortraitStyleTag,
    number
  >;
  const bySourceKind: Record<PortraitSourceKind, number> = {
    deck: 0,
    'local-upload': 0,
    'one-time-ai': 0,
    'external-pack-ref': 0,
  };
  let standard = 0;
  let hero = 0;
  let symmetricalSlots = 0;
  let supportsFaceGearSlots = 0;
  let compatibleFaceGearSlots = 0;
  const familyTags = new Set<string>();
  for (const slot of manifest.slots) {
    if (slot.tier === 'hero') hero += 1;
    else standard += 1;
    byBuildVibe[slot.buildVibe] += 1;
    byAgeLook[slot.ageLook] += 1;
    byRegionBucket[slot.regionBucket] += 1;
    if (slot.styleTag !== null) byStyleTag[slot.styleTag] += 1;
    bySourceKind[slot.source.kind] += 1;
    if (slot.symmetrical) symmetricalSlots += 1;
    if (slot.supportsFaceGear) supportsFaceGearSlots += 1;
    if (slot.compatibleFaceGear.length > 0) compatibleFaceGearSlots += 1;
    familyTags.add(slot.familyPoolTag);
  }
  return {
    standard,
    hero,
    byBuildVibe,
    byAgeLook,
    byRegionBucket,
    byStyleTag,
    bySourceKind,
    symmetricalSlots,
    supportsFaceGearSlots,
    compatibleFaceGearSlots,
    familyPoolTags: familyTags.size,
  };
}

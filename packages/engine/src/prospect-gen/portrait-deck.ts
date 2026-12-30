import {
  PORTRAIT_COLLAR_VIBES,
  PORTRAIT_CROP_VARIANTS,
  PORTRAIT_HERITAGE_BUCKETS,
  PORTRAIT_LIGHTING_MOODS,
  fnv1a32,
  type PortraitAgeLook,
  type PortraitBuildTag,
  type PortraitCollarVibe,
  type PortraitCropVariant,
  type PortraitDeckManifest,
  type PortraitDeckSlot,
  type PortraitGearTag,
  type PortraitHeritageBucket,
  type PortraitLightingMood,
  type Position,
  type ProspectPortraitDescriptor,
} from '@hoop-rush/data-contracts';
import type { Rng } from '../sim/rng.ts';
import { createRng } from '../sim/rng.ts';
import { ageLookForAge, buildTagFor, eraFilterForYear, seededRngSeed } from './util.ts';

export const HERITAGE_FALLBACK_ORDER: Readonly<
  Record<PortraitHeritageBucket, readonly PortraitHeritageBucket[]>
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

const AGE_FALLBACK_ORDER: Readonly<Record<PortraitAgeLook, readonly PortraitAgeLook[]>> = {
  rookie: ['rookie', 'prime', 'vet'],
  prime: ['prime', 'rookie', 'vet'],
  vet: ['vet', 'prime', 'rookie'],
};

const BUILD_FALLBACK_ORDER: Readonly<Record<PortraitBuildTag, readonly PortraitBuildTag[]>> = {
  guard: ['guard', 'wing', 'big'],
  wing: ['wing', 'guard', 'big'],
  big: ['big', 'wing', 'guard'],
};

export interface PortraitDealRecord {
  readonly portraitId: string;
  readonly prospectId: string;
  readonly classYear: number;
  readonly pickRank: number;
  readonly lotteryPick: boolean;
  readonly division: string;
  readonly projectedStarter: boolean;
  readonly lookFamily: string;
  readonly ageAtDraft: number;
  readonly retireAge: number;
  readonly retireAtYear: number;
  readonly retiredYear: number | null;
}

export function lotteryPickCountFor(classSize: number): number {
  return Math.min(14, Math.max(3, Math.ceil(classSize * 0.25)));
}

export interface PortraitDeckState {
  readonly cooldownYears: number;
  readonly deals: readonly PortraitDealRecord[];
}

export function createPortraitDeckState(cooldownYears = 22): PortraitDeckState {
  return { cooldownYears, deals: [] };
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

export interface PortraitDealCandidate {
  readonly prospectId: string;
  readonly pickRank: number;
  readonly classYear: number;
  readonly lotteryPick: boolean;
  readonly age: number;
  readonly primaryPosition: Position;
  readonly heightInches: number;
  readonly heritageBucket: PortraitHeritageBucket;
  readonly isUnicorn: boolean;
  readonly division: string;
  readonly projectedStarter: boolean;
  readonly retireAge: number;
  readonly bloodlineParentFamily: string | null;
}

export interface DealClassPortraitsInput {
  readonly seed: string;
  readonly manifest: PortraitDeckManifest;
  readonly state: PortraitDeckState;
  readonly candidates: readonly PortraitDealCandidate[];
  readonly cooldownYears?: number;
}

export interface DealClassPortraitsResult {
  readonly descriptors: ReadonlyMap<string, ProspectPortraitDescriptor>;
  readonly nextState: PortraitDeckState;
  readonly heroDeals: number;
  readonly bloodlineLookalikeMatches: number;
  readonly recycledSlots: number;
  readonly buildFallbacks: number;
  readonly heritageFallbacks: number;
  readonly ageFallbacks: number;
}

function rollWeighted<T>(rng: Rng, items: readonly T[], weights: readonly number[]): T {
  return rng.weightedPick(items, weights);
}

function rollGear(rng: Rng, slot: PortraitDeckSlot, isHero: boolean): PortraitGearTag | null {
  if (slot.compatibleGear.length === 0) return null;
  const chance = isHero ? 0.55 : 0.32;
  if (!rng.chance(chance)) return null;
  return rng.pick(slot.compatibleGear);
}

export function rollPortraitRecipe(input: {
  readonly seed: string;
  readonly slot: PortraitDeckSlot;
  readonly candidate: PortraitDealCandidate;
}): ProspectPortraitDescriptor['recipe'] {
  const rng = createRng(
    seededRngSeed(input.seed, 'recipe', input.candidate.classYear, input.candidate.prospectId),
  );
  const cropVariant = rollWeighted<PortraitCropVariant>(
    rng,
    PORTRAIT_CROP_VARIANTS,
    [0.3, 0.45, 0.25],
  );
  const collarVibe = rollWeighted<PortraitCollarVibe>(
    rng,
    PORTRAIT_COLLAR_VIBES,
    [0.3, 0.25, 0.25, 0.2],
  );
  const lightingMood = rollWeighted<PortraitLightingMood>(
    rng,
    PORTRAIT_LIGHTING_MOODS,
    [0.45, 0.2, 0.2, 0.15],
  );
  const isHero = input.slot.tier === 'hero';
  return {
    mirror: rng.chance(0.35),
    cropVariant,
    collarVibe,
    lightingMood,
    eraFilter: eraFilterForYear(input.candidate.classYear),
    gear: rollGear(rng, input.slot, isHero),
    agingPairId: input.slot.agingPairId,
  };
}

interface SlotCandidate {
  readonly slot: PortraitDeckSlot;
  readonly buildRank: number;
  readonly heritageRank: number;
  readonly ageRank: number;
  readonly bloodlineRank: number;
  readonly unusedRank: number;
  readonly tieBreaker: number;
}

function compareSlotCandidates(left: SlotCandidate, right: SlotCandidate): number {
  return (
    left.buildRank - right.buildRank ||
    left.heritageRank - right.heritageRank ||
    left.ageRank - right.ageRank ||
    left.bloodlineRank - right.bloodlineRank ||
    left.unusedRank - right.unusedRank ||
    left.tieBreaker - right.tieBreaker ||
    (left.slot.portraitId < right.slot.portraitId ? -1 : 1)
  );
}

export function dealClassPortraits(input: DealClassPortraitsInput): DealClassPortraitsResult {
  const cooldownYears = input.cooldownYears ?? input.state.cooldownYears;
  if (input.cooldownYears !== undefined) {
    if (!Number.isInteger(cooldownYears) || cooldownYears < 20 || cooldownYears > 25) {
      throw new Error(
        `portrait deck cooldownYears must be an integer between 20 and 25 (got ${String(cooldownYears)})`,
      );
    }
  }
  const sortedCandidates = [...input.candidates].sort(
    (left, right) =>
      left.pickRank - right.pickRank ||
      (left.prospectId < right.prospectId ? -1 : left.prospectId > right.prospectId ? 1 : 0),
  );
  const deals = [...input.state.deals];
  const descriptors = new Map<string, ProspectPortraitDescriptor>();
  const everDealt = new Set(deals.map((deal) => deal.portraitId));
  let heroDeals = 0;
  let bloodlineLookalikeMatches = 0;
  let recycledSlots = 0;
  let buildFallbacks = 0;
  let heritageFallbacks = 0;
  let ageFallbacks = 0;

  for (const candidate of sortedCandidates) {
    if (candidate.isUnicorn && candidate.pickRank > 3) {
      throw new Error(
        `portrait deck: unicorn ${candidate.prospectId} must be a top-3 pick (got #${String(candidate.pickRank)})`,
      );
    }
    const tier = candidate.isUnicorn ? 'hero' : 'standard';
    const build = buildTagFor(candidate.primaryPosition, candidate.heightInches);
    const ageLook = ageLookForAge(candidate.age);
    const buildOrder = BUILD_FALLBACK_ORDER[build];
    const heritageOrder = HERITAGE_FALLBACK_ORDER[candidate.heritageBucket];
    const ageOrder = AGE_FALLBACK_ORDER[ageLook];
    const seed = seededRngSeed(input.seed, 'portrait', candidate.classYear, candidate.prospectId);
    const sameClassLotteryFamilies = new Set(
      deals
        .filter((deal) => deal.classYear === candidate.classYear && deal.lotteryPick)
        .map((deal) => deal.lookFamily),
    );
    const activeDivisionStarterFamilies = new Set(
      deals
        .filter(
          (deal) =>
            deal.division === candidate.division &&
            deal.projectedStarter &&
            isDealActiveAtYear(deal, candidate.classYear),
        )
        .map((deal) => deal.lookFamily),
    );

    const slotCandidates: SlotCandidate[] = [];
    for (const slot of input.manifest.slots) {
      if (slot.tier !== tier) continue;
      const buildRank = buildOrder.indexOf(slot.build);
      if (buildRank < 0) continue;
      const heritageRank = heritageOrder.indexOf(slot.heritage);
      if (heritageRank < 0) continue;
      const ageRank = ageOrder.indexOf(slot.ageLook);
      if (ageRank < 0) continue;
      if (candidate.lotteryPick && sameClassLotteryFamilies.has(slot.lookFamily)) continue;
      if (candidate.projectedStarter && activeDivisionStarterFamilies.has(slot.lookFamily)) {
        continue;
      }
      const priorDeals = deals.filter((deal) => deal.portraitId === slot.portraitId);
      if (priorDeals.some((deal) => isDealActiveAtYear(deal, candidate.classYear))) continue;
      if (
        priorDeals.some((deal) => isDealOnCooldownAtYear(deal, candidate.classYear, cooldownYears))
      ) {
        continue;
      }
      const bloodlineRank =
        candidate.bloodlineParentFamily !== null &&
        slot.lookFamily === candidate.bloodlineParentFamily
          ? 0
          : 1;
      const unusedRank = everDealt.has(slot.portraitId) ? 1 : 0;
      const tieBreaker = fnv1a32(`${seed}|${slot.portraitId}`) >>> 0;
      slotCandidates.push({
        slot,
        buildRank,
        heritageRank,
        ageRank,
        bloodlineRank,
        unusedRank,
        tieBreaker,
      });
    }
    slotCandidates.sort(compareSlotCandidates);
    const chosen = slotCandidates[0];
    if (chosen === undefined) {
      throw new Error(
        `portrait deck exhausted: no available ${tier} ${build}/${ageLook}/${candidate.heritageBucket} slot for ${candidate.prospectId} (${String(candidate.classYear)})`,
      );
    }
    const slot = chosen.slot;
    if (slot.build !== build) buildFallbacks += 1;
    if (slot.heritage !== candidate.heritageBucket) heritageFallbacks += 1;
    if (slot.ageLook !== ageLook) ageFallbacks += 1;
    const recipe = rollPortraitRecipe({ seed: input.seed, slot, candidate });
    const bloodlinePoolTag =
      candidate.bloodlineParentFamily === null
        ? null
        : `bloodline:${candidate.bloodlineParentFamily}`.slice(0, 64);
    const descriptor: ProspectPortraitDescriptor = {
      portraitId: slot.portraitId,
      tier: slot.tier,
      build: slot.build,
      ageLook: slot.ageLook,
      heritage: slot.heritage,
      lookFamily: slot.lookFamily,
      recipe,
      bloodlinePoolTag,
    };
    descriptors.set(candidate.prospectId, descriptor);
    if (slot.tier === 'hero') heroDeals += 1;
    if (
      candidate.bloodlineParentFamily !== null &&
      slot.lookFamily === candidate.bloodlineParentFamily
    ) {
      bloodlineLookalikeMatches += 1;
    }
    if (everDealt.has(slot.portraitId)) recycledSlots += 1;
    everDealt.add(slot.portraitId);
    const retireAtYear = candidate.classYear + Math.max(1, candidate.retireAge - candidate.age);
    deals.push({
      portraitId: slot.portraitId,
      prospectId: candidate.prospectId,
      classYear: candidate.classYear,
      pickRank: candidate.pickRank,
      lotteryPick: candidate.lotteryPick,
      division: candidate.division,
      projectedStarter: candidate.projectedStarter,
      lookFamily: slot.lookFamily,
      ageAtDraft: candidate.age,
      retireAge: candidate.retireAge,
      retireAtYear,
      retiredYear: null,
    });
  }

  return {
    descriptors,
    nextState: { cooldownYears, deals },
    heroDeals,
    bloodlineLookalikeMatches,
    recycledSlots,
    buildFallbacks,
    heritageFallbacks,
    ageFallbacks,
  };
}

export function countPortraitDeckTags(manifest: PortraitDeckManifest): {
  readonly standard: number;
  readonly hero: number;
  readonly byBuild: Readonly<Record<PortraitBuildTag, number>>;
  readonly byAgeLook: Readonly<Record<PortraitAgeLook, number>>;
  readonly byHeritage: Readonly<Record<PortraitHeritageBucket, number>>;
  readonly gearSlots: number;
  readonly agingPairs: number;
} {
  const byBuild: Record<PortraitBuildTag, number> = { guard: 0, wing: 0, big: 0 };
  const byAgeLook: Record<PortraitAgeLook, number> = { rookie: 0, prime: 0, vet: 0 };
  const byHeritage = Object.fromEntries(
    PORTRAIT_HERITAGE_BUCKETS.map((bucket) => [bucket, 0]),
  ) as Record<PortraitHeritageBucket, number>;
  let standard = 0;
  let hero = 0;
  let gearSlots = 0;
  const pairIds = new Set<string>();
  for (const slot of manifest.slots) {
    if (slot.tier === 'hero') hero += 1;
    else standard += 1;
    byBuild[slot.build] += 1;
    byAgeLook[slot.ageLook] += 1;
    byHeritage[slot.heritage] += 1;
    if (slot.compatibleGear.length > 0) gearSlots += 1;
    if (slot.agingPairId !== null) pairIds.add(slot.agingPairId);
  }
  return {
    standard,
    hero,
    byBuild,
    byAgeLook,
    byHeritage,
    gearSlots,
    agingPairs: pairIds.size,
  };
}

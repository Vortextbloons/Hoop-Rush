import {
  PROSPECT_PORTRAIT_DECK_VERSION,
  PROSPECT_PORTRAIT_STYLE_SPEC,
  PORTRAIT_AGE_LOOKS,
  PORTRAIT_BUILD_TAGS,
  PORTRAIT_HERITAGE_BUCKETS,
  fnv1a32,
  portraitDeckManifestSchema,
  type PortraitAgeLook,
  type PortraitBuildTag,
  type PortraitDeckManifest,
  type PortraitDeckSlot,
  type PortraitGearTag,
  type PortraitHeritageBucket,
} from '@hoop-rush/data-contracts';

export const MOCK_STANDARD_PORTRAIT_COUNTS: Readonly<Record<PortraitHeritageBucket, number>> = {
  'north-american': 145,
  african: 41,
  european: 34,
  latino: 35,
  mediterranean: 31,
  'east-asian': 8,
  'pacific-islander': 6,
};

export const MOCK_HERO_PORTRAITS_PER_HERITAGE = 4;

const HERITAGE_SLUGS: Readonly<Record<PortraitHeritageBucket, string>> = {
  'north-american': 'na',
  african: 'af',
  european: 'eu',
  mediterranean: 'med',
  latino: 'lat',
  'east-asian': 'ea',
  'pacific-islander': 'pi',
};

const BUILD_SLUGS: Readonly<Record<PortraitBuildTag, string>> = {
  guard: 'g',
  wing: 'w',
  big: 'b',
};

function buildSplit(total: number): Record<PortraitBuildTag, number> {
  const guard = Math.round(total * 0.39);
  const wing = Math.round(total * 0.27);
  return { guard, wing, big: total - guard - wing };
}

function ageSplit(total: number): Record<PortraitAgeLook, number> {
  if (total <= 2) return { rookie: Math.max(0, total), prime: 0, vet: 0 };
  const rookie = Math.max(1, Math.min(total, Math.round(total * 0.78)));
  const remaining = total - rookie;
  const prime = remaining > 0 ? Math.max(1, Math.round(total * 0.18)) : 0;
  const clampedPrime = Math.min(remaining, prime);
  return { rookie, prime: clampedPrime, vet: remaining - clampedPrime };
}

function interleaveAges(counts: Record<PortraitAgeLook, number>): PortraitAgeLook[] {
  const queue: Array<[PortraitAgeLook, number]> = PORTRAIT_AGE_LOOKS.map((ageLook) => [
    ageLook,
    counts[ageLook],
  ]);
  const total = counts.rookie + counts.prime + counts.vet;
  const result: PortraitAgeLook[] = [];
  while (result.length < total) {
    let progressed = false;
    for (const entry of queue) {
      if (entry[1] > 0) {
        result.push(entry[0]);
        entry[1] -= 1;
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  return result;
}

function standardCompatibleGear(portraitId: string, build: PortraitBuildTag): PortraitGearTag[] {
  const hash = fnv1a32(`mock-gear:${portraitId}`);
  const headbandRoll = hash % 100;
  const gogglesRoll = Math.floor(hash / 100) % 100;
  const maskRoll = Math.floor(hash / 10000) % 100;
  const maskChance = build === 'guard' ? 5 : build === 'wing' ? 9 : 13;
  const gear: PortraitGearTag[] = [];
  if (headbandRoll < 38) gear.push('headband');
  if (gogglesRoll < 12) gear.push('goggles');
  if (maskRoll < maskChance) gear.push('mask');
  return gear;
}

interface DraftSlot {
  readonly portraitId: string;
  readonly tier: 'standard' | 'hero';
  readonly build: PortraitBuildTag;
  readonly ageLook: PortraitAgeLook;
  readonly heritage: PortraitHeritageBucket;
  readonly lookFamily: string;
  readonly compatibleGear: readonly PortraitGearTag[];
  readonly heroPairSeed: string | null;
}

export function createMockPortraitDeckManifest(): PortraitDeckManifest {
  const draftSlots: DraftSlot[] = [];
  let standardCounter = 0;

  for (const heritage of PORTRAIT_HERITAGE_BUCKETS) {
    const heritageTotal = MOCK_STANDARD_PORTRAIT_COUNTS[heritage];
    const buildCounts = buildSplit(heritageTotal);
    for (const build of PORTRAIT_BUILD_TAGS) {
      const count = buildCounts[build];
      const ages = interleaveAges(ageSplit(count));
      for (let index = 0; index < count; index += 1) {
        standardCounter += 1;
        const portraitId = `pp-std-${String(standardCounter).padStart(3, '0')}`;
        const ageLook = ages[index] ?? 'rookie';
        const familyIndex = Math.floor(index / 3) + 1;
        const lookFamily = `${HERITAGE_SLUGS[heritage]}-${BUILD_SLUGS[build]}-${String(familyIndex).padStart(2, '0')}`;
        draftSlots.push({
          portraitId,
          tier: 'standard',
          build,
          ageLook,
          heritage,
          lookFamily,
          compatibleGear: standardCompatibleGear(portraitId, build),
          heroPairSeed: null,
        });
      }
    }
  }

  let heroCounter = 0;
  for (const [heritageIndex, heritage] of PORTRAIT_HERITAGE_BUCKETS.entries()) {
    for (const build of PORTRAIT_BUILD_TAGS) {
      heroCounter += 1;
      const portraitId = `pp-hero-${String(heroCounter).padStart(3, '0')}`;
      const lookFamily = `hero-${HERITAGE_SLUGS[heritage]}-${BUILD_SLUGS[build]}-01`;
      draftSlots.push({
        portraitId,
        tier: 'hero',
        build,
        ageLook: 'rookie',
        heritage,
        lookFamily,
        compatibleGear: ['headband', 'goggles', 'mask'],
        heroPairSeed: null,
      });
    }
    heroCounter += 1;
    const extraBuild = PORTRAIT_BUILD_TAGS[heritageIndex % PORTRAIT_BUILD_TAGS.length] ?? 'big';
    const extraAge: PortraitAgeLook = heritageIndex % 2 === 0 ? 'prime' : 'vet';
    const portraitId = `pp-hero-${String(heroCounter).padStart(3, '0')}`;
    draftSlots.push({
      portraitId,
      tier: 'hero',
      build: extraBuild,
      ageLook: extraAge,
      heritage,
      lookFamily: `hero-${HERITAGE_SLUGS[heritage]}-${BUILD_SLUGS[extraBuild]}-02`,
      compatibleGear: ['headband', 'goggles', 'mask'],
      heroPairSeed: null,
    });
  }

  const ageLooksByFamily = new Map<string, Set<PortraitAgeLook>>();
  for (const slot of draftSlots) {
    if (slot.tier !== 'standard') continue;
    const set = ageLooksByFamily.get(slot.lookFamily) ?? new Set<PortraitAgeLook>();
    set.add(slot.ageLook);
    ageLooksByFamily.set(slot.lookFamily, set);
  }

  const slots: PortraitDeckSlot[] = draftSlots.map((slot) => {
    const hasAgingPair =
      slot.tier === 'standard' && (ageLooksByFamily.get(slot.lookFamily)?.size ?? 0) >= 2;
    return {
      portraitId: slot.portraitId,
      tier: slot.tier,
      build: slot.build,
      ageLook: slot.ageLook,
      heritage: slot.heritage,
      lookFamily: slot.lookFamily,
      compatibleGear: [...slot.compatibleGear],
      agingPairId: hasAgingPair ? `pair-${slot.lookFamily}` : null,
    };
  });

  return portraitDeckManifestSchema.parse({
    schemaVersion: 1,
    manifestVersion: PROSPECT_PORTRAIT_DECK_VERSION,
    styleSpec: PROSPECT_PORTRAIT_STYLE_SPEC,
    standardCount: standardCounter,
    heroCount: heroCounter,
    slots,
  });
}

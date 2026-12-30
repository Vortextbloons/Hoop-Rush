import {
  PORTRAIT_AGE_LOOKS,
  PORTRAIT_BUILD_VIBES,
  PORTRAIT_OVERLAY_FACE_GEAR_TAGS,
  PORTRAIT_REGION_BUCKETS,
  PORTRAIT_STYLE_TAGS,
  PROSPECT_PORTRAIT_DECK_SCHEMA_VERSION,
  PROSPECT_PORTRAIT_DECK_VERSION,
  PROSPECT_PORTRAIT_HERO_FRAMING_SPEC,
  PROSPECT_PORTRAIT_STYLE_SPEC,
  fnv1a32,
  portraitDeckManifestSchema,
  type PortraitAgeLook,
  type PortraitBuildVibe,
  type PortraitDeckManifest,
  type PortraitDeckSlot,
  type PortraitRegionBucket,
  type PortraitStyleTag,
} from '@hoop-rush/data-contracts';

export const MOCK_PORTRAIT_DECK_ID = 'mock-portrait-deck-v2';

export const MOCK_STANDARD_PORTRAIT_COUNTS: Readonly<Record<PortraitRegionBucket, number>> = {
  'north-american': 145,
  african: 41,
  european: 34,
  latino: 35,
  mediterranean: 31,
  'east-asian': 8,
  'pacific-islander': 6,
};

export const MOCK_HERO_PORTRAITS_PER_REGION = 4;
export const MOCK_HERO_PORTRAITS_PER_HERITAGE = MOCK_HERO_PORTRAITS_PER_REGION;

const REGION_SLUGS: Readonly<Record<PortraitRegionBucket, string>> = {
  'north-american': 'na',
  african: 'af',
  european: 'eu',
  mediterranean: 'med',
  latino: 'lat',
  'east-asian': 'ea',
  'pacific-islander': 'pi',
};

const BUILD_SLUGS: Readonly<Record<PortraitBuildVibe, string>> = {
  guard: 'g',
  wing: 'w',
  big: 'b',
};

function buildSplit(total: number): Record<PortraitBuildVibe, number> {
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

function styleTagFor(portraitId: string): PortraitStyleTag {
  const index = fnv1a32(`mock-style:${portraitId}`) % PORTRAIT_STYLE_TAGS.length;
  return PORTRAIT_STYLE_TAGS[index] ?? 'short-fade';
}

function symmetricalFor(portraitId: string, tier: 'standard' | 'hero'): boolean {
  if (tier === 'hero') return true;
  return fnv1a32(`mock-sym:${portraitId}`) % 100 < 62;
}

interface DraftSlot {
  readonly portraitId: string;
  readonly tier: 'standard' | 'hero';
  readonly buildVibe: PortraitBuildVibe;
  readonly ageLook: PortraitAgeLook;
  readonly regionBucket: PortraitRegionBucket;
  readonly familyPoolTag: string;
}

export function createMockPortraitDeckManifest(): PortraitDeckManifest {
  const draftSlots: DraftSlot[] = [];
  let standardCounter = 0;

  for (const regionBucket of PORTRAIT_REGION_BUCKETS) {
    const regionTotal = MOCK_STANDARD_PORTRAIT_COUNTS[regionBucket];
    const buildCounts = buildSplit(regionTotal);
    for (const buildVibe of PORTRAIT_BUILD_VIBES) {
      const count = buildCounts[buildVibe];
      const ages = interleaveAges(ageSplit(count));
      for (let index = 0; index < count; index += 1) {
        standardCounter += 1;
        const portraitId = `pp-std-${String(standardCounter).padStart(3, '0')}`;
        const ageLook = ages[index] ?? 'rookie';
        const familyIndex = Math.floor(index / 3) + 1;
        draftSlots.push({
          portraitId,
          tier: 'standard',
          buildVibe,
          ageLook,
          regionBucket,
          familyPoolTag: `${REGION_SLUGS[regionBucket]}-${BUILD_SLUGS[buildVibe]}-${String(familyIndex).padStart(2, '0')}`,
        });
      }
    }
  }

  let heroCounter = 0;
  for (const [regionIndex, regionBucket] of PORTRAIT_REGION_BUCKETS.entries()) {
    for (const buildVibe of PORTRAIT_BUILD_VIBES) {
      heroCounter += 1;
      const portraitId = `pp-hero-${String(heroCounter).padStart(3, '0')}`;
      draftSlots.push({
        portraitId,
        tier: 'hero',
        buildVibe,
        ageLook: 'rookie',
        regionBucket,
        familyPoolTag: `hero-${REGION_SLUGS[regionBucket]}-${BUILD_SLUGS[buildVibe]}-01`,
      });
    }
    heroCounter += 1;
    const extraBuild = PORTRAIT_BUILD_VIBES[regionIndex % PORTRAIT_BUILD_VIBES.length] ?? 'big';
    const extraAge: PortraitAgeLook = regionIndex % 2 === 0 ? 'prime' : 'vet';
    const portraitId = `pp-hero-${String(heroCounter).padStart(3, '0')}`;
    draftSlots.push({
      portraitId,
      tier: 'hero',
      buildVibe: extraBuild,
      ageLook: extraAge,
      regionBucket,
      familyPoolTag: `hero-${REGION_SLUGS[regionBucket]}-${BUILD_SLUGS[extraBuild]}-02`,
    });
  }

  const source = { kind: 'deck', deckId: MOCK_PORTRAIT_DECK_ID } as const;
  const slots: PortraitDeckSlot[] = draftSlots.map((slot) => ({
    portraitId: slot.portraitId,
    tier: slot.tier,
    buildVibe: slot.buildVibe,
    ageLook: slot.ageLook,
    regionBucket: slot.regionBucket,
    symmetrical: symmetricalFor(slot.portraitId, slot.tier),
    supportsFaceGear: slot.tier === 'hero',
    styleTag: styleTagFor(slot.portraitId),
    familyPoolTag: slot.familyPoolTag,
    compatibleFaceGear: slot.tier === 'hero' ? [...PORTRAIT_OVERLAY_FACE_GEAR_TAGS] : [],
    source,
  }));

  return portraitDeckManifestSchema.parse({
    schemaVersion: PROSPECT_PORTRAIT_DECK_SCHEMA_VERSION,
    manifestVersion: PROSPECT_PORTRAIT_DECK_VERSION,
    styleSpec: PROSPECT_PORTRAIT_STYLE_SPEC,
    heroFramingSpec: PROSPECT_PORTRAIT_HERO_FRAMING_SPEC,
    standardCount: standardCounter,
    heroCount: heroCounter,
    slots,
  });
}

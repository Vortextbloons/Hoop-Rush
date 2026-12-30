import { describe, expect, test } from 'bun:test';
import {
  PORTRAIT_AGE_LOOKS,
  PORTRAIT_BUILD_VIBES,
  PORTRAIT_FACE_GEAR_TAGS,
  PORTRAIT_OVERLAY_FACE_GEAR_TAGS,
  PORTRAIT_REGION_BUCKETS,
  PORTRAIT_STYLE_TAGS,
  PROSPECT_PORTRAIT_DECK_VERSION,
  PROSPECT_PORTRAIT_HERO_FRAMING_SPEC,
  PROSPECT_PORTRAIT_STYLE_SPEC,
  portraitDeckManifestSchema,
  portraitDeckSlotSchema,
  portraitSourceSchema,
  prospectPortraitDescriptorSchema,
  type PortraitDeckManifest,
  type PortraitDeckSlot,
  type PortraitRegionBucket,
} from '@hoop-rush/data-contracts';
import {
  buildPortraitGenerationBlueprint,
  countPortraitDeckTags,
  createMockPortraitDeckManifest,
  createPortraitDeckState,
  dealClassPortraits,
  fillPortraitPromptTemplate,
  retirePortraitDealsBeforeYear,
  rollPortraitRecipe,
  simulateProspectDynasty,
  type PortraitDealCandidate,
} from './index.ts';

function slot(overrides: Partial<PortraitDeckSlot> & { portraitId: string }): PortraitDeckSlot {
  const tier =
    overrides.tier ?? (overrides.portraitId.startsWith('pp-hero-') ? 'hero' : 'standard');
  return {
    portraitId: overrides.portraitId,
    tier,
    buildVibe: overrides.buildVibe ?? 'wing',
    ageLook: overrides.ageLook ?? 'rookie',
    regionBucket: overrides.regionBucket ?? 'north-american',
    symmetrical: overrides.symmetrical ?? true,
    supportsFaceGear: overrides.supportsFaceGear ?? tier === 'hero',
    styleTag: overrides.styleTag === undefined ? 'short-fade' : overrides.styleTag,
    familyPoolTag: overrides.familyPoolTag ?? 'fam-a',
    compatibleFaceGear:
      overrides.compatibleFaceGear === undefined
        ? tier === 'hero'
          ? [...PORTRAIT_OVERLAY_FACE_GEAR_TAGS]
          : []
        : overrides.compatibleFaceGear,
    source: overrides.source ?? { kind: 'deck', deckId: 'test-deck' },
  };
}

function manifestOf(slots: PortraitDeckSlot[]): PortraitDeckManifest {
  const standardCount = slots.filter((entry) => entry.tier === 'standard').length;
  const heroCount = slots.filter((entry) => entry.tier === 'hero').length;
  return portraitDeckManifestSchema.parse({
    schemaVersion: 2,
    manifestVersion: PROSPECT_PORTRAIT_DECK_VERSION,
    styleSpec: PROSPECT_PORTRAIT_STYLE_SPEC,
    heroFramingSpec: PROSPECT_PORTRAIT_HERO_FRAMING_SPEC,
    standardCount,
    heroCount,
    slots,
  });
}

function candidate(
  overrides: Partial<PortraitDealCandidate> & { prospectId: string },
): PortraitDealCandidate {
  return {
    prospectId: overrides.prospectId,
    pickRank: overrides.pickRank ?? 10,
    classYear: overrides.classYear ?? 2027,
    lotteryPick: overrides.lotteryPick ?? false,
    age: overrides.age ?? 19,
    primaryPosition: overrides.primaryPosition ?? 'SF',
    heightInches: overrides.heightInches ?? 79,
    heritageBucket: overrides.heritageBucket ?? 'north-american',
    isUnicorn: overrides.isUnicorn ?? false,
    division: overrides.division ?? 'div-0',
    projectedStarter: overrides.projectedStarter ?? false,
    retireAge: overrides.retireAge ?? 35,
    bloodlineParentFamily: overrides.bloodlineParentFamily ?? null,
    ...(overrides.compArchetype === undefined ? {} : { compArchetype: overrides.compArchetype }),
    ...(overrides.tendencies === undefined ? {} : { tendencies: overrides.tendencies }),
    ...(overrides.draftTeamId === undefined ? {} : { draftTeamId: overrides.draftTeamId }),
  };
}

describe('mock portrait deck manifest v2', () => {
  const manifest = createMockPortraitDeckManifest();

  test('is schema-valid, deterministic, metadata-only, and has 300 base + 28 hero slots', () => {
    expect(portraitDeckManifestSchema.safeParse(manifest).success).toBe(true);
    expect(manifest.schemaVersion).toBe(2);
    expect(manifest.manifestVersion).toBe(PROSPECT_PORTRAIT_DECK_VERSION);
    expect(manifest.standardCount).toBe(300);
    expect(manifest.heroCount).toBe(28);
    expect(manifest.styleSpec).toBe(PROSPECT_PORTRAIT_STYLE_SPEC);
    expect(manifest.heroFramingSpec).toBe(PROSPECT_PORTRAIT_HERO_FRAMING_SPEC);
    expect(manifest.slots.length).toBe(328);
    expect(new Set(manifest.slots.map((entry) => entry.portraitId)).size).toBe(328);
    expect(manifest).toEqual(createMockPortraitDeckManifest());
    for (const entry of manifest.slots) {
      expect(entry.portraitId.startsWith(entry.tier === 'hero' ? 'pp-hero-' : 'pp-std-')).toBe(
        true,
      );
      expect(PORTRAIT_BUILD_VIBES.includes(entry.buildVibe)).toBe(true);
      expect(PORTRAIT_AGE_LOOKS.includes(entry.ageLook)).toBe(true);
      expect(PORTRAIT_REGION_BUCKETS.includes(entry.regionBucket)).toBe(true);
      expect(entry.styleTag).not.toBeNull();
      expect(PORTRAIT_STYLE_TAGS.includes(entry.styleTag ?? 'short-fade')).toBe(true);
      expect(entry.source).toEqual({ kind: 'deck', deckId: 'mock-portrait-deck-v2' });
      expect('agingPairId' in entry).toBe(false);
    }
  });

  test('tag blueprint covers every region/build combo, hero gear shelf, and mirror-safe slots', () => {
    const counts = countPortraitDeckTags(manifest);
    expect(counts.standard).toBe(300);
    expect(counts.hero).toBe(28);
    expect(counts.symmetricalSlots).toBeGreaterThan(0);
    expect(counts.symmetricalSlots).toBeLessThan(manifest.slots.length);
    expect(counts.supportsFaceGearSlots).toBe(28);
    expect(counts.compatibleFaceGearSlots).toBe(28);
    expect(counts.familyPoolTags).toBeGreaterThan(0);
    expect(counts.bySourceKind.deck).toBe(328);
    expect(counts.byStyleTag['short-fade']).toBeGreaterThan(0);
    for (const regionBucket of PORTRAIT_REGION_BUCKETS) {
      expect(counts.byRegionBucket[regionBucket]).toBeGreaterThan(0);
      for (const buildVibe of PORTRAIT_BUILD_VIBES) {
        const hasStandard = manifest.slots.some(
          (entry) =>
            entry.tier === 'standard' &&
            entry.regionBucket === regionBucket &&
            entry.buildVibe === buildVibe,
        );
        const hasHero = manifest.slots.some(
          (entry) =>
            entry.tier === 'hero' &&
            entry.regionBucket === regionBucket &&
            entry.buildVibe === buildVibe,
        );
        expect(hasStandard).toBe(true);
        expect(hasHero).toBe(true);
      }
    }
  });

  test('hero slots support face gear; standard pack faces block face-gear overlays', () => {
    const heroSlots = manifest.slots.filter((entry) => entry.tier === 'hero');
    for (const entry of heroSlots) {
      expect(entry.supportsFaceGear).toBe(true);
      expect(entry.symmetrical).toBe(true);
      expect(entry.compatibleFaceGear).toEqual([...PORTRAIT_OVERLAY_FACE_GEAR_TAGS]);
    }
    const standardSlots = manifest.slots.filter((entry) => entry.tier === 'standard');
    for (const entry of standardSlots) {
      expect(entry.supportsFaceGear).toBe(false);
      expect(entry.compatibleFaceGear).toEqual([]);
    }
    expect(PORTRAIT_FACE_GEAR_TAGS).toContain('none');
    expect(PORTRAIT_OVERLAY_FACE_GEAR_TAGS.length).toBe(8);
  });

  test('schema blocks face gear on non-compatible slots and hero slots without face-gear support', () => {
    expect(
      portraitDeckSlotSchema.safeParse(
        slot({
          portraitId: 'pp-std-001',
          supportsFaceGear: false,
          compatibleFaceGear: ['clear-mask'],
        }),
      ).success,
    ).toBe(false);
    expect(
      portraitDeckSlotSchema.safeParse(
        slot({ portraitId: 'pp-hero-001', supportsFaceGear: false, compatibleFaceGear: [] }),
      ).success,
    ).toBe(false);
    const descriptorBase = {
      portraitId: 'pp-std-001',
      tier: 'standard',
      buildVibe: 'wing',
      ageLook: 'rookie',
      regionBucket: 'north-american',
      symmetrical: true,
      supportsFaceGear: false,
      styleTag: 'short-fade',
      familyPoolTag: 'na-w-01',
      bloodlinePoolTag: null,
      source: { kind: 'deck', deckId: 'test-deck' },
    } as const;
    expect(
      prospectPortraitDescriptorSchema.safeParse({
        ...descriptorBase,
        recipe: {
          mirror: false,
          cropVariant: 'standard',
          collarVibe: 'tank',
          lightingMood: 'team-glow',
          eraFilter: '2020s',
          faceGear: 'clear-mask',
          rimTintTeamId: null,
        },
      }).success,
    ).toBe(false);
    expect(
      prospectPortraitDescriptorSchema.safeParse({
        ...descriptorBase,
        symmetrical: false,
        recipe: {
          mirror: true,
          cropVariant: 'standard',
          collarVibe: 'tank',
          lightingMood: 'team-glow',
          eraFilter: '2020s',
          faceGear: 'none',
          rimTintTeamId: null,
        },
      }).success,
    ).toBe(false);
  });

  test('future portrait source variants are typed and schema-valid', () => {
    const sources = [
      { kind: 'deck', deckId: 'mock-portrait-deck-v2' },
      { kind: 'local-upload', assetRef: 'local://myplayer/face-01.png' },
      {
        kind: 'one-time-ai',
        cacheKey: 'cache/hero-pp-hero-001',
        promptTemplateId: 'hero-headshot-v1',
      },
      { kind: 'external-pack-ref', packRef: 'community-pack-1', assetId: 'face-42' },
    ];
    for (const source of sources) {
      expect(portraitSourceSchema.safeParse(source).success).toBe(true);
    }
    expect(portraitSourceSchema.safeParse({ kind: 'local-upload' }).success).toBe(false);
  });
});

describe('portrait recipe, swag rolls, and mirror/gear gates', () => {
  test('mirror only rolls on symmetrical slots and face gear only on compatible hero slots', () => {
    const asymmetric = slot({ portraitId: 'pp-std-001', symmetrical: false });
    const symmetric = slot({ portraitId: 'pp-std-002', symmetrical: true });
    const hero = slot({ portraitId: 'pp-hero-001', compatibleFaceGear: ['clear-mask'] });
    const baseCandidate = candidate({ prospectId: 'p-recipe', classYear: 2032 });
    let symmetricMirrors = 0;
    let heroGears = 0;
    for (let index = 0; index < 80; index += 1) {
      const seed = `recipe-gate-${String(index)}`;
      const asymmetricRecipe = rollPortraitRecipe({
        seed,
        slot: asymmetric,
        candidate: baseCandidate,
      });
      expect(asymmetricRecipe.mirror).toBe(false);
      expect(asymmetricRecipe.faceGear).toBe('none');
      expect(asymmetricRecipe.eraFilter).toBe('2030s');
      expect(asymmetricRecipe.rimTintTeamId).toBeNull();
      expect(PORTRAIT_BUILD_VIBES.length).toBe(3);
      const symmetricRecipe = rollPortraitRecipe({
        seed,
        slot: symmetric,
        candidate: baseCandidate,
      });
      if (symmetricRecipe.mirror) symmetricMirrors += 1;
      const heroRecipe = rollPortraitRecipe({ seed, slot: hero, candidate: baseCandidate });
      if (heroRecipe.faceGear !== 'none') {
        heroGears += 1;
        expect(heroRecipe.faceGear).toBe('clear-mask');
      }
    }
    expect(symmetricMirrors).toBeGreaterThan(0);
    expect(heroGears).toBeGreaterThan(0);
  });

  test('playstyle-driven swag rolls bias rugged bigs and flashy scorers differently', () => {
    const plainSlot = slot({ portraitId: 'pp-std-003', compatibleFaceGear: [] });
    const rugged = candidate({
      prospectId: 'rugged',
      primaryPosition: 'C',
      heightInches: 84,
      compArchetype: 'Post Anchor',
      tendencies: { postUpRate: 18, crashOffensiveGlassRate: 26, usageRate: 19 },
    });
    const flashy = candidate({
      prospectId: 'flashy',
      primaryPosition: 'PG',
      heightInches: 75,
      compArchetype: 'Primary Creator',
      tendencies: { usageRate: 29, threePointRate: 38, driveRate: 28, postUpRate: 2 },
    });
    let ruggedCompression = 0;
    let flashyCompression = 0;
    let ruggedHoodie = 0;
    let flashyHoodie = 0;
    for (let index = 0; index < 240; index += 1) {
      const seed = `swag-bias-${String(index)}`;
      const ruggedRecipe = rollPortraitRecipe({ seed, slot: plainSlot, candidate: rugged });
      const flashyRecipe = rollPortraitRecipe({ seed, slot: plainSlot, candidate: flashy });
      if (ruggedRecipe.collarVibe === 'compression-tee') ruggedCompression += 1;
      if (flashyRecipe.collarVibe === 'compression-tee') flashyCompression += 1;
      if (ruggedRecipe.collarVibe === 'hoodie') ruggedHoodie += 1;
      if (flashyRecipe.collarVibe === 'hoodie') flashyHoodie += 1;
    }
    expect(ruggedCompression).toBeGreaterThan(flashyCompression);
    expect(flashyHoodie).toBeGreaterThan(ruggedHoodie);
  });

  test('rim tint comes from draft team when supplied and era filter from draft decade', () => {
    const plainSlot = slot({ portraitId: 'pp-std-004', compatibleFaceGear: [] });
    const recipe = rollPortraitRecipe({
      seed: 'rim-tint',
      slot: plainSlot,
      candidate: candidate({ prospectId: 'p-rim', classYear: 2041, draftTeamId: 'team-7' }),
    });
    expect(recipe.rimTintTeamId).toBe('team-7');
    expect(recipe.eraFilter).toBe('2040s');
    expect(['tight', 'standard', 'wide']).toContain(recipe.cropVariant);
    expect(['tank', 'compression-tee', 'hoodie', 'draft-suit-cap']).toContain(recipe.collarVibe);
    expect(['team-glow', '90s-flash', 'cold-villain-red', 'midnight-ice']).toContain(
      recipe.lightingMood,
    );
  });
});

describe('portrait deck anti-clone invariants and graceful fallback', () => {
  test('active-player lock picks a fresh portrait while alternatives exist', () => {
    const manifest = manifestOf([
      slot({ portraitId: 'pp-std-001', familyPoolTag: 'fam-a' }),
      slot({ portraitId: 'pp-std-002', familyPoolTag: 'fam-b' }),
      slot({ portraitId: 'pp-std-003', familyPoolTag: 'fam-c' }),
    ]);
    const first = dealClassPortraits({
      seed: 'active-lock',
      manifest,
      state: createPortraitDeckState(22),
      candidates: [candidate({ prospectId: 'p1', classYear: 2027 })],
    });
    const second = dealClassPortraits({
      seed: 'active-lock',
      manifest,
      state: first.nextState,
      candidates: [candidate({ prospectId: 'p2', classYear: 2028 })],
    });
    expect(first.descriptors.get('p1')?.portraitId).not.toBe(
      second.descriptors.get('p2')?.portraitId,
    );
    expect(second.fallbackCounts['active-collision-forced']).toBe(0);
  });

  test('exhausting a tiny manifest records an active-collision diagnostic instead of crashing', () => {
    const manifest = manifestOf([
      slot({ portraitId: 'pp-std-001', familyPoolTag: 'fam-a' }),
      slot({ portraitId: 'pp-std-002', familyPoolTag: 'fam-b' }),
    ]);
    const first = dealClassPortraits({
      seed: 'active-lock',
      manifest,
      state: createPortraitDeckState(22),
      candidates: [
        candidate({ prospectId: 'p1', classYear: 2027 }),
        candidate({ prospectId: 'p2', classYear: 2027 }),
      ],
    });
    expect(first.descriptors.size).toBe(2);
    const ids = [...first.descriptors.values()].map((entry) => entry.portraitId);
    expect(new Set(ids).size).toBe(2);
    const exhausted = dealClassPortraits({
      seed: 'active-lock',
      manifest,
      state: first.nextState,
      candidates: [candidate({ prospectId: 'p3', classYear: 2028 })],
    });
    expect(exhausted.activeCollisionForcedDeals).toBe(1);
    expect(exhausted.fallbackCounts['active-collision-forced']).toBe(1);
    expect(exhausted.fallbackEvents[0]?.reasons).toContain('active-collision-forced');
  });

  test('retirement cooldown blocks reuse until 20-25 years pass, then recycles cleanly', () => {
    const manifest = manifestOf([slot({ portraitId: 'pp-std-001' })]);
    const first = dealClassPortraits({
      seed: 'cooldown',
      manifest,
      state: createPortraitDeckState(22),
      candidates: [candidate({ prospectId: 'p1', classYear: 1990, age: 19, retireAge: 32 })],
    });
    const deal = first.nextState.deals[0];
    expect(deal?.retireAtYear).toBe(2003);
    const retiredEarly = retirePortraitDealsBeforeYear(first.nextState, 2025);
    expect(retiredEarly.deals[0]?.retiredYear).toBe(2003);
    const tooSoon = dealClassPortraits({
      seed: 'cooldown',
      manifest,
      state: retiredEarly,
      candidates: [candidate({ prospectId: 'p2', classYear: 2024, age: 19, retireAge: 32 })],
    });
    expect(tooSoon.descriptors.get('p2')?.portraitId).toBe('pp-std-001');
    expect(tooSoon.fallbackCounts['cooldown-relaxed']).toBe(1);
    expect(tooSoon.recycledSlots).toBe(1);
    const reused = dealClassPortraits({
      seed: 'cooldown',
      manifest,
      state: retiredEarly,
      candidates: [candidate({ prospectId: 'p3', classYear: 2025, age: 19, retireAge: 32 })],
    });
    expect(reused.descriptors.get('p3')?.portraitId).toBe('pp-std-001');
    expect(reused.recycledSlots).toBe(1);
    expect(reused.exhaustionFallbacks).toBe(0);
  });

  test('cooldown option must be within 20-25 and can be configured lower', () => {
    const manifest = manifestOf([slot({ portraitId: 'pp-std-001' })]);
    expect(() => createPortraitDeckState(19)).toThrow('cooldownYears');
    expect(() => createPortraitDeckState(26)).toThrow('cooldownYears');
    const first = dealClassPortraits({
      seed: 'cooldown-20',
      manifest,
      state: createPortraitDeckState(20),
      candidates: [candidate({ prospectId: 'p1', classYear: 1990, age: 19, retireAge: 32 })],
    });
    expect(() =>
      dealClassPortraits({
        seed: 'cooldown-invalid',
        manifest,
        state: first.nextState,
        candidates: [candidate({ prospectId: 'p2', classYear: 1991 })],
        cooldownYears: 19,
      }),
    ).toThrow('cooldownYears');
    const retired = retirePortraitDealsBeforeYear(first.nextState, 2023);
    const reused = dealClassPortraits({
      seed: 'cooldown-20',
      manifest,
      state: retired,
      candidates: [candidate({ prospectId: 'p3', classYear: 2023, age: 19, retireAge: 32 })],
      cooldownYears: 20,
    });
    expect(reused.descriptors.get('p3')?.portraitId).toBe('pp-std-001');
    expect(reused.exhaustionFallbacks).toBe(0);
  });

  test('graceful fallback relaxes ageLook, then regionBucket, then buildVibe with diagnostics', () => {
    const manifest = manifestOf([
      slot({
        portraitId: 'pp-std-001',
        buildVibe: 'guard',
        ageLook: 'rookie',
        regionBucket: 'north-american',
      }),
      slot({
        portraitId: 'pp-std-002',
        buildVibe: 'guard',
        ageLook: 'vet',
        regionBucket: 'north-american',
      }),
      slot({
        portraitId: 'pp-std-003',
        buildVibe: 'guard',
        ageLook: 'rookie',
        regionBucket: 'african',
      }),
    ]);
    const first = dealClassPortraits({
      seed: 'fallback-ladder',
      manifest,
      state: createPortraitDeckState(22),
      candidates: [
        candidate({
          prospectId: 'p1',
          classYear: 2027,
          pickRank: 10,
          primaryPosition: 'PG',
          heightInches: 75,
          age: 19,
          heritageBucket: 'north-american',
        }),
      ],
    });
    expect(first.descriptors.get('p1')?.portraitId).toBe('pp-std-001');
    expect(first.exhaustionFallbacks).toBe(0);
    const second = dealClassPortraits({
      seed: 'fallback-ladder',
      manifest,
      state: first.nextState,
      candidates: [
        candidate({
          prospectId: 'p2',
          classYear: 2027,
          pickRank: 12,
          primaryPosition: 'PG',
          heightInches: 75,
          age: 19,
          heritageBucket: 'north-american',
        }),
      ],
    });
    expect(second.descriptors.get('p2')?.portraitId).toBe('pp-std-002');
    expect(second.descriptors.get('p2')?.ageLook).toBe('vet');
    expect(second.fallbackCounts['age-look-relaxed']).toBe(1);
    expect(second.ageLookFallbacks).toBe(1);
    const third = dealClassPortraits({
      seed: 'fallback-ladder',
      manifest,
      state: second.nextState,
      candidates: [
        candidate({
          prospectId: 'p3',
          classYear: 2027,
          pickRank: 14,
          primaryPosition: 'PG',
          heightInches: 75,
          age: 19,
          heritageBucket: 'north-american',
        }),
      ],
    });
    expect(third.descriptors.get('p3')?.portraitId).toBe('pp-std-003');
    expect(third.descriptors.get('p3')?.regionBucket).toBe('african');
    expect(third.fallbackCounts['region-bucket-relaxed']).toBe(1);
    const bigManifest = manifestOf([
      slot({
        portraitId: 'pp-std-001',
        buildVibe: 'guard',
        ageLook: 'rookie',
        regionBucket: 'north-american',
      }),
    ]);
    const bigDeal = dealClassPortraits({
      seed: 'fallback-build',
      manifest: bigManifest,
      state: createPortraitDeckState(22),
      candidates: [
        candidate({
          prospectId: 'big',
          classYear: 2027,
          primaryPosition: 'C',
          heightInches: 85,
          age: 27,
          heritageBucket: 'east-asian',
        }),
      ],
    });
    expect(bigDeal.descriptors.get('big')?.portraitId).toBe('pp-std-001');
    expect(bigDeal.fallbackCounts['build-vibe-relaxed']).toBe(1);
    expect(bigDeal.fallbackCounts['region-bucket-relaxed']).toBe(1);
    expect(bigDeal.fallbackCounts['age-look-relaxed']).toBe(1);
  });

  test('same-class lottery picks cannot share a lookalike family; later picks can', () => {
    const manifest = manifestOf([
      slot({ portraitId: 'pp-std-001', familyPoolTag: 'fam-a' }),
      slot({ portraitId: 'pp-std-002', familyPoolTag: 'fam-a' }),
      slot({ portraitId: 'pp-std-003', familyPoolTag: 'fam-b' }),
    ]);
    const dealt = dealClassPortraits({
      seed: 'lottery-family',
      manifest,
      state: createPortraitDeckState(22),
      candidates: [
        candidate({
          prospectId: 'lot-1',
          pickRank: 1,
          lotteryPick: true,
          projectedStarter: true,
          division: 'div-0',
        }),
        candidate({
          prospectId: 'lot-2',
          pickRank: 2,
          lotteryPick: true,
          projectedStarter: true,
          division: 'div-1',
        }),
        candidate({
          prospectId: 'late-3',
          pickRank: 10,
          lotteryPick: false,
          projectedStarter: false,
        }),
      ],
    });
    const first = dealt.descriptors.get('lot-1');
    const second = dealt.descriptors.get('lot-2');
    const late = dealt.descriptors.get('late-3');
    expect(first?.familyPoolTag).not.toBe(second?.familyPoolTag);
    expect(new Set([first?.portraitId, second?.portraitId, late?.portraitId]).size).toBe(3);
  });

  test('same-division projected starters cannot share a lookalike family while both active', () => {
    const manifest = manifestOf([
      slot({ portraitId: 'pp-std-001', familyPoolTag: 'fam-a' }),
      slot({ portraitId: 'pp-std-002', familyPoolTag: 'fam-a' }),
      slot({ portraitId: 'pp-std-003', familyPoolTag: 'fam-b' }),
    ]);
    const first = dealClassPortraits({
      seed: 'division-twins',
      manifest,
      state: createPortraitDeckState(22),
      candidates: [
        candidate({
          prospectId: 'starter-1',
          classYear: 2027,
          pickRank: 1,
          lotteryPick: true,
          projectedStarter: true,
          division: 'div-0',
        }),
      ],
    });
    const second = dealClassPortraits({
      seed: 'division-twins',
      manifest,
      state: first.nextState,
      candidates: [
        candidate({
          prospectId: 'starter-2',
          classYear: 2028,
          pickRank: 1,
          lotteryPick: true,
          projectedStarter: true,
          division: 'div-0',
        }),
      ],
    });
    const firstFamily = first.descriptors.get('starter-1')?.familyPoolTag;
    const secondFamily = second.descriptors.get('starter-2')?.familyPoolTag;
    expect(firstFamily === 'fam-a' || firstFamily === 'fam-b').toBe(true);
    expect(secondFamily === 'fam-a' || secondFamily === 'fam-b').toBe(true);
    expect(secondFamily).not.toBe(firstFamily);
  });

  test('hero pool is reserved for top-three unicorns and standard picks never touch it', () => {
    const heroOnly = manifestOf([slot({ portraitId: 'pp-hero-001', tier: 'hero' })]);
    expect(() =>
      dealClassPortraits({
        seed: 'hero-reserved',
        manifest: heroOnly,
        state: createPortraitDeckState(22),
        candidates: [candidate({ prospectId: 'standard-guy', classYear: 2027 })],
      }),
    ).toThrow('no standard portrait slots');

    const mixed = manifestOf([
      slot({ portraitId: 'pp-std-001' }),
      slot({ portraitId: 'pp-hero-001', tier: 'hero' }),
    ]);
    const dealt = dealClassPortraits({
      seed: 'hero-unicorn',
      manifest: mixed,
      state: createPortraitDeckState(22),
      candidates: [
        candidate({
          prospectId: 'unicorn',
          classYear: 2027,
          pickRank: 1,
          lotteryPick: true,
          projectedStarter: true,
          isUnicorn: true,
          primaryPosition: 'SF',
          heightInches: 80,
        }),
      ],
    });
    expect(dealt.descriptors.get('unicorn')?.tier).toBe('hero');
    expect(dealt.descriptors.get('unicorn')?.portraitId).toBe('pp-hero-001');
    expect(dealt.heroDeals).toBe(1);
    expect(() =>
      dealClassPortraits({
        seed: 'hero-unicorn-late',
        manifest: mixed,
        state: createPortraitDeckState(22),
        candidates: [
          candidate({
            prospectId: 'unicorn-late',
            classYear: 2027,
            pickRank: 4,
            lotteryPick: true,
            isUnicorn: true,
          }),
        ],
      }),
    ).toThrow('top-3');
  });

  test('bloodline lookalike matching prefers the parent family and tags the descriptor', () => {
    const manifest = manifestOf([
      slot({ portraitId: 'pp-std-001', familyPoolTag: 'other-fam' }),
      slot({ portraitId: 'pp-std-002', familyPoolTag: 'parent-fam' }),
    ]);
    const dealt = dealClassPortraits({
      seed: 'bloodline-look',
      manifest,
      state: createPortraitDeckState(22),
      candidates: [
        candidate({
          prospectId: 'bloodline-kid',
          classYear: 2027,
          bloodlineParentFamily: 'parent-fam',
        }),
      ],
    });
    const descriptor = dealt.descriptors.get('bloodline-kid');
    expect(descriptor?.familyPoolTag).toBe('parent-fam');
    expect(descriptor?.portraitId).toBe('pp-std-002');
    expect(descriptor?.bloodlinePoolTag).toBe('bloodline:parent-fam');
    expect(dealt.bloodlineLookalikeMatches).toBe(1);
  });
});

describe('20-year and 25-year dynasty anti-clone audits', () => {
  const result = simulateProspectDynasty({
    seed: 'prospect-gen-7',
    classes: 20,
    classSize: 15,
    cooldownYears: 22,
  });

  test('passes every anti-clone gate with zero violations and records fallback diagnostics', () => {
    expect(result.audit.classesSimulated).toBe(20);
    expect(result.audit.totalProspects).toBe(300);
    expect(result.audit.duplicateNameSameClassCount).toBe(0);
    expect(result.audit.duplicateNameRecentWindowCount).toBe(0);
    expect(result.audit.activePortraitCollisionCount).toBe(0);
    expect(result.audit.cooldownViolationCount).toBe(0);
    expect(result.audit.sameClassLotteryRepeatCount).toBe(0);
    expect(result.audit.sameDivisionStarterTwinCount).toBe(0);
    expect(result.audit.portraitTagFallbacks.cooldownRelaxed).toBe(0);
    expect(result.audit.portraitTagFallbacks.activeCollisionForced).toBe(0);
    expect(result.audit.determinismDigest).toMatch(/^[0-9a-f]{32}$/);
    expect(result.audit.deckStats.standardSlots).toBe(300);
    expect(result.audit.deckStats.heroSlots).toBe(28);
    expect(result.audit.deckStats.heroDeals).toBe(result.audit.unicornCount);
    expect(result.audit.deckStats.standardDeals + result.audit.deckStats.heroDeals).toBe(300);
    expect(result.audit.deckStats.peakActivePlayers).toBeGreaterThan(0);
    expect(result.audit.deckStats.retiredAtEnd).toBeGreaterThan(0);
  });

  test('produces varied themes, regions, origins, arcs, nicknames, unicorns and blueprints', () => {
    expect(
      Object.values(result.audit.themeCounts).filter((count) => count > 0).length,
    ).toBeGreaterThanOrEqual(4);
    expect(
      Object.values(result.audit.regionCounts).filter((count) => count > 0).length,
    ).toBeGreaterThanOrEqual(10);
    expect(Object.values(result.audit.originCounts).filter((count) => count > 0).length).toBe(6);
    expect(result.audit.nicknameCount).toBeGreaterThan(20);
    expect(result.audit.unicornCount).toBeGreaterThan(0);
    expect(result.audit.weirdBuildCount).toBeGreaterThan(0);
    expect(result.spotlightYears.length).toBe(3);
    const blueprint = buildPortraitGenerationBlueprint({ classes: result.classes });
    expect(blueprint.buckets.length).toBeGreaterThan(0);
    expect(blueprint.totalRecommendedBase).toBeGreaterThan(0);
    expect(blueprint.totalRecommendedHero).toBeGreaterThan(0);
    expect(blueprint.basePromptTemplate).toContain('#000000');
    expect(blueprint.basePromptTemplate).toContain('upper-right');
    expect(blueprint.basePromptTemplate).toContain('no logos');
    expect(blueprint.basePromptTemplate).toContain('no watermarks');
    expect(blueprint.heroPromptTemplate).toContain('matched eye-line');
    const example = blueprint.buckets[0];
    expect(example).toBeDefined();
    if (example !== undefined) {
      const filled = fillPortraitPromptTemplate(blueprint.basePromptTemplate, example);
      expect(filled).not.toContain('{ageLook}');
      expect(filled).not.toContain('{buildVibe}');
      expect(filled).not.toContain('{regionBucket}');
    }
  });

  test('deals stay unique across every active season with cooldown respected', () => {
    const deals = result.deckState.deals;
    expect(deals).toHaveLength(300);
    for (let year = 2027; year <= 2046; year += 1) {
      const active = deals.filter(
        (deal) => deal.classYear <= year && (deal.retiredYear ?? deal.retireAtYear) > year,
      );
      expect(new Set(active.map((deal) => deal.portraitId)).size).toBe(active.length);
    }
    const seenPortraitIds = deals.map((deal) => deal.portraitId);
    expect(new Set(seenPortraitIds).size).toBe(seenPortraitIds.length);
  });

  test('hero slots are only assigned to top-three unicorns', () => {
    const heroDeals = result.deckState.deals.filter((deal) =>
      deal.portraitId.startsWith('pp-hero-'),
    );
    for (const deal of heroDeals) {
      expect(deal.pickRank).toBeLessThanOrEqual(3);
      const draftClass = result.classes.find((entry) => entry.classYear === deal.classYear);
      const prospect = draftClass?.prospects.find((entry) => entry.prospectId === deal.prospectId);
      expect(prospect?.isGenerationalUnicorn).toBe(true);
    }
  });

  test('25-year run is deterministic and stays collision/cooldown free', () => {
    const first = simulateProspectDynasty({
      seed: 'portrait-deck-25',
      classes: 25,
      classSize: 12,
      startYear: 2025,
      cooldownYears: 22,
    });
    const second = simulateProspectDynasty({
      seed: 'portrait-deck-25',
      classes: 25,
      classSize: 12,
      startYear: 2025,
      cooldownYears: 22,
    });
    expect(second.audit.determinismDigest).toBe(first.audit.determinismDigest);
    expect(second.classes).toEqual(first.classes);
    expect(first.audit.classesSimulated).toBe(25);
    expect(first.audit.totalProspects).toBe(300);
    expect(first.audit.activePortraitCollisionCount).toBe(0);
    expect(first.audit.cooldownViolationCount).toBe(0);
    expect(first.audit.portraitTagFallbacks.activeCollisionForced).toBe(0);
    expect(first.audit.portraitTagFallbacks.cooldownRelaxed).toBe(0);
    const blueprint = buildPortraitGenerationBlueprint({ classes: first.classes });
    expect(blueprint.totalRecommendedBase).toBeGreaterThanOrEqual(250);
  });
});

describe('heritage/region bucket coverage in mock deck', () => {
  test('every mock slot region bucket is a known portrait region bucket', () => {
    const manifest = createMockPortraitDeckManifest();
    for (const entry of manifest.slots) {
      const bucket: PortraitRegionBucket = entry.regionBucket;
      expect(PORTRAIT_REGION_BUCKETS.includes(bucket)).toBe(true);
    }
  });
});

import { describe, expect, test } from 'bun:test';
import {
  PROSPECT_PORTRAIT_DECK_VERSION,
  PROSPECT_PORTRAIT_STYLE_SPEC,
  PORTRAIT_HERITAGE_BUCKETS,
  portraitDeckManifestSchema,
  type PortraitDeckManifest,
  type PortraitDeckSlot,
  type PortraitHeritageBucket,
} from '@hoop-rush/data-contracts';
import {
  countPortraitDeckTags,
  createMockPortraitDeckManifest,
  createPortraitDeckState,
  dealClassPortraits,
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
    build: overrides.build ?? 'wing',
    ageLook: overrides.ageLook ?? 'rookie',
    heritage: overrides.heritage ?? 'north-american',
    lookFamily: overrides.lookFamily ?? 'fam-a',
    compatibleGear: overrides.compatibleGear ?? [],
    agingPairId: overrides.agingPairId ?? null,
  };
}

function manifestOf(slots: PortraitDeckSlot[]): PortraitDeckManifest {
  const standardCount = slots.filter((entry) => entry.tier === 'standard').length;
  const heroCount = slots.filter((entry) => entry.tier === 'hero').length;
  return portraitDeckManifestSchema.parse({
    schemaVersion: 1,
    manifestVersion: PROSPECT_PORTRAIT_DECK_VERSION,
    styleSpec: PROSPECT_PORTRAIT_STYLE_SPEC,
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
  };
}

describe('mock portrait deck manifest', () => {
  const manifest = createMockPortraitDeckManifest();

  test('is schema-valid, deterministic, metadata-only, and has 300 standard + 28 hero slots', () => {
    expect(portraitDeckManifestSchema.safeParse(manifest).success).toBe(true);
    expect(manifest.manifestVersion).toBe(PROSPECT_PORTRAIT_DECK_VERSION);
    expect(manifest.standardCount).toBe(300);
    expect(manifest.heroCount).toBe(28);
    expect(manifest.styleSpec).toBe(PROSPECT_PORTRAIT_STYLE_SPEC);
    expect(manifest.slots.length).toBe(328);
    expect(new Set(manifest.slots.map((entry) => entry.portraitId)).size).toBe(328);
    expect(manifest).toEqual(createMockPortraitDeckManifest());
    for (const entry of manifest.slots) {
      expect(entry.portraitId.startsWith(entry.tier === 'hero' ? 'pp-hero-' : 'pp-std-')).toBe(
        true,
      );
      expect(
        ['guard', 'wing', 'big'].includes(entry.build) &&
          ['rookie', 'prime', 'vet'].includes(entry.ageLook) &&
          PORTRAIT_HERITAGE_BUCKETS.includes(entry.heritage),
      ).toBe(true);
    }
  });

  test('tag blueprint covers every heritage/build combination and aging pairs/gear slots', () => {
    const counts = countPortraitDeckTags(manifest);
    expect(counts.standard).toBe(300);
    expect(counts.hero).toBe(28);
    for (const heritage of PORTRAIT_HERITAGE_BUCKETS) {
      expect(counts.byHeritage[heritage]).toBeGreaterThan(0);
    }
    expect(counts.byBuild.guard).toBeGreaterThan(0);
    expect(counts.byBuild.wing).toBeGreaterThan(0);
    expect(counts.byBuild.big).toBeGreaterThan(0);
    expect(counts.gearSlots).toBeGreaterThan(0);
    expect(counts.agingPairs).toBeGreaterThan(0);
    for (const heritage of PORTRAIT_HERITAGE_BUCKETS) {
      for (const build of ['guard', 'wing', 'big'] as const) {
        const hasStandard = manifest.slots.some(
          (entry) =>
            entry.tier === 'standard' && entry.heritage === heritage && entry.build === build,
        );
        const hasHero = manifest.slots.some(
          (entry) => entry.tier === 'hero' && entry.heritage === heritage && entry.build === build,
        );
        expect(hasStandard).toBe(true);
        expect(hasHero).toBe(true);
      }
    }
  });

  test('hero slots expose all gear tags; standard gear compatibility is populated', () => {
    const heroSlots = manifest.slots.filter((entry) => entry.tier === 'hero');
    for (const entry of heroSlots) {
      expect(entry.compatibleGear).toEqual(['headband', 'goggles', 'mask']);
    }
    const standardWithGear = manifest.slots.filter(
      (entry) => entry.tier === 'standard' && entry.compatibleGear.length > 0,
    );
    expect(standardWithGear.length).toBeGreaterThan(0);
    for (const entry of standardWithGear) {
      expect(
        entry.compatibleGear.every((tag) => ['headband', 'goggles', 'mask'].includes(tag)),
      ).toBe(true);
    }
  });
});

describe('portrait recipe and gear rules', () => {
  test('gear is only rolled from compatibleGear and can stay null', () => {
    const noGearSlot = slot({ portraitId: 'pp-std-001', compatibleGear: [] });
    const withGearSlot = slot({ portraitId: 'pp-std-002', compatibleGear: ['headband'] });
    const testCandidate = candidate({ prospectId: 'p-recipe', classYear: 2032 });
    expect(
      rollPortraitRecipe({ seed: 'gear-test', slot: noGearSlot, candidate: testCandidate }).gear,
    ).toBeNull();
    let nonNullGears = 0;
    for (let index = 0; index < 40; index += 1) {
      const recipe = rollPortraitRecipe({
        seed: `gear-test-${String(index)}`,
        slot: withGearSlot,
        candidate: testCandidate,
      });
      expect(recipe.gear === null || recipe.gear === 'headband').toBe(true);
      expect(recipe.eraFilter).toBe('2030s');
      expect(recipe.agingPairId).toBeNull();
      if (recipe.gear !== null) nonNullGears += 1;
    }
    expect(nonNullGears).toBeGreaterThan(0);
  });

  test('agingPairId and eraFilter flow from manifest slot and draft decade', () => {
    const pairedSlot = slot({
      portraitId: 'pp-std-003',
      ageLook: 'rookie',
      agingPairId: 'pair-fam-a',
    });
    const recipe = rollPortraitRecipe({
      seed: 'recipe-pair',
      slot: pairedSlot,
      candidate: candidate({ prospectId: 'p-pair', classYear: 2041 }),
    });
    expect(recipe.agingPairId).toBe('pair-fam-a');
    expect(recipe.eraFilter).toBe('2040s');
    expect(['bust', 'waist', 'three-quarter']).toContain(recipe.cropVariant);
    expect(['v-neck', 'crew', 'warmup-zip', 'tunnel-fit']).toContain(recipe.collarVibe);
    expect(['rim-crisp', 'rim-warm', 'rim-cool', 'dramatic-shadow']).toContain(recipe.lightingMood);
  });
});

describe('portrait deck anti-clone invariants', () => {
  test('active-player lock prevents reusing an active portrait id', () => {
    const manifest = manifestOf([
      slot({ portraitId: 'pp-std-001', lookFamily: 'fam-a' }),
      slot({ portraitId: 'pp-std-002', lookFamily: 'fam-b' }),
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
    expect(() =>
      dealClassPortraits({
        seed: 'active-lock',
        manifest,
        state: first.nextState,
        candidates: [candidate({ prospectId: 'p3', classYear: 2028 })],
      }),
    ).toThrow('portrait deck exhausted');
  });

  test('retirement cooldown blocks slot reuse until the configured 20-25 years pass', () => {
    const manifest = manifestOf([slot({ portraitId: 'pp-std-001' })]);
    const first = dealClassPortraits({
      seed: 'cooldown',
      manifest,
      state: createPortraitDeckState(22),
      candidates: [candidate({ prospectId: 'p1', classYear: 2027, age: 19, retireAge: 32 })],
    });
    const deal = first.nextState.deals[0];
    expect(deal?.retireAtYear).toBe(2040);
    const retired = retirePortraitDealsBeforeYear(first.nextState, 2062);
    expect(retired.deals[0]?.retiredYear).toBe(2040);
    expect(() =>
      dealClassPortraits({
        seed: 'cooldown',
        manifest,
        state: retired,
        candidates: [candidate({ prospectId: 'p2', classYear: 2061, age: 19, retireAge: 32 })],
      }),
    ).toThrow('portrait deck exhausted');
    const reused = dealClassPortraits({
      seed: 'cooldown',
      manifest,
      state: retired,
      candidates: [candidate({ prospectId: 'p3', classYear: 2062, age: 19, retireAge: 32 })],
    });
    expect(reused.descriptors.get('p3')?.portraitId).toBe('pp-std-001');
    expect(reused.recycledSlots).toBe(1);
  });

  test('cooldown option must be within 20-25 and can be configured lower', () => {
    const manifest = manifestOf([slot({ portraitId: 'pp-std-001' })]);
    const first = dealClassPortraits({
      seed: 'cooldown-20',
      manifest,
      state: createPortraitDeckState(20),
      candidates: [candidate({ prospectId: 'p1', classYear: 2027, age: 19, retireAge: 32 })],
    });
    expect(() =>
      dealClassPortraits({
        seed: 'cooldown-invalid',
        manifest,
        state: first.nextState,
        candidates: [candidate({ prospectId: 'p2', classYear: 2028 })],
        cooldownYears: 19,
      }),
    ).toThrow('cooldownYears');
    const retired = retirePortraitDealsBeforeYear(first.nextState, 2060);
    const reused = dealClassPortraits({
      seed: 'cooldown-20',
      manifest,
      state: retired,
      candidates: [candidate({ prospectId: 'p3', classYear: 2060, age: 19, retireAge: 32 })],
      cooldownYears: 20,
    });
    expect(reused.descriptors.get('p3')?.portraitId).toBe('pp-std-001');
  });

  test('same-class lottery picks cannot share a look family; later picks can', () => {
    const manifest = manifestOf([
      slot({ portraitId: 'pp-std-001', lookFamily: 'fam-a' }),
      slot({ portraitId: 'pp-std-002', lookFamily: 'fam-a' }),
      slot({ portraitId: 'pp-std-003', lookFamily: 'fam-b' }),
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
    expect(first?.lookFamily).not.toBe(second?.lookFamily);
    expect(new Set([first?.portraitId, second?.portraitId, late?.portraitId]).size).toBe(3);
    expect(late?.lookFamily).toBe('fam-a');
  });

  test('same-division projected starters cannot share a look family while both active', () => {
    const manifest = manifestOf([
      slot({ portraitId: 'pp-std-001', lookFamily: 'fam-a' }),
      slot({ portraitId: 'pp-std-002', lookFamily: 'fam-a' }),
      slot({ portraitId: 'pp-std-003', lookFamily: 'fam-b' }),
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
    const firstFamily = first.descriptors.get('starter-1')?.lookFamily;
    const secondFamily = second.descriptors.get('starter-2')?.lookFamily;
    expect(firstFamily === 'fam-a' || firstFamily === 'fam-b').toBe(true);
    expect(secondFamily === 'fam-a' || secondFamily === 'fam-b').toBe(true);
    expect(secondFamily).not.toBe(firstFamily);
  });

  test('hero pool is reserved for top-three unicorns and standard picks never touch it', () => {
    const heroOnly = manifestOf([
      slot({
        portraitId: 'pp-hero-001',
        tier: 'hero',
        compatibleGear: ['headband', 'goggles', 'mask'],
      }),
    ]);
    expect(() =>
      dealClassPortraits({
        seed: 'hero-reserved',
        manifest: heroOnly,
        state: createPortraitDeckState(22),
        candidates: [candidate({ prospectId: 'standard-guy', classYear: 2027 })],
      }),
    ).toThrow('portrait deck exhausted');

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

  test('bloodline lookalike matching prefers the parent look family and tags the recipe', () => {
    const manifest = manifestOf([
      slot({ portraitId: 'pp-std-001', lookFamily: 'other-fam' }),
      slot({ portraitId: 'pp-std-002', lookFamily: 'parent-fam' }),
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
    expect(descriptor?.lookFamily).toBe('parent-fam');
    expect(descriptor?.portraitId).toBe('pp-std-002');
    expect(descriptor?.bloodlinePoolTag).toBe('bloodline:parent-fam');
    expect(dealt.bloodlineLookalikeMatches).toBe(1);
  });
});

describe('20-year dynasty anti-clone audit', () => {
  const result = simulateProspectDynasty({
    seed: 'prospect-gen-7',
    classes: 20,
    classSize: 15,
    cooldownYears: 22,
  });

  test('passes every anti-clone gate with zero violations', () => {
    expect(result.audit.classesSimulated).toBe(20);
    expect(result.audit.totalProspects).toBe(300);
    expect(result.audit.duplicateNameSameClassCount).toBe(0);
    expect(result.audit.duplicateNameRecentWindowCount).toBe(0);
    expect(result.audit.activePortraitCollisionCount).toBe(0);
    expect(result.audit.cooldownViolationCount).toBe(0);
    expect(result.audit.sameClassLotteryRepeatCount).toBe(0);
    expect(result.audit.sameDivisionStarterTwinCount).toBe(0);
    expect(result.audit.determinismDigest).toMatch(/^[0-9a-f]{32}$/);
    expect(result.audit.deckStats.standardSlots).toBe(300);
    expect(result.audit.deckStats.heroSlots).toBe(28);
    expect(result.audit.deckStats.heroDeals).toBe(result.audit.unicornCount);
    expect(result.audit.deckStats.standardDeals + result.audit.deckStats.heroDeals).toBe(300);
    expect(result.audit.deckStats.peakActivePlayers).toBeGreaterThan(0);
    expect(result.audit.deckStats.retiredAtEnd).toBeGreaterThan(0);
  });

  test('produces varied themes, regions, origins, arcs, nicknames and unicorns', () => {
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
});

describe('heritage bucket coverage in mock deck', () => {
  test('every mock slot heritage is a known portrait heritage bucket', () => {
    const manifest = createMockPortraitDeckManifest();
    for (const entry of manifest.slots) {
      const bucket: PortraitHeritageBucket = entry.heritage;
      expect(PORTRAIT_HERITAGE_BUCKETS.includes(bucket)).toBe(true);
    }
  });
});

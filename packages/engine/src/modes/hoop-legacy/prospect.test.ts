import { describe, expect, it } from 'bun:test';
import {
  REQUIRED_RATING_KEYS,
  assignedPortraitId,
  canonicalJson,
  seasonDigestHex,
  seedSchema,
  simulationPlayerSchema,
  type Position,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE, seedFromString } from '@hoop-rush/test-fixtures';
import { classifyArchetype } from '../../domain/archetypes.ts';
import { creationResponsibility, finishingDemand } from '../../sim/offense.ts';
import { actionWeights, identityModifiers, passProbability, zonePrep } from '../../sim/usage.ts';
import { evaluateHoopLegacyDraftProspect } from './draft.ts';
import {
  HOOP_LEGACY_CREATION_RULES,
  HoopLegacyBuildError,
  createHoopLegacyProspect,
  deriveHoopLegacyTendencies,
  generateHoopLegacyDraftClass,
  hoopLegacyOverallOf,
  hoopLegacyRatingCap,
  hoopLegacyRatingPointCost,
  hoopLegacyStandardPresetBuild,
  hoopLegacyWeightRange,
  previewHoopLegacyBuild,
  type HoopLegacyBuildInput,
} from './prospect.ts';
import {
  estimateHoopLegacyDraftRange,
  estimateHoopLegacyPotential,
  scoutHoopLegacyProspect,
} from './scouting.ts';

const SEED = seedSchema.parse(seedFromString('hoop-legacy-prospect-acceptance'));

function ratingsAt(value: number): SimulationRatings {
  return Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, value])) as SimulationRatings;
}

function weakBuild(): HoopLegacyBuildInput {
  return {
    displayName: 'Raw Prospect',
    age: 21,
    positions: ['SG'],
    heightInches: 76,
    weightLbs: 190,
    ratings: ratingsAt(HOOP_LEGACY_CREATION_RULES.ratingBase),
  };
}

function sevenFootGuardBuild(): HoopLegacyBuildInput {
  const preset = hoopLegacyStandardPresetBuild();
  return {
    ...preset,
    displayName: 'Seven Foot Guard',
    positions: ['PG'],
    heightInches: 84,
    weightLbs: 260,
    ratings: { ...preset.ratings, speed: 88 },
  };
}

describe('hoop legacy creation rules', () => {
  it('accepts the affordable standard preset through the same validation path as a custom build', () => {
    const preview = previewHoopLegacyBuild(hoopLegacyStandardPresetBuild());

    expect(preview.valid).toBe(true);
    expect(preview.issues).toEqual([]);
    expect(preview.spent).toBeLessThanOrEqual(preview.budget);
    expect(preview.remaining).toBeGreaterThanOrEqual(0);
    expect(preview.spent + preview.remaining).toBe(preview.budget);
    expect(preview.overall).toBeGreaterThan(50);
    expect(preview.overall).toBeLessThan(90);
    expect(preview.ratingsCap.speed).toBe(HOOP_LEGACY_CREATION_RULES.ratingMaximum);
    expect(preview.effectiveRatings).toEqual(preview.purchasedRatings);
    expect(preview.physicalTradeoffs).toEqual([]);
    expect(preview.advisories).toEqual([]);
  });

  it('creates a deterministic simulation player and keeps the hidden ceiling out of the rating sheet', () => {
    const build = hoopLegacyStandardPresetBuild();
    const first = createHoopLegacyProspect({ build, seed: SEED });
    const second = createHoopLegacyProspect({ build, seed: SEED });

    expect(first).toEqual(second);
    expect(() => simulationPlayerSchema.parse(first.player)).not.toThrow();
    expect(first.player.playerId).toBe(first.prospectId);
    expect(first.player.ratings).toEqual(build.ratings);
    expect(first.truePotentialOverall).toBeGreaterThanOrEqual(first.overall);
    expect(first.player).not.toHaveProperty('potential');
    expect(first.archetype).toBeTruthy();
    expect(first.portraitId).toBe(assignedPortraitId({ playerId: first.player.playerId }));
  });

  it('keeps two otherwise identical builds apart only by the chosen tendency', () => {
    const low = createHoopLegacyProspect({
      build: hoopLegacyStandardPresetBuild({ tendencies: { shotRate: 12 } }),
      seed: SEED,
    });
    const high = createHoopLegacyProspect({
      build: hoopLegacyStandardPresetBuild({ tendencies: { shotRate: 38 } }),
      seed: SEED,
    });

    expect(high.player.ratings).toEqual(low.player.ratings);
    expect(high.overall).toBe(low.overall);
    expect(high.archetype).toBe(low.archetype);
    expect({ ...low.player, tendencies: high.player.tendencies }).toEqual(high.player);
    expect({ ...low.player.tendencies, shotRate: 38 }).toEqual(high.player.tendencies);
  });

  it('carries a chosen three-point tendency into creation scouting evidence', () => {
    const reluctant = createHoopLegacyProspect({
      build: hoopLegacyStandardPresetBuild({ tendencies: { threePointRate: 8 } }),
      seed: SEED,
    });
    const willing = createHoopLegacyProspect({
      build: hoopLegacyStandardPresetBuild({ tendencies: { threePointRate: 34 } }),
      seed: SEED,
    });

    const reluctantScout = scoutHoopLegacyProspect(reluctant);
    const willingScout = scoutHoopLegacyProspect(willing);
    expect(reluctantScout.strengths.map((strength) => strength.code)).not.toContain(
      'elite-spacing',
    );
    expect(reluctantScout.strengths.map((strength) => strength.code)).not.toContain('plus-spacing');
    expect(willingScout.strengths).toContainEqual({
      code: 'elite-spacing',
      evidence: [
        { field: 'threePoint', value: willing.player.ratings.threePoint },
        { field: 'threePointRate', value: 34 },
      ],
    });
  });

  it('feeds each playstyle tendency to the simulation consumer that reads it', () => {
    const prospect = createHoopLegacyProspect({
      build: hoopLegacyStandardPresetBuild(),
      seed: SEED,
    });
    const withTendencies = (tendencies: Partial<typeof prospect.player.tendencies>) => ({
      ...prospect.player,
      tendencies: { ...prospect.player.tendencies, ...tendencies },
    });

    // Shot volume: the tendency fallback branch of finishing demand.
    const lowDemand = finishingDemand(withTendencies({ shotRate: 12 }));
    const highDemand = finishingDemand(withTendencies({ shotRate: 38 }));
    expect(lowDemand.source).toBe('tendency');
    expect(highDemand.attemptsPer36 - lowDemand.attemptsPer36).toBeCloseTo(26 * 0.234, 6);

    // Rim pressure: rim share of the zone mix, three-point target untouched.
    const lowRim = zonePrep(withTendencies({ rimFrequency: 15 }), DEFAULT_ERA_SIM_PROFILE);
    const highRim = zonePrep(withTendencies({ rimFrequency: 55 }), DEFAULT_ERA_SIM_PROFILE);
    expect(highRim.base[0]).toBeGreaterThan(lowRim.base[0] ?? 0);
    expect(highRim.threePointTarget).toBeCloseTo(lowRim.threePointTarget, 9);
    expect(
      classifyArchetype(withTendencies({ usageRate: 10, threePointRate: 5, rimFrequency: 55 })),
    ).toBe('rimRunner');
    expect(
      classifyArchetype(withTendencies({ usageRate: 10, threePointRate: 5, rimFrequency: 15 })),
    ).not.toBe('rimRunner');

    // Three-point volume: the blended three-point target.
    const lowThree = zonePrep(withTendencies({ threePointRate: 5 }), DEFAULT_ERA_SIM_PROFILE);
    const highThree = zonePrep(withTendencies({ threePointRate: 45 }), DEFAULT_ERA_SIM_PROFILE);
    expect(highThree.threePointTarget - lowThree.threePointTarget).toBeCloseTo(0.14, 6);

    // Creating for others: pass probability and creation responsibility.
    expect(passProbability(withTendencies({ passRate: 40 }), 'isolation')).toBeGreaterThan(
      passProbability(withTendencies({ passRate: 10 }), 'isolation'),
    );
    expect(creationResponsibility(withTendencies({ passRate: 40 }))).toBeGreaterThan(
      creationResponsibility(withTendencies({ passRate: 10 })),
    );

    // Off-the-dribble creation: the isolation action weight.
    expect(actionWeights(withTendencies({ isolationRate: 24 }), identityModifiers)[0]).toBe(24);
    expect(actionWeights(withTendencies({ isolationRate: 4 }), identityModifiers)[0]).toBe(4);
  });

  it('records the portrait chosen during creation', () => {
    const build = hoopLegacyStandardPresetBuild();
    const derived = createHoopLegacyProspect({ build, seed: SEED });
    const chosen = createHoopLegacyProspect({
      build,
      seed: SEED,
      portraitId: 'portrait_000123',
    });

    expect(chosen.portraitId).toBe('portrait_000123');
    expect(chosen.player.playerId).toBe(derived.player.playerId);
    expect(chosen.overall).toBe(derived.overall);
  });

  it('rejects a portrait id that is not a published identity', () => {
    expect(() =>
      createHoopLegacyProspect({
        build: hoopLegacyStandardPresetBuild(),
        seed: SEED,
        portraitId: 'not-a-portrait' as never,
      }),
    ).toThrow();
  });

  it('rejects a build that spends beyond the creation budget', () => {
    const build = { ...weakBuild(), ratings: ratingsAt(90) };
    const preview = previewHoopLegacyBuild(build);

    expect(preview.valid).toBe(false);
    expect(preview.issues.some((issue) => issue.code === 'budget-exceeded')).toBe(true);
    expect(() => createHoopLegacyProspect({ build, seed: SEED })).toThrow(HoopLegacyBuildError);
  });

  it('rejects a rating beyond the global cap', () => {
    const build = {
      ...weakBuild(),
      ratings: { ...ratingsAt(40), threePoint: 91 },
    };
    const preview = previewHoopLegacyBuild(build);

    expect(preview.issues.some((issue) => issue.code === 'rating-out-of-range')).toBe(true);
  });

  it('creates a legal 7-foot point guard with heavier body trade-offs', () => {
    const build = sevenFootGuardBuild();
    const preview = previewHoopLegacyBuild(build);

    expect(preview.valid).toBe(true);
    expect(preview.issues).toEqual([]);
    expect(preview.absoluteBounds.heightInches).toEqual([59, 90]);
    expect(preview.physicalFrame.referenceWeightLbs).toBe(218);
    expect(preview.physicalFrame.weightOffsetLbs).toBe(42);
    expect(preview.ratingDeltas.strength).toBe(8);
    expect(preview.ratingDeltas.speed).toBe(-7);
    expect(preview.ratingDeltas.vertical).toBe(-4);
    expect(preview.effectiveRatings.strength).toBe(72);
    expect(preview.effectiveRatings.speed).toBe(81);
    expect(preview.effectiveRatings.vertical).toBe(68);
    expect(preview.overall).toBe(hoopLegacyOverallOf(preview.effectiveRatings, preview.positions));
    expect(preview.physicalTradeoffs.map((tradeoff) => tradeoff.rating)).toEqual([
      'strength',
      'speed',
      'vertical',
    ]);

    const prospect = createHoopLegacyProspect({ build, seed: SEED });
    expect(() => simulationPlayerSchema.parse(prospect.player)).not.toThrow();
    expect(prospect.player.heightInches).toBe(84);
    expect(prospect.player.weightLbs).toBe(260);
    expect(prospect.player.ratings).toEqual(preview.effectiveRatings);
    expect(prospect.player.tendencies).toEqual(preview.tendencies);
    expect(prospect.overall).toBe(preview.overall);
  });

  it('accepts a legal 4-foot-11 created rookie through the player schema', () => {
    const build: HoopLegacyBuildInput = {
      ...weakBuild(),
      displayName: 'Shortest Legal Guard',
      positions: ['PG'],
      heightInches: 59,
      weightLbs: 145,
    };
    const preview = previewHoopLegacyBuild(build);

    expect(preview.valid).toBe(true);
    expect(preview.issues).toEqual([]);
    expect(preview.absoluteBounds.heightInches).toEqual([59, 90]);
    expect(preview.advisories.map((advisory) => advisory.code)).toEqual(['atypical-height']);
    expect(preview.advisories[0]?.field).toBe('heightInches');
    expect(preview.physicalFrame.heightOffsetInches).toBe(59 - 76);
    expect(preview.effectiveRatings.strength).toBeLessThan(preview.purchasedRatings.strength);
    expect(preview.effectiveRatings.speed).toBeGreaterThan(preview.purchasedRatings.speed);

    const prospect = createHoopLegacyProspect({ build, seed: SEED });
    expect(() => simulationPlayerSchema.parse(prospect.player)).not.toThrow();
    expect(prospect.player.heightInches).toBe(59);
    expect(prospect.player.ratings).toEqual(preview.effectiveRatings);
    expect(scoutHoopLegacyProspect(prospect).heightInches).toBe(59);
    expect(createHoopLegacyProspect({ build, seed: SEED })).toEqual(prospect);
  });

  it('does not widen the generated draft class height range with the creation minimum', () => {
    const created = previewHoopLegacyBuild({ ...weakBuild(), heightInches: 59 });
    expect(created.valid).toBe(true);
    for (const position of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
      expect(HOOP_LEGACY_CREATION_RULES.heightInchesByPosition[position][0]).toBeGreaterThan(59);
    }
  });

  it('reports typical size as advisory guidance instead of a blocker', () => {
    const preview = previewHoopLegacyBuild({ ...sevenFootGuardBuild(), weightLbs: 300 });

    expect(preview.valid).toBe(true);
    expect(preview.issues).toEqual([]);
    expect(preview.advisories.map((advisory) => advisory.code)).toEqual([
      'atypical-height',
      'atypical-weight',
    ]);
    expect(preview.advisories.every((advisory) => advisory.message.length > 0)).toBe(true);
  });

  it('keeps only the global rating cap and absolute body bounds as hard limits', () => {
    expect(hoopLegacyRatingCap('speed', 88)).toBe(HOOP_LEGACY_CREATION_RULES.ratingMaximum);
    const tallCenter: HoopLegacyBuildInput = {
      ...weakBuild(),
      positions: ['C'],
      heightInches: 88,
      weightLbs: 235,
      ratings: { ...ratingsAt(40), speed: HOOP_LEGACY_CREATION_RULES.ratingMaximum },
    };
    const valid = previewHoopLegacyBuild(tallCenter);
    expect(valid.valid).toBe(true);
    expect(valid.issues).toEqual([]);
    expect(valid.effectiveRatings.speed).toBeLessThan(HOOP_LEGACY_CREATION_RULES.ratingMaximum);

    const cappedStrength = previewHoopLegacyBuild({
      ...sevenFootGuardBuild(),
      ratings: {
        ...ratingsAt(HOOP_LEGACY_CREATION_RULES.ratingBase),
        strength: HOOP_LEGACY_CREATION_RULES.ratingMaximum,
      },
    });
    expect(cappedStrength.valid).toBe(true);
    expect(cappedStrength.effectiveRatings.strength).toBe(HOOP_LEGACY_CREATION_RULES.ratingMaximum);
    expect(cappedStrength.ratingDeltas.strength).toBe(0);
    expect(
      cappedStrength.physicalTradeoffs.some((tradeoff) => tradeoff.rating === 'strength'),
    ).toBe(false);

    const shortHeight = previewHoopLegacyBuild({ ...weakBuild(), heightInches: 58 });
    expect(shortHeight.issues.some((issue) => issue.code === 'height-out-of-range')).toBe(true);
    const tallHeight = previewHoopLegacyBuild({ ...weakBuild(), heightInches: 91 });
    expect(tallHeight.issues.some((issue) => issue.code === 'height-out-of-range')).toBe(true);
    const lightWeight = previewHoopLegacyBuild({ ...weakBuild(), weightLbs: 119 });
    expect(lightWeight.issues.some((issue) => issue.code === 'weight-out-of-range')).toBe(true);
    const heavyWeight = previewHoopLegacyBuild({ ...weakBuild(), weightLbs: 401 });
    expect(heavyWeight.issues.some((issue) => issue.code === 'weight-out-of-range')).toBe(true);

    const wrongAge = previewHoopLegacyBuild({ ...weakBuild(), age: 17 });
    expect(wrongAge.issues.some((issue) => issue.code === 'age-out-of-range')).toBe(true);
  });

  it('does not let an extreme frame dominate the same purchased ratings', () => {
    const build = sevenFootGuardBuild();
    const neutral = previewHoopLegacyBuild({ ...build, weightLbs: 218 });
    const heavy = previewHoopLegacyBuild({ ...build, weightLbs: 300 });

    expect(neutral.valid).toBe(true);
    expect(heavy.valid).toBe(true);
    expect(heavy.effectiveRatings.speed).toBeLessThan(neutral.effectiveRatings.speed);
    expect(heavy.effectiveRatings.strength).toBeGreaterThan(neutral.effectiveRatings.strength);
    expect(heavy.overall).toBeLessThanOrEqual(neutral.overall);
  });

  it('computes a position-aware overall', () => {
    const ratings = ratingsAt(60);
    expect(hoopLegacyOverallOf(ratings, ['PG'])).toBe(60);
    expect(hoopLegacyOverallOf(ratings, ['C'])).toBe(60);
  });

  it('prices the next rating point and returns zero at the cap', () => {
    expect(hoopLegacyRatingPointCost(58)).toBe(1);
    expect(hoopLegacyRatingPointCost(59)).toBe(2);
    expect(hoopLegacyRatingPointCost(69)).toBe(3);
    expect(hoopLegacyRatingPointCost(79)).toBe(4);
    expect(hoopLegacyRatingPointCost(89)).toBe(6);
    expect(hoopLegacyRatingPointCost(HOOP_LEGACY_CREATION_RULES.ratingMaximum)).toBe(0);
  });
});

describe('hoop legacy scouting estimates', () => {
  it('reports potential and draft range as bounded estimates', () => {
    const prospect = createHoopLegacyProspect({
      build: hoopLegacyStandardPresetBuild(),
      seed: SEED,
    });
    const potential = estimateHoopLegacyPotential(prospect);
    const range = estimateHoopLegacyDraftRange(prospect);
    const report = scoutHoopLegacyProspect(prospect);

    expect(potential.low).toBeGreaterThanOrEqual(prospect.overall);
    expect(potential.high).toBeGreaterThanOrEqual(potential.low);
    expect(potential.label).toContain('estimate');
    expect(range.lowPick).toBeGreaterThanOrEqual(1);
    expect(range.highPick).toBeLessThanOrEqual(60);
    expect(range.highPick).toBeGreaterThanOrEqual(range.lowPick);
    expect(range.label).toContain('estimate');
    expect(report.estimateNote).toContain('estimate');
    expect(report.strengths.length).toBeGreaterThan(0);
    expect(report.weaknesses.some((finding) => finding.code === 'weak-interior-defense')).toBe(
      true,
    );
  });

  it('uses the effective ratings for simulation, scouting, and draft readiness', () => {
    const prospect = createHoopLegacyProspect({ build: sevenFootGuardBuild(), seed: SEED });
    const report = scoutHoopLegacyProspect(prospect);

    expect(report.overall).toBe(prospect.overall);
    expect(report.heightInches).toBe(84);
    expect(report.weightLbs).toBe(260);
    const athleticismEvidence =
      report.strengths.find((strength) => strength.code === 'athleticism')?.evidence ?? [];
    expect(
      athleticismEvidence.some(
        (entry) => entry.field === 'speed' && entry.value === prospect.player.ratings.speed,
      ),
    ).toBe(true);
    expect(
      athleticismEvidence.some(
        (entry) => entry.field === 'vertical' && entry.value === prospect.player.ratings.vertical,
      ),
    ).toBe(true);
    expect(prospect.player.ratings.speed).toBe(81);
    expect(prospect.player.ratings.strength).toBe(72);

    const evaluation = evaluateHoopLegacyDraftProspect({
      team: { franchiseId: 'franchise-test', roster: [] },
      prospect,
    });
    expect(evaluation.readiness).toBe(prospect.overall);
  });

  it('ranks a supplied draft class for a consensus draft range', () => {
    const prospect = createHoopLegacyProspect({
      build: hoopLegacyStandardPresetBuild(),
      seed: SEED,
    });
    const classProspects = [prospect, ...generateHoopLegacyDraftClass({ seed: SEED, size: 10 })];
    const range = estimateHoopLegacyDraftRange(prospect, { classProspects });

    expect(range.lowPick).toBeLessThanOrEqual(5);
    expect(range.highPick).toBeGreaterThan(range.lowPick);
    expect(range.tier).toBe('lottery');
    expect(range.label).toContain('estimate');
  });

  it('projects a stronger build earlier than a raw build', () => {
    const strong = createHoopLegacyProspect({
      build: hoopLegacyStandardPresetBuild(),
      seed: SEED,
    });
    const weak = createHoopLegacyProspect({ build: weakBuild(), seed: SEED });
    const strongRange = estimateHoopLegacyDraftRange(strong);
    const weakRange = estimateHoopLegacyDraftRange(weak);

    expect(strongRange.lowPick).toBeLessThan(weakRange.lowPick);
    expect(strong.overall).toBeGreaterThan(weak.overall);
  });

  it('flags real weaknesses from the build instead of inventing them', () => {
    const raw = createHoopLegacyProspect({ build: weakBuild(), seed: SEED });
    const report = scoutHoopLegacyProspect(raw);

    expect(report.weaknesses.some((finding) => finding.code === 'no-three-point-range')).toBe(true);
    expect(report.weaknesses.some((finding) => finding.code === 'low-athleticism')).toBe(true);
    expect(report.strengths).toEqual([]);
  });
});

describe('hoop legacy generated prospects', () => {
  it('keeps the seeded generated frames unchanged by the wider creation height minimum', () => {
    const frames = generateHoopLegacyDraftClass({ seed: SEED, size: 30 }).map((prospect) => [
      prospect.player.heightInches,
      prospect.player.weightLbs,
    ]);

    // Pinned before the 4'11" creation minimum. Generator bounds stay per position.
    expect(seasonDigestHex(canonicalJson(frames))).toBe('b23da07b68d794b7d17eba09098a150b');
    expect(frames.every(([height]) => (height ?? 60) > 59)).toBe(true);
  });

  it('generates a deterministic, legal seeded class with controlled sizes', () => {
    const first = generateHoopLegacyDraftClass({ seed: SEED, size: 30 });
    const second = generateHoopLegacyDraftClass({ seed: SEED, size: 30 });

    expect(first).toEqual(second);
    expect(first).toHaveLength(30);
    expect(new Set(first.map((prospect) => prospect.prospectId)).size).toBe(30);
    for (const prospect of first) {
      expect(() => simulationPlayerSchema.parse(prospect.player)).not.toThrow();
      expect(prospect.player.positions.length).toBeGreaterThanOrEqual(1);
      expect(prospect.truePotentialOverall).toBeGreaterThanOrEqual(prospect.overall);
      const position = prospect.player.positions[0] as Position;
      const heightRange = HOOP_LEGACY_CREATION_RULES.heightInchesByPosition[position];
      expect(prospect.player.heightInches).toBeGreaterThanOrEqual(heightRange[0]);
      expect(prospect.player.heightInches).toBeLessThanOrEqual(heightRange[1]);
      const weightRange = hoopLegacyWeightRange(prospect.player.heightInches ?? 76);
      expect(prospect.player.weightLbs).toBeGreaterThanOrEqual(weightRange[0]);
      expect(prospect.player.weightLbs).toBeLessThanOrEqual(weightRange[1]);
      for (const key of REQUIRED_RATING_KEYS) {
        expect(prospect.player.ratings[key]).toBeGreaterThanOrEqual(1);
        expect(prospect.player.ratings[key]).toBeLessThanOrEqual(
          HOOP_LEGACY_CREATION_RULES.ratingMaximum,
        );
      }
      expect(prospect.overall).toBe(
        hoopLegacyOverallOf(prospect.player.ratings, prospect.player.positions),
      );
      expect(prospect.player.tendencies).toEqual(
        deriveHoopLegacyTendencies(prospect.player.ratings, prospect.player.positions),
      );
    }

    const averageHeight = (positions: readonly Position[]): number => {
      const prospects = first.filter((prospect) =>
        positions.includes(prospect.player.positions[0] as Position),
      );
      return (
        prospects.reduce((total, prospect) => total + (prospect.player.heightInches ?? 0), 0) /
        Math.max(1, prospects.length)
      );
    };
    expect(averageHeight(['C'])).toBeGreaterThan(averageHeight(['PG', 'SG']));
  });

  it('produces different seeded prospects for different universes', () => {
    const otherSeed = seedSchema.parse(seedFromString('hoop-legacy-prospect-other'));
    const first = generateHoopLegacyDraftClass({ seed: SEED, size: 3 });
    const second = generateHoopLegacyDraftClass({ seed: otherSeed, size: 3 });

    expect(first.map((prospect) => prospect.prospectId)).not.toEqual(
      second.map((prospect) => prospect.prospectId),
    );
  });
});

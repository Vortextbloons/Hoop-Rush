import { describe, expect, it } from 'bun:test';
import {
  REQUIRED_RATING_KEYS,
  assignedPortraitId,
  seedSchema,
  simulationPlayerSchema,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { seedFromString } from '@hoop-rush/test-fixtures';
import {
  HOOP_LEGACY_CREATION_RULES,
  HoopLegacyBuildError,
  createHoopLegacyProspect,
  generateHoopLegacyDraftClass,
  hoopLegacyOverallOf,
  hoopLegacyRatingCap,
  hoopLegacyRatingPointCost,
  hoopLegacyStandardPresetBuild,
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
    expect(preview.ratingsCap.speed).toBeLessThanOrEqual(HOOP_LEGACY_CREATION_RULES.ratingMaximum);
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

  it('enforces height, weight, and position physical eligibility', () => {
    const wrongHeight = previewHoopLegacyBuild({
      ...weakBuild(),
      positions: ['PG'],
      heightInches: 88,
      weightLbs: 220,
    });
    expect(wrongHeight.issues.some((issue) => issue.code === 'height-ineligible')).toBe(true);

    const wrongWeight = previewHoopLegacyBuild({
      ...weakBuild(),
      heightInches: 76,
      weightLbs: 300,
    });
    expect(wrongWeight.issues.some((issue) => issue.code === 'weight-height-ineligible')).toBe(
      true,
    );

    const wrongAge = previewHoopLegacyBuild({ ...weakBuild(), age: 17 });
    expect(wrongAge.issues.some((issue) => issue.code === 'age-out-of-range')).toBe(true);
  });

  it('applies the physical speed cap to tall builds', () => {
    const cap = hoopLegacyRatingCap('speed', 88);
    const build: HoopLegacyBuildInput = {
      ...weakBuild(),
      positions: ['C'],
      heightInches: 88,
      weightLbs: 235,
      ratings: { ...ratingsAt(40), speed: cap + 1 },
    };
    const preview = previewHoopLegacyBuild(build);

    expect(preview.issues.some((issue) => issue.code === 'rating-physical-cap')).toBe(true);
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
  it('generates a deterministic, legal seeded class', () => {
    const first = generateHoopLegacyDraftClass({ seed: SEED, size: 8 });
    const second = generateHoopLegacyDraftClass({ seed: SEED, size: 8 });

    expect(first).toEqual(second);
    expect(first).toHaveLength(8);
    expect(new Set(first.map((prospect) => prospect.prospectId)).size).toBe(8);
    for (const prospect of first) {
      expect(() => simulationPlayerSchema.parse(prospect.player)).not.toThrow();
      expect(prospect.player.positions.length).toBeGreaterThanOrEqual(1);
      expect(prospect.truePotentialOverall).toBeGreaterThanOrEqual(prospect.overall);
    }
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

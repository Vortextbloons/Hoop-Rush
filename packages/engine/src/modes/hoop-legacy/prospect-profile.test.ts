import { describe, expect, it } from 'bun:test';
import {
  REQUIRED_RATING_KEYS,
  seasonKeySchema,
  seedSchema,
  type Position,
} from '@hoop-rush/data-contracts';
import { seedFromString } from '@hoop-rush/test-fixtures';
import {
  HOOP_LEGACY_RISE_BACKGROUND_RULES,
  HOOP_LEGACY_RISE_BACKGROUNDS,
  HOOP_LEGACY_RISE_PROFILE_RULES,
  hoopLegacyRiseAttributeCaps,
  hoopLegacyRiseBackgroundProfile,
  hoopLegacyRisePathCatalog,
  resolveHoopLegacyRiseInput,
  type HoopLegacyRiseBackground,
  type HoopLegacyRisePathCatalog,
} from './prospect-profile.ts';
import {
  HOOP_LEGACY_CREATION_RULES,
  createHoopLegacyProspect,
  hoopLegacyStandardPresetBuild,
  hoopLegacyOverallOf,
  previewHoopLegacyBuild,
  type HoopLegacyBuildInput,
} from './prospect.ts';

const SEED = seedSchema.parse(seedFromString('hoop-legacy-rise-profile'));

const HOOP_LEGACY_RISE_BACKGROUND_RULES_AGE: Readonly<Record<HoopLegacyRiseBackground, number>> = {
  'high-school': 18,
  college: 20,
  'g-league': 21,
  euroleague: 22,
};

/**
 * A build that starts exactly on the path's projected baseline for its own body,
 * so it is the build the builder offers for free before any purchased points.
 */
function riseBuild(
  background: HoopLegacyRiseBackground,
  overrides: Partial<HoopLegacyBuildInput> = {},
): HoopLegacyBuildInput {
  const age = overrides.age ?? HOOP_LEGACY_RISE_BACKGROUND_RULES_AGE[background];
  const positions: readonly Position[] = overrides.positions ?? ['SG'];
  const heightInches = overrides.heightInches ?? 78;
  const weightLbs = overrides.weightLbs ?? 205;
  const profile = hoopLegacyRiseBackgroundProfile({
    background,
    age,
    positions,
    heightInches,
    weightLbs,
  });
  return {
    displayName: 'Rise Rookie',
    age,
    positions,
    heightInches,
    weightLbs,
    ratings: { ...profile.baselineRatings },
    ...overrides,
    rise: overrides.rise ?? { background, age },
  };
}

const RISE_PATH_CLASSIFICATIONS: Readonly<
  Record<HoopLegacyRiseBackground, 'amateur' | 'professional-development' | 'professional-overseas'>
> = {
  'high-school': 'amateur',
  college: 'amateur',
  'g-league': 'professional-development',
  euroleague: 'professional-overseas',
};

/** Durable profile names saved with a prospect; season labels never replace these. */
const CANONICAL_PROFILE_LABELS: Readonly<Record<HoopLegacyRiseBackground, string>> = {
  'high-school': 'High School',
  college: 'College',
  'g-league': 'G League',
  euroleague: 'EuroLeague',
};

/** Shipped starting seasons and the professional-path names each one shows. */
const SHIPPED_START_SEASONS = [
  ['1999-00', 'U.S. Minor-League Pro', 'FIBA EuroLeague'],
  ['2009-10', 'NBA D-League', 'EuroLeague'],
  ['2018-19', 'NBA G League', 'EuroLeague'],
  ['2025-26', 'NBA G League', 'EuroLeague'],
] as const;

function seasonKeyOf(value: string) {
  return seasonKeySchema.parse(value);
}

function risePathLabel(
  catalog: HoopLegacyRisePathCatalog,
  background: HoopLegacyRiseBackground,
): string {
  const path = catalog.paths.find((candidate) => candidate.id === background);
  if (path === undefined) throw new Error(`expected a ${background} path`);
  return path.label;
}

describe('hoop legacy rise path catalog', () => {
  it('offers all four canonical paths for every shipped starting season', () => {
    for (const [seasonKey] of SHIPPED_START_SEASONS) {
      const catalog = hoopLegacyRisePathCatalog(seasonKeyOf(seasonKey));
      expect(catalog.version).toBe(1);
      expect(catalog.seasonKey).toBe(seasonKeyOf(seasonKey));
      expect(catalog.paths.map((path) => path.id)).toEqual([...HOOP_LEGACY_RISE_BACKGROUNDS]);
    }
  });

  it('labels the professional paths for every shipped starting season', () => {
    for (const [seasonKey, gLeagueLabel, euroLeagueLabel] of SHIPPED_START_SEASONS) {
      const catalog = hoopLegacyRisePathCatalog(seasonKeyOf(seasonKey));
      expect(risePathLabel(catalog, 'high-school')).toBe('High School');
      expect(risePathLabel(catalog, 'college')).toBe('College');
      expect(risePathLabel(catalog, 'g-league')).toBe(gLeagueLabel);
      expect(risePathLabel(catalog, 'euroleague')).toBe(euroLeagueLabel);
    }
  });

  it('renames a professional path at each supported season boundary', () => {
    const gLeague = (seasonKey: string) =>
      risePathLabel(hoopLegacyRisePathCatalog(seasonKeyOf(seasonKey)), 'g-league');
    expect(gLeague('2000-01')).toBe('U.S. Minor-League Pro');
    expect(gLeague('2001-02')).toBe('NBA D-League');
    expect(gLeague('2016-17')).toBe('NBA D-League');
    expect(gLeague('2017-18')).toBe('NBA G League');

    const euroLeague = (seasonKey: string) =>
      risePathLabel(hoopLegacyRisePathCatalog(seasonKeyOf(seasonKey)), 'euroleague');
    expect(euroLeague('1999-00')).toBe('FIBA EuroLeague');
    expect(euroLeague('2000-01')).toBe('EuroLeague');
  });

  it('keeps canonical IDs, evidence, classifications, and saved profile facts unchanged', () => {
    const catalog = hoopLegacyRisePathCatalog(seasonKeyOf('1999-00'));
    for (const path of catalog.paths) {
      const rules = HOOP_LEGACY_RISE_BACKGROUND_RULES[path.id];
      expect(path.classification).toBe(RISE_PATH_CLASSIFICATIONS[path.id]);
      expect(path.evidence).toBe(rules.evidence);
      expect(path.readinessNote).toBe(rules.readinessNote);

      const profile = hoopLegacyRiseBackgroundProfile({
        background: path.id,
        age: HOOP_LEGACY_RISE_BACKGROUND_RULES_AGE[path.id],
        positions: ['SF'],
      });
      expect(profile.background).toBe(path.id);
      // The season rename is display-only; the saved profile keeps its canonical label.
      expect(profile.backgroundLabel).toBe(CANONICAL_PROFILE_LABELS[path.id]);
      expect(profile.evidence).toBe(path.evidence);
      expect(profile.readinessNote).toBe(path.readinessNote);
    }
  });
});

describe('hoop legacy rise background profile', () => {
  it('gives each background a distinct starting skill mix at the same age', () => {
    const age = 21;
    const profiles = HOOP_LEGACY_RISE_BACKGROUNDS.map((background) =>
      hoopLegacyRiseBackgroundProfile({ background, age, positions: ['SF'] }),
    );
    const signatures = profiles.map((profile) =>
      REQUIRED_RATING_KEYS.map((key) => profile.baselineRatings[key]).join(','),
    );
    expect(new Set(signatures).size).toBe(profiles.length);
  });

  it('keeps the standout tool inside a ready skill group for the path', () => {
    const college = hoopLegacyRiseBackgroundProfile({
      background: 'college',
      age: 20,
      positions: ['SF'],
    });
    expect([
      'midrange',
      'threePoint',
      'freeThrow',
      'perimeterDefense',
      'interiorDefense',
      'steal',
      'block',
      'defensiveIq',
    ]).toContain(college.standoutTool);

    const gleague = hoopLegacyRiseBackgroundProfile({
      background: 'g-league',
      age: 21,
      positions: ['PG'],
    });
    expect([
      'insideScoring',
      'closeShot',
      'midrange',
      'ballHandling',
      'passing',
      'offensiveIq',
    ]).toContain(gleague.standoutTool);
  });

  it('honors a requested standout tool that belongs to the path', () => {
    const requested = hoopLegacyRiseBackgroundProfile({
      background: 'college',
      age: 20,
      positions: ['SF'],
      standoutTool: 'threePoint',
    });
    expect(requested.standoutTool).toBe('threePoint');
  });

  it('starts younger prospects lower with a longer runway to the same ceiling', () => {
    const young = hoopLegacyRiseBackgroundProfile({
      background: 'high-school',
      age: 18,
      positions: ['SG'],
    });
    const older = hoopLegacyRiseBackgroundProfile({
      background: 'high-school',
      age: 19,
      positions: ['SG'],
    });
    expect(young.ageRunway).toBeGreaterThan(older.ageRunway);
    expect(young.baselineRatings.threePoint).toBeLessThan(older.baselineRatings.threePoint);
  });

  it('moves physical ceilings with the frame and skill ceilings with the position', () => {
    const pointGuard = hoopLegacyRiseBackgroundProfile({
      background: 'college',
      age: 20,
      positions: ['PG'],
      heightInches: 74,
      weightLbs: 180,
    });
    const center = hoopLegacyRiseBackgroundProfile({
      background: 'college',
      age: 20,
      positions: ['C'],
      heightInches: 86,
      weightLbs: 250,
    });
    expect(center.attributeCaps.interiorDefense).toBeGreaterThan(
      pointGuard.attributeCaps.interiorDefense,
    );
    expect(pointGuard.attributeCaps.ballHandling).toBeGreaterThan(
      center.attributeCaps.ballHandling,
    );
    expect(center.attributeCaps.strength).toBeGreaterThan(pointGuard.attributeCaps.strength);
  });

  it('lets a high cap exceed the legacy 90 builder ceiling where the path allows it', () => {
    const profile = hoopLegacyRiseBackgroundProfile({
      background: 'college',
      age: 18,
      positions: ['SG'],
      heightInches: 78,
      weightLbs: 205,
    });
    const top = Math.max(...REQUIRED_RATING_KEYS.map((key) => profile.attributeCaps[key]));
    expect(top).toBeGreaterThan(HOOP_LEGACY_CREATION_RULES.ratingMaximum);
    expect(top).toBeLessThanOrEqual(HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum);
  });
});

describe('hoop legacy cap breakers', () => {
  it('adds exactly one point to one chosen cap and changes nothing else', () => {
    const profile = hoopLegacyRiseBackgroundProfile({
      background: 'high-school',
      age: 18,
      positions: ['SG'],
    });
    const base = hoopLegacyRiseAttributeCaps(profile);
    const broken = hoopLegacyRiseAttributeCaps(profile, ['threePoint']);
    expect(broken.threePoint).toBe(base.threePoint + 1);
    for (const key of REQUIRED_RATING_KEYS) {
      if (key === 'threePoint') continue;
      expect(broken[key]).toBe(base[key]);
    }
  });

  it('stacks three breakers on one attribute without touching current ratings', () => {
    const profile = hoopLegacyRiseBackgroundProfile({
      background: 'high-school',
      age: 18,
      positions: ['SG'],
    });
    const base = hoopLegacyRiseAttributeCaps(profile);
    const stacked = hoopLegacyRiseAttributeCaps(profile, [
      'threePoint',
      'threePoint',
      'threePoint',
    ]);
    expect(stacked.threePoint).toBe(base.threePoint + 3);
    expect(profile.baselineRatings).toEqual(
      hoopLegacyRiseBackgroundProfile({ background: 'high-school', age: 18, positions: ['SG'] })
        .baselineRatings,
    );
  });

  it('never exceeds the absolute rating maximum', () => {
    const profile = hoopLegacyRiseBackgroundProfile({
      background: 'college',
      age: 18,
      positions: ['SG'],
    });
    const atMax = {
      ...profile,
      attributeCaps: {
        ...profile.attributeCaps,
        threePoint: HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum,
      },
    };
    const capped = hoopLegacyRiseAttributeCaps(atMax, ['threePoint']);
    expect(capped.threePoint).toBe(HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum);
  });
});

describe('hoop legacy rise input validation', () => {
  it('rejects an unsupported background and an age outside the path window', () => {
    const unknown = resolveHoopLegacyRiseInput({ background: 'aau' as never, age: 20 }, ['SG']);
    expect(unknown.valid).toBe(false);
    expect(unknown.issues.some((issue) => issue.code === 'background-unknown')).toBe(true);

    const tooYoung = resolveHoopLegacyRiseInput({ background: 'euroleague', age: 18 }, ['SG']);
    expect(tooYoung.issues.some((issue) => issue.code === 'age-outside-background-range')).toBe(
      true,
    );

    const tooOld = resolveHoopLegacyRiseInput({ background: 'high-school', age: 23 }, ['SG']);
    expect(tooOld.issues.some((issue) => issue.code === 'age-outside-background-range')).toBe(true);
  });

  it('accepts stacked breakers and rejects only a fourth allocation', () => {
    const stacked = resolveHoopLegacyRiseInput(
      { background: 'college', age: 20, capBreakers: ['threePoint', 'threePoint', 'threePoint'] },
      ['SG'],
    );
    expect(stacked.issues).toEqual([]);
    expect(stacked.valid).toBe(true);
    expect(stacked.capBreakers).toEqual(['threePoint', 'threePoint', 'threePoint']);

    const tooMany = resolveHoopLegacyRiseInput(
      {
        background: 'college',
        age: 20,
        capBreakers: ['threePoint', 'threePoint', 'threePoint', 'threePoint'],
      },
      ['SG'],
    );
    expect(tooMany.issues.some((issue) => issue.code === 'breaker-count')).toBe(true);
  });

  it('rejects a stacked breaker that cannot add a full point at the ceiling', () => {
    // A high-school center's frame already reaches strength 98, one below the
    // absolute maximum, so only one of three stacked breakers can buy a point.
    const context = { age: 18, heightInches: 84, weightLbs: 260 };
    const profile = hoopLegacyRiseBackgroundProfile({
      background: 'high-school',
      age: 18,
      positions: ['C'],
      heightInches: 84,
      weightLbs: 260,
    });
    expect(profile.attributeCaps.strength).toBe(
      HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum - 1,
    );

    const single = resolveHoopLegacyRiseInput(
      { background: 'high-school', age: 18, capBreakers: ['strength'] },
      ['C'],
      context,
    );
    expect(single.issues).toEqual([]);
    expect(single.capBreakers).toEqual(['strength']);

    const stacked = resolveHoopLegacyRiseInput(
      { background: 'high-school', age: 18, capBreakers: ['strength', 'strength', 'strength'] },
      ['C'],
      context,
    );
    expect(stacked.issues.filter((issue) => issue.code === 'breaker-at-ceiling')).toHaveLength(1);
    expect(stacked.valid).toBe(false);
  });

  it('validates a Rise age that disagrees with the build age instead of preferring one', () => {
    const mismatched = resolveHoopLegacyRiseInput({ background: 'college', age: 23 }, ['SG'], {
      age: 20,
    });
    expect(mismatched.issues.some((issue) => issue.code === 'age-mismatch')).toBe(true);
    expect(mismatched.age).toBe(20);

    const agreed = resolveHoopLegacyRiseInput({ background: 'college', age: 20 }, ['SG'], {
      age: 20,
    });
    expect(agreed.issues).toEqual([]);
    expect(agreed.age).toBe(20);
  });
});

describe('hoop legacy rise build preview', () => {
  it('reports per-attribute current ratings and caps with a standout tool', () => {
    const build = riseBuild('college');
    const preview = previewHoopLegacyBuild(build);
    expect(preview.valid).toBe(true);
    expect(preview.rise).not.toBeNull();
    if (preview.rise === null) throw new Error('expected a rise preview');
    expect(preview.rise.background).toBe('college');
    expect(preview.rise.attributes).toHaveLength(REQUIRED_RATING_KEYS.length);
    expect(preview.rise.capBreakersRemaining).toBe(3);
    expect(preview.rise.standoutTool.length).toBeGreaterThan(0);
    for (const entry of preview.rise.attributes) {
      expect(entry.cap).toBeGreaterThanOrEqual(entry.base);
      expect(entry.cap).toBeGreaterThan(entry.effective);
      expect(entry.minimum).toBe(HOOP_LEGACY_CREATION_RULES.ratingMinimum);
      expect(entry.maximum).toBe(preview.ratingLimits[entry.rating].maximum);
      expect(entry.maximum + preview.ratingDeltas[entry.rating]).toBeLessThanOrEqual(entry.cap);
    }
  });

  it('limits rookie purchases separately from development and breaker allocations', () => {
    for (const [background, budget, standout, secondary] of [
      ['high-school', 250, 76, 72],
      ['college', 200, 80, 72],
      ['g-league', 200, 79, 73],
      ['euroleague', 175, 81, 75],
    ] as const) {
      const build = riseBuild(background, { rise: { background, standoutTool: 'threePoint' } });
      const preview = previewHoopLegacyBuild(build);
      expect(preview.budget).toBe(budget);
      expect(hoopLegacyOverallOf(preview.ratingsCap, build.positions)).toBeGreaterThanOrEqual(85);
      expect(preview.ratingLimits.threePoint.maximum).toBe(standout);
      expect(preview.ratingLimits.midrange.maximum).toBeLessThanOrEqual(secondary);
      const withBreaker = previewHoopLegacyBuild({
        ...build,
        rise: { ...build.rise, background, capBreakers: ['threePoint'] },
      });
      expect(withBreaker.ratingsCap.threePoint).toBe(preview.ratingsCap.threePoint + 1);
      expect(withBreaker.ratingLimits).toEqual(preview.ratingLimits);
      const over = previewHoopLegacyBuild({
        ...build,
        ratings: { ...build.ratings, threePoint: standout + 1 },
      });
      expect(over.issues.some((issue) => issue.code === 'rating-cap-exceeded')).toBe(true);
      const maxed = previewHoopLegacyBuild({
        ...build,
        ratings: Object.fromEntries(
          REQUIRED_RATING_KEYS.map((key) => [key, preview.ratingLimits[key].maximum]),
        ) as typeof build.ratings,
      });
      expect(maxed.issues.some((issue) => issue.code === 'budget-exceeded')).toBe(true);
    }
  });

  it('starts every modern path build legal and free at its own projected baseline', () => {
    const bodies: Array<readonly [number, number]> = [
      [76, 198],
      [84, 260],
      [72, 170],
      [90, 400],
    ];
    for (const background of HOOP_LEGACY_RISE_BACKGROUNDS) {
      for (const [heightInches, weightLbs] of bodies) {
        const build = riseBuild(background, { heightInches, weightLbs });
        const preview = previewHoopLegacyBuild(build);
        expect(preview.issues).toEqual([]);
        expect(preview.valid).toBe(true);
        expect(preview.spent).toBe(0);
        if (preview.rise === null) throw new Error('expected a rise preview');
        expect(preview.effectiveRatings).toEqual(preview.rise.effectiveBaseline);
        for (const key of REQUIRED_RATING_KEYS) {
          // The cap is a rule on the rating the simulation uses.
          expect(preview.ratingsCap[key]).toBeGreaterThanOrEqual(preview.effectiveRatings[key]);
        }
      }
    }
  });

  it('charges exactly one effective point above the baseline and nothing inside it', () => {
    const build = riseBuild('college');
    const base = previewHoopLegacyBuild(build);
    const raised = previewHoopLegacyBuild({
      ...build,
      ratings: { ...build.ratings, threePoint: build.ratings.threePoint + 1 },
    });
    expect(raised.valid).toBe(true);
    expect(raised.effectiveRatings.threePoint).toBe(base.effectiveRatings.threePoint + 1);
    expect(raised.ratingsCost.threePoint).toBeGreaterThan(0);

    // Lowering below the projected starting profile is free, never a refund.
    const lowered = previewHoopLegacyBuild({
      ...build,
      ratings: { ...build.ratings, threePoint: build.ratings.threePoint - 3 },
    });
    expect(lowered.valid).toBe(true);
    expect(lowered.spent).toBe(0);
  });

  it('rejects a heavy-frame no-op instead of charging for it', () => {
    // At 84 in / 260 lb the frame already supplies strength; spending a point
    // the frame cannot express must not be accepted or billed.
    const build = riseBuild('high-school', { positions: ['C'], heightInches: 84, weightLbs: 260 });
    const preview = previewHoopLegacyBuild(build);
    if (preview.rise === null) throw new Error('expected a rise preview');
    const limits = preview.ratingLimits.strength;
    const noop = previewHoopLegacyBuild({
      ...build,
      ratings: { ...build.ratings, strength: limits.maximum + 1 },
    });
    expect(noop.valid).toBe(false);
    expect(
      noop.issues.some(
        (issue) => issue.code === 'rating-cap-exceeded' || issue.code === 'rating-wasted',
      ),
    ).toBe(true);

    const atLimit = previewHoopLegacyBuild({
      ...build,
      ratings: { ...build.ratings, strength: limits.maximum },
    });
    expect(atLimit.issues).toEqual([]);
    expect(atLimit.effectiveRatings.strength).toBeLessThanOrEqual(atLimit.ratingsCap.strength);
  });

  it('enforces the cap on the effective rating for both frame signs', () => {
    // Negative frame: a frame that lowers speed must not block a legal cap-level
    // gain, and a frame that raises strength must not let the stored cap slip.
    const pointGuard = riseBuild('college', {
      positions: ['PG'],
      heightInches: 78,
      weightLbs: 215,
    });
    const guardPreview = previewHoopLegacyBuild(pointGuard);
    if (guardPreview.rise === null) throw new Error('expected a rise preview');
    const speedLimit = guardPreview.ratingLimits.speed;
    expect(guardPreview.physicalFrame.weightOffsetLbs).toBeGreaterThan(0);
    const speedAtLimit = previewHoopLegacyBuild({
      ...pointGuard,
      ratings: { ...pointGuard.ratings, speed: speedLimit.maximum },
    });
    expect(speedAtLimit.issues).toEqual([]);
    expect(speedAtLimit.effectiveRatings.speed).toBe(72);

    // Positive frame: strength is raised by the frame, so the entered maximum is
    // below the cap and the effective value still lands exactly on it.
    const center = riseBuild('college', { positions: ['C'], heightInches: 84, weightLbs: 260 });
    const centerPreview = previewHoopLegacyBuild(center);
    if (centerPreview.rise === null) throw new Error('expected a rise preview');
    const strengthLimit = centerPreview.ratingLimits.strength;
    expect(centerPreview.ratingDeltas.strength).toBeGreaterThan(0);
    expect(strengthLimit.maximum).toBeLessThan(centerPreview.ratingsCap.strength);
    const strengthAtLimit = previewHoopLegacyBuild({
      ...center,
      ratings: { ...center.ratings, strength: strengthLimit.maximum },
    });
    expect(strengthAtLimit.issues).toEqual([]);
    expect(strengthAtLimit.effectiveRatings.strength).toBe(72);
    const overLimit = previewHoopLegacyBuild({
      ...center,
      ratings: { ...center.ratings, strength: strengthLimit.maximum + 1 },
    });
    expect(overLimit.issues.some((issue) => issue.code === 'rating-cap-exceeded')).toBe(true);
  });

  it('stacks three breakers on one attribute through the preview without moving current ratings', () => {
    const build = riseBuild('college');
    const plain = previewHoopLegacyBuild(build);
    const stacked = previewHoopLegacyBuild({
      ...build,
      rise: {
        background: 'college',
        age: 20,
        capBreakers: ['threePoint', 'threePoint', 'threePoint'],
      },
    });
    expect(stacked.issues).toEqual([]);
    expect(stacked.valid).toBe(true);
    if (plain.rise === null || stacked.rise === null) throw new Error('expected rise previews');
    expect(stacked.ratingsCap.threePoint).toBe(plain.ratingsCap.threePoint + 3);
    expect(stacked.rise.capBreakers).toEqual(['threePoint', 'threePoint', 'threePoint']);
    expect(stacked.rise.capBreakersRemaining).toBe(0);
    // A cap-only change leaves current ratings, overall, tendencies, and budget alone.
    expect(stacked.effectiveRatings).toEqual(plain.effectiveRatings);
    expect(stacked.overall).toBe(plain.overall);
    expect(stacked.tendencies).toEqual(plain.tendencies);
    expect(stacked.spent).toBe(plain.spent);
    expect(stacked.ratingsCost).toEqual(plain.ratingsCost);
  });

  it('rejects a fourth breaker and a breaker with no room at the ceiling', () => {
    const build = riseBuild('college');
    const baseRise = { background: 'college' as const, age: 20 };
    const fourth = previewHoopLegacyBuild({
      ...build,
      rise: {
        ...baseRise,
        capBreakers: ['threePoint', 'threePoint', 'threePoint', 'threePoint'],
      },
    });
    expect(fourth.issues.some((issue) => issue.code === 'rise-breaker-count')).toBe(true);

    const center = riseBuild('high-school', {
      positions: ['C'],
      heightInches: 84,
      weightLbs: 260,
    });
    const exhausted = previewHoopLegacyBuild({
      ...center,
      rise: {
        background: 'high-school',
        age: 18,
        capBreakers: ['strength', 'strength', 'strength'],
      },
    });
    expect(exhausted.issues.some((issue) => issue.code === 'rise-breaker-at-ceiling')).toBe(true);
  });

  it('rejects a Rise age that disagrees with the build age', () => {
    const build = riseBuild('college');
    const mismatch = previewHoopLegacyBuild({
      ...build,
      rise: { background: 'college', age: 22 },
    });
    expect(mismatch.issues.some((issue) => issue.code === 'rise-age-mismatch')).toBe(true);

    const outside = previewHoopLegacyBuild({
      ...build,
      age: 23,
      rise: { background: 'high-school', age: 23 },
    });
    expect(outside.issues.some((issue) => issue.code === 'rise-age-outside-range')).toBe(true);
  });

  it('leaves legacy builds unchanged when the Rise input is omitted', () => {
    const legacy = previewHoopLegacyBuild(hoopLegacyStandardPresetBuild());
    expect(legacy.rise).toBeNull();
    expect(legacy.ratingsCap.speed).toBe(HOOP_LEGACY_CREATION_RULES.ratingMaximum);
    expect(legacy.ratingLimits.speed.maximum).toBe(HOOP_LEGACY_CREATION_RULES.ratingMaximum);
    expect(legacy.spent).toBe(
      REQUIRED_RATING_KEYS.reduce((total, key) => total + legacy.ratingsCost[key], 0),
    );
  });

  it('persists caps, the stacked breakers, and one starting age on the prospect', () => {
    const build = riseBuild('g-league', {
      rise: { background: 'g-league', age: 21, capBreakers: ['speed', 'speed'] },
    });
    const preview = previewHoopLegacyBuild(build);
    const prospect = createHoopLegacyProspect({ build, seed: SEED });
    expect(prospect.developmentCaps).toEqual(preview.ratingsCap);
    expect(prospect.riseProfile?.background).toBe('g-league');
    expect(prospect.riseProfile?.developmentCaps).toEqual(preview.ratingsCap);
    expect(prospect.riseProfile?.capBreakers).toEqual(['speed', 'speed']);
    // Build age, Rise fact age, and development input all agree.
    expect(prospect.age).toBe(21);
    expect(prospect.riseProfile?.age).toBe(prospect.age);
    expect(createHoopLegacyProspect({ build, seed: SEED })).toEqual(prospect);
  });

  it('records the explicit primary while the playable set stays canonical', () => {
    const build = riseBuild('college', { positions: ['SG', 'PG'] });
    const prospect = createHoopLegacyProspect({ build, seed: SEED });
    expect(prospect.player.positions).toEqual(['PG', 'SG']);
    expect(prospect.primaryPosition).toBe('SG');

    const single = createHoopLegacyProspect({
      build: riseBuild('college', { positions: ['SG'] }),
      seed: SEED,
    });
    expect(single.player.positions).toEqual(['SG']);
    expect(single.primaryPosition).toBe('SG');
  });
});

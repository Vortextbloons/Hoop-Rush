import { describe, expect, it } from 'bun:test';
import {
  REQUIRED_RATING_KEYS,
  seedSchema,
  simulationPlayerSchema,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { seedFromString } from '@hoop-rush/test-fixtures';
import {
  HOOP_LEGACY_CREATION_RULES,
  HoopLegacyBuildError,
  createHoopLegacyProspect,
  hoopLegacyProspectPlayerId,
  previewHoopLegacyBuild,
  type HoopLegacyBuildInput,
  type HoopLegacyBuildRules,
} from './prospect.ts';
import {
  HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES,
  hoopLegacyRiseBackgroundProfile,
} from './prospect-profile.ts';
import { developHoopLegacyPlayer } from './development.ts';
import {
  HOOP_LEGACY_ORIGIN_STORIES_VERSION,
  HOOP_LEGACY_SETUP_RULES_VERSION,
  getHoopLegacyOriginStory,
  hoopLegacyOriginStoryBuild,
  listHoopLegacyOriginStories,
  resolveHoopLegacySetup,
} from './setup.ts';
import { scoutHoopLegacyProspect } from './scouting.ts';

const SEED = seedSchema.parse(seedFromString('hoop-legacy-setup-rules'));

function ratingsAt(value: number): SimulationRatings {
  return Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, value])) as SimulationRatings;
}

/**
 * Recomputes pricing the slow way — by re-previewing the build with one rating
 * changed, as the builder presenter used to — and pins the preview's own
 * `ratingPricing` to it for every rating.
 */
function expectRatingPricingMatchesPreviewScan(
  input: HoopLegacyBuildInput,
  rules: HoopLegacyBuildRules,
): void {
  const preview = previewHoopLegacyBuild(input, rules);
  for (const key of REQUIRED_RATING_KEYS) {
    const current = input.ratings[key];
    const limit = preview.ratingLimits[key];
    const currentCost = preview.ratingsCost[key];
    const costAt = (candidate: number): number =>
      previewHoopLegacyBuild({ ...input, ratings: { ...input.ratings, [key]: candidate } }, rules)
        .ratingsCost[key] - currentCost;
    const expectedNextCost = current >= limit.maximum ? 0 : Math.max(0, costAt(current + 1));
    let expectedMaxAffordable = current;
    if (preview.remaining === null) {
      expectedMaxAffordable = limit.maximum;
    } else {
      const remaining = preview.remaining;
      let low = current;
      let high = limit.maximum;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (costAt(mid) <= remaining) low = mid;
        else high = mid - 1;
      }
      expectedMaxAffordable = low;
    }
    expect(preview.ratingPricing[key]).toEqual({
      nextCost: expectedNextCost,
      maxAffordable: expectedMaxAffordable,
    });
  }
}

describe('Hoop Legacy setup rules', () => {
  it('keeps Rise on the standard budget and broad physical trade-offs', () => {
    const setup = resolveHoopLegacySetup({ mode: 'rise' });
    const build = {
      displayName: 'Seven Foot Point Guard',
      age: 19,
      positions: ['PG'] as const,
      heightInches: 84,
      weightLbs: 260,
      ratings: {
        ...ratingsAt(40),
        speed: 88,
        strength: 64,
        vertical: 72,
      },
    };
    const preview = previewHoopLegacyBuild(build, setup.buildRules);
    const defaultPreview = previewHoopLegacyBuild(build);

    expect(setup.universeClassification).toBe('standard');
    expect(setup.buildRules.mode).toBe('rise');
    expect(preview).toEqual(defaultPreview);
    expect(preview.budget).toBe(HOOP_LEGACY_CREATION_RULES.budget);
    expect(preview.budgetPolicy).toBe('standard');
    expect(preview.valid).toBe(true);
    expect(preview.absoluteBounds.heightInches).toEqual([59, 90]);
    expect(preview.physicalTradeoffs.map((tradeoff) => tradeoff.rating)).toEqual([
      'strength',
      'speed',
      'vertical',
    ]);
  });

  it('prices every rating in the preview without re-previewing candidate builds', () => {
    const standard: HoopLegacyBuildInput = {
      displayName: 'Priced Prospect',
      age: 19,
      positions: ['PG'],
      heightInches: 84,
      weightLbs: 260,
      ratings: { ...ratingsAt(40), speed: 88, strength: 64, vertical: 72 },
    };
    expectRatingPricingMatchesPreviewScan(standard, { mode: 'rise' });

    // An over-budget build has negative remaining; nothing further is affordable.
    expectRatingPricingMatchesPreviewScan(
      { ...standard, ratings: ratingsAt(85) },
      { mode: 'rise' },
    );

    const profile = hoopLegacyRiseBackgroundProfile({
      background: 'college',
      age: 20,
      positions: ['SG'],
      heightInches: 78,
      weightLbs: 205,
    });
    expectRatingPricingMatchesPreviewScan(
      {
        displayName: 'Rise Priced Prospect',
        age: 20,
        positions: ['SG'],
        heightInches: 78,
        weightLbs: 205,
        ratings: {
          ...profile.baselineRatings,
          threePoint: profile.baselineRatings.threePoint + 6,
          speed: profile.baselineRatings.speed + 4,
        },
        rise: { background: 'college', age: 20 },
      },
      { mode: 'rise' },
    );

    expectRatingPricingMatchesPreviewScan(standard, { mode: 'lab' });

    const story = resolveHoopLegacySetup({
      mode: 'origin-stories',
      storyId: 'small-guard-big-stage',
    });
    expectRatingPricingMatchesPreviewScan(
      {
        ...hoopLegacyOriginStoryBuild('small-guard-big-stage'),
        originStory: { capBreakers: ['passing'] },
      },
      story.buildRules,
    );
  });

  it('bypasses only the Lab budget while retaining canonical rating and physical bounds', () => {
    const lab = resolveHoopLegacySetup({ mode: 'lab' });
    const expensiveBuild = {
      displayName: 'Lab Creation',
      age: 20,
      positions: ['PG'] as const,
      heightInches: 76,
      weightLbs: 195,
      ratings: ratingsAt(90),
    };
    const risePreview = previewHoopLegacyBuild(expensiveBuild);
    const labPreview = previewHoopLegacyBuild(expensiveBuild, lab.buildRules);

    expect(lab.universeClassification).toBe('custom');
    expect(labPreview.budgetPolicy).toBe('unrestricted');
    expect(labPreview.budget).toBeNull();
    expect(labPreview.remaining).toBeNull();
    expect(labPreview.spent).toBeGreaterThan(HOOP_LEGACY_CREATION_RULES.budget);
    expect(risePreview.issues.some((issue) => issue.code === 'budget-exceeded')).toBe(true);
    expect(labPreview.valid).toBe(true);

    const created = createHoopLegacyProspect({
      build: expensiveBuild,
      seed: SEED,
      buildRules: lab.buildRules,
    });
    expect(created.player.playerId).toBe(hoopLegacyProspectPlayerId(SEED, 0));
    expect(
      createHoopLegacyProspect({ build: expensiveBuild, seed: SEED, buildRules: lab.buildRules }),
    ).toEqual(created);
    expect(() => simulationPlayerSchema.parse(created.player)).not.toThrow();

    expect(
      previewHoopLegacyBuild(
        { ...expensiveBuild, ratings: { ...ratingsAt(40), speed: 91 } },
        lab.buildRules,
      ).issues.some((issue) => issue.code === 'rating-out-of-range'),
    ).toBe(true);
    expect(
      previewHoopLegacyBuild({ ...expensiveBuild, heightInches: 91 }, lab.buildRules).issues.some(
        (issue) => issue.code === 'height-out-of-range',
      ),
    ).toBe(true);
    expect(
      previewHoopLegacyBuild({ ...expensiveBuild, weightLbs: 401 }, lab.buildRules).issues.some(
        (issue) => issue.code === 'weight-out-of-range',
      ),
    ).toBe(true);
    expect(
      previewHoopLegacyBuild({ ...expensiveBuild, age: 17 }, lab.buildRules).issues.some(
        (issue) => issue.code === 'age-out-of-range',
      ),
    ).toBe(true);
    expect(() =>
      createHoopLegacyProspect({
        build: { ...expensiveBuild, heightInches: 91 },
        seed: SEED,
        buildRules: lab.buildRules,
      }),
    ).toThrow(HoopLegacyBuildError);
  });

  it('provides a small set of versioned, legal, playable fictional origin starts', () => {
    const stories = listHoopLegacyOriginStories();
    expect(stories).toHaveLength(3);
    expect(new Set(stories.map((story) => story.id)).size).toBe(stories.length);
    expect(new Set(stories.map((story) => story.build.positions[0])).size).toBeGreaterThan(1);
    expect(new Set(stories.map((story) => story.build.age)).size).toBe(stories.length);

    for (const listed of stories) {
      const story = getHoopLegacyOriginStory(listed.id);
      const setup = resolveHoopLegacySetup({ mode: 'origin-stories', storyId: story.id });
      const build = hoopLegacyOriginStoryBuild(story.id);
      const preview = previewHoopLegacyBuild(build, setup.buildRules);
      const prospect = createHoopLegacyProspect({
        build,
        seed: SEED,
        ordinal: 0,
        buildRules: setup.buildRules,
      });

      expect(story.source).toBe('fictional');
      expect(story.version).toBe(1);
      expect(story.outcomes).toBe('unscripted');
      expect(story.optionalObjectives.length).toBeGreaterThan(0);
      expect(
        story.optionalObjectives.every((objective) => objective.label && objective.description),
      ).toBe(true);
      expect(setup.rulesVersion).toBe(HOOP_LEGACY_SETUP_RULES_VERSION);
      expect(setup.originStoriesVersion).toBe(HOOP_LEGACY_ORIGIN_STORIES_VERSION);
      expect(setup.story).toEqual({ id: story.id, version: story.version });
      expect(setup.universeClassification).toBe('standard');
      expect(preview.valid).toBe(true);
      expect(preview.spent).toBeLessThanOrEqual(HOOP_LEGACY_CREATION_RULES.budget);
      expect(() => simulationPlayerSchema.parse(prospect.player)).not.toThrow();
      expect(scoutHoopLegacyProspect(prospect).archetype).toBe(prospect.archetype);
      expect(prospect.player.playerId).toBe(hoopLegacyProspectPlayerId(SEED, 0));
      expect(prospect).toEqual(
        createHoopLegacyProspect({ build, seed: SEED, ordinal: 0, buildRules: { mode: 'rise' } }),
      );
    }

    const editableCopy = hoopLegacyOriginStoryBuild('small-guard-big-stage');
    editableCopy.ratings.threePoint = 25;
    expect(hoopLegacyOriginStoryBuild('small-guard-big-stage').ratings.threePoint).not.toBe(25);
  });

  it('grants three starting breakers to a standard story and none to a legacy caller', () => {
    const setup = resolveHoopLegacySetup({
      mode: 'origin-stories',
      storyId: 'small-guard-big-stage',
    });
    const build = hoopLegacyOriginStoryBuild('small-guard-big-stage');

    // Omission is legacy: the shipped caller keeps the old behavior.
    const legacy = previewHoopLegacyBuild(build, setup.buildRules);
    expect(legacy.valid).toBe(true);
    expect(legacy.originStory).toBeNull();
    expect(legacy.ratingsCap.threePoint).toBe(HOOP_LEGACY_CREATION_RULES.ratingMaximum);

    // Opting in with an empty allocation is eligible with all three available.
    const eligible = previewHoopLegacyBuild(
      { ...build, originStory: { capBreakers: [] } },
      setup.buildRules,
    );
    expect(eligible.valid).toBe(true);
    if (eligible.originStory === null) throw new Error('expected an origin story preview');
    expect(eligible.originStory.eligible).toBe(true);
    expect(eligible.originStory.storyId).toBe('small-guard-big-stage');
    expect(eligible.originStory.capBreakersAvailable).toBe(3);
    expect(eligible.originStory.capBreakersRemaining).toBe(3);
    expect(eligible.originStory.capBreakers).toEqual([]);
    expect(eligible.ratingsCap).toEqual(eligible.originStory.baseCaps);

    // A partial allocation is also previewable and moves only its attribute.
    const partial = previewHoopLegacyBuild(
      { ...build, originStory: { capBreakers: ['passing'] } },
      setup.buildRules,
    );
    expect(partial.valid).toBe(true);
    expect(partial.originStory?.capBreakers).toEqual(['passing']);
    expect(partial.ratingsCap.passing).toBe(eligible.ratingsCap.passing + 1);
  });

  it('stacks all three breakers on one attribute as caps only', () => {
    const setup = resolveHoopLegacySetup({
      mode: 'origin-stories',
      storyId: 'small-guard-big-stage',
    });
    const build = hoopLegacyOriginStoryBuild('small-guard-big-stage');
    const legacy = previewHoopLegacyBuild(build, setup.buildRules);
    const plain = previewHoopLegacyBuild(
      { ...build, originStory: { capBreakers: [] } },
      setup.buildRules,
    );
    const stacked = previewHoopLegacyBuild(
      {
        ...build,
        originStory: { capBreakers: ['threePoint', 'threePoint', 'threePoint'] },
      },
      setup.buildRules,
    );

    expect(stacked.valid).toBe(true);
    if (stacked.originStory === null) throw new Error('expected an origin story preview');
    expect(stacked.originStory.capBreakers).toEqual(['threePoint', 'threePoint', 'threePoint']);
    expect(stacked.originStory.capBreakersRemaining).toBe(0);
    expect(stacked.ratingsCap.threePoint).toBe(plain.ratingsCap.threePoint + 3);

    // Current ratings, effective ratings, overall, tendencies, and budget are
    // untouched; a breaker only moves the development cap.
    expect(stacked.effectiveRatings).toEqual(plain.effectiveRatings);
    expect(stacked.purchasedRatings).toEqual(plain.purchasedRatings);
    expect(stacked.overall).toBe(plain.overall);
    expect(stacked.tendencies).toEqual(plain.tendencies);
    expect(stacked.spent).toBe(plain.spent);
    expect(stacked.ratingLimits).toEqual(plain.ratingLimits);
    // The opted-in story plays exactly like the legacy story; only the caps move.
    expect(stacked.effectiveRatings).toEqual(legacy.effectiveRatings);
    expect(stacked.overall).toBe(legacy.overall);
    expect(stacked.spent).toBe(legacy.spent);

    const prospect = createHoopLegacyProspect({
      build: { ...build, originStory: { capBreakers: ['threePoint', 'threePoint', 'threePoint'] } },
      seed: SEED,
      ordinal: 0,
      buildRules: setup.buildRules,
    });
    expect(prospect.player.ratings).toEqual(plain.effectiveRatings);
    expect(prospect.developmentCaps?.threePoint).toBe(plain.ratingsCap.threePoint + 3);
    // The exact allocation is stored, and the caps themselves live once in
    // `developmentCaps` rather than being duplicated.
    expect(prospect.originStoryProfile?.capBreakers).toEqual([
      'threePoint',
      'threePoint',
      'threePoint',
    ]);
    expect(prospect.originStoryProfile?.storyId).toBe('small-guard-big-stage');
    expect(prospect.originStoryProfile).not.toHaveProperty('developmentCaps');
    expect(prospect.riseProfile).toBeUndefined();
  });

  it('rejects a fourth breaker and never applies more than three', () => {
    const setup = resolveHoopLegacySetup({
      mode: 'origin-stories',
      storyId: 'small-guard-big-stage',
    });
    const build = hoopLegacyOriginStoryBuild('small-guard-big-stage');
    const base = previewHoopLegacyBuild(
      { ...build, originStory: { capBreakers: [] } },
      setup.buildRules,
    );
    const fourth = previewHoopLegacyBuild(
      {
        ...build,
        originStory: {
          capBreakers: ['threePoint', 'threePoint', 'threePoint', 'threePoint'],
        },
      },
      setup.buildRules,
    );
    expect(fourth.valid).toBe(false);
    expect(fourth.issues.some((issue) => issue.code === 'origin-story-breaker-count')).toBe(true);
    // The fourth allocation never takes effect, so the cap only moves three.
    expect(fourth.originStory?.capBreakers).toHaveLength(3);
    expect(fourth.ratingsCap.threePoint).toBe(base.ratingsCap.threePoint + 3);
    expect(() =>
      createHoopLegacyProspect({
        build: {
          ...build,
          originStory: {
            capBreakers: ['threePoint', 'threePoint', 'threePoint', 'threePoint'],
          },
        },
        seed: SEED,
        buildRules: setup.buildRules,
      }),
    ).toThrow(HoopLegacyBuildError);
  });

  it('rejects breakers on an ineligible entry and never grants them', () => {
    // A Lab entry and a Rise entry never receive story breakers.
    const lab = resolveHoopLegacySetup({ mode: 'lab' });
    const labPreview = previewHoopLegacyBuild(
      {
        ...hoopLegacyOriginStoryBuild('small-guard-big-stage'),
        originStory: { capBreakers: ['threePoint'] },
      },
      lab.buildRules,
    );
    expect(
      labPreview.issues.some((issue) => issue.code === 'origin-story-breaker-ineligible'),
    ).toBe(true);
    expect(labPreview.originStory?.capBreakers).toEqual([]);

    const rise = previewHoopLegacyBuild({
      ...hoopLegacyOriginStoryBuild('small-guard-big-stage'),
      rise: { background: 'college', age: 19 },
      originStory: { capBreakers: ['threePoint'] },
    });
    expect(rise.issues.some((issue) => issue.code === 'origin-story-breaker-ineligible')).toBe(
      true,
    );

    const unknownStory = previewHoopLegacyBuild(
      {
        ...hoopLegacyOriginStoryBuild('small-guard-big-stage'),
        originStory: { capBreakers: ['threePoint'] },
      },
      { mode: 'origin-stories' },
    );
    expect(
      unknownStory.issues.some((issue) => issue.code === 'origin-story-breaker-ineligible'),
    ).toBe(true);

    const customStory = previewHoopLegacyBuild(
      {
        ...hoopLegacyOriginStoryBuild('small-guard-big-stage'),
        originStory: { capBreakers: ['threePoint'] },
      },
      {
        mode: 'origin-stories',
        story: { id: 'custom-story', version: 1, universeClassification: 'custom' },
      },
    );
    expect(
      customStory.issues.some((issue) => issue.code === 'origin-story-breaker-ineligible'),
    ).toBe(true);
    expect(customStory.originStory?.eligible).toBe(false);
  });

  it('keeps the custom Universe classification a story reports', () => {
    const custom = previewHoopLegacyBuild(
      {
        ...hoopLegacyOriginStoryBuild('small-guard-big-stage'),
        originStory: { capBreakers: [] },
      },
      {
        mode: 'origin-stories',
        story: { id: 'custom-story', version: 1, universeClassification: 'custom' },
      },
    );
    // A custom story still builds and prices like a story; it just gets no breakers.
    expect(custom.valid).toBe(true);
    expect(custom.originStory?.eligible).toBe(false);
    expect(custom.originStory?.capBreakersAvailable).toBe(0);
    expect(custom.originStory?.capBreakersRemaining).toBe(0);
    expect(custom.ratingsCap.threePoint).toBe(HOOP_LEGACY_CREATION_RULES.ratingMaximum);
  });

  it('derives distinct ceilings from authored position, frame, and standout', () => {
    const setups = listHoopLegacyOriginStories().map((story) => {
      const setup = resolveHoopLegacySetup({ mode: 'origin-stories', storyId: story.id });
      const preview = previewHoopLegacyBuild(
        { ...hoopLegacyOriginStoryBuild(story.id), originStory: { capBreakers: [] } },
        setup.buildRules,
      );
      const originStory = preview.originStory;
      if (originStory === null) throw new Error('expected an origin story preview');
      expect(originStory.eligible).toBe(true);
      expect(originStory.storyId).toBe(story.id);
      expect(originStory.standoutTool).toBe(story.standoutTool);
      expect(originStory.baseCaps).toEqual(preview.ratingsCap);
      // Every shipped story's authored effective rating fits under its own caps.
      for (const rating of REQUIRED_RATING_KEYS) {
        expect(originStory.baseCaps[rating]).toBeGreaterThanOrEqual(
          preview.effectiveRatings[rating],
        );
        expect(originStory.baseCaps[rating]).toBeLessThanOrEqual(
          HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.absoluteRatingMaximum,
        );
      }
      return { story, preview, caps: originStory.baseCaps };
    });
    const guard = setups[0]?.caps;
    const wing = setups[1]?.caps;
    const big = setups[2]?.caps;
    if (guard === undefined || wing === undefined || big === undefined) {
      throw new Error('expected three shipped stories');
    }
    // Position matters: a guard's shooting ceiling beats a center's, and a big's
    // rim ceiling beats a guard's.
    expect(guard.threePoint).toBeGreaterThan(wing.threePoint);
    expect(wing.threePoint).toBeGreaterThan(big.threePoint);
    expect(big.interiorDefense).toBeGreaterThan(guard.interiorDefense);
    expect(big.block).toBeGreaterThan(guard.block);
    // Frame and authored role matter: the wing's perimeter-defense ceiling is
    // higher than both the guard's and the rim anchor's.
    expect(wing.perimeterDefense).toBeGreaterThan(guard.perimeterDefense);
    expect(wing.perimeterDefense).toBeGreaterThan(big.perimeterDefense);
    // Ceilings are not all one blanket number.
    expect(new Set(Object.values(guard)).size).toBeGreaterThan(1);
  });

  it('lets later growth reach the caps the story and breakers bought', () => {
    const build = hoopLegacyOriginStoryBuild('small-guard-big-stage');
    const setup = resolveHoopLegacySetup({
      mode: 'origin-stories',
      storyId: 'small-guard-big-stage',
    });
    const plain = previewHoopLegacyBuild(
      { ...build, originStory: { capBreakers: [] } },
      setup.buildRules,
    );
    const stacked = previewHoopLegacyBuild(
      { ...build, originStory: { capBreakers: ['threePoint', 'threePoint', 'threePoint'] } },
      setup.buildRules,
    );
    const source = createHoopLegacyProspect({
      build: {
        ...build,
        ratings: {
          ...build.ratings,
          threePoint: HOOP_LEGACY_CREATION_RULES.ratingMaximum,
        },
        originStory: { capBreakers: [] },
      },
      seed: SEED,
      buildRules: setup.buildRules,
    });
    const develop = (developmentCaps: typeof plain.ratingsCap) =>
      developHoopLegacyPlayer({
        player: source.player,
        age: source.age,
        role: { assignment: 'starter', minutesPerGame: 32 },
        seasonStats: {
          gamesPlayed: 70,
          gamesStarted: 60,
          seconds: 70 * 32 * 60,
          points: 1500,
          rebounds: 300,
          offRebounds: 60,
          defRebounds: 240,
          assists: 200,
          steals: 60,
          blocks: 30,
          turnovers: 90,
          fouls: 120,
          fgm: 280,
          fga: 620,
          tpm: 60,
          tpa: 180,
          ftm: 120,
          fta: 150,
        },
        seed: SEED,
        potentialOverall: 99,
        developmentCaps,
        controlledPlayer: true,
        bankedDevelopmentPoints: 80,
        manualUpgrade: { focus: 'threePoint', points: 80 },
      });

    // The growth engine stops at each recorded cap. A cap equal to the current
    // rating blocks all growth, the story cap admits more, and the three
    // breakers leave the most room.
    const current = source.player.ratings.threePoint;
    const blocked = develop({ ...plain.ratingsCap, threePoint: current });
    const story = develop(plain.ratingsCap);
    const broken = develop(stacked.ratingsCap);
    expect(blocked.player.ratings.threePoint).toBe(current);
    expect(story.player.ratings.threePoint).toBeGreaterThan(current);
    expect(story.player.ratings.threePoint).toBeLessThanOrEqual(plain.ratingsCap.threePoint);
    expect(broken.player.ratings.threePoint).toBeGreaterThanOrEqual(
      story.player.ratings.threePoint,
    );
    expect(broken.player.ratings.threePoint).toBeLessThanOrEqual(stacked.ratingsCap.threePoint);
  });

  it('keeps the authored story ratings, effective ratings, and readiness unchanged', () => {
    const setup = resolveHoopLegacySetup({
      mode: 'origin-stories',
      storyId: 'small-guard-big-stage',
    });
    const build = hoopLegacyOriginStoryBuild('small-guard-big-stage');
    const legacy = previewHoopLegacyBuild(build, setup.buildRules);
    const optedIn = previewHoopLegacyBuild(
      { ...build, originStory: { capBreakers: [] } },
      setup.buildRules,
    );

    expect(optedIn.valid).toBe(true);
    expect(optedIn.purchasedRatings).toEqual(legacy.purchasedRatings);
    expect(optedIn.effectiveRatings).toEqual(legacy.effectiveRatings);
    expect(optedIn.overall).toBe(legacy.overall);
    expect(optedIn.tendencies).toEqual(legacy.tendencies);
    expect(optedIn.spent).toBe(legacy.spent);
    // The draft readiness the story has always produced is the same overall.
    const prospect = createHoopLegacyProspect({
      build: { ...build, originStory: { capBreakers: [] } },
      seed: SEED,
      buildRules: setup.buildRules,
    });
    expect(prospect.player.ratings).toEqual(legacy.effectiveRatings);
    expect(prospect.overall).toBe(legacy.overall);
    expect(prospect.developmentCaps).toEqual(optedIn.ratingsCap);
  });

  it('rejects a story rating above its development cap at the engine boundary', () => {
    const setup = resolveHoopLegacySetup({
      mode: 'origin-stories',
      storyId: 'small-guard-big-stage',
    });
    const build = hoopLegacyOriginStoryBuild('small-guard-big-stage');
    const base = previewHoopLegacyBuild(
      { ...build, originStory: { capBreakers: [] } },
      setup.buildRules,
    );
    const overBlock = previewHoopLegacyBuild(
      {
        ...build,
        ratings: { ...build.ratings, block: 45 },
        originStory: { capBreakers: [] },
      },
      setup.buildRules,
    );

    expect(base.valid).toBe(true);
    expect(overBlock.valid).toBe(false);
    expect(
      overBlock.issues.some(
        (issue) => issue.code === 'rating-cap-exceeded' && issue.field === 'ratings.block',
      ),
    ).toBe(true);
    // Block has no frame trade-off, so the entered limit is exactly its cap.
    expect(overBlock.ratingLimits.block.maximum).toBe(base.ratingsCap.block);
    expect(() =>
      createHoopLegacyProspect({
        build: {
          ...build,
          ratings: { ...build.ratings, block: 45 },
          originStory: { capBreakers: [] },
        },
        seed: SEED,
        buildRules: setup.buildRules,
      }),
    ).toThrow(HoopLegacyBuildError);

    // The same builder is legal once three breakers raise the cap, and the
    // allocation itself still leaves every current rating untouched.
    const stacked = previewHoopLegacyBuild(
      {
        ...build,
        ratings: { ...build.ratings, block: 29 },
        originStory: { capBreakers: ['block', 'block', 'block'] },
      },
      setup.buildRules,
    );
    expect(stacked.valid).toBe(true);
    expect(stacked.ratingsCap.block).toBe(base.ratingsCap.block + 3);
    expect(stacked.ratingLimits.block.maximum).toBe(base.ratingsCap.block + 3);
    expect(stacked.effectiveRatings.block).toBe(29);
  });

  it('lets a breaker raise a budgeted gain one point at a time', () => {
    const setup = resolveHoopLegacySetup({
      mode: 'origin-stories',
      storyId: 'small-guard-big-stage',
    });
    const build = hoopLegacyOriginStoryBuild('small-guard-big-stage');
    const authored = previewHoopLegacyBuild(
      { ...build, originStory: { capBreakers: [] } },
      setup.buildRules,
    );
    const baseCap = authored.ratingsCap.midrange;

    const withoutBreaker = previewHoopLegacyBuild(
      {
        ...build,
        ratings: { ...build.ratings, midrange: baseCap + 1 },
        originStory: { capBreakers: [] },
      },
      setup.buildRules,
    );
    const oneBreaker = previewHoopLegacyBuild(
      {
        ...build,
        ratings: { ...build.ratings, midrange: baseCap + 1 },
        originStory: { capBreakers: ['midrange'] },
      },
      setup.buildRules,
    );
    const threeBreakers = previewHoopLegacyBuild(
      {
        ...build,
        ratings: { ...build.ratings, midrange: baseCap + 3 },
        originStory: { capBreakers: ['midrange', 'midrange', 'midrange'] },
      },
      setup.buildRules,
    );

    expect(withoutBreaker.valid).toBe(false);
    expect(oneBreaker.valid).toBe(true);
    expect(oneBreaker.ratingsCap.midrange).toBe(baseCap + 1);
    expect(oneBreaker.ratingLimits.midrange.maximum).toBe(baseCap + 1);
    // A gain above the free base is charged from the budget.
    expect(oneBreaker.spent).toBeGreaterThan(authored.spent);
    expect(threeBreakers.valid).toBe(true);
    expect(threeBreakers.ratingsCap.midrange).toBe(baseCap + 3);
    expect(threeBreakers.ratingLimits.midrange.maximum).toBe(baseCap + 3);
    expect(threeBreakers.spent).toBeGreaterThan(oneBreaker.spent);
  });

  it('enforces a story cap on the effective rating after the frame trade-off', () => {
    const setup = resolveHoopLegacySetup({
      mode: 'origin-stories',
      storyId: 'small-guard-big-stage',
    });
    const build = hoopLegacyOriginStoryBuild('small-guard-big-stage');
    const authored = previewHoopLegacyBuild(
      { ...build, originStory: { capBreakers: [] } },
      setup.buildRules,
    );

    // The authored short frame lowers strength, so creation may enter above the
    // cap to reach it: the limit is the cap less the negative trade-off.
    expect(authored.ratingDeltas.strength).toBeLessThan(0);
    expect(authored.ratingLimits.strength.maximum).toBe(
      authored.ratingsCap.strength - authored.ratingDeltas.strength,
    );
    const atLimit = previewHoopLegacyBuild(
      {
        ...build,
        ratings: { ...build.ratings, strength: authored.ratingLimits.strength.maximum },
        originStory: { capBreakers: [] },
      },
      setup.buildRules,
    );
    expect(atLimit.valid).toBe(true);
    expect(atLimit.effectiveRatings.strength).toBe(authored.ratingsCap.strength);

    // A heavy frame raises strength, so the same cap now allows less to be
    // entered. The authored rating is over the cap until it is moved down.
    const heavy = previewHoopLegacyBuild(
      { ...build, heightInches: 76, weightLbs: 240, originStory: { capBreakers: [] } },
      setup.buildRules,
    );
    expect(heavy.ratingDeltas.strength).toBeGreaterThan(0);
    expect(heavy.ratingLimits.strength.maximum).toBe(
      heavy.ratingsCap.strength - heavy.ratingDeltas.strength,
    );
    expect(heavy.valid).toBe(false);
    expect(
      heavy.issues.some(
        (issue) => issue.code === 'rating-cap-exceeded' && issue.field === 'ratings.strength',
      ),
    ).toBe(true);
    const heavyAtLimit = previewHoopLegacyBuild(
      {
        ...build,
        heightInches: 76,
        weightLbs: 240,
        ratings: { ...build.ratings, strength: heavy.ratingLimits.strength.maximum },
        originStory: { capBreakers: [] },
      },
      setup.buildRules,
    );
    expect(heavyAtLimit.valid).toBe(true);
    expect(heavyAtLimit.effectiveRatings.strength).toBe(heavy.ratingsCap.strength);
  });
});

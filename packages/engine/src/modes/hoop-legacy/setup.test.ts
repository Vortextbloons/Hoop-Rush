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
} from './prospect.ts';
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
    expect(preview.absoluteBounds.heightInches).toEqual([70, 90]);
    expect(preview.physicalTradeoffs.map((tradeoff) => tradeoff.rating)).toEqual([
      'strength',
      'speed',
      'vertical',
    ]);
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
});

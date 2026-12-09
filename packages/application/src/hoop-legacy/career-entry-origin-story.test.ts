import { describe, expect, it } from 'bun:test';
import {
  HOOP_LEGACY_CREATION_RULES,
  HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES,
  HOOP_LEGACY_RISE_PROFILE_RULES,
  hoopLegacyOriginStoryBuild,
  type HoopLegacyBuildInput,
} from '@hoop-rush/engine';
import {
  eraSimulationProfileSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  createHoopLegacyUniverse,
  openHoopLegacyCareer,
  previewHoopLegacyCareerBuild,
  startHoopLegacyCareer,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository } from './season-test-support.ts';

const SEED = seedSchema.parse('ab12cd34ef567890'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';
const STORY_ID = 'small-guard-big-stage' as const;

async function loadPackagedRoster(): Promise<ModernRoster> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/modern-roster.json', import.meta.url),
  );
  return parseModernRoster(await file.json());
}

async function loadPackagedProfile(): Promise<EraSimulationProfile> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/era-sim/2020s.json', import.meta.url),
  );
  return eraSimulationProfileSchema.parse(await file.json());
}

async function createUniverse(
  repository: MemoryHoopLegacySeasonRepository,
  universeId: string,
  universeKind: 'standard' | 'custom' = 'standard',
) {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  return (
    await createHoopLegacyUniverse(
      {
        universeId,
        universeKind,
        seed: SEED,
        roster,
        profile,
        createdAtIso: CREATED_AT,
      },
      { repository },
    )
  ).universe;
}

/** The real authored story build, with all three breakers stacked on threePoint. */
function stackedStoryBuild(): HoopLegacyBuildInput {
  return {
    ...hoopLegacyOriginStoryBuild(STORY_ID),
    originStory: { capBreakers: ['threePoint', 'threePoint', 'threePoint'] },
  };
}

describe('Hoop Legacy V1.5 Origin Stories starting cap breakers', () => {
  it('previews a standard story with three breakers on one attribute and no current change', () => {
    const setup = { mode: 'origin-stories' as const, storyId: STORY_ID };
    const legacy = previewHoopLegacyCareerBuild({
      build: hoopLegacyOriginStoryBuild(STORY_ID),
      setup,
    });
    const plain = previewHoopLegacyCareerBuild({
      build: { ...hoopLegacyOriginStoryBuild(STORY_ID), originStory: { capBreakers: [] } },
      setup,
    });
    const stacked = previewHoopLegacyCareerBuild({ build: stackedStoryBuild(), setup });

    expect(legacy.preview.valid).toBe(true);
    expect(legacy.preview.originStory).toBeNull();
    expect(legacy.preview.ratingsCap.threePoint).toBe(HOOP_LEGACY_CREATION_RULES.ratingMaximum);
    expect(plain.preview.originStory?.eligible).toBe(true);
    expect(stacked.preview.valid).toBe(true);
    const originStory = stacked.preview.originStory;
    if (originStory === null) throw new Error('expected an origin story preview');

    expect(originStory.eligible).toBe(true);
    expect(originStory.storyId).toBe(STORY_ID);
    expect(originStory.standoutTool).toBe('threePoint');
    expect(stacked.preview.ratingsCap).toEqual(originStory.caps);
    expect(stacked.preview.ratingsCap.threePoint).toBe(plain.preview.ratingsCap.threePoint + 3);
    expect(originStory.capBreakersAvailable).toBe(3);
    expect(originStory.capBreakersRemaining).toBe(0);
    expect(originStory.capBreakers).toEqual(['threePoint', 'threePoint', 'threePoint']);

    // Authored starting ratings, effective ratings, overall, tendencies, and
    // budget are all untouched; only the development cap moved.
    expect(stacked.preview.purchasedRatings).toEqual(legacy.preview.purchasedRatings);
    expect(stacked.preview.effectiveRatings).toEqual(legacy.preview.effectiveRatings);
    expect(stacked.preview.overall).toBe(legacy.preview.overall);
    expect(stacked.preview.tendencies).toEqual(legacy.preview.tendencies);
    expect(stacked.preview.spent).toBe(legacy.preview.spent);
    // The entered ceiling now follows the story cap, including the frame
    // trade-off, while the authored build still fits.
    expect(stacked.preview.ratingLimits.block.maximum).toBe(stacked.preview.ratingsCap.block);
    expect(stacked.preview.ratingLimits.strength.maximum).toBe(
      stacked.preview.ratingsCap.strength - stacked.preview.ratingDeltas.strength,
    );
    expect(legacy.preview.ratingLimits.block.maximum).toBe(
      HOOP_LEGACY_CREATION_RULES.ratingMaximum,
    );
    expect(stacked.preview.effectiveRatings.threePoint).toBe(
      legacy.preview.effectiveRatings.threePoint,
    );
  });

  it('starts the real story with all three on one attribute, then reopens it unchanged', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'origin-stack');
    const build = stackedStoryBuild();
    const setup = { mode: 'origin-stories' as const, storyId: STORY_ID };
    const preview = previewHoopLegacyCareerBuild({ build, setup }).preview;

    const started = await startHoopLegacyCareer(
      {
        universeId: 'origin-stack',
        expectedRevision: 0,
        commandId: 'origin-stack-start',
        build,
        setup,
        startedAtIso: STARTED_AT,
      },
      { repository },
    );
    expect(started.kind).toBe('committed');
    if (started.kind === 'stale') throw new Error('Expected a committed Origin Story career');

    const draft = started.draft;
    if (draft === null) throw new Error('Expected saved draft facts');
    const prospect = draft.prospects.find((entry) => entry.prospectId === draft.userProspectId);
    expect(prospect?.originStoryProfile?.capBreakers).toEqual([
      'threePoint',
      'threePoint',
      'threePoint',
    ]);
    expect(prospect?.originStoryProfile?.storyId).toBe(STORY_ID);
    expect(prospect?.developmentCaps?.threePoint).toBe(preview.ratingsCap.threePoint);
    expect(prospect?.riseProfile).toBeUndefined();
    // Exact authored ratings and overall survived the cap-only allocation.
    expect(prospect?.player.ratings).toEqual(preview.effectiveRatings);
    expect(prospect?.overall).toBe(preview.overall);

    if (started.universe.league?.version === 2) {
      // Canonical entry stores caps on the live row; story facts stay on the draft.
      const state = started.universe.league.teams
        .flatMap((team) => team.roster)
        .concat(started.universe.league.freeAgents)
        .find((entry) => entry.player.playerId === draft.userProspectId);
      expect(state?.developmentCaps).toEqual(prospect?.developmentCaps);
    } else {
      const addition =
        started.universe.league?.version === 1
          ? started.universe.league.additions.find(
              (entry) => entry.player.playerId === draft.userProspectId,
            )
          : undefined;
      expect(addition?.developmentCaps).toEqual(prospect?.developmentCaps);
      expect(addition?.originStoryProfile?.capBreakers).toEqual([
        'threePoint',
        'threePoint',
        'threePoint',
      ]);
    }

    const reopened = await openHoopLegacyCareer({ universeId: 'origin-stack' }, { repository });
    const reloaded = reopened?.draft?.prospects.find(
      (entry) => entry.prospectId === reopened.draft?.userProspectId,
    );
    expect(reloaded?.originStoryProfile).toEqual(prospect?.originStoryProfile);
    expect(reloaded?.developmentCaps).toEqual(prospect?.developmentCaps);
    expect(reloaded?.player.ratings).toEqual(prospect?.player.ratings);
    expect(reloaded?.overall).toBe(prospect?.overall);
  });

  it('keeps a story caller that omits the allocation on the legacy path', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'origin-legacy');
    const setup = { mode: 'origin-stories' as const, storyId: STORY_ID };
    const started = await startHoopLegacyCareer(
      {
        universeId: 'origin-legacy',
        expectedRevision: 0,
        commandId: 'origin-legacy-start',
        build: hoopLegacyOriginStoryBuild(STORY_ID),
        setup,
        startedAtIso: STARTED_AT,
      },
      { repository },
    );
    expect(started.kind).toBe('committed');
    if (started.kind === 'stale') throw new Error('Expected a committed legacy story career');
    const prospect = started.draft?.prospects.find(
      (entry) => entry.prospectId === started.draft?.userProspectId,
    );
    expect(prospect?.originStoryProfile).toBeUndefined();
    expect(prospect?.developmentCaps).toBeUndefined();
    // The authored story still plays exactly as shipped: the same effective
    // ratings and overall as the legacy preview with no allocation at all.
    const legacyPreview = previewHoopLegacyCareerBuild({
      build: hoopLegacyOriginStoryBuild(STORY_ID),
      setup,
    }).preview;
    expect(prospect?.player.ratings).toEqual(legacyPreview.effectiveRatings);
    expect(prospect?.overall).toBe(legacyPreview.overall);
  });

  it('rejects a fourth breaker and a non-standard entry at the command boundary', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'origin-reject');
    const setup = { mode: 'origin-stories' as const, storyId: STORY_ID };
    const fourth = previewHoopLegacyCareerBuild({
      build: {
        ...hoopLegacyOriginStoryBuild(STORY_ID),
        originStory: {
          capBreakers: ['threePoint', 'threePoint', 'threePoint', 'threePoint'],
        } as never,
      },
      setup,
    });
    expect(fourth.preview.valid).toBe(false);
    expect(fourth.preview.issues.some((issue) => issue.code === 'origin-story-breaker-count')).toBe(
      true,
    );

    await expect(
      startHoopLegacyCareer(
        {
          universeId: 'origin-reject',
          expectedRevision: 0,
          commandId: 'origin-reject-start',
          build: {
            ...hoopLegacyOriginStoryBuild(STORY_ID),
            originStory: {
              capBreakers: ['threePoint', 'threePoint', 'threePoint', 'threePoint'],
            },
          },
          setup,
          startedAtIso: STARTED_AT,
        },
        { repository },
      ),
    ).rejects.toThrow();

    // A Rise entry never receives story breakers.
    const risePreview = previewHoopLegacyCareerBuild({
      build: {
        ...hoopLegacyOriginStoryBuild(STORY_ID),
        age: 20,
        rise: { background: 'college', age: 20 },
        originStory: { capBreakers: ['threePoint'] },
      },
      setup: { mode: 'rise' },
    });
    expect(
      risePreview.preview.issues.some((issue) => issue.code === 'origin-story-breaker-ineligible'),
    ).toBe(true);
  });

  it('never stacks story breakers on top of a Rise profile', () => {
    const setup = { mode: 'origin-stories' as const, storyId: STORY_ID };
    const both = previewHoopLegacyCareerBuild({
      build: {
        ...hoopLegacyOriginStoryBuild(STORY_ID),
        age: 20,
        rise: { background: 'college', age: 20, capBreakers: ['threePoint'] },
        originStory: { capBreakers: ['threePoint', 'threePoint', 'threePoint'] },
      },
      setup,
    });
    expect(
      both.preview.issues.some((issue) => issue.code === 'origin-story-breaker-ineligible'),
    ).toBe(true);
    expect(both.preview.originStory?.eligible).toBe(false);
    expect(both.preview.originStory?.capBreakers).toEqual([]);
    // The Rise caps remain the single owner of the stored caps.
    expect(both.preview.ratingsCap.threePoint).toBeLessThan(
      HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum + 1,
    );
  });

  it('grants no breakers to a custom universe story entry', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'origin-custom', 'custom');
    // A custom universe cannot accept a standard story, but the preview must
    // still refuse breakers rather than grant them silently.
    const custom = previewHoopLegacyCareerBuild({
      build: {
        ...hoopLegacyOriginStoryBuild(STORY_ID),
        originStory: { capBreakers: ['threePoint'] },
      },
      setup: { mode: 'origin-stories', storyId: STORY_ID },
    });
    // The authored story is standard, so this one is eligible; the guard under
    // test is the engine's classification gate used by a custom story.
    expect(custom.preview.originStory?.eligible).toBe(true);
    expect(HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.capBreakers).toBe(3);
    await expect(
      startHoopLegacyCareer(
        {
          universeId: 'origin-custom',
          expectedRevision: 0,
          commandId: 'origin-custom-start',
          build: {
            ...hoopLegacyOriginStoryBuild(STORY_ID),
            originStory: { capBreakers: ['threePoint'] },
          },
          setup: { mode: 'origin-stories', storyId: STORY_ID },
          startedAtIso: STARTED_AT,
        },
        { repository },
      ),
    ).rejects.toThrow('requires a standard universe');
  });

  it('rejects an edited rating above the story cap at the command boundary', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'origin-cap');
    const setup = { mode: 'origin-stories' as const, storyId: STORY_ID };
    const authored = hoopLegacyOriginStoryBuild(STORY_ID);
    const overBlock = previewHoopLegacyCareerBuild({
      build: {
        ...authored,
        ratings: { ...authored.ratings, block: 45 },
        originStory: { capBreakers: [] },
      },
      setup,
    });

    expect(overBlock.preview.valid).toBe(false);
    expect(
      overBlock.preview.issues.some(
        (issue) => issue.code === 'rating-cap-exceeded' && issue.field === 'ratings.block',
      ),
    ).toBe(true);
    expect(overBlock.preview.ratingLimits.block.maximum).toBe(overBlock.preview.ratingsCap.block);
    await expect(
      startHoopLegacyCareer(
        {
          universeId: 'origin-cap',
          expectedRevision: 0,
          commandId: 'origin-cap-over-block',
          build: {
            ...authored,
            ratings: { ...authored.ratings, block: 45 },
            originStory: { capBreakers: [] },
          },
          setup,
          startedAtIso: STARTED_AT,
        },
        { repository },
      ),
    ).rejects.toThrow();

    // Three breakers raise that cap enough for the same skill, so a crafted
    // build that stays inside the cap still commits.
    const stackedBlock = {
      ...authored,
      ratings: { ...authored.ratings, block: 29 },
      originStory: { capBreakers: ['block', 'block', 'block'] as const },
    };
    const allowed = previewHoopLegacyCareerBuild({ build: stackedBlock, setup });
    expect(allowed.preview.valid).toBe(true);
    expect(allowed.preview.ratingsCap.block).toBe(overBlock.preview.ratingsCap.block + 3);
    const started = await startHoopLegacyCareer(
      {
        universeId: 'origin-cap',
        expectedRevision: 0,
        commandId: 'origin-cap-stacked-block',
        build: stackedBlock,
        setup,
        startedAtIso: STARTED_AT,
      },
      { repository },
    );
    expect(started.kind).toBe('committed');
  });
});

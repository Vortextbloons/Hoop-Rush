import { describe, expect, it } from 'bun:test';
import {
  REQUIRED_RATING_KEYS,
  canonicalJson,
  eraSimulationProfileSchema,
  hoopLegacyStartCareerCommandSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type ModernRoster,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { hoopLegacyRiseBackgroundProfile, previewHoopLegacyBuild } from '@hoop-rush/engine';
import {
  createHoopLegacyUniverse,
  openHoopLegacyCareer,
  previewHoopLegacyCareerBuild,
  startHoopLegacyCareer,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository } from './season-test-support.ts';

const SEED = seedSchema.parse('cd34ef5678901234'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';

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

async function createUniverse(repository: MemoryHoopLegacySeasonRepository, universeId: string) {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  return (
    await createHoopLegacyUniverse(
      {
        universeId,
        universeKind: 'standard',
        seed: SEED,
        roster,
        profile,
        createdAtIso: CREATED_AT,
      },
      { repository },
    )
  ).universe;
}

function ratingsAt(value: number): SimulationRatings {
  return Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, value])) as SimulationRatings;
}

function collegeBuild() {
  const profile = hoopLegacyRiseBackgroundProfile({
    background: 'college',
    age: 20,
    positions: ['SG'],
    heightInches: 78,
    weightLbs: 205,
  });
  return {
    displayName: 'Rise Rookie',
    age: 20,
    positions: ['SG'] as const,
    heightInches: 78,
    weightLbs: 205,
    ratings: { ...profile.baselineRatings },
    rise: { background: 'college' as const, age: 20, capBreakers: ['threePoint'] as const },
  };
}

/** A Rise build whose three breakers all target the same attribute. */
function stackedBreakerBuild() {
  const profile = hoopLegacyRiseBackgroundProfile({
    background: 'college',
    age: 20,
    positions: ['SG'],
    heightInches: 78,
    weightLbs: 205,
  });
  return {
    displayName: 'Stacked Breakers',
    age: 20,
    positions: ['SG'] as const,
    heightInches: 78,
    weightLbs: 205,
    ratings: { ...profile.baselineRatings, threePoint: profile.baselineRatings.threePoint + 2 },
    rise: {
      background: 'college' as const,
      age: 20,
      capBreakers: ['threePoint', 'threePoint', 'threePoint'] as const,
    },
  };
}

describe('Hoop Legacy V1.5 Rise career entry', () => {
  it('previews a Rise build with caps and rejects an impossible allocation clearly', () => {
    const build = { ...collegeBuild(), positions: [...collegeBuild().positions] };
    const preview = previewHoopLegacyCareerBuild({ build });
    expect(preview.preview.valid).toBe(true);
    expect(preview.preview.rise).not.toBeNull();
    if (preview.preview.rise === null) throw new Error('expected a rise preview');
    expect(preview.preview.rise.capBreakersRemaining).toBe(2);
    const threePointCap = preview.preview.rise.attributes.find(
      (entry) => entry.rating === 'threePoint',
    );
    expect(threePointCap?.base).toBeDefined();
    expect(preview.preview.ratingsCap.threePoint).toBe((threePointCap?.base ?? 0) + 1);

    const overCap = previewHoopLegacyCareerBuild({
      build: {
        ...build,
        ratings: { ...ratingsAt(40), threePoint: preview.preview.ratingsCap.threePoint + 25 },
      },
    });
    expect(overCap.preview.valid).toBe(false);
    expect(overCap.preview.issues.length).toBeGreaterThan(0);
  });

  it('persists exact Rise choices on the saved draft and roster addition', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'rise-entry');
    const build = collegeBuild();
    const started = await startHoopLegacyCareer(
      {
        universeId: 'rise-entry',
        expectedRevision: 0,
        commandId: 'rise-entry-start',
        build,
        startedAtIso: STARTED_AT,
      },
      { repository },
    );
    expect(started.kind).toBe('committed');
    if (started.kind === 'stale') throw new Error('Expected a committed Rise career');

    const draft = started.draft;
    if (draft === null) throw new Error('Expected saved draft facts');
    const prospect = draft.prospects.find((entry) => entry.prospectId === draft.userProspectId);
    expect(prospect?.riseProfile?.background).toBe('college');
    expect(prospect?.riseProfile?.age).toBe(20);
    expect(prospect?.riseProfile?.capBreakers).toEqual(['threePoint']);
    expect(prospect?.developmentCaps).toEqual(prospect?.riseProfile?.developmentCaps);

    if (started.universe.league?.version === 2) {
      // Canonical entry stores caps on the live row; profile facts stay on the draft.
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
      expect(addition?.riseProfile?.standoutTool).toBe(prospect?.riseProfile?.standoutTool);
    }
  });

  it('keeps legacy commands that omit the Rise input working unchanged', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'rise-legacy');
    const command = {
      universeId: 'rise-legacy',
      expectedRevision: 0,
      commandId: 'rise-legacy-start',
      build: {
        displayName: 'Legacy Rookie',
        age: 21,
        positions: ['SG'] as const,
        heightInches: 76,
        weightLbs: 195,
        ratings: ratingsAt(55),
      },
      startedAtIso: STARTED_AT,
    };
    const started = await startHoopLegacyCareer(command, { repository });
    expect(started.kind).toBe('committed');
    if (started.kind === 'stale') throw new Error('Expected a committed legacy career');
    const prospect = started.draft?.prospects.find(
      (entry) => entry.prospectId === started.draft?.userProspectId,
    );
    expect(prospect?.developmentCaps).toBeUndefined();
    expect(prospect?.riseProfile).toBeUndefined();

    const stored = repository.careerCommands.get(command.commandId);
    if (stored === undefined || stored.kind !== 'start-career') {
      throw new Error('Expected a stored command');
    }
    expect(canonicalJson(stored.command)).toBe(
      canonicalJson(hoopLegacyStartCareerCommandSchema.parse(stored.command)),
    );
    expect(stored.command).not.toHaveProperty('build.rise');
  });

  it('stacks three breakers on one attribute through the real start command and after reload', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'rise-stack');
    const build = stackedBreakerBuild();
    const preview = previewHoopLegacyCareerBuild({ build }).preview;
    expect(preview.valid).toBe(true);
    if (preview.rise === null) throw new Error('expected a rise preview');
    expect(preview.rise.capBreakers).toEqual(['threePoint', 'threePoint', 'threePoint']);
    expect(preview.rise.capBreakersRemaining).toBe(0);
    const baseCaps = hoopLegacyRiseBackgroundProfile({
      background: 'college',
      age: 20,
      positions: ['SG'],
      heightInches: 78,
      weightLbs: 205,
    }).attributeCaps;
    expect(preview.ratingsCap.threePoint).toBe(baseCaps.threePoint + 3);
    // Stacking is cap-only: the entered gain of two points is what the player
    // plays at, and the cap sits three above the pre-breaker cap.
    expect(preview.effectiveRatings.threePoint).toBe(
      hoopLegacyRiseBackgroundProfile({
        background: 'college',
        age: 20,
        positions: ['SG'],
        heightInches: 78,
        weightLbs: 205,
      }).baselineRatings.threePoint + 2,
    );
    expect(preview.overall).toBe(
      previewHoopLegacyBuild({ ...build, rise: { background: 'college', age: 20 } }).overall,
    );
    expect(preview.spent).toBeGreaterThan(0);

    const started = await startHoopLegacyCareer(
      {
        universeId: 'rise-stack',
        expectedRevision: 0,
        commandId: 'rise-stack-start',
        build,
        startedAtIso: STARTED_AT,
      },
      { repository },
    );
    expect(started.kind).toBe('committed');
    if (started.kind === 'stale') throw new Error('Expected a committed stacked-breaker career');
    const draft = started.draft;
    if (draft === null) throw new Error('Expected saved draft facts');
    const prospect = draft.prospects.find((entry) => entry.prospectId === draft.userProspectId);
    expect(prospect?.riseProfile?.capBreakers).toEqual(['threePoint', 'threePoint', 'threePoint']);
    expect(prospect?.developmentCaps?.threePoint).toBe(baseCaps.threePoint + 3);
    expect(prospect?.riseProfile?.developmentCaps.threePoint).toBe(baseCaps.threePoint + 3);
    expect(prospect?.age).toBe(20);
    expect(prospect?.riseProfile?.age).toBe(20);

    // Reload the persisted draft: the stacked breakers and caps survive as stored.
    const reopened = await openHoopLegacyCareer({ universeId: 'rise-stack' }, { repository });
    const reloaded = reopened?.draft?.prospects.find(
      (entry) => entry.prospectId === reopened.draft?.userProspectId,
    );
    expect(reloaded?.riseProfile).toEqual(prospect?.riseProfile);
    expect(reloaded?.developmentCaps).toEqual(prospect?.developmentCaps);
    expect(reloaded?.age).toBe(20);
    expect(reloaded?.player.ratings.threePoint).toBe(prospect?.player.ratings.threePoint);
  });

  it('rejects a Rise age that disagrees with the build age at the command boundary', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'rise-age-mismatch');
    const build = { ...collegeBuild(), rise: { background: 'college' as const, age: 21 } };
    await expect(
      startHoopLegacyCareer(
        {
          universeId: 'rise-age-mismatch',
          expectedRevision: 0,
          commandId: 'rise-age-mismatch-start',
          build,
          startedAtIso: STARTED_AT,
        },
        { repository },
      ),
    ).rejects.toThrow();
  });

  it('rejects an age outside the chosen pathway window', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'rise-age');
    const build = {
      ...collegeBuild(),
      age: 23,
      rise: { background: 'high-school' as const, age: 23 },
    };
    await expect(
      startHoopLegacyCareer(
        {
          universeId: 'rise-age',
          expectedRevision: 0,
          commandId: 'rise-age-start',
          build,
          startedAtIso: STARTED_AT,
        },
        { repository },
      ),
    ).rejects.toThrow();
  });
});

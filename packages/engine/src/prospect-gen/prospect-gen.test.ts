import { describe, expect, test } from 'bun:test';
import {
  PROGRESSION_TENDENCY_KEYS,
  PROSPECT_HIDDEN_ARCS,
  PROSPECT_REGIONS,
  REQUIRED_RATING_KEYS,
  bloodlineParentSchema,
  draftProspectSchema,
  franchiseIdSchema,
  prospectClassThemeSchema,
  prospectDraftClassSchema,
  prospectProfileSchema,
  type DraftTeam,
} from '@hoop-rush/data-contracts';
import { runAutoDraft } from '../draft-lab/auto-draft.ts';
import { scoutProspect } from '../draft-lab/scouting.ts';
import { createRng } from '../sim/rng.ts';
import {
  generateProspectDraftClass,
  generateProspectName,
  isRealLegendName,
  normalizeNameKey,
  progressionTrajectoryForArc,
  REGION_NAME_POOLS,
  simulateProspectDynasty,
  toDraftProspect,
  toScoutedProspect,
} from './index.ts';
import { ORIGIN_PATH_DEFINITIONS } from './backgrounds.ts';
import { generateProspectCore } from './profiles.ts';
import { heritageForName } from './names.ts';

const DYNASTY_SEED = 'prospect-gen-7';
const dynasty = simulateProspectDynasty({ seed: DYNASTY_SEED, classes: 20, classSize: 15 });
const allProspects = dynasty.classes.flatMap((entry) => entry.prospects);

describe('prospect generation determinism', () => {
  test('same seed produces identical classes and digest', () => {
    const again = simulateProspectDynasty({ seed: DYNASTY_SEED, classes: 20, classSize: 15 });
    expect(again.audit.determinismDigest).toBe(dynasty.audit.determinismDigest);
    expect(again.classes).toEqual(dynasty.classes);
    expect(again.audit).toEqual(dynasty.audit);
  });

  test('different seed changes the generated history', () => {
    const other = simulateProspectDynasty({ seed: 'prospect-gen-8', classes: 5, classSize: 10 });
    const baseline = simulateProspectDynasty({
      seed: 'prospect-gen-7',
      classes: 5,
      classSize: 10,
    });
    expect(other.audit.determinismDigest).not.toBe(baseline.audit.determinismDigest);
  });

  test('single-class generator is deterministic and schema-valid', () => {
    const first = generateProspectDraftClass({ seed: 'class-seed-a', classYear: 2029 });
    const second = generateProspectDraftClass({ seed: 'class-seed-a', classYear: 2029 });
    expect(second.draftClass).toEqual(first.draftClass);
    expect(prospectDraftClassSchema.safeParse(first.draftClass).success).toBe(true);
  });
});

describe('name engine and origin pairing', () => {
  test('every region pool is populated and names match their region heritage/country', () => {
    for (const region of PROSPECT_REGIONS) {
      const pool = REGION_NAME_POOLS[region];
      expect(pool.firstNames.length).toBeGreaterThanOrEqual(20);
      expect(pool.lastNames.length).toBeGreaterThanOrEqual(20);
      expect(pool.cities.length).toBeGreaterThanOrEqual(5);
      for (let index = 0; index < 6; index += 1) {
        const rng = createRng(`region-name-test:${region}:${String(index)}`);
        const generated = generateProspectName({
          rng,
          region,
          usedNameKeys: new Set(),
          classSurnames: new Map(),
        });
        const city = pool.cities.find((entry) => entry.city === generated.hometown);
        expect(city).toBeDefined();
        expect(city?.country).toBe(generated.country);
        expect(generated.heritageBucket).toBe(heritageForName(region, generated.lastName));
        expect(generated.displayName).toBe(
          [generated.firstName, generated.lastName, generated.suffix ?? '']
            .filter((part) => part.length > 0)
            .join(' '),
        );
      }
    }
  });

  test('name generator produces suffixes, initials, hyphenated surnames, and nicknames', () => {
    const rng = createRng('name-feature-sampling');
    let suffixCount = 0;
    let initialCount = 0;
    let hyphenCount = 0;
    for (let index = 0; index < 160; index += 1) {
      const generated = generateProspectName({
        rng,
        region: 'us-south',
        usedNameKeys: new Set(),
        classSurnames: new Map(),
      });
      if (generated.suffix !== null) suffixCount += 1;
      if (generated.firstName.includes('.')) initialCount += 1;
      if (generated.lastName.includes('-')) hyphenCount += 1;
    }
    expect(suffixCount).toBeGreaterThan(0);
    expect(initialCount).toBeGreaterThan(0);
    expect(hyphenCount).toBeGreaterThan(0);
  });

  test('real legend exact names are blocked, including with suffixes', () => {
    expect(isRealLegendName('LeBron James')).toBe(true);
    expect(isRealLegendName('Nikola Jokić')).toBe(true);
    expect(isRealLegendName('Nikola Vučević Jr.')).toBe(true);
    expect(isRealLegendName('Kofi Mensah')).toBe(false);
    for (const prospect of allProspects) {
      if (prospect.originPath === 'bloodline') continue;
      expect(isRealLegendName(prospect.displayName)).toBe(false);
    }
  });

  test('names are unique within classes and across the 10-year window', () => {
    for (const draftClass of dynasty.classes) {
      const names = draftClass.prospects.map((prospect) => prospect.displayName);
      expect(new Set(names).size).toBe(names.length);
    }
    expect(dynasty.audit.duplicateNameSameClassCount).toBe(0);
    expect(dynasty.audit.duplicateNameRecentWindowCount).toBe(0);
  });

  test('generated names stay paired with region/country/heritage', () => {
    for (const prospect of allProspects) {
      const pool = REGION_NAME_POOLS[prospect.region];
      const city = pool.cities.find((entry) => entry.city === prospect.hometown);
      expect(city).toBeDefined();
      expect(city?.country).toBe(prospect.country);
      if (prospect.originPath !== 'bloodline') {
        expect(prospect.heritageBucket).toBe(heritageForName(prospect.region, prospect.lastName));
      }
    }
  });
});

describe('full basketball profile validity and background effects', () => {
  test('20-year audit class output validates against Zod schemas', () => {
    expect(dynasty.audit.classesSimulated).toBe(20);
    expect(dynasty.audit.totalProspects).toBe(300);
    for (const draftClass of dynasty.classes) {
      expect(prospectDraftClassSchema.safeParse(draftClass).success).toBe(true);
    }
  });

  test('every prospect carries full 18 ratings and 23 unanchored tendencies', () => {
    for (const prospect of allProspects) {
      expect(prospectProfileSchema.safeParse(prospect).success).toBe(true);
      expect(Object.keys(prospect.ratings).sort()).toEqual([...REQUIRED_RATING_KEYS].sort());
      expect(Object.keys(prospect.ratings).length).toBe(18);
      expect(Object.keys(prospect.tendencies).sort()).toEqual(
        [...PROGRESSION_TENDENCY_KEYS].sort(),
      );
      expect(Object.keys(prospect.tendencies).length).toBe(23);
      for (const key of REQUIRED_RATING_KEYS) {
        const value = prospect.ratings[key];
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(100);
      }
      for (const key of PROGRESSION_TENDENCY_KEYS) {
        const value = prospect.tendencies[key];
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(100);
      }
      expect(prospect.trueFloorOverall).toBeLessThanOrEqual(prospect.trueOverall);
      expect(prospect.trueOverall).toBeLessThanOrEqual(prospect.trueCeilingOverall);
      expect('anchors' in prospect).toBe(false);
      expect('reconstructedThreePoint' in prospect).toBe(false);
      expect(prospect.shadesOf.length).toBeGreaterThanOrEqual(1);
      expect(prospect.shadesOf.length).toBeLessThanOrEqual(2);
      expect(prospect.nickname === null || prospect.nickname.length > 0).toBe(true);
      expect(prospect.scoutingBio.toLowerCase()).not.toContain('ovr');
      expect(prospect.scoutingBio.toLowerCase()).not.toContain('baseline');
      expect(prospect.portrait.source.kind).toBe('deck');
      expect(prospect.portrait.styleTag).not.toBeNull();
      expect(prospect.portrait.recipe.rimTintTeamId).toBeNull();
      expect('agingPairId' in prospect.portrait.recipe).toBe(false);
      if (prospect.portrait.recipe.mirror) {
        expect(prospect.portrait.symmetrical).toBe(true);
      }
      if (prospect.portrait.recipe.faceGear !== 'none') {
        expect(prospect.portrait.supportsFaceGear).toBe(true);
      }
      if (!prospect.isGenerationalUnicorn) {
        expect(prospect.portrait.tier).toBe('standard');
        expect(prospect.portrait.recipe.faceGear).toBe('none');
      }
    }
  });

  test('origin paths shape age, polish, and ceiling', () => {
    const byPath = new Map<string, typeof allProspects>();
    for (const prospect of allProspects) {
      const list = byPath.get(prospect.originPath) ?? [];
      list.push(prospect);
      byPath.set(prospect.originPath, list);
    }
    for (const [path, players] of byPath) {
      const definition = ORIGIN_PATH_DEFINITIONS[path as keyof typeof ORIGIN_PATH_DEFINITIONS];
      expect(players.length).toBeGreaterThan(0);
      for (const player of players) {
        expect(player.age).toBeGreaterThanOrEqual(definition.ageRange[0]);
        expect(player.age).toBeLessThanOrEqual(definition.ageRange[1]);
      }
    }
    const average = (
      players: typeof allProspects,
      pick: (prospect: (typeof allProspects)[number]) => number,
    ): number =>
      players.reduce((sum, player) => sum + pick(player), 0) / Math.max(1, players.length);
    const oneAndDone = byPath.get('one-and-done') ?? [];
    const fourYear = byPath.get('four-year-college') ?? [];
    const prep = byPath.get('prep-academy') ?? [];
    const overseas = byPath.get('overseas-pro') ?? [];
    expect(oneAndDone.length).toBeGreaterThan(0);
    expect(fourYear.length).toBeGreaterThan(0);
    expect(prep.length).toBeGreaterThan(0);
    expect(overseas.length).toBeGreaterThan(0);
    expect(average(oneAndDone, (player) => player.age)).toBeLessThan(
      average(fourYear, (player) => player.age),
    );
    expect(
      average(fourYear, (player) =>
        player.originPath === 'four-year-college' ? player.ratings.offensiveIq : 0,
      ),
    ).toBeGreaterThan(
      average(oneAndDone, (player) =>
        player.originPath === 'one-and-done' ? player.ratings.offensiveIq : 0,
      ),
    );
    expect(
      average(oneAndDone, (player) => player.trueCeilingOverall - player.trueOverall),
    ).toBeGreaterThan(
      average(fourYear, (player) => player.trueCeilingOverall - player.trueOverall),
    );
    expect(
      average(prep, (player) => player.trueCeilingOverall - player.trueOverall),
    ).toBeGreaterThan(
      average(fourYear, (player) => player.trueCeilingOverall - player.trueOverall),
    );
    expect(average(overseas, (player) => player.ratings.passing)).toBeGreaterThan(
      average(oneAndDone, (player) => player.ratings.passing),
    );
  });

  test('themes vary, unicorns are hero-dealt and top-three, and all hidden arcs appear', () => {
    expect(
      Object.values(dynasty.audit.themeCounts).filter((count) => count > 0).length,
    ).toBeGreaterThanOrEqual(4);
    expect(PROSPECT_HIDDEN_ARCS.filter((arc) => dynasty.audit.arcCounts[arc] > 0).length).toBe(
      PROSPECT_HIDDEN_ARCS.length,
    );
    expect(dynasty.audit.unicornCount).toBeGreaterThan(0);
    for (const draftClass of dynasty.classes) {
      for (const [index, prospect] of draftClass.prospects.entries()) {
        if (prospect.isGenerationalUnicorn) {
          expect(index).toBeLessThan(3);
          expect(prospect.portrait.tier).toBe('hero');
          expect(prospect.portrait.portraitId.startsWith('pp-hero-')).toBe(true);
          expect(prospect.hypeTag).toBe('Generational Unicorn');
          expect(prospect.nickname).not.toBeNull();
        } else {
          expect(prospect.portrait.tier).toBe('standard');
        }
      }
    }
    expect(dynasty.audit.weirdBuilds.some((entry) => entry.isUnicorn)).toBe(true);
    expect(prospectClassThemeSchema.options.length).toBe(7);
  });
});

describe('bloodline hooks', () => {
  test('dynasty archives retired stars and produces bloodline prospects', () => {
    expect(dynasty.audit.bloodlineCount).toBeGreaterThan(0);
    const bloodlines = allProspects.filter((prospect) => prospect.bloodline !== null);
    for (const prospect of bloodlines) {
      expect(prospect.originPath).toBe('bloodline');
      expect(prospect.bloodline?.parentName.length).toBeGreaterThan(0);
      expect(prospect.bloodline?.inheritedTrait.length).toBeGreaterThan(0);
      expect(prospect.suffix).not.toBeNull();
      expect(prospect.bloodline?.lookalikePoolTag.length).toBeGreaterThan(0);
      if (prospect.portrait.bloodlinePoolTag !== null) {
        expect(prospect.portrait.bloodlinePoolTag.startsWith('bloodline:')).toBe(true);
      }
    }
  });

  test('bloodline rolls tie surname/heritage to the injected archive (legend surname allowed)', () => {
    const parent = bloodlineParentSchema.parse({
      parentId: 'legend-test',
      displayName: 'LeBron James',
      surname: 'James',
      region: 'us-south',
      regionBucket: 'north-american',
      primaryPosition: 'SF',
      signatureTrait: 'uncanny court vision',
      eraLabel: '2020s',
      familyPoolTag: 'na-w-01',
      portraitId: null,
    });
    let found = null;
    for (let year = 2027; year <= 2056; year += 1) {
      const result = generateProspectDraftClass({
        seed: 'bloodline-injected-test',
        classYear: year,
        classSize: 15,
        bloodlineArchive: [parent],
      });
      const match = result.draftClass.prospects.find(
        (prospect) => prospect.bloodline?.parentPlayerId === 'legend-test',
      );
      if (match !== undefined) {
        found = match;
        break;
      }
    }
    expect(found).not.toBeNull();
    expect(found?.lastName).toBe('James');
    expect(found?.region).toBe('us-south');
    expect(found?.heritageBucket).toBe('north-american');
    expect(found?.originPath).toBe('bloodline');
    expect(found?.originDetail ?? '').toContain('LeBron James');
    expect(found?.portrait.bloodlinePoolTag).toBe('bloodline:na-w-01');
  });

  test('a direct bloodline core shares surname/heritage and inherited trait', () => {
    const parent = bloodlineParentSchema.parse({
      parentId: 'legend-direct',
      displayName: 'Andre Beaumont',
      surname: 'Beaumont',
      region: 'us-south',
      regionBucket: 'north-american',
      primaryPosition: 'SF',
      signatureTrait: 'silky shooting touch',
      eraLabel: '2010s',
      familyPoolTag: 'na-w-01',
      portraitId: null,
    });
    const core = generateProspectCore({
      seed: 'direct-bloodline-test',
      classYear: 2030,
      index: 0,
      theme: 'standard',
      region: parent.region,
      primaryPosition: parent.primaryPosition,
      originPath: 'bloodline',
      age: 19,
      targetOverall: 75,
      isUnicorn: false,
      usedNameKeys: new Set(),
      classSurnames: new Map(),
      bloodline: { parent, relation: 'son' },
    });
    expect(core.lastName).toBe('Beaumont');
    expect(core.heritageBucket).toBe('north-american');
    expect(core.originPath).toBe('bloodline');
    expect(core.bloodline?.inheritedTrait).toBe('silky shooting touch');
    expect(core.suffix).not.toBeNull();
  });
});

describe('draft pipeline adapters', () => {
  test('matches through DraftProspect, scouting fog of war, and auto-draft', () => {
    const firstClass = dynasty.classes[0];
    expect(firstClass).toBeDefined();
    const prospects = firstClass?.prospects ?? [];
    const draftProspects = prospects.map((prospect) => toDraftProspect(prospect));
    for (const draftProspect of draftProspects) {
      expect(draftProspectSchema.safeParse(draftProspect).success).toBe(true);
    }
    const scouted = prospects
      .slice(0, 6)
      .map((prospect) => toScoutedProspect(prospect, 'basic', 'adapter-test'));
    expect(scouted[0]?.scoutingLevel).toBe('basic');
    expect(scouted[0]?.displayName).toBe(prospects[0]?.displayName);
    const directScout = scoutProspect(
      toDraftProspect(prospects[0] as (typeof prospects)[number]),
      'basic',
      createRng('adapter-direct'),
    );
    expect(prospects[0]?.prospectId).toBe(directScout.prospectId);

    const teamA: DraftTeam = {
      teamId: franchiseIdSchema.parse('team-a'),
      displayName: 'Team A',
      gmPersonality: 'balanced',
      rosterPositions: ['PG', 'SG', 'SF', 'PF'],
      hasFranchiseCenter: false,
    };
    const teamB: DraftTeam = {
      teamId: franchiseIdSchema.parse('team-b'),
      displayName: 'Team B',
      gmPersonality: 'youth-movement',
      rosterPositions: ['PG', 'SG', 'SF', 'C'],
      hasFranchiseCenter: true,
    };
    const teams: DraftTeam[] = [teamA, teamB];
    const picks = runAutoDraft({
      order: [
        { pickNumber: 1, round: 1, teamId: teamA.teamId },
        { pickNumber: 2, round: 1, teamId: teamB.teamId },
      ],
      board: scouted,
      teams,
      seed: 'adapter-autodraft',
    });
    expect(picks).toHaveLength(2);
    expect(picks[0]?.prospectId).toBeDefined();
    expect(picks[1]?.prospectId).not.toBe(picks[0]?.prospectId);
  });

  test('hidden arcs map onto existing progression trajectories', () => {
    expect(progressionTrajectoryForArc('Prodigy')).toBe('Prodigy');
    expect(progressionTrajectoryForArc('Late Bloomer')).toBe('Late Bloomer');
    expect(progressionTrajectoryForArc('Ageless Ironman')).toBe('Ageless Ironman');
    expect(progressionTrajectoryForArc('Flash in the Pan')).toBe('Boom-or-Bust');
  });

  test('prospect ids are unique and stable across the dynasty', () => {
    const ids = allProspects.map((prospect) => prospect.prospectId);
    expect(new Set(ids).size).toBe(ids.length);
    const normalizedNames = allProspects.map((prospect) => normalizeNameKey(prospect.displayName));
    expect(new Set(normalizedNames).size).toBe(normalizedNames.length);
    const firstProspect = allProspects[0];
    expect(firstProspect?.prospectId).toMatch(/^pg-\d{4}-\d{3}$/);
  });
});

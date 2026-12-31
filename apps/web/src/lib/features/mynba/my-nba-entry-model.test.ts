import { describe, expect, test } from 'bun:test';
import { franchiseIdSchema, seasonKeySchema } from '@hoop-rush/data-contracts';
import {
  canStartFranchiseRun,
  defaultSeasonSelectionFor,
  featuredDetailFor,
  featuredTeamFor,
  filterMyNbaTeams,
  firstTeamIdForSeason,
  franchiseFeaturedTeamFor,
  hasCustomSaveNameInput,
  hotSeatFeaturedTeamFor,
  injuryFrequencyFromPreset,
  previewSaveNameFor,
  sameMyNbaSetupTeam,
  selectedTeamFor,
  slotCountsByKind,
  STAGE_LABELS,
  teamNameHintForSetup,
  teamsForSeason,
  VARIANT_CARDS,
  withInjuryFrequencyForSetup,
  type MyNbaVariantTeams,
} from './my-nba-entry-model.js';
import type { MyNbaSetupTeam, MyNbaStartingSeason } from './my-nba-types.js';

const season2012 = seasonKeySchema.parse('2012-13');
const season2023 = seasonKeySchema.parse('2023-24');
const okc = franchiseIdSchema.parse('okc');
const mia = franchiseIdSchema.parse('mia');
const sas = franchiseIdSchema.parse('sas');

const selectedThunder = { teamId: okc, name: 'Thunder' };
const thunder: MyNbaSetupTeam = { ...selectedThunder, seasonKey: season2012 };
const spursHistorical: MyNbaSetupTeam = {
  teamId: sas,
  name: 'Spurs',
  seasonKey: season2023,
};
const spursFantasy: MyNbaSetupTeam = {
  teamId: sas,
  name: 'San Antonio Spurs',
  seasonKey: season2023,
};

const seasons: readonly MyNbaStartingSeason[] = [
  {
    seasonKey: season2012,
    teams: [selectedThunder, { teamId: mia, name: 'Heat' }],
  },
  {
    seasonKey: season2023,
    teams: [{ teamId: sas, name: 'Spurs' }],
  },
];

const emptyVariantTeams: MyNbaVariantTeams = { historical: null, 'fantasy-draft': null };

describe('variant card model', () => {
  test('keeps copy and stage labels for every kind', () => {
    expect(Object.keys(VARIANT_CARDS).sort()).toEqual([
      'fantasy-draft',
      'franchise',
      'historical',
      'hot-seat',
    ]);
    expect(VARIANT_CARDS['hot-seat'].stageTitle).toBe('Take the hot seat');
    expect(VARIANT_CARDS['fantasy-draft'].facts).toEqual(['12 picks', 'Ungraded season']);
    expect(STAGE_LABELS.franchise).toBe('Franchise setup');
    expect(STAGE_LABELS['fantasy-draft']).toBe('Fantasy Draft setup');
  });

  test('maps the injury preset to a number or undefined', () => {
    expect(injuryFrequencyFromPreset('')).toBeUndefined();
    expect(injuryFrequencyFromPreset('55')).toBe(55);
    expect(injuryFrequencyFromPreset('150')).toBe(150);
  });
});

describe('franchise setup derivations', () => {
  test('selects teams for the active season and resolves the chosen team', () => {
    const teams = teamsForSeason(seasons, season2012);
    expect(teams.map((team) => team.teamId)).toEqual([okc, mia]);
    expect(teamsForSeason(seasons, '1999-00')).toEqual([]);
    expect(selectedTeamFor(teams, okc)?.name).toBe('Thunder');
    expect(selectedTeamFor(teams, franchiseIdSchema.parse('missing'))).toBeNull();
  });

  test('gates franchise start on season, team, and idle controller', () => {
    expect(canStartFranchiseRun('2012-13', 'okc', false)).toBe(true);
    expect(canStartFranchiseRun('', 'okc', false)).toBe(false);
    expect(canStartFranchiseRun('2012-13', '', false)).toBe(false);
    expect(canStartFranchiseRun('2012-13', 'okc', true)).toBe(false);
  });

  test('filters teams by name or abbreviation, preserving identity for empty queries', () => {
    const teams = teamsForSeason(seasons, season2012);
    expect(filterMyNbaTeams(teams, '')).toBe(teams);
    expect(filterMyNbaTeams(teams, '  ')).toBe(teams);
    expect(filterMyNbaTeams(teams, 'okc').map((team) => team.name)).toEqual(['Thunder']);
    expect(filterMyNbaTeams(teams, 'HEAT').map((team) => team.teamId)).toEqual([mia]);
    expect(filterMyNbaTeams(teams, 'zzz')).toEqual([]);
  });

  test('prefers the first team of a season on load and season switch', () => {
    expect(defaultSeasonSelectionFor(seasons)).toEqual({
      seasonKey: season2012,
      userTeamId: okc,
    });
    expect(defaultSeasonSelectionFor([])).toEqual({ seasonKey: '', userTeamId: '' });
    expect(firstTeamIdForSeason(seasons, season2023)).toBe(sas);
    expect(firstTeamIdForSeason(seasons, '1999-00')).toBe('');
  });

  test('counts saved slots for every kind', () => {
    expect(
      slotCountsByKind([
        { kind: 'franchise' },
        { kind: 'franchise' },
        { kind: 'historical' },
        { kind: 'fantasy-draft' },
      ]),
    ).toEqual({ franchise: 2, 'hot-seat': 0, historical: 1, 'fantasy-draft': 1 });
  });

  test('derives preview save names from team, season, and entered name', () => {
    expect(previewSaveNameFor(undefined, season2012, 'Mine')).toBe('');
    expect(previewSaveNameFor('Thunder', '', 'Mine')).toBe('');
    expect(previewSaveNameFor('Thunder', season2012, '   ')).toBe('Thunder 2012-13');
    expect(previewSaveNameFor('Thunder', season2012, '  My   Save ')).toBe('My Save');
    expect(previewSaveNameFor('Thunder', season2012, 'x'.repeat(60)).length).toBe(48);
    expect(hasCustomSaveNameInput('   ')).toBe(false);
    expect(hasCustomSaveNameInput(' Thunder ')).toBe(true);
  });
});

describe('featured team and hero detail', () => {
  test('builds franchise and hot-seat featured teams', () => {
    expect(franchiseFeaturedTeamFor(selectedThunder, season2012)).toEqual(thunder);
    expect(franchiseFeaturedTeamFor(selectedThunder, '')).toBeNull();
    expect(franchiseFeaturedTeamFor(null, season2012)).toBeNull();

    const hotSeat = hotSeatFeaturedTeamFor('okc-2012');
    expect(hotSeat).toEqual({
      teamId: 'thunder',
      name: 'Oklahoma City Thunder',
      seasonKey: '2012-13',
    });
    expect(hotSeatFeaturedTeamFor('unknown')).toBeNull();
    expect(hotSeatFeaturedTeamFor(undefined)).toBeNull();
  });

  test('switches featured sources by variant', () => {
    const sources = {
      franchise: thunder,
      hotSeat: hotSeatFeaturedTeamFor('okc-2012'),
      variantTeams: { historical: spursHistorical, 'fantasy-draft': spursFantasy },
    };
    expect(featuredTeamFor('franchise', sources)).toBe(thunder);
    expect(featuredTeamFor('hot-seat', sources)).toBe(sources.hotSeat);
    expect(featuredTeamFor('historical', sources)).toBe(spursHistorical);
    expect(featuredTeamFor('fantasy-draft', sources)).toBe(spursFantasy);
    expect(
      featuredTeamFor('historical', { ...sources, variantTeams: emptyVariantTeams }),
    ).toBeNull();
  });

  test('switches hero detail copy by variant', () => {
    expect(featuredDetailFor('franchise', 'okc-2012')).toBe('Ungraded · Your clock');
    expect(featuredDetailFor('hot-seat', 'okc-2012')).toBe('Pre-Harden Trade');
    expect(featuredDetailFor('hot-seat', 'unknown')).toBe('4-season clock');
    expect(featuredDetailFor('historical', 'okc-2012')).toBe('One-season challenge');
    expect(featuredDetailFor('fantasy-draft', 'okc-2012')).toBe('Draft your twelve · Ungraded');
  });
});

describe('embedded setup handoff', () => {
  test('resolves team-name hints only for embedded variants', () => {
    const variantTeams: MyNbaVariantTeams = {
      historical: spursHistorical,
      'fantasy-draft': spursFantasy,
    };
    expect(teamNameHintForSetup({ kind: 'historical', scenarioId: 'x' }, variantTeams)).toBe(
      'Spurs',
    );
    expect(
      teamNameHintForSetup(
        {
          kind: 'fantasy-draft',
          seasonKey: season2023,
          userTeamId: sas,
          playerIds: [],
        },
        variantTeams,
      ),
    ).toBe('San Antonio Spurs');
    expect(
      teamNameHintForSetup(
        { kind: 'franchise', seasonKey: season2023, userTeamId: sas },
        variantTeams,
      ),
    ).toBeUndefined();
    expect(
      teamNameHintForSetup({ kind: 'hot-seat', scenarioId: 'okc-2012' }, emptyVariantTeams),
    ).toBe(undefined);
  });

  test('merges injury frequency only into object setups', () => {
    expect(withInjuryFrequencyForSetup(null, 100)).toBeNull();
    expect(withInjuryFrequencyForSetup('raw', 100)).toBe('raw');
    const setup = { kind: 'franchise', seasonKey: '2012-13' };
    expect(withInjuryFrequencyForSetup(setup, undefined)).toBe(setup);
    expect(withInjuryFrequencyForSetup(setup, 55)).toEqual({
      kind: 'franchise',
      seasonKey: '2012-13',
      injuryFrequency: 55,
    });
  });

  test('compares setup teams by all identity fields', () => {
    expect(sameMyNbaSetupTeam(thunder, { ...thunder })).toBe(true);
    expect(sameMyNbaSetupTeam(null, null)).toBe(true);
    expect(sameMyNbaSetupTeam(thunder, null)).toBe(false);
    expect(sameMyNbaSetupTeam(thunder, { ...thunder, seasonKey: season2023 })).toBe(false);
  });
});

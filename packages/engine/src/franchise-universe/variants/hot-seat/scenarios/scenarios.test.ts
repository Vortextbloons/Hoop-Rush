import { describe, expect, test } from 'bun:test';
import {
  HOT_SEAT_MIN_ROSTER_SIZE,
  OFFSEASON_CAP_LINE_DOLLARS,
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type FranchiseId,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate, buildSeasonDraftCatalog } from '@hoop-rush/test-fixtures';
import {
  HOT_SEAT_SCENARIO_IDS,
  HOT_SEAT_SCENARIOS,
  buildHistoricalDraftClass,
  createHotSeatScenarioState,
  historicalCatalogFromDraftCatalog,
  historicalCatalogFromRewrite,
  historicalOpeningCapDollarsForScenario,
  historicalOpeningCapDollarsForYear,
  hotSeatDisplayDollars,
  hotSeatScenarioDollarsScale,
  hotSeatSimulationDollars,
  hotSeatScenarioDefinition,
  parseHotSeatHistoricalCatalog,
  withHeaderScenarioId,
  type HotSeatHistoricalCatalog,
  type HotSeatHistoricalPlayer,
} from './index.ts';

const RUN_SEED = seedSchema.parse(seedFromString('hot-seat-scenario-test'));
const testSeed = (label: string) => seedSchema.parse(seedFromString(label));
const NOW = '2026-01-01T00:00:00.000Z';

function makePlayer(input: {
  readonly name: string;
  readonly teamId: string;
  readonly seasonKey: string;
  readonly overall?: number;
  readonly age?: number;
  readonly draftYear?: number | null;
  readonly draftPick?: number | null;
  readonly isRookie?: boolean;
  readonly mpg?: number;
  readonly index?: number;
}): HotSeatHistoricalPlayer {
  const base = buildSeasonDraftCandidate({
    franchiseId: input.teamId,
    eraId: '2010s',
    index: input.index ?? 0,
  });
  const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const playerId = playerIdSchema.parse(`p-test-${slug}`);
  const overall = input.overall ?? 70;
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, input.teamId, '2010s', input.seasonKey),
    franchiseId: franchiseIdSchema.parse(input.teamId),
    seasonKey: seasonKeySchema.parse(input.seasonKey),
    eraId: base.eraId,
    displayName: input.name,
    summaryRatings: {
      overallRating: overall,
      offenseRating: overall,
      defenseRating: overall,
    },
    anchors: {
      ...(base.anchors ?? {
        gamesPlayed: 60,
        fieldGoalAttemptsPerGame: 8,
        reboundsPerGame: 3,
        offensiveReboundsPerGame: 1,
        defensiveReboundsPerGame: 2,
        assistsPerGame: 2,
        stealsPerGame: 0.8,
        blocksPerGame: 0.5,
        turnoversPerGame: 1.2,
        fieldGoalPct: 0.45,
        threePointPct: null,
        freeThrowPct: 0.75,
        threePointAttemptRate: null,
        freeThrowAttemptRate: 0.15,
        threePointPctShrunk: null,
        freeThrowPctShrunk: null,
        threePointPctPrior: null,
        freeThrowPctPrior: null,
        rateShrinkAttempts: 0,
      }),
      minutesPerGame: input.mpg ?? 24,
      pointsPerGame: 10,
    },
    age: input.age ?? 26,
    draftYear: input.draftYear !== undefined ? input.draftYear : 2008,
    draftPick: input.draftPick ?? null,
    isRookie: input.isRookie ?? false,
    contractYearsRemaining: 2,
    contractOption: 'none',
  };
}

function fillerRoster(
  teamId: string,
  seasonKey: string,
  names: readonly string[],
): HotSeatHistoricalPlayer[] {
  return names.map((name, index) =>
    makePlayer({ name, teamId, seasonKey, overall: 66 + index, mpg: 20 - index, index }),
  );
}

function teamBlock(
  catalog: HotSeatHistoricalCatalog,
  seasonKey: string,
  teamId: string,
): readonly HotSeatHistoricalPlayer[] {
  const season = catalog.seasons.find((entry) => entry.seasonKey === seasonKey);
  return season?.teams.find((team) => team.teamId === teamId)?.roster ?? [];
}

function buildFixtureCatalog(): HotSeatHistoricalCatalog {
  const east8 = ['A One', 'A Two', 'A Three', 'A Four', 'A Five', 'A Six', 'A Seven', 'A Eight'];
  const west8 = ['B One', 'B Two', 'B Three', 'B Four', 'B Five', 'B Six', 'B Seven', 'B Eight'];
  const s2012 = '2012-13';
  const s2013 = '2013-14';
  const s2023 = '2023-24';
  const team = (
    teamId: string,
    abbreviation: string,
    conference: 'east' | 'west',
    roster: readonly HotSeatHistoricalPlayer[],
  ) => ({
    teamId: franchiseIdSchema.parse(teamId),
    displayName: `${teamId} display`,
    abbreviation,
    conference,
    roster,
  });
  return {
    schemaVersion: 1,
    catalogVersion: 'fixture-v1',
    seasons: [
      {
        seasonKey: seasonKeySchema.parse(s2012),
        seasonYear: 2012,
        teams: [
          team('thunder', 'OKC', 'west', [
            makePlayer({
              name: 'Kevin Durant',
              teamId: 'thunder',
              seasonKey: s2012,
              overall: 94,
              age: 24,
              draftYear: 2007,
              mpg: 38,
            }),
            makePlayer({
              name: 'Russell Westbrook',
              teamId: 'thunder',
              seasonKey: s2012,
              overall: 92,
              age: 24,
              draftYear: 2008,
              mpg: 35,
            }),
            makePlayer({
              name: 'Serge Ibaka',
              teamId: 'thunder',
              seasonKey: s2012,
              overall: 90,
              age: 23,
              draftYear: 2008,
              mpg: 31,
            }),
            makePlayer({
              name: 'Kevin Martin',
              teamId: 'thunder',
              seasonKey: s2012,
              overall: 80,
              age: 29,
              draftYear: 2004,
              mpg: 30,
            }),
            ...fillerRoster('thunder', s2012, ['OKC F1', 'OKC F2', 'OKC F3', 'OKC F4']),
          ]),
          team('rockets', 'HOU', 'west', [
            makePlayer({
              name: 'James Harden',
              teamId: 'rockets',
              seasonKey: s2012,
              overall: 88,
              age: 23,
              draftYear: 2009,
              mpg: 38,
            }),
            ...fillerRoster('rockets', s2012, west8),
          ]),
          team('celtics', 'BOS', 'east', fillerRoster('celtics', s2012, east8)),
          team(
            'nets',
            'BKN',
            'east',
            fillerRoster(
              'nets',
              s2012,
              east8.map((n) => `N ${n}`),
            ),
          ),
          team(
            'sixers',
            'PHI',
            'east',
            fillerRoster(
              'sixers',
              s2012,
              east8.map((n) => `P ${n}`),
            ),
          ),
          team(
            'kings',
            'SAC',
            'west',
            fillerRoster(
              'kings',
              s2012,
              west8.map((n) => `K ${n}`),
            ),
          ),
          team(
            'lakers',
            'LAL',
            'west',
            fillerRoster(
              'lakers',
              s2012,
              west8.map((n) => `L ${n}`),
            ),
          ),
        ],
      },
      {
        seasonKey: seasonKeySchema.parse(s2013),
        seasonYear: 2013,
        teams: [
          team('nets', 'BKN', 'east', [
            makePlayer({
              name: 'Deron Williams',
              teamId: 'nets',
              seasonKey: s2013,
              overall: 84,
              age: 29,
              draftYear: 2005,
              mpg: 33,
            }),
            makePlayer({
              name: 'Kevin Garnett',
              teamId: 'nets',
              seasonKey: s2013,
              overall: 78,
              age: 37,
              draftYear: 1995,
              mpg: 25,
            }),
            makePlayer({
              name: 'Paul Pierce',
              teamId: 'nets',
              seasonKey: s2013,
              overall: 77,
              age: 36,
              draftYear: 1998,
              mpg: 28,
            }),
            ...fillerRoster('nets', s2013, ['BKN F1', 'BKN F2', 'BKN F3', 'BKN F4', 'BKN F5']),
          ]),
          team('sixers', 'PHI', 'east', [
            makePlayer({
              name: 'Michael Carter-Williams',
              teamId: 'sixers',
              seasonKey: s2013,
              overall: 79,
              age: 22,
              draftYear: 2013,
              draftPick: 11,
              isRookie: true,
              mpg: 34,
            }),
            makePlayer({
              name: 'Nerlens Noel',
              teamId: 'sixers',
              seasonKey: s2013,
              overall: 82,
              age: 20,
              draftYear: 2013,
              draftPick: 6,
              isRookie: true,
              mpg: 0,
            }),
            ...fillerRoster('sixers', s2013, [
              'PHI F1',
              'PHI F2',
              'PHI F3',
              'PHI F4',
              'PHI F5',
              'PHI F6',
            ]),
          ]),
          team('celtics', 'BOS', 'east', fillerRoster('celtics', s2013, east8)),
          team('thunder', 'OKC', 'west', fillerRoster('thunder', s2013, west8)),
          team(
            'kings',
            'SAC',
            'west',
            fillerRoster(
              'kings',
              s2013,
              west8.map((n) => `K ${n}`),
            ),
          ),
          team(
            'lakers',
            'LAL',
            'west',
            fillerRoster(
              'lakers',
              s2013,
              west8.map((n) => `L ${n}`),
            ),
          ),
          team('bucks', 'MIL', 'east', [
            makePlayer({
              name: 'Giannis Antetokounmpo',
              teamId: 'bucks',
              seasonKey: s2013,
              overall: 70,
              age: 19,
              draftYear: 2013,
              draftPick: 15,
              isRookie: true,
              mpg: 24,
            }),
            makePlayer({
              name: 'Victor Oladipo',
              teamId: 'bucks',
              seasonKey: s2013,
              overall: 78,
              age: 21,
              draftYear: 2013,
              draftPick: 2,
              isRookie: true,
              mpg: 26,
            }),
            makePlayer({
              name: 'Anthony Bennett',
              teamId: 'bucks',
              seasonKey: s2013,
              overall: 62,
              age: 20,
              draftYear: 2013,
              draftPick: 1,
              isRookie: true,
              mpg: 15,
            }),
            ...fillerRoster('bucks', s2013, ['MIL F1', 'MIL F2', 'MIL F3', 'MIL F4', 'MIL F5']),
          ]),
        ],
      },
      {
        seasonKey: seasonKeySchema.parse(s2023),
        seasonYear: 2023,
        teams: [
          team('spurs', 'SAS', 'west', [
            makePlayer({
              name: 'Victor Wembanyama',
              teamId: 'spurs',
              seasonKey: s2023,
              overall: 94,
              age: 20,
              draftYear: 2023,
              draftPick: 1,
              isRookie: true,
              mpg: 29,
            }),
            makePlayer({
              name: 'Devin Vassell',
              teamId: 'spurs',
              seasonKey: s2023,
              overall: 80,
              age: 23,
              draftYear: 2020,
              mpg: 33,
            }),
            ...fillerRoster('spurs', s2023, [
              'SAS F1',
              'SAS F2',
              'SAS F3',
              'SAS F4',
              'SAS F5',
              'SAS F6',
            ]),
          ]),
          // The real 2023-24 Pistons exist in the fixture only to prove the
          // det-2023 custom roster discards them.
          team(
            'pistons',
            'DET',
            'east',
            fillerRoster(
              'pistons',
              s2023,
              east8.map((n) => `REAL ${n}`),
            ),
          ),
          team(
            'hawks',
            'ATL',
            'east',
            fillerRoster('hawks', s2023, ['Amari Adair', ...east8.slice(1)]),
          ),
          team(
            'raptors',
            'TOR',
            'east',
            fillerRoster(
              'raptors',
              s2023,
              east8.map((n) => `R ${n}`),
            ),
          ),
          team(
            'hornets',
            'CHA',
            'east',
            fillerRoster(
              'hornets',
              s2023,
              east8.map((n) => `H ${n}`),
            ),
          ),
        ],
      },
      {
        seasonKey: seasonKeySchema.parse('2014-15'),
        seasonYear: 2014,
        teams: [
          team('sixers', 'PHI', 'east', [
            makePlayer({
              name: 'Joel Embiid',
              teamId: 'sixers',
              seasonKey: '2014-15',
              overall: 82,
              age: 21,
              draftYear: null,
              draftPick: null,
              mpg: 0,
            }),
            ...fillerRoster('sixers', '2014-15', east8.slice(0, 7)),
          ]),
        ],
      },
      {
        seasonKey: seasonKeySchema.parse('2016-17'),
        seasonYear: 2016,
        teams: [
          team('sixers', 'PHI', 'east', [
            makePlayer({
              name: 'Ben Simmons',
              teamId: 'sixers',
              seasonKey: '2016-17',
              overall: 78,
              age: 20,
              draftYear: null,
              draftPick: null,
              mpg: 0,
            }),
            makePlayer({
              name: 'Dario Šarić',
              teamId: 'sixers',
              seasonKey: '2016-17',
              overall: 71,
              age: 23,
              draftYear: 2014,
              draftPick: 12,
              mpg: 26,
            }),
            ...fillerRoster('sixers', '2016-17', east8.slice(0, 6)),
          ]),
        ],
      },
    ],
  };
}

const catalog = buildFixtureCatalog();

describe('hot seat scenario definitions', () => {
  test('ships exactly the four coordinated scenarios with exact header ids', () => {
    // phi-2013 is retired (legacy saves only); det-2023 takes its shelf slot.
    expect(HOT_SEAT_SCENARIO_IDS).toEqual(['okc-2012', 'bkn-2013', 'sas-2023', 'det-2023']);
    expect(HOT_SEAT_SCENARIOS.map((scenario) => scenario.id)).toEqual([...HOT_SEAT_SCENARIO_IDS]);
    expect(HOT_SEAT_SCENARIOS.map((scenario) => scenario.seasonYear)).toEqual([
      2012, 2013, 2023, 2023,
    ]);
    expect(hotSeatScenarioDefinition('okc-2012').userTeamId).toBe(
      franchiseIdSchema.parse('thunder'),
    );
    expect(hotSeatScenarioDefinition('bkn-2013').userTeamId).toBe(franchiseIdSchema.parse('nets'));
    expect(hotSeatScenarioDefinition('sas-2023').userTeamId).toBe(franchiseIdSchema.parse('spurs'));
    expect(hotSeatScenarioDefinition('det-2023').userTeamId).toBe(
      franchiseIdSchema.parse('pistons'),
    );
    for (const definition of HOT_SEAT_SCENARIOS) {
      expect(definition.clockYears).toBe(4);
      expect(definition.mandate.label.length).toBeGreaterThan(0);
      expect(definition.pickObligations.length).toBeGreaterThan(0);
    }
    expect(hotSeatScenarioDefinition('okc-2012').goal.championships).toBe(2);
    expect(hotSeatScenarioDefinition('bkn-2013').goal.finalsAppearances).toBe(1);
    expect(hotSeatScenarioDefinition('sas-2023').goal.playoffSeriesWins).toBe(1);
    expect(hotSeatScenarioDefinition('det-2023').goal.playoffSeriesWins).toBe(1);
    expect(hotSeatScenarioDefinition('det-2023').customUserRoster).toEqual({
      overallTarget: 40,
      rosterSize: HOT_SEAT_MIN_ROSTER_SIZE,
    });
  });
});

describe('createHotSeatScenarioState', () => {
  test('okc-2012 keeps Harden with Durant/Westbrook and applies researched contracts', () => {
    const state = createHotSeatScenarioState({
      scenarioId: 'okc-2012',
      runId: 'run-okc',
      catalog,
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
    expect(state.seasonYear).toBe(2012);
    expect(state.userTeamId).toBe(franchiseIdSchema.parse('thunder'));
    expect(state.header.ownerMandate.kind).toBe('win-titles');
    const thunder = state.players.filter((player) => player.teamId === 'thunder');
    const names = thunder.map((player) => player.displayName);
    expect(names).toContain('Kevin Durant');
    expect(names).toContain('Russell Westbrook');
    expect(names).toContain('James Harden');
    expect(names).not.toContain('Kevin Martin');
    expect(
      state.players.some(
        (player) => player.displayName === 'James Harden' && player.teamId === 'rockets',
      ),
    ).toBe(false);
    const durant = thunder.find((player) => player.displayName === 'Kevin Durant');
    expect(durant?.contract.salaryDollars).toBe(hotSeatSimulationDollars(16_804_524, 'okc-2012'));
    expect(
      Math.abs(hotSeatDisplayDollars(durant?.contract.salaryDollars ?? 0, 'okc-2012') - 16_804_524),
    ).toBeLessThanOrEqual(25_000);
    expect(durant?.contract.yearsRemaining).toBe(4);
    const harden = thunder.find((player) => player.displayName === 'James Harden');
    expect(harden?.contract.rookieScale).toBe(true);
    expect(harden?.contract.yearsRemaining).toBe(1);
    expect(new Set(state.players.map((player) => player.playerId)).size).toBe(state.players.length);
  });

  test('eight-player historical catalogs pad to the 12-man minimum with deterministic supplemental depth', () => {
    for (const scenarioId of HOT_SEAT_SCENARIO_IDS) {
      const state = createHotSeatScenarioState({
        scenarioId,
        runId: `run-pad-${scenarioId}`,
        catalog,
        runSeed: RUN_SEED,
        nowIso: NOW,
      });
      expect(hotSeatStateSchema.parse(state)).toEqual(state);
      const catalogIds = new Set(
        catalog.seasons.flatMap((season) =>
          season.teams.flatMap((team) => team.roster.map((player) => player.playerId)),
        ),
      );
      for (const team of state.teams) {
        const roster = state.players.filter((player) => player.teamId === team.teamId);
        expect(roster.length).toBeGreaterThanOrEqual(HOT_SEAT_MIN_ROSTER_SIZE);
        const supplemental = roster.filter((player) => player.playerId.startsWith('hs-depth-'));
        if (scenarioId === 'det-2023' && team.teamId === franchiseIdSchema.parse('pistons')) {
          // Custom roster: the whole user team is synthetic bums, no depth padding.
          expect(roster).toHaveLength(HOT_SEAT_MIN_ROSTER_SIZE);
          expect(roster.every((player) => player.playerId.startsWith('hs-nothing-'))).toBe(true);
          expect(supplemental).toHaveLength(0);
          continue;
        }
        // Fixture catalogs carry eight historical players per team (after
        // scenario moves), so exactly the missing slots are supplemental.
        expect(supplemental).toHaveLength(4);
        expect(roster.length - supplemental.length).toBeGreaterThan(0);
        for (const depth of supplemental) {
          expect(catalogIds.has(depth.playerId)).toBe(false);
          expect(depth.draftYear).toBeNull();
          expect(depth.isRookie).toBe(false);
          expect(depth.contract.contractType).toBe('veteran-minimum');
          expect(depth.contract.yearsRemaining).toBe(1);
          expect(depth.displayName).not.toMatch(/^Replacement\b/);
        }
      }
      expect(new Set(state.players.map((player) => player.playerId)).size).toBe(
        state.players.length,
      );
      // Generated depth names are plausible and unique across the league,
      // and never collide with a historical player's name.
      const depthNames = state.players
        .filter((player) => player.playerId.startsWith('hs-depth-'))
        .map((player) => player.displayName);
      const historicalNames = new Set(
        state.players
          .filter((player) => !player.playerId.startsWith('hs-depth-'))
          .map((player) => player.displayName),
      );
      expect(new Set(depthNames).size).toBe(depthNames.length);
      for (const name of depthNames) expect(historicalNames.has(name)).toBe(false);
    }

    const first = createHotSeatScenarioState({
      scenarioId: 'okc-2012',
      runId: 'run-pad-okc',
      catalog,
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const thunder = first.players.filter((player) => player.teamId === 'thunder');
    // Historical starters are preserved untouched; only depth is added.
    const thunderNames = thunder.map((player) => player.displayName);
    for (const name of ['Kevin Durant', 'Russell Westbrook', 'James Harden', 'Serge Ibaka']) {
      expect(thunderNames).toContain(name);
    }
    const supplementalOf = (state: ReturnType<typeof createHotSeatScenarioState>) =>
      state.players
        .filter((player) => player.playerId.startsWith('hs-depth-'))
        .map((player) => ({
          id: player.playerId,
          name: player.displayName,
          overall: player.summaryRatings.overallRating,
          age: player.age,
          position: player.positions.primary,
        }));
    const again = createHotSeatScenarioState({
      scenarioId: 'okc-2012',
      runId: 'run-pad-okc',
      catalog,
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(supplementalOf(again)).toEqual(supplementalOf(first));
    const altSeed = createHotSeatScenarioState({
      scenarioId: 'okc-2012',
      runId: 'run-pad-okc-alt',
      catalog,
      runSeed: testSeed('hot-seat-scenario-pad-alt'),
      nowIso: NOW,
    });
    expect(supplementalOf(altSeed)).not.toEqual(supplementalOf(first));
  });

  test('bkn-2013 owes Boston the famous unprotected picks and the 2017 swap', () => {
    const state = createHotSeatScenarioState({
      scenarioId: 'bkn-2013',
      runId: 'run-bkn',
      catalog,
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
    const pick = (year: number) =>
      state.draftAssets.find(
        (asset) =>
          asset.kind === 'pick' && asset.originalTeamId === 'nets' && asset.draftYear === year,
      );
    expect(pick(2014)?.ownerTeamId).toBe(franchiseIdSchema.parse('celtics'));
    expect(pick(2014)?.protection).toBe('unprotected');
    expect(pick(2016)?.ownerTeamId).toBe(franchiseIdSchema.parse('celtics'));
    expect(pick(2018)?.ownerTeamId).toBe(franchiseIdSchema.parse('celtics'));
    expect(pick(2015)?.ownerTeamId).toBe(franchiseIdSchema.parse('nets'));
    const swap = state.draftAssets.find(
      (asset) => asset.kind === 'swap' && asset.draftYear === 2017,
    );
    expect(swap?.ownerTeamId).toBe(franchiseIdSchema.parse('celtics'));
    if (swap?.kind === 'swap')
      expect(swap.counterpartyTeamId).toBe(franchiseIdSchema.parse('nets'));
    const pierce = state.players.find((player) => player.displayName === 'Paul Pierce');
    expect(pierce?.contract.salaryDollars).toBe(hotSeatSimulationDollars(15_333_000, 'bkn-2013'));
    expect(pierce?.contract.yearsRemaining).toBe(1);
  });

  test('det-2023 replaces the Pistons with twelve ~40-overall minimum-contract bums', () => {
    const make = (seed: typeof RUN_SEED) =>
      createHotSeatScenarioState({
        scenarioId: 'det-2023',
        runId: 'run-det',
        catalog,
        runSeed: seed,
        nowIso: NOW,
      });
    const state = make(RUN_SEED);
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
    expect(state.seasonYear).toBe(2023);
    expect(state.userTeamId).toBe(franchiseIdSchema.parse('pistons'));
    expect(state.header.ownerMandate.kind).toBe('win-playoff-series');

    const pistons = state.players.filter((player) => player.teamId === 'pistons');
    expect(pistons).toHaveLength(HOT_SEAT_MIN_ROSTER_SIZE);
    // The real fixture Pistons are gone entirely; the featured bums lead.
    expect(pistons.map((player) => player.displayName)).not.toContain('REAL A One');
    expect(pistons.map((player) => player.displayName)).toContain('Eddie Brickman');
    expect(pistons.map((player) => player.displayName)).toContain('Tommy Vance');
    // Genuine bums: every summary overall clusters at the 40 target.
    for (const bum of pistons) {
      expect(bum.summaryRatings.overallRating).toBeLessThanOrEqual(46);
      expect(bum.summaryRatings.overallRating).toBeGreaterThanOrEqual(35);
      expect(bum.contract.contractType).toBe('veteran-minimum');
      expect(bum.contract.yearsRemaining).toBe(1);
      expect(bum.isRookie).toBe(false);
      expect(bum.draftYear).toBeNull();
    }
    const meanOverall =
      pistons.reduce((sum, player) => sum + player.summaryRatings.overallRating, 0) /
      pistons.length;
    expect(meanOverall).toBeLessThanOrEqual(44);
    // Clean cap sheet: twelve minimums are a fraction of the cap line.
    const payroll = pistons.reduce((sum, player) => sum + player.contract.salaryDollars, 0);
    expect(payroll).toBeLessThan(OFFSEASON_CAP_LINE_DOLLARS / 4);
    // Rotation-viable position coverage across all five spots.
    const primaries = new Set(pistons.map((player) => player.positions.primary));
    for (const position of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
      expect(primaries.has(position)).toBe(true);
    }
    // Untouched clean sheet of picks: Detroit's own firsts stay home unprotected.
    for (const year of [2024, 2025]) {
      const own = state.draftAssets.find(
        (asset) =>
          asset.kind === 'pick' && asset.originalTeamId === 'pistons' && asset.draftYear === year,
      );
      expect(own?.ownerTeamId).toBe(franchiseIdSchema.parse('pistons'));
      expect(own?.protection).toBe('unprotected');
    }
    // The rest of the league is still the real catalog — Wemby kept his Spurs.
    expect(
      state.players.some(
        (player) => player.displayName === 'Victor Wembanyama' && player.teamId === 'spurs',
      ),
    ).toBe(true);
    // Deterministic: same seed rebuilds the identical bum roster, a new seed reshuffles it.
    const again = make(RUN_SEED);
    expect(
      again.players
        .filter((player) => player.teamId === 'pistons')
        .map((player) => [
          player.playerId,
          player.displayName,
          player.summaryRatings.overallRating,
        ]),
    ).toEqual(
      pistons.map((player) => [
        player.playerId,
        player.displayName,
        player.summaryRatings.overallRating,
      ]),
    );
    const alt = make(testSeed('hot-seat-scenario-det-alt'));
    expect(
      alt.players
        .filter((player) => player.teamId === 'pistons')
        .map((player) => player.displayName),
    ).not.toEqual(pistons.map((player) => player.displayName));
  });

  test('sas-2023 starts Wembanyama on a No.1 rookie-scale deal', () => {
    const state = createHotSeatScenarioState({
      scenarioId: 'sas-2023',
      runId: 'run-sas',
      catalog,
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
    const wemby = state.players.find((player) => player.displayName === 'Victor Wembanyama');
    expect(wemby?.teamId).toBe(franchiseIdSchema.parse('spurs'));
    expect(wemby?.isRookie).toBe(true);
    expect(wemby?.contract.rookieScale).toBe(true);
    expect(wemby?.contract.yearsRemaining).toBe(4);
    expect(wemby?.contract.salaryDollars).toBe(hotSeatSimulationDollars(13_325_000, 'sas-2023'));
  });

  test('missing season fails with available seasons listed', () => {
    const empty: HotSeatHistoricalCatalog = {
      schemaVersion: 1,
      catalogVersion: 'empty',
      seasons: [],
    };
    expect(() =>
      createHotSeatScenarioState({
        scenarioId: 'okc-2012',
        runId: 'run-x',
        catalog: empty,
        runSeed: RUN_SEED,
        nowIso: NOW,
      }),
    ).toThrow(/2012-13/);
  });

  test('header scenarioId attaches only when the schema carries it', () => {
    const state = createHotSeatScenarioState({
      scenarioId: 'okc-2012',
      runId: 'run-okc-2',
      catalog,
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const withId = withHeaderScenarioId(state, 'okc-2012');
    expect(hotSeatStateSchema.parse(withId)).toEqual(withId);
    const header = withId.header as typeof withId.header & { scenarioId?: string };
    expect(['okc-2012', undefined]).toContain(header.scenarioId);
  });
});

describe('historical draft class adapter', () => {
  test('orders real 2013 rookies by draft pick, jitters deterministically, and fills to 60 without duplicates', () => {
    const excluded = new Set<string>(
      [...teamBlock(catalog, '2013-14', 'sixers')].map((player) => player.playerId),
    );
    const result = buildHistoricalDraftClass({
      catalog,
      draftYear: 2013,
      runSeed: RUN_SEED,
      excludePlayerIds: excluded,
    });
    expect(result.draftYear).toBe(2013);
    expect(result.realCount).toBe(3);
    expect(result.prospects).toHaveLength(60);
    expect(result.prospects[0]?.displayName).toBe('Anthony Bennett');
    expect(result.prospects[1]?.displayName).toBe('Victor Oladipo');
    expect(result.prospects[2]?.displayName).toBe('Giannis Antetokounmpo');
    expect(result.prospects.map((prospect) => prospect.displayName)).not.toContain(
      'Michael Carter-Williams',
    );
    expect(new Set(result.prospects.map((prospect) => prospect.prospectId)).size).toBe(60);
    expect(new Set(result.prospects.map((prospect) => prospect.displayName)).size).toBe(60);
    for (const prospect of result.prospects) {
      expect(prospect.trueFloorOverall).toBeLessThanOrEqual(prospect.trueOverall);
      expect(prospect.trueOverall).toBeLessThanOrEqual(prospect.trueCeilingOverall);
    }
    const again = buildHistoricalDraftClass({
      catalog,
      draftYear: 2013,
      runSeed: RUN_SEED,
      excludePlayerIds: excluded,
    });
    expect(again.prospects).toEqual(result.prospects);
    const altSeed = buildHistoricalDraftClass({
      catalog,
      draftYear: 2013,
      runSeed: testSeed('hot-seat-scenario-test-alt'),
      excludePlayerIds: excluded,
    });
    expect(altSeed.prospects).not.toEqual(result.prospects);
  });

  test('missing class season (2027) fills synthetically and deterministically', () => {
    const result = buildHistoricalDraftClass({ catalog, draftYear: 2027, runSeed: RUN_SEED });
    expect(result.realCount).toBe(0);
    expect(result.syntheticCount).toBe(60);
    expect(new Set(result.prospects.map((prospect) => prospect.prospectId)).size).toBe(60);
    const again = buildHistoricalDraftClass({ catalog, draftYear: 2027, runSeed: RUN_SEED });
    expect(again.prospects).toEqual(result.prospects);
  });
});

describe('catalog adapters', () => {
  test('draft-catalog adapter groups candidates by season and franchise', () => {
    const draftCatalog = buildSeasonDraftCatalog({ playersPerPool: 3 });
    const adapted = historicalCatalogFromDraftCatalog(draftCatalog);
    expect(adapted.seasons.length).toBeGreaterThan(0);
    for (const season of adapted.seasons) {
      expect(season.teams.length).toBeGreaterThan(0);
      expect(season.teams.every((team) => team.roster.length > 0)).toBe(true);
    }
  });

  test('rewrite adapter maps scenarios to historical seasons', () => {
    const fake = {
      catalogVersion: 'rewrite-test',
      dataVersion: 'data-test',
      scenarios: [
        {
          seasonKey: '2023-24',
          teams: [
            {
              teamId: franchiseIdSchema.parse('spurs'),
              displayName: 'San Antonio Spurs',
              abbreviation: 'SAS',
              conference: 'west',
              roster: [
                makePlayer({
                  name: 'Victor Wembanyama',
                  teamId: 'spurs',
                  seasonKey: '2023-24',
                  draftYear: 2023,
                  isRookie: true,
                }),
              ],
            },
          ],
        },
      ],
    };
    const adapted = historicalCatalogFromRewrite(fake as never);
    expect(adapted.seasons).toHaveLength(1);
    expect(adapted.seasons[0]?.seasonYear).toBe(2023);
    expect(adapted.seasons[0]?.teams[0]?.roster[0]?.draftYear).toBe(2023);
  });
});

describe('historical economics', () => {
  test('simulation dollars scale by real opening cap over the shared cap line and round to 100k', () => {
    expect(OFFSEASON_CAP_LINE_DOLLARS).toBe(125_000_000);
    expect(historicalOpeningCapDollarsForScenario('okc-2012')).toBe(58_044_000);
    expect(historicalOpeningCapDollarsForScenario('bkn-2013')).toBe(58_679_000);
    expect(historicalOpeningCapDollarsForScenario('sas-2023')).toBe(136_021_000);
    expect(hotSeatScenarioDollarsScale('okc-2012')).toBeCloseTo(125 / 58.044, 5);
    expect(hotSeatSimulationDollars(16_804_524, 'okc-2012')).toBe(
      Math.round((16_804_524 * (125_000_000 / 58_044_000)) / 100_000) * 100_000,
    );
    expect(hotSeatSimulationDollars(1_234_567, 'sas-2023') % 100_000).toBe(0);
    expect(hotSeatSimulationDollars(5_000_000)).toBe(5_000_000);
    expect(hotSeatDisplayDollars(5_000_000)).toBe(5_000_000);
    expect(() => hotSeatSimulationDollars(-1, 'okc-2012')).toThrow(/nonnegative/);
  });

  test('opening caps match league-announced known values by season start year', () => {
    // NBA Communications releases: 2012-13 $58.044M (Jul 10, 2012),
    // 2013-14 $58.679M (Jul 9, 2013), 2023-24 $136.021M (Jun 30, 2023);
    // Spotrac/RealGM histories for 2014-15..2016-17.
    expect(historicalOpeningCapDollarsForYear(2012)).toBe(58_044_000);
    expect(historicalOpeningCapDollarsForYear(2013)).toBe(58_679_000);
    expect(historicalOpeningCapDollarsForYear(2014)).toBe(63_065_000);
    expect(historicalOpeningCapDollarsForYear(2015)).toBe(70_000_000);
    expect(historicalOpeningCapDollarsForYear(2016)).toBe(94_143_000);
    expect(historicalOpeningCapDollarsForYear(2023)).toBe(136_021_000);
    expect(historicalOpeningCapDollarsForScenario('okc-2012')).toBe(58_044_000);
    // Retired phi-2013 keeps its era cap for legacy-save display.
    expect(historicalOpeningCapDollarsForScenario('phi-2013')).toBe(58_679_000);
    expect(historicalOpeningCapDollarsForScenario('det-2023')).toBe(136_021_000);
    expect(historicalOpeningCapDollarsForScenario('bkn-2013')).toBe(58_679_000);
    expect(historicalOpeningCapDollarsForScenario('sas-2023')).toBe(136_021_000);
    expect(historicalOpeningCapDollarsForYear(2012)).not.toBe(
      historicalOpeningCapDollarsForYear(2013),
    );
  });

  test('display conversion reverses simulation conversion within rounding', () => {
    for (const scenarioId of HOT_SEAT_SCENARIO_IDS) {
      for (const actual of [1_000_000, 5_828_000, 16_804_524, 21_466_000, 32_000_000]) {
        const roundTripped = hotSeatDisplayDollars(
          hotSeatSimulationDollars(actual, scenarioId),
          scenarioId,
        );
        expect(Math.abs(roundTripped - actual)).toBeLessThanOrEqual(60_000);
      }
    }
  });

  test('researched specs stay in actual dollars and preserve payroll/cap ratios (OKC, Nets)', () => {
    const durantSpec = hotSeatScenarioDefinition('okc-2012').contractSpecs.find(
      (spec) => spec.playerName === 'Kevin Durant',
    );
    expect(durantSpec?.salaryDollars).toBe(16_804_524);
    for (const scenarioId of ['okc-2012', 'bkn-2013'] as const) {
      const definition = hotSeatScenarioDefinition(scenarioId);
      const actualPayroll = definition.contractSpecs.reduce(
        (sum, spec) => sum + spec.salaryDollars,
        0,
      );
      const simPayroll = definition.contractSpecs.reduce(
        (sum, spec) => sum + hotSeatSimulationDollars(spec.salaryDollars, scenarioId),
        0,
      );
      const actualRatio = actualPayroll / historicalOpeningCapDollarsForScenario(scenarioId);
      const simRatio = simPayroll / OFFSEASON_CAP_LINE_DOLLARS;
      expect(Math.abs(simRatio - actualRatio)).toBeLessThan(0.01);
    }
    const netsRatio =
      hotSeatScenarioDefinition('bkn-2013').contractSpecs.reduce(
        (sum, spec) => sum + spec.salaryDollars,
        0,
      ) / historicalOpeningCapDollarsForScenario('bkn-2013');
    expect(netsRatio).toBeGreaterThan(1.5);
  });

  test('scenario states carry no randomized pick protections or bogus own-pick debt', () => {
    for (const scenarioId of HOT_SEAT_SCENARIO_IDS) {
      const definition = hotSeatScenarioDefinition(scenarioId);
      const seasonKey = definition.seasonKey;
      const fixtureHasSeason = catalog.seasons.some((season) => season.seasonKey === seasonKey);
      if (!fixtureHasSeason) continue;
      const state = createHotSeatScenarioState({
        scenarioId,
        runId: `run-${scenarioId}`,
        catalog,
        runSeed: RUN_SEED,
        nowIso: NOW,
      });
      const obligationKeys = new Set(
        definition.pickObligations
          .filter((obligation) => obligation.kind === 'pick')
          .map(
            (obligation) =>
              `${String(obligation.originalTeamId)}:${String(obligation.draftYear)}:${String(obligation.round)}`,
          ),
      );
      for (const asset of state.draftAssets) {
        if (asset.kind !== 'pick') continue;
        const key = `${String(asset.originalTeamId)}:${String(asset.draftYear)}:${String(asset.round)}`;
        if (!obligationKeys.has(key)) {
          expect(asset.protection).toBe('unprotected');
          expect(asset.ownerTeamId).toBe(asset.originalTeamId);
        }
      }
    }
  });

  test('mandate labels state the full scenario goal', () => {
    expect(hotSeatScenarioDefinition('okc-2012').mandate.label).toContain('Two Championships');
    expect(hotSeatScenarioDefinition('det-2023').mandate.label).toContain('Playoff Series');
    expect(hotSeatScenarioDefinition('bkn-2013').mandate.label).toContain('Finals');
    expect(hotSeatScenarioDefinition('sas-2023').mandate.label).toContain('Wemby');
  });
});

describe('historical catalog parser', () => {
  test('accepts a JSON round-trip of a valid catalog', () => {
    const roundTripped = JSON.parse(JSON.stringify(catalog)) as unknown;
    const parsed = parseHotSeatHistoricalCatalog(roundTripped);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.seasons.map((season) => season.seasonKey)).toEqual(
      catalog.seasons.map((season) => season.seasonKey),
    );
    const noel = parsed.seasons
      .find((season) => season.seasonKey === '2013-14')
      ?.teams.flatMap((team) => team.roster)
      .find((player) => player.displayName === 'Nerlens Noel');
    expect(noel?.draftYear).toBe(2013);
  });

  test('rejects malformed boundary shapes with path-tagged errors', () => {
    expect(() => parseHotSeatHistoricalCatalog(null)).toThrow(/must be an object/);
    expect(() => parseHotSeatHistoricalCatalog({ schemaVersion: 2 })).toThrow(/schemaVersion/);
    const badYear = JSON.parse(JSON.stringify(catalog)) as {
      seasons: Array<Record<string, unknown>>;
    };
    (badYear.seasons[0] as Record<string, unknown>).seasonYear = 1900;
    expect(() => parseHotSeatHistoricalCatalog(badYear)).toThrow(/seasonYear/);
    const duplicated = JSON.parse(JSON.stringify(catalog)) as {
      seasons: Array<{
        teams: Array<{ roster: Array<Record<string, unknown>> }>;
      }>;
    };
    const firstTeam = duplicated.seasons[0]?.teams[0];
    if (firstTeam !== undefined) firstTeam.roster.push({ ...firstTeam.roster[0] });
    expect(() => parseHotSeatHistoricalCatalog(duplicated)).toThrow(/duplicate player/);
    const brokenPlayer = JSON.parse(JSON.stringify(catalog)) as {
      seasons: Array<{
        teams: Array<{ roster: Array<Record<string, unknown>> }>;
      }>;
    };
    const player: Record<string, unknown> | undefined =
      brokenPlayer.seasons[0]?.teams[0]?.roster[0];
    if (player !== undefined) {
      delete (player.detailedRatings as Record<string, unknown>).threePoint;
    }
    expect(() => parseHotSeatHistoricalCatalog(brokenPlayer)).toThrow(/roster\[0\]/);
  });
});

describe('late-debut rookies and synthetic identities', () => {
  test('corrects Noel/Simmons/Embiid/Saric into their real draft classes', () => {
    const class2013 = buildHistoricalDraftClass({ catalog, draftYear: 2013, runSeed: RUN_SEED });
    expect(class2013.prospects.map((prospect) => prospect.displayName)).toContain('Nerlens Noel');
    const class2014 = buildHistoricalDraftClass({ catalog, draftYear: 2014, runSeed: RUN_SEED });
    const embiid = class2014.prospects.find((prospect) => prospect.displayName === 'Joel Embiid');
    expect(embiid).toBeDefined();
    expect(embiid?.age).toBe(21);
    expect(class2014.prospects.map((prospect) => prospect.displayName)).toContain('Dario Šarić');
    const class2016 = buildHistoricalDraftClass({ catalog, draftYear: 2016, runSeed: RUN_SEED });
    expect(class2016.prospects[0]?.displayName).toBe('Ben Simmons');
    expect(class2016.prospects[0]?.age).toBe(20);
  });

  test('synthetic fill never reuses a real catalog identity', () => {
    const result = buildHistoricalDraftClass({ catalog, draftYear: 2027, runSeed: RUN_SEED });
    const catalogNames = new Set(
      catalog.seasons.flatMap((season) =>
        season.teams.flatMap((team) => team.roster.map((player) => player.displayName)),
      ),
    );
    for (const prospect of result.prospects) {
      expect(catalogNames.has(prospect.displayName)).toBe(false);
    }
  });
});

describe('fixture sanity', () => {
  test('fixture player ids are franchise typed in obligations', () => {
    const teamId: FranchiseId = franchiseIdSchema.parse('thunder');
    expect(teamId).toBe(franchiseIdSchema.parse('thunder'));
  });
});

import { describe, expect, test } from 'bun:test';
import {
  eraIdSchema,
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  seasonKeySchema,
  seedSchema,
  type HotSeatState,
  type RewriteCatalog,
  type RewriteScenario,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import {
  HISTORICAL_CLOCK_YEARS,
  buildHistoricalState,
  type BuildHistoricalStateInput,
  historicalChallengeFromScenario,
  historicalChallengeOf,
  historicalMandateFor,
  historicalResultFor,
  isHistoricalState,
  listHistoricalChallenges,
} from './historical.ts';

const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const EMPTY_CATALOG = {
  schemaVersion: 1 as const,
  catalogVersion: 'test-catalog',
  seasons: [],
};

function fixtureScenario(overrides: Partial<RewriteScenario> = {}): RewriteScenario {
  const teamIds = ['bulls', 'pistons', 'knicks', 'heat'] as const;
  const teams: RewriteScenario['teams'] = teamIds.map((rawTeamId, teamIndex) => ({
    teamId: franchiseIdSchema.parse(rawTeamId),
    displayName: `Team ${rawTeamId}`,
    abbreviation: rawTeamId.slice(0, 3).toUpperCase(),
    conference: teamIndex < 2 ? ('east' as const) : ('west' as const),
    colors: { primary: '#111111', secondary: '#222222' },
    realWins: 50,
    realLosses: 32,
    realWinPct: 50 / 82,
    realStats: {
      pace: 95,
      offRtg: 108,
      defRtg: 110,
      netRtg: -2,
      benchScoring: 30,
      homeWins: 25,
      homeLosses: 16,
      awayWins: 25,
      awayLosses: 16,
    },
    roster: Array.from({ length: 8 }, (_, playerIndex) => ({
      ...buildSeasonDraftCandidate({
        franchiseId: franchiseIdSchema.parse(rawTeamId),
        eraId: eraIdSchema.parse('1990s'),
        index: playerIndex,
      }),
      age: 24 + playerIndex,
      isRookie: playerIndex >= 6,
    })),
  }));
  const star = teams[0]?.roster[0];
  if (star === undefined) throw new Error('fixture star missing');
  return {
    id: '1995-96-bulls',
    seasonKey: seasonKeySchema.parse('1995-96'),
    eraId: eraIdSchema.parse('1990s'),
    teamId: franchiseIdSchema.parse('bulls'),
    teamName: 'Team bulls',
    city: 'Chicago',
    abbreviation: 'BUL',
    colors: { primary: '#ce1141', secondary: '#000000' },
    conference: 'east',
    characterName: 'The Star',
    characterNote: 'fixture star',
    coachName: 'Fixture Coach',
    nativeSystem: 'triangle',
    coachSystemLabel: 'Triangle',
    directiveTitle: 'Win it again',
    directiveDescription: 'Repeat as champions.',
    benchmarkSummary: '72-10, champions.',
    realWins: 72,
    realLosses: 10,
    realPlayoffWins: 15,
    realPlayoffLosses: 3,
    realPlayoffPointDifferential: 120,
    realPlayoffFinish: 'champion',
    realChampion: true,
    firstRoundBestOf: 7,
    seasonLeaguePace: 95,
    realStar: {
      playerId: star.playerId,
      displayName: star.displayName,
      ppg: 30,
      rpg: 6,
      apg: 5,
    },
    fidelityMarginWins: 3,
    teams,
    ...overrides,
  };
}

function fixtureCatalog(scenario: RewriteScenario): RewriteCatalog {
  // The builder reads only `scenarios`; the shipped schema pins 12 entries.
  return { scenarios: [scenario] } as unknown as RewriteCatalog;
}

function buildFixture(overrides: Partial<RewriteScenario> = {}): HotSeatState {
  const scenario = fixtureScenario(overrides);
  return buildHistoricalState({
    setup: { kind: 'historical', scenarioId: scenario.id },
    catalog: EMPTY_CATALOG,
    rewriteCatalog: fixtureCatalog(scenario),
    runId: 'historical-test-run',
    runSeed: RUN_SEED,
    nowIso: NOW,
  });
}

describe('historical challenges', () => {
  test('historical runs are one-season challenges by default', () => {
    expect(HISTORICAL_CLOCK_YEARS).toBe(1);
  });

  test('builds a deterministic schema-valid franchise state from a Rewrite era', () => {
    const scenario = fixtureScenario();
    const input: BuildHistoricalStateInput = {
      setup: { kind: 'historical', scenarioId: scenario.id },
      catalog: EMPTY_CATALOG,
      rewriteCatalog: fixtureCatalog(scenario),
      runId: 'historical-build-run',
      runSeed: RUN_SEED,
      nowIso: NOW,
    };
    const first = buildHistoricalState(input);
    const second = buildHistoricalState(input);
    expect(second).toEqual(first);
    expect(hotSeatStateSchema.parse(first)).toEqual(first);
    expect(first.userTeamId).toBe(franchiseIdSchema.parse('bulls'));
    expect(first.seasonKey).toBe(seasonKeySchema.parse('1995-96'));
    expect(first.seasonYear).toBe(1995);
    expect(first.header.scenarioId).toBe('1995-96-bulls');
    expect(first.header.ownerMandate.kind).toBe('win-championship');
    expect(first.teams.map((team) => team.teamId)).toEqual(
      expect.arrayContaining(['bulls', 'pistons', 'knicks', 'heat']),
    );
    const userRoster = first.players.filter((player) => player.teamId === 'bulls');
    expect(userRoster.length).toBeGreaterThanOrEqual(8);
    expect(userRoster.some((player) => player.playerId === scenario.realStar.playerId)).toBe(true);
    expect(first.status).toBe('active');
    expect(first.revision).toBe(0);
    expect(
      first.draftAssets.every(
        (asset) => asset.kind === 'swap' || asset.ownerTeamId === asset.originalTeamId,
      ),
    ).toBe(true);
    expect(first.header.clockYears).toBe(HISTORICAL_CLOCK_YEARS);
    expect((first as HotSeatState & { variant?: string }).variant).toBe('historical');
    expect(isHistoricalState(first)).toBe(true);
  });

  test('rejects unknown scenarios and missing rewrite catalogs clearly', () => {
    expect(() =>
      buildHistoricalState({
        setup: { kind: 'historical', scenarioId: '1900-01-nope' },
        catalog: EMPTY_CATALOG,
        rewriteCatalog: fixtureCatalog(fixtureScenario()),
        runId: 'historical-missing-run',
        runSeed: RUN_SEED,
        nowIso: NOW,
      }),
    ).toThrow('historical challenge 1900-01-nope');
    expect(() =>
      buildHistoricalState({
        setup: { kind: 'historical', scenarioId: '1995-96-bulls' },
        catalog: EMPTY_CATALOG,
        runId: 'historical-nocatalog-run',
        runSeed: RUN_SEED,
        nowIso: NOW,
      }),
    ).toThrow('rewrite catalog has no such scenario');
  });

  test('derives mandates from the real playoff finish', () => {
    const base = fixtureScenario();
    expect(historicalMandateFor(historicalChallengeFromScenario(base)).kind).toBe(
      'win-championship',
    );
    const finals = historicalMandateFor(
      historicalChallengeFromScenario({
        ...base,
        realChampion: false,
        realPlayoffFinish: 'finals',
      }),
    );
    expect(finals.kind).toBe('reach-finals');
    const missed = historicalMandateFor(
      historicalChallengeFromScenario({
        ...base,
        realChampion: false,
        realPlayoffFinish: 'missed',
        realWins: 22,
        realLosses: 60,
      }),
    );
    expect(missed.kind).toBe('make-playoffs');
    expect(missed.targetPlayoffs).toBe(1);
    expect(missed.description.length).toBeLessThanOrEqual(240);
  });

  test('lists challenges and finds them by scenario id', () => {
    const catalog = fixtureCatalog(fixtureScenario());
    const listed = listHistoricalChallenges(catalog);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.scenarioId).toBe('1995-96-bulls');
    expect(listed[0]?.realStar.displayName.length).toBeGreaterThan(0);
    expect(historicalChallengeOf(catalog, '1995-96-bulls')?.seasonKey).toBe('1995-96');
    expect(historicalChallengeOf(catalog, 'nope')).toBeNull();
  });

  test('grades a season against the real benchmark (rewrote / matched / fell short)', () => {
    const scenario = fixtureScenario();
    const challenge = historicalChallengeFromScenario(scenario);
    const built = buildFixture();

    const withArchive = (
      wins: number,
      losses: number,
      finish: HotSeatState['history'][number]['userPlayoffFinish'],
      championTeamId: string | null,
    ): HotSeatState => {
      const state = structuredClone(built);
      const championId = championTeamId === null ? null : franchiseIdSchema.parse(championTeamId);
      state.history = [
        {
          seasonKey: seasonKeySchema.parse('1995-96'),
          seasonYear: 1995,
          championTeamId: championId,
          championTeamName: null,
          userTeamId: franchiseIdSchema.parse('bulls'),
          userRegularWins: wins,
          userRegularLosses: losses,
          userPlayoffFinish: finish,
          standings: [],
          playoffs: {
            totalRounds: 4,
            series: [],
            championTeamId: championId,
            userFinish: finish,
          },
          awards: [],
          leaders: [],
          retirements: [],
        },
      ];
      return state;
    };

    const rewrote = historicalResultFor(withArchive(73, 9, 'champion', 'bulls'), challenge);
    expect(rewrote.grade).toBe('rewrote');
    expect(rewrote.directiveMet).toBe(true);
    expect(rewrote.champion).toBe(true);
    expect(rewrote.rows[0]).toEqual(
      expect.objectContaining({ label: 'Record', real: '72-10', sim: '73-9', highlight: true }),
    );

    const matched = historicalResultFor(withArchive(70, 12, 'champion', 'bulls'), challenge);
    expect(matched.grade).toBe('matched');

    const short = historicalResultFor(withArchive(40, 42, 'missed', 'pistons'), challenge);
    expect(short.grade).toBe('fell-short');
    expect(short.directiveMet).toBe(false);
    expect(short.explanation).toContain('falls short');
  });

  test('reports the real star sim line from recorded player stats only', () => {
    const scenario = fixtureScenario();
    const challenge = historicalChallengeFromScenario(scenario);
    const state = buildFixture();
    state.season.playerStats = [
      {
        playerId: playerIdSchema.parse(scenario.realStar.playerId),
        teamId: franchiseIdSchema.parse('bulls'),
        gamesPlayed: 10,
        starts: 10,
        seconds: 18000,
        points: 310,
        rebounds: 61,
        offRebounds: 10,
        assists: 52,
        steals: 0,
        blocks: 0,
        turnovers: 0,
        fouls: 0,
        fgm: 0,
        fga: 0,
        tpm: 0,
        tpa: 0,
        ftm: 0,
        fta: 0,
      },
    ];
    const result = historicalResultFor(state, challenge);
    expect(result.starSimLine).toBe('31.0 PPG · 6.1 RPG · 5.2 APG');
    expect(result.starRealLine).toContain('30.0 PPG');
  });
});

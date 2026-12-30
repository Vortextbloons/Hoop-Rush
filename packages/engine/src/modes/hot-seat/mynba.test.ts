import { describe, expect, test } from 'bun:test';
import {
  HOT_SEAT_MAX_HISTORY_SEASONS,
  HOT_SEAT_MIN_ROSTER_SIZE,
  commandIdSchema,
  franchiseIdSchema,
  hotSeatStateSchema,
  myNbaSetupSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type HotSeatCommand,
  type HotSeatState,
  type MyNbaSetup,
  type Position,
  type RewriteCatalog,
  type Seed,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  applyHotSeatCommand,
  applyHotSeatPostseasonAssessment,
  archiveHotSeatSeason,
  buildHotSeatOutcomeView,
  collectHotSeatRunMetrics,
  createHotSeatScenarioState,
  createMyNbaState,
  emptySeasonState,
  freezeCompletedHotSeatOutcome,
  isUngradedMyNbaRun,
  listMyNbaStartingSeasons,
  myNbaRunVariantOf,
  projectHotSeatStorySparks,
  seasonKeyForYear,
  type HotSeatCommandEnvironment,
  type HotSeatHistoricalCatalog,
  type HotSeatHistoricalPlayer,
} from './index.ts';

const RUN_SEED: Seed = seedSchema.parse(seedFromString('mynba-engine-test'));
const NOW = '2026-01-01T00:00:00.000Z';
const POSITIONS: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
const TEAM_DEFS: readonly [string, string, 'east' | 'west'][] = [
  ['thunder', 'OKC', 'west'],
  ['rockets', 'HOU', 'west'],
  ['kings', 'SAC', 'west'],
  ['celtics', 'BOS', 'east'],
  ['nets', 'BKN', 'east'],
  ['sixers', 'PHI', 'east'],
];

function setupOf(value: unknown): MyNbaSetup {
  return myNbaSetupSchema.parse(value);
}

function makePlayer(input: {
  readonly name: string;
  readonly teamId: string;
  readonly seasonKey: string;
  readonly index: number;
  readonly primary?: Position;
  readonly overall?: number;
  readonly age?: number;
}): HotSeatHistoricalPlayer {
  const base = buildSeasonDraftCandidate({
    franchiseId: input.teamId,
    eraId: '2010s',
    index: input.index,
  });
  const playerId = playerIdSchema.parse(
    `p-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
  );
  const primary = input.primary ?? POSITIONS[input.index % POSITIONS.length] ?? 'PG';
  const overall = input.overall ?? 66 + (input.index % 14);
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, input.teamId, '2010s', input.seasonKey),
    franchiseId: franchiseIdSchema.parse(input.teamId),
    seasonKey: seasonKeySchema.parse(input.seasonKey),
    displayName: input.name,
    positions: {
      primary,
      secondary: [],
      playable: [primary],
      normalizationVersion: base.positions.normalizationVersion,
    },
    summaryRatings: {
      overallRating: overall,
      offenseRating: overall,
      defenseRating: overall,
    },
    age: input.age ?? 24 + (input.index % 7),
    draftYear: 2008,
    draftPick: null,
    isRookie: false,
    contractYearsRemaining: 2,
    contractOption: 'none',
  };
}

function buildCatalog(): HotSeatHistoricalCatalog {
  const seasonKey = seasonKeySchema.parse('2012-13');
  return {
    schemaVersion: 1,
    catalogVersion: 'mynba-fixture-v1',
    seasons: [
      {
        seasonKey,
        seasonYear: 2012,
        teams: TEAM_DEFS.map(([teamId, abbreviation, conference]) => ({
          teamId: franchiseIdSchema.parse(teamId),
          displayName: `${teamId} display`,
          abbreviation,
          conference,
          roster: Array.from({ length: 8 }, (_, index) =>
            makePlayer({
              name: `${abbreviation} Player ${String(index + 1)}`,
              teamId,
              seasonKey,
              index,
              primary: POSITIONS[index % POSITIONS.length],
            }),
          ),
        })),
      },
    ],
  };
}

function buildRewriteCatalog(catalog: HotSeatHistoricalCatalog): RewriteCatalog {
  const season = catalog.seasons[0];
  if (season === undefined) throw new Error('missing fixture season');
  return {
    catalogVersion: 'rewrite-fixture-v1',
    dataVersion: 'test',
    scenarios: [
      {
        id: '1985-86-celtics',
        seasonKey: season.seasonKey,
        teamId: franchiseIdSchema.parse('celtics'),
        teamName: 'celtics display',
        abbreviation: 'BOS',
        conference: 'east',
        colors: { primary: '#007a33', secondary: '#ffffff' },
        coachName: 'Fixture Coach',
        nativeSystem: 'Pace and Space',
        characterName: 'Fixture GM',
        characterNote: 'Fixture note',
        directiveTitle: 'Win the title',
        directiveDescription: 'Match the real championship.',
        benchmarkSummary: 'Fixture benchmark',
        realWins: 60,
        realLosses: 22,
        realPlayoffWins: 12,
        realPlayoffLosses: 4,
        realPlayoffPointDifferential: 84,
        realPlayoffFinish: 'champion',
        realChampion: true,
        fidelityMarginWins: 4,
        realStar: {
          playerId: 'p-bos-player-1',
          displayName: 'BOS Player 1',
          ppg: 20,
          rpg: 5,
          apg: 4,
        },
        teams: season.teams.map((team) => ({
          teamId: team.teamId,
          displayName: team.displayName,
          abbreviation: team.abbreviation,
          conference: team.conference,
          roster: team.roster,
        })),
      },
    ],
  } as unknown as RewriteCatalog;
}

function command(state: HotSeatState, payload: Record<string, unknown>): HotSeatCommand {
  return {
    ...payload,
    commandId: commandIdSchema.parse(
      `cmd-${String(state.revision + 1)}-${String(payload.type).slice(0, 12)}`,
    ),
    runId: state.runId,
    expectedRevision: state.revision,
  } as unknown as HotSeatCommand;
}

function environment(catalog: HotSeatHistoricalCatalog): HotSeatCommandEnvironment {
  return {
    nowIso: NOW,
    profile: DEFAULT_ERA_SIM_PROFILE,
    context: createEngineContext(),
    historicalCatalog: catalog,
  };
}

function synthesizeCompletedRegularSeason(
  state: HotSeatState,
  input: { readonly wins: number; readonly label: string },
): void {
  const userTeamId = state.userTeamId;
  const opponent = state.teams.find((team) => team.teamId !== userTeamId)?.teamId;
  if (opponent === undefined) throw new Error('missing opponent');
  state.season.completedRegularSlots = 82;
  state.season.games = Array.from({ length: 82 }, (_, index) => {
    const slot = index + 1;
    const userHome = slot % 2 === 0;
    const userWon = slot <= input.wins;
    const userPoints = userWon ? 108 : 98;
    const opponentPoints = userWon ? 98 : 108;
    return {
      gameId: `synth-${input.label}-${String(slot)}`,
      phase: 'regular' as const,
      slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: slot,
      homeTeamId: userHome ? userTeamId : opponent,
      awayTeamId: userHome ? opponent : userTeamId,
      homePoints: userHome ? userPoints : opponentPoints,
      awayPoints: userHome ? opponentPoints : userPoints,
      overtimePeriods: 0,
    };
  });
  state.phase = 'playoffs';
  state.playoffs = null;
}

function completeSyntheticSeason(
  state: HotSeatState,
  catalog: HotSeatHistoricalCatalog,
  input: { readonly wins: number; readonly label: string },
): HotSeatState {
  const env = environment(catalog);
  synthesizeCompletedRegularSeason(state, input);
  const played = applyHotSeatCommand(
    state,
    command(state, { type: 'advance-hot-seat-playoffs', finish: true }),
    env,
  );
  if (played.result.status !== 'accepted') {
    throw new Error(`playoffs rejected: ${played.result.rejection?.message ?? 'unknown'}`);
  }
  let next = played.state;
  if (next.phase === 'playoffs') {
    throw new Error(`playoffs did not complete (${next.phase})`);
  }
  const drafted = applyHotSeatCommand(next, command(next, { type: 'run-hot-seat-draft' }), env);
  if (drafted.result.status !== 'accepted') {
    throw new Error(`draft rejected: ${drafted.result.rejection?.message ?? 'unknown'}`);
  }
  next = drafted.state;
  let offseason = applyHotSeatCommand(
    next,
    command(next, { type: 'advance-hot-seat-offseason' }),
    env,
  );
  if (offseason.result.status !== 'accepted') {
    throw new Error(`offseason rejected: ${offseason.result.rejection?.message ?? 'unknown'}`);
  }
  next = offseason.state;
  // A newly created rival offer can hold the offseason window once; a
  // second advance closes that completed session without re-running it.
  if (next.phase === 'options-extensions-fa') {
    offseason = applyHotSeatCommand(
      next,
      command(next, { type: 'advance-hot-seat-offseason' }),
      env,
    );
    if (offseason.result.status !== 'accepted') {
      throw new Error(
        `offseason close rejected: ${offseason.result.rejection?.message ?? 'unknown'}`,
      );
    }
    next = offseason.state;
  }
  const progressed = applyHotSeatCommand(
    next,
    command(next, { type: 'advance-hot-seat-progression' }),
    env,
  );
  if (progressed.result.status !== 'accepted') {
    throw new Error(`progression rejected: ${progressed.result.rejection?.message ?? 'unknown'}`);
  }
  const rolled = applyHotSeatCommand(
    progressed.state,
    command(progressed.state, { type: 'advance-hot-seat-next-season' }),
    env,
  );
  if (rolled.result.status !== 'accepted') {
    throw new Error(`rollover rejected: ${rolled.result.rejection?.message ?? 'unknown'}`);
  }
  return rolled.state;
}

const catalog = buildCatalog();

describe('MyNBA setup', () => {
  test('hot-seat variant delegates to the shipped scenario builder and tags the run', () => {
    const setup = setupOf({ kind: 'hot-seat', scenarioId: 'okc-2012' });
    const state = createMyNbaState({
      setup,
      catalog,
      runId: 'run-hot-seat-my-nba',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const direct = createHotSeatScenarioState({
      scenarioId: 'okc-2012',
      runId: 'run-hot-seat-my-nba',
      catalog,
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(state).toEqual({ ...direct, variant: 'hot-seat' });
    expect(state.header.scenarioId).toBe('okc-2012');
    expect(state.header.clockYears).toBe(4);
    expect(myNbaRunVariantOf(state)).toBe('hot-seat');
    expect(isUngradedMyNbaRun(state)).toBe(false);
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });

  test('franchise builds from any historical season and team, deterministically and ungraded', () => {
    const input = {
      setup: setupOf({ kind: 'franchise', seasonKey: '2012-13', userTeamId: 'kings' }),
      catalog,
      runId: 'run-franchise-kings',
      runSeed: RUN_SEED,
      nowIso: NOW,
    };
    const state = createMyNbaState(input);
    const again = createMyNbaState(input);
    expect(again).toEqual(state);
    expect(state.variant).toBe('franchise');
    expect(state.header.scenarioId).toBeUndefined();
    expect(state.userTeamId).toBe(franchiseIdSchema.parse('kings'));
    expect(state.seasonYear).toBe(2012);
    expect(state.status).toBe('active');
    expect(state.frozenOutcome).toBeNull();
    expect(state.seatAssessments).toEqual([]);
    expect(state.teams).toHaveLength(TEAM_DEFS.length);
    for (const team of state.teams) {
      expect(state.players.filter((player) => player.teamId === team.teamId)).toHaveLength(
        HOT_SEAT_MIN_ROSTER_SIZE,
      );
    }
    expect(state.players.some((player) => String(player.teamId) === 'kings')).toBe(true);
    expect(isUngradedMyNbaRun(state)).toBe(true);
    expect(myNbaRunVariantOf(state)).toBe('franchise');
    expect(buildHotSeatOutcomeView(state).graded).toBe(false);
    const sparks = projectHotSeatStorySparks(state, { maxSparks: 12 });
    expect(sparks.find((spark) => spark.sparkId.startsWith('hot-seat:season:'))?.title).toBe(
      '2012-13 Check-In: kings display',
    );
    expect(
      sparks.find((spark) => spark.sparkId.startsWith('hot-seat:season:'))?.summary,
    ).not.toContain(state.header.ownerMandate.label);
    expect(sparks.find((spark) => spark.sparkId.startsWith('hot-seat:front-office:'))?.title).toBe(
      'Front Office Audit',
    );
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });

  test('franchise rejects missing seasons and teams with clear messages', () => {
    expect(() =>
      createMyNbaState({
        setup: setupOf({ kind: 'franchise', seasonKey: '2023-24', userTeamId: 'kings' }),
        catalog,
        runId: 'run-missing-season',
        runSeed: RUN_SEED,
        nowIso: NOW,
      }),
    ).toThrow(/2012-13/);
    expect(() =>
      createMyNbaState({
        setup: setupOf({ kind: 'franchise', seasonKey: '2012-13', userTeamId: 'lakers' }),
        catalog,
        runId: 'run-missing-team',
        runSeed: RUN_SEED,
        nowIso: NOW,
      }),
    ).toThrow(/lakers/);
  });

  test('lists starting seasons with team names for setup pickers', () => {
    expect(listMyNbaStartingSeasons(catalog)).toEqual([
      {
        seasonKey: '2012-13',
        teams: [
          { teamId: 'celtics', name: 'celtics display' },
          { teamId: 'kings', name: 'kings display' },
          { teamId: 'nets', name: 'nets display' },
          { teamId: 'rockets', name: 'rockets display' },
          { teamId: 'sixers', name: 'sixers display' },
          { teamId: 'thunder', name: 'thunder display' },
        ],
      },
    ]);
  });

  test('historical delegate builds a one-season run from the Rewrite catalog', () => {
    const rewriteCatalog = buildRewriteCatalog(catalog);
    const state = createMyNbaState({
      setup: setupOf({ kind: 'historical', scenarioId: '1985-86-celtics' }),
      catalog,
      rewriteCatalog,
      runId: 'run-historical',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(state.variant).toBe('historical');
    expect(state.header.clockYears).toBe(1);
    expect(state.header.scenarioId).toBe('1985-86-celtics');
    expect(state.userTeamId).toBe(franchiseIdSchema.parse('celtics'));
    expect(isUngradedMyNbaRun(state)).toBe(false);
    expect(state.status).toBe('active');
    expect(hotSeatStateSchema.parse(state)).toEqual(state);

    synthesizeCompletedRegularSeason(state, { wins: 61, label: 'historical' });
    const played = applyHotSeatCommand(
      state,
      command(state, { type: 'advance-hot-seat-playoffs', finish: true }),
      environment(catalog),
    );
    expect(played.result.status).toBe('accepted');
    const completed = played.state;
    expect(completed.status).toBe('completed');
    expect(completed.phase).toBe('lottery-and-draft');
    expect(completed.frozenOutcome?.kind).toBe('completed');
    expect(completed.frozenOutcome?.scoredSeasons).toHaveLength(1);
    expect(String(completed.frozenOutcome?.scoredSeasons[0])).toBe('2012-13');
    expect(completed.history).toHaveLength(1);
    expect(completed.seatAssessments).toHaveLength(1);
    expect(hotSeatStateSchema.parse(completed)).toEqual(completed);
  });

  test('fantasy-draft delegate builds a legal ungraded run', () => {
    const season = catalog.seasons[0];
    if (season === undefined) throw new Error('missing fixture season');
    const pool = season.teams.flatMap((team) => team.roster);
    const chosen: string[] = [];
    for (const slot of POSITIONS) {
      const match = pool.find(
        (player) => player.positions.primary === slot && !chosen.includes(player.playerId),
      );
      if (match !== undefined) chosen.push(match.playerId);
    }
    for (const player of pool) {
      if (chosen.length >= HOT_SEAT_MIN_ROSTER_SIZE) break;
      if (!chosen.includes(player.playerId)) chosen.push(player.playerId);
    }
    expect(chosen).toHaveLength(HOT_SEAT_MIN_ROSTER_SIZE);
    const state = createMyNbaState({
      setup: setupOf({
        kind: 'fantasy-draft',
        seasonKey: '2012-13',
        userTeamId: 'thunder',
        playerIds: chosen,
      }),
      catalog,
      runId: 'run-fantasy',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(state.variant).toBe('fantasy-draft');
    expect(state.header.scenarioId).toBeUndefined();
    expect(state.status).toBe('active');
    expect(isUngradedMyNbaRun(state)).toBe(true);
    expect(
      state.players
        .filter((player) => player.teamId === state.userTeamId)
        .map((player) => String(player.playerId))
        .sort(),
    ).toEqual([...chosen].sort());
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
    expect(() => applyHotSeatPostseasonAssessment(structuredClone(state))).toThrow(/ungraded/i);
    const unfrozen = structuredClone(state);
    freezeCompletedHotSeatOutcome(unfrozen);
    expect(unfrozen.status).toBe('active');
    expect(unfrozen.frozenOutcome).toBeNull();
    const rolled = completeSyntheticSeason(unfrozen, catalog, {
      wins: 44,
      label: 'fantasy-season',
    });
    expect(rolled.status).toBe('active');
    expect(rolled.seatAssessments).toEqual([]);
    expect(rolled.frozenOutcome).toBeNull();
    expect(rolled.history).toHaveLength(1);
    expect(rolled.seasonYear).toBe(2013);
    expect(hotSeatStateSchema.parse(rolled)).toEqual(rolled);
  });
});

describe('MyNBA franchise lifecycle', () => {
  test('franchise rolls through five seasons without assessments, firing or a frozen outcome', () => {
    let state = createMyNbaState({
      setup: setupOf({ kind: 'franchise', seasonKey: '2012-13', userTeamId: 'kings' }),
      catalog,
      runId: 'run-franchise-rollover',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    for (let seasonIndex = 0; seasonIndex < 5; seasonIndex += 1) {
      state = completeSyntheticSeason(state, catalog, {
        wins: seasonIndex % 2 === 0 ? 52 : 38,
        label: `season-${String(seasonIndex)}`,
      });
      expect(state.status).toBe('active');
      expect(state.seatAssessments).toEqual([]);
      expect(state.frozenOutcome).toBeNull();
      expect(state.history).toHaveLength(seasonIndex + 1);
      expect(state.phase).toBe('regular-season');
      expect(state.seasonYear).toBe(2012 + seasonIndex + 1);
      expect(state.seasonKey).toBe(seasonKeyForYear(2012 + seasonIndex + 1));
      expect(hotSeatStateSchema.parse(state)).toEqual(state);
    }
    expect(state.variant).toBe('franchise');
    expect(state.history.map((entry) => String(entry.seasonKey))).toEqual([
      '2012-13',
      '2013-14',
      '2014-15',
      '2015-16',
      '2016-17',
    ]);
    expect(state.history[0]?.userRegularWins).toBe(52);
    expect(state.header.clockYears).toBe(4);
    expect(buildHotSeatOutcomeView(state).graded).toBe(false);
  }, 60_000);

  test('bounding detailed history keeps durable career totals', () => {
    const state = createMyNbaState({
      setup: setupOf({ kind: 'franchise', seasonKey: '2012-13', userTeamId: 'thunder' }),
      catalog,
      runId: 'run-franchise-history',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const totalArchived = HOT_SEAT_MAX_HISTORY_SEASONS + 2;
    for (let index = 0; index < totalArchived; index += 1) {
      synthesizeCompletedRegularSeason(state, {
        wins: 41,
        label: `history-${String(index)}`,
      });
      state.playoffs = {
        totalRounds: 4,
        series: [],
        championTeamId: null,
        userFinish: 'missed',
      };
      archiveHotSeatSeason(state);
      state.seasonYear += 1;
      state.seasonKey = seasonKeyForYear(state.seasonYear);
      state.season = emptySeasonState(state.teams, state.players);
      state.playoffs = null;
      state.phase = 'regular-season';
    }
    expect(state.history).toHaveLength(HOT_SEAT_MAX_HISTORY_SEASONS);
    expect(String(state.history[0]?.seasonKey)).toBe(
      seasonKeyForYear(2012 + totalArchived - HOT_SEAT_MAX_HISTORY_SEASONS),
    );
    expect(String(state.history.at(-1)?.seasonKey)).toBe(
      seasonKeyForYear(2012 + totalArchived - 1),
    );
    expect(state.careerTotals).toEqual({
      seasons: 2,
      wins: 82,
      losses: 82,
      playoffBerths: 0,
      playoffSeriesWins: 0,
      conferenceFinals: 0,
      finals: 0,
      titles: 0,
    });
    const metrics = collectHotSeatRunMetrics(state);
    expect(metrics.seasonsAssessed).toBe(totalArchived);
    expect(metrics.totalWins).toBe(41 * totalArchived);
    expect(hotSeatStateSchema.parse(state)).toEqual(state);

    // A continued (graded history pre-existing) run still behaves normally.
    const parsed = hotSeatStateSchema.parse(state);
    expect(parsed.careerTotals?.seasons).toBe(2);
  });

  test('setup injury frequency seeds the run health settings', () => {
    const hotSeat = createMyNbaState({
      setup: setupOf({ kind: 'hot-seat', scenarioId: 'okc-2012', injuryFrequency: 150 }),
      catalog,
      runId: 'run-injuries-max',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(hotSeat.healthSettings?.injuryFrequency).toBe(150);

    const franchise = createMyNbaState({
      setup: setupOf({
        kind: 'franchise',
        seasonKey: '2012-13',
        userTeamId: 'thunder',
        injuryFrequency: 100,
      }),
      catalog,
      runId: 'run-injuries-standard',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(franchise.healthSettings?.injuryFrequency).toBe(100);
    expect(franchise.healthSettings?.trainingStaffQuality).toBe('standard');

    const defaulted = createMyNbaState({
      setup: setupOf({ kind: 'hot-seat', scenarioId: 'okc-2012' }),
      catalog,
      runId: 'run-injuries-default',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(defaulted.healthSettings?.injuryFrequency).toBe(55);

    expect(() =>
      setupOf({ kind: 'hot-seat', scenarioId: 'okc-2012', injuryFrequency: 151 }),
    ).toThrow();
  });

  test('legacy states without an explicit variant keep graded Hot Seat behavior', () => {
    const legacy = createHotSeatScenarioState({
      scenarioId: 'okc-2012',
      runId: 'run-legacy',
      catalog,
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(legacy.variant).toBeUndefined();
    expect(myNbaRunVariantOf(legacy)).toBe('hot-seat');
    expect(isUngradedMyNbaRun(legacy)).toBe(false);
    expect(hotSeatStateSchema.parse(legacy)).toEqual(legacy);
  });
});

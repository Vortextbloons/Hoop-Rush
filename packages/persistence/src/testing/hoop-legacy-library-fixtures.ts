import {
  CAP_RUSH_DIVISION_TEAMS,
  HOOP_LEGACY_APPROACHES,
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_DRAFT_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_OFFSEASON_COMMAND_SCHEMA_VERSION,
  HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_RULES_VERSION,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION,
  HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
  MODERN_ROSTER_CONTRACT_METHOD_VERSION,
  MODERN_ROSTER_VERSION,
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  hoopLegacyBundleCommandSchema,
  hoopLegacyDraftFactsSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyPlayoffGameFactsSchema,
  hoopLegacyPregameDecisionSchema,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacySeasonEditionSchema,
  hoopLegacySeasonSummarySchema,
  hoopLegacyScheduledFixtureSchema,
  hoopLegacyUniverseBundleSchema,
  hoopLegacyUniverseSchema,
  eraIdSchema,
  idSchema,
  modernRosterSchema,
  playerVersionIdSchema,
  seasonKeySchema,
  simulationPlayerSchema,
  type HoopLegacyDraftFacts,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonEdition,
  type HoopLegacySeasonSummary,
  type HoopLegacyUniverse,
  type HoopLegacyUniverseBundle,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { buildEraSimulationProfile } from '@hoop-rush/test-fixtures';

export const LIBRARY_FIXTURE_SEASON = '2025-26';
export const LIBRARY_FIXTURE_NEXT_SEASON = '2026-27';
export const LIBRARY_FIXTURE_SOURCE_HASH = 'b'.repeat(64);
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
export const LIBRARY_FIXTURE_FRANCHISES = Object.values(CAP_RUSH_DIVISION_TEAMS).flat();

export function makeLibraryModernRoster(): ModernRoster {
  const franchises = LIBRARY_FIXTURE_FRANCHISES.map((franchiseId, franchiseIndex) => ({
    franchiseId,
    displayName: franchiseId,
    teamExternalId: String(franchiseIndex + 1),
    players: POSITIONS.map((position, playerIndex) => {
      const externalId = String(franchiseIndex * POSITIONS.length + playerIndex + 1);
      const sourceFields = ['roster'];
      const available = { status: 'available', kind: 'observed', sourceFields };
      const unavailable = { status: 'unavailable', kind: 'observed', sourceFields: [] };
      return {
        playerId: `p-${externalId}`,
        playerExternalId: externalId,
        franchiseId,
        firstName: 'Test',
        lastName: `Player${externalId}`,
        displayName: `Test Player ${externalId}`,
        positions: {
          primary: position,
          secondary: [],
          playable: [position],
          sourceLabels: [position],
          normalizationVersion: 'position-v4',
        },
        ratings: { ...SIMULATION_RATINGS },
        tendencies: { ...SIMULATION_TENDENCIES },
        heightInches: null,
        weightLbs: null,
        age: 25,
        birthDate: null,
        contract: {
          status: 'unavailable',
          value: null,
          methodVersion: MODERN_ROSTER_CONTRACT_METHOD_VERSION,
          sourceFields: ['contract'],
        },
        provenance: {
          rosterAssignment: { kind: 'observed', sourceFields },
          positions: available,
          ratings: Object.fromEntries(
            Object.keys(SIMULATION_RATINGS).map((key) => [
              key,
              {
                kind: 'observed',
                confidence: 'high',
                methodVersion: 'test-v1',
                sourceVersion: 'test-v1',
                sourceFields,
              },
            ]),
          ),
          tendencies: Object.fromEntries(
            Object.keys(SIMULATION_TENDENCIES).map((key) => [key, 'observed']),
          ),
          heightInches: unavailable,
          weightLbs: unavailable,
          age: available,
          birthDate: unavailable,
          contract: { status: 'unavailable', kind: 'observed', sourceFields: ['contract'] },
        },
      };
    }),
  }));
  return modernRosterSchema.parse({
    schemaVersion: 1,
    rosterVersion: MODERN_ROSTER_VERSION,
    dataVersion: 'modern-data-test-v1',
    ratingsVersion: 'modern-ratings-test-v1',
    positionNormalizationVersion: 'position-v4',
    source: {
      provider: 'nba_api',
      seasonKey: LIBRARY_FIXTURE_SEASON,
      snapshotAt: '2026-11-01T00:00:00.000Z',
      rawRosterHash: LIBRARY_FIXTURE_SOURCE_HASH,
    },
    franchises,
  });
}

function makeFixtures(seasonKey: string): HoopLegacyUniverse['fixtures'] {
  const fixtures: HoopLegacyUniverse['fixtures'][number][] = [];
  for (let first = 0; first < LIBRARY_FIXTURE_FRANCHISES.length; first += 1) {
    for (let second = first + 1; second < LIBRARY_FIXTURE_FRANCHISES.length; second += 1) {
      const left = LIBRARY_FIXTURE_FRANCHISES[first];
      const right = LIBRARY_FIXTURE_FRANCHISES[second];
      if (left === undefined || right === undefined) throw new Error('Missing test franchise');
      const gap = Math.min(second - first, LIBRARY_FIXTURE_FRANCHISES.length - (second - first));
      const games = gap <= 6 ? 4 : 2;
      for (let gameIndex = 0; gameIndex < games; gameIndex += 1) {
        const scheduleOrder = fixtures.length;
        fixtures.push(
          hoopLegacyScheduledFixtureSchema.parse({
            fixtureId: idSchema.parse(
              `hl-fixture-${String(scheduleOrder).padStart(4, '0')}-${seasonKey}`,
            ),
            scheduleOrder,
            homeFranchiseId: gameIndex % 2 === 0 ? left : right,
            awayFranchiseId: gameIndex % 2 === 0 ? right : left,
          }),
        );
      }
    }
  }
  return fixtures;
}

export function makeLibraryUniverse(input: {
  readonly universeId: string;
  readonly seasonKey?: string;
  readonly seasonNumber?: number;
  readonly revision?: number;
  readonly nextFixtureIndex?: number;
}): HoopLegacyUniverse {
  const seasonKey = seasonKeySchema.parse(input.seasonKey ?? LIBRARY_FIXTURE_SEASON);
  const pinnedRoster = makeLibraryModernRoster();
  return hoopLegacyUniverseSchema.parse({
    schemaVersion: HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
    universeId: input.universeId,
    universeKind: 'standard',
    seasonKey,
    ...(input.seasonNumber === undefined ? {} : { seasonNumber: input.seasonNumber }),
    source: {
      provider: pinnedRoster.source.provider,
      seasonKey: pinnedRoster.source.seasonKey,
      snapshotAt: pinnedRoster.source.snapshotAt,
      rawRosterHash: pinnedRoster.source.rawRosterHash,
      rosterVersion: pinnedRoster.rosterVersion,
      dataVersion: pinnedRoster.dataVersion,
      ratingsVersion: pinnedRoster.ratingsVersion,
      positionNormalizationVersion: pinnedRoster.positionNormalizationVersion,
    },
    rulesVersion: HOOP_LEGACY_RULES_VERSION,
    seed: '0123456789abcdef',
    revision: input.revision ?? 0,
    nextFixtureIndex: input.nextFixtureIndex ?? 0,
    pinnedRoster,
    pinnedProfile: buildEraSimulationProfile({
      eraId: eraIdSchema.parse('2020s'),
      seasons: [seasonKey],
    }),
    fixtures: makeFixtures(seasonKey),
    createdAtIso: '2026-11-28T12:00:00.000Z',
  });
}

export function makeLibraryGameFacts(
  universe: HoopLegacyUniverse,
  scheduleOrder: number,
): HoopLegacyGameFacts {
  const fixture = universe.fixtures[scheduleOrder];
  if (fixture === undefined) throw new Error('Missing test fixture');
  const playersFor = (franchiseId: string, points: number, fgm: number) => {
    const franchise = universe.pinnedRoster.franchises.find(
      (candidate) => candidate.franchiseId === franchiseId,
    );
    if (franchise === undefined) throw new Error('Missing test franchise roster');
    return franchise.players.map((player, index) => ({
      playerId: player.playerId,
      started: index < 5,
      seconds: 576,
      points,
      rebounds: 5,
      offRebounds: 1,
      defRebounds: 4,
      assists: 4,
      steals: 1,
      blocks: 1,
      turnovers: 2,
      fouls: 2,
      fgm,
      fga: fgm + 3,
      tpm: 1,
      tpa: 3,
      ftm: 1,
      fta: 1,
    }));
  };
  const emptyHealth = (franchiseId: string) => {
    const franchise = universe.pinnedRoster.franchises.find(
      (candidate) => candidate.franchiseId === franchiseId,
    );
    const player = franchise?.players[0];
    return {
      version: 'full-court-health-v1' as const,
      teamId: franchiseId,
      throughDay: scheduleOrder,
      players:
        player === undefined
          ? {}
          : {
              [player.playerId]: {
                loadBasisPoints: 1_200,
                availableFromDay: null,
                recentLoads: [{ day: Math.max(0, scheduleOrder - 1), loadBasisPoints: 600 }],
              },
            },
    };
  };
  return hoopLegacyGameFactsSchema.parse({
    factsVersion: HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
    fixtureId: fixture.fixtureId,
    scheduleOrder,
    seasonKey: universe.seasonKey,
    dayOffset: scheduleOrder,
    homeFranchiseId: fixture.homeFranchiseId,
    awayFranchiseId: fixture.awayFranchiseId,
    winnerFranchiseId: fixture.homeFranchiseId,
    homePoints: 100,
    awayPoints: 90,
    overtimePeriods: 0,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: {
      home: emptyHealth(fixture.homeFranchiseId),
      away: emptyHealth(fixture.awayFranchiseId),
    },
    injuries: [],
    teamStats: {
      home: {
        franchiseId: fixture.homeFranchiseId,
        points: 100,
        possessions: 100,
        periods: [25, 25, 25, 25],
      },
      away: {
        franchiseId: fixture.awayFranchiseId,
        points: 90,
        possessions: 99,
        periods: [22, 23, 22, 23],
      },
    },
    playerStats: {
      home: playersFor(fixture.homeFranchiseId, 20, 9),
      away: playersFor(fixture.awayFranchiseId, 18, 8),
    },
  });
}

export function makeLibraryPlayoffGame(
  universe: HoopLegacyUniverse,
  gameOrdinal = 1,
): HoopLegacyPlayoffGameFacts {
  const home = universe.pinnedRoster.franchises[0];
  const away = universe.pinnedRoster.franchises[1];
  if (home === undefined || away === undefined) throw new Error('Missing playoff franchises');
  const playersFor = (franchiseId: string, points: number, fgm: number) => {
    const franchise = universe.pinnedRoster.franchises.find(
      (candidate) => candidate.franchiseId === franchiseId,
    );
    if (franchise === undefined) throw new Error('Missing playoff roster');
    return franchise.players.map((player, index) => ({
      playerId: player.playerId,
      started: index < 5,
      seconds: 576,
      points,
      rebounds: 5,
      offRebounds: 1,
      defRebounds: 4,
      assists: 4,
      steals: 1,
      blocks: 1,
      turnovers: 2,
      fouls: 2,
      fgm,
      fga: fgm + 3,
      tpm: 1,
      tpa: 3,
      ftm: 1,
      fta: 1,
    }));
  };
  const emptyHealth = (franchiseId: string) => {
    const franchise = universe.pinnedRoster.franchises.find(
      (candidate) => candidate.franchiseId === franchiseId,
    );
    const player = franchise?.players[0];
    return {
      version: 'full-court-health-v1' as const,
      teamId: franchiseId,
      throughDay: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
      players:
        player === undefined
          ? {}
          : {
              [player.playerId]: {
                loadBasisPoints: 1_400,
                availableFromDay: null,
                recentLoads: [{ day: HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1, loadBasisPoints: 700 }],
              },
            },
    };
  };
  return hoopLegacyPlayoffGameFactsSchema.parse({
    factsVersion: HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION,
    gameId: idSchema.parse(`playoff-${universe.seasonKey}-${String(gameOrdinal)}`),
    seasonKey: universe.seasonKey,
    round: 1,
    seriesSlot: 0,
    gameOrdinal,
    homeFranchiseId: home.franchiseId,
    awayFranchiseId: away.franchiseId,
    winnerFranchiseId: home.franchiseId,
    homePoints: 100,
    awayPoints: 90,
    overtimePeriods: 0,
    dayOffset: HOOP_LEGACY_SEASON_FIXTURE_COUNT + gameOrdinal - 1,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: {
      home: emptyHealth(home.franchiseId),
      away: emptyHealth(away.franchiseId),
    },
    injuries: [],
    teamStats: {
      home: {
        franchiseId: home.franchiseId,
        points: 100,
        possessions: 100,
        periods: [25, 25, 25, 25],
      },
      away: {
        franchiseId: away.franchiseId,
        points: 90,
        possessions: 99,
        periods: [20, 20, 25, 25],
      },
    },
    playerStats: {
      home: playersFor(home.franchiseId, 20, 9),
      away: playersFor(away.franchiseId, 18, 8),
    },
    approach: null,
  });
}

export function makeLibrarySummary(universe: HoopLegacyUniverse): HoopLegacySeasonSummary {
  const franchises = universe.pinnedRoster.franchises;
  const rows = franchises.map((franchise, index) => ({
    teamId: franchise.franchiseId,
    displayName: franchise.displayName,
    conference: index < 15 ? ('west' as const) : ('east' as const),
    division: (['atlantic', 'central', 'southeast', 'northwest', 'pacific', 'southwest'] as const)[
      index % 6
    ] as 'atlantic' | 'central' | 'southeast' | 'northwest' | 'pacific' | 'southwest',
    wins: 41,
    losses: 41,
    conferenceWins: 20,
    conferenceLosses: 20,
    pointsFor: 9000,
    pointsAgainst: 9000,
    pointDifferential: 0,
    seed: (index % 15) + 1,
    qualified: index % 15 < 8,
  }));
  const west = rows.slice(0, 15);
  const east = rows.slice(15);
  const champion = franchises[0];
  const runnerUp = franchises[15];
  if (champion === undefined || runnerUp === undefined) throw new Error('Missing summary teams');
  return hoopLegacySeasonSummarySchema.parse({
    schemaVersion: HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
    summaryId: idSchema.parse(`summary-${universe.seasonKey}`),
    universeId: universe.universeId,
    seasonKey: universe.seasonKey,
    completedAtIso: '2026-11-28T15:00:00.000Z',
    championFranchiseId: champion.franchiseId,
    runnerUpFranchiseId: runnerUp.franchiseId,
    standings: {
      west,
      east,
      qualifiedTeamIds: [...west.slice(0, 8), ...east.slice(0, 8)].map((row) => row.teamId),
    },
    awards: {
      schemaVersion: HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
      mvp: null,
      defensivePlayerOfTheYear: null,
      sixthManOfTheYear: null,
      scoringChampion: null,
      finalsMvp: null,
      allLeagueFirst: [],
      allLeagueSecond: [],
      leaders: {
        scoring: [],
        rebounding: [],
        assists: [],
        steals: [],
        blocks: [],
        threes: [],
      },
    },
    controlledPlayer: null,
    teamRecord: null,
  });
}

const ZERO_TOTALS = {
  gamesPlayed: 0,
  gamesStarted: 0,
  seconds: 0,
  points: 0,
  rebounds: 0,
  offRebounds: 0,
  defRebounds: 0,
  assists: 0,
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
} as const;

export function makeLibraryEdition(
  universe: HoopLegacyUniverse,
  summary: HoopLegacySeasonSummary,
): HoopLegacySeasonEdition {
  const team = universe.pinnedRoster.franchises[0];
  const player = team?.players[0];
  if (team === undefined || player === undefined) throw new Error('Missing edition roster');
  return hoopLegacySeasonEditionSchema.parse({
    schemaVersion: 1,
    editionId: idSchema.parse(`edition-${universe.seasonKey}`),
    universeId: universe.universeId,
    seasonKey: universe.seasonKey,
    seasonNumber: 1,
    nextSeasonKey: seasonKeySchema.parse(LIBRARY_FIXTURE_NEXT_SEASON),
    completedAtIso: '2026-11-28T15:00:00.000Z',
    summaryId: summary.summaryId,
    championFranchiseId: summary.championFranchiseId,
    runnerUpFranchiseId: summary.runnerUpFranchiseId,
    editions: [
      {
        seasonKey: universe.seasonKey,
        franchiseId: team.franchiseId,
        playerId: player.playerId,
        personId: idSchema.parse(`person-${player.playerId}`),
        age: player.age,
        overall: 70,
        ratings: player.ratings,
        regularSeason: ZERO_TOTALS,
      },
    ],
    moves: [],
    rookies: [],
    retirements: [],
    freeAgentIds: [],
  });
}

export function makeLibraryDraft(
  universe: HoopLegacyUniverse,
  portraitId = 'portrait_000042',
): HoopLegacyDraftFacts {
  const team = universe.pinnedRoster.franchises[0];
  const player = team?.players[0];
  if (team === undefined || player === undefined) throw new Error('Missing draft roster');
  const prospectId = player.playerId;
  const prospectPlayer = simulationPlayerSchema.parse({
    playerId: prospectId,
    playerVersionId: playerVersionIdSchema.parse(`pv-${'a'.repeat(32)}`),
    displayName: player.displayName,
    positions: player.positions.playable,
    heightInches: 78,
    weightLbs: 210,
    ratings: player.ratings,
    tendencies: player.tendencies,
    overall: 75,
  });
  return hoopLegacyDraftFactsSchema.parse({
    factsVersion: HOOP_LEGACY_DRAFT_FACTS_SCHEMA_VERSION,
    rulesVersion: 'test-draft-rules-v1',
    creationRulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
    draftId: idSchema.parse('draft-1'),
    seed: universe.seed,
    classSize: 1,
    order: [{ pick: 1, round: 1, franchiseId: team.franchiseId }],
    picks: [
      {
        pick: 1,
        round: 1,
        franchiseId: team.franchiseId,
        prospectId,
        readiness: 70,
        upside: 80,
        teamFit: 75,
        score: 75,
      },
    ],
    prospects: [
      {
        prospectId,
        player: prospectPlayer,
        age: 19,
        overall: 75,
        truePotentialOverall: 85,
        archetype: 'primaryCreator',
        seed: universe.seed,
        portraitId,
      },
    ],
    userProspectId: prospectId,
    userOutcome: {
      kind: 'drafted',
      pick: 1,
      round: 1,
      franchiseId: team.franchiseId,
    },
    undraftedOffers: [],
    scouting: {
      prospectId,
      displayName: player.displayName,
      age: 19,
      positions: player.positions.playable,
      heightInches: 78,
      weightLbs: 210,
      archetype: 'primaryCreator',
      overall: 75,
      potential: {
        low: 70,
        high: 85,
        confidence: 'medium',
        label: 'High-upside starter',
      },
      draftRange: {
        lowPick: 1,
        highPick: 30,
        tier: 'first-round',
        confidence: 'medium',
        couldGoUndrafted: false,
        label: 'First round',
      },
      strengths: [],
      weaknesses: [],
      estimateNote: 'Test scouting outlook.',
    },
    signedFranchiseId: null,
    signedContractKind: null,
    signedAtIso: null,
  });
}

export interface LibraryFixtureBundle {
  readonly bundle: HoopLegacyUniverseBundle;
  readonly currentUniverse: HoopLegacyUniverse;
  readonly historicalUniverse: HoopLegacyUniverse;
  readonly currentFacts: HoopLegacyGameFacts;
  readonly historicalFacts: readonly HoopLegacyGameFacts[];
  readonly historicalPlayoffGames: readonly HoopLegacyPlayoffGameFacts[];
  readonly historicalSummary: HoopLegacySeasonSummary;
  readonly historicalEdition: HoopLegacySeasonEdition;
  readonly currentSeason: HoopLegacySeasonCheckpoint;
  readonly draft: HoopLegacyDraftFacts;
}

export function makeLibraryBundle(universeId = 'legacy-library-source'): LibraryFixtureBundle {
  const historicalUniverse = makeLibraryUniverse({
    universeId,
    seasonKey: LIBRARY_FIXTURE_SEASON,
    revision: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
    nextFixtureIndex: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  });
  const historicalFacts = [
    makeLibraryGameFacts(historicalUniverse, 0),
    makeLibraryGameFacts(historicalUniverse, 1),
  ];
  const historicalPlayoffGames = [makeLibraryPlayoffGame(historicalUniverse, 1)];
  const historicalSummary = makeLibrarySummary(historicalUniverse);
  const historicalEdition = makeLibraryEdition(historicalUniverse, historicalSummary);
  const currentUniverse = makeLibraryUniverse({
    universeId,
    seasonKey: LIBRARY_FIXTURE_NEXT_SEASON,
    seasonNumber: 2,
    revision: 3,
    nextFixtureIndex: 1,
  });
  const currentFacts = makeLibraryGameFacts(currentUniverse, 0);
  const decisionFixture = currentUniverse.fixtures[1];
  const decisionTeam = currentUniverse.pinnedRoster.franchises.find(
    (franchise) => franchise.franchiseId === decisionFixture?.homeFranchiseId,
  );
  const decisionPlayer = decisionTeam?.players[0];
  if (decisionFixture === undefined || decisionTeam === undefined || decisionPlayer === undefined) {
    throw new Error('Missing decision fixture');
  }
  const decision = hoopLegacyPregameDecisionSchema.parse({
    schemaVersion: 1,
    decisionId: idSchema.parse('decision-1'),
    kind: 'pregame-approach',
    phase: 'regular-season',
    universeId,
    seasonKey: currentUniverse.seasonKey,
    fixtureId: decisionFixture.fixtureId,
    homeFranchiseId: decisionFixture.homeFranchiseId,
    awayFranchiseId: decisionFixture.awayFranchiseId,
    scheduleOrder: decisionFixture.scheduleOrder,
    round: null,
    seriesSlot: null,
    gameOrdinal: null,
    franchiseId: decisionFixture.homeFranchiseId,
    opponentFranchiseId: decisionFixture.awayFranchiseId,
    side: 'home',
    playerId: decisionPlayer.playerId,
    role: { assignment: 'starter', minutesPerGame: 30 },
    options: [...HOOP_LEGACY_APPROACHES],
    createdAtIso: '2026-11-28T13:00:00.000Z',
  });
  const currentSeason = hoopLegacySeasonCheckpointSchema.parse({
    schemaVersion: 1,
    universeId,
    seasonKey: currentUniverse.seasonKey,
    stage: 'regular-season',
    pendingDecision: decision,
    playoffGamesPlayed: 0,
    championFranchiseId: null,
    runnerUpFranchiseId: null,
    summaryId: null,
    completedAtIso: null,
    updatedAtIso: '2026-11-28T13:00:00.000Z',
    health: {
      [decisionTeam.franchiseId]: {
        version: 'full-court-health-v1',
        teamId: decisionTeam.franchiseId,
        throughDay: 0,
        players: {
          [decisionPlayer.playerId]: {
            loadBasisPoints: 900,
            availableFromDay: 2,
            recentLoads: [{ day: 0, loadBasisPoints: 900 }],
          },
        },
      },
    },
  });
  const draft = makeLibraryDraft(currentUniverse);
  const commands = [
    {
      commandId: 'cmd-offseason-1',
      universeId,
      kind: 'offseason',
      input: {
        schemaVersion: HOOP_LEGACY_OFFSEASON_COMMAND_SCHEMA_VERSION,
        universeId,
        expectedRevision: 1,
        expectedSeasonKey: historicalUniverse.seasonKey,
        commandId: 'cmd-offseason-1',
        committedAtIso: '2026-11-28T15:00:00.000Z',
        career: null,
        trades: [],
        waivers: [],
      },
      receipt: {
        commandId: 'cmd-offseason-1',
        universeId,
        revisionBefore: 1,
        revisionAfter: 2,
        completedSeasonKey: historicalUniverse.seasonKey,
        nextSeasonKey: currentUniverse.seasonKey,
        editionId: historicalEdition.editionId,
        summaryId: historicalSummary.summaryId,
        championFranchiseId: historicalSummary.championFranchiseId,
        careerOutcome: null,
        movedPlayerIds: [],
        retiredPlayerIds: [],
        rookiePlayerIds: [],
        committedAtIso: '2026-11-28T15:00:00.000Z',
      },
    },
    {
      commandId: 'cmd-fixture-1',
      universeId,
      kind: 'fixture',
      input: {
        universeId,
        expectedRevision: 2,
        commandId: 'cmd-fixture-1',
        facts: currentFacts,
      },
      receipt: {
        commandId: 'cmd-fixture-1',
        universeId,
        fixtureId: currentFacts.fixtureId,
        scheduleOrder: 0,
        revisionBefore: 2,
        revisionAfter: 3,
        nextFixtureIndex: 1,
      },
    },
  ].map((command) => hoopLegacyBundleCommandSchema.parse(command));
  const bundle = hoopLegacyUniverseBundleSchema.parse({
    format: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
    formatVersion: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION,
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    exportedAtIso: '2026-11-28T16:00:00.000Z',
    name: 'Test Dynasty',
    universe: currentUniverse,
    season: currentSeason,
    drafts: [draft],
    gameFacts: [...historicalFacts, currentFacts],
    playoffGames: historicalPlayoffGames,
    seasonSummaries: [historicalSummary],
    seasonEditions: [historicalEdition],
    commands,
    portraits: { ids: ['portrait_000042'] },
  });
  return {
    bundle,
    currentUniverse,
    historicalUniverse,
    currentFacts,
    historicalFacts,
    historicalPlayoffGames,
    historicalSummary,
    historicalEdition,
    currentSeason,
    draft,
  };
}

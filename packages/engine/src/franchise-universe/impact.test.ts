import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  universeGameLineupsSchema,
  universeGameSummarySchema,
  type Seed,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../sim/kernel.ts';
import { buildUniverseImpact, buildUniverseLeagueImpact, createSyntheticUniversePlayer, createUniverseBaseState } from './index.ts';
import { ensureHealthForRoster, simulateUniverseGame } from './phases/game-sim.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const USER_TEAM = franchiseIdSchema.parse('team-user');
const ALPHA_TEAM = franchiseIdSchema.parse('team-alpha');
const BETA_TEAM = franchiseIdSchema.parse('team-beta');

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-impact-test:${label}`));
}

function buildLeague(): UniverseState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = [
    { teamId: USER_TEAM, displayName: 'User Team', abbreviation: 'USR', conference: 'east' as const },
    { teamId: ALPHA_TEAM, displayName: 'Alpha', abbreviation: 'ALP', conference: 'east' as const },
    { teamId: BETA_TEAM, displayName: 'Beta', abbreviation: 'BET', conference: 'west' as const },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C'] as const;
  const players: UniversePlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      const base = team.teamId === USER_TEAM ? 88 : team.teamId === ALPHA_TEAM ? 82 : 78;
      const overall = base - index;
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: 25 + (index % 6),
          primaryPosition: position,
          playablePositions: [position],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 4_000_000 + overall * 100_000,
            yearsRemaining: 2,
            optionType: 'none',
            rookieScale: false,
            birdRights: index % 2 === 0,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  const state = createUniverseBaseState({
    runId: 'hot-seat-impact-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
  });
  ensureHealthForRoster(state);
  return state;
}

function regularDescriptor(homeTeamId: UniverseState['userTeamId'], awayTeamId: UniverseState['userTeamId'], slot: number, label: string) {
  return {
    gameId: `impact-test-${label}`,
    phase: 'regular' as const,
    slot,
    round: null,
    seriesId: null,
    gameOrdinal: null,
    dayOffset: slot * 2,
    homeTeamId,
    awayTeamId,
  };
}

function rosterIdsOf(state: UniverseState, teamId: UniverseState['userTeamId']): Set<string> {
  return new Set(state.players.filter((player) => player.teamId === teamId).map((player) => player.playerId as string));
}

describe('league-wide lineup collection for impact', () => {
  test('records compact lineup pairs for a CPU-vs-CPU regular-season game', () => {
    const state = buildLeague();
    const simulated = simulateUniverseGame(
      state,
      regularDescriptor(ALPHA_TEAM, BETA_TEAM, 1, 'cpu-cpu'),
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );

    expect(simulated.summary.lineups).toBeDefined();
    expect(simulated.summary.boxScore).toBeUndefined();
    const lineups = simulated.summary.lineups;
    if (lineups === undefined) throw new Error('expected recorded lineups');
    // No user side exists in this game, so the anchor side is omitted while
    // the symmetric pairs still describe both teams.
    expect(lineups.side).toBeUndefined();
    expect(lineups.pairs.length).toBeGreaterThan(0);
    const homePoints = lineups.pairs.reduce((sum, pair) => sum + pair.homePoints, 0) + lineups.omittedPairs.homePoints;
    const awayPoints = lineups.pairs.reduce((sum, pair) => sum + pair.awayPoints, 0) + lineups.omittedPairs.awayPoints;
    expect(homePoints).toBe(simulated.summary.homePoints);
    expect(awayPoints).toBe(simulated.summary.awayPoints);
    const alphaIds = rosterIdsOf(state, ALPHA_TEAM);
    const betaIds = rosterIdsOf(state, BETA_TEAM);
    for (const pair of lineups.pairs) {
      expect(pair.homePlayerIds.every((playerId) => alphaIds.has(playerId))).toBe(true);
      expect(pair.awayPlayerIds.every((playerId) => betaIds.has(playerId))).toBe(true);
    }
    expect(universeGameSummarySchema.parse(simulated.summary)).toEqual(simulated.summary);
  });

  test('keeps user-game lineups anchored to the side the user controlled', () => {
    const state = buildLeague();
    const away = simulateUniverseGame(
      state,
      regularDescriptor(ALPHA_TEAM, USER_TEAM, 1, 'user-away'),
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );
    expect(away.summary.lineups?.side).toBe('away');
    expect(away.summary.boxScore).toBeDefined();

    const home = simulateUniverseGame(
      state,
      regularDescriptor(USER_TEAM, BETA_TEAM, 2, 'user-home'),
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );
    expect(home.summary.lineups?.side).toBe('home');
    expect(home.summary.boxScore).toBeDefined();
  });

  test('does not record lineups for CPU playoff games', () => {
    const state = buildLeague();
    const simulated = simulateUniverseGame(
      state,
      {
        gameId: 'impact-test-cpu-playoff',
        phase: 'playoff',
        slot: 0,
        round: 1,
        seriesId: 'impact-test-series',
        gameOrdinal: 1,
        dayOffset: 250,
        homeTeamId: ALPHA_TEAM,
        awayTeamId: BETA_TEAM,
      },
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );
    expect(simulated.summary.lineups).toBeUndefined();
  });

  test('league impact is built from CPU-vs-CPU games alone', () => {
    const state = buildLeague();
    simulateUniverseGame(state, regularDescriptor(ALPHA_TEAM, BETA_TEAM, 1, 'ab-1'), DEFAULT_ERA_SIM_PROFILE, createEngineContext());
    simulateUniverseGame(state, regularDescriptor(ALPHA_TEAM, BETA_TEAM, 2, 'ab-2'), DEFAULT_ERA_SIM_PROFILE, createEngineContext());
    simulateUniverseGame(state, regularDescriptor(BETA_TEAM, ALPHA_TEAM, 3, 'ba-1'), DEFAULT_ERA_SIM_PROFILE, createEngineContext());

    const league = buildUniverseLeagueImpact(state);
    expect(league.gamesRecorded).toBe(3);
    expect(league.regularGames).toBe(3);
    expect(league.pairsRecorded).toBeGreaterThan(0);

    const alphaIds = rosterIdsOf(state, ALPHA_TEAM);
    const betaIds = rosterIdsOf(state, BETA_TEAM);
    const userIds = rosterIdsOf(state, USER_TEAM);
    const alphaRows = league.rows.filter((row) => alphaIds.has(row.player.playerId));
    const betaRows = league.rows.filter((row) => betaIds.has(row.player.playerId));
    expect(alphaRows.length).toBeGreaterThan(0);
    expect(betaRows.length).toBeGreaterThan(0);
    expect(league.rows.some((row) => userIds.has(row.player.playerId))).toBe(false);
    // Alpha's regulars appear in all three CPU-vs-CPU games, so their rows
    // carry the full three-game lineup support instead of a user-only sample.
    const alphaRegular = alphaRows.find((row) => row.games === 3);
    expect(alphaRegular).toBeDefined();
    expect(alphaRegular?.possessions).toBeGreaterThan(0);

    const userImpact = buildUniverseImpact(state);
    expect(userImpact.rows).toEqual([]);
    expect(userImpact.gamesRecorded).toBe(0);
    expect(userImpact.regularGames).toBe(0);
  });

  test('league coverage counts legacy games without lineups honestly', () => {
    const state = buildLeague();
    const simulated = simulateUniverseGame(
      state,
      regularDescriptor(ALPHA_TEAM, BETA_TEAM, 1, 'recorded'),
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );
    // A pre-collection save: a played regular game whose summary carries no
    // lineup observations. Coverage must show recorded-of-played, not 100%.
    const legacy = structuredClone(simulated.summary);
    legacy.gameId = 'impact-test-legacy';
    legacy.slot = 2;
    delete legacy.lineups;
    state.season.games.push(legacy);

    const league = buildUniverseLeagueImpact(state);
    expect(league.gamesRecorded).toBe(1);
    expect(league.regularGames).toBe(2);
  });
});

describe('universe lineup schema compatibility', () => {
  const pair = {
    homePlayerIds: ['h1', 'h2', 'h3', 'h4', 'h5'],
    awayPlayerIds: ['a1', 'a2', 'a3', 'a4', 'a5'],
    homePossessions: 10,
    awayPossessions: 9,
    homePoints: 12,
    awayPoints: 10,
  };
  const omittedPairs = { pairs: 0, homePossessions: 0, awayPossessions: 0, homePoints: 0, awayPoints: 0 };

  test('accepts legacy summaries that always carry a side', () => {
    const parsed = universeGameLineupsSchema.parse({ side: 'away', pairs: [pair], omittedPairs });
    expect(parsed.side).toBe('away');
  });

  test('accepts CPU-vs-CPU summaries without a side', () => {
    const parsed = universeGameLineupsSchema.parse({ pairs: [pair], omittedPairs });
    expect(parsed.side).toBeUndefined();
    expect(parsed.pairs).toHaveLength(1);
  });
});

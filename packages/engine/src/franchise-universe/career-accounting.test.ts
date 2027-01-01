import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type Seed,
  type UniversePlayer,
  type UniversePlayerSeasonStats,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { createUniverseBaseState, createSyntheticUniversePlayer, type UniverseInitialTeam } from './index.ts';
import { foldUniverseCareerSeason, recordUniverseRetiredPlayer } from './career-history.ts';
import { buildUniverseSeasonRecordBook } from './records.ts';
import { projectUniverseStorySparks } from './wire.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`career-accounting:${label}`));
}

function buildLeague(): UniverseState {
  const teams: UniverseInitialTeam[] = Array.from({ length: 4 }, (_, i) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(i)}`),
    displayName: `Team ${String(i)}`,
    abbreviation: `T${String(i)}`,
    conference: i < 2 ? ('east' as const) : ('west' as const),
  }));
  const players: UniversePlayer[] = [];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  for (const [teamIndex, team] of teams.entries()) {
    for (let p = 0; p < 10; p += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(p)}`);
      const primary = positions[p % positions.length] ?? 'SF';
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'universe', '2026-27'),
          displayName: `Team ${String(teamIndex)} Player ${String(p)}`,
          teamId: team.teamId,
          age: 24,
          primaryPosition: primary,
          playablePositions: [primary],
          overall: 72 + p,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 5_000_000,
            yearsRemaining: 2,
            optionType: 'none',
            rookieScale: false,
            birdRights: true,
            signedSeasonKey: seasonKeySchema.parse('2026-27'),
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createUniverseBaseState({
    runId: 'career-accounting-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear: 2026,
    userTeamId: teams[0]!.teamId,
    teams,
    players,
  });
}

function statsRow(player: UniversePlayer, overrides: Partial<UniversePlayerSeasonStats> = {}): UniversePlayerSeasonStats {
  return {
    playerId: player.playerId,
    teamId: player.teamId,
    gamesPlayed: 80,
    starts: 80,
    seconds: 80 * 30 * 60,
    points: 1600,
    rebounds: 400,
    offRebounds: 100,
    assists: 320,
    steals: 80,
    blocks: 40,
    turnovers: 160,
    fouls: 160,
    fgm: 600,
    fga: 1200,
    tpm: 100,
    tpa: 300,
    ftm: 300,
    fta: 360,
    ...overrides,
  };
}

describe('permanent career accounting', () => {
  test('folding a season is exact and idempotent, with honors and a title', () => {
    const state = buildLeague();
    const player = state.players[0]!;
    const regular = statsRow(player);
    const playoffs = statsRow(player, { gamesPlayed: 10, points: 250, seconds: 10 * 32 * 60 });
    const honors = [{ seasonKey: state.seasonKey, awardId: 'mvp', title: 'League MVP' }];
    foldUniverseCareerSeason(state, player, { regular, playoffs, honors, champion: true });
    // A retried fold in the same season must not double-count anything.
    foldUniverseCareerSeason(state, player, { regular, playoffs, honors, champion: true });

    expect(player.careerTotals?.regular.points).toBe(1600);
    expect(player.careerTotals?.regular.gamesPlayed).toBe(80);
    expect(player.careerTotals?.playoffs.points).toBe(250);
    expect(player.careerTotals?.playoffs.gamesPlayed).toBe(10);
    expect(player.careerTotals?.championships).toBe(1);
    expect(player.careerTotals?.honors).toEqual(honors);
    expect(player.careerTotals?.seasons).toHaveLength(1);
    expect(player.careerTotals?.seasons[0]?.regular.points).toBe(1600);
  });

  test('retired players are preserved compactly and deduped', () => {
    const state = buildLeague();
    const player = state.players[1]!;
    foldUniverseCareerSeason(state, player, { regular: statsRow(player), playoffs: null, honors: [], champion: false });
    recordUniverseRetiredPlayer(state, player);
    recordUniverseRetiredPlayer(state, player);
    expect(state.retiredPlayers).toHaveLength(1);
    expect(state.retiredPlayers?.[0]?.playerId).toBe(player.playerId);
    expect(state.retiredPlayers?.[0]?.careerTotals.regular.points).toBe(1600);
  });
});

function boxLine(player: UniversePlayer, points: number, seconds = 1800) {
  return {
    playerId: player.playerId,
    teamId: player.teamId,
    displayName: player.displayName,
    seconds,
    points,
    rebounds: 5,
    assists: 4,
    steals: 1,
    blocks: 0,
    turnovers: 2,
    fgm: Math.min(19, Math.round(points / 2)),
    fga: 20,
    tpm: 1,
    tpa: 3,
    ftm: 2,
    fta: 2,
  };
}

describe('league-wide records', () => {
  test('an opponent eruption is framed from his own team perspective', () => {
    const state = buildLeague();
    const opponentStar = state.players.find((p) => p.teamId === 'team-01')!;
    const userPlayer = state.players.find((p) => p.teamId === state.userTeamId)!;
    state.season.games.push({
      gameId: 'test-game-1',
      phase: 'regular',
      slot: 1,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: 1,
      homeTeamId: opponentStar.teamId,
      awayTeamId: state.userTeamId,
      homePoints: 120,
      awayPoints: 90,
      overtimePeriods: 0,
      boxScore: [boxLine(opponentStar, 50), boxLine(userPlayer, 18)],
    });
    const book = buildUniverseSeasonRecordBook(state);
    const pointsRecord = book.leaguePlayerGameHighs?.find((record) => record.category === 'points');
    expect(pointsRecord?.playerId).toBe(opponentStar.playerId);
    expect(pointsRecord?.value).toBe(50);
    // The opponent of the featured player is the user's team, never himself.
    expect(pointsRecord?.opponentTeamId).toBe(state.userTeamId);
  });

  test('captured CPU-game highs win over the user-game derivation', () => {
    const state = buildLeague();
    const cpuStar = state.players.find((p) => p.teamId === 'team-02')!;
    state.leagueGameHighs = [
      {
        category: 'points',
        value: 61,
        gameId: 'cpu-game-1',
        playerId: cpuStar.playerId,
        displayName: cpuStar.displayName,
        teamId: cpuStar.teamId,
        opponentTeamId: franchiseIdSchema.parse('team-03'),
        opponentAbbreviation: 'T3',
        phase: 'regular',
        dayOffset: 2,
        slot: 2,
      },
    ];
    const book = buildUniverseSeasonRecordBook(state);
    const pointsRecord = book.leaguePlayerGameHighs?.find((record) => record.category === 'points');
    expect(pointsRecord?.value).toBe(61);
    expect(pointsRecord?.playerId).toBe(cpuStar.playerId);
  });
});

describe('wire sparks', () => {
  test('the featured opponent is never described as losing to his own team', () => {
    const state = buildLeague();
    const opponentStar = state.players.find((p) => p.teamId === 'team-01')!;
    const userPlayer = state.players.find((p) => p.teamId === state.userTeamId)!;
    const benchGhost = state.players.find((p) => p.teamId === state.userTeamId && p.playerId !== userPlayer.playerId)!;
    state.season.games.push({
      gameId: 'wire-game-1',
      phase: 'regular',
      slot: 3,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: 3,
      homeTeamId: opponentStar.teamId,
      awayTeamId: state.userTeamId,
      homePoints: 118,
      awayPoints: 92,
      overtimePeriods: 0,
      boxScore: [boxLine(opponentStar, 48), boxLine(userPlayer, 16), boxLine(benchGhost, 0, 1500)],
    });
    const sparks = projectUniverseStorySparks(state);
    const eruption = sparks.find((spark) => spark.sparkId === 'hot-seat:game:wire-game-1');
    expect(eruption?.summary).toContain('in the win over Team 0');
    expect(eruption?.summary).not.toContain('loss over Team 1');
    // A 25-minute zero is a situational spark grounded in the actual line.
    expect(sparks.some((spark) => spark.facts['comedyHook'] === 'zero-points')).toBe(true);
  });
});

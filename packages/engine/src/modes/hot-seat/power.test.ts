import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  seedSchema,
  type HotSeatGameSummary,
  type HotSeatPlayer,
  type HotSeatState,
  type HotSeatTeam,
} from '@hoop-rush/data-contracts';
import { buildHotSeatPowerBoard } from './power.ts';

function team(teamId: string, conference: 'east' | 'west'): HotSeatTeam {
  return {
    teamId: franchiseIdSchema.parse(teamId),
    displayName: `Team ${teamId}`,
    abbreviation: teamId.slice(0, 3).toUpperCase(),
    conference,
    gmPersonality: 'balanced',
  };
}

function player(teamId: string, index: number, overall: number): HotSeatPlayer {
  return {
    playerId: playerIdSchema.parse(`${teamId}-p${String(index)}`),
    teamId: franchiseIdSchema.parse(teamId),
    displayName: `${teamId} Player ${String(index)}`,
    summaryRatings: { overallRating: overall },
  } as unknown as HotSeatPlayer;
}

function buildState(
  input: {
    readonly completedRegularSlots?: number;
    readonly games?: readonly HotSeatGameSummary[];
  } = {},
): HotSeatState {
  const teams = [
    team('east-a', 'east'),
    team('east-b', 'east'),
    team('east-c', 'east'),
    team('west-a', 'west'),
    team('west-b', 'west'),
    team('west-c', 'west'),
  ];
  const players: HotSeatPlayer[] = [];
  for (const [teamIndex, entry] of teams.entries()) {
    const base = 62 + teamIndex * 4;
    for (let index = 0; index < 8; index += 1) {
      players.push(player(entry.teamId, index, base + index));
    }
  }
  return {
    runId: 'power-test',
    runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
    seasonYear: 2012,
    seasonKey: '2012-13',
    userTeamId: 'east-a',
    teams,
    players,
    phase: 'regular-season',
    season: {
      completedRegularSlots: input.completedRegularSlots ?? 0,
      games: input.games ?? [],
      playerStats: [],
      health: {},
    },
  } as unknown as HotSeatState;
}

function playedGame(
  gameId: string,
  slot: number,
  homeTeamId: string,
  awayTeamId: string,
  homePoints: number,
  awayPoints: number,
): HotSeatGameSummary {
  return {
    gameId,
    phase: 'regular',
    slot,
    round: null,
    seriesId: null,
    gameOrdinal: null,
    dayOffset: slot,
    homeTeamId,
    awayTeamId,
    homePoints,
    awayPoints,
    overtimePeriods: 0,
  } as unknown as HotSeatGameSummary;
}

describe('buildHotSeatPowerBoard', () => {
  test('ranks teams, projects wins, and produces deterministic playoff odds', () => {
    const state = buildState();
    const first = buildHotSeatPowerBoard(state);
    const second = buildHotSeatPowerBoard(state);
    expect(first).toEqual(second);
    expect(first.rows).toHaveLength(6);
    expect(first.rows.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(first.rows.every((row) => row.powerScore >= 0 && row.powerScore <= 100)).toBe(true);
    expect(first.rows[0]?.teamId).toBe('west-c');
    expect(first.remainingGames).toBe((6 * 82) / 2);
    expect(first.regularSeasonComplete).toBe(false);
    for (const conference of ['east', 'west'] as const) {
      const totalOdds = first.odds
        .filter((row) => row.conference === conference)
        .reduce((sum, row) => sum + row.playoffOdds, 0);
      expect(totalOdds).toBeGreaterThan(1.85);
      expect(totalOdds).toBeLessThan(2.15);
    }
    expect(first.odds.every((row) => row.playoffOdds >= 0 && row.playoffOdds <= 1)).toBe(true);
    expect(first.odds.find((row) => row.teamId === 'west-c')?.playoffOdds).toBeGreaterThan(
      first.odds.find((row) => row.teamId === 'east-a')?.playoffOdds ?? 1,
    );
  });

  test('locks playoff odds to final standings when the regular season is complete', () => {
    const games = [
      playedGame('g1', 1, 'east-a', 'east-b', 110, 90),
      playedGame('g2', 2, 'east-a', 'east-c', 108, 95),
      playedGame('g3', 3, 'east-b', 'east-c', 101, 99),
      playedGame('g4', 4, 'west-a', 'west-b', 105, 88),
      playedGame('g5', 5, 'west-b', 'west-c', 104, 100),
    ];
    const board = buildHotSeatPowerBoard(buildState({ completedRegularSlots: 82, games }));
    expect(board.regularSeasonComplete).toBe(true);
    expect(board.remainingGames).toBe(0);
    expect(board.rows.find((row) => row.teamId === 'east-a')?.wins).toBe(2);
    expect(board.rows.every((row) => row.rank >= 1)).toBe(true);
    const odds = new Map(board.odds.map((row) => [row.teamId, row.playoffOdds]));
    expect(odds.get('east-a')).toBe(1);
    expect(odds.get('east-b')).toBe(1);
    expect(odds.get('east-c')).toBe(0);
    expect(odds.get('west-a')).toBe(1);
    expect(odds.get('west-b')).toBe(1);
    expect(odds.get('west-c')).toBe(0);
    expect(board.odds.find((row) => row.teamId === 'east-a')?.projectedWins).toBe(2);
  });
});

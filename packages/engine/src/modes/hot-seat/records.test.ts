import { describe, expect, test } from 'bun:test';
import {
  hotSeatSeasonRecordBookSchema,
  type HotSeatGameBoxScoreLine,
  type HotSeatGameSummary,
  type HotSeatPlayer,
  type HotSeatState,
  type HotSeatTeam,
} from '@hoop-rush/data-contracts';
import { buildHotSeatSeasonRecordBook } from './records.ts';

const TEAMS = [
  { teamId: 'thunder', displayName: 'Oklahoma City Thunder', abbreviation: 'OKC' },
  { teamId: 'lakers', displayName: 'Los Angeles Lakers', abbreviation: 'LAL' },
] as unknown as readonly HotSeatTeam[];

function line(
  overrides: Omit<Partial<HotSeatGameBoxScoreLine>, 'playerId' | 'teamId'> & {
    readonly playerId: string;
    readonly teamId?: string;
  },
): HotSeatGameBoxScoreLine {
  return {
    teamId: 'thunder',
    displayName: overrides.playerId,
    seconds: 1800,
    points: 0,
    rebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    ...overrides,
  } as unknown as HotSeatGameBoxScoreLine;
}

function game(
  overrides: Omit<Partial<HotSeatGameSummary>, 'gameId' | 'homeTeamId' | 'awayTeamId'> & {
    readonly gameId: string;
    readonly homeTeamId?: string;
    readonly awayTeamId?: string;
  },
): HotSeatGameSummary {
  return {
    phase: 'regular',
    slot: 1,
    round: null,
    seriesId: null,
    gameOrdinal: null,
    dayOffset: 1,
    homeTeamId: 'thunder',
    awayTeamId: 'lakers',
    homePoints: 110,
    awayPoints: 100,
    overtimePeriods: 0,
    ...overrides,
  } as unknown as HotSeatGameSummary;
}

function stateWith(games: readonly HotSeatGameSummary[]): HotSeatState {
  return {
    runId: 'run-1',
    userTeamId: 'thunder',
    teams: TEAMS,
    players: [] as readonly HotSeatPlayer[],
    season: {
      completedRegularSlots: 4,
      games,
      playerStats: [],
      health: {},
    },
  } as unknown as HotSeatState;
}

const games: HotSeatGameSummary[] = [
  game({
    gameId: 'g1',
    dayOffset: 1,
    slot: 1,
    homePoints: 110,
    awayPoints: 100,
    largestDeficit: { home: 12, away: 4 },
    boxScore: [
      line({ playerId: 'p1', points: 30, rebounds: 8, assists: 6, steals: 2, blocks: 1, tpm: 4 }),
      line({ playerId: 'p2', teamId: 'lakers', points: 80, rebounds: 30 }),
      line({ playerId: 'l1', teamId: 'lakers', points: 60 }),
      line({ playerId: 'l2', teamId: 'lakers', points: 40 }),
    ],
  }),
  game({
    gameId: 'g2',
    dayOffset: 2,
    slot: 2,
    homeTeamId: 'lakers',
    awayTeamId: 'thunder',
    homePoints: 105,
    awayPoints: 95,
    largestDeficit: { home: 2, away: 8 },
    boxScore: [
      line({ playerId: 'p1', points: 20 }),
      line({ playerId: 'p2', teamId: 'lakers', points: 75 }),
      line({ playerId: 'l1', teamId: 'lakers', points: 105 }),
    ],
  }),
  game({
    gameId: 'g3',
    dayOffset: 3,
    slot: 3,
    homePoints: 120,
    awayPoints: 70,
    largestDeficit: { home: 0, away: 4 },
    boxScore: [
      line({
        playerId: 'p1',
        points: 50,
        rebounds: 15,
        assists: 12,
        steals: 4,
        blocks: 3,
        tpm: 7,
      }),
      line({ playerId: 'p2', teamId: 'lakers', points: 70 }),
      line({ playerId: 'l1', teamId: 'lakers', points: 40 }),
      line({ playerId: 'l2', teamId: 'lakers', points: 30 }),
    ],
  }),
  game({
    gameId: 'g4',
    dayOffset: 4,
    slot: 4,
    phase: 'playoff',
    round: 1,
    seriesId: 'series-1',
    gameOrdinal: 1,
    homePoints: 100,
    awayPoints: 90,
    largestDeficit: { home: 15, away: 0 },
    boxScore: [
      line({ playerId: 'p1', points: 25, rebounds: 5 }),
      line({ playerId: 'p2', teamId: 'lakers', points: 75, rebounds: 10 }),
      line({ playerId: 'l1', teamId: 'lakers', points: 90 }),
    ],
  }),
];

describe('buildHotSeatSeasonRecordBook', () => {
  test('derives franchise game, streak, and player single-game records', () => {
    const book = buildHotSeatSeasonRecordBook(stateWith(games));
    expect(book.biggestComeback).toMatchObject({
      value: 15,
      gameId: 'g4',
      phase: 'playoff',
      userPoints: 100,
      opponentPoints: 90,
    });
    expect(book.largestBlowout).toMatchObject({ value: 50, gameId: 'g3' });
    expect(book.mostPoints).toMatchObject({ value: 120, gameId: 'g3' });
    expect(book.fewestPointsAllowed).toMatchObject({ value: 70, gameId: 'g3' });
    expect(book.highestScoringGame).toMatchObject({ value: 210, gameId: 'g1' });
    expect(book.longestWinStreak).toEqual({ value: 2 });
    expect(book.longestLossStreak).toEqual({ value: 1 });
    const highs = new Map(book.playerGameHighs.map((record) => [record.category, record.value]));
    expect(highs.get('points')).toBe(50);
    expect(highs.get('rebounds')).toBe(15);
    expect(highs.get('assists')).toBe(12);
    expect(highs.get('steals')).toBe(4);
    expect(highs.get('blocks')).toBe(3);
    expect(highs.get('threes')).toBe(7);
    const league = new Map(
      book.leaguePlayerGameHighs?.map((record) => [record.category, record.value]),
    );
    expect(league.get('points')).toBe(105);
    expect(hotSeatSeasonRecordBookSchema.parse(book)).toEqual(book);
  });

  test('omits comeback marks when game deficit data is missing', () => {
    const legacy = games.map((entry) => {
      const copy = structuredClone(entry);
      delete copy.largestDeficit;
      return copy;
    });
    const book = buildHotSeatSeasonRecordBook(stateWith(legacy));
    expect(book.biggestComeback).toBeNull();
    expect(book.largestBlowout).not.toBeNull();
  });
});

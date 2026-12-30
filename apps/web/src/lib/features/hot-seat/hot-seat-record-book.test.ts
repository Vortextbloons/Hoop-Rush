import { describe, expect, test } from 'bun:test';
import type {
  HotSeatGameBoxScoreLine,
  HotSeatGameSummary,
  HotSeatPlayer,
  HotSeatPlayerLeader,
  HotSeatPlayerSeasonStats,
  HotSeatSeasonRecordBook,
  HotSeatState,
  HotSeatTeam,
} from '@hoop-rush/data-contracts';
import { buildHotSeatRecordBookView } from './hot-seat-record-book.ts';

const TEAMS = [
  { teamId: 'thunder', displayName: 'Oklahoma City Thunder', abbreviation: 'OKC' },
  { teamId: 'lakers', displayName: 'Los Angeles Lakers', abbreviation: 'LAL' },
] as unknown as readonly HotSeatTeam[];

function boxLine(overrides: {
  readonly playerId: string;
  readonly teamId?: string;
  readonly displayName?: string;
  readonly points?: number;
  readonly rebounds?: number;
  readonly assists?: number;
  readonly tpm?: number;
}): HotSeatGameBoxScoreLine {
  return {
    playerId: overrides.playerId,
    teamId: overrides.teamId ?? 'thunder',
    displayName: overrides.displayName ?? overrides.playerId,
    seconds: 1800,
    points: overrides.points ?? 0,
    rebounds: overrides.rebounds ?? 0,
    assists: overrides.assists ?? 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fgm: 0,
    fga: 0,
    tpm: overrides.tpm ?? 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  } as unknown as HotSeatGameBoxScoreLine;
}

function game(overrides: {
  readonly gameId: string;
  readonly dayOffset: number;
  readonly slot: number;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly homeTeamId?: string;
  readonly awayTeamId?: string;
  readonly largestDeficit?: { readonly home: number; readonly away: number };
  readonly boxScore?: readonly HotSeatGameBoxScoreLine[];
}): HotSeatGameSummary {
  return {
    phase: 'regular',
    round: null,
    seriesId: null,
    gameOrdinal: null,
    overtimePeriods: 0,
    homeTeamId: overrides.homeTeamId ?? 'thunder',
    awayTeamId: overrides.awayTeamId ?? 'lakers',
    ...overrides,
  } as unknown as HotSeatGameSummary;
}

function statLine(overrides: {
  readonly playerId: string;
  readonly teamId?: string;
  readonly gamesPlayed?: number;
  readonly points?: number;
  readonly rebounds?: number;
  readonly assists?: number;
}): HotSeatPlayerSeasonStats {
  const games = overrides.gamesPlayed ?? 2;
  return {
    playerId: overrides.playerId,
    teamId: overrides.teamId ?? 'thunder',
    gamesPlayed: games,
    starts: games,
    seconds: games * 30 * 60,
    points: overrides.points ?? 0,
    rebounds: overrides.rebounds ?? 0,
    offRebounds: 0,
    assists: overrides.assists ?? 0,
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
  } as unknown as HotSeatPlayerSeasonStats;
}

const ARCHIVE_BOOK: HotSeatSeasonRecordBook = {
  biggestComeback: {
    value: 10,
    gameId: 'old-1',
    opponentTeamId: 'lakers' as never,
    opponentAbbreviation: 'LAL',
    userPoints: 104,
    opponentPoints: 100,
    isHome: true,
    overtimePeriods: 0,
    phase: 'regular',
    dayOffset: 1,
    slot: 1,
  },
  largestBlowout: null,
  mostPoints: {
    value: 125,
    gameId: 'old-2',
    opponentTeamId: 'lakers' as never,
    opponentAbbreviation: 'LAL',
    userPoints: 125,
    opponentPoints: 90,
    isHome: true,
    overtimePeriods: 0,
    phase: 'regular',
    dayOffset: 2,
    slot: 2,
  },
  fewestPointsAllowed: null,
  highestScoringGame: null,
  longestWinStreak: { value: 4 },
  longestLossStreak: null,
  playerGameHighs: [],
  leaguePlayerGameHighs: [
    {
      category: 'points',
      value: 41,
      gameId: 'old-2',
      playerId: 'old-star' as never,
      displayName: 'Old Star',
      teamId: 'thunder' as never,
      opponentTeamId: 'lakers' as never,
      opponentAbbreviation: 'LAL',
      phase: 'regular',
      dayOffset: 2,
      slot: 2,
    },
  ],
};

const ARCHIVE_LEADERS: readonly HotSeatPlayerLeader[] = [
  {
    category: 'points',
    playerId: 'old-star' as never,
    displayName: 'Old Star',
    teamId: 'thunder' as never,
    teamName: 'Oklahoma City Thunder',
    value: 32.1,
    displayValue: '32.1',
  },
];

function buildState(): HotSeatState {
  const players = [
    { playerId: 'p1', displayName: 'Kevin Durant', teamId: 'thunder' },
    { playerId: 'p2', displayName: 'Russell Westbrook', teamId: 'thunder' },
  ] as unknown as readonly HotSeatPlayer[];
  return {
    runId: 'run-1',
    userTeamId: 'thunder',
    teams: TEAMS,
    players,
    seasonKey: '2013-14',
    seasonYear: 2013,
    history: [
      {
        seasonKey: '2012-13',
        records: ARCHIVE_BOOK,
        leaders: ARCHIVE_LEADERS,
      },
    ],
    season: {
      games: [
        game({
          gameId: 'cur-1',
          dayOffset: 1,
          slot: 1,
          homePoints: 118,
          awayPoints: 100,
          largestDeficit: { home: 14, away: 0 },
          boxScore: [
            boxLine({
              playerId: 'p1',
              displayName: 'Kevin Durant',
              points: 45,
              rebounds: 10,
              tpm: 5,
            }),
            boxLine({
              playerId: 'l1',
              teamId: 'lakers',
              displayName: 'Kobe Bryant',
              points: 52,
            }),
          ],
        }),
      ],
      playerStats: [
        statLine({ playerId: 'p1', gamesPlayed: 2, points: 60, rebounds: 14, assists: 10 }),
        statLine({ playerId: 'p2', gamesPlayed: 2, points: 40, rebounds: 8, assists: 20 }),
      ],
      regularPlayerStats: undefined,
      priorRegularStats: undefined,
    },
  } as unknown as HotSeatState;
}

describe('buildHotSeatRecordBookView', () => {
  test('merges archived season records with the live season', () => {
    const view = buildHotSeatRecordBookView(buildState());
    expect(view.archivedSeasons).toBe(1);
    expect(view.hasHistoricalRecords).toBe(true);
    expect(view.hasCurrentSeason).toBe(true);
    expect(view.franchiseGames.biggestComeback).toMatchObject({
      value: 14,
      seasonKey: '2013-14',
      game: { gameId: 'cur-1' },
    });
    expect(view.franchiseGames.mostPoints).toMatchObject({
      value: 125,
      seasonKey: '2012-13',
    });
    expect(view.franchiseStreaks.longestWinStreak).toEqual({
      value: 4,
      seasonKey: '2012-13',
    });
    expect(view.franchisePlayerGameHighs.points).toMatchObject({
      value: 45,
      seasonKey: '2013-14',
      record: { displayName: 'Kevin Durant' },
    });
    expect(view.leagueGameHighs.points.map((entry) => entry.value)).toEqual([52, 45, 41]);
    expect(view.leagueGameHighs.points[0]?.seasonKey).toBe('2013-14');
    expect(view.seasonLeaders.points.map((entry) => entry.displayName)).toEqual([
      'Old Star',
      'Kevin Durant',
      'Russell Westbrook',
    ]);
    expect(view.seasonLeaders.points[1]?.isCurrent).toBe(true);
  });

  test('marks an archived current season as historical and avoids duplicating live stats', () => {
    const base = buildState();
    const state = {
      ...base,
      history: [
        ...base.history,
        { seasonKey: stateSeasonKey(base), records: ARCHIVE_BOOK, leaders: ARCHIVE_LEADERS },
      ],
    } as unknown as HotSeatState;
    const view = buildHotSeatRecordBookView(state);
    expect(view.hasCurrentSeason).toBe(false);
    expect(view.seasonLeaders.points).toHaveLength(2);
  });
});

function stateSeasonKey(state: HotSeatState): string {
  return state.seasonKey;
}

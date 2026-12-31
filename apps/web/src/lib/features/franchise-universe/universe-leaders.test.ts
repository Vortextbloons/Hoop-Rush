import { describe, expect, test } from 'bun:test';
import type {
  HotSeatGameBoxScoreLine,
  HotSeatGameSummary,
  HotSeatPlayer,
  HotSeatPlayerLeader,
  HotSeatPlayerSeasonStats,
  HotSeatState,
  HotSeatTeam,
} from '@hoop-rush/data-contracts';
import {
  archiveLeaderGroups,
  buildLeaderBoard,
  categoriesForScope,
  resolveLeaderCategory,
} from './hot-seat-leaders.ts';

const TEAMS = [
  {
    teamId: 'thunder',
    displayName: 'Oklahoma City Thunder',
    abbreviation: 'OKC',
    conference: 'west',
    gmPersonality: 'balanced',
  },
  {
    teamId: 'lakers',
    displayName: 'Los Angeles Lakers',
    abbreviation: 'LAL',
    conference: 'west',
    gmPersonality: 'balanced',
  },
] as unknown as readonly HotSeatTeam[];

function player(playerId: string, teamId: string, displayName = playerId): HotSeatPlayer {
  return {
    playerId,
    teamId,
    displayName,
    positions: { primary: 'SF', secondary: [], playable: ['SF'] },
  } as unknown as HotSeatPlayer;
}

type StatLineInput = Omit<Partial<HotSeatPlayerSeasonStats>, 'playerId' | 'teamId'> & {
  readonly playerId: string;
  readonly teamId?: string;
};

function statLine(overrides: StatLineInput): HotSeatPlayerSeasonStats {
  return {
    teamId: 'thunder',
    gamesPlayed: 82,
    starts: 82,
    seconds: 82 * 30 * 60,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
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
    ...overrides,
  } as unknown as HotSeatPlayerSeasonStats;
}

function makeState(input: {
  readonly players: readonly HotSeatPlayer[];
  readonly stats: readonly HotSeatPlayerSeasonStats[];
  readonly games?: readonly HotSeatGameSummary[];
  readonly userTeamId?: string;
  readonly seasonYear?: number;
  readonly priorRegularStats?: readonly HotSeatPlayerSeasonStats[];
  readonly history?: readonly unknown[];
}): HotSeatState {
  return {
    userTeamId: input.userTeamId ?? 'thunder',
    teams: TEAMS,
    players: input.players,
    seasonKey: '2025-26',
    seasonYear: input.seasonYear ?? 2026,
    history: input.history ?? [],
    season: {
      completedRegularSlots: 82,
      games: input.games ?? [],
      playerStats: input.stats,
      priorRegularStats: input.priorRegularStats,
      health: {},
    },
  } as unknown as HotSeatState;
}

type BoxLineInput = Omit<
  Partial<HotSeatGameBoxScoreLine>,
  'playerId' | 'teamId' | 'displayName'
> & {
  readonly playerId: string;
  readonly teamId?: string;
  readonly displayName?: string;
};

function boxLine(overrides: BoxLineInput): HotSeatGameBoxScoreLine {
  return {
    teamId: 'thunder',
    displayName: overrides.playerId,
    seconds: 35 * 60,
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

type GameSummaryInput = Omit<
  Partial<HotSeatGameSummary>,
  'gameId' | 'homeTeamId' | 'awayTeamId' | 'seriesId'
> & {
  readonly gameId: string;
  readonly homeTeamId?: string;
  readonly awayTeamId?: string;
  readonly seriesId?: string | null;
};

function gameSummary(overrides: GameSummaryInput): HotSeatGameSummary {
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

function emptyOmittedPairs() {
  return {
    pairs: 0,
    homePossessions: 0,
    awayPossessions: 0,
    homePoints: 0,
    awayPoints: 0,
    homeFga: 0,
    awayFga: 0,
    homeFta: 0,
    awayFta: 0,
    homeTurnovers: 0,
    awayTurnovers: 0,
    homeAssists: 0,
    awayAssists: 0,
  };
}

describe('buildLeaderBoard player leaders', () => {
  const players = [
    player('p1', 'thunder', 'Kevin Durant'),
    player('p2', 'lakers', 'Kobe Bryant'),
    player('p3', 'thunder', 'Bench Heater'),
  ];

  test('ranks per-game scoring with a games-played qualifier and respects totals mode', () => {
    const state = makeState({
      players,
      stats: [
        statLine({ playerId: 'p1', points: 2460 }),
        statLine({ playerId: 'p2', teamId: 'lakers', points: 2296 }),
        statLine({ playerId: 'p3', gamesPlayed: 10, points: 400 }),
      ],
    });

    const perGame = buildLeaderBoard(state, 'players', 'points', 'per-game');
    expect(perGame.entries.map((entry) => entry.primaryId)).toEqual(['p1', 'p2']);
    expect(perGame.entries[0]?.displayValue).toBe('30.0');
    expect(perGame.entries[0]?.detail).toBe('OKC · 82 GP');
    expect(perGame.userBest?.rank).toBe(1);
    expect(perGame.note).toBe('2 qualified players · min 45 GP');
    expect(perGame.entries[0]?.barPercent).toBe(100);
    expect(perGame.entries[1]?.barPercent).toBeCloseTo(93.33, 1);

    const totals = buildLeaderBoard(state, 'players', 'points', 'totals');
    expect(totals.entries[0]?.displayValue).toBe('2460');
    expect(totals.entries[1]?.displayValue).toBe('2296');
  });

  test('percentage leaders require both games played and minimum attempts', () => {
    const state = makeState({
      players,
      stats: [
        statLine({ playerId: 'p1', fgm: 250, fga: 500 }),
        statLine({ playerId: 'p2', teamId: 'lakers', fgm: 55, fga: 100 }),
        statLine({ playerId: 'p3', gamesPlayed: 20, fgm: 90, fga: 150 }),
      ],
    });

    const board = buildLeaderBoard(state, 'players', 'fgPct', 'totals');
    expect(board.mode).toBe('per-game');
    expect(board.entries.map((entry) => entry.primaryId)).toEqual(['p1']);
    expect(board.entries[0]?.displayValue).toBe('50.0%');
    expect(board.note).toBe('1 qualified player · min 45 GP · min 123 FGA');

    const early = makeState({
      players,
      stats: [statLine({ playerId: 'p1', gamesPlayed: 1, fgm: 2, fga: 5 })],
    });
    const empty = buildLeaderBoard(early, 'players', 'fgPct', 'per-game');
    expect(empty.entries).toEqual([]);
    expect(empty.emptyMessage).toContain('1 game played and 10 FGA');
  });

  test('efficiency combines counting stats with missed shots and turnovers', () => {
    const state = makeState({
      players: [player('p1', 'thunder', 'Efficient Big')],
      stats: [
        statLine({
          playerId: 'p1',
          points: 2000,
          rebounds: 500,
          assists: 400,
          steals: 100,
          blocks: 50,
          fgm: 700,
          fga: 1500,
          ftm: 400,
          fta: 500,
          turnovers: 200,
        }),
      ],
    });
    const board = buildLeaderBoard(state, 'players', 'efficiency', 'per-game');
    expect(board.entries[0]?.displayValue).toBe('23.8');
  });
});

describe('buildLeaderBoard team rankings', () => {
  const players = [player('p1', 'thunder'), player('p2', 'lakers')];
  const stats = [
    statLine({ playerId: 'p1', turnovers: 20 }),
    statLine({ playerId: 'p2', teamId: 'lakers', turnovers: 30 }),
  ];
  const games = [
    gameSummary({ gameId: 'g1', homePoints: 120, awayPoints: 100 }),
    gameSummary({
      gameId: 'g2',
      homeTeamId: 'lakers',
      awayTeamId: 'thunder',
      homePoints: 110,
      awayPoints: 105,
    }),
  ];

  test('ranks team points from game results and supports totals', () => {
    const state = makeState({ players, stats, games });
    const perGame = buildLeaderBoard(state, 'teams', 'points', 'per-game');
    expect(perGame.entries.map((entry) => entry.teamId)).toEqual(['thunder', 'lakers']);
    expect(perGame.entries[0]?.displayValue).toBe('112.5');
    expect(perGame.entries[0]?.detail).toBe('West · 2 GP');
    expect(perGame.userBest?.rank).toBe(1);

    const totals = buildLeaderBoard(state, 'teams', 'points', 'totals');
    expect(totals.entries[0]?.displayValue).toBe('225');
  });

  test('lower-is-better categories sort ascending', () => {
    const state = makeState({ players, stats, games });
    const turnovers = buildLeaderBoard(state, 'teams', 'turnovers', 'per-game');
    expect(turnovers.entries.map((entry) => entry.teamId)).toEqual(['thunder', 'lakers']);
    expect(turnovers.note).toContain('lower is better');

    const pointsAllowed = buildLeaderBoard(state, 'teams', 'oppPoints', 'per-game');
    expect(pointsAllowed.entries[0]?.teamId).toBe('thunder');
    expect(pointsAllowed.entries[0]?.displayValue).toBe('105.0');
  });

  test('returns an empty state before any games are played', () => {
    const board = buildLeaderBoard(
      makeState({ players, stats: [] }),
      'teams',
      'points',
      'per-game',
    );
    expect(board.entries).toEqual([]);
    expect(board.emptyMessage).toBe('Sim regular-season games to populate team rankings.');
  });
});

describe('buildLeaderBoard game highs', () => {
  const players = [player('p1', 'thunder', 'Kevin Durant'), player('p2', 'lakers', 'Kobe Bryant')];
  const games: HotSeatGameSummary[] = [
    gameSummary({
      gameId: 'g1',
      homePoints: 118,
      awayPoints: 110,
      overtimePeriods: 1,
      boxScore: [
        boxLine({ playerId: 'p1', displayName: 'Kevin Durant', points: 45, rebounds: 8, tpm: 4 }),
        boxLine({
          playerId: 'p2',
          displayName: 'Kobe Bryant',
          teamId: 'lakers',
          points: 30,
          rebounds: 5,
        }),
      ],
    }),
    gameSummary({
      gameId: 'g2',
      phase: 'playoff',
      slot: 83,
      round: 1,
      seriesId: 'series-1',
      gameOrdinal: 2,
      dayOffset: 3,
      homeTeamId: 'lakers',
      awayTeamId: 'thunder',
      homePoints: 100,
      awayPoints: 99,
      boxScore: [
        boxLine({
          playerId: 'p1',
          displayName: 'Kevin Durant',
          teamId: 'thunder',
          points: 35,
          rebounds: 12,
        }),
      ],
    }),
  ];

  test('ranks single-game scoring with game context', () => {
    const state = makeState({ players, stats: [], games });
    const board = buildLeaderBoard(state, 'games', 'points', 'per-game');
    expect(board.entries).toHaveLength(3);
    expect(board.entries[0]?.primaryId).toBe('p1');
    expect(board.entries[0]?.displayValue).toBe('45');
    expect(board.entries[0]?.detail).toBe('vs LAL · W 118–110 · OT · Regular season');
    expect(board.entries[1]?.detail).toBe('@ LAL · L 99–100 · Playoffs R1 G2');
    expect(board.note).toBe('2 recorded games · single-game box scores');
    expect(board.userBest?.rank).toBe(1);
  });

  test('rebounds use the same recorded box scores and missing box scores explain the gap', () => {
    const state = makeState({ players, stats: [], games });
    const rebounds = buildLeaderBoard(state, 'games', 'rebounds', 'totals');
    expect(rebounds.mode).toBe('per-game');
    expect(rebounds.entries[0]?.primaryId).toBe('p1');
    expect(rebounds.entries[0]?.displayValue).toBe('12');

    const noBoxes = makeState({
      players,
      stats: [],
      games: [gameSummary({ gameId: 'g3' })],
    });
    const empty = buildLeaderBoard(noBoxes, 'games', 'points', 'per-game');
    expect(empty.entries).toEqual([]);
    expect(empty.emptyMessage).toContain('single game');
  });
});

describe('buildLeaderBoard player impact', () => {
  test('ranks players by shared impact index and reports lineup coverage', () => {
    const players = [
      ...Array.from({ length: 5 }, (_, index) => player(`t${String(index + 1)}`, 'thunder')),
      ...Array.from({ length: 5 }, (_, index) => player(`l${String(index + 1)}`, 'lakers')),
    ];
    const stats = players.map((entry) =>
      statLine({
        playerId: entry.playerId,
        teamId: entry.teamId,
        points: 150,
        rebounds: 50,
        offRebounds: 10,
        assists: 40,
        steals: 12,
        blocks: 6,
        turnovers: 15,
        fgm: 55,
        fga: 120,
        tpm: 15,
        tpa: 40,
        ftm: 25,
        fta: 32,
      }),
    );
    const state = makeState({
      players,
      stats,
      games: [
        {
          gameId: 'impact-1',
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
          lineups: {
            side: 'home',
            omittedPairs: emptyOmittedPairs(),
            pairs: [
              {
                homePlayerIds: ['t1', 't2', 't3', 't4', 't5'],
                awayPlayerIds: ['l1', 'l2', 'l3', 'l4', 'l5'],
                homePossessions: 100,
                awayPossessions: 100,
                homePoints: 110,
                awayPoints: 100,
                homeFga: 88,
                awayFga: 86,
                homeFta: 22,
                awayFta: 18,
                homeTurnovers: 12,
                awayTurnovers: 14,
                homeAssists: 25,
                awayAssists: 20,
              },
            ],
          },
        } as unknown as HotSeatGameSummary,
      ],
    });

    const board = buildLeaderBoard(state, 'players', 'impact', 'totals');
    expect(board.mode).toBe('per-game');
    expect(board.totalCount).toBe(10);
    expect(board.entries).toHaveLength(10);
    expect(board.entries[0]?.displayValue).toMatch(/^[+−]?\d+\.\d$/);
    expect(board.entries[0]?.detail).toContain('provisional');
    expect(board.note).toBe('1 of 1 games with lineup facts · provisional sample');
    expect(board.userBest).not.toBeNull();

    const empty = buildLeaderBoard(
      makeState({ players, stats: [] }),
      'players',
      'impact',
      'per-game',
    );
    expect(empty.entries).toEqual([]);
    expect(empty.emptyMessage).toContain('lineup facts');
  });
});

describe('class and record scopes', () => {
  test('ranks rookie ladder and sophomore leap boards', () => {
    const rookie = {
      ...player('r1', 'thunder', 'Rookie Star'),
      isRookie: true,
      draftYear: 2026,
      age: 19,
    } as unknown as HotSeatPlayer;
    const sophomore = {
      ...player('s1', 'lakers', 'Sophomore Star'),
      isRookie: false,
      draftYear: 2025,
      age: 21,
    } as unknown as HotSeatPlayer;
    const state = makeState({
      players: [rookie, sophomore],
      stats: [
        statLine({ playerId: 'r1', points: 800, rebounds: 240, assists: 160 }),
        statLine({ playerId: 's1', teamId: 'lakers', points: 1600, rebounds: 400, assists: 300 }),
      ],
      seasonYear: 2026,
      priorRegularStats: [
        statLine({ playerId: 's1', teamId: 'lakers', points: 1200, rebounds: 350, assists: 250 }),
      ],
    });

    const rookies = buildLeaderBoard(state, 'rookies', 'ladder', 'per-game');
    expect(rookies.scope).toBe('rookies');
    expect(rookies.entries).toHaveLength(1);
    expect(rookies.entries[0]?.displayName).toBe('Rookie Star');
    expect(rookies.entries[0]?.displayValue).toMatch(/^\d+\.\d$/);
    expect(rookies.note).toContain('rookies');

    const sophomores = buildLeaderBoard(state, 'sophomores', 'leap', 'per-game');
    expect(sophomores.scope).toBe('sophomores');
    expect(sophomores.entries).toHaveLength(1);
    expect(sophomores.entries[0]?.displayName).toBe('Sophomore Star');
    expect(sophomores.entries[0]?.displayValue).toMatch(/^[+−]?\d+\.\d$/);
    expect(sophomores.note).toContain('EFF/G change');
  });

  test('builds record-book leaderboards from archived season leaders', () => {
    const state = makeState({
      players: [player('p1', 'thunder', 'Kevin Durant')],
      stats: [statLine({ playerId: 'p1', points: 2000 })],
      history: [
        {
          seasonKey: '2012-13',
          leaders: [
            {
              category: 'points',
              playerId: 'old-star',
              displayName: 'Old Star',
              teamId: 'thunder',
              teamName: 'Oklahoma City Thunder',
              value: 32.1,
              displayValue: '32.1',
            },
          ],
        },
      ],
    });
    const board = buildLeaderBoard(state, 'records', 'seasonPoints', 'per-game');
    expect(board.scope).toBe('records');
    expect(board.entries.map((entry) => entry.displayName)).toEqual(['Old Star', 'Kevin Durant']);
    expect(board.entries[0]?.displayValue).toBe('32.1');
    expect(board.note).toContain('archived season');
  });
});

describe('leader helpers', () => {
  test('falls back to a category that exists for the scope', () => {
    expect(categoriesForScope('games')).toEqual([
      'points',
      'rebounds',
      'assists',
      'steals',
      'blocks',
      'threes',
    ]);
    expect(categoriesForScope('players')).toContain('impact');
    expect(categoriesForScope('rookies')[0]).toBe('ladder');
    expect(categoriesForScope('sophomores')[0]).toBe('leap');
    expect(categoriesForScope('records')).toContain('gamePoints');
    expect(resolveLeaderCategory('players', 'oppPoints')).toBe('points');
    expect(resolveLeaderCategory('games', 'fgPct')).toBe('points');
    expect(resolveLeaderCategory('teams', 'oppPoints')).toBe('oppPoints');
  });

  test('groups archived season leaders in points/rebounds/assists order', () => {
    const leaders = [
      {
        category: 'assists',
        playerId: 'a1',
        displayName: 'Assist One',
        teamId: 'thunder',
        teamName: 'Thunder',
        value: 9.1,
        displayValue: '9.1',
      },
      {
        category: 'points',
        playerId: 'p2',
        displayName: 'Scorer Two',
        teamId: 'lakers',
        teamName: 'Lakers',
        value: 25.0,
        displayValue: '25.0',
      },
      {
        category: 'points',
        playerId: 'p1',
        displayName: 'Scorer One',
        teamId: 'thunder',
        teamName: 'Thunder',
        value: 31.2,
        displayValue: '31.2',
      },
    ] as unknown as HotSeatPlayerLeader[];
    const groups = archiveLeaderGroups(leaders);
    expect(groups.map((group) => group.category)).toEqual(['points', 'assists']);
    expect(groups[0]?.unit).toBe('PPG');
    expect(groups[0]?.leaders[0]?.displayName).toBe('Scorer One');
    expect(groups[1]?.unit).toBe('APG');
  });
});

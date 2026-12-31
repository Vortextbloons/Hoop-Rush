import { describe, expect, test } from 'bun:test';
import type {
  HotSeatGameBoxScoreLine,
  HotSeatGameSummary,
  HotSeatPlayer,
  HotSeatPlayerSeasonStats,
  HotSeatState,
  HotSeatTeam,
} from '@hoop-rush/data-contracts';
import {
  buildHotSeatPlayerProduction,
  buildHotSeatTeamStats,
  hotSeatProductionDefaultSort,
  hotSeatProductionSortModeOf,
  hotSeatProductionSortPresets,
} from './universe-team-stats.ts';

const TEAMS = [
  {
    teamId: 'thunder',
    displayName: 'Oklahoma City Thunder',
    abbreviation: 'OKC',
    conference: 'west',
  },
  {
    teamId: 'lakers',
    displayName: 'Los Angeles Lakers',
    abbreviation: 'LAL',
    conference: 'west',
  },
] as unknown as readonly HotSeatTeam[];

type StatLineInput = Omit<Partial<HotSeatPlayerSeasonStats>, 'playerId' | 'teamId'> & {
  readonly playerId: string;
  readonly teamId?: string;
};

function statLine(overrides: StatLineInput): HotSeatPlayerSeasonStats {
  return {
    teamId: 'thunder',
    gamesPlayed: 2,
    starts: 2,
    seconds: 0,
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
    seconds: 600,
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

type GameInput = Omit<
  Partial<HotSeatGameSummary>,
  'gameId' | 'homeTeamId' | 'awayTeamId' | 'seriesId'
> & {
  readonly gameId: string;
  readonly homeTeamId?: string;
  readonly awayTeamId?: string;
  readonly seriesId?: string | null;
};

function game(overrides: GameInput): HotSeatGameSummary {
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

function stateWith(input: {
  readonly stats: readonly HotSeatPlayerSeasonStats[];
  readonly games: readonly HotSeatGameSummary[];
}): HotSeatState {
  return {
    userTeamId: 'thunder',
    teams: TEAMS,
    players: [],
    season: {
      completedRegularSlots: 82,
      games: input.games,
      playerStats: input.stats,
      health: {},
    },
  } as unknown as HotSeatState;
}

describe('buildHotSeatTeamStats', () => {
  const teamStats = statLine({
    playerId: 'p1',
    seconds: 2 * 5 * 48 * 60,
    points: 215,
    rebounds: 90,
    offRebounds: 20,
    assists: 50,
    steals: 14,
    blocks: 8,
    turnovers: 24,
    fgm: 78,
    fga: 170,
    tpm: 19,
    tpa: 50,
    ftm: 40,
    fta: 50,
  });
  const opponentStats = statLine({
    playerId: 'p2',
    teamId: 'lakers',
    seconds: 2 * 5 * 48 * 60,
    points: 200,
    rebounds: 80,
    fgm: 70,
    fga: 160,
    tpm: 18,
    tpa: 45,
    ftm: 42,
    fta: 48,
    turnovers: 20,
  });
  const games: HotSeatGameSummary[] = [
    game({
      gameId: 'g1',
      homePoints: 110,
      awayPoints: 100,
      boxScore: [
        boxLine({ playerId: 'p1', teamId: 'thunder' }),
        boxLine({
          playerId: 'p2',
          teamId: 'lakers',
          fga: 80,
          fta: 22,
          turnovers: 10,
          rebounds: 40,
        }),
      ],
    }),
    game({
      gameId: 'g2',
      slot: 2,
      homeTeamId: 'lakers',
      awayTeamId: 'thunder',
      homePoints: 100,
      awayPoints: 105,
      boxScore: [
        boxLine({ playerId: 'p1', teamId: 'thunder' }),
        boxLine({
          playerId: 'p2',
          teamId: 'lakers',
          fga: 80,
          fta: 23,
          turnovers: 10,
          rebounds: 40,
        }),
      ],
    }),
  ];

  test('builds team records, regular-season averages, and advanced rates', () => {
    const summary = buildHotSeatTeamStats(stateWith({ stats: [teamStats, opponentStats], games }));
    expect(summary.gamesPlayed).toBe(2);
    expect(summary.wins).toBe(2);
    expect(summary.losses).toBe(0);

    const traditional = new Map(summary.traditional.map((line) => [line.key, line]));
    expect(traditional.get('points')?.value).toBe('107.5');
    expect(traditional.get('points-allowed')?.value).toBe('100.0');
    expect(traditional.get('point-differential')?.value).toBe('+7.5');
    expect(traditional.get('rebounds')?.value).toBe('45.0');
    expect(traditional.get('assists')?.value).toBe('25.0');
    expect(traditional.get('steals')?.value).toBe('7.0');
    expect(traditional.get('blocks')?.value).toBe('4.0');
    expect(traditional.get('turnovers')?.value).toBe('12.0');
    expect(traditional.get('threes')?.value).toBe('9.5');
    expect(traditional.get('field-goal-pct')?.value).toBe('45.9%');
    expect(traditional.get('three-point-pct')?.value).toBe('38.0%');
    expect(traditional.get('free-throw-pct')?.value).toBe('80.0%');

    const advanced = new Map(summary.advanced.map((line) => [line.key, line]));
    expect(advanced.get('offensive-rating')?.value).toBe('99.5');
    expect(advanced.get('defensive-rating')?.value).toBe('100.1');
    expect(advanced.get('net-rating')?.value).toBe('−0.6');
    expect(advanced.get('pace')?.value).toBe('104.0');
    expect(advanced.get('true-shooting')?.value).toBe('56.0%');
    expect(advanced.get('effective-field-goal')?.value).toBe('51.5%');
    expect(advanced.get('assist-turnover')?.value).toBe('2.08');
    expect(advanced.get('turnover-rate')?.value).toBe('11.1%');
    expect(advanced.get('rebound-share')?.value).toBe('52.9%');
    expect(advanced.get('three-point-rate')?.value).toBe('29.4%');
    expect(advanced.get('free-throw-rate')?.value).toBe('29.4%');
    expect(advanced.get('offensive-rebounds')?.value).toBe('10.0');
  });

  test('returns dashes before any games are played', () => {
    const summary = buildHotSeatTeamStats(stateWith({ stats: [], games: [] }));
    expect(summary.gamesPlayed).toBe(0);
    expect(summary.traditional.every((line) => line.value === '—')).toBe(true);
    expect(summary.advanced.every((line) => line.value === '—')).toBe(true);
  });
});

describe('buildHotSeatPlayerProduction', () => {
  function productionPlayer(playerId: string, overallRating: number): HotSeatPlayer {
    return {
      playerId,
      displayName: playerId,
      summaryRatings: { overallRating },
    } as unknown as HotSeatPlayer;
  }

  test('orders by points per game, then minutes, with unused players last', () => {
    const players = [
      productionPlayer('bench-star', 92),
      productionPlayer('scorer-b', 80),
      productionPlayer('scorer-a', 85),
      productionPlayer('scorer-c', 88),
    ];
    const lines = [
      statLine({
        playerId: 'scorer-a',
        gamesPlayed: 2,
        seconds: 60 * 30 * 2,
        points: 44,
        fga: 36,
        fta: 10,
      }),
      statLine({ playerId: 'scorer-b', gamesPlayed: 2, seconds: 60 * 36 * 2, points: 24 }),
      statLine({ playerId: 'scorer-c', gamesPlayed: 2, seconds: 60 * 20 * 2, points: 24 }),
    ];

    const rows = buildHotSeatPlayerProduction(players, lines);

    expect(rows.map((row) => String(row.player.playerId))).toEqual([
      'scorer-a',
      'scorer-b',
      'scorer-c',
      'bench-star',
    ]);
    expect(rows[0]?.line?.pointsPerGame).toBe(22);
    expect(rows[0]?.line?.minutesPerGame).toBe(30);
    // True shooting: 44 pts on 36 FGA + 10 FTA → 44 / (2 × (36 + 0.44 × 10)).
    expect(rows[0]?.tsPct).toBeCloseTo(44 / (2 * (36 + 0.44 * 10)));
    expect(rows.at(-1)?.line).toBeNull();
    expect(rows.at(-1)?.tsPct).toBeNull();
  });

  test('falls back to overall rating when nobody has played', () => {
    const players = [productionPlayer('p-low', 70), productionPlayer('p-high', 90)];

    const rows = buildHotSeatPlayerProduction(players, []);

    expect(rows.map((row) => String(row.player.playerId))).toEqual(['p-high', 'p-low']);
    expect(rows.every((row) => row.line === null)).toBe(true);
  });
});

describe('hot-seat production sort presets', () => {
  test('defaults to scoring-first with presets for the headline sorts', () => {
    expect(hotSeatProductionDefaultSort).toEqual({ key: 'pts', dir: 'desc' });
    expect(hotSeatProductionSortPresets.map((preset) => preset.mode)).toEqual([
      'scoring',
      'minutes',
      'rating',
      'salary',
    ]);
    expect(hotSeatProductionSortPresets.map((preset) => preset.key)).toEqual([
      'pts',
      'min',
      'ovr',
      'salary',
    ]);
  });

  test('only a descending preset sort presses its preset', () => {
    expect(hotSeatProductionSortModeOf({ key: 'pts', dir: 'desc' })).toBe('scoring');
    expect(hotSeatProductionSortModeOf({ key: 'salary', dir: 'desc' })).toBe('salary');
    // Ascending (header toggle) and non-preset columns leave presets unpressed.
    expect(hotSeatProductionSortModeOf({ key: 'pts', dir: 'asc' })).toBe('');
    expect(hotSeatProductionSortModeOf({ key: 'reb', dir: 'desc' })).toBe('');
  });
});

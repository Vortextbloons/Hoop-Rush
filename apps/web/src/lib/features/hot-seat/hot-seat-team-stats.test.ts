import { describe, expect, test } from 'bun:test';
import type {
  HotSeatGameBoxScoreLine,
  HotSeatGameSummary,
  HotSeatPlayerSeasonStats,
  HotSeatState,
  HotSeatTeam,
} from '@hoop-rush/data-contracts';
import { buildHotSeatTeamStats } from './hot-seat-team-stats.ts';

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

function statLine(
  overrides: Partial<HotSeatPlayerSeasonStats> & { readonly playerId: string },
): HotSeatPlayerSeasonStats {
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

function boxLine(
  overrides: Partial<HotSeatGameBoxScoreLine> & { readonly playerId: string },
): HotSeatGameBoxScoreLine {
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

function game(
  overrides: Partial<HotSeatGameSummary> & { readonly gameId: string },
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
        boxLine({ playerId: 'p2', teamId: 'lakers', fga: 80, fta: 22, turnovers: 10, rebounds: 40 }),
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
        boxLine({ playerId: 'p2', teamId: 'lakers', fga: 80, fta: 23, turnovers: 10, rebounds: 40 }),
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

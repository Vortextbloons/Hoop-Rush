import { describe, expect, test } from 'bun:test';
import type {
  HotSeatDevelopmentStats,
  HotSeatPlayer,
  HotSeatPlayerSeasonStats,
} from '@hoop-rush/data-contracts';
import {
  playerProfileDevelopmentOf,
  playerProfileRatingGroupsOf,
  type PlayerProfileDevelopment,
} from './universe-player-profile.ts';
import { playerProfileCareerChartsOf } from './universe-profile-charts.ts';
import {
  playerProfileDemandStageLine,
  playerProfileDetailChartOf,
  playerProfileMentorNameOf,
  playerProfileOverviewTilesOf,
  playerProfilePatienceTone,
  playerProfilePriorSeasonStatsOf,
  playerProfileRatingColumnsOf,
  playerProfileSeriesTrendOf,
  playerProfileSignedDeltaText,
  playerProfileTrendTone,
} from './universe-player-profile-presenter.ts';

function player(overrides: Record<string, unknown> = {}): HotSeatPlayer {
  return {
    playerId: 'p1',
    teamId: 'spurs',
    displayName: 'Test Player',
    age: 24,
    heightInches: 79,
    weightLbs: 210,
    summaryRatings: { overallRating: 88, offenseRating: 90, defenseRating: 72 },
    detailedRatings: {
      insideScoring: 70,
      closeShot: 70,
      midrange: 70,
      threePoint: 70,
      freeThrow: 70,
      ballHandling: 70,
      passing: 70,
      offensiveIq: 70,
      offensiveRebound: 70,
      defensiveRebound: 70,
      perimeterDefense: 70,
      interiorDefense: 70,
      steal: 70,
      block: 70,
      defensiveIq: 70,
      speed: 70,
      strength: 70,
      vertical: 70,
    },
    potentialOverall: 93,
    peakOverall: 91,
    trajectory: 'Steady',
    durability: { rating: 84, derivationVersion: 'x' },
    stamina: { rating: 78, historicalMpg: 32, derivationVersion: 'x' },
    draftYear: 2014,
    starPatience: 70,
    contract: {
      salaryDollars: 10_000_000,
      yearsRemaining: 3,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
    },
    ...overrides,
  } as unknown as HotSeatPlayer;
}

function stats(overrides: Partial<HotSeatDevelopmentStats> = {}): HotSeatDevelopmentStats {
  return {
    gamesPlayed: 70,
    starts: 70,
    minutesPerGame: 34,
    pointsPerGame: 22,
    reboundsPerGame: 6,
    assistsPerGame: 5,
    stealsPerGame: 1.5,
    blocksPerGame: 0.6,
    turnoversPerGame: 2.5,
    fgPct: 0.48,
    tpPct: 0.37,
    ftPct: 0.82,
    trueShootingPct: 0.59,
    impact: 2.5,
    impactOffense: 3.1,
    impactDefense: -0.6,
    ...overrides,
  };
}

function developmentWithHistory(): PlayerProfileDevelopment {
  return playerProfileDevelopmentOf(
    player({
      age: 26,
      summaryRatings: { overallRating: 90, offenseRating: 91, defenseRating: 75 },
      potentialOverall: 94,
      developmentHistory: [
        {
          seasonYear: 2012,
          seasonKey: '2012-13',
          age: 24,
          overall: 85,
          offense: 87,
          defense: 70,
          potentialOverall: 93,
          stats: stats({ pointsPerGame: 18, trueShootingPct: 0.55, impact: 0.8 }),
        },
        {
          seasonYear: 2013,
          seasonKey: '2013-14',
          age: 25,
          overall: 86,
          offense: 88,
          defense: 71,
          potentialOverall: 93,
          stats: stats({ pointsPerGame: 21.4, trueShootingPct: 0.6, impact: 2.5 }),
        },
      ],
    }),
    '2014-15',
    stats({ pointsPerGame: 24.1, trueShootingPct: 0.62, impact: 3.4 }),
  );
}

function seasonStats(overrides: Partial<HotSeatPlayerSeasonStats> = {}): HotSeatPlayerSeasonStats {
  return {
    playerId: 'p1' as never,
    teamId: 'spurs' as never,
    gamesPlayed: 70,
    starts: 70,
    seconds: 2400 * 70,
    points: 22 * 70,
    rebounds: 6 * 70,
    offRebounds: 1 * 70,
    assists: 5 * 70,
    steals: 1.5 * 70,
    blocks: 0.6 * 70,
    turnovers: 2.5 * 70,
    fouls: 2 * 70,
    fgm: 8 * 70,
    fga: 17 * 70,
    tpm: 2 * 70,
    tpa: 5 * 70,
    ftm: 4 * 70,
    fta: 5 * 70,
    ...overrides,
  } as HotSeatPlayerSeasonStats;
}

describe('playerProfileDemandStageLine', () => {
  test('maps each demand stage to its copy', () => {
    expect(playerProfileDemandStageLine('formal-demand')).toContain('Formal trade demand');
    expect(playerProfileDemandStageLine('press-leak')).toContain('Press leak');
    expect(playerProfileDemandStageLine('role-pushback')).toContain('role and minutes');
    expect(playerProfileDemandStageLine('grumbling')).toContain('Grumbling');
    expect(playerProfileDemandStageLine(undefined)).toBeNull();
  });
});

describe('playerProfilePatienceTone', () => {
  test('buckets patience into tone bands', () => {
    expect(playerProfilePatienceTone(null)).toBe('default');
    expect(playerProfilePatienceTone(65)).toBe('positive');
    expect(playerProfilePatienceTone(64)).toBe('warning');
    expect(playerProfilePatienceTone(45)).toBe('warning');
    expect(playerProfilePatienceTone(44)).toBe('negative');
  });
});

describe('playerProfileRatingColumnsOf', () => {
  test('splits rating groups into two balanced columns', () => {
    const columns = playerProfileRatingColumnsOf(playerProfileRatingGroupsOf(player()));
    expect(columns[0].map((group) => group.key)).toEqual(['scoring', 'defense']);
    expect(columns[1].map((group) => group.key)).toEqual([
      'playmaking',
      'rebounding',
      'athleticism',
    ]);
  });
});

describe('playerProfileSeriesTrendOf and tone helpers', () => {
  test('finds latest/first points and delta for a series', () => {
    const charts = playerProfileCareerChartsOf(developmentWithHistory());
    const scoring = charts.find((chart) => chart.key === 'scoring');
    const trend = playerProfileSeriesTrendOf(scoring, 'points');
    expect(trend?.first.value).toBe(18);
    expect(trend?.latest.value).toBe(24.1);
    expect(trend?.delta).toBeCloseTo(6.1);
    expect(playerProfileSeriesTrendOf(undefined, 'points')).toBeNull();
    expect(playerProfileSeriesTrendOf(scoring, 'missing-series')?.latest.value).toBe(24.1);
  });

  test('formats signed deltas and classifies trend tone', () => {
    expect(playerProfileSignedDeltaText(6.1, 1)).toBe('+6.1');
    expect(playerProfileSignedDeltaText(-0.4, 1, ' pts')).toBe('−0.4 pts');
    expect(playerProfileSignedDeltaText(0, 1)).toBe('±0.0');
    expect(playerProfileTrendTone(null)).toBe('neutral');
    expect(playerProfileTrendTone(0.05)).toBe('neutral');
    expect(playerProfileTrendTone(0.06)).toBe('positive');
    expect(playerProfileTrendTone(-0.06)).toBe('negative');
  });

  test('picks detail charts by view and returns null for overview', () => {
    const charts = playerProfileCareerChartsOf(developmentWithHistory());
    expect(playerProfileDetailChartOf(charts, 'overview')).toBeNull();
    expect(playerProfileDetailChartOf(charts, 'scoring')?.key).toBe('scoring');
  });
});

describe('playerProfileOverviewTilesOf', () => {
  test('builds career snapshot tiles with trends, copy, and tones', () => {
    const development = developmentWithHistory();
    const charts = playerProfileCareerChartsOf(development);
    const tiles = playerProfileOverviewTilesOf(development, charts);
    expect(tiles.map((tile) => tile.key)).toEqual(['two-way', 'impact', 'scoring', 'shooting']);
    expect(tiles[0]).toMatchObject({
      label: 'Overall',
      value: '90',
      detail: '▲ +5 since 2012-13',
      tone: 'positive',
      cta: 'Two-way split',
    });
    expect(tiles[1]).toMatchObject({
      value: '+3.4',
      detail: '+2.6 since 2012-13',
      tone: 'positive',
    });
    expect(tiles[2]).toMatchObject({
      value: '24.1',
      detail: 'PPG · +6.1 since 2012-13',
      tone: 'positive',
    });
    expect(tiles[3]).toMatchObject({
      value: '62.0%',
      detail: 'TS% · +7.0 pts since 2012-13',
      tone: 'positive',
    });
  });

  test('uses baseline and empty-state copy with no history', () => {
    const development = playerProfileDevelopmentOf(player(), '2014-15');
    const tiles = playerProfileOverviewTilesOf(
      development,
      playerProfileCareerChartsOf(development),
    );
    expect(tiles[0]).toMatchObject({
      value: '88',
      detail: 'Baseline season',
      tone: 'neutral',
    });
    expect(tiles[1]?.detail).toBe('No lineup sample yet');
    expect(tiles[2]?.detail).toBe('No scoring data yet');
    expect(tiles[3]?.detail).toBe('No shooting data yet');
  });
});

describe('playerProfileMentorNameOf', () => {
  test('finds the oldest qualifying teammate distinct from the player', () => {
    const subject = player({ playerId: 'p1', teamId: 'spurs', age: 24 });
    const roster = [
      subject,
      player({
        playerId: 'p2',
        teamId: 'spurs',
        age: 31,
        displayName: 'Veteran',
        summaryRatings: { overallRating: 82, offenseRating: 80, defenseRating: 78 },
      }),
      player({
        playerId: 'p3',
        teamId: 'spurs',
        age: 29,
        displayName: 'Almost',
        summaryRatings: { overallRating: 90, offenseRating: 90, defenseRating: 80 },
      }),
      player({
        playerId: 'p4',
        teamId: 'suns',
        age: 34,
        displayName: 'Other Team',
        summaryRatings: { overallRating: 90, offenseRating: 90, defenseRating: 80 },
      }),
    ];
    expect(playerProfileMentorNameOf(roster, subject)).toBe('Veteran');
    expect(playerProfileMentorNameOf([subject], subject)).toBeNull();
  });
});

describe('playerProfilePriorSeasonStatsOf', () => {
  test('maps the prior season line to its season key', () => {
    const result = playerProfilePriorSeasonStatsOf('2014-15', [seasonStats()], 'p1' as never);
    const snapshot = result.get('2013-14');
    expect(snapshot?.gamesPlayed).toBe(70);
    expect(snapshot?.pointsPerGame).toBe(22);
  });

  test('returns an empty map on unparseable seasons or missing lines', () => {
    expect(playerProfilePriorSeasonStatsOf('bad', [seasonStats()], 'p1' as never).size).toBe(0);
    expect(playerProfilePriorSeasonStatsOf('2014-15', undefined, 'p1' as never).size).toBe(0);
    expect(playerProfilePriorSeasonStatsOf('2014-15', [seasonStats()], 'other' as never).size).toBe(
      0,
    );
  });
});

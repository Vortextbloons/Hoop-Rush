import { describe, expect, test } from 'bun:test';
import type {
  HotSeatDevelopmentStats,
  HotSeatPlayer,
  SimulationRatings,
} from '@hoop-rush/data-contracts';
import {
  playerProfileContractOf,
  playerProfileDeltaLabel,
  playerProfileDevelopmentOf,
  playerProfileImpactOf,
  playerProfileOutlookOf,
  playerProfileProductionOf,
  playerProfileRatingGroupsOf,
  playerProfileRecentGamesOf,
  playerProfileTagsOf,
  playerProfileVitalsOf,
  previousSeasonKeyOf,
} from './hot-seat-player-profile.ts';
import { playerProfileCareerChartsOf } from './hot-seat-profile-charts.ts';
import type { PlayerPerGame } from './hot-seat-league.ts';

function ratings(overrides: Partial<SimulationRatings> = {}): SimulationRatings {
  return {
    insideScoring: 60,
    closeShot: 60,
    midrange: 60,
    threePoint: 60,
    freeThrow: 60,
    ballHandling: 60,
    passing: 60,
    offensiveIq: 60,
    offensiveRebound: 60,
    defensiveRebound: 60,
    perimeterDefense: 60,
    interiorDefense: 60,
    steal: 60,
    block: 60,
    defensiveIq: 60,
    speed: 60,
    strength: 60,
    vertical: 60,
    ...overrides,
  };
}

function player(overrides: Partial<HotSeatPlayer> = {}): HotSeatPlayer {
  return {
    playerId: 'p1',
    displayName: 'Test Player',
    age: 24,
    heightInches: 79,
    weightLbs: 210,
    summaryRatings: { overallRating: 88, offenseRating: 90, defenseRating: 72 },
    detailedRatings: ratings(),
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

const PER_GAME: PlayerPerGame = {
  gamesPlayed: 40,
  starts: 40,
  minutesPerGame: 32.5,
  pointsPerGame: 21.4,
  reboundsPerGame: 6.2,
  assistsPerGame: 5.8,
  stealsPerGame: 1.4,
  blocksPerGame: 0.6,
  turnoversPerGame: 2.9,
  fgPct: 0.48,
  tpPct: 0.37,
  ftPct: 0.81,
  trueShootingPct: 0.6,
};

describe('playerProfileTagsOf', () => {
  test('contract tags only by default', () => {
    expect(playerProfileTagsOf(player()).map((tag) => tag.label)).toEqual(['Bird rights']);
  });

  test('starter tag leads, injury tag trails in red', () => {
    const tags = playerProfileTagsOf(player(), { starter: true, injuryGamesRemaining: 4 });
    expect(tags.map((tag) => tag.label)).toEqual(['Starter', 'Bird rights', 'Out 4G']);
    expect(tags[0]?.tone).toBe('lime');
    expect(tags.at(-1)?.tone).toBe('red');
  });

  test('reserve tag and option/rookie tags', () => {
    const tags = playerProfileTagsOf(
      player({
        contract: {
          salaryDollars: 5_000_000,
          yearsRemaining: 2,
          optionType: 'team',
          rookieScale: true,
          birdRights: false,
        },
      }),
      { starter: false },
    );
    expect(tags.map((tag) => tag.label)).toEqual(['Reserve', 'Rookie scale', 'Team option']);
  });
});

describe('playerProfileVitalsOf', () => {
  test('age, height, weight in order', () => {
    expect(playerProfileVitalsOf(player())).toEqual([
      { label: 'AGE', value: '24' },
      { label: 'HT', value: `6'7"` },
      { label: 'WT', value: '210' },
    ]);
  });

  test('missing measurements are omitted', () => {
    expect(playerProfileVitalsOf(player({ heightInches: null, weightLbs: null }))).toEqual([
      { label: 'AGE', value: '24' },
    ]);
  });
});

describe('playerProfileRatingGroupsOf', () => {
  test('groups all 18 attributes into five categories with averages', () => {
    const groups = playerProfileRatingGroupsOf(
      player({
        detailedRatings: ratings({
          insideScoring: 90,
          closeShot: 80,
          midrange: 70,
          threePoint: 80,
          freeThrow: 85,
          speed: 90,
          strength: 70,
          vertical: 80,
        }),
      }),
    );
    expect(groups.map((group) => group.key)).toEqual([
      'scoring',
      'playmaking',
      'defense',
      'rebounding',
      'athleticism',
    ]);
    expect(groups.reduce((total, group) => total + group.rows.length, 0)).toBe(18);
    const scoring = groups.find((group) => group.key === 'scoring');
    expect(scoring?.average).toBe(81);
    expect(scoring?.rows.find((row) => row.key === 'insideScoring')?.value).toBe(90);
    const athleticism = groups.find((group) => group.key === 'athleticism');
    expect(athleticism?.average).toBe(80);
  });
});

describe('playerProfileProductionOf', () => {
  test('formats per-game headline, secondary stats, and shooting splits', () => {
    const production = playerProfileProductionOf(PER_GAME);
    expect(production).not.toBeNull();
    expect(production?.gamesPlayed).toBe(40);
    expect(production?.starts).toBe(40);
    expect(production?.headline.map((stat) => `${stat.label} ${stat.value}`)).toEqual([
      'PTS 21.4',
      'REB 6.2',
      'AST 5.8',
      'TS% 60.0%',
    ]);
    expect(production?.secondary.map((stat) => `${stat.label} ${stat.value}`)).toEqual([
      'STL 1.4',
      'BLK 0.6',
      'TOV 2.9',
      'MIN 32.5',
    ]);
    expect(production?.shooting.map((split) => `${split.label} ${split.value}`)).toEqual([
      'FG% 48.0%',
      '3P% 37.0%',
      'FT% 81.0%',
    ]);
    expect(production?.shooting[0]?.barWidth).toBe(48);
  });

  test('unrecorded splits show a dash and empty bar; no games returns null', () => {
    const production = playerProfileProductionOf({ ...PER_GAME, tpPct: null });
    expect(production?.shooting[1]).toMatchObject({ value: '—', barWidth: 0 });
    expect(playerProfileProductionOf(null)).toBeNull();
  });
});

describe('playerProfileImpactOf', () => {
  test('formats the all-in-one index with offense/defense splits and a diverging bar', () => {
    const impact = playerProfileImpactOf({
      index: 4.2,
      offense: 5.1,
      defense: -0.9,
      games: 52,
      possessions: 2340,
      sampleMet: true,
    });
    expect(impact.value).toBe('+4.2');
    expect(impact.offense).toBe('+5.1');
    expect(impact.defense).toBe('−0.9');
    expect(impact.tone).toBe('positive');
    expect(impact.detail).toBe('52 GP · 2,340 poss');
    // +4.2 on a ±10 track: bar starts at center and extends 21% right.
    expect(impact.barLeft).toBe(50);
    expect(impact.barWidth).toBeCloseTo(21);
  });

  test('negative impact bars extend left from center; small samples are flagged', () => {
    const impact = playerProfileImpactOf({
      index: -3,
      offense: -1,
      defense: -2,
      games: 4,
      possessions: 120,
      sampleMet: false,
    });
    expect(impact.tone).toBe('negative');
    expect(impact.barLeft).toBeCloseTo(35);
    expect(impact.barWidth).toBeCloseTo(15);
    expect(impact.detail).toContain('small sample');
  });
});

describe('playerProfileContractOf', () => {
  test('salary, term, and contract rows', () => {
    const contract = playerProfileContractOf(
      player({
        contract: {
          salaryDollars: 10_000_000,
          yearsRemaining: 3,
          optionType: 'player',
          rookieScale: false,
          birdRights: true,
          contractType: 'bird-rights',
        },
      }),
      'okc-2012',
    );
    expect(contract.yearsLabel).toBe('3 yrs remaining');
    expect(contract.salaryLabel.length).toBeGreaterThan(0);
    expect(contract.rows).toContainEqual({
      key: 'option',
      label: 'Option',
      value: 'Player option',
    });
    expect(contract.rows).toContainEqual({ key: 'bird', label: 'Bird rights', value: 'Yes' });
    expect(contract.rows).toContainEqual({
      key: 'type',
      label: 'Contract type',
      value: 'Bird rights',
    });
    expect(contract.schedule).toEqual([]);
    expect(contract.raiseLabel).toBeNull();
  });

  test('salary schedule chips and no-trade row', () => {
    const contract = playerProfileContractOf(
      player({
        contract: {
          salaryDollars: 10_000_000,
          yearsRemaining: 3,
          optionType: 'none',
          rookieScale: false,
          birdRights: true,
          signedSeasonKey: '2026-27',
          salaryScheduleDollars: [10_000_000, 11_000_000, 12_100_000],
          annualRaisePercent: 8,
          noTradeClause: true,
        } as HotSeatPlayer['contract'],
      }),
      undefined,
    );
    expect(contract.schedule.map((chip) => chip.label)).toEqual(['26', '27', '28']);
    expect(contract.schedule[0]?.isCurrent).toBe(true);
    expect(contract.schedule[1]?.isCurrent).toBe(false);
    expect(contract.raiseLabel).toBe('+8%/yr raises');
    expect(contract.rows).toContainEqual({
      key: 'no-trade',
      label: 'No-trade clause',
      value: 'Yes',
    });
  });
});

describe('playerProfileRecentGamesOf', () => {
  function gameWithLine(slot: number, dayOffset: number, points: number) {
    return {
      gameId: `g-${String(slot)}`,
      phase: 'regular',
      slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset,
      homeTeamId: 'spurs',
      awayTeamId: 'suns',
      homePoints: 110,
      awayPoints: 100,
      overtimePeriods: 0,
      boxScore: [
        {
          playerId: 'p1',
          teamId: 'spurs',
          displayName: 'Test Player',
          seconds: 1800,
          points,
          rebounds: 5,
          assists: 4,
          steals: 1,
          blocks: 0,
          turnovers: 2,
          fgm: 8,
          fga: 15,
          tpm: 2,
          tpa: 6,
          ftm: 3,
          fta: 4,
        },
      ],
    };
  }

  test('newest first, from the player team perspective, capped at the limit', () => {
    const teams = [
      { teamId: 'spurs', abbreviation: 'SAS' },
      { teamId: 'suns', abbreviation: 'PHX' },
    ] as never;
    const rows = playerProfileRecentGamesOf(
      [
        gameWithLine(3, 30, 20) as never,
        gameWithLine(1, 10, 12) as never,
        gameWithLine(2, 20, 25) as never,
      ],
      teams,
      'p1' as never,
      2,
    );
    expect(rows.map((row) => row.label)).toEqual(['G3', 'G2']);
    expect(rows[0]?.won).toBe(true);
    expect(rows[0]?.scoreLabel).toBe('110–100');
    expect(rows[0]?.opponentAbbreviation).toBe('PHX');
    expect(rows[0]?.points).toBe(20);
    expect(rows[0]?.minutes).toBe(30);
  });

  test('games without a box-score line for the player are skipped', () => {
    expect(playerProfileRecentGamesOf([], [], 'p1' as never)).toEqual([]);
    const noLine = { ...gameWithLine(1, 1, 9), boxScore: [] } as never;
    expect(playerProfileRecentGamesOf([noLine], [] as never, 'p1' as never)).toEqual([]);
  });
});

describe('playerProfileDevelopmentOf', () => {
  test('no snapshots yet: timeline is only the current row', () => {
    const development = playerProfileDevelopmentOf(player(), '2014-15');
    expect(development.rows).toHaveLength(1);
    expect(development.rows[0]).toMatchObject({
      seasonKey: '2014-15',
      overall: 88,
      offense: 90,
      defense: 72,
      potentialOverall: 93,
      overallDelta: null,
      isCurrent: true,
      stats: null,
    });
    expect(development.totalDelta).toBeNull();
  });

  test('snapshots plus current row carry per-season and total deltas', () => {
    const development = playerProfileDevelopmentOf(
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
          },
          {
            seasonYear: 2013,
            seasonKey: '2013-14',
            age: 25,
            overall: 86,
            offense: 88,
            defense: 71,
            potentialOverall: 93,
          },
        ],
      }),
      '2014-15',
    );
    expect(development.rows.map((row) => row.overall)).toEqual([85, 86, 90]);
    expect(development.rows.map((row) => row.overallDelta)).toEqual([null, 1, 4]);
    expect(development.rows.at(-1)?.isCurrent).toBe(true);
    expect(development.rows.at(-1)?.age).toBe(26);
    expect(development.totalDelta).toBe(5);
    expect(development.firstSeasonKey).toBe('2012-13');
    expect(playerProfileDeltaLabel(4)).toBe('▲ +4');
    expect(playerProfileDeltaLabel(-2)).toBe('▼ -2');
    expect(playerProfileDeltaLabel(0)).toBe('±0');
    expect(playerProfileDeltaLabel(null)).toBe('—');
  });

  test('carries historical stat snapshots and the live season snapshot', () => {
    const snapshot = stats({ pointsPerGame: 21.4, trueShootingPct: 0.6 });
    const current = stats({ pointsPerGame: 24.1, trueShootingPct: 0.62 });
    const development = playerProfileDevelopmentOf(
      player({
        developmentHistory: [
          {
            seasonYear: 2012,
            seasonKey: '2012-13',
            age: 24,
            overall: 85,
            offense: 87,
            defense: 70,
            potentialOverall: 93,
            stats: snapshot,
          },
          {
            seasonYear: 2013,
            seasonKey: '2013-14',
            age: 25,
            overall: 86,
            offense: 88,
            defense: 71,
            potentialOverall: 93,
          },
        ],
      }),
      '2014-15',
      current,
      new Map([['2013-14', stats({ pointsPerGame: 20.2 })]]),
    );
    expect(development.rows.map((row) => row.stats?.pointsPerGame ?? null)).toEqual([
      21.4, 20.2, 24.1,
    ]);
    expect(development.rows.at(-1)?.stats).toEqual(current);
  });

  test('derives the prior season key for prior-season stat fallback', () => {
    expect(previousSeasonKeyOf('2017-18')).toBe('2016-17');
    expect(previousSeasonKeyOf('2000-01')).toBe('1999-00');
    expect(previousSeasonKeyOf('bad')).toBeNull();
  });
});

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

function developmentWithStats() {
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
          stats: stats({
            pointsPerGame: 18,
            assistsPerGame: 4,
            reboundsPerGame: 5,
            trueShootingPct: 0.55,
            tpPct: 0.32,
            impact: 0.8,
            impactOffense: 1.2,
            impactDefense: -0.4,
          }),
        },
        {
          seasonYear: 2013,
          seasonKey: '2013-14',
          age: 25,
          overall: 86,
          offense: 88,
          defense: 71,
          potentialOverall: 93,
          stats: stats({
            pointsPerGame: 21.4,
            assistsPerGame: 4.8,
            reboundsPerGame: 5.6,
            trueShootingPct: 0.6,
            tpPct: 0.37,
            impact: 2.5,
            impactOffense: 3.1,
            impactDefense: -0.6,
          }),
        },
      ],
    }),
    '2014-15',
    stats({
      pointsPerGame: 24.1,
      assistsPerGame: 5.4,
      reboundsPerGame: 6.2,
      trueShootingPct: 0.62,
      tpPct: 0.38,
      impact: 3.4,
      impactOffense: 3.9,
      impactDefense: -0.5,
    }),
  );
}

describe('playerProfileCareerChartsOf', () => {
  test('builds the six career charts in display order with padded scales', () => {
    const charts = playerProfileCareerChartsOf(developmentWithStats());
    expect(charts.map((chart) => chart.key)).toEqual([
      'overall',
      'impact',
      'scoring',
      'shooting',
      'playmaking',
      'two-way',
    ]);
    const overall = charts.find((chart) => chart.key === 'overall');
    expect(overall?.min).toBe(83);
    expect(overall?.max).toBe(96);
    expect(overall?.series.map((series) => series.label)).toEqual(['Overall', 'Potential']);
    expect(overall?.series[0]?.points.map((point) => point.value)).toEqual([85, 86, 90]);
    expect(overall?.series[1]?.points.map((point) => point.value)).toEqual([93, 93, 94]);
    expect(overall?.series[0]?.points.at(-1)).toMatchObject({
      display: '90',
      isCurrent: true,
    });
    expect(overall?.note).toBeNull();

    const scoring = charts.find((chart) => chart.key === 'scoring');
    expect(scoring?.min).toBe(0);
    expect(scoring?.max).toBe(27.8);
    expect(scoring?.series[0]?.points.map((point) => point.value)).toEqual([18, 21.4, 24.1]);
    expect(scoring?.series[0]?.points.map((point) => point.display)).toEqual([
      '18.0',
      '21.4',
      '24.1',
    ]);

    const shooting = charts.find((chart) => chart.key === 'shooting');
    expect(shooting?.series.map((series) => series.label)).toEqual(['TS%', '3P%', 'FT%']);
    expect(shooting?.series[0]?.points.map((point) => point.value)).toEqual([55, 60, 62]);
    expect(shooting?.series[0]?.points[0]?.display).toBe('55.0%');
    expect(shooting?.suffix).toBe('%');

    const impact = charts.find((chart) => chart.key === 'impact');
    expect(impact?.series[0]?.points.map((point) => point.display)).toEqual([
      '+0.8',
      '+2.5',
      '+3.4',
    ]);
    expect(impact?.zeroLine).toBe(true);
    expect(impact?.series[2]?.points.map((point) => point.display)).toEqual([
      '−0.4',
      '−0.6',
      '−0.5',
    ]);
  });

  test('explains missing stat history while still charting ratings', () => {
    const development = playerProfileDevelopmentOf(
      player({
        developmentHistory: [
          {
            seasonYear: 2012,
            seasonKey: '2012-13',
            age: 24,
            overall: 85,
            offense: 87,
            defense: 70,
            potentialOverall: 93,
          },
          {
            seasonYear: 2013,
            seasonKey: '2013-14',
            age: 25,
            overall: 86,
            offense: 88,
            defense: 71,
            potentialOverall: 93,
          },
        ],
      }),
      '2014-15',
      stats({ pointsPerGame: 24.1 }),
    );
    const charts = playerProfileCareerChartsOf(development);
    const scoring = charts.find((chart) => chart.key === 'scoring');
    expect(scoring?.series[0]?.points.map((point) => point.value)).toEqual([null, null, 24.1]);
    expect(scoring?.note).toBe('Earlier seasons only carry ratings history.');
    const impact = charts.find((chart) => chart.key === 'impact');
    expect(impact?.series[0]?.points.map((point) => point.value)).toEqual([null, null, 2.5]);
    const overall = charts.find((chart) => chart.key === 'overall');
    expect(overall?.series[0]?.points.map((point) => point.value)).toEqual([85, 86, 88]);
  });

  test('single-season players get an empty/partial state with guidance notes', () => {
    const charts = playerProfileCareerChartsOf(playerProfileDevelopmentOf(player(), '2014-15'));
    const overall = charts.find((chart) => chart.key === 'overall');
    expect(overall?.series[0]?.points).toHaveLength(1);
    expect(overall?.note).toBe('Another season needed to draw a full trend.');
    const scoring = charts.find((chart) => chart.key === 'scoring');
    expect(scoring?.series[0]?.points[0]?.value).toBeNull();
    expect(scoring?.note).toBeNull();
    expect(scoring?.emptyMessage.length).toBeGreaterThan(0);

    const withCurrent = playerProfileCareerChartsOf(
      playerProfileDevelopmentOf(player(), '2014-15', stats({ pointsPerGame: 24.1 })),
    );
    const liveScoring = withCurrent.find((chart) => chart.key === 'scoring');
    expect(liveScoring?.series[0]?.points[0]?.value).toBe(24.1);
    expect(liveScoring?.note).toBe(
      'Stats are tracked after each completed season — the trend builds from here.',
    );
  });

  test('handles null shooting splits as gaps and summarizes the trend', () => {
    const development = developmentWithStats();
    const rows = development.rows.map((row, index) =>
      index === 1 && row.stats !== null
        ? { ...row, stats: { ...row.stats, tpPct: null, ftPct: null } }
        : row,
    );
    const charts = playerProfileCareerChartsOf({ ...development, rows });
    const shooting = charts.find((chart) => chart.key === 'shooting');
    expect(shooting?.series[1]?.points.map((point) => point.value)).toEqual([32, null, 38]);
    expect(shooting?.series[1]?.points.map((point) => point.display)).toEqual([
      '32.0%',
      '—',
      '38.0%',
    ]);
    const overall = charts.find((chart) => chart.key === 'overall');
    expect(overall?.summary).toContain('Overall 85 in 2012-13 to 90 in 2014-15');
    expect(overall?.summary).toContain('Potential 93 in 2012-13 to 94 in 2014-15');
  });
});

describe('playerProfileOutlookOf', () => {
  test('computes growth gap and exposes ceiling context', () => {
    const outlook = playerProfileOutlookOf(player());
    expect(outlook).toEqual({
      overall: 88,
      potential: 93,
      potentialGap: 5,
      peak: 91,
      trajectory: 'Steady',
      durability: 84,
      stamina: 78,
      draftYear: 2014,
    });
  });
});

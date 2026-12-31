import { describe, expect, test } from 'bun:test';
import { collectHotSeatRunMetrics, isUngradedMyNbaRun, myNbaRunVariantOf } from '@hoop-rush/engine';
import type {
  HotSeatGameSummary,
  HotSeatPlayer,
  HotSeatPlayerSeasonStats,
  HotSeatStandingRowView,
  HotSeatTeam,
} from '@hoop-rush/data-contracts';
import {
  cutoffContextOf,
  defaultHistorySection,
  defaultLeagueSection,
  formatGamesBehind,
  formatPct,
  formatSignedDiffPerGame,
  formatStreak,
  formatWinPct,
  gamesBehindOf,
  overallTierOf,
  payrollOfPlayers,
  perGameOf,
  rosterOfPlayers,
  rotationAverageOverall,
  seasonLineOf,
  teamLeadersOf,
  teamSplitsOf,
  trueShootingPctOf,
} from './hot-seat-league.ts';

type PlayerId = HotSeatPlayer['playerId'];
type TeamId = HotSeatTeam['teamId'];

const pid = (value: string): PlayerId => value as PlayerId;
const fid = (value: string): TeamId => value as TeamId;

function player(overrides: {
  readonly playerId: string;
  readonly teamId?: string;
  readonly displayName?: string;
  readonly overall?: number;
  readonly salaryDollars?: number;
}): HotSeatPlayer {
  return {
    playerId: overrides.playerId,
    teamId: overrides.teamId ?? 'thunder',
    displayName: overrides.displayName ?? overrides.playerId,
    summaryRatings: {
      overallRating: overrides.overall ?? 75,
      offenseRating: 75,
      defenseRating: 75,
    },
    contract: { salaryDollars: overrides.salaryDollars ?? 1_000_000 },
  } as unknown as HotSeatPlayer;
}

function seasonLine(
  overrides: Omit<Partial<HotSeatPlayerSeasonStats>, 'playerId'> & { readonly playerId: string },
): HotSeatPlayerSeasonStats {
  return {
    teamId: 'thunder',
    gamesPlayed: 10,
    starts: 10,
    seconds: 10 * 30 * 60,
    points: 200,
    rebounds: 60,
    offRebounds: 10,
    assists: 40,
    steals: 10,
    blocks: 5,
    turnovers: 20,
    fouls: 15,
    fgm: 70,
    fga: 140,
    tpm: 20,
    tpa: 50,
    ftm: 40,
    fta: 50,
    ...overrides,
  } as unknown as HotSeatPlayerSeasonStats;
}

function standingRow(
  overrides: Omit<Partial<HotSeatStandingRowView>, 'teamId' | 'seed'> & {
    readonly teamId: string;
    readonly seed: number;
  },
): HotSeatStandingRowView {
  return {
    displayName: overrides.teamId,
    abbreviation: overrides.teamId.slice(0, 3).toUpperCase(),
    conference: 'west',
    wins: 41,
    losses: 41,
    gamesPlayed: 82,
    winPct: 0.5,
    pointsFor: 9000,
    pointsAgainst: 8900,
    pointDifferential: 100,
    qualified: overrides.seed <= 8,
    streak: 0,
    ...overrides,
  } as unknown as HotSeatStandingRowView;
}

function game(
  overrides: Omit<Partial<HotSeatGameSummary>, 'gameId' | 'slot' | 'homeTeamId' | 'awayTeamId'> & {
    readonly gameId: string;
    readonly slot: number;
    readonly homeTeamId?: string;
    readonly awayTeamId?: string;
  },
): HotSeatGameSummary {
  return {
    phase: 'regular',
    round: null,
    seriesId: null,
    gameOrdinal: null,
    dayOffset: overrides.slot,
    homeTeamId: 'thunder',
    awayTeamId: 'lakers',
    homePoints: 110,
    awayPoints: 100,
    overtimePeriods: 0,
    ...overrides,
  } as unknown as HotSeatGameSummary;
}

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
  {
    teamId: 'suns',
    displayName: 'Phoenix Suns',
    abbreviation: 'PHX',
    conference: 'west',
    gmPersonality: 'balanced',
  },
] as unknown as readonly HotSeatTeam[];

describe('perGameOf', () => {
  test('averages totals and shooting splits', () => {
    const line = perGameOf(seasonLine({ playerId: 'p1' }));
    expect(line).not.toBeNull();
    expect(line?.minutesPerGame).toBe(30);
    expect(line?.pointsPerGame).toBe(20);
    expect(line?.reboundsPerGame).toBe(6);
    expect(line?.assistsPerGame).toBe(4);
    expect(line?.fgPct).toBe(0.5);
    expect(line?.tpPct).toBe(0.4);
    expect(line?.ftPct).toBe(0.8);
  });

  test('returns null for missing lines and zero-game players', () => {
    expect(perGameOf(null)).toBeNull();
    expect(perGameOf(undefined)).toBeNull();
    expect(perGameOf(seasonLine({ playerId: 'p1', gamesPlayed: 0 }))).toBeNull();
  });

  test('null-percentages when there were no attempts', () => {
    const line = perGameOf(seasonLine({ playerId: 'p1', tpm: 0, tpa: 0 }));
    expect(line?.tpPct).toBeNull();
    expect(formatPct(line?.tpPct ?? null)).toBe('—');
  });
});

describe('trueShootingPctOf', () => {
  test('scores points against shooting possessions (FGA + 0.44·FTA)', () => {
    // Fixture totals: 200 PTS on 140 FGA + 50 FTA → 200 / (2 · 162) ≈ .617
    expect(trueShootingPctOf(seasonLine({ playerId: 'p1' }))).toBeCloseTo(200 / 324, 5);
  });

  test('returns null for missing lines, zero-game players, and no attempts', () => {
    expect(trueShootingPctOf(null)).toBeNull();
    expect(trueShootingPctOf(undefined)).toBeNull();
    expect(trueShootingPctOf(seasonLine({ playerId: 'p1', gamesPlayed: 0 }))).toBeNull();
    expect(trueShootingPctOf(seasonLine({ playerId: 'p1', fga: 0, fta: 0 }))).toBeNull();
  });
});

describe('formatting', () => {
  test('win pct uses the leading-dot NBA style at the extremes', () => {
    expect(formatWinPct(0.512)).toBe('.512');
    expect(formatWinPct(1)).toBe('1.000');
    expect(formatWinPct(0)).toBe('.000');
    expect(formatWinPct(Number.NaN)).toBe('.000');
  });

  test('streaks and games-behind', () => {
    expect(formatStreak(3)).toBe('W3');
    expect(formatStreak(-2)).toBe('L2');
    expect(formatStreak(0)).toBe('—');
    expect(gamesBehindOf({ wins: 58, losses: 24 }, { wins: 41, losses: 41 })).toBe(17);
    expect(formatGamesBehind(17)).toBe('17.0');
    expect(formatGamesBehind(4.5)).toBe('4.5');
  });

  test('per-game differential is signed and null-safe pre-season', () => {
    expect(
      formatSignedDiffPerGame(
        standingRow({ teamId: 'a', seed: 1, pointDifferential: 246, gamesPlayed: 82 }),
      ),
    ).toBe('+3.0');
    expect(
      formatSignedDiffPerGame(
        standingRow({ teamId: 'a', seed: 1, pointDifferential: -246, gamesPlayed: 82 }),
      ),
    ).toBe('−3.0');
    expect(formatSignedDiffPerGame(standingRow({ teamId: 'a', seed: 1, gamesPlayed: 0 }))).toBe(
      '—',
    );
  });

  test('overall tiers follow the hero ring thresholds', () => {
    expect(overallTierOf(95).tier).toBe('elite');
    expect(overallTierOf(85).tier).toBe('strong');
    expect(overallTierOf(78).tier).toBe('rotation');
    expect(overallTierOf(70).tier).toBe('depth');
  });
});

describe('roster helpers', () => {
  const squad = [
    player({ playerId: 'p2', displayName: 'Beta', overall: 80, salaryDollars: 2_000_000 }),
    player({ playerId: 'p1', displayName: 'Alpha', overall: 90, salaryDollars: 5_000_000 }),
    player({ playerId: 'p3', displayName: 'Gamma', overall: 80 }),
    player({ playerId: 'p9', teamId: 'lakers', displayName: 'Other', overall: 99 }),
  ];

  test('filters by team and sorts by overall then name', () => {
    expect(rosterOfPlayers(squad, fid('thunder')).map((p) => p.playerId)).toEqual([
      pid('p1'),
      pid('p2'),
      pid('p3'),
    ]);
  });

  test('payroll sums salaries and rotation average uses the top group', () => {
    expect(payrollOfPlayers(rosterOfPlayers(squad, fid('thunder')))).toBe(8_000_000);
    expect(
      rotationAverageOverall(
        squad.filter((p) => p.teamId === 'thunder'),
        2,
      ),
    ).toBe(85);
    expect(rotationAverageOverall([])).toBeNull();
  });

  test('seasonLineOf finds a player line or null', () => {
    const lines = [seasonLine({ playerId: 'p1' })];
    expect(seasonLineOf(lines, pid('p1'))?.playerId).toBe(pid('p1'));
    expect(seasonLineOf(lines, pid('missing'))).toBeNull();
  });
});

describe('teamLeadersOf', () => {
  test('picks scoring, playmaking, and rebounding leaders among players who played', () => {
    const players = [
      player({ playerId: 'p1' }),
      player({ playerId: 'p2' }),
      player({ playerId: 'p3' }),
    ];
    const lines = [
      seasonLine({ playerId: 'p1', points: 100, assists: 100, rebounds: 20 }),
      seasonLine({ playerId: 'p2', points: 300, assists: 10, rebounds: 30 }),
      seasonLine({ playerId: 'p3', gamesPlayed: 0, points: 9999 }),
    ];
    const leaders = teamLeadersOf(players, lines);
    expect(leaders.scorer?.player.playerId).toBe(pid('p2'));
    expect(leaders.playmaker?.player.playerId).toBe(pid('p1'));
    expect(leaders.rebounder?.player.playerId).toBe(pid('p2'));
  });

  test('all null before anyone has played', () => {
    const leaders = teamLeadersOf([player({ playerId: 'p1' })], []);
    expect(leaders.scorer).toBeNull();
    expect(leaders.playmaker).toBeNull();
    expect(leaders.rebounder).toBeNull();
  });
});

describe('teamSplitsOf', () => {
  test('splits home/away, last-10, and reports the latest game', () => {
    const games: HotSeatGameSummary[] = [];
    // 10 Thunder home wins, then an away loss at Phoenix, then a home win.
    for (let slot = 1; slot <= 10; slot += 1) {
      games.push(game({ gameId: `g${String(slot)}`, slot }));
    }
    games.push(
      game({
        gameId: 'g11',
        slot: 11,
        homeTeamId: 'suns',
        awayTeamId: 'thunder',
        homePoints: 120,
        awayPoints: 90,
      }),
    );
    games.push(
      game({ gameId: 'g12', slot: 12, homePoints: 105, awayPoints: 99, overtimePeriods: 1 }),
    );
    // A playoff game must not leak into regular-season splits.
    games.push(game({ gameId: 'g13', slot: 13, phase: 'playoff', homePoints: 200, awayPoints: 0 }));

    const splits = teamSplitsOf(games, TEAMS, fid('thunder'));
    expect(splits.played).toBe(12);
    expect(splits.homeWins).toBe(11);
    expect(splits.homeLosses).toBe(0);
    expect(splits.awayWins).toBe(0);
    expect(splits.awayLosses).toBe(1);
    expect(splits.last10Wins).toBe(9);
    expect(splits.last10Losses).toBe(1);
    expect(splits.lastGame?.won).toBe(true);
    expect(splits.lastGame?.home).toBe(true);
    expect(splits.lastGame?.opponentAbbreviation).toBe('LAL');
    expect(splits.lastGame?.scoreFor).toBe(105);
    expect(splits.lastGame?.overtimePeriods).toBe(1);
  });

  test('empty schedule yields zero splits and no last game', () => {
    const splits = teamSplitsOf([], TEAMS, fid('thunder'));
    expect(splits.played).toBe(0);
    expect(splits.lastGame).toBeNull();
  });
});

describe('cutoffContextOf', () => {
  const rows = [
    standingRow({ teamId: 't1', seed: 1, wins: 60, losses: 22 }),
    standingRow({ teamId: 't8', seed: 8, wins: 44, losses: 38 }),
    standingRow({ teamId: 't9', seed: 9, wins: 41, losses: 41 }),
    standingRow({ teamId: 't15', seed: 15, wins: 32, losses: 50 }),
  ];

  test('team in the playoffs gets a cushion over the chaser', () => {
    const context = cutoffContextOf(rows, fid('t8'));
    expect(context?.inPlayoffs).toBe(true);
    expect(context?.cutoffGap).toBe(3);
    expect(context?.gamesBehindLeader).toBe(16);
  });

  test('team below the cut gets games behind the 8th seed', () => {
    const context = cutoffContextOf(rows, fid('t9'));
    expect(context?.inPlayoffs).toBe(false);
    expect(context?.cutoffGap).toBe(3);
    expect(context?.gamesBehindLeader).toBe(19);
  });

  test('unknown team returns null', () => {
    expect(cutoffContextOf(rows, fid('missing'))).toBeNull();
  });
});

describe('league/history default sections', () => {
  test('league opens on standings until the bracket is seeded', () => {
    expect(defaultLeagueSection(false)).toBe('standings');
    expect(defaultLeagueSection(true)).toBe('playoffs');
  });

  test('history opens on legacy in year one and awards after a completed season', () => {
    const base = { history: [], playoffs: null } as never;
    expect(defaultHistorySection(base)).toBe('legacy');

    const archived = { history: [{}], playoffs: null } as never;
    expect(defaultHistorySection(archived)).toBe('awards');

    const seeded = {
      history: [],
      playoffs: { series: [{}], championTeamId: null },
    } as never;
    expect(defaultHistorySection(seeded)).toBe('awards');

    const crowned = {
      history: [],
      playoffs: { series: [], championTeamId: 'thunder' },
    } as never;
    expect(defaultHistorySection(crowned)).toBe('awards');
  });
});

describe('Legacy career totals composition', () => {
  // Legacy résumé tiles read collectHotSeatRunMetrics with
  // includeCurrentSeason = current season not yet archived. careerTotals
  // holds only seasons evicted from the 60-season detail window; retained
  // archives and careerTotals must each be counted exactly once.
  function careerFixture(overrides: {
    careerTotals?: Record<string, number> | null;
    archiveSeasonKey?: string;
  }): never {
    const archive = {
      seasonKey: overrides.archiveSeasonKey ?? '2012-13',
      userTeamId: 'thunder',
      championTeamId: 'other',
      userPlayoffFinish: 'finals',
      userRegularWins: 50,
      userRegularLosses: 32,
      playoffs: null,
    };
    return {
      schemaVersion: 1,
      runId: 'run-1',
      runSeed: '0123456789abcdef0123456789abcdef',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAtIso: '2026-01-01T00:00:00.000Z',
      seasonYear: 2013,
      seasonKey: '2013-14',
      phase: 'regular-season',
      revision: 0,
      userTeamId: 'thunder',
      variant: 'hot-seat',
      careerTotals: overrides.careerTotals ?? undefined,
      header: {
        clockYears: 4,
        startedSeasonYear: 2012,
        tradeDeadlineSlot: 52,
        scenarioId: 'okc-2012',
        ownerMandate: {
          kind: 'win-titles',
          label: 'Win 2 Championships',
          description: 'Raise two banners.',
          targetTitles: 2,
        },
        stretchBadge: null,
        stretchBadges: [],
      },
      teams: [
        {
          teamId: 'thunder',
          displayName: 'Oklahoma City Thunder',
          abbreviation: 'OKC',
          conference: 'west',
          gmPersonality: 'balanced',
        },
      ],
      players: [],
      draftAssets: [],
      gmLedger: [],
      coaching: {},
      season: { completedRegularSlots: 0, games: [], playerStats: [], health: {} },
      playoffs: null,
      draft: null,
      offseason: null,
      progression: null,
      history: [archive],
      seatAssessments: [],
      frozenOutcome: null,
      patienceEvents: [],
      leagueTransactions: [],
      incomingTradeOffers: [],
    } as never;
  }

  const evictedTotals = {
    seasons: 60,
    wins: 3000,
    losses: 1960,
    playoffBerths: 55,
    playoffSeriesWins: 80,
    conferenceFinals: 30,
    finals: 12,
    titles: 5,
  };

  test('without careerTotals, retained archives plus current season count once', () => {
    const totals = collectHotSeatRunMetrics(careerFixture({}), {
      includeCurrentSeason: true,
    });
    expect(totals.totalWins).toBe(50);
    expect(totals.totalLosses).toBe(32);
    expect(totals.titles).toBe(0);
    expect(totals.finals).toBe(1);
    expect(totals.playoffBerths).toBe(1);
    expect(totals.seasonsAssessed).toBe(2);
  });

  test('careerTotals fold in evicted seasons without double-counting retained history', () => {
    const totals = collectHotSeatRunMetrics(careerFixture({ careerTotals: evictedTotals }), {
      includeCurrentSeason: true,
    });
    expect(totals.totalWins).toBe(3050);
    expect(totals.totalLosses).toBe(1992);
    expect(totals.titles).toBe(5);
    expect(totals.finals).toBe(13);
    expect(totals.playoffBerths).toBe(56);
    // 80 evicted + 3 for the retained Finals archive (finish-based fallback).
    expect(totals.seriesWins).toBe(83);
    expect(totals.seasonsAssessed).toBe(62);
  });

  test('variant helpers gate ungraded ownership surfaces in Legacy', () => {
    const franchise = { variant: 'franchise' } as never;
    const fantasy = { variant: 'fantasy-draft' } as never;
    const historical = { variant: 'historical' } as never;
    const legacy = {} as never;
    expect(myNbaRunVariantOf(franchise)).toBe('franchise');
    expect(myNbaRunVariantOf(legacy)).toBe('hot-seat');
    expect(isUngradedMyNbaRun(franchise)).toBe(true);
    expect(isUngradedMyNbaRun(fantasy)).toBe(true);
    expect(isUngradedMyNbaRun(historical)).toBe(false);
    expect(isUngradedMyNbaRun(legacy)).toBe(false);
  });

  test('an archived current season is not counted a second time', () => {
    const totals = collectHotSeatRunMetrics(
      careerFixture({ careerTotals: evictedTotals, archiveSeasonKey: '2013-14' }),
      { includeCurrentSeason: false },
    );
    expect(totals.totalWins).toBe(3050);
    expect(totals.seasonsAssessed).toBe(61);
  });
});

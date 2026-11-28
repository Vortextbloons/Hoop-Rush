import { describe, expect, test } from 'bun:test';
import type {
  FullCourtAchievementFacts,
  FullCourtCoachingPlan,
  FullCourtDraftState,
  FullCourtPlayerGameStats,
  FullCourtPlayoffScore,
  FullCourtSeasonScore,
  SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { FULL_COURT_COACHING_SCHEMA_VERSION } from '@hoop-rush/data-contracts';
import type { FullCourtAwardsBoard, FullCourtPlayerSeasonRow } from './awards.ts';
import {
  evaluateFullCourtAchievements,
  type FullCourtAchievementInput,
  type FullCourtAchievementTeam,
} from './achievements.ts';
import type { FullCourtStandings } from './standings.ts';

const USER = 'user';

function team(teamId: string, rosterSize = 12): FullCourtAchievementTeam {
  return {
    teamId,
    displayName: teamId,
    roster: Array.from(
      { length: rosterSize },
      (_, index) =>
        ({
          playerId: `${teamId}-p${String(index)}`,
          displayName: `${teamId} ${String(index)}`,
        }) as unknown as SimulationPlayer,
    ),
  };
}

function pick(
  index: number,
  overrides: {
    overall?: number;
    salary?: number;
    seasonKey?: string;
    positions?: readonly string[];
  } = {},
) {
  return {
    pickOrdinal: index,
    salaryDollars: overrides.salary ?? 12_000_000,
    player: {
      playerId: `p${String(index)}`,
      playerVersionId: `pv${String(index)}`,
      displayName: `Player ${String(index)}`,
      franchiseId: 'LAL',
      eraId: 'era',
      seasonKey: overrides.seasonKey ?? '2025-26',
      positions: overrides.positions ?? ['SG'],
      originalOverall: overrides.overall ?? 90,
      profile: {},
      physical: {},
    },
  } as unknown as FullCourtDraftState['picks'][number];
}

function draft(picks: FullCourtDraftState['picks']): FullCourtDraftState {
  return { picks, variant: 'standard' } as unknown as FullCourtDraftState;
}

function coaching(overrides: Partial<FullCourtCoachingPlan> = {}): FullCourtCoachingPlan {
  return {
    schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
    tactics: { pace: 'balanced', offense: 'balanced', defense: 'balanced' },
    ...overrides,
  };
}

function row(
  playerId: string,
  overrides: Partial<FullCourtPlayerSeasonRow> = {},
): FullCourtPlayerSeasonRow {
  return {
    playerId,
    displayName: playerId,
    positions: ['SG'],
    teamId: USER,
    teamName: 'User',
    games: 82,
    starts: 82,
    minutes: 2400,
    mpg: 29.3,
    ppg: 12,
    rpg: 5,
    apg: 4,
    spg: 1,
    bpg: 0.4,
    topg: 1,
    tpmPg: 1,
    fgPct: 48,
    tpPct: 36,
    ftPct: 80,
    tsPct: 56,
    points: 984,
    rebounds: 410,
    offRebounds: 50,
    defRebounds: 360,
    assists: 328,
    steals: 82,
    blocks: 33,
    turnovers: 82,
    fouls: 82,
    fgm: 350,
    fga: 730,
    tpm: 82,
    tpa: 228,
    ftm: 202,
    fta: 253,
    gameScorePg: 14,
    ...overrides,
  };
}

function emptyAward(id: FullCourtAwardsBoard['mvp']['id']): FullCourtAwardsBoard['mvp'] {
  return { id, title: id, subtitle: id, winner: null, finalists: [] };
}

function awards(
  rows: readonly FullCourtPlayerSeasonRow[] = [],
  overrides: Partial<FullCourtAwardsBoard> = {},
): FullCourtAwardsBoard {
  return {
    regularComplete: true,
    hasPlayerStats: rows.length > 0,
    playerRows: rows,
    mvp: emptyAward('mvp'),
    dpoy: emptyAward('dpoy'),
    sixthMan: emptyAward('sixth-man'),
    scoringChamp: emptyAward('scoring-champ'),
    finalsMvp: emptyAward('finals-mvp'),
    allLeagueFirst: [],
    allLeagueSecond: [],
    leaders: {
      scoring: [],
      rebounding: [],
      assists: [],
      steals: [],
      blocks: [],
      threes: [],
    },
    ...overrides,
  };
}

function stats(
  playerId: string,
  overrides: Partial<FullCourtPlayerGameStats> = {},
): FullCourtPlayerGameStats {
  return {
    playerId,
    started: false,
    seconds: 1440,
    points: 10,
    rebounds: 5,
    offRebounds: 1,
    defRebounds: 4,
    assists: 2,
    steals: 0,
    blocks: 0,
    turnovers: 1,
    fouls: 1,
    fgm: 4,
    fga: 8,
    tpm: 1,
    tpa: 2,
    ftm: 1,
    fta: 2,
    ...overrides,
  };
}

function facts(overrides: Partial<FullCourtAchievementFacts> = {}): FullCourtAchievementFacts {
  return {
    version: 1,
    possessions: { home: 100, away: 98 },
    overtimePeriods: 0,
    largestDeficit: { home: 0, away: 0 },
    injuredPlayerIds: { home: [], away: [] },
    ...overrides,
  };
}

function regularScore(input: {
  slot: number;
  userSide?: 'home' | 'away';
  userWon?: boolean;
  userPoints?: number;
  opponentPoints?: number;
  userStats?: readonly FullCourtPlayerGameStats[];
  opponentStats?: readonly FullCourtPlayerGameStats[];
  facts?: FullCourtAchievementFacts;
  benchPoints?: number;
  lineups?: { playerIds: readonly string[]; seconds: number }[];
}): FullCourtSeasonScore {
  const userSide = input.userSide ?? 'home';
  const opponent = userSide === 'home' ? 'opp1' : 'home';
  const homeTeamId = userSide === 'home' ? USER : opponent;
  const awayTeamId = userSide === 'home' ? opponent : USER;
  const userPoints = input.userPoints ?? (input.userWon === false ? 90 : 100);
  const opponentPoints = input.opponentPoints ?? (input.userWon === false ? 100 : 90);
  const homePoints = userSide === 'home' ? userPoints : opponentPoints;
  const awayPoints = userSide === 'home' ? opponentPoints : userPoints;
  const userStats = input.userStats ?? [];
  const opponentStats = input.opponentStats ?? [];
  return {
    gameId: `fc-${String(input.slot).padStart(2, '0')}-${USER}-${opponent}`,
    slot: input.slot,
    homeTeamId,
    awayTeamId,
    outcome: {
      kind: 'played',
      homePoints,
      awayPoints,
      ...(input.benchPoints === undefined
        ? {}
        : {
            benchPoints: {
              home: userSide === 'home' ? input.benchPoints : 0,
              away: userSide === 'away' ? input.benchPoints : 0,
            },
          }),
      playerStats: {
        home: userSide === 'home' ? userStats : opponentStats,
        away: userSide === 'away' ? userStats : opponentStats,
      },
      ...(input.facts === undefined ? {} : { achievementFacts: input.facts }),
      ...(input.lineups === undefined
        ? {}
        : {
            lineups: {
              version: 1,
              side: userSide,
              sampleThreshold: 100,
              lineups: input.lineups.map((lineup) => ({
                playerIds: [...lineup.playerIds],
                players: lineup.playerIds.map((playerId) => ({
                  playerId,
                  displayName: playerId,
                })),
                seconds: lineup.seconds,
                offensivePossessions: 50,
                defensivePossessions: 50,
                pointsFor: 100,
                pointsAgainst: 90,
              })),
              omitted: {
                lineups: 0,
                seconds: 0,
                offensivePossessions: 0,
                defensivePossessions: 0,
                pointsFor: 0,
                pointsAgainst: 0,
              },
            },
          }),
    },
  } as FullCourtSeasonScore;
}

function playoffSeries(input: {
  round: number;
  userWins: number;
  opponentWins: number;
  userHighSeed?: boolean;
  winners?: readonly boolean[];
  userStats?: readonly FullCourtPlayerGameStats[];
  userStatsByGame?: readonly (readonly FullCourtPlayerGameStats[])[];
  opponentStats?: readonly FullCourtPlayerGameStats[];
  facts?: readonly (FullCourtAchievementFacts | undefined)[];
  lineups?: { playerIds: readonly string[]; seconds: number }[];
  margins?: readonly number[];
}): FullCourtAchievementInput['series'][number] {
  const games: FullCourtPlayoffScore[] = [];
  const total = input.userWins + input.opponentWins;
  for (let index = 0; index < total; index += 1) {
    const ordinal = index + 1;
    const userHome =
      (input.userHighSeed ?? true)
        ? [1, 2, 5, 7].includes(ordinal)
        : ![1, 2, 5, 7].includes(ordinal);
    const userWon = input.winners?.[index] ?? index < input.userWins;
    const margin = input.margins?.[index] ?? 10;
    const userPoints = userWon ? 100 + margin : 100 - margin;
    const opponentPoints = 100;
    const homePoints = userHome ? userPoints : opponentPoints;
    const awayPoints = userHome ? opponentPoints : userPoints;
    const userSide = userHome ? 'home' : 'away';
    const userStats = input.userStatsByGame?.[index] ?? input.userStats ?? [];
    const opponentStats = input.opponentStats ?? [];
    games.push({
      gameId: `fcp-${String(input.round)}-0-${String(ordinal)}`,
      dayOffset: index,
      homeTeamId: userHome ? USER : 'opp1',
      awayTeamId: userHome ? 'opp1' : USER,
      winnerTeamId: userWon ? USER : 'opp1',
      outcome: {
        kind: 'played',
        homePoints,
        awayPoints,
        playerStats: {
          home: userHome ? userStats : opponentStats,
          away: userHome ? opponentStats : userStats,
        },
        ...(input.facts?.[index] === undefined ? {} : { achievementFacts: input.facts[index] }),
        ...(input.lineups === undefined
          ? {}
          : {
              lineups: {
                version: 1,
                side: userSide,
                sampleThreshold: 100,
                lineups: input.lineups.map((lineup) => ({
                  playerIds: [...lineup.playerIds],
                  players: lineup.playerIds.map((playerId) => ({
                    playerId,
                    displayName: playerId,
                  })),
                  seconds: lineup.seconds,
                  offensivePossessions: 50,
                  defensivePossessions: 50,
                  pointsFor: 100,
                  pointsAgainst: 90,
                })),
                omitted: {
                  lineups: 0,
                  seconds: 0,
                  offensivePossessions: 0,
                  defensivePossessions: 0,
                  pointsFor: 0,
                  pointsAgainst: 0,
                },
              },
            }),
      },
    } as FullCourtPlayoffScore);
  }
  return {
    seriesId: `fcp-${String(input.round)}-0`,
    round: input.round,
    highTeamId: (input.userHighSeed ?? true) ? USER : 'opp1',
    lowTeamId: (input.userHighSeed ?? true) ? 'opp1' : USER,
    games,
  };
}

function standings(userWins = 62): FullCourtStandings {
  return {
    west: [
      { teamId: 'opp1', wins: userWins - 1, losses: 82 - (userWins - 1) },
      { teamId: USER, wins: userWins, losses: 82 - userWins },
      { teamId: 'opp2', wins: 40, losses: 42 },
    ],
    east: [{ teamId: 'opp3', wins: 40, losses: 42 }],
    qualifiedTeamIds: [USER, 'opp1', 'opp2', 'opp3'],
  } as unknown as FullCourtStandings;
}

function baseInput(overrides: Partial<FullCourtAchievementInput> = {}): FullCourtAchievementInput {
  const picks = Array.from({ length: 8 }, (_, index) => pick(index));
  return {
    draft: draft(picks),
    coaching: coaching(),
    teams: [team(USER), team('opp1'), team('opp2'), team('opp3')],
    userTeamId: USER,
    regularScores: Array.from({ length: 10 }, (_, index) => regularScore({ slot: index + 1 })),
    series: [1, 2, 3, 4].map((round) => playoffSeries({ round, userWins: 4, opponentWins: 0 })),
    standings: standings(),
    seeds: { west: [USER, 'opp1', 'opp2'], east: ['opp3'] },
    awards: awards(),
    seasonStats: {
      regular: {} as never,
      playoff: { playedGames: 16, forfeitGames: 0 },
      bench: null,
      lineups: {
        sampleThreshold: 100,
        gamesExpected: 16,
        gamesRecorded: 0,
        coverageComplete: false,
        rows: [],
        impact: [],
        impactGames: 0,
        omitted: {
          lineups: 0,
          games: 0,
          seconds: 0,
          offensivePossessions: 0,
          defensivePossessions: 0,
          pointsFor: 0,
          pointsAgainst: 0,
        },
      },
    },
    regularSeason: {
      gamesExpected: 82,
      gamesRecorded: 82,
      complete: true,
      wins: 62,
      losses: 20,
      playedGames: 82,
      forfeitGames: 0,
      forfeitsWon: 0,
      forfeitsLost: 0,
      doubleForfeits: 0,
      pointsFor: 8000,
      pointsAgainst: 7600,
      pointDifferential: 400,
    },
    bench: null,
    championTeamId: USER,
    userOutcome: 'champion',
    injuriesEnabled: false,
    ...overrides,
  };
}

function ids(input: FullCourtAchievementInput): string[] {
  return evaluateFullCourtAchievements(input).map((achievement) => achievement.id);
}

describe('evaluateFullCourtAchievements', () => {
  test('draft construction achievements', () => {
    const skeleton = baseInput({
      draft: draft(Array.from({ length: 6 }, (_, index) => pick(index))),
    });
    expect(ids(skeleton)).toContain('the-skeleton-crew');

    const nineties = baseInput({
      draft: draft(
        Array.from({ length: 8 }, (_, index) => pick(index, { overall: 80, seasonKey: '1996-97' })),
      ),
    });
    expect(ids(nineties)).toContain('the-peoples-champion');
    expect(ids(nineties)).toContain('the-last-dance');
    expect(ids(nineties)).not.toContain('the-skeleton-crew');

    const budget = baseInput({
      draft: draft(Array.from({ length: 10 }, (_, index) => pick(index, { salary: 10_000_000 }))),
      regularSeason: { ...baseInput().regularSeason, wins: 55 },
    });
    expect(ids(budget)).toContain('champagne-on-a-budget');
    expect(ids(budget)).not.toContain('the-salary-cap-is-a-suggestion');
  });

  test('roster depth and scoring distribution', () => {
    const rows = Array.from({ length: 10 }, (_, index) =>
      row(`p${String(index)}`, {
        games: 82,
        starts: index < 5 ? 82 : 0,
        mpg: 10 + index,
        ppg: index < 8 ? 10 + index : 5,
      }),
    );
    const input = baseInput({
      awards: awards(rows),
      regularSeason: { ...baseInput().regularSeason, wins: 62 },
    });
    const unlocked = ids(input);
    expect(unlocked).toContain('strength-in-numbers');
    expect(unlocked).toContain('everybody-eats');
    expect(unlocked).toContain('the-48-minute-problem');
  });

  test('48-minute problem rejects a 30+ minute player', () => {
    const rows = [row('p0', { games: 82, mpg: 31 })];
    const input = baseInput({
      awards: awards(rows),
      regularSeason: { ...baseInput().regularSeason, wins: 62 },
    });
    expect(ids(input)).not.toContain('the-48-minute-problem');
  });

  test('second unit and bench leader', () => {
    const input = baseInput({
      regularScores: Array.from({ length: 82 }, (_, index) =>
        regularScore({ slot: index + 1, benchPoints: 46 }),
      ),
      awards: awards([
        row('p1', { games: 82, starts: 0, points: 1800, ppg: 22 }),
        row('p2', { games: 82, starts: 82, points: 1500, ppg: 18 }),
      ]),
    });
    const unlocked = ids(input);
    expect(unlocked).toContain('the-second-unit');
    expect(unlocked).toContain('not-in-the-starting-five');
  });

  test('league pace, offense, defense, and blocks', () => {
    const teamsWithStats = baseInput({
      regularScores: [
        regularScore({
          slot: 1,
          userPoints: 120,
          opponentPoints: 80,
          userStats: [stats('p0', { blocks: 10 })],
          opponentStats: [stats('o0', { blocks: 1 })],
          facts: facts({ possessions: { home: 110, away: 90 } }),
        }),
        regularScore({
          slot: 2,
          userPoints: 120,
          opponentPoints: 80,
          userStats: [stats('p0', { blocks: 10 })],
          opponentStats: [stats('o0', { blocks: 1 })],
          facts: facts({ possessions: { home: 110, away: 90 } }),
        }),
      ],
      teams: [team(USER), team('opp1')],
    });
    // User pace/ORtg are highest; user DRtg is lowest because it allows 90.
    const unlocked = ids(teamsWithStats);
    expect(unlocked).toContain('seven-seconds-or-less');
    expect(unlocked).toContain('no-fly-zone');
  });

  test('death lineup and custom unit', () => {
    const unit = ['p0', 'p1', 'p2', 'p3', 'p4'];
    const input = baseInput({
      coaching: coaching({
        interfaceLevel: 'mastermind',
        rotation: {
          startingFive: unit,
          minuteTargets: Object.fromEntries(unit.map((playerId) => [playerId, 48])),
        },
        units: [{ name: 'Switch Everything', playerIds: unit }],
        rules: [
          {
            ruleId: 'close',
            kind: 'closing-lineup',
            secondsRemainingMax: 300,
            scoreMarginMax: 10,
            lineup: unit,
          },
        ],
      }),
      draft: draft([
        ...Array.from({ length: 5 }, (_, index) =>
          pick(index, { positions: index === 4 ? ['PF'] : ['SG'] }),
        ),
      ]),
      series: [
        playoffSeries({
          round: 1,
          userWins: 4,
          opponentWins: 0,
          lineups: [{ playerIds: unit, seconds: 720 }],
          facts: [facts({ usedDefensiveMatchups: true })],
        }),
        ...[2, 3, 4].map((round) => playoffSeries({ round, userWins: 4, opponentWins: 0 })),
      ],
      seasonStats: {
        ...baseInput().seasonStats,
        lineups: {
          ...baseInput().seasonStats.lineups,
          rows: [
            {
              key: [...unit].sort().join('|'),
              playerIds: unit,
              players: unit.map((playerId) => ({ playerId, displayName: playerId })),
              games: 20,
              seconds: 15_000,
              minutes: 250,
              offensivePossessions: 300,
              defensivePossessions: 300,
              pacePossessions: 300,
              pointsFor: 330,
              pointsAgainst: 300,
              netPoints: 30,
              netRatingPer100: 10,
              sampleMet: true,
              rank: 1,
            },
          ],
        },
      },
      regularScores: Array.from({ length: 20 }, (_, index) =>
        regularScore({
          slot: index + 1,
          lineups: [{ playerIds: unit, seconds: 720 }],
        }),
      ),
    });
    const unlocked = ids(input);
    expect(unlocked).toContain('death-lineup');
    expect(unlocked).toContain('out-of-the-laboratory');
    expect(unlocked).toContain('the-mastermind');
  });

  test('injury achievements', () => {
    const injured = facts({ injuredPlayerIds: { home: ['p0'], away: [] } });
    const input = baseInput({
      injuriesEnabled: true,
      regularScores: Array.from({ length: 5 }, (_, index) =>
        regularScore({ slot: index + 1, facts: injured }),
      ),
      awards: awards([
        row('p0', { games: 67 }),
        row('p1', { games: 67 }),
        row('p2', { games: 67 }),
        row('p3', { games: 82 }),
      ]),
    });
    // p0 is the highest-rated pick and is injured for five straight wins.
    expect(ids(input)).toContain('next-man-up');
  });

  test('hospital ring, load management, and iron curtain', () => {
    const hospital = baseInput({
      injuriesEnabled: true,
      regularScores: Array.from({ length: 82 }, (_, index) =>
        regularScore({
          slot: index + 1,
          facts: facts({
            injuredPlayerIds: {
              home: index < 15 ? ['p0', 'p1', 'p2'] : [],
              away: [],
            },
          }),
        }),
      ),
      awards: awards([
        row('p0', { games: 67, starts: 82, mpg: 30 }),
        row('p1', { games: 67, starts: 82, mpg: 30 }),
        row('p2', { games: 67, starts: 82, mpg: 30 }),
        row('p3', { games: 82, starts: 82, mpg: 30 }),
        row('p4', { games: 82, starts: 82, mpg: 30 }),
      ]),
    });
    expect(ids(hospital)).toContain('the-hospital-ring');

    const loadManaged = baseInput({
      injuriesEnabled: true,
      regularSeason: { ...baseInput().regularSeason, wins: 65, losses: 17 },
    });
    expect(ids(loadManaged)).toContain('load-managed-to-perfection');
  });

  test('running on fumes and six fouls', () => {
    const input = baseInput({
      teams: [team(USER, 6), team('opp1')],
      regularScores: [
        regularScore({
          slot: 1,
          facts: facts({
            overtimePeriods: 2,
            injuredPlayerIds: { home: ['p0'], away: [] },
          }),
          userStats: [
            stats('p1', { started: true, fouls: 6 }),
            stats('p2', { started: true, fouls: 6 }),
            stats('p3'),
            stats('p4'),
            stats('p5'),
          ],
        }),
      ],
    });
    const unlocked = ids(input);
    expect(unlocked).toContain('running-on-fumes');
    expect(unlocked).toContain('six-fouls-zero-problems');
  });

  test('willis reed and show goes on', () => {
    const input = baseInput({
      injuriesEnabled: true,
      awards: awards([row('p0', { games: 82, points: 2000 })]),
      series: [
        playoffSeries({
          round: 4,
          userWins: 4,
          opponentWins: 0,
          userStats: [stats('p0', { points: 30 })],
          facts: [
            facts({ injuredPlayerIds: { home: ['p0'], away: [] } }),
            facts(),
            facts(),
            facts(),
          ],
        }),
      ],
    });
    expect(ids(input)).toContain('the-willis-reed-moment');

    const show = baseInput({
      injuriesEnabled: true,
      awards: awards([row('p0', { games: 82, points: 2000 })]),
      series: [
        playoffSeries({
          round: 1,
          userWins: 4,
          opponentWins: 0,
          facts: Array.from({ length: 4 }, () =>
            facts({ injuredPlayerIds: { home: ['p0'], away: ['p0'] } }),
          ),
        }),
      ],
    });
    expect(ids(show)).toContain('the-show-goes-on');
  });

  test('championship series achievements', () => {
    const perfect = baseInput({
      regularSeason: {
        ...baseInput().regularSeason,
        wins: 82,
        losses: 0,
      },
      series: [1, 2, 3, 4].map((round) => playoffSeries({ round, userWins: 4, opponentWins: 0 })),
    });
    expect(ids(perfect)).toContain('98-0-the-untouchables');

    const rockets = baseInput({
      seeds: { west: ['a', 'b', 'c', 'd', 'e', USER], east: [] },
      series: [1, 2, 3, 4].map((round) =>
        playoffSeries({ round, userWins: 4, opponentWins: 0, userHighSeed: false }),
      ),
    });
    expect(ids(rockets)).toContain('the-1995-rockets');

    const road = baseInput({
      series: [1, 2, 3, 4].map((round) => playoffSeries({ round, userWins: 4, opponentWins: 1 })),
    });
    expect(ids(road)).toContain('road-warriors');

    const comeback = baseInput({
      series: [
        playoffSeries({
          round: 1,
          userWins: 4,
          opponentWins: 3,
          facts: [
            facts({ largestDeficit: { home: 25, away: 0 } }),
            facts(),
            facts(),
            facts(),
            facts(),
            facts(),
            facts(),
          ],
        }),
      ],
    });
    expect(ids(comeback)).toContain('the-resurrection');

    const lightsOut = baseInput({
      series: [
        playoffSeries({
          round: 4,
          userWins: 4,
          opponentWins: 0,
          margins: [40, 10, 10, 10],
        }),
      ],
    });
    expect(ids(lightsOut)).toContain('lights-out');
  });

  test('no VIP section requires playoff minutes from every drafted player', () => {
    const picks = Array.from({ length: 8 }, (_, index) => pick(index));
    const userStats = picks.map((entry) =>
      stats(entry.player.playerId, { seconds: 720, points: 10 }),
    );
    const input = baseInput({
      draft: draft(picks),
      series: [1, 2, 3, 4].map((round) =>
        playoffSeries({ round, userWins: 4, opponentWins: 0, userStats }),
      ),
    });
    expect(ids(input)).toContain('no-vip-section');
  });

  test('twin towers, triangle, expendables, and pass the rock', () => {
    const picks = [
      pick(0, { overall: 90 }),
      pick(1, { overall: 90 }),
      pick(2, { overall: 90 }),
      ...Array.from({ length: 5 }, (_, index) => pick(index + 3, { overall: 70 })),
    ];
    const rows = [
      row('p0', { games: 82, ppg: 22, rpg: 10, bpg: 2 }),
      row('p1', { games: 82, ppg: 21, rpg: 10, bpg: 2 }),
      row('p2', { games: 82, ppg: 20, rpg: 5, bpg: 0.5 }),
      ...Array.from({ length: 5 }, (_, index) =>
        row(`p${String(index + 3)}`, { games: 82, ppg: 4, mpg: 10 }),
      ),
    ];
    const userStats = [
      stats('p0', { points: 20, assists: 30 }),
      stats('p1', { points: 20, assists: 0 }),
      stats('p2', { points: 20, assists: 0 }),
      ...Array.from({ length: 5 }, (_, index) =>
        stats(`p${String(index + 3)}`, { points: 4, assists: 0 }),
      ),
    ];
    const input = baseInput({
      draft: draft(picks),
      awards: awards(rows),
      regularScores: Array.from({ length: 41 }, (_, index) =>
        regularScore({ slot: index + 1, userStats }),
      ),
      regularSeason: { ...baseInput().regularSeason, wins: 62, losses: 20 },
    });
    const unlocked = ids(input);
    expect(unlocked).toContain('twin-towers');
    expect(unlocked).toContain('the-triangle-offense');
    expect(unlocked).toContain('the-expendables');
    expect(unlocked).toContain('pass-the-rock');
  });

  test('pick your poison counts distinct playoff scoring leaders', () => {
    const userStatsByGame = Array.from({ length: 6 }, (_, index) => [
      stats(`p${String(index)}`, { points: 30 }),
    ]);
    const input = baseInput({
      series: [
        playoffSeries({
          round: 1,
          userWins: 4,
          opponentWins: 2,
          userStatsByGame,
        }),
      ],
    });
    expect(ids(input)).toContain('pick-your-poison');
  });

  test('sixth sense needs one player to win both awards', () => {
    const sixth = row('p0');
    const input = baseInput({
      awards: awards([sixth], {
        sixthMan: {
          ...emptyAward('sixth-man'),
          winner: { player: sixth, score: 1, summary: '' },
        },
        finalsMvp: {
          ...emptyAward('finals-mvp'),
          winner: { player: sixth, score: 1, summary: '' },
        },
      }),
    });
    expect(ids(input)).toContain('the-sixth-sense');
  });

  test('diamond in the rough and the thirty million bench', () => {
    const diamondPicks = [
      pick(0, { salary: 1_000_000 }),
      ...Array.from({ length: 7 }, (_, index) => pick(index + 1, { salary: 10_000_000 })),
    ];
    const diamond = baseInput({
      draft: draft(diamondPicks),
      series: [
        playoffSeries({
          round: 1,
          userWins: 4,
          opponentWins: 0,
          userStats: [stats('p0', { points: 30 })],
        }),
      ],
    });
    expect(ids(diamond)).toContain('the-diamond-in-the-rough');

    const benchPicks = [
      ...Array.from({ length: 5 }, (_, index) => pick(index, { salary: 30_000_000 })),
      ...Array.from({ length: 3 }, (_, index) => pick(index + 5, { salary: 5_000_000 })),
    ];
    const benchRows = [
      ...Array.from({ length: 5 }, (_, index) =>
        row(`p${String(index)}`, { games: 82, starts: 82 }),
      ),
      ...Array.from({ length: 3 }, (_, index) =>
        row(`p${String(index + 5)}`, { games: 82, starts: 0 }),
      ),
    ];
    const bench = baseInput({
      draft: draft(benchPicks),
      awards: awards(benchRows),
      regularScores: Array.from({ length: 41 }, (_, index) =>
        regularScore({ slot: index + 1, benchPoints: 30 }),
      ),
    });
    expect(ids(bench)).toContain('the-30-million-bench');
  });

  test('never say die, nobody believed, and not today history', () => {
    const comeback = baseInput({
      series: [1, 2, 3, 4].map((round) =>
        playoffSeries({
          round,
          userWins: 4,
          opponentWins: 3,
          winners: [false, false, false, true, true, true, true],
        }),
      ),
    });
    expect(ids(comeback)).toContain('never-say-die');

    const slowStart = baseInput({
      regularScores: Array.from({ length: 20 }, (_, index) =>
        regularScore({ slot: index + 1, userWon: index < 5 }),
      ),
    });
    expect(ids(slowStart)).toContain('nobody-believed');

    const giant = baseInput({
      standings: {
        ...standings(),
        west: [
          { teamId: 'opp1', wins: 72, losses: 10 },
          { teamId: USER, wins: 62, losses: 20 },
        ],
      } as unknown as FullCourtStandings,
    });
    expect(ids(giant)).toContain('not-today-history');
  });

  test('iron curtain requires opening-night starters to play every game', () => {
    const starterRows = ['p0', 'p1', 'p2', 'p3', 'p4'].map((playerId) =>
      row(playerId, { games: 82, starts: 82 }),
    );
    const openingStats = ['p0', 'p1', 'p2', 'p3', 'p4'].map((playerId) =>
      stats(playerId, { started: true, seconds: 2400 }),
    );
    const input = baseInput({
      draft: draft(Array.from({ length: 5 }, (_, index) => pick(index))),
      awards: awards(starterRows),
      regularScores: Array.from({ length: 82 }, (_, index) =>
        regularScore({
          slot: index + 1,
          userStats: index === 0 ? openingStats : [],
        }),
      ),
    });
    expect(ids(input)).toContain('the-iron-curtain');
  });

  test('awards, grand slam, and front office', () => {
    const sixth = row('p0', { teamId: USER });
    const mvp = row('p1', { teamId: USER });
    const dpoy = row('p2', { teamId: USER });
    const finals = row('p3', { teamId: USER });
    const input = baseInput({
      awards: awards([sixth, mvp, dpoy, finals], {
        sixthMan: { ...emptyAward('sixth-man'), winner: { player: sixth, score: 1, summary: '' } },
        mvp: { ...emptyAward('mvp'), winner: { player: mvp, score: 1, summary: '' } },
        dpoy: { ...emptyAward('dpoy'), winner: { player: dpoy, score: 1, summary: '' } },
        finalsMvp: {
          ...emptyAward('finals-mvp'),
          winner: { player: finals, score: 1, summary: '' },
        },
      }),
      draft: draft(Array.from({ length: 11 }, (_, index) => pick(index, { salary: 20_000_000 }))),
    });
    const unlocked = ids(input);
    expect(unlocked).toContain('the-grand-slam');
    expect(unlocked).toContain('the-salary-cap-is-a-suggestion');
    expect(unlocked).not.toContain('the-sixth-sense');
  });
});

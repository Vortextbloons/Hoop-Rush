import { describe, expect, test } from 'bun:test';
import {
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  type HotSeatPlayer,
  type HotSeatState,
  type Position,
} from '@hoop-rush/data-contracts';
import {
  flavorMapOf,
  recordBookLinesOf,
  standingsTellOf,
  teamFlavorOf,
} from './hot-seat-flavor.ts';

const USER = 'celtics';
const RIVAL = 'lakers';

type PlayerOverrides = {
  readonly id?: string;
  readonly teamId?: string;
  readonly primary?: Position;
  readonly overall?: number;
  readonly age?: number;
  readonly starPatience?: number;
  readonly ratings?: Partial<typeof SIMULATION_RATINGS>;
  readonly tendencies?: Partial<typeof SIMULATION_TENDENCIES>;
  readonly contract?: Record<string, unknown>;
  readonly identity?: Record<string, unknown> | null;
  readonly heightInches?: number | null;
  readonly draftYear?: number | null;
  readonly historicalMpg?: number;
  readonly developmentHistory?: readonly Record<string, unknown>[];
  readonly rosterSlot?: string;
};

function makePlayer(overrides: PlayerOverrides): HotSeatPlayer {
  const primary = overrides.primary ?? 'SF';
  const id = overrides.id ?? 'player';
  return {
    playerId: id,
    playerVersionId: `v-${id}`,
    displayName: `Player ${id}`,
    teamId: overrides.teamId ?? USER,
    age: overrides.age ?? 27,
    positions: { primary, secondary: [], playable: [primary] },
    heightInches: overrides.heightInches ?? 80,
    weightLbs: 210,
    summaryRatings: {
      overallRating: overrides.overall ?? 78,
      offenseRating: 78,
      defenseRating: 78,
    },
    detailedRatings: { ...SIMULATION_RATINGS, ...overrides.ratings },
    tendencies: { ...SIMULATION_TENDENCIES, ...overrides.tendencies },
    stamina: { rating: 80, historicalMpg: overrides.historicalMpg ?? 24, derivationVersion: 'v1' },
    durability: { rating: 80, derivationVersion: 'v1' },
    isRookie: false,
    draftYear: overrides.draftYear ?? null,
    trajectory: 'steady',
    peakOverall: 80,
    potentialOverall: 82,
    starPatience: overrides.starPatience ?? 80,
    contract: {
      salaryDollars: 5_000_000,
      yearsRemaining: 3,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      ...overrides.contract,
    },
    ...(overrides.identity === null || overrides.identity === undefined
      ? {}
      : { identity: overrides.identity }),
    ...(overrides.developmentHistory === undefined
      ? {}
      : { developmentHistory: overrides.developmentHistory }),
    ...(overrides.rosterSlot === undefined ? {} : { rosterSlot: overrides.rosterSlot }),
  } as unknown as HotSeatPlayer;
}

function cohort(prefix: string, primary: Position, count: number, teamId: string): HotSeatPlayer[] {
  return Array.from({ length: count }, (_, index) =>
    makePlayer({
      id: `${prefix}-${String(index)}`,
      teamId,
      primary,
      overall: 70,
      ratings: {
        perimeterDefense: 62,
        defensiveIq: 62,
        threePoint: 62,
        midrange: 62,
        steal: 60,
      },
      tendencies: { threePointRate: 20, usageRate: 16, stealAttemptRate: 8 },
    }),
  );
}

function makeState(players: HotSeatPlayer[], extra: Record<string, unknown> = {}): HotSeatState {
  return {
    userTeamId: USER,
    seasonKey: '2026-27',
    seasonYear: 2026,
    header: { startedSeasonYear: 2026 },
    players,
    freeAgentPlayers: [],
    teams: [
      { teamId: USER, displayName: 'Boston Celtics', abbreviation: 'BOS', conference: 'east' },
      { teamId: RIVAL, displayName: 'Los Angeles Lakers', abbreviation: 'LAL', conference: 'west' },
    ],
    draftAssets: [],
    frozenFirstRoundPicks: [],
    injuryEvents: [],
    offseason: null,
    season: { games: [], playerStats: [], completedRegularSlots: 0 },
    ...extra,
  } as unknown as HotSeatState;
}

const stopperIdentity = {
  archetypeDetail: 'Long Two-Way Wing',
  originLabel: 'One-and-done · Duke',
  bodyType: 'long',
  wingspanInches: 88,
  combine: {
    verticalInches: 34,
    laneAgilitySeconds: 11,
    threeQuarterSprintSeconds: 3.1,
    benchPressReps: 12,
    wingspanInches: 88,
    standingReachInches: 110,
  },
  strengths: ['Perimeter defense'],
  weaknesses: ['Ball security'],
  swingSkill: 'Pull-up jumper',
  workEthicTier: 'driven',
  workEthicScore: 78,
  characterTier: 'leader',
  characterScore: 84,
  coachabilityScore: 80,
  competitivenessScore: 88,
  injuryHistoryTier: 'clean',
  injuryHistoryNote: 'No missed time',
  injuryGamesMissed: 0,
  traits: ['gym-rat', 'two-way-motor'],
};

const wingRatings = {
  perimeterDefense: 90,
  defensiveIq: 82,
  threePoint: 86,
  midrange: 70,
  steal: 68,
};
const wingTendencies = { threePointRate: 55, usageRate: 19, stealAttemptRate: 35 };

function heroState(extraHero: PlayerOverrides = {}): { state: HotSeatState; hero: HotSeatPlayer } {
  const hero: HotSeatPlayer = makePlayer({
    id: 'hero',
    primary: 'SF',
    overall: 84,
    heightInches: 82,
    ratings: wingRatings,
    tendencies: wingTendencies,
    ...extraHero,
  });
  const players = [
    hero,
    ...cohort('g', 'PG', 22, USER),
    ...cohort('w', 'SF', 22, USER),
    ...cohort('b', 'C', 22, RIVAL),
  ];
  return { state: makeState(players), hero };
}

describe('player flavor', () => {
  test('identity archetype wins and persona fields surface humanized', () => {
    const { state, hero } = heroState({ identity: stopperIdentity });
    const flavor = flavorMapOf(state).get(hero.playerId);
    expect(flavor?.archetype).toBe('Long Two-Way Wing');
    expect(flavor?.archetypeIsIdentity).toBe(true);
    expect(flavor?.identity?.originLabel).toBe('One-and-done · Duke');
    expect(flavor?.identity?.bodyTypeLabel).toBe('Long');
    expect(flavor?.identity?.traits).toEqual(['Gym rat', 'Two-way motor']);
    expect(flavor?.identity?.swingSkill).toBe('Pull-up jumper');
    expect(flavor?.physicalTell).toContain('plays big');
  });

  test('historical players derive archetype, chips, and summary from ratings', () => {
    const { state, hero } = heroState();
    const flavor = flavorMapOf(state).get(hero.playerId);
    expect(flavor?.archetypeIsIdentity).toBe(false);
    expect(flavor?.archetype).toContain('wing');
    expect(flavor?.chips[0]?.label).toBe('Perimeter stopper');
    expect(flavor?.chips[0]?.tone).toBe('good');
    expect(flavor?.summary).toContain('Leans on');
    expect(flavor?.topTrait).toBe('Perimeter stopper');
    expect(flavor?.identity).toBeNull();
  });

  test('contract tells cover rookie pick, prove-it year, raise, and no-trade clause', () => {
    const rookie = heroState({
      contract: { rookieScale: true, rookieScalePick: 7, yearsRemaining: 2 },
      draftYear: 2024,
    });
    const rookieFlavor = flavorMapOf(rookie.state).get(rookie.hero.playerId);
    expect(rookieFlavor?.contractTells).toContain('#7 pick, 2024 · rookie scale');

    const { state, hero } = heroState({
      contract: {
        salaryDollars: 12_000_000,
        yearsRemaining: 1,
        noTradeClause: true,
        salaryScheduleDollars: [12_000_000, 14_000_000],
      },
    });
    const flavor = flavorMapOf(state).get(hero.playerId);
    expect(flavor?.contractTells[0]).toContain('Prove-it year');
    expect(flavor?.contractTells).toContain('No-trade clause');
    expect(flavor?.contractTell).toContain('Prove-it year');
  });

  test('mood tell only applies to user-team players below the patience line', () => {
    const user = heroState({ starPatience: 50 });
    expect(flavorMapOf(user.state).get(user.hero.playerId)?.moodTell).toBe('Restless');

    const rival = heroState({ starPatience: 40 });
    const rivalPlayers = rival.state.players.map((player) =>
      player.playerId === rival.hero.playerId
        ? { ...player, teamId: RIVAL as HotSeatPlayer['teamId'] }
        : player,
    );
    const rivalState = makeState(rivalPlayers);
    expect(flavorMapOf(rivalState).get(rival.hero.playerId)?.moodTell).toBeNull();
  });

  test('role and option tells read projection and team usage rank', () => {
    const { state, hero } = heroState({
      tendencies: { ...wingTendencies, usageRate: 31 },
    });
    const projection = new Map([[hero.playerId, { starter: false, projectedMinutes: 28 }]]);
    const flavor = flavorMapOf(state, projection).get(hero.playerId);
    expect(flavor?.roleTell).toBe('Key reserve · 28 projected min');
    expect(flavor?.optionTell).toBe('#1 option');
  });

  test('development tell flags the first drop after steady gains', () => {
    const { state, hero } = heroState({
      overall: 80,
      developmentHistory: [
        {
          seasonYear: 2024,
          seasonKey: '2024-25',
          age: 25,
          overall: 78,
          offense: 78,
          defense: 78,
          potentialOverall: 84,
        },
        {
          seasonYear: 2025,
          seasonKey: '2025-26',
          age: 26,
          overall: 80,
          offense: 80,
          defense: 80,
          potentialOverall: 84,
        },
      ],
    });
    expect(flavorMapOf(state).get(hero.playerId)?.developmentTell).toBe('Held steady last summer');

    const dropped = heroState({
      overall: 77,
      developmentHistory: [
        {
          seasonYear: 2024,
          seasonKey: '2024-25',
          age: 25,
          overall: 78,
          offense: 78,
          defense: 78,
          potentialOverall: 84,
        },
        {
          seasonYear: 2025,
          seasonKey: '2025-26',
          age: 26,
          overall: 80,
          offense: 80,
          defense: 80,
          potentialOverall: 84,
        },
      ],
    });
    expect(flavorMapOf(dropped.state).get(dropped.hero.playerId)?.developmentTell).toBe(
      '−3 last summer · first drop',
    );
  });

  test('historical workload tell needs a draft year and no generated identity', () => {
    const { state, hero } = heroState({ draftYear: 2020, historicalMpg: 34 });
    expect(flavorMapOf(state).get(hero.playerId)?.historicalMpgTell).toContain('34 MPG');

    const generated = heroState({ draftYear: 2020, historicalMpg: 34, identity: stopperIdentity });
    expect(flavorMapOf(generated.state).get(generated.hero.playerId)?.historicalMpgTell).toBeNull();
  });
});

describe('standings tells', () => {
  const row = (teamId: string, seed: number, wins: number, losses: number) => ({
    teamId,
    seed,
    wins,
    losses,
    gamesPlayed: wins + losses,
    abbreviation: teamId.slice(0, 3).toUpperCase(),
  });

  test('clinched, eliminated, chase, and pace reads', () => {
    const clinched = [
      row('a', 1, 60, 10),
      row('b', 2, 58, 12),
      row('c', 3, 57, 13),
      row('d', 4, 56, 14),
      row('e', 5, 55, 15),
      row('user', 6, 55, 15),
      row('g', 7, 40, 30),
      row('h', 8, 30, 40),
    ];
    expect(standingsTellOf(clinched, 'user')).toBe('Clinched a top-6 seed');

    const eliminated = [
      row('a', 1, 60, 10),
      row('b', 2, 58, 12),
      row('c', 3, 57, 13),
      row('d', 4, 56, 14),
      row('e', 5, 55, 15),
      row('f', 6, 50, 20),
      row('user', 8, 10, 60),
    ];
    expect(standingsTellOf(eliminated, 'user')).toBe('Top-6 seed out of reach');

    const chasing = [row('a', 1, 50, 20), row('f', 6, 40, 30), row('user', 8, 38, 32)];
    expect(standingsTellOf(chasing, 'user')).toBe('2.0 GB of the 6th seed');

    const pace = [row('user', 4, 25, 15)];
    expect(standingsTellOf(pace, 'user')).toBe('51-win pace');
    expect(standingsTellOf([], 'user')).toBeNull();
  });
});

describe('team flavor', () => {
  test('construction line surfaces frozen picks and roster holes', () => {
    const players = [
      makePlayer({ id: 'u-sf-1', primary: 'SF', age: 27 }),
      makePlayer({ id: 'u-sf-2', primary: 'SF', age: 27 }),
      makePlayer({ id: 'u-pf-1', primary: 'PF', age: 27 }),
      makePlayer({ id: 'u-c-1', primary: 'C', age: 27 }),
      makePlayer({ id: 'u-c-2', primary: 'C', age: 27 }),
      makePlayer({ id: 'u-c-3', primary: 'C', age: 27 }),
      ...Array.from({ length: 6 }, (_, index) =>
        makePlayer({ id: `r-${String(index)}`, teamId: RIVAL, primary: 'SG', age: 29 }),
      ),
    ];
    const state = makeState(players, {
      frozenFirstRoundPicks: [{ originalTeamId: USER, draftYear: 2028 }],
    });
    const flavor = teamFlavorOf(state, USER);
    expect(flavor.identityLine).toBeNull();
    expect(flavor.constructionLine).toContain("Frozen '28 first (2nd-apron penalty)");
    expect(flavor.constructionLine).toContain('3 true centers');
  });
});

describe('record-book lines', () => {
  test('biggest comeback and streak read from franchise games', () => {
    const game = (
      id: string,
      dayOffset: number,
      homePoints: number,
      awayPoints: number,
      deficitHome = 0,
    ) => ({
      gameId: id,
      phase: 'regular',
      slot: dayOffset,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset,
      homeTeamId: USER,
      awayTeamId: RIVAL,
      homePoints,
      awayPoints,
      overtimePeriods: 0,
      largestDeficit: { home: deficitHome, away: 0 },
    });
    const state = makeState([], {
      season: {
        games: [game('g1', 0, 110, 100, 18), game('g2', 1, 105, 99), game('g3', 2, 101, 90)],
        playerStats: [],
        completedRegularSlots: 3,
      },
    });
    const lines = recordBookLinesOf(state);
    expect(lines[0]?.label).toBe('Biggest comeback');
    expect(lines[0]?.text).toContain('Down 18 vs LAL');
    expect(lines.some((line) => line.text === '3 straight wins')).toBe(true);
    expect(recordBookLinesOf(makeState([]))).toEqual([]);
  });
});

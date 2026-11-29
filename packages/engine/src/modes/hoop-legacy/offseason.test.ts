import { describe, expect, it } from 'bun:test';
import {
  HOOP_LEGACY_DRAFT_CLASS_SIZE,
  REQUIRED_RATING_KEYS,
  franchiseIdSchema,
  idSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedSchema,
  type HoopLegacyPlayerTotals,
  type Position,
  type SeasonKey,
  type Seed,
  type SimulationPlayer,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { buildSimulationPlayer, seedFromString } from '@hoop-rush/test-fixtures';
import { createHoopLegacyFreeAgentOffers } from './free-agency.ts';
import {
  HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE,
  nextHoopLegacySeasonKey,
  runHoopLegacyOffseason,
} from './offseason.ts';
import {
  hoopLegacyPersonId,
  hoopLegacyRosterIsLegal,
  type HoopLegacyPlayerEdition,
  type HoopLegacyRosterPlayer,
  type HoopLegacyRosterTeam,
} from './roster-moves.ts';

const SEASON_KEY = seasonKeySchema.parse('2025-26');
const PRIOR_SEASON_KEY = seasonKeySchema.parse('2024-25');
const POSITION_CYCLE: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function ratingsAt(value: number): SimulationRatings {
  return Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, value])) as SimulationRatings;
}

function statsFor(overall: number, index: number): HoopLegacyPlayerTotals {
  const points = 180 + overall * 8 + index * 3;
  const rebounds = 90 + Math.round(overall * 2.2);
  const assists = 60 + Math.round(overall * 1.8);
  return {
    gamesPlayed: 62,
    gamesStarted: index < 5 ? 62 : 8,
    seconds: 62 * (index < 5 ? 32 : 16) * 60,
    points,
    rebounds,
    offRebounds: Math.round(rebounds * 0.22),
    defRebounds: rebounds - Math.round(rebounds * 0.22),
    assists,
    steals: 40 + index,
    blocks: 25 + index,
    turnovers: 80 + index,
    fouls: 110,
    fgm: Math.round(points * 0.42),
    fga: Math.round(points * 0.92),
    tpm: Math.round(points * 0.1),
    tpa: Math.round(points * 0.28),
    ftm: Math.round(points * 0.18),
    fta: Math.round(points * 0.23),
  };
}

function priorEdition(input: {
  readonly seasonKey: SeasonKey;
  readonly franchiseId: string;
  readonly playerId: string;
  readonly personId: string;
  readonly age: number;
  readonly overall: number;
  readonly stats: HoopLegacyPlayerTotals;
}): HoopLegacyPlayerEdition {
  return {
    seasonKey: input.seasonKey,
    franchiseId: input.franchiseId,
    playerId: playerIdSchema.parse(input.playerId),
    personId: idSchema.parse(input.personId),
    overall: input.overall,
    age: input.age,
    ratings: ratingsAt(input.overall),
    regularSeason: input.stats,
    playerVersionId: playerVersionId(input.playerId, input.franchiseId, '2020s', input.seasonKey),
  };
}

function buildLeague(input: {
  readonly seed: Seed;
  readonly seasonKey: SeasonKey;
  readonly rosterSize?: number;
  readonly contractYears?: number;
}): readonly HoopLegacyRosterTeam[] {
  const rosterSize = input.rosterSize ?? 16;
  const contractYears = input.contractYears ?? 2;
  return Array.from({ length: 30 }, (_, teamIndex) => {
    const franchiseId = franchiseIdSchema.parse(`team-${String(teamIndex).padStart(2, '0')}`);
    const roster = Array.from({ length: rosterSize }, (_, index) => {
      const playerId = playerIdSchema.parse(
        `p-off-${String(teamIndex).padStart(2, '0')}-${String(index).padStart(2, '0')}`,
      );
      const position = POSITION_CYCLE[index % POSITION_CYCLE.length] ?? 'SF';
      const age = 19 + ((teamIndex * 7 + index * 3) % 26);
      const overall = 58 + ((teamIndex * 11 + index * 5) % 30);
      const personId = hoopLegacyPersonId(input.seed, playerId);
      const stats = statsFor(overall, index);
      const player: SimulationPlayer = buildSimulationPlayer({
        playerId,
        playerVersionId: playerVersionId(playerId, franchiseId, '2020s', input.seasonKey),
        displayName: `League Player ${String(teamIndex)}-${String(index)}`,
        positions: [position],
        overall,
        ratings: ratingsAt(overall),
        tendencies: {
          ...buildSimulationPlayer().tendencies,
          usageRate: index < 5 ? 26 : 18,
        },
      });
      return {
        player,
        personId,
        age,
        contract: {
          yearsRemaining: contractYears,
          annualSalary: 900_000 + overall * 45_000,
        },
        seasonStats: stats,
        role:
          index < 5
            ? { assignment: 'starter' as const, minutesPerGame: 32 }
            : index < 10
              ? { assignment: 'rotation' as const, minutesPerGame: 22 }
              : { assignment: 'bench' as const, minutesPerGame: 12 },
        potentialOverall: Math.min(
          99,
          overall + (age <= 23 ? 12 : age <= 27 ? 6 : age <= 30 ? 2 : 0),
        ),
        editions: [
          priorEdition({
            seasonKey: PRIOR_SEASON_KEY,
            franchiseId,
            playerId,
            personId,
            age: age - 1,
            overall: Math.max(40, overall - 1),
            stats,
          }),
        ],
        availability: { playerId, available: true },
      } satisfies HoopLegacyRosterPlayer;
    });
    return { franchiseId, roster };
  });
}

function withPlayer(
  teams: readonly HoopLegacyRosterTeam[],
  teamIndex: number,
  playerIndex: number,
  player: HoopLegacyRosterPlayer,
): readonly HoopLegacyRosterTeam[] {
  return teams.map((team, index) =>
    index === teamIndex
      ? {
          ...team,
          roster: team.roster.map((candidate, candidateIndex) =>
            candidateIndex === playerIndex ? player : candidate,
          ),
        }
      : team,
  );
}

function customPlayer(input: {
  readonly seed: Seed;
  readonly franchiseId: string;
  readonly playerId: string;
  readonly age: number;
  readonly overall: number;
  readonly contractYears?: number;
  readonly availability?: HoopLegacyRosterPlayer['availability'];
}): HoopLegacyRosterPlayer {
  const playerId = playerIdSchema.parse(input.playerId);
  const personId = hoopLegacyPersonId(input.seed, playerId);
  const stats = statsFor(input.overall, 0);
  return {
    player: buildSimulationPlayer({
      playerId,
      playerVersionId: playerVersionId(playerId, input.franchiseId, '2020s', SEASON_KEY),
      displayName: `Custom ${input.playerId}`,
      positions: ['PG', 'SG', 'SF'],
      overall: input.overall,
      ratings: ratingsAt(input.overall),
    }),
    personId,
    age: input.age,
    contract: {
      yearsRemaining: input.contractYears ?? 3,
      annualSalary: 12_000_000,
    },
    seasonStats: stats,
    role: { assignment: 'starter', minutesPerGame: 32 },
    potentialOverall: Math.min(99, input.overall + 5),
    editions: [
      priorEdition({
        seasonKey: PRIOR_SEASON_KEY,
        franchiseId: input.franchiseId,
        playerId,
        personId,
        age: input.age - 1,
        overall: input.overall,
        stats,
      }),
    ],
    availability: input.availability ?? { playerId, available: true },
  };
}

function findRosterPlayer(
  teams: readonly HoopLegacyRosterTeam[],
  playerId: string,
): { readonly team: HoopLegacyRosterTeam; readonly player: HoopLegacyRosterPlayer } | null {
  for (const team of teams) {
    const player = team.roster.find((candidate) => candidate.player.playerId === playerId);
    if (player !== undefined) return { team, player };
  }
  return null;
}

function leaguePlayerIds(teams: readonly HoopLegacyRosterTeam[]): string[] {
  return teams.flatMap((team) => team.roster.map((player) => player.player.playerId));
}

function lebronSnapshot(seed: Seed, franchiseId: string): HoopLegacyRosterPlayer {
  const playerId = playerIdSchema.parse('p-lebron-2021-22');
  const personId = hoopLegacyPersonId(seed, playerId);
  const stats = {
    gamesPlayed: 56,
    gamesStarted: 56,
    seconds: 2084 * 60,
    points: 1695,
    rebounds: 459,
    offRebounds: 63,
    defRebounds: 396,
    assists: 349,
    steals: 73,
    blocks: 59,
    turnovers: 196,
    fouls: 121,
    fgm: 640,
    fga: 1221,
    tpm: 161,
    tpa: 448,
    ftm: 254,
    fta: 336,
  } satisfies HoopLegacyPlayerTotals;
  const ratings = {
    ...ratingsAt(82),
    ballHandling: 96,
    passing: 94,
    offensiveIq: 96,
    defensiveIq: 88,
    perimeterDefense: 84,
    speed: 88,
    strength: 93,
    vertical: 84,
    threePoint: 84,
    insideScoring: 96,
  };
  const player: SimulationPlayer = buildSimulationPlayer({
    playerId,
    playerVersionId: playerVersionId(playerId, franchiseId, '2020s', '2021-22'),
    displayName: 'LeBron James',
    positions: ['SF', 'PF', 'PG', 'SG'],
    overall: 91,
    ratings,
    tendencies: {
      ...buildSimulationPlayer().tendencies,
      usageRate: 31.7,
      passRate: 29,
      threePointRate: 36,
      rimFrequency: 42,
    },
  });
  return {
    player,
    personId,
    age: 37,
    contract: { yearsRemaining: 4, annualSalary: 30_000_000 },
    seasonStats: stats,
    role: { assignment: 'starter', minutesPerGame: 37.2 },
    potentialOverall: 100,
    editions: [
      {
        seasonKey: PRIOR_SEASON_KEY,
        franchiseId,
        playerId,
        personId,
        playerVersionId: playerVersionId(playerId, franchiseId, '2020s', PRIOR_SEASON_KEY),
        age: 36,
        overall: 92,
        ratings,
        regularSeason: stats,
      },
    ],
    availability: { playerId, available: true },
  };
}

describe('hoop legacy offseason lifecycle', () => {
  it('keeps 30 legal, population-stable rosters across 10 seeded turnover cycles', () => {
    const seed = seedSchema.parse(seedFromString('hoop-legacy-offseason-ten'));
    let teams = buildLeague({ seed, seasonKey: SEASON_KEY, rosterSize: 18 });
    let seasonKey = SEASON_KEY;
    let rookieSignings = 0;
    let freeAgentSignings = 0;
    let retirements = 0;
    let expirations = 0;

    for (let cycle = 0; cycle < 10; cycle += 1) {
      const inputCount = teams.reduce((total, team) => total + team.roster.length, 0);
      const result = runHoopLegacyOffseason({ seed, seasonKey, teams });
      expect(result.teams).toHaveLength(30);
      expect(result.editions).toHaveLength(inputCount);
      expect(result.nextSeasonKey).toBe(nextHoopLegacySeasonKey(seasonKey));

      const ids = new Set<string>();
      const personIds = new Set<string>();
      for (const team of result.teams) {
        expect(team.roster).toHaveLength(HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE);
        expect(hoopLegacyRosterIsLegal(team.roster.map((player) => player.player))).toBe(true);
        for (const player of team.roster) {
          expect(ids.has(player.player.playerId)).toBe(false);
          ids.add(player.player.playerId);
          expect(personIds.has(player.personId)).toBe(false);
          personIds.add(player.personId);
          expect(player.contract.yearsRemaining).toBeGreaterThanOrEqual(1);
          const editions = player.editions ?? [];
          if (editions.length > 0) {
            expect(editions[editions.length - 1]?.seasonKey).toBe(seasonKey);
          }
        }
      }
      expect(ids.size).toBe(30 * HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE);
      expect(personIds.size).toBe(30 * HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE);
      expect(new Set(leaguePlayerIds(result.teams)).size).toBe(
        leaguePlayerIds(result.teams).length,
      );

      rookieSignings += result.moves.filter((move) => move.kind === 'rookie-signed').length;
      freeAgentSignings += result.moves.filter((move) => move.kind === 'free-agent-signed').length;
      retirements += result.retirements.length;
      expirations += result.moves.filter((move) => move.kind === 'contract-expired').length;

      seasonKey = result.nextSeasonKey;
      teams = result.teams;
    }

    expect(rookieSignings).toBeGreaterThan(0);
    expect(freeAgentSignings).toBeGreaterThan(0);
    expect(retirements).toBeGreaterThan(0);
    expect(expirations).toBeGreaterThan(0);
  });

  it('is repeatable for the same seed and inputs', () => {
    const seed = seedSchema.parse(seedFromString('hoop-legacy-offseason-repeat'));
    const run = () => {
      const teams = buildLeague({ seed, seasonKey: SEASON_KEY });
      let seasonKey = SEASON_KEY;
      let last = runHoopLegacyOffseason({ seed, seasonKey, teams });
      for (let cycle = 0; cycle < 2; cycle += 1) {
        seasonKey = last.nextSeasonKey;
        last = runHoopLegacyOffseason({ seed, seasonKey, teams: last.teams });
      }
      return last;
    };

    expect(run()).toEqual(run());
  });

  it('develops and ages a supplied LeBron snapshot without changing identity or editions', () => {
    const playerId = playerIdSchema.parse('p-lebron-2021-22');
    let found:
      | {
          readonly age: number;
          readonly player: HoopLegacyRosterPlayer;
        }
      | undefined;
    let snapshot: HoopLegacyRosterPlayer | undefined;
    let lastResult: ReturnType<typeof runHoopLegacyOffseason> | undefined;

    for (let attempt = 0; attempt < 12 && found === undefined; attempt += 1) {
      const seed = seedSchema.parse(
        seedFromString(`hoop-legacy-offseason-lebron-${String(attempt)}`),
      );
      const franchiseId = franchiseIdSchema.parse('team-00');
      const candidate = lebronSnapshot(seed, franchiseId);
      const teams = withPlayer(buildLeague({ seed, seasonKey: SEASON_KEY }), 0, 0, candidate);
      const result = runHoopLegacyOffseason({
        seed,
        seasonKey: SEASON_KEY,
        teams,
        career: { playerId, personId: candidate.personId },
      });
      lastResult = result;
      const roster = findRosterPlayer(result.teams, playerId);
      const freeAgent = result.freeAgents.find((player) => player.player.playerId === playerId);
      const player = roster?.player ?? freeAgent;
      if (player !== undefined) {
        if (result.retirements.some((retirement) => retirement.playerId === playerId)) {
          continue;
        }
        found = { age: player.age, player };
        snapshot = candidate;
      }
    }

    expect(lastResult).toBeDefined();
    expect(found).toBeDefined();
    expect(snapshot).toBeDefined();
    if (found === undefined || snapshot === undefined) return;

    expect(found.age).toBe(38);
    expect(found.player.player.playerId).toBe(snapshot.player.playerId);
    expect(found.player.personId).toBe(snapshot.personId);
    expect(found.player.player.playerVersionId).toBe(snapshot.player.playerVersionId);
    expect(found.player.player.ratings.speed).toBeLessThan(snapshot.player.ratings.speed);
    expect(found.player.player.ratings.vertical).toBeLessThan(snapshot.player.ratings.vertical);
    const editions = found.player.editions ?? [];
    expect(editions).toHaveLength(2);
    expect(editions[0]?.seasonKey).toBe(PRIOR_SEASON_KEY);
    expect(editions[1]?.seasonKey).toBe(SEASON_KEY);
    expect(lastResult?.career?.playerVersionId).toBe(snapshot.player.playerVersionId);
  });

  it('returns natural and voluntary retirement for the controlled player', () => {
    const seed = seedSchema.parse(seedFromString('hoop-legacy-offseason-retire'));
    const franchiseId = franchiseIdSchema.parse('team-00');

    const veteranId = playerIdSchema.parse('p-retire-natural');
    const veteran = customPlayer({
      seed,
      franchiseId,
      playerId: veteranId,
      age: 50,
      overall: 80,
    });
    const naturalTeams = withPlayer(buildLeague({ seed, seasonKey: SEASON_KEY }), 0, 0, veteran);
    const natural = runHoopLegacyOffseason({
      seed,
      seasonKey: SEASON_KEY,
      teams: naturalTeams,
      career: { playerId: veteranId, personId: veteran.personId },
    });

    expect(natural.career?.retirement?.reason).toBe('natural');
    expect(natural.career?.playerVersionId).toBe(veteran.player.playerVersionId);
    expect(natural.retirements.some((retirement) => retirement.playerId === veteranId)).toBe(true);
    expect(findRosterPlayer(natural.teams, veteranId)).toBeNull();
    expect(
      natural.moves.some((move) => move.kind === 'retired' && move.playerId === veteranId),
    ).toBe(true);
    const naturalRetirement = natural.retirements.find(
      (retirement) => retirement.playerId === veteranId,
    );
    expect(naturalRetirement?.editions.some((edition) => edition.seasonKey === SEASON_KEY)).toBe(
      true,
    );

    const voluntaryId = playerIdSchema.parse('p-retire-voluntary');
    const voluntaryPlayer = customPlayer({
      seed,
      franchiseId,
      playerId: voluntaryId,
      age: 30,
      overall: 88,
    });
    const voluntaryTeams = withPlayer(
      buildLeague({ seed, seasonKey: SEASON_KEY }),
      0,
      0,
      voluntaryPlayer,
    );
    const voluntary = runHoopLegacyOffseason({
      seed,
      seasonKey: SEASON_KEY,
      teams: voluntaryTeams,
      career: {
        playerId: voluntaryId,
        personId: voluntaryPlayer.personId,
        voluntaryRetirement: true,
      },
    });

    expect(voluntary.career?.retirement?.reason).toBe('voluntary');
    expect(voluntary.career?.retirement?.age).toBe(31);
    expect(findRosterPlayer(voluntary.teams, voluntaryId)).toBeNull();
  });

  it('decrements contracts, expires them, and replenishes through the draft and free agency', () => {
    const seed = seedSchema.parse(seedFromString('hoop-legacy-offseason-contracts'));
    const teams = buildLeague({
      seed,
      seasonKey: SEASON_KEY,
      contractYears: 1,
    });
    const result = runHoopLegacyOffseason({ seed, seasonKey: SEASON_KEY, teams });

    expect(result.moves.some((move) => move.kind === 'contract-expired')).toBe(true);
    expect(result.moves.some((move) => move.kind === 'rookie-signed')).toBe(true);
    expect(result.moves.some((move) => move.kind === 'free-agent-signed')).toBe(true);
    expect(result.rookieClass.length).toBeGreaterThanOrEqual(HOOP_LEGACY_DRAFT_CLASS_SIZE);
    expect(result.undraftedRookieIds.length).toBeGreaterThan(0);
    for (const team of result.teams) {
      expect(team.roster).toHaveLength(HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE);
      for (const player of team.roster) {
        expect(player.contract.yearsRemaining).toBeGreaterThanOrEqual(1);
      }
    }
    const freeAgentIds = new Set(result.freeAgents.map((player) => player.player.playerId));
    for (const rookieId of result.undraftedRookieIds) {
      expect(freeAgentIds.has(rookieId)).toBe(true);
    }
  });

  it('cuts surplus roster spots without breaking legality', () => {
    const seed = seedSchema.parse(seedFromString('hoop-legacy-offseason-cuts'));
    const teams = buildLeague({
      seed,
      seasonKey: SEASON_KEY,
      rosterSize: 20,
      contractYears: 3,
    }).map((team) => ({
      ...team,
      roster: team.roster.map((player, index) => ({
        ...player,
        age: 25 + (index % 3),
      })),
    }));
    const before = structuredClone(teams);
    const result = runHoopLegacyOffseason({ seed, seasonKey: SEASON_KEY, teams });
    expect(teams).toEqual(before);
    expect(result.moves.filter((move) => move.kind === 'roster-cut')).toHaveLength(30 * 5);
    for (const team of result.teams) {
      expect(team.roster).toHaveLength(HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE);
      expect(hoopLegacyRosterIsLegal(team.roster.map((player) => player.player))).toBe(true);
    }
  });

  it('carries health-owned availability without simulating recovery', () => {
    const seed = seedSchema.parse(seedFromString('hoop-legacy-offseason-health'));
    const franchiseId = franchiseIdSchema.parse('team-00');
    const playerId = playerIdSchema.parse('p-health-carry');
    const player = customPlayer({
      seed,
      franchiseId,
      playerId,
      age: 22,
      overall: 90,
      contractYears: 5,
      availability: {
        playerId,
        available: false,
        reason: 'injury',
        energy: 0.5,
      },
    });
    const teams = withPlayer(buildLeague({ seed, seasonKey: SEASON_KEY }), 0, 0, player);
    const result = runHoopLegacyOffseason({ seed, seasonKey: SEASON_KEY, teams });
    const found = findRosterPlayer(result.teams, playerId);
    expect(found).not.toBeNull();
    expect(found?.player.availability).toEqual(player.availability);
    expect(found?.player.age).toBe(23);
  });

  it('applies valid offseason trades and waivers, and rejects invalid requests', () => {
    const seed = seedSchema.parse(seedFromString('hoop-legacy-offseason-moves'));
    const teams = buildLeague({ seed, seasonKey: SEASON_KEY });
    const result = runHoopLegacyOffseason({
      seed,
      seasonKey: SEASON_KEY,
      teams,
      trades: [
        {
          firstFranchiseId: 'team-00',
          secondFranchiseId: 'team-01',
          firstPlayerIds: [playerIdSchema.parse('p-off-00-00')],
          secondPlayerIds: [playerIdSchema.parse('p-off-01-00')],
        },
      ],
      waivers: [
        {
          franchiseId: 'team-02',
          playerId: playerIdSchema.parse('p-off-02-05'),
        },
      ],
    });

    expect(result.moves.filter((move) => move.kind === 'trade')).toHaveLength(2);
    expect(result.moves.find((move) => move.kind === 'trade')?.fromFranchiseId).toBe('team-00');
    expect(result.moves.find((move) => move.kind === 'waiver')?.fromFranchiseId).toBe('team-02');
    expect(findRosterPlayer(result.teams, 'p-off-00-00')?.team.franchiseId).toBe('team-01');
    expect(findRosterPlayer(result.teams, 'p-off-01-00')?.team.franchiseId).toBe('team-00');

    expect(() =>
      runHoopLegacyOffseason({
        seed,
        seasonKey: SEASON_KEY,
        teams,
        trades: [
          {
            firstFranchiseId: 'team-00',
            secondFranchiseId: 'team-01',
            firstPlayerIds: [playerIdSchema.parse('p-missing')],
            secondPlayerIds: [],
          },
        ],
      }),
    ).toThrow(expect.objectContaining({ code: 'unknown-player' }));

    expect(() =>
      runHoopLegacyOffseason({
        seed,
        seasonKey: SEASON_KEY,
        teams,
        waivers: [
          {
            franchiseId: 'team-00',
            playerId: playerIdSchema.parse('p-missing'),
          },
        ],
      }),
    ).toThrow(expect.objectContaining({ code: 'unknown-player' }));
  });

  it('keeps a testing free agent unsigned and returns deterministic veteran offers', () => {
    const seed = seedSchema.parse(seedFromString('hoop-legacy-offseason-free-agent'));
    const franchiseId = franchiseIdSchema.parse('team-00');
    const playerId = playerIdSchema.parse('p-free-agent-controlled');
    const player = customPlayer({
      seed,
      franchiseId,
      playerId,
      age: 26,
      overall: 78,
      contractYears: 1,
    });
    const teams = withPlayer(buildLeague({ seed, seasonKey: SEASON_KEY }), 0, 0, player);
    const run = () =>
      runHoopLegacyOffseason({
        seed,
        seasonKey: SEASON_KEY,
        teams,
        career: {
          playerId,
          personId: player.personId,
          contractChoice: 'test-free-agency',
        },
      });

    const result = run();
    expect(result.career?.franchiseId).toBeNull();
    expect(result.career?.retirement).toBeNull();
    expect(result.career?.freeAgentOffers?.length).toBeGreaterThan(0);
    expect(
      result.moves.some((move) => move.kind === 'free-agent-signed' && move.playerId === playerId),
    ).toBe(false);
    expect(result.freeAgents.some((candidate) => candidate.player.playerId === playerId)).toBe(
      true,
    );
    for (const offer of result.career?.freeAgentOffers ?? []) {
      expect(offer.franchiseId).not.toHaveLength(0);
      expect(offer.yearsRemaining).toBeGreaterThanOrEqual(1);
      expect(offer.annualSalary).toBeGreaterThanOrEqual(1_000_000);
      expect(offer.role.minutesPerGame).toBeGreaterThan(0);
      const team = result.teams.find((candidate) => candidate.franchiseId === offer.franchiseId);
      expect(team).toBeDefined();
      expect(team?.roster.length).toBeLessThanOrEqual(HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE);
    }
    expect(run().career?.freeAgentOffers).toEqual(result.career?.freeAgentOffers);
  });

  it('never offers a full roster a free agent', () => {
    const seed = seedSchema.parse(seedFromString('hoop-legacy-free-agent-full-roster'));
    const fullLeague = buildLeague({ seed, seasonKey: SEASON_KEY, rosterSize: 20 });
    const teams = fullLeague.map((team, index) =>
      index === 0 ? team : { ...team, roster: team.roster.slice(0, 15) },
    );
    const player = teams[0]?.roster[0];
    if (player === undefined) throw new Error('missing test player');
    const offers = createHoopLegacyFreeAgentOffers({
      seed,
      seasonKey: SEASON_KEY,
      player,
      teams,
    });
    expect(offers.length).toBeGreaterThan(0);
    expect(offers.some((offer) => offer.franchiseId === 'team-00')).toBe(false);
  });

  it('advances the season key with the NBA two-year convention', () => {
    expect(nextHoopLegacySeasonKey(SEASON_KEY)).toBe(seasonKeySchema.parse('2026-27'));
    expect(nextHoopLegacySeasonKey(seasonKeySchema.parse('1999-00'))).toBe(
      seasonKeySchema.parse('2000-01'),
    );
  });
});

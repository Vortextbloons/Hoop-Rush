import { describe, expect, it } from 'bun:test';
import {
  REQUIRED_RATING_KEYS,
  playerIdSchema,
  seedSchema,
  playerVersionId,
  type HoopLegacyPlayerTotals,
  type SimulationPlayer,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { buildSimulationPlayer, seedFromString } from '@hoop-rush/test-fixtures';
import { developHoopLegacyPlayer } from './development.ts';

function developmentSeed(value: string) {
  return seedSchema.parse(seedFromString(value));
}

function ratingsAt(value: number): SimulationRatings {
  return Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, value])) as SimulationRatings;
}

function seasonStats(overrides: Partial<HoopLegacyPlayerTotals> = {}): HoopLegacyPlayerTotals {
  return {
    gamesPlayed: 65,
    gamesStarted: 45,
    seconds: 65 * 24 * 60,
    points: 780,
    rebounds: 325,
    offRebounds: 65,
    defRebounds: 260,
    assists: 195,
    steals: 65,
    blocks: 32,
    turnovers: 98,
    fouls: 130,
    fgm: 293,
    fga: 650,
    tpm: 65,
    tpa: 195,
    ftm: 129,
    fta: 163,
    ...overrides,
  };
}

function player(overrides: Partial<SimulationPlayer> = {}): SimulationPlayer {
  const playerId = playerIdSchema.parse('legacy-growth-player');
  return buildSimulationPlayer({
    playerId,
    playerVersionId: playerVersionId(playerId, 'lakers', '2020s', '2021-22'),
    displayName: 'Growth Player',
    positions: ['SG'],
    overall: 70,
    ratings: ratingsAt(70),
    ...overrides,
  });
}

const rotationRole = { assignment: 'rotation', minutesPerGame: 24 } as const;

describe('hoop legacy development and aging', () => {
  it('reproduces the same natural development from the same season seed', () => {
    const input = {
      player: player(),
      age: 21,
      role: rotationRole,
      seasonStats: seasonStats(),
      seed: developmentSeed('legacy-development-replay'),
      potentialOverall: 92,
    };

    expect(developHoopLegacyPlayer(input)).toEqual(developHoopLegacyPlayer(input));
  });

  it('keeps all ratings in the simulation domain and respects the potential ceiling', () => {
    const source = player({ ratings: ratingsAt(100), overall: 100 });
    const result = developHoopLegacyPlayer({
      player: source,
      age: 20,
      role: rotationRole,
      seasonStats: seasonStats(),
      seed: developmentSeed('legacy-development-caps'),
      potentialOverall: 100,
      controlledPlayer: true,
      bankedDevelopmentPoints: 20,
      manualUpgrade: { focus: 'playmaking', points: 12 },
    });

    expect(
      Object.values(result.player.ratings).every((rating) => rating >= 0 && rating <= 100),
    ).toBe(true);
    expect(result.player.ratings).toEqual(source.ratings);
    expect(result.developmentPointsSpent).toBe(0);
    expect(result.potentialOverall).toBe(100);
    expect(result.player.playerId).toBe(source.playerId);
    expect(result.player.playerVersionId).toBe(source.playerVersionId);
  });

  it('lets the controlled player earn and spend modest points through the same guarded ratings', () => {
    const result = developHoopLegacyPlayer({
      player: player({
        tendencies: {
          ...player().tendencies,
          usageRate: 29,
          passRate: 25,
        },
      }),
      age: 20,
      role: { assignment: 'starter', minutesPerGame: 31 },
      seasonStats: seasonStats({
        gamesPlayed: 70,
        gamesStarted: 70,
        seconds: 70 * 31 * 60,
        points: 1500,
        assists: 350,
        rebounds: 350,
      }),
      seed: developmentSeed('legacy-manual-upgrade'),
      potentialOverall: 92,
      controlledPlayer: true,
      bankedDevelopmentPoints: 0,
      developmentPlan: { focus: 'shooting' },
      manualUpgrade: { focus: 'threePoint', points: 3 },
    });

    expect(result.developmentPointsEarned).toBeGreaterThan(0);
    expect(result.developmentPointsEarned).toBeLessThanOrEqual(3);
    expect(result.developmentPointsSpent).toBeGreaterThan(0);
    expect(result.developmentPointsRemaining).toBe(
      result.developmentPointsEarned - result.developmentPointsSpent,
    );
    expect(result.player.ratings.threePoint).toBeGreaterThanOrEqual(70);
    expect(result.player.overall).toBeLessThanOrEqual(result.potentialOverall);
  });

  it('biases controlled natural growth toward an optional development plan', () => {
    const source = player({ ratings: ratingsAt(68) });
    const results = Array.from({ length: 32 }, (_, index) =>
      developHoopLegacyPlayer({
        player: source,
        age: 20,
        role: { assignment: 'starter', minutesPerGame: 30 },
        seasonStats: seasonStats({
          gamesPlayed: 70,
          gamesStarted: 70,
          seconds: 70 * 30 * 60,
          points: 1260,
          assists: 280,
          rebounds: 350,
        }),
        seed: developmentSeed(`legacy-development-plan-${String(index)}`),
        potentialOverall: 92,
        controlledPlayer: true,
        developmentPlan: { focus: 'shooting' },
      }),
    );

    expect(
      results.some((result) =>
        ['midrange', 'threePoint', 'freeThrow'].some(
          (rating) =>
            result.player.ratings[rating as keyof SimulationRatings] >
            source.ratings[rating as keyof SimulationRatings],
        ),
      ),
    ).toBe(true);
  });

  it('uses bench minutes and defensive production for specialist growth and shares natural rules with AI', () => {
    const specialist = player({
      ratings: {
        ...ratingsAt(68),
        perimeterDefense: 78,
        defensiveIq: 77,
        steal: 76,
        block: 72,
      },
      tendencies: {
        ...player().tendencies,
        usageRate: 12,
        threePointRate: 10,
      },
    });
    const input = {
      player: specialist,
      age: 21,
      role: { assignment: 'bench', minutesPerGame: 20 } as const,
      seasonStats: seasonStats({
        gamesPlayed: 62,
        gamesStarted: 3,
        seconds: 62 * 20 * 60,
        points: 620,
        rebounds: 372,
        assists: 124,
        steals: 124,
        blocks: 100,
      }),
      seed: developmentSeed('legacy-specialist-development'),
      potentialOverall: 90,
    };
    const ai = developHoopLegacyPlayer(input);
    const controlledWithoutManualPlan = developHoopLegacyPlayer({
      ...input,
      controlledPlayer: true,
    });

    expect(
      ['perimeterDefense', 'interiorDefense', 'steal', 'block', 'defensiveIq'].some(
        (rating) =>
          ai.player.ratings[rating as keyof SimulationRatings] >
          specialist.ratings[rating as keyof SimulationRatings],
      ),
    ).toBe(true);
    expect(controlledWithoutManualPlan.player.ratings).toEqual(ai.player.ratings);
    expect(ai.developmentPointsEarned).toBe(0);
    expect(controlledWithoutManualPlan.developmentPointsEarned).toBeGreaterThan(0);
  });

  it('lets a productive sixth man benefit from bench opportunity and performance', () => {
    const sixthMan = player({
      ratings: ratingsAt(68),
      tendencies: {
        ...player().tendencies,
        usageRate: 30,
        passRate: 25,
      },
    });
    const productiveStats = seasonStats({
      gamesPlayed: 60,
      gamesStarted: 4,
      seconds: 60 * 18 * 60,
      points: 1050,
      rebounds: 270,
      assists: 270,
      steals: 60,
      blocks: 30,
    });
    const lowProductionStats = seasonStats({
      ...productiveStats,
      points: 0,
      rebounds: 0,
      assists: 0,
      steals: 0,
      blocks: 0,
    });
    const seeds = Array.from({ length: 32 }, (_, index) =>
      developmentSeed(`legacy-sixth-man-${String(index)}`),
    );
    const results = seeds.map((seed) =>
      developHoopLegacyPlayer({
        player: sixthMan,
        age: 22,
        role: { assignment: 'bench', minutesPerGame: 18 },
        seasonStats: productiveStats,
        seed,
        potentialOverall: 92,
      }),
    );
    const lowProductionResults = seeds.map((seed) =>
      developHoopLegacyPlayer({
        player: sixthMan,
        age: 22,
        role: { assignment: 'bench', minutesPerGame: 18 },
        seasonStats: lowProductionStats,
        seed,
        potentialOverall: 92,
      }),
    );

    expect(
      results.some(
        (result, index) =>
          result.ratingChanges.length > (lowProductionResults[index]?.ratingChanges.length ?? 0),
      ),
    ).toBe(true);
    expect(
      results.some((result) =>
        ['ballHandling', 'passing', 'offensiveIq', 'midrange', 'freeThrow'].some(
          (rating) =>
            result.player.ratings[rating as keyof SimulationRatings] >
            sixthMan.ratings[rating as keyof SimulationRatings],
        ),
      ),
    ).toBe(true);
  });

  it('ages a LeBron 2021-22 snapshot faster physically than in skill and decision ratings', () => {
    const lebronId = playerIdSchema.parse('historical-lebron-2021-22');
    const snapshot = player({
      playerId: lebronId,
      displayName: 'LeBron James',
      playerVersionId: playerVersionId(lebronId, 'lakers', '2020s', '2021-22'),
      positions: ['SF', 'PF', 'PG', 'SG'],
      overall: 91,
      ratings: {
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
      },
      tendencies: {
        ...player().tendencies,
        usageRate: 31.7,
        passRate: 29,
        threePointRate: 36,
        rimFrequency: 42,
      },
    });
    const snapshotStats = seasonStats({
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
      fgm: 640,
      fga: 1221,
      tpm: 161,
      tpa: 448,
      ftm: 254,
      fta: 336,
    });
    let currentPlayer = snapshot;
    let currentAge = 37;
    for (let season = 0; season < 9; season += 1) {
      const result = developHoopLegacyPlayer({
        player: currentPlayer,
        age: currentAge,
        role: { assignment: 'starter', minutesPerGame: 37.2 },
        seasonStats: snapshotStats,
        seed: developmentSeed(`legacy-lebron-trajectory-${String(season)}`),
        potentialOverall: 100,
      });
      currentPlayer = result.player;
      currentAge = result.age;
    }
    const startPhysical =
      snapshot.ratings.speed + snapshot.ratings.vertical + snapshot.ratings.strength;
    const endPhysical =
      currentPlayer.ratings.speed + currentPlayer.ratings.vertical + currentPlayer.ratings.strength;
    const skilledRatings = [
      'ballHandling',
      'passing',
      'offensiveIq',
      'defensiveIq',
      'perimeterDefense',
      'threePoint',
      'insideScoring',
    ] as const;
    const skillLoss = skilledRatings.reduce(
      (sum, rating) => sum + snapshot.ratings[rating] - currentPlayer.ratings[rating],
      0,
    );

    expect(currentAge).toBe(46);
    expect(currentPlayer.playerId).toBe(snapshot.playerId);
    expect(currentPlayer.playerVersionId).toBe(snapshot.playerVersionId);
    expect(currentPlayer.ratings.speed).toBeLessThan(snapshot.ratings.speed);
    expect(currentPlayer.ratings.vertical).toBeLessThan(snapshot.ratings.vertical);
    expect(startPhysical - endPhysical).toBeGreaterThan(skillLoss);
  });

  it('stops natural and manual growth at a recorded per-attribute cap', () => {
    const caps = {
      ...ratingsAt(75),
      threePoint: 71,
    };
    const source = player({ ratings: ratingsAt(70), overall: 70 });
    const result = developHoopLegacyPlayer({
      player: source,
      age: 20,
      role: { assignment: 'starter', minutesPerGame: 32 },
      seasonStats: seasonStats({ gamesPlayed: 72, points: 1600, assists: 320, rebounds: 360 }),
      seed: developmentSeed('legacy-rise-caps'),
      potentialOverall: 92,
      developmentCaps: caps,
      controlledPlayer: true,
      bankedDevelopmentPoints: 12,
      developmentPlan: { focus: 'shooting' },
      manualUpgrade: { focus: 'threePoint', points: 12 },
    });

    // Three-Point is capped at 71, so no growth path takes it past that.
    expect(result.player.ratings.threePoint).toBeLessThanOrEqual(caps.threePoint);
    for (const [rating, cap] of Object.entries(caps) as Array<[keyof SimulationRatings, number]>) {
      expect(result.player.ratings[rating]).toBeLessThanOrEqual(cap);
    }
    // A maxed attribute does not block the rest of the focus group.
    expect(result.developmentPointsSpent).toBeGreaterThanOrEqual(0);
    expect(result.player.overall).toBeLessThanOrEqual(result.potentialOverall);
  });

  it('keeps legacy growth unchanged when no caps are recorded', () => {
    const input = {
      player: player({ ratings: ratingsAt(68), overall: 68 }),
      age: 20,
      role: rotationRole,
      seasonStats: seasonStats(),
      seed: developmentSeed('legacy-no-caps'),
      potentialOverall: 92,
    } as const;
    const withUndefined = developHoopLegacyPlayer({ ...input, developmentCaps: undefined });
    expect(withUndefined).toEqual(developHoopLegacyPlayer(input));
  });
});

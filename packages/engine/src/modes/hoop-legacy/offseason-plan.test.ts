import { describe, expect, it } from 'bun:test';
import {
  FULL_COURT_HEALTH_VERSION,
  REQUIRED_RATING_KEYS,
  fullCourtTeamHealthSchema,
  playerIdSchema,
  playerVersionId,
  seedSchema,
  type HoopLegacyPlayerTotals,
  type SimulationPlayer,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { buildSimulationPlayer, seedFromString } from '@hoop-rush/test-fixtures';
import { developHoopLegacyPlayer } from './development.ts';
import { recoverHoopLegacyTeamHealth } from './health.ts';
import {
  projectHoopLegacyOffseasonPlans,
  resolveHoopLegacyOffseasonPlan,
} from './offseason-plan.ts';
import { hoopLegacyOverallOf } from './prospect.ts';

function ratingsAt(value: number): SimulationRatings {
  return Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, value])) as SimulationRatings;
}

function seasonStats(): HoopLegacyPlayerTotals {
  return {
    gamesPlayed: 68,
    gamesStarted: 8,
    seconds: 68 * 20 * 60,
    points: 748,
    rebounds: 204,
    offRebounds: 40,
    defRebounds: 164,
    assists: 272,
    steals: 61,
    blocks: 20,
    turnovers: 108,
    fouls: 122,
    fgm: 272,
    fga: 612,
    tpm: 68,
    tpa: 204,
    ftm: 136,
    fta: 170,
  };
}

function youngGuard(): SimulationPlayer {
  const playerId = playerIdSchema.parse('offseason-plan-young-guard');
  return buildSimulationPlayer({
    playerId,
    playerVersionId: playerVersionId(playerId, 'lakers', '2020s', '2025-26'),
    displayName: 'Young Bench Guard',
    positions: ['PG'],
    overall: 68,
    ratings: {
      ...ratingsAt(66),
      ballHandling: 72,
      passing: 70,
      offensiveIq: 69,
      threePoint: 65,
      perimeterDefense: 63,
      defensiveIq: 66,
    },
    tendencies: {
      ...buildSimulationPlayer().tendencies,
      usageRate: 20,
      passRate: 26,
    },
  });
}

function benchBig(): SimulationPlayer {
  const playerId = playerIdSchema.parse('offseason-plan-bench-big');
  return buildSimulationPlayer({
    playerId,
    playerVersionId: playerVersionId(playerId, 'lakers', '2020s', '2025-26'),
    displayName: 'Bench Big',
    positions: ['C'],
    overall: 60,
    ratings: ratingsAt(60),
  });
}

function developmentSeed(value: string) {
  return seedSchema.parse(seedFromString(value));
}

describe('hoop legacy offseason plans', () => {
  it('recommends a creation summer for a young bench guard and recovery for an injured veteran', () => {
    const guard = youngGuard();
    const guardOptions = projectHoopLegacyOffseasonPlans({
      player: guard,
      age: 22,
      role: { assignment: 'bench', minutesPerGame: 19.5 },
      availability: { playerId: guard.playerId, available: true },
      injuryDaysRemaining: 0,
      teamRoster: [benchBig()],
      seasonStats: seasonStats(),
    });
    const veteran = buildSimulationPlayer({
      playerId: playerIdSchema.parse('offseason-plan-injured-veteran'),
      playerVersionId: playerVersionId(
        playerIdSchema.parse('offseason-plan-injured-veteran'),
        'celtics',
        '2020s',
        '2025-26',
      ),
      displayName: 'Injured Veteran',
      positions: ['SG'],
      overall: 71,
      ratings: ratingsAt(71),
    });
    const veteranOptions = projectHoopLegacyOffseasonPlans({
      player: veteran,
      age: 34,
      role: { assignment: 'rotation', minutesPerGame: 22 },
      availability: { playerId: veteran.playerId, available: false, reason: 'injury' },
      injuryDaysRemaining: 40,
      teamRoster: [],
      seasonStats: seasonStats(),
    });

    const guardRecommended = guardOptions.find((option) => option.recommended);
    const veteranRecommended = veteranOptions.find((option) => option.recommended);
    expect(guardRecommended?.planId).toBe('run-the-second-unit');
    expect(veteranRecommended?.planId).toBe('get-your-legs-back');

    const guardRecovery = guardOptions.find((option) => option.planId === 'get-your-legs-back');
    expect(guardRecovery?.recommended).toBe(false);
    expect(guardRecovery?.roleRationale).toContain('maintenance summer');
    expect(veteranRecommended?.roleRationale).toContain('40 more days');
    expect(veteranRecommended?.targetedSkills).toEqual([]);
    expect(veteranRecommended?.recoveryDays).toBe(42);

    const guardCreation = guardOptions.find((option) => option.planId === 'run-the-second-unit');
    const guardClosing = guardOptions.find((option) => option.planId === 'earn-a-closing-spot');
    expect(guardCreation?.targetedSkills.map((skill) => skill.rating)).toEqual([
      'ballHandling',
      'passing',
      'offensiveIq',
    ]);
    expect(guardClosing?.targetedSkills.map((skill) => skill.rating)).toEqual([
      'threePoint',
      'perimeterDefense',
      'defensiveIq',
    ]);
    for (const skill of guardCreation?.targetedSkills ?? []) {
      expect(skill.current).toBe(guard.ratings[skill.rating]);
      expect(skill.cap).toBe(100);
      expect(skill.headroom).toBe(100 - skill.current);
    }
  });

  it('produces distinct seeded development for two plans on the same saved context', () => {
    const player = youngGuard();
    const seed = developmentSeed('offseason-plan-distinct-plans');
    const common = {
      player,
      age: 20,
      role: { assignment: 'bench', minutesPerGame: 20 } as const,
      seasonStats: seasonStats(),
      seed,
      potentialOverall: 95,
      controlledPlayer: true,
      bankedDevelopmentPoints: 0,
    };
    const creation = developHoopLegacyPlayer({
      ...common,
      offseasonPlan: resolveHoopLegacyOffseasonPlan({ planId: 'run-the-second-unit' }),
    });
    const closing = developHoopLegacyPlayer({
      ...common,
      offseasonPlan: resolveHoopLegacyOffseasonPlan({ planId: 'earn-a-closing-spot' }),
    });
    const creationTargets = new Set(['ballHandling', 'passing', 'offensiveIq']);
    const closingTargets = new Set(['threePoint', 'perimeterDefense', 'defensiveIq']);

    expect(creation.ratingChanges).not.toEqual(closing.ratingChanges);
    expect(creation.ratingChanges.some((change) => creationTargets.has(change.rating))).toBe(true);
    expect(closing.ratingChanges.some((change) => closingTargets.has(change.rating))).toBe(true);
    expect(
      creation.ratingChanges
        .filter((change) => creationTargets.has(change.rating))
        .map((change) => change.rating),
    ).not.toEqual(
      closing.ratingChanges
        .filter((change) => closingTargets.has(change.rating))
        .map((change) => change.rating),
    );
  });

  it('holds caps, potential, position-weighted OVR, and banked-point accounting', () => {
    const player = youngGuard();
    const caps = {
      ...ratingsAt(95),
      ballHandling: 73,
      passing: 73,
      offensiveIq: 73,
    };
    const result = developHoopLegacyPlayer({
      player,
      age: 20,
      role: { assignment: 'bench', minutesPerGame: 20 },
      seasonStats: seasonStats(),
      seed: developmentSeed('offseason-plan-caps'),
      potentialOverall: 92,
      developmentCaps: caps,
      controlledPlayer: true,
      bankedDevelopmentPoints: 12,
      offseasonPlan: resolveHoopLegacyOffseasonPlan({ planId: 'run-the-second-unit' }),
      manualUpgrade: { focus: 'threePoint', points: 2 },
    });

    for (const [rating, cap] of Object.entries(caps) as Array<[keyof SimulationRatings, number]>) {
      expect(result.player.ratings[rating]).toBeLessThanOrEqual(cap);
      expect(result.player.ratings[rating]).toBeGreaterThanOrEqual(0);
    }
    for (const rating of ['ballHandling', 'passing', 'offensiveIq'] as const) {
      expect(result.player.ratings[rating]).toBeLessThanOrEqual(73);
    }
    expect(result.player.overall).toBe(
      hoopLegacyOverallOf(result.player.ratings, result.player.positions),
    );
    expect(result.player.overall).toBeLessThanOrEqual(result.potentialOverall);
    expect(result.developmentPointsSpent).toBeLessThanOrEqual(2);
    expect(result.developmentPointsRemaining).toBe(
      12 + result.developmentPointsEarned - result.developmentPointsSpent,
    );
  });

  it('leaves legacy development untouched when no plan is selected', () => {
    const player = youngGuard();
    const common = {
      player,
      age: 21,
      role: { assignment: 'rotation', minutesPerGame: 22 } as const,
      seasonStats: seasonStats(),
      seed: developmentSeed('offseason-plan-legacy'),
      potentialOverall: 94,
      controlledPlayer: true,
      developmentPlan: { focus: 'shooting' } as const,
    };
    expect(developHoopLegacyPlayer({ ...common, offseasonPlan: null })).toEqual(
      developHoopLegacyPlayer(common),
    );
  });

  it('requires individual skills for a custom plan', () => {
    expect(() => resolveHoopLegacyOffseasonPlan({ planId: 'custom' })).toThrow(
      'a custom offseason plan needs at least one skill',
    );
    const custom = resolveHoopLegacyOffseasonPlan({
      planId: 'custom',
      focus: ['threePoint', 'perimeterDefense'],
    });
    expect(custom.focusSkills).toEqual(['threePoint', 'perimeterDefense']);
    expect(custom.trainingSessions).toBe(1);
  });

  it('recovers only the injured player by a bounded number of days and never mutates input', () => {
    const injuredId = playerIdSchema.parse('offseason-plan-recovery-injured');
    const healthyId = playerIdSchema.parse('offseason-plan-recovery-healthy');
    const health = {
      lakers: fullCourtTeamHealthSchema.parse({
        version: FULL_COURT_HEALTH_VERSION,
        teamId: 'lakers',
        throughDay: 180,
        players: {
          [injuredId]: { loadBasisPoints: 4_000, availableFromDay: 260 },
          [healthyId]: { loadBasisPoints: 2_000, availableFromDay: null },
        },
      }),
    };
    const recovered = recoverHoopLegacyTeamHealth({
      previous: health,
      playerId: injuredId,
      recoveryDays: 42,
    });

    expect(recovered.lakers?.players[injuredId]?.availableFromDay).toBe(218);
    expect(recovered.lakers?.players[healthyId]?.availableFromDay).toBeNull();
    expect(health.lakers.players[injuredId]?.availableFromDay).toBe(260);
    expect(
      recoverHoopLegacyTeamHealth({ previous: health, playerId: injuredId, recoveryDays: 0 }),
    ).toEqual(health);
  });
});

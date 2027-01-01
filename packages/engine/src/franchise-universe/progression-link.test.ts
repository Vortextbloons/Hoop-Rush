import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type PlayerId,
  type UniversePlayer,
  type UniversePlayerSeasonStats,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createSyntheticUniversePlayer } from './player-factory.ts';
import { createUniverseBaseState, type UniverseInitialTeam } from './state.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { advanceUniverseProgression, universePerformanceContextOf } from './phases/progression.ts';
import { resolveUniverseRotation } from './rotation.ts';
import { toSimulationPlayer } from '../league/season.ts';
import { threePointTarget } from '../sim/usage.ts';
import {
  GROWTH_FAMILY_RATINGS,
  PROGRESSION_GROWTH_FAMILIES,
  PROGRESSION_MAX_YEARLY_GAIN,
  progressionGrowthBaseDelta,
  progressionSoftCapFactor,
  simulatePlayerProgression,
} from '../progression/index.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED = seedSchema.parse(seedFromString('progression-link-audit'));
const NOW = '2026-01-01T00:00:00.000Z';
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function makePlayer(input: {
  id: string;
  teamId: string;
  seasonYear: number;
  position: (typeof POSITIONS)[number];
  age: number;
  overall: number;
}): UniversePlayer {
  const playerSeed = seedSchema.parse(seedFromString(`progression-link:${input.id}`));
  const pid = playerIdSchema.parse(input.id);
  return createSyntheticUniversePlayer({
    playerId: pid,
    playerVersionId: playerVersionId(pid, input.teamId as never, 'audit', seasonKeyForYear(input.seasonYear)),
    displayName: `Player ${input.id}`,
    teamId: input.teamId as never,
    age: input.age,
    primaryPosition: input.position,
    playablePositions: [input.position],
    overall: input.overall,
    seed: playerSeed,
    trajectorySeed: playerSeed,
    contract: {
      salaryDollars: 10_000_000,
      yearsRemaining: 3,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeyForYear(input.seasonYear),
    },
    isRookie: false,
    draftYear: input.seasonYear - Math.max(0, input.age - 19),
  });
}

function buildLeague(seasonYear = 2026): UniverseState {
  const teamA = franchiseIdSchema.parse('team-a');
  const teamB = franchiseIdSchema.parse('team-b');
  const teams: UniverseInitialTeam[] = [
    { teamId: teamA, displayName: 'Team A', abbreviation: 'TMA', conference: 'east' },
    { teamId: teamB, displayName: 'Team B', abbreviation: 'TMB', conference: 'west' },
  ];
  const players: UniversePlayer[] = [];
  for (const [ti, teamId] of [teamA, teamB].entries()) {
    for (let i = 0; i < 12; i += 1) {
      players.push(
        makePlayer({
          id: `p-${String(ti)}-${String(i)}`,
          teamId,
          seasonYear,
          position: POSITIONS[i % POSITIONS.length]!,
          age: i === 0 ? 19 : 24 + (i % 6),
          overall: i === 0 ? 68 : 70 + (i % 10),
        }),
      );
    }
  }
  const state = createUniverseBaseState({
    runId: 'progression-link-run',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teamA,
    teams,
    players,
  });
  ensureHealthForRoster(state);
  return state;
}

function advanceYears(state: UniverseState, years: number): void {
  for (let i = 0; i < years; i += 1) {
    advanceUniverseProgression(state);
    state.seasonYear += 1;
    state.seasonKey = seasonKeyForYear(state.seasonYear);
    ensureHealthForRoster(state);
  }
}

function statsRow(player: UniversePlayer, points: number): UniversePlayerSeasonStats {
  return {
    playerId: player.playerId,
    teamId: player.teamId,
    gamesPlayed: 70,
    starts: 60,
    seconds: 70 * 30 * 60,
    points,
    rebounds: 350,
    offRebounds: 70,
    assists: 210,
    steals: 70,
    blocks: 35,
    turnovers: 140,
    fouls: 140,
    fgm: 500,
    fga: 1000,
    tpm: 150,
    tpa: 420,
    ftm: 180,
    fta: 250,
  };
}

describe('anchor thaw (imported players converge to current-profile physics)', () => {
  test('anchors blend toward rating-implied values each offseason instead of freezing', () => {
    const state = buildLeague();
    const target = state.players.find((p) => p.playerId === 'p-1-0')!;
    target.anchors = {
      gamesPlayed: 75,
      minutesPerGame: 18,
      pointsPerGame: 9,
      fieldGoalAttemptsPerGame: 8,
      reboundsPerGame: 3,
      offensiveReboundsPerGame: 0.6,
      defensiveReboundsPerGame: 2.4,
      assistsPerGame: 2,
      stealsPerGame: 0.7,
      blocksPerGame: 0.3,
      turnoversPerGame: 1.4,
      fieldGoalPct: 0.44,
      threePointPct: 0.3,
      freeThrowPct: 0.65,
      threePointAttemptRate: 0.05,
      freeThrowAttemptRate: 0.2,
    };
    target.detailedRatings = { ...target.detailedRatings, threePoint: 85, freeThrow: 82 };
    target.tendencies = { ...target.tendencies, threePointRate: 50 };

    advanceYears(state, 1);
    const after1 = state.players.find((p) => p.playerId === 'p-1-0')!;
    expect(after1.anchors?.threePointPct).toBeGreaterThan(0.3);
    expect(after1.anchors?.threePointPct).toBeLessThan(0.4);

    advanceYears(state, 3);
    const after4 = state.players.find((p) => p.playerId === 'p-1-0')!;
    expect(after4.anchors?.threePointAttemptRate).toBeGreaterThan(0.08);
    const simPlayer = toSimulationPlayer(after4);
    expect(threePointTarget(simPlayer, DEFAULT_ERA_SIM_PROFILE)).toBeGreaterThan(0.05);
  });

  test('synthetic players stay anchorless (already on unified physics)', () => {
    const state = buildLeague();
    advanceYears(state, 2);
    expect(state.players.every((p) => p.anchors === undefined)).toBe(true);
  });
});

describe('dynamic auto rotations', () => {
  test('±15 OVR moves automatic minute targets meaningfully', () => {
    const state = buildLeague();
    const roster = state.players.filter((p) => p.teamId === state.userTeamId);
    const star = roster.find((p) => p.playerId === 'p-0-4')!;
    const base = resolveUniverseRotation(roster, {}, null).minuteTargets[star.playerId] ?? 0;
    const boosted = roster.map((p) =>
      p.playerId === star.playerId
        ? { ...p, summaryRatings: { ...p.summaryRatings, overallRating: Math.min(99, p.summaryRatings.overallRating + 15) } }
        : p,
    );
    const tanked = roster.map((p) =>
      p.playerId === star.playerId
        ? { ...p, summaryRatings: { ...p.summaryRatings, overallRating: Math.max(40, p.summaryRatings.overallRating - 15) } }
        : p,
    );
    const up = resolveUniverseRotation(boosted, {}, null).minuteTargets[star.playerId] ?? 0;
    const down = resolveUniverseRotation(tanked, {}, null).minuteTargets[star.playerId] ?? 0;
    expect(up).toBeGreaterThan(base + 2);
    expect(down).toBeLessThan(base - 2);
  });

  test('minutes baseline thaws toward actual MPG across offseasons', () => {
    const state = buildLeague();
    const target = state.players.find((p) => p.playerId === 'p-0-0')!;
    const before = target.stamina.historicalMpg;
    state.season.regularPlayerStats = [statsRow(target, 1200)];
    advanceYears(state, 1);
    const after = state.players.find((p) => p.playerId === 'p-0-0')!;
    // Played 30 MPG against a ~17 MPG creation baseline: baseline must rise.
    expect(after.stamina.historicalMpg).toBeGreaterThan(before + 3);
  });
});

describe('young shot-diet evolution', () => {
  test('usage/shot/3PA tendencies actually move over multiple offseasons', () => {
    const state = buildLeague();
    const young = state.players.find((p) => p.playerId === 'p-0-0')!;
    const before = { ...young.tendencies };
    advanceYears(state, 4);
    const after = state.players.find((p) => p.playerId === 'p-0-0')!;
    expect(after).toBeDefined();
    expect(after!.tendencies.usageRate).toBeGreaterThan(before.usageRate + 1);
    expect(after!.tendencies.shotRate).toBeGreaterThan(before.shotRate + 0.5);
    expect(after!.tendencies.threePointRate).toBeGreaterThanOrEqual(before.threePointRate);
    expect(after!.summaryRatings.overallRating).toBeGreaterThan(68);
  });
});

describe('performance-aware progression', () => {
  test('efficiency term is signed, sample-shrunk, and flags earned role', () => {
    const state = buildLeague();
    const player = state.players.find((p) => p.playerId === 'p-0-0')!;
    const hot = universePerformanceContextOf({ stats: statsRow(player, 1332), impactIndex: 6, baselineMinutes: 18 });
    const cold = universePerformanceContextOf({ stats: statsRow(player, 999), impactIndex: -5, baselineMinutes: 18 });
    const hotAgain = universePerformanceContextOf({ stats: statsRow(player, 1332), impactIndex: 6, baselineMinutes: 18 });
    expect(hot.efficiencyTerm).toBeGreaterThan(0.3);
    expect(cold.efficiencyTerm).toBeLessThan(-0.3);
    expect(hotAgain.efficiencyTerm).toBe(hot.efficiencyTerm);
    expect(hot.earnedRole).toBe(true);
    const tiny = universePerformanceContextOf({
      stats: { ...statsRow(player, 400), gamesPlayed: 6, seconds: 6 * 30 * 60, fga: 80, fta: 20, points: 110 },
      impactIndex: 6,
      baselineMinutes: 18,
    });
    expect(Math.abs(tiny.efficiencyTerm)).toBeLessThan(Math.abs(hot.efficiencyTerm));
  });

  test('identical twins diverge deterministically by prior-season efficiency', () => {
    const build = (points: number) => {
      const state = buildLeague();
      const target = state.players.find((p) => p.playerId === 'p-0-0')!;
      state.season.regularPlayerStats = [statsRow(target, points)];
      return state;
    };
    const hot = build(1332);
    const cold = build(999);
    advanceYears(hot, 1);
    advanceYears(cold, 1);
    const hotPlayer = hot.players.find((p) => p.playerId === 'p-0-0')!;
    const coldPlayer = cold.players.find((p) => p.playerId === 'p-0-0')!;
    expect(hotPlayer.summaryRatings.overallRating).toBeGreaterThanOrEqual(coldPlayer.summaryRatings.overallRating);
    expect(hotPlayer.detailedRatings.threePoint + hotPlayer.detailedRatings.midrange).toBeGreaterThanOrEqual(
      coldPlayer.detailedRatings.threePoint + coldPlayer.detailedRatings.midrange,
    );
  });
});

describe('split growth families + per-skill soft caps', () => {
  test('growth partition covers all 41 ratings once, with handle in playmaking and block out of perimeter', () => {
    const all = PROGRESSION_GROWTH_FAMILIES.flatMap((f) => [...GROWTH_FAMILY_RATINGS[f]]);
    expect(all).toHaveLength(41);
    expect(new Set(all).size).toBe(41);
    expect(GROWTH_FAMILY_RATINGS.playmaking).toContain('ballHandling');
    expect(GROWTH_FAMILY_RATINGS.shooting).not.toContain('ballHandling');
    expect(GROWTH_FAMILY_RATINGS.rimProtection).toContain('block');
    expect(GROWTH_FAMILY_RATINGS.perimeterDefense).not.toContain('block');
    expect(GROWTH_FAMILY_RATINGS.perimeterDefense).toContain('steal');
  });

  test('rim protection declines faster than perimeter defense late-career', () => {
    expect(progressionGrowthBaseDelta('rimProtection', 40)).toBeLessThan(progressionGrowthBaseDelta('perimeterDefense', 40));
  });

  test('soft cap shrinks gains near the ceiling and yearly gains are bounded', () => {
    expect(progressionSoftCapFactor(70)).toBe(1);
    expect(progressionSoftCapFactor(95)).toBeLessThan(0.5);
    expect(progressionSoftCapFactor(99)).toBeLessThan(progressionSoftCapFactor(90));
    const result = simulatePlayerProgression({
      seed: seedSchema.parse(seedFromString('softcap-check')),
      years: 6,
      player: {
        playerId: playerIdSchema.parse('p-softcap'),
        displayName: 'Softcap Check',
        positions: ['SG'],
        age: 19,
        ratings: {
          insideScoring: 70,
          closeShot: 70,
          midrange: 70,
          threePoint: 70,
          freeThrow: 70,
          ballHandling: 70,
          passing: 70,
          offensiveIq: 70,
          offensiveRebound: 60,
          defensiveRebound: 60,
          perimeterDefense: 68,
          interiorDefense: 55,
          steal: 68,
          block: 50,
          defensiveIq: 68,
          speed: 85,
          strength: 65,
          vertical: 80,
        } as never,
        tendencies: {
          usageRate: 24,
          passRate: 30,
          shotRate: 25,
          driveRate: 20,
          postUpRate: 5,
          rimFrequency: 30,
          shortMidFrequency: 20,
          longMidFrequency: 14,
          cornerThreeFrequency: 8,
          aboveBreakThreeFrequency: 12,
          threePointRate: 25,
          freeThrowRate: 22,
          turnoverRate: 12,
          isolationRate: 12,
          pickAndRollBallHandlerRate: 22,
          pickAndRollRollManRate: 8,
          spotUpRate: 20,
          transitionRate: 20,
          cutRate: 12,
          foulRate: 2,
          stealAttemptRate: 10,
          blockAttemptRate: 8,
          crashOffensiveGlassRate: 10,
        } as never,
        minutesPerGame: 36,
        trajectory: 'Prodigy',
        potentialOverall: 99,
        baselineSummary: { overallRating: 72, offenseRating: 71, defenseRating: 73 },
      },
    });
    const firstYearSpeed = result.rows[1]?.ratings.speed ?? 0;
    expect(firstYearSpeed - 85).toBeLessThanOrEqual(PROGRESSION_MAX_YEARLY_GAIN);
    const peakSpeed = Math.max(...result.rows.map((r) => r.ratings.speed));
    expect(peakSpeed).toBeLessThan(99);
    expect(peakSpeed - 85).toBeLessThan(15);
  });
});

describe('player growth run-rule slider', () => {
  test('growth slider leaves veteran decline untouched at every stop', () => {
    const cohortIds: readonly PlayerId[] = ['p-0-5', 'p-0-6', 'p-0-7', 'p-0-8', 'p-0-9', 'p-0-10', 'p-0-11'].map((id) =>
      playerIdSchema.parse(id),
    );
    const build = (playerGrowth: number) => {
      const state = buildLeague();
      state.universeSettings = { playerGrowth };
      for (const player of state.players) {
        if (!cohortIds.includes(player.playerId)) continue;
        player.age = 35;
        player.summaryRatings.overallRating = 82;
        player.potentialOverall = 84;
      }
      advanceYears(state, 1);
      const byId = new Map(state.players.map((player) => [player.playerId, player]));
      return new Map(
        cohortIds
          .map((id) => byId.get(id))
          .filter((player): player is UniversePlayer => player !== undefined)
          .map((player) => [player.playerId, Object.values(player.detailedRatings).reduce((sum, value) => sum + value, 0)]),
      );
    };

    const slow = build(0);
    const neutral = build(50);
    const fast = build(100);
    const survivors = cohortIds.filter((id) => slow.has(id) && neutral.has(id) && fast.has(id));
    expect(survivors.length).toBeGreaterThanOrEqual(4);
    const total = (ratings: ReadonlyMap<PlayerId, number>) => survivors.reduce((sum, id) => sum + (ratings.get(id) ?? 0), 0);
    // The growth slider scopes to positive development only: a 35-year-old
    // cohort's decline (all-negative family deltas) is identical at every
    // stop instead of being sped up or cushioned by the dial.
    expect(total(fast)).toBe(total(neutral));
    expect(total(slow)).toBe(total(neutral));
  });
});

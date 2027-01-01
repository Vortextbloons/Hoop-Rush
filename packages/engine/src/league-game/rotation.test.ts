import { describe, expect, it } from 'bun:test';
import type { SimulationPlayer } from '@hoop-rush/data-contracts';
import {
  FULL_COURT_FOUL_LIMIT,
  FULL_COURT_FATIGUE_STEPS,
  FULL_COURT_HARD_CAP_BUFFER_SECONDS,
  FULL_COURT_MAX_PLAYER_SECONDS,
  FULL_COURT_MAX_ROSTER,
  FULL_COURT_MIN_ROSTER,
  FULL_COURT_PACE_DEVIATION_SECONDS,
  FULL_COURT_REGULATION_SECONDS,
  FULL_COURT_REGULATION_TEAM_SECONDS,
  FULL_COURT_SEVERE_FATIGUE_ENERGY,
  FULL_COURT_TIRED_ENERGY,
  FullCourtSetupError,
  drainedEnergy,
  fatigueLevelOf,
  fatiguePenaltyOf,
  fatiguedPlayer,
  fullCourtEraHomeCourtScale,
  fullCourtEraMarginScale,
  fullCourtHardCapReached,
  isClosingWindow,
  isGarbageTimeWindow,
  planSubstitution,
  projectFullCourtRotation,
  recoveredEnergy,
  resolveRotationPlan,
  staminaProfileOf,
  type FullCourtRotationContext,
  type FullCourtRotationPlan,
  type FullCourtRotationPlanInput,
  type FullCourtRotationSnapshot,
  type FullCourtSetupErrorCode,
} from './rotation.ts';
import { fullCourtTestPlayer, fullCourtTestRoster } from './game-test-support.ts';
import { buildSimulationPlayer, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { makeProbability, twoPointAnchorFactor } from '../sim/shooting.ts';
import { freeThrowProbability } from '../sim/fouls.ts';
import { shootingFatigueFractionOf } from '../sim/shooting-fatigue.ts';
import { buildShotVariants, simulationPlayerContentId } from '../sim/possession-player-tables.ts';
import { prepareTeam, LEAGUE_TALENT_COMPRESSION } from '../sim/prepare.ts';
import { shootingThreat } from '../sim/interactions.ts';
import { ACTION_TYPES } from '../sim/usage.ts';
import { SHOT_ZONES } from '../domain/zones.ts';

function expectSetupError(run: () => unknown, code: FullCourtSetupErrorCode): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(FullCourtSetupError);
    expect((error as FullCourtSetupError).code).toBe(code);
    return;
  }
  throw new Error(`expected FullCourtSetupError with code ${code}`);
}

function idsOf(plan: FullCourtRotationPlan): string[] {
  return plan.roster.map((player) => player.playerId);
}

function startingIds(plan: FullCourtRotationPlan): string[] {
  return plan.startingSlots.map((index) => plan.roster[index]?.playerId ?? '');
}

function snapshotOfPlan(plan: FullCourtRotationPlan, overrides: Partial<FullCourtRotationSnapshot> = {}): FullCourtRotationSnapshot {
  return {
    plan,
    slots: plan.startingSlots,
    energies: plan.roster.map(() => 1),
    fouls: plan.roster.map(() => 0),
    emergency: plan.roster.map(() => false),
    playedSeconds: plan.roster.map(() => 0),
    stintSeconds: plan.roster.map(() => 0),
    ...overrides,
  };
}

const EARLY: FullCourtRotationContext = { globalSeconds: 600, period: 0, periodSecondsRemaining: 120, scoreMargin: 0 };

const CLOSING: FullCourtRotationContext = { globalSeconds: 2760, period: 3, periodSecondsRemaining: 60, scoreMargin: 3 };

describe('rotation plan construction', () => {
  it('rejects rosters outside five to twelve players', () => {
    expectSetupError(() => resolveRotationPlan([]), 'roster-size');
    expectSetupError(() => resolveRotationPlan(fullCourtTestRoster('tiny', FULL_COURT_MIN_ROSTER - 1)), 'roster-size');
    expectSetupError(() => resolveRotationPlan(fullCourtTestRoster('huge', FULL_COURT_MAX_ROSTER + 1)), 'roster-size');
    expect(() => resolveRotationPlan(fullCourtTestRoster('min', FULL_COURT_MIN_ROSTER))).not.toThrow();
    expect(() => resolveRotationPlan(fullCourtTestRoster('max', FULL_COURT_MAX_ROSTER))).not.toThrow();
  });

  it('rejects duplicate players', () => {
    const roster = fullCourtTestRoster('dup', 6);
    const first = roster[0];
    if (first === undefined) throw new Error('fixture missing');
    expectSetupError(() => resolveRotationPlan([first, ...roster.slice(1), first]), 'duplicate-player');
  });

  it('requires five available players and honors the availability seam', () => {
    const roster = fullCourtTestRoster('avail', 7);
    expectSetupError(
      () =>
        resolveRotationPlan(
          roster,
          {},
          roster.map((player, index) => ({ playerId: player.playerId, available: index < 3 })),
        ),
      'insufficient-available',
    );
    const plan = resolveRotationPlan(
      roster,
      {},
      roster.map((player, index) => ({ playerId: player.playerId, available: index !== 0 })),
    );
    expect(plan.available[0]).toBe(false);
    expect(plan.available.filter(Boolean)).toHaveLength(6);
    expect(plan.targetSeconds[0]).toBe(0);
    expect(startingIds(plan)).not.toContain(roster[0]?.playerId ?? '');
    expect(plan.startingSlots).toHaveLength(FULL_COURT_MIN_ROSTER);
  });

  it('moves a versatile guard to shooting guard when a point guard can cover the first slot', () => {
    const roster = fullCourtTestRoster('fit', 5);
    const pointGuard = fullCourtTestPlayer({ index: 0, prefix: 'fit', rating: 65 });
    const versatile = fullCourtTestPlayer({ index: 1, prefix: 'fit', rating: 95 });
    roster[0] = pointGuard;
    roster[1] = { ...versatile, positions: ['PG', 'SG'] };
    expect(resolveRotationPlan(roster).startingSlots).toEqual([0, 1, 2, 3, 4]);
  });

  it('gives deep reserves fewer minutes than established rotation players', () => {
    const roster = Array.from({ length: 12 }, (_, index) =>
      fullCourtTestPlayer({ index, prefix: 'depth', minutesPerGame: index < 5 ? 34 : index < 9 ? 18 : 6 }),
    );
    const { targetSeconds } = resolveRotationPlan(roster);
    expect(targetSeconds[0]).toBeGreaterThan(30 * 60);
    expect(targetSeconds[5]).toBeGreaterThan(10 * 60);
    expect(targetSeconds[11]).toBeLessThan(6 * 60);
    expect(targetSeconds.reduce((sum, seconds) => sum + seconds, 0)).toBe(240 * 60);
  });

  it('allocates exactly 240 regulation minutes across a deep roster', () => {
    const plan = resolveRotationPlan(fullCourtTestRoster('deep', 12));
    const total = plan.targetSeconds.reduce((sum, value) => sum + value, 0);
    expect(total).toBe(FULL_COURT_REGULATION_TEAM_SECONDS);
    expect(plan.notes.map((note) => note.code)).toContain('auto-rotation');
    for (const seconds of plan.targetSeconds) {
      expect(seconds).toBeGreaterThanOrEqual(0);
      expect(seconds).toBeLessThanOrEqual(FULL_COURT_MAX_PLAYER_SECONDS);
    }
  });

  it('gives rested players more automatic minutes when stamina is known', () => {
    const roster = fullCourtTestRoster('staff-minutes', 8);
    const baseline = resolveRotationPlan(roster);
    const plan = resolveRotationPlan(
      roster,
      {},
      roster.map((player, index) => ({
        playerId: player.playerId,
        available: true,
        staminaRating: index === 0 ? 45 : 95,
        energy: index === 0 ? 0.5 : 1,
      })),
    );

    expect(plan.targetSeconds[0] ?? 0).toBeLessThan(baseline.targetSeconds[0] ?? 0);
    expect(plan.targetSeconds.reduce((sum, value) => sum + value, 0)).toBe(FULL_COURT_REGULATION_TEAM_SECONDS);
  });

  it('keeps an explicit legal plan unchanged and normalizes an illegal one', () => {
    const roster = fullCourtTestRoster('targets', 8);
    const legal: Record<string, number> = {};
    const minutes = [38, 36, 34, 32, 30, 26, 24, 20];
    roster.forEach((player, index) => {
      legal[player.playerId] = minutes[index] ?? 0;
    });
    const exact = resolveRotationPlan(roster, { minuteTargets: legal });
    expect(exact.notes.map((note) => note.code)).not.toContain('targets-scaled');
    expect(exact.targetSeconds.reduce((sum, value) => sum + value, 0)).toBe(FULL_COURT_REGULATION_TEAM_SECONDS);

    const short: Record<string, number> = {};
    roster.forEach((player) => {
      short[player.playerId] = 12;
    });
    const scaled = resolveRotationPlan(roster, { minuteTargets: short });
    expect(scaled.notes.map((note) => note.code)).toContain('targets-scaled');
    expect(scaled.targetSeconds.reduce((sum, value) => sum + value, 0)).toBe(FULL_COURT_REGULATION_TEAM_SECONDS);
  });

  it('fills a short minute plan from available reserves and gives injured players zero minutes', () => {
    const roster = fullCourtTestRoster('short-handed', 8);
    const minuteTargets = Object.fromEntries(roster.map((player, index) => [player.playerId, index < 5 ? 48 : 0]));
    const plan = resolveRotationPlan(roster, { minuteTargets }, [
      { playerId: roster[0]?.playerId ?? '', available: false, reason: 'injury' },
    ]);
    expect(plan.targetSeconds.slice(0, 5)).toEqual([0, 2880, 2880, 2880, 2880]);
    expect(plan.targetSeconds.slice(5).reduce((sum, seconds) => sum + seconds, 0)).toBe(2880);
    expect(plan.notes.map((note) => note.code)).toContain('targets-scaled');
  });

  it('rejects out-of-range minute targets and malformed lineups', () => {
    const roster = fullCourtTestRoster('bad', 7);
    const target = roster[0]?.playerId ?? '';
    expectSetupError(() => resolveRotationPlan(roster, { minuteTargets: { [target]: 49 } }), 'invalid-target');
    expectSetupError(() => resolveRotationPlan(roster, { minuteTargets: { [target]: -1 } }), 'invalid-target');
    expectSetupError(() => resolveRotationPlan(roster, { startingFive: [target] }), 'invalid-lineup');
    expectSetupError(() => resolveRotationPlan(roster, { startingFive: [target, target, target, target, target] }), 'invalid-lineup');
    expectSetupError(() => resolveRotationPlan(roster, { startingFive: ['ghost', target, target, target, target] }), 'invalid-lineup');
  });

  it('substitutes an unavailable starter instead of fielding four', () => {
    const roster = fullCourtTestRoster('starters', 7);
    const requested = roster.slice(0, 5).map((player) => player.playerId);
    const plan = resolveRotationPlan(roster, { startingFive: requested }, [
      { playerId: requested[0] ?? '', available: false, reason: 'injury' },
    ]);
    expect(startingIds(plan)).not.toContain(requested[0] ?? '');
    expect(new Set(plan.startingSlots).size).toBe(FULL_COURT_MIN_ROSTER);
    expect(plan.notes.map((note) => note.code)).toContain('starter-unavailable');
  });

  it('derives stamina from workload and honors catalog ratings', () => {
    const lowMinutes = fullCourtTestPlayer({ prefix: 'low', index: 0, minutesPerGame: 14 });
    const highMinutes = fullCourtTestPlayer({ prefix: 'high', index: 0, minutesPerGame: 40 });
    const sparse = fullCourtTestPlayer({ prefix: 'sparse', index: 0, minutesPerGame: 40, gamesPlayed: 1 });
    const unknown: SimulationPlayer = { ...lowMinutes, anchors: undefined };

    const low = staminaProfileOf(lowMinutes);
    const high = staminaProfileOf(highMinutes);
    expect(high.capacityScale).toBeGreaterThan(low.capacityScale);
    expect(low.source).toBe('historical-workload');
    expect(unknown.anchors).toBeUndefined();
    expect(staminaProfileOf(unknown).source).toBe('prior');

    const sparseScale = staminaProfileOf(sparse).capacityScale;
    expect(sparseScale).toBeGreaterThan(low.capacityScale);
    expect(sparseScale).toBeLessThan(high.capacityScale);

    const elite = staminaProfileOf(lowMinutes, { rating: 95 });
    const poor = staminaProfileOf(lowMinutes, { rating: 45 });
    expect(elite.source).toBe('catalog-rating');
    expect(elite.capacityScale).toBeGreaterThan(poor.capacityScale);
    expect(staminaProfileOf(lowMinutes, { stamina: 0.5 }).source).toBe('override');
  });

  it('drains by live time and restores on the bench', () => {
    const profile = staminaProfileOf(fullCourtTestPlayer({ prefix: 'e', index: 0 }));
    const half = drainedEnergy(1, profile, FULL_COURT_REGULATION_SECONDS / 2);
    expect(half).toBeLessThan(1);
    expect(half).toBeGreaterThan(0);
    const full = drainedEnergy(1, profile, FULL_COURT_REGULATION_SECONDS * 2);
    expect(full).toBe(0);
    expect(recoveredEnergy(0, FULL_COURT_REGULATION_SECONDS * 2)).toBe(1);
  });

  it('maps energy onto bounded, accelerated fatigue levels', () => {
    expect(fatigueLevelOf(1)).toBe(0);
    expect(fatigueLevelOf(0)).toBe(FULL_COURT_FATIGUE_STEPS);
    expect(fatiguePenaltyOf(0)).toBe(0);
    expect(fatiguePenaltyOf(FULL_COURT_FATIGUE_STEPS)).toBe(1);
    expect(fatiguePenaltyOf(1)).toBeGreaterThan(0);
    expect(fatiguePenaltyOf(2) - fatiguePenaltyOf(1)).toBeGreaterThan(fatiguePenaltyOf(1) - fatiguePenaltyOf(0));
    expect(fatiguePenaltyOf(3) - fatiguePenaltyOf(2)).toBeGreaterThan(fatiguePenaltyOf(2) - fatiguePenaltyOf(1));

    const base = fullCourtTestPlayer({ prefix: 'fat', index: 0, rating: 80 });
    expect(fatiguedPlayer(base, 0)).toBe(base);
    const tired = fatiguedPlayer(base, FULL_COURT_FATIGUE_STEPS);
    expect(tired.playerId).toBe(base.playerId);
    expect(tired.playerVersionId).toBe(base.playerVersionId);
    expect(tired.ratings.ballHandling).toBeLessThan(base.ratings.ballHandling);
    expect(tired.ratings.threePoint).toBeLessThan(base.ratings.threePoint);
    expect(tired.ratings.defensiveIq).toBeLessThan(base.ratings.defensiveIq);
    for (const key of Object.keys(base.ratings) as Array<keyof SimulationPlayer['ratings']>) {
      expect(tired.ratings[key]).toBeGreaterThanOrEqual(40);
    }
  });

  it('costs anchored and generated shooters comparably at exhaustion (post-anchor fatigue)', () => {
    const anchored = fullCourtTestPlayer({ prefix: 'fatanch', index: 2, rating: 80 });
    const generated = buildSimulationPlayer({
      playerId: anchored.playerId,
      displayName: anchored.displayName,
      positions: anchored.positions,
      playerVersionId: anchored.playerVersionId,
      ratings: anchored.ratings,
    });
    const defender = fullCourtTestPlayer({ prefix: 'fatdef', index: 4, rating: 72 });
    const deltaOf = (player: SimulationPlayer, zone: Parameters<typeof makeProbability>[3]): number => {
      const anchor = twoPointAnchorFactor(player, DEFAULT_ERA_SIM_PROFILE);
      const fresh = makeProbability(player, defender, DEFAULT_ERA_SIM_PROFILE, zone, 'spotUp', 12, {
        spacing: 0.5,
        twoPointAnchor: anchor,
      });
      const tired = fatiguedPlayer(player, FULL_COURT_FATIGUE_STEPS);
      const spent = makeProbability(tired, defender, DEFAULT_ERA_SIM_PROFILE, zone, 'spotUp', 12, { spacing: 0.5, twoPointAnchor: anchor });
      return spent - fresh;
    };
    for (const zone of ['rim', 'shortMid', 'longMid', 'aboveBreakThree'] as const) {
      const anchoredDelta = deltaOf(anchored, zone);
      const generatedDelta = deltaOf(generated, zone);
      expect(Math.abs(anchoredDelta - generatedDelta)).toBeLessThan(0.02);
      expect(anchoredDelta).toBeLessThan(-0.015);
    }
    // Corner threes were nearly fatigue-proof before the post-anchor penalty.
    expect(deltaOf(anchored, 'cornerThree')).toBeLessThan(-0.015);
    expect(Math.abs(deltaOf(anchored, 'cornerThree') - deltaOf(generated, 'cornerThree'))).toBeLessThan(0.02);
    // Free throws barely move with fatigue for either population.
    const tiredGenerated = fatiguedPlayer(generated, FULL_COURT_FATIGUE_STEPS);
    const ftDelta =
      freeThrowProbability(tiredGenerated, DEFAULT_ERA_SIM_PROFILE) - freeThrowProbability(generated, DEFAULT_ERA_SIM_PROFILE);
    expect(ftDelta).toBeGreaterThan(-0.04);
  });

  it('registers bucket fatigue fractions and restores them at zero', () => {
    const base = fullCourtTestPlayer({ prefix: 'fatrest', index: 1, rating: 78 });
    expect(fatiguedPlayer(base, 0)).toBe(base);
    expect(shootingFatigueFractionOf(base)).toBe(0);
    expect(shootingFatigueFractionOf(fatiguedPlayer(base, FULL_COURT_FATIGUE_STEPS / 2))).toBeCloseTo(0.43, 6);
    expect(shootingFatigueFractionOf(fatiguedPlayer(base, FULL_COURT_FATIGUE_STEPS))).toBe(1);
  });

  it('keeps fatigued players distinct from serialized clones in content identity', () => {
    const base = fullCourtTestPlayer({ prefix: 'fatclone', index: 1, rating: 78 });
    const tired = fatiguedPlayer(base, FULL_COURT_FATIGUE_STEPS);
    const clone = structuredClone(tired);
    // Identical serialized content, different registered fatigue: the
    // content identity must still differ so shared prep caches cannot
    // serve one twin's tables for the other.
    expect(JSON.stringify(clone)).toBe(JSON.stringify(tired));
    expect(shootingFatigueFractionOf(clone)).toBe(0);
    expect(simulationPlayerContentId(clone)).not.toBe(simulationPlayerContentId(tired));
    expect(simulationPlayerContentId(structuredClone(base))).toBe(simulationPlayerContentId(base));
  });

  it('retains most of an exhausted elite shooter gravity threat', () => {
    const elite = fullCourtTestPlayer({ prefix: 'fatgrav', index: 2, rating: 92 });
    const tired = fatiguedPlayer(elite, FULL_COURT_FATIGUE_STEPS);
    const retention = shootingThreat(tired) / shootingThreat(elite);
    expect(retention).toBeGreaterThan(0.5);
    expect(retention).toBeLessThan(0.75);
  });

  it('carries post-anchor fatigue through league prep with talent compression', () => {
    const roster = fullCourtTestRoster('fatprep', 5, () => ({ rating: 80 }));
    const profile = DEFAULT_ERA_SIM_PROFILE;
    const freshTeam = { teamId: 'fp', displayName: 'FP', players: roster };
    const tiredPlayers = roster.map((player) => fatiguedPlayer(player, FULL_COURT_FATIGUE_STEPS));
    const tiredTeam = { teamId: 'fp', displayName: 'FP', players: tiredPlayers };
    const calibrationOf = (team: typeof freshTeam, players: readonly SimulationPlayer[]): number => {
      const prep = prepareTeam(team, profile, { interactionPass: true, talentCompression: LEAGUE_TALENT_COMPRESSION });
      const variants = buildShotVariants(players, profile, prep, prep.keyOf, [() => undefined], 1);
      const calibration = variants[0]?.[5] ?? [];
      const cell = (2 * ACTION_TYPES.length + ACTION_TYPES.indexOf('spotUp')) * SHOT_ZONES.length + SHOT_ZONES.indexOf('aboveBreakThree');
      return calibration[cell] ?? 0;
    };
    const fresh = calibrationOf(freshTeam, roster);
    const tired = calibrationOf(tiredTeam, tiredPlayers);
    expect(tired).toBeLessThan(fresh - 0.03);
  });
});

describe('substitution decisions', () => {
  it('exits a disqualified player at the next opportunity', () => {
    const plan = resolveRotationPlan(fullCourtTestRoster('foul', 7));
    const out = plan.startingSlots[2] ?? 0;
    const fouls = plan.roster.map((_player, index) => (index === out ? FULL_COURT_FOUL_LIMIT : 0));
    const decision = planSubstitution(snapshotOfPlan(plan, { fouls }), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('foul-out');
    expect(decision.outIndex).toBe(out);
    expect(plan.startingSlots).not.toContain(decision.inIndex);
  });

  it('removes an injured player at the next opportunity', () => {
    const plan = resolveRotationPlan(fullCourtTestRoster('injury-swap', 7));
    const out = plan.startingSlots[0] ?? 0;
    const injured = plan.roster.map((_player, index) => index === out);
    const decision = planSubstitution(snapshotOfPlan(plan, { injured }), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('injury');
    expect(decision.outIndex).toBe(out);
    expect(plan.startingSlots).not.toContain(decision.inIndex);
  });

  it('uses emergency continuation when nobody can replace a disqualified player', () => {
    const plan = resolveRotationPlan(fullCourtTestRoster('stuck', FULL_COURT_MIN_ROSTER));
    const fouls = plan.roster.map(() => FULL_COURT_FOUL_LIMIT);
    const decision = planSubstitution(snapshotOfPlan(plan, { fouls }), EARLY);
    expect(decision.kind).toBe('emergency');
  });

  it('replaces a severely fatigued player with a fresher reserve', () => {
    const plan = resolveRotationPlan(fullCourtTestRoster('tired', 8));
    const out = plan.startingSlots[0] ?? 0;
    const energies = plan.roster.map((_player, index) => (index === out ? FULL_COURT_SEVERE_FATIGUE_ENERGY - 0.05 : 1));
    const stintSeconds = plan.startingSlots.map(() => 600);
    const decision = planSubstitution(snapshotOfPlan(plan, { energies, stintSeconds }), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.outIndex).toBe(out);
    expect(decision.reason).toBe('fatigue');
    expect(plan.startingSlots).not.toContain(decision.inIndex);
  });

  it('prefers a position-eligible reserve when a starter fouls out', () => {
    const roster = fullCourtTestRoster('foul-fit', 8);
    const starters = roster.slice(0, 5).map((player) => player.playerId);
    const plan = resolveRotationPlan(roster, { startingFive: starters });
    const pointGuard = plan.startingSlots[0] ?? 0;
    const fouls = plan.roster.map((_player, index) => (index === pointGuard ? FULL_COURT_FOUL_LIMIT : 0));
    const playedSeconds = plan.roster.map((_player, index) => (index === 7 ? 0 : (plan.targetSeconds[index] ?? 0)));
    const decision = planSubstitution(snapshotOfPlan(plan, { fouls, playedSeconds }), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('foul-out');
    expect(decision.slot).toBe(0);
    expect(decision.inIndex).toBe(5);
  });

  it('falls back to the bench when no reserve can fill the vacated position', () => {
    const roster = fullCourtTestRoster('foul-fallback', 7).map((player, index) =>
      index === 5 ? { ...player, positions: ['SF' as const] } : player,
    );
    const starters = roster.slice(0, 5).map((player) => player.playerId);
    const plan = resolveRotationPlan(roster, { startingFive: starters });
    const fouls = plan.roster.map((_player, index) => (index === 0 ? FULL_COURT_FOUL_LIMIT : 0));
    const decision = planSubstitution(snapshotOfPlan(plan, { fouls }), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('foul-out');
    expect([5, 6]).toContain(decision.inIndex);
  });

  it('prefers a position-eligible reserve on a fatigue swap', () => {
    const roster = fullCourtTestRoster('tired-fit', 8);
    const starters = roster.slice(0, 5).map((player) => player.playerId);
    const plan = resolveRotationPlan(roster, { startingFive: starters });
    const pointGuard = plan.startingSlots[0] ?? 0;
    const energies = plan.roster.map((_player, index) => (index === pointGuard ? FULL_COURT_TIRED_ENERGY - 0.05 : index === 5 ? 0.6 : 1));
    const decision = planSubstitution(snapshotOfPlan(plan, { energies, stintSeconds: plan.startingSlots.map(() => 600) }), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('fatigue');
    expect(decision.outIndex).toBe(pointGuard);
    expect(decision.inIndex).toBe(5);
  });

  it('still replaces an exhausted starter when the eligible reserve is too tired', () => {
    const roster = fullCourtTestRoster('tired-fallback', 8);
    const starters = roster.slice(0, 5).map((player) => player.playerId);
    const plan = resolveRotationPlan(roster, { startingFive: starters });
    const pointGuard = plan.startingSlots[0] ?? 0;
    const energies = plan.roster.map((_player, index) => (index === pointGuard ? 0.1 : index === 5 ? 0.2 : 1));
    const decision = planSubstitution(snapshotOfPlan(plan, { energies, stintSeconds: plan.startingSlots.map(() => 600) }), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('fatigue');
    expect(decision.outIndex).toBe(pointGuard);
    expect(decision.inIndex).not.toBe(5);
  });

  it('brings the closing five in during a close fourth quarter', () => {
    const roster = fullCourtTestRoster('closer', 9);
    const five = roster.slice(0, 5).map((player) => player.playerId);
    const closing = roster.slice(4, 9).map((player) => player.playerId);
    const plan = resolveRotationPlan(roster, { startingFive: five, closingFive: closing });
    const decision = planSubstitution(snapshotOfPlan(plan), CLOSING);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('closing-five');
    expect(plan.closingSlots).toContain(decision.inIndex);
    expect(plan.closingSlots).not.toContain(decision.outIndex);
  });

  it('keeps the closing five on the floor once they are out there', () => {
    const roster = fullCourtTestRoster('closer2', 9);
    const five = roster.slice(0, 5).map((player) => player.playerId);
    const closing = roster.slice(4, 9).map((player) => player.playerId);
    const plan = resolveRotationPlan(roster, { startingFive: five, closingFive: closing });
    const decision = planSubstitution(snapshotOfPlan(plan, { slots: plan.closingSlots }), CLOSING);
    expect(decision.kind).toBe('none');
  });

  it('ignores retired unit schedules and rules in automatic decisions', () => {
    const roster = fullCourtTestRoster('legacy-effects', 9);
    const ids = roster.map((player) => player.playerId);
    const startingFive = ids.slice(0, 5);
    const closingFive = ids.slice(4, 9);
    const legacy = {
      startingFive,
      closingFive,
      units: [{ name: 'Second Five', playerIds: closingFive, plannedMinutes: 6 }],
      rules: [
        { ruleId: 'foul', kind: 'foul-trouble', playerId: ids[0] ?? '', foulLimit: 2, replacementPlayerId: ids[5] ?? '' },
        {
          ruleId: 'closing',
          kind: 'closing-lineup',
          secondsRemainingMax: 600,
          scoreMarginMax: 12,
          lineup: [0, 1, 2, 3, 7].map((index) => ids[index] ?? ''),
        },
      ],
    } as unknown as FullCourtRotationPlanInput;
    const automatic = resolveRotationPlan(roster, { startingFive, closingFive });
    const plan = resolveRotationPlan(roster, legacy);
    expect(plan.units).toEqual([{ name: 'Second Five', rosterIndices: plan.closingSlots.slice(0, 5), plannedMinutes: 6 }]);
    expect(plan.startingSlots).toEqual(automatic.startingSlots);
    expect(plan.closingSlots).toEqual(automatic.closingSlots);
    expect(plan.targetSeconds).toEqual(automatic.targetSeconds);

    const secondQuarter: FullCourtRotationContext = {
      globalSeconds: 780,
      period: 1,
      periodSecondsRemaining: 660,
      scoreMargin: 0,
      legalWindow: true,
    };
    const stintSeconds = plan.startingSlots.map(() => 120);
    expect(planSubstitution(snapshotOfPlan(plan, { stintSeconds }), secondQuarter).kind).toBe('none');

    const fouls = plan.roster.map((_player, index) => (index === 0 ? 2 : 0));
    expect(planSubstitution(snapshotOfPlan(plan, { fouls }), { ...EARLY, legalWindow: true }).kind).toBe('none');

    const closing = planSubstitution(snapshotOfPlan(plan), CLOSING);
    expect(closing.kind).toBe('swap');
    if (closing.kind !== 'swap') return;
    expect(closing.reason).toBe('closing-five');
  });

  it.each([FULL_COURT_SEVERE_FATIGUE_ENERGY, FULL_COURT_TIRED_ENERGY])(
    'keeps a closer benched after a fatigue swap with %s energy',
    (energy) => {
      const roster = fullCourtTestRoster('spent-closer', 8);
      const five = roster.slice(0, 5).map((player) => player.playerId);
      const plan = resolveRotationPlan(roster, { startingFive: five, closingFive: five });
      const tired = plan.startingSlots[0] ?? 0;
      const snapshot = snapshotOfPlan(plan, {
        energies: roster.map((_, index) => (index === tired ? energy : 1)),
        stintSeconds: five.map(() => 600),
      });
      const swap = planSubstitution(snapshot, CLOSING);
      expect(swap.kind).toBe('swap');
      if (swap.kind !== 'swap') return;
      expect(swap.reason).toBe('fatigue');
      expect(swap.outIndex).toBe(tired);
      const slots = snapshot.slots.map((slot, index) => (index === swap.slot ? swap.inIndex : slot));
      expect(planSubstitution({ ...snapshot, slots }, CLOSING).kind).toBe('none');
    },
  );

  it('does not pull a starter before the minimum stint elapses', () => {
    const plan = resolveRotationPlan(fullCourtTestRoster('stint', 9));
    const out = plan.startingSlots[0] ?? 0;
    const energies = plan.roster.map((_player, index) => (index === out ? FULL_COURT_TIRED_ENERGY - 0.05 : 1));
    const decision = planSubstitution(snapshotOfPlan(plan, { energies, stintSeconds: plan.startingSlots.map(() => 30) }), EARLY);
    expect(decision.kind).toBe('none');
  });

  it('paces a star whose minutes run ahead of plan', () => {
    const roster = fullCourtTestRoster('pace', 9);
    const star = roster[0];
    if (star === undefined) throw new Error('fixture missing');
    const targets: Record<string, number> = { [star.playerId]: 36 };
    for (const player of roster.slice(1, 5)) targets[player.playerId] = 36;
    for (const player of roster.slice(5)) targets[player.playerId] = 18;
    const plan = resolveRotationPlan(roster, { minuteTargets: targets });
    const starSlot = plan.startingSlots.indexOf(0);
    expect(starSlot).toBeGreaterThanOrEqual(0);

    const behind = plan.roster.map((_player, index) => (index === 0 ? (plan.targetSeconds[0] ?? 0) : 0));
    const decision = planSubstitution(
      snapshotOfPlan(plan, { playedSeconds: behind, stintSeconds: plan.startingSlots.map((index) => (index === 0 ? 900 : 10)) }),
      EARLY,
    );
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('minute-target');
    expect(decision.outIndex).toBe(0);
  });

  it('enforces a hard minute limit ahead of the pace target', () => {
    const roster = fullCourtTestRoster('cap', 9);
    const capped = roster[0];
    if (capped === undefined) throw new Error('fixture missing');
    const plan = resolveRotationPlan(roster, { minuteLimits: { [capped.playerId]: 22 } });
    expect(plan.hardCapSeconds?.[0]).toBe(22 * 60);
    expect(plan.hardCapSeconds?.[1]).toBeNull();

    const playedSeconds = plan.roster.map((_player, index) => (index === 0 ? 22 * 60 - 30 : 0));
    const decision = planSubstitution(snapshotOfPlan(plan, { playedSeconds }), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('minute-limit');
    expect(decision.outIndex).toBe(0);
  });

  it('allows one overtime period of grace above a hard minute limit', () => {
    const roster = fullCourtTestRoster('capot', 9);
    const capped = roster[0];
    if (capped === undefined) throw new Error('fixture missing');
    const plan = resolveRotationPlan(roster, { minuteLimits: { [capped.playerId]: 22 } });
    const cap = 22 * 60;
    expect(fullCourtHardCapReached(plan, 0, cap - FULL_COURT_HARD_CAP_BUFFER_SECONDS - 1, 0)).toBe(false);
    expect(fullCourtHardCapReached(plan, 0, cap - FULL_COURT_HARD_CAP_BUFFER_SECONDS, 0)).toBe(true);
    expect(fullCourtHardCapReached(plan, 0, cap + 5 * 60 - 1, 4)).toBe(true);
    expect(fullCourtHardCapReached(plan, 0, cap + 3 * 60, 4)).toBe(false);
    expect(fullCourtHardCapReached(plan, 1, 48 * 60, 0)).toBe(false);
    expect(fullCourtHardCapReached(plan, 0, 0, 0)).toBe(false);
  });

  it('never removes an emergency continuation player', () => {
    const plan = resolveRotationPlan(fullCourtTestRoster('em', 6));
    const stuck = plan.startingSlots[0] ?? 0;
    const energies = plan.roster.map((_player, index) => (index === stuck ? 0 : 1));
    const emergency = plan.roster.map((_player, index) => index === stuck);
    const decision = planSubstitution(
      snapshotOfPlan(plan, { energies, emergency, stintSeconds: plan.startingSlots.map(() => 900) }),
      EARLY,
    );
    if (decision.kind === 'swap') expect(decision.outIndex).not.toBe(stuck);
  });

  it('leaves a healthy rotation alone', () => {
    const plan = resolveRotationPlan(fullCourtTestRoster('healthy', 8));
    const decision = planSubstitution(snapshotOfPlan(plan, { stintSeconds: plan.startingSlots.map(() => 120) }), EARLY);
    expect(decision.kind).toBe('none');
  });

  it('resolves equal candidates by stable roster order', () => {
    const roster = fullCourtTestRoster('stable', 8);
    const plan = resolveRotationPlan(roster, {
      startingFive: roster.slice(0, 5).map((player) => player.playerId),
      substitutionPriority: {},
    });
    const out = plan.startingSlots[3] ?? 0;
    const fouls = plan.roster.map((_player, index) => (index === out ? FULL_COURT_FOUL_LIMIT : 0));
    const run = () => planSubstitution(snapshotOfPlan(plan, { fouls, playedSeconds: plan.roster.map(() => 0) }), EARLY);
    const first = run();
    const second = run();
    expect(first).toEqual(second);
    expect(idsOf(plan)).toEqual(roster.map((player) => player.playerId));
  });

  it('only treats the closing window as live in a close fourth quarter', () => {
    expect(isClosingWindow(CLOSING)).toBe(true);
    expect(isClosingWindow({ ...CLOSING, period: 2 })).toBe(false);
    expect(isClosingWindow({ ...CLOSING, scoreMargin: 25 })).toBe(false);
    expect(isClosingWindow({ ...CLOSING, period: 4, scoreMargin: 25 })).toBe(true);
  });

  it('empties the bench in a decided fourth quarter instead of closing with starters', () => {
    const garbage: FullCourtRotationContext = { globalSeconds: 2580, period: 3, periodSecondsRemaining: 300, scoreMargin: 24 };
    expect(isGarbageTimeWindow(garbage)).toBe(true);
    // Tiered by clock: 25+ from 12:00 out, 20+ from 9:00 out, 15+ in the final 6:00.
    expect(isGarbageTimeWindow({ ...garbage, scoreMargin: 14 })).toBe(false);
    expect(isGarbageTimeWindow({ ...garbage, scoreMargin: 19, periodSecondsRemaining: 500 })).toBe(false);
    expect(isGarbageTimeWindow({ ...garbage, scoreMargin: 26, periodSecondsRemaining: 700 })).toBe(true);
    expect(isGarbageTimeWindow({ ...garbage, scoreMargin: 24, periodSecondsRemaining: 700 })).toBe(false);
    expect(isGarbageTimeWindow({ ...garbage, periodSecondsRemaining: 361 })).toBe(true);
    expect(isGarbageTimeWindow({ ...garbage, period: 2 })).toBe(false);
    // Era scaling: lower-scoring eras bench-clear at proportionally smaller
    // margins (1990s shipped profile vs the 2020s baseline).
    expect(fullCourtEraMarginScale({ pace: 94.581, leagueTsPct: 0.5609 })).toBeCloseTo(1, 5);
    expect(fullCourtEraMarginScale({ pace: 95.017, leagueTsPct: 0.5207 })).toBeCloseTo(0.93, 2);
    // Home-court scale: modern baseline, growing as 3P rate falls (1960s ~1.3x).
    expect(fullCourtEraHomeCourtScale({ league3PARate: 0.4036 })).toBeCloseTo(1, 5);
    expect(fullCourtEraHomeCourtScale({ league3PARate: 0.2915 })).toBeCloseTo(1.083, 2);
    expect(fullCourtEraHomeCourtScale({ league3PARate: 0 })).toBeCloseTo(1.3, 5);
    expect(fullCourtEraHomeCourtScale({ league3PARate: 0.5 })).toBeCloseTo(1, 5);
    const scaled: FullCourtRotationContext = { ...garbage, scoreMargin: 18, periodSecondsRemaining: 500 };
    expect(isGarbageTimeWindow(scaled)).toBe(false);
    expect(isGarbageTimeWindow({ ...scaled, garbageMarginScale: 0.85 })).toBe(true);
    expect(isGarbageTimeWindow({ ...scaled, garbageMarginScale: 1.1 })).toBe(false);

    const plan = resolveRotationPlan(fullCourtTestRoster('garbage-time', 8));
    // Core players have done their workload (played = planned target), so
    // garbage time may sit them for the deepest bench.
    const workedSnapshot = snapshotOfPlan(plan, { playedSeconds: [...plan.targetSeconds] });
    const decision = planSubstitution(workedSnapshot, garbage);
    expect(decision.kind).toBe('swap');
    if (decision.kind === 'swap') {
      expect(decision.reason).toBe('garbage-time');
      expect(plan.startingSlots).toContain(decision.outIndex);
      expect(plan.startingSlots).not.toContain(decision.inIndex);
    }

    // Same margin too early in the quarter is not garbage time yet.
    expect(planSubstitution(snapshotOfPlan(plan), { ...garbage, periodSecondsRemaining: 600 }).kind).toBe('none');
  });

  it('keeps the pace threshold generous enough for a 48-minute game', () => {
    const plan = resolveRotationPlan(fullCourtTestRoster('pace2', 8));
    const expectedAtQuarter = plan.roster.map((_player, index) => (plan.targetSeconds[index] ?? 0) * 0.25);
    const played = expectedAtQuarter.map((value) => value + FULL_COURT_PACE_DEVIATION_SECONDS - 1);
    const decision = planSubstitution(snapshotOfPlan(plan, { playedSeconds: played, stintSeconds: plan.startingSlots.map(() => 200) }), {
      ...EARLY,
      globalSeconds: FULL_COURT_REGULATION_SECONDS * 0.25,
    });
    expect(decision.kind).toBe('none');
  });
});

describe('star staggering', () => {
  function staggerFixture(prefix: string, size = 8) {
    const roster = fullCourtTestRoster(prefix, size);
    const ids = roster.map((player) => player.playerId);
    const first = ids[0];
    const second = ids[1];
    if (first === undefined || second === undefined) throw new Error('fixture missing');
    const plan = resolveRotationPlan(roster, { startingFive: ids.slice(0, 5), staggerStars: true }, [], {
      scorerPlayerIds: [first, second],
    });
    return { roster, ids, plan };
  }

  function paceSnapshot(plan: FullCourtRotationPlan, leadSeconds: number): FullCourtRotationSnapshot {
    const playedSeconds = plan.roster.map(() => 0);
    playedSeconds[0] = (plan.targetSeconds[0] ?? 0) + leadSeconds;
    playedSeconds[1] = (plan.targetSeconds[1] ?? 0) + leadSeconds;
    return snapshotOfPlan(plan, { slots: [0, 2, 3, 4, 5], playedSeconds, stintSeconds: plan.startingSlots.map(() => 600) });
  }

  it('redirects a pace swap to the other assigned scorer', () => {
    const { ids, plan } = staggerFixture('stagger-redirect');
    const decision = planSubstitution(paceSnapshot(plan, FULL_COURT_PACE_DEVIATION_SECONDS + 60), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('minute-target');
    expect(decision.outIndex).toBe(0);
    expect(decision.inIndex).toBe(1);
    expect(plan.staggerStars).toBe(true);
    expect(plan.scorerIndices).toEqual([0, 1]);
    expect(plan.roster[decision.inIndex]?.playerId).toBe(ids[1]);
  });

  it('leaves ordinary rotation choices alone when disabled or unassigned', () => {
    const { roster, ids, plan } = staggerFixture('stagger-disabled');
    const disabled = resolveRotationPlan(roster, { startingFive: ids.slice(0, 5) });
    const unassigned = resolveRotationPlan(roster, { startingFive: ids.slice(0, 5), staggerStars: true });
    expect(disabled.staggerStars).toBe(false);
    expect(unassigned.staggerStars).toBe(true);
    expect(unassigned.scorerIndices).toEqual([]);

    for (const candidate of [disabled, unassigned]) {
      const decision = planSubstitution(paceSnapshot(candidate, FULL_COURT_PACE_DEVIATION_SECONDS + 60), EARLY);
      expect(decision.kind).toBe('swap');
      if (decision.kind !== 'swap') continue;
      expect(decision.reason).toBe('minute-target');
      expect(decision.inIndex).not.toBe(1);
    }
    expect(plan.scorerIndices).toEqual([0, 1]);
  });

  it('does not rewrite an explicit starting five that omits both scorers', () => {
    const roster = fullCourtTestRoster('stagger-start', 8);
    const ids = roster.map((player) => player.playerId);
    const requested = ids.slice(2, 7);
    const plan = resolveRotationPlan(roster, { startingFive: requested, staggerStars: true }, [], {
      scorerPlayerIds: [ids[0] ?? '', ids[1] ?? ''],
    });
    expect(startingIds(plan)).toEqual(requested);
    expect(plan.scorerIndices).toEqual([0, 1]);
  });

  it('ignores retired rules while preserving automatic scorer coverage', () => {
    const { roster, ids, plan: base } = staggerFixture('stagger-legacy-rule');
    const legacy = {
      startingFive: ids.slice(0, 5),
      staggerStars: true,
      rules: [
        {
          ruleId: 'closing',
          kind: 'closing-lineup',
          secondsRemainingMax: 360,
          scoreMarginMax: 8,
          lineup: [2, 3, 4, 5, 6].map((index) => ids[index] ?? ''),
        },
      ],
    } as unknown as FullCourtRotationPlanInput;
    const plan = resolveRotationPlan(roster, legacy, [], { scorerPlayerIds: [ids[0] ?? '', ids[1] ?? ''] });
    const decision = planSubstitution(paceSnapshot(plan, FULL_COURT_PACE_DEVIATION_SECONDS + 60), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('minute-target');
    expect(decision.outIndex).toBe(0);
    expect(decision.inIndex).toBe(1);
    expect(plan.scorerIndices).toEqual(base.scorerIndices);
  });

  it('lets a disqualification remove the last assigned scorer', () => {
    const { plan } = staggerFixture('stagger-foul');
    const fouls = plan.roster.map((_player, index) => (index === 0 ? FULL_COURT_FOUL_LIMIT : 0));
    const decision = planSubstitution(snapshotOfPlan(plan, { slots: [0, 2, 3, 4, 5], fouls }), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('foul-out');
    expect(decision.outIndex).toBe(0);
  });

  it('keeps a tired last scorer when no fresher assigned scorer exists', () => {
    const { roster, ids } = staggerFixture('stagger-hold');
    const availability = roster.map((player, index) => ({ playerId: player.playerId, available: index !== 1 }));
    const plan = resolveRotationPlan(roster, { startingFive: ids.slice(0, 5), staggerStars: true }, availability, {
      scorerPlayerIds: [ids[0] ?? '', ids[1] ?? ''],
    });
    const energies = plan.roster.map((_player, index) => (index === 0 ? FULL_COURT_TIRED_ENERGY - 0.05 : 1));
    const decision = planSubstitution(
      snapshotOfPlan(plan, { slots: [0, 2, 3, 4, 5], energies, stintSeconds: plan.startingSlots.map(() => 600) }),
      EARLY,
    );
    expect(decision.kind).toBe('none');
  });

  it('lets an exhausted scorer leave when no assigned scorer is available', () => {
    const { roster, ids } = staggerFixture('stagger-tired');
    const availability = roster.map((player, index) => ({ playerId: player.playerId, available: index !== 1 }));
    const plan = resolveRotationPlan(roster, { startingFive: ids.slice(0, 5), staggerStars: true }, availability, {
      scorerPlayerIds: [ids[0] ?? '', ids[1] ?? ''],
    });
    const energies = plan.roster.map((_player, index) => (index === 0 ? FULL_COURT_SEVERE_FATIGUE_ENERGY - 0.05 : 1));
    const decision = planSubstitution(snapshotOfPlan(plan, { energies, stintSeconds: plan.startingSlots.map(() => 600) }), EARLY);
    expect(decision.kind).toBe('swap');
    if (decision.kind !== 'swap') return;
    expect(decision.reason).toBe('fatigue');
    expect(decision.outIndex).toBe(0);
    expect(decision.inIndex).not.toBe(1);
    expect(plan.available[1]).toBe(false);
  });

  it('adds no substitution on a healthy dead ball', () => {
    const { plan } = staggerFixture('stagger-healthy');
    const decision = planSubstitution(snapshotOfPlan(plan, { stintSeconds: plan.startingSlots.map(() => 120) }), EARLY);
    expect(decision.kind).toBe('none');
  });
});

describe('rotation projection', () => {
  it('projects 240 team minutes and bounded end energy for a valid plan', () => {
    const roster = fullCourtTestRoster('projection', 9);
    const startingFive = roster.slice(0, 5).map((player) => player.playerId);
    const minuteTargets = Object.fromEntries(roster.map((player, index) => [player.playerId, index < 5 ? 36 : 15]));
    const projection = projectFullCourtRotation(roster, { startingFive, minuteTargets });
    expect(projection.seconds.reduce((sum, seconds) => sum + seconds, 0)).toBe(FULL_COURT_REGULATION_TEAM_SECONDS);
    expect(projection.seconds.slice(0, 5).every((seconds) => seconds > 0)).toBe(true);
    expect(projection.energy.every((energy) => energy >= 0 && energy <= 1)).toBe(true);
    expect(projection.samples).toEqual([]);
  });

  it('shows a low-stamina heavy-minute plan losing minutes to fatigue', () => {
    const roster = fullCourtTestRoster('projection-fatigue', 9);
    const startingFive = roster.slice(0, 5).map((player) => player.playerId);
    const minuteTargets = Object.fromEntries(roster.map((player, index) => [player.playerId, index < 5 ? 46 : 2.5]));
    const availability = (staminaRating: number) => roster.map((player) => ({ playerId: player.playerId, available: true, staminaRating }));
    const starterSeconds = (projection: ReturnType<typeof projectFullCourtRotation>) =>
      projection.seconds.slice(0, 5).reduce((sum, seconds) => sum + seconds, 0);
    const high = projectFullCourtRotation(roster, { startingFive, minuteTargets }, availability(95));
    const low = projectFullCourtRotation(roster, { startingFive, minuteTargets }, availability(45));
    expect(starterSeconds(low)).toBeLessThan(starterSeconds(high));
  });
});

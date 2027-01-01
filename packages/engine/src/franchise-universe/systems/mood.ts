import {
  UNIVERSE_DEMAND_STAGES,
  type UniverseDemandStage,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { clamp, round1 } from '../../domain/math.ts';

/**
 * Franchise mood substrate: one persisted scalar per player, smoothed
 * toward the mode's derived morale anchor, plus a demand stage derived
 * purely from (mood, patience). There is deliberately no second mood
 * model: identity-shaped targets, hysteresis stores, and per-slot
 * patience syncing were removed in favor of these thresholds. Modes
 * with a persisted cross-game player lifecycle apply this through
 * their own state advancement; derived morale anchors remain each
 * mode's own responsibility.
 */

export type DemandStage = UniverseDemandStage;

export const DEMAND_STAGE_ORDER: readonly DemandStage[] = UNIVERSE_DEMAND_STAGES;

export interface MoodNudge {
  readonly ratings: Partial<SimulationRatings>;
  readonly tendencies: Partial<SimulationTendencies>;
}

export interface MoodNudgeInput {
  readonly mood: number;
  readonly chemistry: number;
}

/**
 * Subtle on-court teeth. Defensive ratings move at most ~2 points and
 * decision ratings at most ~5, so vibes bend nights without eclipsing
 * roster talent.
 */
export function moodNudgeFor(input: MoodNudgeInput): MoodNudge {
  const ratings: Record<string, number> = {};
  const tendencies: Record<string, number> = {};
  const moodDelta = input.mood - 60;
  const chemDelta = input.chemistry - 60;
  const addRating = (key: keyof SimulationRatings, delta: number): void => {
    const rounded = Math.round(delta);
    if (rounded !== 0) ratings[key] = rounded;
  };
  const addTendency = (key: keyof SimulationTendencies, delta: number): void => {
    const rounded = round1(delta);
    if (rounded !== 0) tendencies[key] = rounded;
  };

  addRating('defensiveIq', clamp(moodDelta * 0.03 + chemDelta * 0.02, -1.8, 1.5));
  addRating('perimeterDefense', clamp(moodDelta * 0.028, -1.8, 1.2));
  addRating('interiorDefense', clamp(moodDelta * 0.028, -1.8, 1.2));
  addRating('steal', clamp(moodDelta * 0.02, -1.2, 0.8));

  if (input.mood < 48) {
    // Disgruntled hero-ball: more iso/shot hunger, tunnel vision, and a
    // contested-shot/composure tax so forced shots cost real efficiency
    // instead of turning a miserable star into a playoff cheat code.
    const unhappy = (48 - input.mood) / 48;
    addTendency('isolationRate', unhappy * 16);
    addTendency('shotRate', unhappy * 9);
    addTendency('usageRate', unhappy * 7);
    addTendency('passRate', -unhappy * 12);
    addTendency('turnoverRate', unhappy * 8);
    addTendency('longMidFrequency', unhappy * 12);
    addTendency('rimFrequency', -unhappy * 7);
    addRating('offensiveIq', -unhappy * 10);
    addRating('shotSelection', -unhappy * 8);
    addRating('passing', -unhappy * 4);
    addRating('courtVision', -unhappy * 6);
    addRating('passAccuracy', -unhappy * 4);
    addRating('ballHandling', -unhappy * 5);
    addRating('ballSecurity', -unhappy * 5);
    addRating('dribbleCreation', -unhappy * 5);
    addRating('insideScoring', -unhappy * 4);
    addRating('contactFinishing', -unhappy * 4);
    addRating('drivingLayup', -unhappy * 4);
    addRating('drivingDunk', -unhappy * 5);
    addRating('closeShot', -unhappy * 4);
    addRating('midrange', -unhappy * 5);
    addRating('threePoint', -unhappy * 4);
    addRating('catchAndShootThree', -unhappy * 4);
    addRating('pullUpThree', -unhappy * 5);
    addRating('cornerThree', -unhappy * 4);
    addRating('freeThrow', -unhappy * 3);
  }
  if (input.mood >= 68) {
    const locked = (input.mood - 68) / 32;
    addTendency('passRate', 3 + locked * 5);
    addTendency('spotUpRate', 2 + locked * 4);
    addTendency('turnoverRate', -3);
    addRating('ballHandling', 1);
    addRating('ballSecurity', 1);
    addRating('offensiveIq', 1 + locked * 2);
    addRating('shotSelection', 1 + locked * 2);
    addRating('courtVision', 1 + locked);
  }
  if (input.chemistry >= 68) {
    addRating('threePoint', 2);
    addRating('catchAndShootThree', 2);
    addTendency('spotUpRate', 5);
  }
  if (input.chemistry <= 42) {
    addRating('passing', -2);
    addRating('courtVision', -2);
    addRating('ballHandling', -2);
    addRating('ballSecurity', -2);
  }
  return { ratings: ratings as Partial<SimulationRatings>, tendencies: tendencies as Partial<SimulationTendencies> };
}

export interface PersistedMoodInput {
  readonly derivedMorale: number;
  readonly blockWinPct: number;
  /** Consecutive team blocks below .400 (including this one), in blocks. */
  readonly losingBlocks: number;
}

function moodTargetFor(input: PersistedMoodInput): number {
  let target = input.derivedMorale;
  if (input.losingBlocks >= 2) {
    target -= Math.min(6, (input.losingBlocks - 1) * 1.2);
  }
  return target;
}

/**
 * One step of the single persisted mood scalar toward the derived
 * anchor. A sustained losing slide ratchets the target down even when
 * the derived anchor (mostly role satisfaction) stays mid-50s.
 */
export function nextPersistedMood(current: number, input: PersistedMoodInput): number {
  const target = moodTargetFor(input);
  let mood = current + (target - current) * 0.12;
  if (input.blockWinPct >= 0.6) mood += 0.4;
  return clamp(round1(mood), 2, 98);
}

/**
 * Integer variant for persisted saves, where mood is stored as an int:
 * the same smoothing, plus bounded convergence. When the target is at
 * least a full point away, the integer mood always moves at least one
 * point toward it, so the 12% step can never round-trip away and stall
 * just short of a demand threshold (e.g. 54 -> 57, or 87 -> 90).
 */
export function nextPersistedMoodInt(current: number, input: PersistedMoodInput): number {
  const smoothed = nextPersistedMood(current, input);
  const roundedCurrent = Math.round(current);
  let next = Math.round(smoothed);
  if (next === roundedCurrent) {
    const target = moodTargetFor(input) + (input.blockWinPct >= 0.6 ? 0.4 : 0);
    if (target - roundedCurrent >= 1 && smoothed > current) {
      next = roundedCurrent + 1;
    } else if (roundedCurrent - target >= 1 && smoothed < current) {
      next = roundedCurrent - 1;
    }
  }
  return clamp(next, 2, 98);
}

function severityOfMood(mood: number): number {
  if (mood >= 55) return 0;
  if (mood >= 46) return 1;
  if (mood >= 38) return 2;
  if (mood >= 30) return 3;
  return 4;
}

function severityOfPatience(patience: number): number {
  if (patience >= 60) return 0;
  if (patience >= 45) return 1;
  if (patience >= 32) return 2;
  if (patience >= 22) return 3;
  return 4;
}

/**
 * Demand stage as a pure derivation of current mood/patience (plus
 * short-minutes and press-leak counters). No hysteresis store: the
 * stage tracks today's facts, so a player who becomes happy again
 * stops demanding immediately.
 *
 * Star patience only counts for star-eligible players: the seasonal
 * patience evaluator (its only writer) skips everyone below the core
 * threshold, so applying their stale patience here would trap them in
 * permanent dissatisfaction they can never move. Non-stars are driven
 * by mood alone — role, minutes, and winning, all of which the player
 * can actually change. Defaults to eligible so existing pure-function
 * callers keep the (mood, patience) derivation.
 */
export function demandStageFor(input: {
  readonly mood: number;
  readonly patience: number;
  readonly shortMinutesBlocks: number;
  readonly pressLeakBlocks: number;
  readonly starEligible?: boolean;
}): DemandStage {
  const starEligible = input.starEligible ?? true;
  let candidate = Math.max(severityOfMood(input.mood), starEligible ? severityOfPatience(input.patience) : 0);
  if (input.shortMinutesBlocks >= 2 && input.mood < 50) {
    candidate = Math.max(candidate, 2);
  }
  const formalUnlocked = (input.mood < 32 && (!starEligible || input.patience < 35)) || (input.pressLeakBlocks >= 2 && input.mood < 36);
  if (candidate === 4 && !formalUnlocked) {
    candidate = 3;
  }
  if (candidate === 3 && input.pressLeakBlocks >= 2 && input.mood < 36) {
    candidate = 4;
  }
  return DEMAND_STAGE_ORDER[Math.max(0, Math.min(4, candidate))] ?? 'content';
}

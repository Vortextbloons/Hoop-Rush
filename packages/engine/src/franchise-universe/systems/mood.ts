import {
  UNIVERSE_DEMAND_STAGES,
  type UniverseDemandStage,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { clamp, round1 } from '../../domain/math.ts';

/**
 * Universal franchise mood substrate: the pure math behind persisted
 * mood, team chemistry, demand escalation, and on-court mood nudges.
 *
 * This layer is mode-agnostic — it knows nothing about Hot Seat clocks,
 * MyNBA variants, or any single mode's state schema. Modes with a
 * persisted cross-game player lifecycle (the MyNBA franchise family
 * today) apply it through their own state advancement; other franchise
 * consumers can adopt the same primitives where they fit. Derived
 * morale anchors remain each mode's own responsibility; this module
 * only shapes how persisted mood moves, escalates, and bites on court.
 */

export type DemandStage = UniverseDemandStage;

export const DEMAND_STAGE_ORDER: readonly DemandStage[] = UNIVERSE_DEMAND_STAGES;

export interface MoodNudge {
  readonly ratings: Partial<SimulationRatings>;
  readonly tendencies: Partial<SimulationTendencies>;
}

/** Identity traits the mood math reads. Richer profiles satisfy this structurally. */
export interface MoodProfileSlice {
  readonly workEthicScore: number;
  readonly egoScore: number;
  readonly volatilityScore: number;
  readonly clutchPoiseScore: number;
}

export interface MoodNudgeInput {
  readonly mood: number;
  readonly chemistry: number;
  readonly profile?: MoodProfileSlice;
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
  if (input.mood >= 65 && input.profile !== undefined) {
    addRating('offensiveIq', (input.profile.clutchPoiseScore - 60) * 0.03);
    addRating('shotSelection', (input.profile.clutchPoiseScore - 60) * 0.03);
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

export interface PersistedMoodBlockInput {
  readonly derivedMorale: number;
  readonly blockWinPct: number;
  readonly profile?: MoodProfileSlice;
  /** A 29+ teammate with mentor aura >= 55 is on this roster. */
  readonly hasMentor: boolean;
  readonly mentorAura: number;
  /** A high-volatility/high-ego teammate can amplify a slide. */
  readonly hasGrenade: boolean;
  /** Two+ spotlight players are sharing heavy minutes on this team. */
  readonly spotlightFriction: boolean;
  /**
   * Consecutive team blocks below .400 (including this one). Persisted
   * mood ratchets down over a sustained slide even when the derived
   * anchor — which mostly measures role satisfaction — stays mid-50s.
   */
  readonly losingBlocks?: number;
}

/** One persisted-state step toward the derived anchor, identity-shaped. */
export function nextPersistedMood(current: number, input: PersistedMoodBlockInput, rateScale = 1): number {
  let target = input.derivedMorale;
  const profile = input.profile;
  if (profile !== undefined) {
    target += (profile.workEthicScore - 60) * 0.05;
  }
  const losingPressure = clamp((0.5 - input.blockWinPct) * 2, -1, 1);
  if (input.hasMentor && input.mentorAura >= 50) {
    target += losingPressure * (input.mentorAura - 50) * 0.09;
  }
  if (input.hasGrenade) {
    target -= losingPressure * 3;
  }
  if (input.spotlightFriction) {
    target -= input.blockWinPct < 0.5 ? 6 : 2;
  }
  const losingBlocks = input.losingBlocks ?? 0;
  if (losingBlocks >= 2) {
    const ego = profile?.egoScore ?? 50;
    const perBlock = ego >= 62 ? 2.0 : 0.8;
    const cap = ego >= 62 ? 8 : 4;
    target -= Math.min(cap, (losingBlocks - 1) * perBlock);
  }
  const volatility = profile?.volatilityScore ?? 50;
  const amplitude = 0.8 + volatility / 125;
  target = 60 + (target - 60) * amplitude;
  const rate = clamp(0.28 + (volatility / 100) * 0.25, 0.25, 0.55) * rateScale;
  let mood = current + (target - current) * rate;
  if (input.blockWinPct >= 0.6) mood += 3.5 * rateScale;
  return clamp(round1(mood), 2, 98);
}

function severityOfStage(stage: DemandStage): number {
  return DEMAND_STAGE_ORDER.indexOf(stage);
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
 * Escalation with hysteresis: stages climb as soon as thresholds trip,
 * but de-escalate one step per step unless the player is genuinely happy.
 */
export function nextDemandStage(input: {
  readonly previous: DemandStage;
  readonly mood: number;
  readonly patience: number;
  readonly shortMinutesBlocks: number;
  readonly pressLeakBlocks: number;
}): DemandStage {
  let candidate = Math.max(severityOfMood(input.mood), severityOfPatience(input.patience));
  if (input.shortMinutesBlocks >= 2 && input.mood < 50) {
    candidate = Math.max(candidate, 2);
  }
  const formalUnlocked = (input.mood < 32 && input.patience < 35) || (input.pressLeakBlocks >= 2 && input.mood < 36);
  if (candidate === 4 && !formalUnlocked) {
    candidate = 3;
  }
  if (candidate === 3 && input.pressLeakBlocks >= 2 && input.mood < 36) {
    candidate = 4;
  }
  const previous = severityOfStage(input.previous);
  let next = candidate;
  if (candidate < previous) {
    next = input.mood >= 68 ? 0 : previous - 1;
  }
  return DEMAND_STAGE_ORDER[Math.max(0, Math.min(4, next))] ?? 'content';
}

export function nextTeamChemistryResolved(input: {
  readonly current: number;
  readonly derivedTeammateChemistry: number;
  readonly mentorAura: number;
  readonly spotlightFriction: boolean;
  readonly blockWinPct: number;
}): number {
  let value = input.current + (input.derivedTeammateChemistry - input.current) * 0.3;
  if (input.mentorAura >= 65) value += 2;
  else if (input.mentorAura >= 50) value += 1;
  if (input.spotlightFriction) value -= 2.5;
  if (input.blockWinPct >= 0.6) value += 1;
  else if (input.blockWinPct < 0.35) value -= 1;
  return clamp(round1(value), 5, 97);
}

/** Observable facts the identity proxies are projected from. */
export interface MoodIdentityFacts {
  readonly age: number;
  readonly usageRate: number;
  readonly offensiveIq: number;
  readonly freeThrow: number;
  readonly defensiveIq: number;
  readonly workEthicScore?: number;
  readonly competitivenessScore?: number;
  readonly characterScore?: number;
  readonly traits?: readonly string[];
}

export interface MoodIdentityProxies extends MoodProfileSlice {
  readonly mentorAuraScore: number;
}

/** Project shipped identity scores onto the traits the mood math reads. */
export function moodIdentityProxies(facts: MoodIdentityFacts): MoodIdentityProxies {
  const workEthicScore = facts.workEthicScore ?? 60;
  const competitiveness = facts.competitivenessScore ?? 60;
  const characterScore = facts.characterScore ?? 60;
  const traits = facts.traits ?? [];
  return {
    workEthicScore,
    egoScore: clamp(
      Math.round(30 + competitiveness * 0.35 + Math.max(0, facts.usageRate - 18) * 1.1 + (traits.includes('alpha-mentality') ? 12 : 0)),
      0,
      100,
    ),
    volatilityScore: clamp(
      Math.round(85 - characterScore * 0.55 + (traits.includes('hot-head') ? 10 : 0) + (traits.includes('streaky') ? 14 : 0)),
      10,
      95,
    ),
    mentorAuraScore: clamp(
      Math.round(
        (facts.age >= 30 ? 30 + (facts.age - 30) * 3 : facts.age >= 27 ? 14 : 0) +
          (traits.includes('locker-room-glue') ? 18 : 0) +
          (facts.defensiveIq >= 75 ? 8 : facts.defensiveIq >= 68 ? 4 : 0) +
          workEthicScore * 0.12,
      ),
      0,
      100,
    ),
    clutchPoiseScore: clamp(Math.round((facts.offensiveIq + facts.freeThrow) / 2 + competitiveness * 0.15), 0, 100),
  };
}

import type {
  FullCourtAvailabilityEntry as FullCourtAvailabilityEntryContract,
  FullCourtRotationPlanInput as FullCourtRotationPlanInputContract,
  SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  FULL_COURT_MAX_PLAYER_MINUTES,
  FULL_COURT_MAX_ROTATION_PLAYERS,
  FULL_COURT_MIN_ROTATION_PLAYERS,
  FULL_COURT_REGULATION_SECONDS,
  FULL_COURT_REGULATION_TEAM_SECONDS,
} from '@hoop-rush/data-contracts';
import { clamp } from '../domain/math.ts';
import { registerShootingFatigue } from '../sim/shooting-fatigue.ts';
export const FULL_COURT_MIN_ROSTER = FULL_COURT_MIN_ROTATION_PLAYERS;
export const FULL_COURT_MAX_ROSTER = FULL_COURT_MAX_ROTATION_PLAYERS;
export const FULL_COURT_FOUL_LIMIT = 6;

export { FULL_COURT_MAX_PLAYER_MINUTES, FULL_COURT_REGULATION_SECONDS, FULL_COURT_REGULATION_TEAM_SECONDS };
export const FULL_COURT_MAX_PLAYER_SECONDS = FULL_COURT_MAX_PLAYER_MINUTES * 60;
export const FULL_COURT_OVERTIME_PLAYER_SECONDS = 5 * 60;

export const FULL_COURT_FATIGUE_STEPS = 6;
export const FULL_COURT_PERIOD_BREAK_RECOVERY = 0.02;
export const FULL_COURT_HALFTIME_RECOVERY = 0.08;

export const FULL_COURT_STAMINA_SECONDS = 48 * 60;
export const FULL_COURT_BENCH_RECOVERY_SECONDS = 30 * 60;

export const FULL_COURT_SEVERE_FATIGUE_ENERGY = 0.18;
export const FULL_COURT_TIRED_ENERGY = 0.32;
export const FULL_COURT_FATIGUE_SWAP_GAIN = 0.25;

export const FULL_COURT_CLOSING_WINDOW_SECONDS = 180;
export const FULL_COURT_CLOSING_MARGIN = 8;
export const FULL_COURT_GARBAGE_TIME_Q3_MARGIN = 30;
export const FULL_COURT_GARBAGE_TIME_EARLY_MARGIN = 25;
export const FULL_COURT_GARBAGE_TIME_EARLY_WINDOW_SECONDS = 720;
export const FULL_COURT_GARBAGE_TIME_MARGIN = 20;
export const FULL_COURT_GARBAGE_TIME_WINDOW_SECONDS = 540;
export const FULL_COURT_GARBAGE_TIME_LATE_MARGIN = 15;
export const FULL_COURT_GARBAGE_TIME_LATE_WINDOW_SECONDS = 360;
// Garbage-time substitutions only sit a core player who has already done
// at least this fraction of their planned workload; before that the star
// stays in even when the current margin is blown open mid-game.
export const FULL_COURT_GARBAGE_WORKLOAD_FRACTION = 0.85;
// Modern (2020s) scoring-environment baseline the garbage-time thresholds
// are calibrated against. Margin scale grows with points per possession
// (proxied by TS%) and with sqrt(possessions) at fixed per-trip variance,
// so lowerscoring eras get proportionally smaller point thresholds.
export const FULL_COURT_MODERN_PACE = 94.581;
export const FULL_COURT_MODERN_TS_PCT = 0.5609;

export function fullCourtEraMarginScale(input: { readonly pace: number; readonly leagueTsPct: number }): number {
  return clamp((input.leagueTsPct / FULL_COURT_MODERN_TS_PCT) * Math.sqrt(input.pace / FULL_COURT_MODERN_PACE), 0.7, 1.15);
}
// Home-court edge by era: pre-3-point eras converted home/make edges into
// larger margins (travel, shooting variance was lower), so the fixed modern
// make bonus scales up as the league 3P rate falls toward zero.
export const FULL_COURT_MODERN_3P_RATE = 0.4036;
export const FULL_COURT_HOME_COURT_MAX_ERA_SCALE = 1.3;

export function fullCourtEraHomeCourtScale(input: { readonly league3PARate: number }): number {
  const deficit = clamp((FULL_COURT_MODERN_3P_RATE - input.league3PARate) / FULL_COURT_MODERN_3P_RATE, 0, 1);
  return 1 + (FULL_COURT_HOME_COURT_MAX_ERA_SCALE - 1) * deficit;
}
export const FULL_COURT_CLOSING_MIN_ENERGY = FULL_COURT_TIRED_ENERGY;

export const FULL_COURT_PACE_DEVIATION_SECONDS = 150;
export const FULL_COURT_PACE_REPLACEMENT_SECONDS = 60;
export const FULL_COURT_PACE_MIN_RESERVE_ENERGY = 0.35;
export const FULL_COURT_MIN_STINT_SECONDS = 90;

export const NEUTRAL_MINUTES_PER_GAME = 24;
const MIN_CAPACITY_SCALE = 0.55;
const MAX_CAPACITY_SCALE = 1.25;
const CAPACITY_MINUTES_FLOOR = 12;
const CAPACITY_MINUTES_SPAN = 26;
export const WORKLOAD_REFERENCE_MINUTES = 36;
const WORKLOAD_EVIDENCE_GAMES = 30;
const CATALOG_STAMINA_FLOOR = 45;
const CATALOG_STAMINA_SPAN = 50;

export type FullCourtSetupErrorCode =
  'roster-size' | 'duplicate-player' | 'unknown-player' | 'insufficient-available' | 'invalid-target' | 'invalid-lineup';

export class FullCourtSetupError extends Error {
  readonly code: FullCourtSetupErrorCode;

  constructor(code: FullCourtSetupErrorCode, message: string) {
    super(message);
    this.name = 'FullCourtSetupError';
    this.code = code;
  }
}
export type FullCourtAvailabilityEntry = FullCourtAvailabilityEntryContract;

export type FullCourtRotationPlanInput = FullCourtRotationPlanInputContract;

export interface FullCourtStaggeringInput {
  readonly scorerPlayerIds: readonly string[];
}

export type FullCourtPlanNoteCode = 'auto-rotation' | 'auto-starters' | 'targets-scaled' | 'starter-unavailable' | 'closing-unavailable';

export interface FullCourtPlanNote {
  readonly code: FullCourtPlanNoteCode;
  readonly playerId: string | null;
}

export interface FullCourtRotationUnit {
  readonly name: string;
  readonly rosterIndices: readonly number[];
  readonly plannedMinutes?: number;
}

type LegacyRotationUnitInput = { readonly name: string; readonly playerIds: readonly string[]; readonly plannedMinutes?: number };

export function legacyUnitsOf(input: FullCourtRotationPlanInput): readonly LegacyRotationUnitInput[] {
  return (input as unknown as { readonly units?: readonly LegacyRotationUnitInput[] }).units ?? [];
}

export type FullCourtStaminaSource = 'override' | 'historical-workload' | 'catalog-rating' | 'prior';

export interface FullCourtStaminaInput {
  readonly rating?: number;
  readonly stamina?: number;
}

export interface FullCourtStaminaProfile {
  readonly capacityScale: number;
  readonly exertionPerSecond: number;
  readonly source: FullCourtStaminaSource;
}

export interface FullCourtRotationPlan {
  readonly roster: readonly SimulationPlayer[];
  readonly playerKeys: readonly string[];
  readonly available: readonly boolean[];
  readonly startingEnergy: readonly number[];
  readonly stamina: readonly FullCourtStaminaProfile[];
  readonly requestedSeconds: readonly number[];
  readonly targetSeconds: readonly number[];
  readonly hardCapSeconds?: readonly (number | null)[];
  readonly priorities: readonly number[];
  readonly startingSlots: readonly number[];
  readonly closingSlots: readonly number[];
  readonly units: readonly FullCourtRotationUnit[];
  readonly staggerStars: boolean;
  readonly scorerIndices: readonly number[];
  readonly notes: readonly FullCourtPlanNote[];
}

function capacityScaleOf(minutesPerGame: number): number {
  const perMinute = (MAX_CAPACITY_SCALE - MIN_CAPACITY_SCALE) / CAPACITY_MINUTES_SPAN;
  return clamp(MIN_CAPACITY_SCALE + (minutesPerGame - CAPACITY_MINUTES_FLOOR) * perMinute, MIN_CAPACITY_SCALE, MAX_CAPACITY_SCALE);
}

export function staminaProfileOf(player: SimulationPlayer, input?: FullCourtStaminaInput | number): FullCourtStaminaProfile {
  const usage = Math.min(40, Math.max(0, player.tendencies.usageRate));
  const exertionPerSecond = 0.9 + (usage / 40) * 0.3;
  const options: FullCourtStaminaInput | undefined = typeof input === 'number' ? { stamina: input } : input;
  const direct = options?.stamina;
  if (direct !== undefined) {
    return {
      capacityScale: MIN_CAPACITY_SCALE + clamp(direct, 0, 1) * (MAX_CAPACITY_SCALE - MIN_CAPACITY_SCALE),
      exertionPerSecond,
      source: 'override',
    };
  }
  const rating = options?.rating;
  if (rating !== undefined && Number.isFinite(rating)) {
    const index = clamp((rating - CATALOG_STAMINA_FLOOR) / CATALOG_STAMINA_SPAN, 0, 1);
    return {
      capacityScale: MIN_CAPACITY_SCALE + index * (MAX_CAPACITY_SCALE - MIN_CAPACITY_SCALE),
      exertionPerSecond,
      source: 'catalog-rating',
    };
  }
  const anchors = player.anchors;
  if (anchors === undefined) {
    return { capacityScale: capacityScaleOf(NEUTRAL_MINUTES_PER_GAME), exertionPerSecond, source: 'prior' };
  }
  const confidence = clamp(anchors.gamesPlayed / WORKLOAD_EVIDENCE_GAMES, 0, 1);
  const minutes = anchors.minutesPerGame * confidence + NEUTRAL_MINUTES_PER_GAME * (1 - confidence);
  return { capacityScale: capacityScaleOf(minutes), exertionPerSecond, source: 'historical-workload' };
}

export function drainedEnergy(energy: number, profile: FullCourtStaminaProfile, liveSeconds: number): number {
  const bar = FULL_COURT_STAMINA_SECONDS * profile.capacityScale;
  const cost = (liveSeconds * profile.exertionPerSecond) / bar;
  return clamp(energy - cost, 0, 1);
}

export function recoveredEnergy(energy: number, benchSeconds: number): number {
  return clamp(energy + benchSeconds / FULL_COURT_BENCH_RECOVERY_SECONDS, 0, 1);
}

export function fatigueLevelOf(energy: number): number {
  return clamp((1 - clamp(energy, 0, 1)) * FULL_COURT_FATIGUE_STEPS, 0, FULL_COURT_FATIGUE_STEPS);
}

export function fatiguePenaltyOf(level: number): number {
  const fraction = clamp(level, 0, FULL_COURT_FATIGUE_STEPS) / FULL_COURT_FATIGUE_STEPS;
  return Math.pow(fraction, 1.5);
}

type RatingKey = keyof SimulationPlayer['ratings'];

// Shooting-rating drops are intentionally small: most of the physical
// shooting cost now lands as the post-anchor zone penalty registered in
// shooting-fatigue.ts, which applies equally to anchored and generated
// shooters. Keeping the old 16-18pt shooting drops on top would punish
// generated players twice (their ratings are their shooting evidence).
// Free throws barely fatigue in real splits (no longer-term effect), so
// that drop is minimal too. Handling, passing, defense, rebounding, and
// speed drops are unchanged.
const FATIGUE_RATING_DROP: Readonly<Record<string, number>> = {
  insideScoring: 4,
  closeShot: 3,
  midrange: 3,
  threePoint: 3,
  freeThrow: 2,
  ballHandling: 20,
  passing: 16,
  offensiveIq: 8,
  defensiveIq: 16,
  perimeterDefense: 18,
  interiorDefense: 16,
  steal: 14,
  block: 14,
  offensiveRebound: 10,
  defensiveRebound: 10,
  speed: 13,
};

const sharedFatiguedPlayers = new WeakMap<SimulationPlayer, Map<number, SimulationPlayer>>();

export const PREP_FATIGUE_BUCKETS = 3;
export const PREP_FATIGUE_MID_PENALTY = 0.43;
const prepFatiguePenalties = (() => {
  const values = new Array<number>(PREP_FATIGUE_BUCKETS);
  for (let index = 0; index < PREP_FATIGUE_BUCKETS; index += 1) {
    const level = (index / (PREP_FATIGUE_BUCKETS - 1)) * FULL_COURT_FATIGUE_STEPS;
    values[index] = level === 0 ? 0 : level >= FULL_COURT_FATIGUE_STEPS ? 1 : PREP_FATIGUE_MID_PENALTY;
  }
  return values;
})();
/** The coarse fatigue bucket a raw level collapses to for prep purposes. */
export function fatigueBucketOf(level: number): number {
  const clamped = clamp(level, 0, FULL_COURT_FATIGUE_STEPS);
  const step = FULL_COURT_FATIGUE_STEPS / (PREP_FATIGUE_BUCKETS - 1);
  return Math.round(clamped / step) * step;
}

export function fatiguedPlayer(player: SimulationPlayer, level: number, cache?: Map<number, SimulationPlayer>): SimulationPlayer {
  const clamped = fatigueBucketOf(level);
  if (clamped === 0) return player;
  const cached = cache?.get(clamped);
  if (cached !== undefined) return cached;
  const shared = sharedFatiguedPlayers.get(player)?.get(clamped);
  if (shared !== undefined) {
    cache?.set(clamped, shared);
    return shared;
  }
  const step = FULL_COURT_FATIGUE_STEPS / (PREP_FATIGUE_BUCKETS - 1);
  const penalty = prepFatiguePenalties[Math.round(clamped / step)] ?? fatiguePenaltyOf(clamped);
  const ratings = { ...player.ratings };
  for (const key of Object.keys(ratings) as RatingKey[]) {
    const drop = FATIGUE_RATING_DROP[key];
    if (drop === undefined) continue;
    ratings[key] = clamp(Math.round(player.ratings[key] - drop * penalty), 0, 100);
  }
  const result: SimulationPlayer = { ...player, ratings };
  registerShootingFatigue(result, penalty);
  cache?.set(clamped, result);
  let byLevel = sharedFatiguedPlayers.get(player);
  if (byLevel === undefined) {
    byLevel = new Map();
    sharedFatiguedPlayers.set(player, byLevel);
  }
  byLevel.set(clamped, result);
  return result;
}

export function playerValue(player: SimulationPlayer): number {
  const overall = player.overall ?? player.ratingProfile?.canonicalOverall;
  if (overall !== undefined) return clamp(overall / 100, 0, 1);
  const r = player.ratings;
  const blend =
    r.insideScoring * 0.2 +
    r.threePoint * 0.15 +
    r.ballHandling * 0.1 +
    r.passing * 0.1 +
    r.perimeterDefense * 0.15 +
    r.interiorDefense * 0.1 +
    r.defensiveIq * 0.05 +
    r.offensiveRebound * 0.075 +
    r.defensiveRebound * 0.075;
  return clamp(blend / 100, 0, 1);
}

export function workloadOf(player: SimulationPlayer): number {
  if (player.anchors === undefined) return NEUTRAL_MINUTES_PER_GAME / WORKLOAD_REFERENCE_MINUTES;
  const confidence = clamp(player.anchors.gamesPlayed / WORKLOAD_EVIDENCE_GAMES, 0, 1);
  const minutes = player.anchors.minutesPerGame * confidence + NEUTRAL_MINUTES_PER_GAME * (1 - confidence);
  return clamp(minutes / WORKLOAD_REFERENCE_MINUTES, 0, 1);
}

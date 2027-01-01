import {
  CORE_RATING_KEYS,
  EXTENDED_RATING_KEYS,
  EXTENDED_RATING_SOURCE,
  REQUIRED_RATING_KEYS,
  rawSkillDeltaForOverallDelta,
  rawSkillScoreForOverall,
  rawSummaryRatingsOfRatings,
  simulationRatingsSchema,
  summaryRatingsOfRatings,
  type CoreRatingKey,
  type ExtendedRatingKey,
  type Position,
  type Seed,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { clamp } from './domain/math.ts';
import { createRng } from './sim/rng.ts';

export type RatingPositionGroup = 'G' | 'F' | 'C';

export function ratingPositionGroupFor(positions: readonly string[]): RatingPositionGroup {
  if (positions.includes('C')) return 'C';
  if (positions.includes('PG') || positions.includes('SG')) return 'G';
  return 'F';
}

/** Raw attribute center for a displayed overall target (e.g. 75 OVR ≈ 59.6 raw score). */
export function attributeCenterForOverall(targetOverall: number, positions: readonly string[]): number {
  return rawSkillScoreForOverall(targetOverall, ratingPositionGroupFor(positions));
}

const WEAKNESS_POOL_BY_POSITION: Readonly<Record<Position, readonly CoreRatingKey[]>> = {
  PG: ['strength', 'interiorDefense', 'block', 'offensiveRebound', 'defensiveRebound', 'midrange', 'freeThrow', 'perimeterDefense'],
  SG: ['strength', 'interiorDefense', 'block', 'passing', 'ballHandling', 'offensiveRebound', 'defensiveRebound'],
  SF: ['passing', 'ballHandling', 'freeThrow', 'midrange', 'interiorDefense', 'strength'],
  PF: ['threePoint', 'freeThrow', 'ballHandling', 'passing', 'perimeterDefense', 'speed'],
  C: ['threePoint', 'freeThrow', 'ballHandling', 'passing', 'speed', 'perimeterDefense'],
};

/**
 * Give a generated player real weaknesses (one or two clearly below-average
 * skill areas relative to his level) instead of a flat "good at everything"
 * profile. Weakness keys never overlap the player's emphasized strength.
 */
export function applyWeaknessesToCoreRatings(input: {
  readonly ratings: Readonly<Record<CoreRatingKey, number>>;
  readonly position: Position;
  readonly emphasisId?: string | undefined;
  readonly seed: Seed | string;
  readonly forceCount?: number;
}): Record<CoreRatingKey, number> {
  const rng = createRng(`${String(input.seed)}:weaknesses:${input.position}`);
  const emphasizedKey = emphasisToCoreKey(input.emphasisId);
  const pool = WEAKNESS_POOL_BY_POSITION[input.position].filter((key) => key !== emphasizedKey);
  const count = input.forceCount ?? (rng.chance(0.55) ? 2 : 1);
  const next: Record<CoreRatingKey, number> = { ...input.ratings };
  const available = [...pool];
  for (let index = 0; index < count && available.length > 0; index += 1) {
    const pickIndex = rng.nextInt(0, available.length - 1);
    const key = available.splice(pickIndex, 1)[0];
    if (key === undefined) break;
    const penalty = 8 + rng.nextInt(0, 9);
    next[key] = clamp(next[key] - penalty, 30, 99);
  }
  return next;
}

function emphasisToCoreKey(emphasisId: string | undefined): CoreRatingKey | null {
  switch (emphasisId) {
    case 'shooting':
      return 'threePoint';
    case 'stretch':
      return 'threePoint';
    case 'creation':
      return 'ballHandling';
    case 'playmaking':
      return 'passing';
    case 'interior':
      return 'insideScoring';
    case 'defense':
      return 'perimeterDefense';
    case 'rebounding':
      return 'defensiveRebound';
    default:
      return null;
  }
}

export interface SkillSplitContext {
  readonly position: Position;
  readonly emphasis?: { readonly id: string } | undefined;
  readonly originPath?: string | undefined;
  readonly isUnicorn?: boolean | undefined;
  readonly seed: Seed | string;
}

interface SplitBias {
  readonly byPosition?: Partial<Record<Position, number>>;
  readonly byEmphasis?: Readonly<Record<string, number>>;
  readonly base?: number;
}

const SPLIT_BIASES: Readonly<Record<ExtendedRatingKey, SplitBias>> = {
  catchAndShootThree: {
    base: 1,
    byEmphasis: { shooting: 4, stretch: 5, creation: -2, playmaking: -1 },
    byPosition: { PG: 0, SG: 2, SF: 1, PF: 0, C: 0 },
  },
  pullUpThree: {
    base: 0,
    byEmphasis: { shooting: 2, creation: 4, playmaking: 3, stretch: -4, interior: -2 },
    byPosition: { PG: 3, SG: 2, SF: 0, PF: -1, C: -3 },
  },
  cornerThree: { base: 0, byEmphasis: { shooting: 3, stretch: 4, interior: -2 }, byPosition: { PG: -1, SG: 2, SF: 1, PF: 0, C: -1 } },
  shotSelection: {
    base: 0,
    byEmphasis: { playmaking: 3, creation: 2, defense: 1, shooting: 1 },
    byPosition: { PG: 1, SG: 0, SF: 0, PF: 0, C: -1 },
  },
  drivingLayup: { base: 0, byEmphasis: { creation: 3, interior: 2, shooting: -1 }, byPosition: { PG: 2, SG: 2, SF: 1, PF: 0, C: -1 } },
  drivingDunk: { base: 0, byEmphasis: { interior: 3, defense: 0 }, byPosition: { PG: 2, SG: 2, SF: 1, PF: 0, C: -2 } },
  contactFinishing: { base: 0, byEmphasis: { interior: 4, stretch: -1 }, byPosition: { PG: -1, SG: 0, SF: 1, PF: 2, C: 2 } },
  postScoring: { base: 0, byEmphasis: { interior: 5, stretch: -3, creation: -1 }, byPosition: { PG: -4, SG: -3, SF: -1, PF: 3, C: 5 } },
  passAccuracy: { base: 0, byEmphasis: { playmaking: 4, creation: 3 }, byPosition: { PG: 2, SG: 0, SF: 0, PF: -1, C: -1 } },
  courtVision: { base: 0, byEmphasis: { playmaking: 5, creation: 4 }, byPosition: { PG: 2, SG: 0, SF: 0, PF: -1, C: -2 } },
  ballSecurity: { base: 0, byEmphasis: { playmaking: 3, creation: -1 }, byPosition: { PG: 1, SG: 0, SF: 0, PF: 0, C: 0 } },
  dribbleCreation: {
    base: 0,
    byEmphasis: { creation: 5, playmaking: 4, interior: -2 },
    byPosition: { PG: 3, SG: 2, SF: 0, PF: -2, C: -4 },
  },
  onBallContainment: { base: 0, byEmphasis: { defense: 4 }, byPosition: { PG: 2, SG: 2, SF: 1, PF: 0, C: -2 } },
  screenNavigation: { base: 0, byEmphasis: { defense: 3 }, byPosition: { PG: 1, SG: 1, SF: 0, PF: 0, C: -1 } },
  perimeterContest: { base: 0, byEmphasis: { defense: 3 }, byPosition: { PG: 0, SG: 1, SF: 2, PF: 1, C: 0 } },
  postDefense: { base: 0, byEmphasis: { defense: 3, interior: 2 }, byPosition: { PG: -3, SG: -2, SF: 0, PF: 2, C: 4 } },
  rimProtection: { base: 0, byEmphasis: { defense: 3 }, byPosition: { PG: -4, SG: -3, SF: -1, PF: 2, C: 5 } },
  helpDefense: { base: 0, byEmphasis: { defense: 3 }, byPosition: { PG: 0, SG: 0, SF: 0, PF: 1, C: 1 } },
  onBallStripping: { base: 0, byEmphasis: { defense: 2 }, byPosition: { PG: 2, SG: 2, SF: 1, PF: 0, C: -1 } },
  passingLaneAnticipation: { base: 0, byEmphasis: { defense: 2 }, byPosition: { PG: 1, SG: 2, SF: 1, PF: 0, C: -1 } },
  boxOut: { base: 0, byEmphasis: { rebounding: 4, interior: 2 }, byPosition: { PG: -3, SG: -2, SF: 0, PF: 3, C: 4 } },
  lateralQuickness: { base: 0, byEmphasis: { defense: 2, shooting: 0 }, byPosition: { PG: 2, SG: 2, SF: 1, PF: 0, C: -2 } },
  acceleration: { base: 0, byEmphasis: { defense: 1 }, byPosition: { PG: 2, SG: 2, SF: 1, PF: 0, C: -2 } },
};

/**
 * Split the core ratings into context-specific basketball skills: a movement
 * shooter's catch-and-shoot three is higher than his pull-up, a corner
 * specialist is low on pull-ups, a post big scores inside but not from three.
 * The splits average near the core value, preserving the player's overall level.
 */
export function extendCoreRatings(input: {
  readonly coreRatings: Readonly<Record<CoreRatingKey, number>>;
  readonly context: SkillSplitContext;
}): SimulationRatings {
  const { context, coreRatings } = input;
  const rng = createRng(`${String(context.seed)}:skill-splits:${context.position}`);
  const emphasisId = context.emphasis?.id;
  const values: Record<string, number> = {};
  for (const key of CORE_RATING_KEYS) values[key] = clamp(Math.round(coreRatings[key]), 0, 100);
  for (const key of EXTENDED_RATING_KEYS) {
    const source = EXTENDED_RATING_SOURCE[key];
    const bias = SPLIT_BIASES[key];
    const positionDelta = bias.byPosition?.[context.position] ?? 0;
    const emphasisDelta = emphasisId === undefined ? 0 : (bias.byEmphasis?.[emphasisId] ?? 0);
    const baseDelta = bias.base ?? 0;
    const unicornDelta = context.isUnicorn === true && (key === 'courtVision' || key === 'passAccuracy') ? 2 : 0;
    const jitter = (rng.next() * 2 - 1) * 4.5;
    values[key] = clamp(Math.round(coreRatings[source] + baseDelta + positionDelta + emphasisDelta + unicornDelta + jitter), 20, 99);
  }
  return values as unknown as SimulationRatings;
}

function roundedRecord(record: Readonly<Record<string, number>>, min: number, max: number): Record<string, number> {
  const raw: Record<string, number> = {};
  for (const key of REQUIRED_RATING_KEYS) raw[key] = clamp(Math.round(record[key] ?? 0), min, max);
  return raw;
}

/**
 * Shift a fully-built rating profile (core + splits) until its calibrated
 * ability overall lands on `targetOverall`. Uniform shifting preserves the
 * split deltas and weaknesses, and convergence is numeric (no RNG).
 */
export function calibrateRatingsToOverall(input: {
  readonly ratings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
  readonly positions: readonly string[];
  readonly targetOverall: number;
  readonly minRating?: number;
  readonly maxRating?: number;
  /** Ratings locked to their authored values (e.g. archetype-defining weaknesses). */
  readonly fixedRatingKeys?: readonly string[];
  /** Maximum single-point refinement moves after the uniform shift (default 5). */
  readonly refineSteps?: number;
}): SimulationRatings {
  const min = input.minRating ?? 20;
  const max = input.maxRating ?? 99;
  const refineSteps = input.refineSteps ?? 5;
  const fixed = new Set<string>(input.fixedRatingKeys ?? []);
  const movableKeys = REQUIRED_RATING_KEYS.filter((key) => !fixed.has(key));
  const current: Record<string, number> = {};
  for (const key of REQUIRED_RATING_KEYS) current[key] = input.ratings[key];

  const group = ratingPositionGroupFor(input.positions);
  let bestSnapshot = simulationRatingsSchema.parse(roundedRecord(current, min, max));
  let bestDistance = Number.POSITIVE_INFINITY;
  const targetRaw = rawSkillScoreForOverall(input.targetOverall, group);
  const mappedOf = (snapshot: SimulationRatings): number =>
    summaryRatingsOfRatings(snapshot, input.tendencies, undefined, group).overallRating;
  const rawDistanceOf = (snapshot: SimulationRatings): number =>
    Math.abs(targetRaw - rawSummaryRatingsOfRatings(snapshot, input.tendencies, undefined, group).overallRating);
  const consider = (snapshot: SimulationRatings): number => {
    const distance = Math.abs(input.targetOverall - mappedOf(snapshot));
    if (distance < bestDistance) {
      bestDistance = distance;
      bestSnapshot = snapshot;
    }
    return distance;
  };
  for (let pass = 0; pass < 10; pass += 1) {
    const snapshot = simulationRatingsSchema.parse(roundedRecord(current, min, max));
    const distance = consider(snapshot);
    if (distance === 0) return bestSnapshot;
    // Accumulate fractional raw shifts across passes so integer rounding in
    // the snapshot cannot trap the calibration one point off target.
    const shift = rawSkillDeltaForOverallDelta(input.targetOverall - mappedOf(snapshot));
    for (const key of movableKeys) current[key] = clamp((current[key] ?? 0) + shift, min, max);
  }
  if (bestDistance > 0) {
    let currentBest = bestSnapshot;
    let currentRawDistance = rawDistanceOf(currentBest);
    for (let step = 0; step < refineSteps && bestDistance > 0; step += 1) {
      let improved = false;
      const base = currentBest as unknown as Record<string, number>;
      for (const key of movableKeys) {
        for (const direction of [-1, 1]) {
          const candidate = { ...base, [key]: clamp((base[key] ?? 0) + direction, min, max) };
          const snapshot = simulationRatingsSchema.parse(roundedRecord(candidate, min, max));
          const distance = consider(snapshot);
          if (distance === 0) return bestSnapshot;
          const rawDistance = rawDistanceOf(snapshot);
          if (rawDistance + 1e-6 < currentRawDistance) {
            currentRawDistance = rawDistance;
            currentBest = snapshot;
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
  }
  return bestSnapshot;
}

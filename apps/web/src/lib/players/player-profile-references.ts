import type { SimulationRatings, SimulationTendencies } from '@hoop-rush/data-contracts';
import {
  GROUP_NOUNS,
  PROFILE_RATING_KEYS,
  slotGroupForSlot,
  type RatingKey,
  type SlotGroup,
  type TendencyKey,
} from './player-profile-constants.ts';
import { defaultSlotForPositions } from './player-profile-archetypes.ts';

export interface ProfileSample {
  readonly positions: readonly string[];
  /**
   * Stable player id (not a season/version id). Season entries by one player
   * share a single unit of weight in the cohort, so a ten-season veteran does
   * not count ten times as much as a one-season player. Samples without an id
   * each count as their own player.
   */
  readonly playerId?: string | null;
  /** Used with `positions` to place swing players in a group by size. */
  readonly heightInches?: number | null;
  readonly ratings: Readonly<SimulationRatings>;
  readonly tendencies: Readonly<SimulationTendencies>;
}

export interface PlayerProfileReference {
  readonly cohortLabel: string;
  /** Unique players in the cohort (season entries share weight per player). */
  readonly sampleSize: number;
  /** Player-weighted share of the cohort below the value, in 0..1. */
  rating(key: RatingKey, value: number): number;
  tendency(key: TendencyKey, value: number): number;
}

export interface PlayerProfileReferences {
  /**
   * Percentile lookup for a draft slot's broad group (guards/forwards/centers),
   * or null when the pool is too small. Unknown slots have no cohort.
   */
  forSlot(slot: string): PlayerProfileReference | null;
}

/** Minimum unique players for a percentile cohort to mean anything. */
const MINIMUM_COHORT_SIZE = 20;

/** One unit of weight per unique player, split evenly across their seasons. */
function sampleWeights(cohort: readonly ProfileSample[]): {
  readonly weights: readonly number[];
  readonly uniquePlayers: number;
} {
  const keys = cohort.map((sample, index) =>
    sample.playerId ? `player:${sample.playerId}` : `sample:${String(index)}`,
  );
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return {
    weights: keys.map((key) => 1 / (counts.get(key) ?? 1)),
    uniquePlayers: counts.size,
  };
}

interface WeightedValues {
  /** Sorted unique values present in the cohort. */
  readonly values: readonly number[];
  /** Summed player weight at each value. */
  readonly weights: readonly number[];
  /** Player weight strictly below each value. */
  readonly prefix: readonly number[];
  readonly total: number;
}

function weightedDistribution(
  values: readonly number[],
  weights: readonly number[],
): WeightedValues {
  const byValue = new Map<number, number>();
  values.forEach((value, index) => {
    byValue.set(value, (byValue.get(value) ?? 0) + (weights[index] ?? 0));
  });
  const sorted = [...byValue.keys()].sort((left, right) => left - right);
  const summed = sorted.map((value) => byValue.get(value) ?? 0);
  const prefix: number[] = [];
  let running = 0;
  for (const weight of summed) {
    prefix.push(running);
    running += weight;
  }
  return { values: sorted, weights: summed, prefix, total: running };
}

/**
 * Weighted percentile with the midpoint convention for ties: a value shared by
 * part of the cohort sits halfway through its own weight, so the median value
 * of an even cohort still reads as the 50th percentile.
 */
function rankInWeighted(distribution: WeightedValues | undefined, value: number): number {
  if (distribution === undefined || distribution.total <= 0) return 0;
  let low = 0;
  let high = distribution.values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const entry = distribution.values[middle];
    if (entry !== undefined && entry < value) low = middle + 1;
    else high = middle;
  }
  const below = distribution.prefix[low] ?? distribution.total;
  const equal = distribution.values[low] === value ? (distribution.weights[low] ?? 0) : 0;
  return (below + equal / 2) / distribution.total;
}

/**
 * The broad group a sample is compared in. Swing players are placed by the
 * same size-based slot resolution the profile itself uses, so a player and
 * their own season entries always land in the same cohort.
 */
function groupOfSample(sample: ProfileSample): SlotGroup {
  const slot = defaultSlotForPositions(sample.positions, sample.heightInches ?? null);
  return slotGroupForSlot(slot) ?? 'F';
}

/**
 * Percentile lookups per broad position group, built once from any set of
 * player samples. Each mode supplies its own sample list, so the comparison
 * group always matches the pool the player came from. A draft slot resolves
 * to its group (PG/SG are compared as guards, SF/PF as forwards).
 */
export function buildPlayerProfileReferences(
  samples: readonly ProfileSample[],
): PlayerProfileReferences {
  const cache = new Map<string, PlayerProfileReference | null>();
  return {
    forSlot(slot: string): PlayerProfileReference | null {
      const group = slotGroupForSlot(slot);
      const cacheKey = group ?? slot;
      const cached = cache.get(cacheKey);
      if (cached !== undefined) return cached;
      const built = group === null ? null : buildGroupReference(samples, group);
      cache.set(cacheKey, built);
      return built;
    },
  };
}

function buildGroupReference(
  samples: readonly ProfileSample[],
  group: SlotGroup,
): PlayerProfileReference | null {
  const cohort = samples.filter((sample) => groupOfSample(sample) === group);
  const { weights, uniquePlayers } = sampleWeights(cohort);
  if (uniquePlayers < MINIMUM_COHORT_SIZE) return null;
  return buildReference(cohort, GROUP_NOUNS[group], weights, uniquePlayers);
}

function buildReference(
  cohort: readonly ProfileSample[],
  cohortLabel: string,
  weights: readonly number[],
  uniquePlayers: number,
): PlayerProfileReference {
  const ratings = new Map<RatingKey, WeightedValues>();
  for (const key of PROFILE_RATING_KEYS) {
    ratings.set(
      key,
      weightedDistribution(
        cohort.map((sample) => sample.ratings[key]),
        weights,
      ),
    );
  }
  const tendencies = new Map<TendencyKey, WeightedValues>();
  for (const key of Object.keys(cohort[0]?.tendencies ?? {}) as TendencyKey[]) {
    tendencies.set(
      key,
      weightedDistribution(
        cohort.map((sample) => sample.tendencies[key]),
        weights,
      ),
    );
  }
  return {
    cohortLabel,
    sampleSize: uniquePlayers,
    rating(key, value) {
      return rankInWeighted(ratings.get(key), value);
    },
    tendency(key, value) {
      return rankInWeighted(tendencies.get(key), value);
    },
  };
}

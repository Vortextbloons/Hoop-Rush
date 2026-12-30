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
  readonly playerId?: string | null;
  readonly heightInches?: number | null;
  readonly ratings: Readonly<SimulationRatings>;
  readonly tendencies: Readonly<SimulationTendencies>;
}

export interface PlayerProfileReference {
  readonly cohortLabel: string;
  readonly sampleSize: number;
  rating(key: RatingKey, value: number): number;
  tendency(key: TendencyKey, value: number): number;
}

export interface PlayerProfileReferences {
  forSlot(slot: string): PlayerProfileReference | null;
}

const MINIMUM_COHORT_SIZE = 20;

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
  readonly values: readonly number[];
  readonly weights: readonly number[];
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

function groupOfSample(sample: ProfileSample): SlotGroup {
  const slot = defaultSlotForPositions(sample.positions, sample.heightInches ?? null);
  return slotGroupForSlot(slot) ?? 'F';
}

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

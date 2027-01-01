import { EXTENDED_RATING_SOURCE, type ExtendedRatingKey, type SimulationRatings } from '@hoop-rush/data-contracts';

/**
 * Read an extended skill split, falling back to its source core rating when
 * a fixture or legacy caller constructed a plain 18-key ratings object.
 */
export function ratingSplit(ratings: Partial<Record<keyof SimulationRatings, number>>, key: ExtendedRatingKey): number {
  const value = ratings[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return ratings[EXTENDED_RATING_SOURCE[key]] ?? 0;
}

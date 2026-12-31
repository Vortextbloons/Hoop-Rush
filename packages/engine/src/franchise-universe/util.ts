import type { SeasonKey } from '@hoop-rush/data-contracts';

export function seasonKeyForYear(seasonYear: number): SeasonKey {
  return `${String(seasonYear)}-${String((seasonYear + 1) % 100).padStart(2, '0')}` as SeasonKey;
}

export { clamp, compareIds, round1, round2 } from '../domain/math.ts';

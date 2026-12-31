import type { HotSeatTeam, SeasonKey } from '@hoop-rush/data-contracts';

export function seasonKeyForYear(seasonYear: number): SeasonKey {
  return `${String(seasonYear)}-${String((seasonYear + 1) % 100).padStart(2, '0')}` as SeasonKey;
}

export { clamp, compareIds, round1, round2 } from '../../domain/math.ts';

export function conferenceSizes(teams: readonly Pick<HotSeatTeam, 'conference'>[]): {
  east: number;
  west: number;
} {
  let east = 0;
  let west = 0;
  for (const team of teams) {
    if (team.conference === 'east') east += 1;
    else west += 1;
  }
  return { east, west };
}

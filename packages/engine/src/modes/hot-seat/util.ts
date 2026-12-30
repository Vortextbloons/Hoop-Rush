import type { HotSeatTeam, SeasonKey } from '@hoop-rush/data-contracts';

export function seasonKeyForYear(seasonYear: number): SeasonKey {
  return `${String(seasonYear)}-${String((seasonYear + 1) % 100).padStart(2, '0')}` as SeasonKey;
}

export function compareIds(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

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

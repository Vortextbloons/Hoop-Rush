import { describe, expect, test } from 'bun:test';
import type { SimulationRatings } from '@hoop-rush/data-contracts';
import {
  clampRating,
  formatHeightLabel,
  keyAttributesForRatings,
  overallRingColor,
  ratingBarColor,
} from './player-hero.ts';

function ratings(overrides: Partial<SimulationRatings> = {}): SimulationRatings {
  return {
    insideScoring: 80,
    closeShot: 82,
    midrange: 84,
    threePoint: 86,
    passing: 70,
    ballHandling: 73,
    offensiveIq: 76,
    perimeterDefense: 68,
    interiorDefense: 90,
    block: 92,
    offensiveRebound: 60,
    defensiveRebound: 65,
    speed: 88,
    strength: 84,
    vertical: 81,
    ...overrides,
  } as SimulationRatings;
}

describe('overallRingColor / ratingBarColor', () => {
  test('tiers match the broadcast scale', () => {
    expect(overallRingColor(95)).toBe('#d4f536');
    expect(overallRingColor(85)).toBe('#4ade80');
    expect(overallRingColor(76)).toBe('#f5b82e');
    expect(overallRingColor(60)).toBe('#94a3b8');
    expect(ratingBarColor(88)).toBe('#d4f536');
    expect(ratingBarColor(78)).toBe('#22c55e');
    expect(ratingBarColor(66)).toBe('#f5b82e');
    expect(ratingBarColor(10)).toBe('#6b7280');
  });
});

describe('clampRating / formatHeightLabel', () => {
  test('clamps and rounds; unknown heights render as a dash', () => {
    expect(clampRating(120)).toBe(100);
    expect(clampRating(-4)).toBe(0);
    expect(clampRating(81.6)).toBe(82);
    expect(clampRating(Number.NaN)).toBe(0);
    expect(formatHeightLabel(82)).toBe(`6'10"`);
    expect(formatHeightLabel(72)).toBe(`6'0"`);
    expect(formatHeightLabel(null)).toBe('—');
    expect(formatHeightLabel(undefined)).toBe('—');
  });
});

describe('keyAttributesForRatings', () => {
  test('averages the headline rating groups', () => {
    expect(keyAttributesForRatings(ratings())).toEqual([
      { label: 'Scoring', value: 83 },
      { label: 'Playmaking', value: 73 },
      { label: 'Perimeter D', value: 68 },
      { label: 'Interior D', value: 91 },
      { label: 'Rebounding', value: 63 },
      { label: 'Athleticism', value: 84 },
    ]);
  });
});

import { describe, expect, test } from 'bun:test';
import {
  OVERALL_TIERS,
  clampRating,
  isFrozenOverall,
  isOverdriveOverall,
  isPerfectOverall,
  overallRingColor,
  overallRingGradient,
  overallTierFor,
  ratingBarColor,
  ratingBarGradient,
} from './player-hero.ts';

describe('Rush Heat overall tiers', () => {
  test('maps boundary overalls to the eight tiers in order', () => {
    const cases: ReadonlyArray<readonly [number, string]> = [
      [40, 'Deep Bench'],
      [64, 'Deep Bench'],
      [65, 'Rotation'],
      [69, 'Rotation'],
      [70, 'Starter'],
      [74, 'Starter'],
      [75, 'Impact'],
      [79, 'Impact'],
      [80, 'Star'],
      [84, 'Star'],
      [85, 'Superstar'],
      [89, 'Superstar'],
      [90, 'MVP Rush'],
      [94, 'MVP Rush'],
      [95, 'White Hot'],
      [100, 'White Hot'],
    ];
    for (const [overall, label] of cases) {
      expect(overallTierFor(overall).label).toBe(label);
    }
  });

  test('clamps out-of-range ratings into the end tiers', () => {
    expect(overallTierFor(-20).label).toBe('Deep Bench');
    expect(overallTierFor(140).label).toBe('White Hot');
    expect(clampRating(Number.NaN)).toBe(0);
  });

  test('every tier carries a distinct tail → tip gradient ending near-white', () => {
    const solids = new Set<string>();
    for (const tier of OVERALL_TIERS) {
      expect(tier.from).toMatch(/^#[0-9a-f]{6}$/);
      expect(tier.to).toMatch(/^#[0-9a-f]{6}$/);
      expect(tier.tip).toMatch(/^#[0-9a-f]{6}$/);
      expect(tier.solid).toMatch(/^#[0-9a-f]{6}$/);
      solids.add(tier.solid);
    }
    expect(solids.size).toBe(OVERALL_TIERS.length);
    expect(OVERALL_TIERS).toHaveLength(8);
  });

  test('brand anchors stay in their tiers (lime Star, amber Superstar, Rush MVP)', () => {
    expect(overallRingColor(82)).toBe('#d4f536');
    expect(overallRingColor(87)).toBe('#f5b82e');
    expect(overallRingColor(92)).toBe('#ff6a3d');
  });

  test('overdrive starts at 99 and perfect is exactly the 100 cap', () => {
    expect(isOverdriveOverall(98)).toBe(false);
    expect(isOverdriveOverall(99)).toBe(true);
    expect(isOverdriveOverall(100)).toBe(true);
    expect(isPerfectOverall(99)).toBe(false);
    expect(isPerfectOverall(100)).toBe(true);
    expect(isPerfectOverall(140)).toBe(true);
  });

  test('deep freeze covers 50 and below only', () => {
    expect(isFrozenOverall(51)).toBe(false);
    expect(isFrozenOverall(50)).toBe(true);
    expect(isFrozenOverall(40)).toBe(true);
    expect(isFrozenOverall(0)).toBe(true);
    expect(isFrozenOverall(99)).toBe(false);
  });

  test('gradient helpers emit both stops in tail → tip order', () => {
    const tier = overallTierFor(73);
    expect(overallRingGradient(73)).toBe(`linear-gradient(90deg, ${tier.from} 0%, ${tier.to} 100%)`);
    expect(ratingBarGradient(73)).toBe(overallRingGradient(73));
    expect(ratingBarColor(73)).toBe(overallRingColor(73));
  });
});

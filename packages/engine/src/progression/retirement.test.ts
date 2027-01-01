import { describe, expect, test } from 'bun:test';
import { retirementProbability, retirementTierFor } from './retirement.ts';

describe('retirement calibration', () => {
  test('maps contribution and minutes into the four retirement tiers', () => {
    expect(retirementTierFor({ overall: 90, role: 'star', minutesPerGame: 32 })).toBe('elite-starter');
    expect(retirementTierFor({ overall: 80, role: 'starter', minutesPerGame: 28 })).toBe('regular-starter');
    expect(retirementTierFor({ overall: 72, role: 'rotation', minutesPerGame: 20 })).toBe('rotation');
    expect(retirementTierFor({ overall: 62, role: 'bench', minutesPerGame: 8 })).toBe('fringe');
  });

  test('productive stars and starters stay far safer than fringe veterans', () => {
    const at = (age: number, overall: number, role: 'star' | 'starter' | 'rotation' | 'bench') =>
      retirementProbability({
        age,
        overall,
        previousOverall: overall,
        peakOverall: overall,
        role,
        minutesPerGame: role === 'star' ? 32 : role === 'starter' ? 28 : role === 'rotation' ? 20 : 8,
      });
    expect(at(32, 90, 'star')).toBe(0);
    expect(at(33, 80, 'starter')).toBeLessThanOrEqual(0.01);
    expect(at(36, 90, 'star')).toBeCloseTo(0.02, 3);
    expect(at(36, 80, 'starter')).toBeCloseTo(0.06, 3);
    expect(at(36, 72, 'rotation')).toBeCloseTo(0.15, 3);
    expect(at(36, 62, 'bench')).toBeCloseTo(0.32, 3);
    expect(at(40, 90, 'star')).toBeCloseTo(0.28, 3);
    expect(at(40, 62, 'bench')).toBeCloseTo(0.85, 3);
    expect(at(45, 70, 'bench')).toBe(1);
  });

  test('decline, production and guaranteed contract years nudge the consolidated roll', () => {
    const base = { age: 36, overall: 78, previousOverall: 78, peakOverall: 78, role: 'starter' as const, minutesPerGame: 28 };
    const baseline = retirementProbability(base);
    expect(retirementProbability({ ...base, previousOverall: 84 })).toBeGreaterThan(baseline);
    expect(retirementProbability({ ...base, peakOverall: 88 })).toBeGreaterThan(baseline);
    expect(retirementProbability({ ...base, recentProduction: 1 })).toBeLessThan(baseline);
    expect(retirementProbability({ ...base, recentProduction: -1 })).toBeGreaterThan(baseline);
    expect(retirementProbability({ ...base, contractYearsRemaining: 3 })).toBeLessThan(baseline);
    expect(retirementProbability({ ...base, age: 45, overall: 70 })).toBe(1);
  });
});

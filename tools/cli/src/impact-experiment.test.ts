import { describe, expect, test } from 'bun:test';
import { impactExperiment } from './commands/impact-experiment.ts';

describe('calibrate impact experiment', () => {
  test('reports model and zero-change error across seeds and support contexts', () => {
    const report = impactExperiment({
      games: '4',
      seed: 'quick',
      contexts: 'balanced,anchor',
    });
    expect(report.ok).toBe(true);
    const payload = report.payload as {
      readonly results: { readonly context: string; readonly archetype: string }[];
      readonly correct: number;
      readonly mae: number;
      readonly zeroMae: number;
      readonly bias: number;
    };
    expect(payload.results).toHaveLength(16);
    expect(new Set(payload.results.map((row) => row.context))).toEqual(
      new Set(['balanced', 'anchor']),
    );
    expect(payload.results.every((row) => row.archetype.length > 0)).toBe(true);
    expect(payload.mae).toBeGreaterThanOrEqual(0);
    expect(payload.zeroMae).toBeGreaterThanOrEqual(0);
    expect(payload.correct).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(payload.bias)).toBe(true);
    expect(report.details.at(-1)).toContain('zero-change baseline');
  });

  test('rejects an unknown support context', () => {
    const report = impactExperiment({ contexts: 'balanced,missing-context' });
    expect(report.ok).toBe(false);
    expect(report.failures[0]).toContain('Unknown support lineup missing-context');
  });
});

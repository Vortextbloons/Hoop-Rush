import { describe, expect, test } from 'bun:test';
import { labProgression, summarizeProgressionCohort } from './lab-progression.ts';
import type { PlayerProgressionResult, ProgressionSanitySummary } from '@hoop-rush/data-contracts';

describe('lab progression command', () => {
  test('simulates a deterministic seeded cohort report with hidden tags and sanity summary', () => {
    const report = labProgression({
      seed: '42',
      years: '4',
      mentorship: 'standard',
      manifest: null,
      verbose: false,
    });
    expect(report.command).toBe('lab progression');
    expect(report.ok).toBe(true);
    expect(report.exitCode).toBe(0);
    const text = report.details.join('\n');
    expect(text).toContain('sample cohort: 9 real players');
    expect(text).toContain('trajectory:');
    expect(text).toContain('Yr  Age  OVR');
    expect(text).toContain('Sanity summary');
    expect(text).toContain('rookie breakout');
    const payload = report.payload as
      | {
          results: PlayerProgressionResult[];
          summary: ProgressionSanitySummary;
        }
      | undefined;
    expect(payload?.results).toHaveLength(9);
    expect(payload?.summary.playerCount).toBe(9);
    expect(payload?.summary.ok).toBe(true);
    expect(payload?.results[0]?.rows[0]?.year).toBe(0);
    expect(payload?.results[0]?.rows[0]?.age).toBe(19);
  });

  test('flags a synthetic inflation wave through the summary sanity gate', () => {
    const report = labProgression({
      seed: '42',
      years: '4',
      mentorship: 'standard',
      manifest: null,
      verbose: false,
    });
    const payload = report.payload as
      | {
          results: PlayerProgressionResult[];
          summary: ProgressionSanitySummary;
        }
      | undefined;
    const results = payload?.results ?? [];
    const inflated = results.map((result) => ({
      ...result,
      rows: result.rows.map((row) => ({
        ...row,
        overall: Math.max(row.overall, 97),
      })),
    }));
    const summary = summarizeProgressionCohort(inflated);
    expect(summary.ok).toBe(false);
    expect(summary.flags.some((flag) => flag.includes('OVR inflation'))).toBe(true);
  });
});

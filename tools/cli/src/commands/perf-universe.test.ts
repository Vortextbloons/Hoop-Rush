import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { universeBenchmark } from './perf-universe.ts';
import type { PerfUniverseReport } from '../report-schemas.ts';

describe('perf universe benchmark', () => {
  test('measures the franchise lifecycle phases for one sample', () => {
    // 6 teams keeps the full-season sample a few seconds; the shipped
    // default field is 30 teams (see `perf universe --help`).
    const report = universeBenchmark({ samples: '1', teams: '6' });
    expect(report.ok).toBe(true);
    const payload = report.payload as PerfUniverseReport;
    expect(payload.command).toBe('perf universe');
    expect(payload.samples).toBe(1);
    expect(payload.counts.teamCount).toBe(6);
    expect(payload.counts.playerCount).toBeGreaterThan(0);
    expect(payload.saveSizeBytes.medianBytes).toBeGreaterThan(100_000);
    for (const key of [
      'createLeague',
      'serializeSave',
      'deserializeSave',
      'advanceRegular10',
      'seasonRegular',
      'seasonPlayoffs',
      'seasonDraft',
      'seasonOffseason',
      'seasonProgression',
      'seasonNextSeason',
      'seasonTotal',
    ] as const) {
      expect(payload.phases[key].sampleCount).toBeGreaterThan(0);
      expect(payload.phases[key].medianMs).toBeGreaterThan(0);
    }
    expect(report.details.some((d) => d.startsWith('save size'))).toBe(true);
    expect(report.details.some((d) => d.startsWith('full season lifecycle'))).toBe(true);
    // Full-season sample at 6 teams: seconds on a desktop, longer under CI load.
  }, 120_000);

  test('writes a baseline and compares the next run against it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hoop-perf-universe-'));
    const baselinePath = join(dir, 'universe-baseline.json');
    try {
      const written = universeBenchmark({
        samples: '1',
        teams: '6',
        'write-baseline': baselinePath,
      });
      expect(written.ok).toBe(true);
      const compared = universeBenchmark({ samples: '1', teams: '6', baseline: baselinePath });
      const payload = compared.payload as PerfUniverseReport;
      expect(['matched', 'skipped-fingerprint', 'regressed']).toContain(
        payload.baselineComparison.status,
      );
      if (payload.baselineComparison.status === 'matched') {
        expect(payload.baselineComparison.deltas.length).toBeGreaterThan(0);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});

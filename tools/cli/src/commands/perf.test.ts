import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareTimedBaselines } from '../benchmark-support.ts';
import { resolveDeviceProfile } from './benchmark.ts';
import { readLatencySummary } from './perf.ts';

describe('baseline comparison deltas', () => {
  const metric = (medianMs: number, p95Ms: number) => ({
    sampleCount: 10,
    medianMs,
    p95Ms,
    minMs: medianMs,
    maxMs: p95Ms,
  });

  test('reports before/after deltas for every metric, faster and slower', () => {
    const details: string[] = [];
    const { failures, comparison } = compareTimedBaselines({
      currentFingerprint: 'fp',
      baselineFingerprint: 'fp',
      current: { game: metric(0.5, 0.9), load: metric(12, 20) },
      baseline: { game: metric(1, 1.4), load: metric(10, 16) },
      metrics: [
        { id: 'game', label: 'single game', noiseMs: 2 },
        { id: 'load', label: 'load', noiseMs: 2 },
      ],
      details,
    });
    expect(failures).toEqual([]);
    expect(comparison.status).toBe('matched');
    expect(comparison.deltas).toHaveLength(4);
    const gameMedian = comparison.deltas.find(
      (d) => d.measurement === 'game' && d.metric === 'medianMs',
    );
    expect(gameMedian?.deltaPct).toBeCloseTo(-50);
    const loadMedian = comparison.deltas.find(
      (d) => d.measurement === 'load' && d.metric === 'medianMs',
    );
    expect(loadMedian?.deltaPct).toBeCloseTo(20);
    expect(
      details.some((d) => d.startsWith('delta single game medianMs: 1.00 → 0.50 ms (-50.0%)')),
    ).toBe(true);
  });

  test('skipped fingerprint yields no deltas', () => {
    const details: string[] = [];
    const { comparison } = compareTimedBaselines({
      currentFingerprint: 'a',
      baselineFingerprint: 'b',
      current: { game: metric(1, 1) },
      baseline: { game: metric(1, 1) },
      metrics: [{ id: 'game', label: 'single game', noiseMs: 2 }],
      details,
    });
    expect(comparison.status).toBe('skipped-fingerprint');
    expect(comparison.deltas).toEqual([]);
  });
});

describe('device profiles', () => {
  test('desktop is unconstrained by default', () => {
    expect(resolveDeviceProfile({})).toEqual({
      name: 'desktop',
      cpuLoadThreads: 0,
      memoryPressureMb: 0,
      storageLatencyMs: 0,
    });
  });

  test('low-end simulates CPU oversubscription, held RAM, and storage latency', () => {
    const spec = resolveDeviceProfile({ 'device-profile': 'low-end' });
    expect(spec.name).toBe('low-end');
    expect(spec.cpuLoadThreads).toBeGreaterThan(0);
    expect(spec.memoryPressureMb).toBeGreaterThan(0);
    expect(spec.storageLatencyMs).toBeGreaterThan(0);
  });

  test('explicit constraint flags override profile defaults', () => {
    const spec = resolveDeviceProfile({
      'device-profile': 'low-end',
      'cpu-load-threads': '2',
      'storage-latency-ms': '0',
    });
    expect(spec.cpuLoadThreads).toBe(2);
    expect(spec.storageLatencyMs).toBe(0);
    expect(spec.memoryPressureMb).toBe(1024);
  });

  test('unknown profiles are usage errors', () => {
    expect(() => resolveDeviceProfile({ 'device-profile': 'toaster' })).toThrow(
      'unknown --device-profile',
    );
  });
});

describe('latency summary reader', () => {
  test('reports unavailable when no results file exists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hoop-perf-'));
    try {
      const summary = readLatencySummary(join(dir, 'missing.json'));
      expect(summary.available).toBe(false);
      expect(summary.tracks).toHaveLength(0);
      expect(summary.detail).toContain('no latency results');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('extracts client-to-client tracks from harness results', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hoop-perf-'));
    try {
      const path = join(dir, 'latest.json');
      writeFileSync(
        path,
        JSON.stringify({
          generatedAt: '2026-01-01T00:00:00.000Z',
          stages: [
            {
              transport: 'broadcast',
              roomPairs: 4,
              clientToClientMs: { p50Ms: 4.5, p95Ms: 9.25 },
            },
            { transport: 'broken', roomPairs: 1, clientToClientMs: {} },
          ],
          errors: [],
        }),
        'utf8',
      );
      const summary = readLatencySummary(path);
      expect(summary.available).toBe(true);
      expect(summary.generatedAt).toBe('2026-01-01T00:00:00.000Z');
      expect(summary.tracks).toEqual([
        {
          transport: 'broadcast',
          roomPairs: 4,
          clientToClientMedianMs: 4.5,
          clientToClientP95Ms: 9.25,
        },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

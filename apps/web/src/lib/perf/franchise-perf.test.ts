import { afterEach, describe, expect, test } from 'bun:test';
import {
  __setPerfEnabledForTest,
  clearPerfSamples,
  getPerfSnapshot,
  isPerfEnabled,
  measurePerf,
  perfStats,
  recordPerfSample,
  startPerfTimer,
} from './franchise-perf.ts';

afterEach(() => {
  clearPerfSamples();
  __setPerfEnabledForTest(null);
});

describe('perfStats', () => {
  test('median, p95, and max follow the timing-stats convention', () => {
    const stats = perfStats([40, 10, 30, 20, 100, 15, 25, 35, 45, 50]);
    expect(stats.medianMs).toBe(35);
    expect(stats.p95Ms).toBe(100);
    expect(stats.maxMs).toBe(100);
    expect(perfStats([])).toEqual({ medianMs: 0, p95Ms: 0, maxMs: 0 });
  });
});

describe('franchise perf collector', () => {
  test('is disabled without the opt-in and records nothing', () => {
    __setPerfEnabledForTest(false);
    expect(isPerfEnabled()).toBe(false);
    recordPerfSample('fu:command x', 12);
    expect(getPerfSnapshot().samples).toEqual([]);
  });

  test('aggregates recorded samples by label, slowest median first', () => {
    __setPerfEnabledForTest(true);
    recordPerfSample('fu:command advance-hot-seat-regular', 100);
    recordPerfSample('fu:command advance-hot-seat-regular', 200);
    recordPerfSample('fu:slot-list', 5);
    const { samples } = getPerfSnapshot();
    expect(samples).toHaveLength(2);
    expect(samples[0]).toMatchObject({
      label: 'fu:command advance-hot-seat-regular',
      count: 2,
      medianMs: 200,
      lastMs: 200,
    });
    expect(samples[1]?.label).toBe('fu:slot-list');
  });

  test('measurePerf passes values through and records duration', async () => {
    __setPerfEnabledForTest(true);
    const value = await measurePerf('fu:test', async () => 42);
    expect(value).toBe(42);
    expect(getPerfSnapshot().samples[0]?.count).toBe(1);
  });

  test('measurePerf records even when the operation throws', async () => {
    __setPerfEnabledForTest(true);
    await expect(
      measurePerf('fu:boom', async () => {
        throw new Error('nope');
      }),
    ).rejects.toThrow('nope');
    expect(getPerfSnapshot().samples[0]?.label).toBe('fu:boom');
  });

  test('startPerfTimer records exactly once', () => {
    __setPerfEnabledForTest(true);
    const end = startPerfTimer('fu:timer');
    end();
    end();
    expect(getPerfSnapshot().samples[0]?.count).toBe(1);
  });

  test('clear empties samples and reports environment defaults off-window', () => {
    __setPerfEnabledForTest(true);
    recordPerfSample('fu:x', 1);
    clearPerfSamples();
    const snapshot = getPerfSnapshot();
    expect(snapshot.samples).toEqual([]);
    expect(snapshot.environment.enabled).toBe(true);
    expect(snapshot.environment.resources).toEqual([]);
  });
});

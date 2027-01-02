import { describe, expect, test } from 'bun:test';
import type { UniverseState } from '@hoop-rush/data-contracts';
import { memoizedUniverseSnapshot, memoizedUniverseSnapshotByKey } from './universe-snapshot-cache.ts';

function state(revision: number, seasonKey: string): UniverseState {
  return { revision, seasonKey } as unknown as UniverseState;
}

describe('memoizedUniverseSnapshot', () => {
  test('builds once per snapshot object and reuses the value', () => {
    let builds = 0;
    const memo = memoizedUniverseSnapshot((s) => {
      builds += 1;
      return { revision: s.revision, builds };
    });
    const run = state(1, '2024-25');
    const first = memo(run);
    expect(memo(run)).toBe(first);
    expect(builds).toBe(1);
  });

  test('a different snapshot object rebuilds even at the same revision', () => {
    let builds = 0;
    const memo = memoizedUniverseSnapshot(() => {
      builds += 1;
      return builds;
    });
    expect(memo(state(1, '2024-25'))).toBe(1);
    expect(memo(state(1, '2024-25'))).toBe(2);
  });

  test('revision or seasonKey changes on the same object rebuild', () => {
    let builds = 0;
    const memo = memoizedUniverseSnapshot(() => {
      builds += 1;
      return builds;
    });
    const run = state(1, '2024-25');
    expect(memo(run)).toBe(1);
    (run as { revision: number }).revision = 2;
    expect(memo(run)).toBe(2);
    (run as { seasonKey: string }).seasonKey = '2025-26';
    expect(memo(run)).toBe(3);
    expect(memo(run)).toBe(3);
  });
});

describe('memoizedUniverseSnapshotByKey', () => {
  test('caches per key independently', () => {
    const memo = memoizedUniverseSnapshotByKey((s, teamId: string) => `${teamId}@${String(s.revision)}`);
    const run = state(7, '2024-25');
    expect(memo(run, 'east')).toBe('east@7');
    expect(memo(run, 'west')).toBe('west@7');
    expect(memo(run, 'east')).toBe('east@7');
    (run as { revision: number }).revision = 8;
    expect(memo(run, 'east')).toBe('east@8');
  });
});

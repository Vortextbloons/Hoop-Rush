import type { UniverseState } from '@hoop-rush/data-contracts';
import { evaluateUniverseMorale, universeRotationProjection } from '@hoop-rush/engine';

interface SnapshotCacheEntry<T> {
  readonly revision: number;
  readonly seasonKey: string;
  readonly value: T;
}

/**
 * Memoizes a pure per-state builder for one immutable UI state snapshot.
 * The WeakMap key is the snapshot object itself; revision/seasonKey are
 * re-checked so a mutated-in-place snapshot never serves a stale value.
 */
export function memoizedUniverseSnapshot<T>(build: (state: UniverseState) => T): (state: UniverseState) => T {
  const cache = new WeakMap<UniverseState, SnapshotCacheEntry<T>>();
  return (state: UniverseState): T => {
    const cached = cache.get(state);
    if (cached !== undefined && cached.revision === state.revision && cached.seasonKey === state.seasonKey) {
      return cached.value;
    }
    const value = build(state);
    cache.set(state, { revision: state.revision, seasonKey: state.seasonKey, value });
    return value;
  };
}

/** Keyed variant for builders that also vary by a second argument (e.g. teamId). */
export function memoizedUniverseSnapshotByKey<K, T>(build: (state: UniverseState, key: K) => T): (state: UniverseState, key: K) => T {
  const cache = new WeakMap<UniverseState, Map<K, SnapshotCacheEntry<T>>>();
  return (state: UniverseState, key: K): T => {
    let byKey = cache.get(state);
    if (byKey === undefined) {
      byKey = new Map<K, SnapshotCacheEntry<T>>();
      cache.set(state, byKey);
    }
    const cached = byKey.get(key);
    if (cached !== undefined && cached.revision === state.revision && cached.seasonKey === state.seasonKey) {
      return cached.value;
    }
    const value = build(state, key);
    byKey.set(key, { revision: state.revision, seasonKey: state.seasonKey, value });
    return value;
  };
}

/** User-team rotation projection, computed once per state snapshot no matter how many surfaces ask. */
export const rotationProjectionOf = memoizedUniverseSnapshot((state) => universeRotationProjection(state));

/** Per-team morale board, memoized per (snapshot, team). */
export const moraleBoardOf = memoizedUniverseSnapshotByKey((state, teamId: string) => evaluateUniverseMorale(state, teamId));

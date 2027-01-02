import { buildUniverseImpact } from '@hoop-rush/engine';
import { memoizedUniverseSnapshot } from './universe-snapshot-cache.ts';

/** Memoizes the user-team impact pass for one immutable UI state snapshot. */
export const teamImpactOf = memoizedUniverseSnapshot((state) => buildUniverseImpact(state));

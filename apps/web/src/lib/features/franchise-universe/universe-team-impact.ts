import type { UniverseState } from '@hoop-rush/data-contracts';
import { buildUniverseImpact } from '@hoop-rush/engine';

type TeamImpact = ReturnType<typeof buildUniverseImpact>;

interface TeamImpactCacheEntry {
  readonly revision: number;
  readonly seasonKey: string;
  readonly impact: TeamImpact;
}

const teamImpactCache = new WeakMap<UniverseState, TeamImpactCacheEntry>();

/** Memoizes the user-team impact pass for one immutable UI state snapshot. */
export function teamImpactOf(state: UniverseState): TeamImpact {
  const cached = teamImpactCache.get(state);
  if (cached !== undefined && cached.revision === state.revision && cached.seasonKey === state.seasonKey) {
    return cached.impact;
  }
  const impact = buildUniverseImpact(state);
  teamImpactCache.set(state, { revision: state.revision, seasonKey: state.seasonKey, impact });
  return impact;
}

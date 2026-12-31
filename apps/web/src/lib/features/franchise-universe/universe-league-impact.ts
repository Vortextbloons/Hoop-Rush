import type { HotSeatState } from '@hoop-rush/data-contracts';
import { buildHotSeatLeagueImpact } from '@hoop-rush/engine';

type LeagueImpact = ReturnType<typeof buildHotSeatLeagueImpact>;

interface ImpactCacheEntry {
  readonly revision: number;
  readonly seasonKey: string;
  readonly impact: LeagueImpact;
}

const leagueImpactCache = new WeakMap<HotSeatState, ImpactCacheEntry>();

/** Memoizes the league-wide impact pass for one immutable UI state snapshot. */
export function leagueImpactOf(state: HotSeatState): LeagueImpact {
  const cached = leagueImpactCache.get(state);
  if (
    cached !== undefined &&
    cached.revision === state.revision &&
    cached.seasonKey === state.seasonKey
  ) {
    return cached.impact;
  }
  const impact = buildHotSeatLeagueImpact(state);
  leagueImpactCache.set(state, { revision: state.revision, seasonKey: state.seasonKey, impact });
  return impact;
}

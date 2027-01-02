import { buildUniverseLeagueImpact } from '@hoop-rush/engine';
import { memoizedUniverseSnapshot } from './universe-snapshot-cache.ts';

/** Memoizes the league-wide impact pass for one immutable UI state snapshot. */
export const leagueImpactOf = memoizedUniverseSnapshot((state) => buildUniverseLeagueImpact(state));

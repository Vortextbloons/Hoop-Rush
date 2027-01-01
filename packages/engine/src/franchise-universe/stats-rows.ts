import type { UniversePlayerSeasonStats, UniverseState } from '@hoop-rush/data-contracts';
import { compareIds } from './util.ts';

const STAT_FIELDS = [
  'gamesPlayed',
  'starts',
  'seconds',
  'points',
  'rebounds',
  'offRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
  'fgm',
  'fga',
  'tpm',
  'tpa',
  'ftm',
  'fta',
] as const;

/**
 * Season stats are stored one row per player-team stint: a mid-season trade
 * starts a fresh row for the new team instead of rewriting the old team's
 * row. Player-level readers (awards, development, leaderboards) sum the
 * stints back into one season line; the merged row keeps the latest stint's
 * team for display.
 */
export function mergeUniverseStatsRows(rows: readonly UniversePlayerSeasonStats[]): UniversePlayerSeasonStats[] {
  const merged = new Map<string, UniversePlayerSeasonStats>();
  for (const row of rows) {
    const existing = merged.get(row.playerId);
    if (existing === undefined) {
      merged.set(row.playerId, { ...row });
      continue;
    }
    for (const field of STAT_FIELDS) existing[field] += row[field];
    existing.teamId = row.teamId;
  }
  return [...merged.values()].sort((left, right) => compareIds(left.playerId, right.playerId));
}

export function universeRegularStatsRows(state: UniverseState): UniversePlayerSeasonStats[] {
  if (state.season.regularPlayerStats !== undefined) {
    return mergeUniverseStatsRows(state.season.regularPlayerStats);
  }
  return mergeUniverseStatsRows(state.season.playerStats);
}

/**
 * Regular-season rows without cross-team merging: one entry per
 * player-team stint, each carrying the team the production was recorded
 * for. Team-level accounting (for example Rebuild Rush rebounding rank)
 * must use these rows so a deadline acquisition cannot import production
 * recorded for another club.
 */
export function universeRegularStatsStintRows(state: UniverseState): UniversePlayerSeasonStats[] {
  return [...(state.season.regularPlayerStats ?? state.season.playerStats)];
}

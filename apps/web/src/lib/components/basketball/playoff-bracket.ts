/** Shared shape for the conference bracket rendered by Cap Rush and Full Court. */
export interface BracketSeries {
  readonly seriesId: string;
  readonly round: number;
  readonly seriesSlot: number;
  readonly highTeamId: string;
  readonly lowTeamId: string;
  readonly games: readonly { readonly winnerTeamId: string }[];
}

export interface BracketTeamIdentity {
  readonly franchiseId: string;
  readonly teamExternalId: string;
  readonly abbreviation: string;
}

export type BracketConference = 'west' | 'east' | 'finals';

/** Explicit bracket placement: which conference column a series belongs to and its order inside it. */
export interface BracketPlacement {
  readonly conference: BracketConference;
  readonly order: number;
}

export function bracketSeriesWins(series: Pick<BracketSeries, 'games'>, teamId: string): number {
  return series.games.filter((game) => game.winnerTeamId === teamId).length;
}

/** Winner once a side reaches `neededWinsOf(series)` wins (best-of-seven by default). */
export function bracketSeriesWinner(
  series: Pick<BracketSeries, 'round' | 'highTeamId' | 'lowTeamId' | 'games'>,
  neededWinsOf: (series: BracketSeries) => number = () => 4,
): string | null {
  const needed = neededWinsOf(series as BracketSeries);
  if (bracketSeriesWins(series, series.highTeamId) >= needed) return series.highTeamId;
  if (bracketSeriesWins(series, series.lowTeamId) >= needed) return series.lowTeamId;
  return null;
}

/**
 * Default Cap Rush / Full Court slot scheme: west occupies the low slots and
 * east the high slots in every round. Modes with per-conference slots pass an
 * explicit `placementOf` instead.
 */
export function defaultBracketPlacement(
  series: Pick<BracketSeries, 'round' | 'seriesSlot'>,
): BracketPlacement | null {
  const { round, seriesSlot } = series;
  if (round === 4) return seriesSlot === 0 ? { conference: 'finals', order: 0 } : null;
  if (round === 1) {
    if (seriesSlot >= 0 && seriesSlot <= 3) return { conference: 'west', order: seriesSlot };
    if (seriesSlot >= 4 && seriesSlot <= 7) return { conference: 'east', order: seriesSlot - 4 };
    return null;
  }
  if (round === 2) {
    if (seriesSlot >= 0 && seriesSlot <= 1) return { conference: 'west', order: seriesSlot };
    if (seriesSlot >= 2 && seriesSlot <= 3) return { conference: 'east', order: seriesSlot - 2 };
    return null;
  }
  if (round === 3) {
    if (seriesSlot === 0) return { conference: 'west', order: 0 };
    if (seriesSlot === 1) return { conference: 'east', order: 0 };
    return null;
  }
  return null;
}

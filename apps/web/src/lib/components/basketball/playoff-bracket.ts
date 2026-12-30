import { NBA_PLAYOFF_SERIES_WINS } from '@hoop-rush/data-contracts';
import { seriesWinnerOf } from '@hoop-rush/engine';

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

export interface BracketPlacement {
  readonly conference: BracketConference;
  readonly order: number;
}

export { seriesWinsOf as bracketSeriesWins } from '@hoop-rush/engine';

export function bracketSeriesWinner(
  series: BracketSeries,
  neededWinsOf?: (series: BracketSeries) => number,
): string | null {
  return seriesWinnerOf(series, neededWinsOf?.(series) ?? NBA_PLAYOFF_SERIES_WINS);
}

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

import { capRushPlayoffSeriesId } from '@hoop-rush/data-contracts';
import { playoffSeriesFields as playoffSeriesFieldsLeague } from '../league/playoffs.ts';

export { openingSeries as conferenceOpeningSeries, finalsHomeCourtOf } from '../league/playoffs.ts';

interface PlayoffSeed {
  readonly seed: number;
  readonly teamId: string;
}

export function playoffSeriesFields(
  round: number,
  seriesSlot: number,
  high: PlayoffSeed,
  low: PlayoffSeed,
) {
  return {
    seriesId: capRushPlayoffSeriesId(round, seriesSlot),
    ...playoffSeriesFieldsLeague(round, seriesSlot, high, low),
  };
}

export interface LineupTotals {
  seconds: number;
  offensivePossessions: number;
  defensivePossessions: number;
  pointsFor: number;
  pointsAgainst: number;
}

export function emptyLineupTotals(): LineupTotals {
  return {
    seconds: 0,
    offensivePossessions: 0,
    defensivePossessions: 0,
    pointsFor: 0,
    pointsAgainst: 0,
  };
}

export function addLineupTotals(target: LineupTotals, source: LineupTotals): void {
  target.seconds += source.seconds;
  target.offensivePossessions += source.offensivePossessions;
  target.defensivePossessions += source.defensivePossessions;
  target.pointsFor += source.pointsFor;
  target.pointsAgainst += source.pointsAgainst;
}

export function lineupPossessions(
  totals: Pick<LineupTotals, 'offensivePossessions' | 'defensivePossessions'>,
): number {
  return (totals.offensivePossessions + totals.defensivePossessions) / 2;
}

export function rawLineupNetRatingPer100(
  totals: Pick<
    LineupTotals,
    'offensivePossessions' | 'defensivePossessions' | 'pointsFor' | 'pointsAgainst'
  >,
): number | null {
  if (totals.offensivePossessions === 0 || totals.defensivePossessions === 0) return null;
  return (
    (totals.pointsFor / totals.offensivePossessions -
      totals.pointsAgainst / totals.defensivePossessions) *
    100
  );
}

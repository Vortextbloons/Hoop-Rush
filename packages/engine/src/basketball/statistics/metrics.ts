/** Shared basketball box-score metrics: one owner for every formula. */

export const FREE_THROW_POSSESSION_WEIGHT = 0.44;

export interface BoxScorePossessionLine {
  readonly fga: number;
  readonly fta: number;
  readonly turnovers: number;
  readonly offRebounds: number;
}

export function trueShootingAttempts(fga: number, fta: number): number {
  return fga + FREE_THROW_POSSESSION_WEIGHT * fta;
}

export function shootingPct(makes: number, attempts: number): number {
  return attempts === 0 ? 0 : makes / attempts;
}

/** True shooting as a nullable rate (null when there were no scoring attempts). */
export function trueShootingRate(points: number, fga: number, fta: number): number | null {
  const denominator = 2 * trueShootingAttempts(fga, fta);
  return denominator > 0 ? points / denominator : null;
}

export function trueShootingPct(points: number, fga: number, fta: number): number {
  return shootingPct(points, 2 * trueShootingAttempts(fga, fta));
}

export function effectiveFieldGoalPct(fgm: number, tpm: number, fga: number): number {
  return shootingPct(fgm + 0.5 * tpm, fga);
}

export function possessionsFromTotals(line: BoxScorePossessionLine): number {
  return line.fga + FREE_THROW_POSSESSION_WEIGHT * line.fta + line.turnovers - line.offRebounds;
}

export function perGameValue(total: number, games: number): number {
  return games === 0 ? 0 : total / games;
}

/** Simple NBA efficiency rating per total line. */
export function efficiencyRating(line: {
  readonly points: number;
  readonly rebounds: number;
  readonly assists: number;
  readonly steals: number;
  readonly blocks: number;
  readonly fgm: number;
  readonly fga: number;
  readonly ftm: number;
  readonly fta: number;
  readonly turnovers: number;
}): number {
  return (
    line.points + line.rebounds + line.assists + line.steals + line.blocks - (line.fga - line.fgm) - (line.fta - line.ftm) - line.turnovers
  );
}

export interface TeamPaceRatings {
  readonly pace: number;
  readonly offRtg: number;
  readonly defRtg: number;
}

export function teamPaceRatingsOf(input: {
  readonly games: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
  readonly possessionsFor: number;
  readonly possessionsAgainst: number;
}): TeamPaceRatings {
  return {
    pace: input.games === 0 ? 0 : input.possessionsFor / input.games,
    offRtg: input.possessionsFor === 0 ? 0 : (100 * input.pointsFor) / input.possessionsFor,
    defRtg: input.possessionsAgainst === 0 ? 0 : (100 * input.pointsAgainst) / input.possessionsAgainst,
  };
}

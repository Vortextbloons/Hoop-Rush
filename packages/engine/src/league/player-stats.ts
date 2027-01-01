import { possessionsFromTotals, type BoxScorePossessionLine } from '../basketball/statistics/metrics.ts';

export {
  effectiveFieldGoalPct,
  perGameValue,
  possessionsFromTotals,
  shootingPct,
  teamPaceRatingsOf,
  trueShootingPct,
  type BoxScorePossessionLine,
  type TeamPaceRatings,
} from '../basketball/statistics/metrics.ts';

export const BOX_SCORE_COUNTING_FIELDS = [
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

export type BoxScoreCountingField = (typeof BOX_SCORE_COUNTING_FIELDS)[number];
export type BoxScoreCountingTotals = Readonly<Record<BoxScoreCountingField, number>>;
export type MutableBoxScoreCountingTotals = Record<BoxScoreCountingField, number>;

function boxScoreMap(valueOf: (field: BoxScoreCountingField) => number): MutableBoxScoreCountingTotals {
  return Object.fromEntries(BOX_SCORE_COUNTING_FIELDS.map((field) => [field, valueOf(field)])) as unknown as MutableBoxScoreCountingTotals;
}

export function emptyBoxScoreCountingTotals(): MutableBoxScoreCountingTotals {
  return boxScoreMap(() => 0);
}

export function boxScoreCountingTotalsOf(source: BoxScoreCountingTotals): MutableBoxScoreCountingTotals {
  return boxScoreMap((field) => source[field]);
}

export function addBoxScoreCountingTotals(target: MutableBoxScoreCountingTotals, source: BoxScoreCountingTotals): void {
  for (const field of BOX_SCORE_COUNTING_FIELDS) target[field] += source[field];
}

export interface TeamBoxTotals extends BoxScorePossessionLine {
  readonly benchPoints: number;
  readonly possessions: number;
}

export function teamBoxTotalsOf(
  lines: readonly (BoxScorePossessionLine & { readonly points: number; readonly started: boolean })[],
): TeamBoxTotals {
  let fga = 0;
  let fta = 0;
  let turnovers = 0;
  let offRebounds = 0;
  let benchPoints = 0;
  for (const line of lines) {
    fga += line.fga;
    fta += line.fta;
    turnovers += line.turnovers;
    offRebounds += line.offRebounds;
    if (!line.started) benchPoints += line.points;
  }
  return { fga, fta, turnovers, offRebounds, benchPoints, possessions: possessionsFromTotals({ fga, fta, turnovers, offRebounds }) };
}

export function formatShootingPct(value: number): string {
  if (value <= 0) return '.000';
  const text = value.toFixed(3);
  return text.startsWith('0.') ? text.slice(1) : text;
}

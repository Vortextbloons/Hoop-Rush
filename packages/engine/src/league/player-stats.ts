export const COUNTING_STAT_FIELDS = [
  'points',
  'rebounds',
  'offRebounds',
  'defRebounds',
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

export type CountingStatField = (typeof COUNTING_STAT_FIELDS)[number];
export type CountingStats = Readonly<Record<CountingStatField, number>>;
export type MutableCountingStats = Record<CountingStatField, number>;

function statMap(valueOf: (field: CountingStatField) => number): MutableCountingStats {
  return Object.fromEntries(
    COUNTING_STAT_FIELDS.map((field) => [field, valueOf(field)]),
  ) as unknown as MutableCountingStats;
}

export function emptyCountingStats(): MutableCountingStats {
  return statMap(() => 0);
}

export function countingStatsOf(source: CountingStats): MutableCountingStats {
  return statMap((field) => source[field]);
}

export function addCountingStats(target: MutableCountingStats, source: CountingStats): void {
  for (const field of COUNTING_STAT_FIELDS) target[field] += source[field];
}

/**
 * Counting line totals as recorded per player-game in modes whose box scores
 * carry total rebounds only (no defensive-rebound split).
 */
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

function boxScoreMap(
  valueOf: (field: BoxScoreCountingField) => number,
): MutableBoxScoreCountingTotals {
  return Object.fromEntries(
    BOX_SCORE_COUNTING_FIELDS.map((field) => [field, valueOf(field)]),
  ) as unknown as MutableBoxScoreCountingTotals;
}

export function emptyBoxScoreCountingTotals(): MutableBoxScoreCountingTotals {
  return boxScoreMap(() => 0);
}

export function boxScoreCountingTotalsOf(
  source: BoxScoreCountingTotals,
): MutableBoxScoreCountingTotals {
  return boxScoreMap((field) => source[field]);
}

export function addBoxScoreCountingTotals(
  target: MutableBoxScoreCountingTotals,
  source: BoxScoreCountingTotals,
): void {
  for (const field of BOX_SCORE_COUNTING_FIELDS) target[field] += source[field];
}

export interface BoxScorePossessionLine {
  readonly fga: number;
  readonly fta: number;
  readonly turnovers: number;
  readonly offRebounds: number;
}

/** Team possessions estimated from counting totals: FGA + 0.44·FTA + TOV − OREB. */
export function possessionsFromTotals(line: BoxScorePossessionLine): number {
  return line.fga + 0.44 * line.fta + line.turnovers - line.offRebounds;
}

export interface TeamBoxTotals extends BoxScorePossessionLine {
  readonly benchPoints: number;
  readonly possessions: number;
}

/** Shooting/possession totals and bench scoring for one team's box score. */
export function teamBoxTotalsOf(
  lines: readonly (BoxScorePossessionLine & {
    readonly points: number;
    readonly started: boolean;
  })[],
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
  return {
    fga,
    fta,
    turnovers,
    offRebounds,
    benchPoints,
    possessions: possessionsFromTotals({ fga, fta, turnovers, offRebounds }),
  };
}

/** Makes over attempts; 0 when there are no attempts. */
export function shootingPct(makes: number, attempts: number): number {
  return attempts === 0 ? 0 : makes / attempts;
}

/** True shooting: points per two possession-equivalents of shooting volume. */
export function trueShootingPct(points: number, fga: number, fta: number): number {
  return shootingPct(points, 2 * (fga + 0.44 * fta));
}

/** Effective field-goal percentage, crediting each made three as half a make. */
export function effectiveFieldGoalPct(fgm: number, tpm: number, fga: number): number {
  return shootingPct(fgm + 0.5 * tpm, fga);
}

/** `.542`-style display for a shooting percentage; non-positive reads `.000`. */
export function formatShootingPct(value: number): string {
  if (value <= 0) return '.000';
  const text = value.toFixed(3);
  return text.startsWith('0.') ? text.slice(1) : text;
}

/** Per-game value; 0 when no games were played. */
export function perGameValue(total: number, games: number): number {
  return games === 0 ? 0 : total / games;
}

export interface TeamPaceRatings {
  readonly pace: number;
  readonly offRtg: number;
  readonly defRtg: number;
}

/**
 * Raw (unrounded) pace and offensive/defensive ratings per 100 possessions.
 * Callers round for display and derive net rating from their rounded
 * values, preserving each mode's historical presentation.
 */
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
    defRtg:
      input.possessionsAgainst === 0 ? 0 : (100 * input.pointsAgainst) / input.possessionsAgainst,
  };
}

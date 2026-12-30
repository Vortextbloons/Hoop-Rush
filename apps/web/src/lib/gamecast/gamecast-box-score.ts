import type { MadeAttempted } from '@hoop-rush/data-contracts';
import type { PlayerStatColumn, PlayerStatsTotals } from '#lib/components/player-stats-table.js';
import { ratioPct, trueShootingPct } from '#lib/format.js';

/** The shared shape of a player line in the neutral gamecast box scores. */
export interface GamecastBoxScoreLine {
  readonly minutes: number;
  readonly points: number;
  readonly fieldGoals: MadeAttempted;
  readonly threes: MadeAttempted;
  readonly freeThrows: MadeAttempted;
  readonly rebounds: { readonly total: number };
  readonly assists: number;
  readonly steals: number;
  readonly blocks: number;
  readonly turnovers: number;
  readonly fouls: number;
}

export type GamecastBoxScoreColumnKey =
  | 'points'
  | 'rebounds'
  | 'assists'
  | 'steals'
  | 'blocks'
  | 'turnovers'
  | 'fouls'
  | 'fieldGoals'
  | 'threes'
  | 'freeThrows'
  | 'fieldGoalPct'
  | 'trueShootingPct'
  | 'usagePct';

const LABELS: Record<GamecastBoxScoreColumnKey, string> = {
  points: 'PTS',
  rebounds: 'REB',
  assists: 'AST',
  steals: 'STL',
  blocks: 'BLK',
  turnovers: 'TO',
  fouls: 'PF',
  fieldGoals: 'FG',
  threes: '3P',
  freeThrows: 'FT',
  fieldGoalPct: 'FG%',
  trueShootingPct: 'TS%',
  usagePct: 'USG%',
};

function madeAttempted(line: MadeAttempted): string {
  return `${String(line.made)}-${String(line.attempted)}`;
}

/** One derivation for player rows and team totals, which share every column. */
function valueOf(
  key: GamecastBoxScoreColumnKey | 'minutes',
  values: GamecastBoxScoreTotals,
  usage: string | number,
): string | number {
  switch (key) {
    case 'minutes':
      return values.minutes;
    case 'points':
      return values.points;
    case 'rebounds':
      return values.rebounds;
    case 'assists':
      return values.assists;
    case 'steals':
      return values.steals;
    case 'blocks':
      return values.blocks;
    case 'turnovers':
      return values.turnovers;
    case 'fouls':
      return values.fouls;
    case 'fieldGoals':
      return madeAttempted(values.fieldGoals);
    case 'threes':
      return madeAttempted(values.threes);
    case 'freeThrows':
      return madeAttempted(values.freeThrows);
    case 'fieldGoalPct':
      return ratioPct(values.fieldGoals.made, values.fieldGoals.attempted);
    case 'trueShootingPct':
      return trueShootingPct(
        values.points,
        values.fieldGoals.attempted,
        values.freeThrows.attempted,
      );
    case 'usagePct':
      return usage;
  }
}

function lineValues(row: GamecastBoxScoreLine): GamecastBoxScoreTotals {
  return {
    minutes: row.minutes,
    points: row.points,
    rebounds: row.rebounds.total,
    assists: row.assists,
    steals: row.steals,
    blocks: row.blocks,
    turnovers: row.turnovers,
    fouls: row.fouls,
    fieldGoals: row.fieldGoals,
    threes: row.threes,
    freeThrows: row.freeThrows,
  };
}

const SORTABLE_KEYS: ReadonlySet<GamecastBoxScoreColumnKey> = new Set([
  'points',
  'rebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
  'trueShootingPct',
]);

function sortValueOf(key: GamecastBoxScoreColumnKey, row: GamecastBoxScoreLine): number {
  switch (key) {
    case 'points':
      return row.points;
    case 'rebounds':
      return row.rebounds.total;
    case 'assists':
      return row.assists;
    case 'steals':
      return row.steals;
    case 'blocks':
      return row.blocks;
    case 'turnovers':
      return row.turnovers;
    case 'fouls':
      return row.fouls;
    case 'trueShootingPct': {
      const pct = trueShootingPct(row.points, row.fieldGoals.attempted, row.freeThrows.attempted);
      return pct === '—' ? Number.NEGATIVE_INFINITY : Number.parseFloat(pct);
    }
    default:
      return 0;
  }
}

/**
 * Column definitions shared by the five-man Gamecast recap and Full Court.
 * Callers choose the order and any mode-only columns (minutes, energy) themselves.
 */
export function gamecastBoxScoreColumns(
  keys: readonly GamecastBoxScoreColumnKey[],
): PlayerStatColumn<GamecastBoxScoreLine>[] {
  return keys.map((key) => ({
    key,
    label: LABELS[key],
    value: (row: GamecastBoxScoreLine) => valueOf(key, lineValues(row), '—'),
    ...(key === 'points' ? { cellClass: 'ui-stats-value-strong' } : {}),
    ...(SORTABLE_KEYS.has(key)
      ? { sortValue: (row: GamecastBoxScoreLine) => sortValueOf(key, row) }
      : {}),
  }));
}

export interface GamecastBoxScoreTotals {
  readonly minutes: number;
  readonly points: number;
  readonly rebounds: number;
  readonly assists: number;
  readonly steals: number;
  readonly blocks: number;
  readonly turnovers: number;
  readonly fouls: number;
  readonly fieldGoals: MadeAttempted;
  readonly threes: MadeAttempted;
  readonly freeThrows: MadeAttempted;
}

/** Sum player lines for the footer of a gamecast box score. */
export function gamecastBoxScoreLineTotals(
  players: readonly GamecastBoxScoreLine[],
): GamecastBoxScoreTotals {
  let minutes = 0;
  let points = 0;
  let rebounds = 0;
  let assists = 0;
  let steals = 0;
  let blocks = 0;
  let turnovers = 0;
  let fouls = 0;
  let fgm = 0;
  let fga = 0;
  let tpm = 0;
  let tpa = 0;
  let ftm = 0;
  let fta = 0;
  for (const player of players) {
    minutes += player.minutes;
    points += player.points;
    rebounds += player.rebounds.total;
    assists += player.assists;
    steals += player.steals;
    blocks += player.blocks;
    turnovers += player.turnovers;
    fouls += player.fouls;
    fgm += player.fieldGoals.made;
    fga += player.fieldGoals.attempted;
    tpm += player.threes.made;
    tpa += player.threes.attempted;
    ftm += player.freeThrows.made;
    fta += player.freeThrows.attempted;
  }
  return {
    minutes,
    points,
    rebounds,
    assists,
    steals,
    blocks,
    turnovers,
    fouls,
    fieldGoals: { made: fgm, attempted: fga },
    threes: { made: tpm, attempted: tpa },
    freeThrows: { made: ftm, attempted: fta },
  };
}

/** Map team totals onto the columns shared by the gamecast box scores. */
export function gamecastBoxScoreTotals(
  totals: GamecastBoxScoreTotals,
): PlayerStatsTotals<GamecastBoxScoreLine> {
  return {
    value: (column) => {
      const key = column.key as GamecastBoxScoreColumnKey | 'minutes';
      return key === 'minutes' || key in LABELS ? valueOf(key, totals, '100.0%') : '—';
    },
  };
}

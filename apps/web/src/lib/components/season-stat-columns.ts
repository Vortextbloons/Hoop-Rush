import type { PlayerStatColumn } from './player-stats-table.js';

export type SeasonStatKey =
  | 'games'
  | 'points'
  | 'rebounds'
  | 'assists'
  | 'steals'
  | 'blocks'
  | 'turnovers'
  | 'fgPct'
  | 'threePct'
  | 'ftPct'
  | 'tsPct'
  | 'usagePct'
  | 'fgAttempts'
  | 'threeAttempts'
  | 'ftAttempts'
  | 'threeMade';

const LABELS: Record<SeasonStatKey, string> = {
  games: 'GP',
  points: 'PTS',
  rebounds: 'REB',
  assists: 'AST',
  steals: 'STL',
  blocks: 'BLK',
  turnovers: 'TOV',
  fgPct: 'FG%',
  threePct: '3P%',
  ftPct: 'FT%',
  tsPct: 'TS%',
  usagePct: 'USG%',
  fgAttempts: 'FGA',
  threeAttempts: '3PA',
  ftAttempts: 'FTA',
  threeMade: '3PM',
};

export type SeasonStatFormatters<Row> = {
  readonly [Key in SeasonStatKey]?: (row: Row) => string | number;
};

export interface SeasonStatColumnOptions {
  includeGames?: boolean;
  includeDetailed?: boolean;
}

export function seasonStatColumns<Row>(
  formatters: SeasonStatFormatters<Row>,
  options: SeasonStatColumnOptions = {},
): PlayerStatColumn<Row>[] {
  const order: SeasonStatKey[] = [
    ...(options.includeGames === true ? (['games'] as const) : []),
    'points',
    'rebounds',
    'assists',
    'steals',
    'blocks',
    'turnovers',
    'fgPct',
    'threePct',
    'ftPct',
    'tsPct',
    'usagePct',
    ...(options.includeDetailed === true
      ? (['fgAttempts', 'threeAttempts', 'ftAttempts', 'threeMade'] as const)
      : []),
  ];

  return order
    .filter((key) => formatters[key] !== undefined)
    .map((key) => ({
      key,
      label: LABELS[key],
      value: formatters[key] as (row: Row) => string | number,
      ...(key === 'points' ? { cellClass: 'font-bold' } : {}),
    }));
}

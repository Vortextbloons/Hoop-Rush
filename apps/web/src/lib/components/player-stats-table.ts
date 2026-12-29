export type PlayerStatsSortDir = 'asc' | 'desc';

export interface PlayerStatsSort {
  key: string;
  dir: PlayerStatsSortDir;
}

export interface PlayerStatColumn<Row> {
  key: string;
  label: string;
  value: (row: Row) => string | number;
  /** Numeric value used when this column drives sorting. Presence makes the header sortable when the table receives sort props. */
  sortValue?: (row: Row) => number;
  /** Direction applied when the column first becomes active. Defaults to 'desc'. */
  sortDir?: PlayerStatsSortDir;
  align?: 'start' | 'center' | 'end';
  cellClass?: string;
  totalClass?: string;
  headClass?: string;
  hideBelow?: 'sm' | 'md';
}

export interface PlayerStatsTotals<Row> {
  label?: string;
  value: (column: PlayerStatColumn<Row>) => string | number;
}

/** Next sort state after activating a column: same column flips, new column uses its default direction. */
export function nextPlayerStatsSort<Row>(
  columns: readonly PlayerStatColumn<Row>[],
  current: PlayerStatsSort | null,
  key: string,
): PlayerStatsSort {
  if (current !== null && current.key === key) {
    return { key, dir: current.dir === 'desc' ? 'asc' : 'desc' };
  }
  const column = columns.find((candidate) => candidate.key === key);
  return { key, dir: column?.sortDir ?? 'desc' };
}

/**
 * Stable sort by a column's sortValue. Unknown keys (and columns without a
 * sortValue) leave the incoming order untouched; `fallback` breaks ties.
 */
export function sortPlayerStatRows<Row>(
  rows: readonly Row[],
  columns: readonly PlayerStatColumn<Row>[],
  sort: PlayerStatsSort | null,
  fallback?: (left: Row, right: Row) => number,
): Row[] {
  if (sort === null) return [...rows];
  const column = columns.find((candidate) => candidate.key === sort.key);
  if (column === undefined || column.sortValue === undefined) return [...rows];
  const valueOf = column.sortValue;
  const mult = sort.dir === 'desc' ? -1 : 1;
  return [...rows].sort((left, right) => {
    const diff = (valueOf(left) - valueOf(right)) * mult;
    if (diff !== 0) return diff;
    return fallback === undefined ? 0 : fallback(left, right);
  });
}

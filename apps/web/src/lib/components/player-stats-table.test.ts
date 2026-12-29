import { describe, expect, test } from 'bun:test';
import {
  nextPlayerStatsSort,
  sortPlayerStatRows,
  type PlayerStatColumn,
} from './player-stats-table.ts';

interface Row {
  name: string;
  pts: number;
  tov: number;
}

const columns: readonly PlayerStatColumn<Row>[] = [
  { key: 'pts', label: 'PTS', value: (row) => row.pts, sortValue: (row) => row.pts },
  {
    key: 'tov',
    label: 'TOV',
    value: (row) => row.tov,
    sortValue: (row) => row.tov,
    sortDir: 'asc',
  },
  { key: 'name', label: 'Player', value: (row) => row.name },
];

const rows: readonly Row[] = [
  { name: 'a', pts: 10, tov: 5 },
  { name: 'b', pts: 20, tov: 1 },
  { name: 'c', pts: 20, tov: 3 },
];

describe('player stats sorting', () => {
  test('descending sort is stable and uses the fallback for ties', () => {
    const sorted = sortPlayerStatRows(rows, columns, { key: 'pts', dir: 'desc' });
    expect(sorted.map((row) => row.name)).toEqual(['b', 'c', 'a']);
    const withFallback = sortPlayerStatRows(rows, columns, { key: 'pts', dir: 'asc' }, (l, r) =>
      l.name < r.name ? -1 : 1,
    );
    expect(withFallback.map((row) => row.name)).toEqual(['a', 'b', 'c']);
  });

  test('unknown or unsortable keys preserve order', () => {
    expect(sortPlayerStatRows(rows, columns, { key: 'name', dir: 'desc' })).toEqual([...rows]);
    expect(sortPlayerStatRows(rows, columns, null)).toEqual([...rows]);
  });

  test('activating a column applies its default direction and toggles on repeat', () => {
    expect(nextPlayerStatsSort(columns, null, 'tov')).toEqual({ key: 'tov', dir: 'asc' });
    expect(nextPlayerStatsSort(columns, { key: 'tov', dir: 'asc' }, 'tov')).toEqual({
      key: 'tov',
      dir: 'desc',
    });
    expect(nextPlayerStatsSort(columns, { key: 'tov', dir: 'asc' }, 'pts')).toEqual({
      key: 'pts',
      dir: 'desc',
    });
  });
});

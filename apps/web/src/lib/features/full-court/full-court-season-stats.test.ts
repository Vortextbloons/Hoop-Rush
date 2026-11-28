import { describe, expect, test } from 'bun:test';
import type { FullCourtPlayerSeasonRow } from '@hoop-rush/engine';
import {
  fullCourtSeasonStatColumns,
  fullCourtSeasonTotalsRow,
  type FullCourtSeasonStatOptions,
} from './full-court-season-stats.ts';

function row(overrides: Partial<FullCourtPlayerSeasonRow> = {}): FullCourtPlayerSeasonRow {
  return {
    playerId: 'p-1',
    displayName: 'Alex Star',
    positions: ['SG'],
    teamId: 'lakers',
    teamName: 'Lakers',
    games: 2,
    starts: 2,
    minutes: 60,
    mpg: 30,
    ppg: 20,
    rpg: 5,
    apg: 4,
    spg: 1,
    bpg: 0.5,
    topg: 2,
    tpmPg: 2,
    fgPct: 50,
    tpPct: 40,
    ftPct: 80,
    tsPct: 60,
    points: 40,
    rebounds: 10,
    offRebounds: 2,
    defRebounds: 8,
    assists: 8,
    steals: 2,
    blocks: 1,
    turnovers: 4,
    fouls: 3,
    fgm: 15,
    fga: 30,
    tpm: 4,
    tpa: 10,
    ftm: 6,
    fta: 8,
    gameScorePg: 12,
    ...overrides,
  };
}

function columnsByKey(
  rows: readonly FullCourtPlayerSeasonRow[],
  options: FullCourtSeasonStatOptions = {},
) {
  const columns = new Map(
    fullCourtSeasonStatColumns(rows, options).map((column) => [column.key, column] as const),
  );
  return {
    has: (key: string) => columns.has(key),
    get(key: string) {
      const column = columns.get(key);
      if (column === undefined) throw new Error(`Missing column ${key}`);
      return column;
    },
  };
}

describe('fullCourtSeasonStatColumns', () => {
  test('keeps the shared column order with minutes after games', () => {
    const keys = fullCourtSeasonStatColumns([row()]).map((column) => column.key);

    expect(keys).toEqual([
      'games',
      'mpg',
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
      'fgAttempts',
      'threeAttempts',
      'ftAttempts',
      'threeMade',
    ]);
  });

  test('reads per-game averages and rounds season totals', () => {
    const perGame = columnsByKey([row()]);
    expect(perGame.get('points').value(row())).toBe('20.0');
    expect(perGame.get('threeMade').value(row())).toBe('2.0');
    expect(perGame.get('fgAttempts').value(row())).toBe('15.0');
    expect(perGame.get('fgPct').value(row())).toBe('50.0%');
    expect(perGame.get('mpg').label).toBe('MPG');

    const totals = columnsByKey([row()], { values: 'totals' });
    expect(totals.get('points').value(row())).toBe('40');
    expect(totals.get('threeMade').value(row())).toBe('4');
    expect(totals.get('fgAttempts').value(row())).toBe('30');
    expect(totals.get('mpg').label).toBe('MIN');
    expect(totals.get('mpg').value(row())).toBe('60');
  });

  test('drops usage for league leaders and adds the team column there', () => {
    const leaderColumns = columnsByKey([row()], {
      includeUsage: false,
      includeTeamColumn: true,
    });

    expect(leaderColumns.has('usagePct')).toBe(false);
    expect(leaderColumns.get('team').value(row())).toBe('LAL');
    expect(leaderColumns.get('points').cellClass).toBe('ui-stats-value-strong');
  });

  test('leaves attempts off compact tables', () => {
    const keys = fullCourtSeasonStatColumns([row()], { includeDetailed: false }).map(
      (column) => column.key,
    );

    expect(keys).not.toContain('fgAttempts');
    expect(keys).not.toContain('threeMade');
    expect(keys).toContain('usagePct');
  });
});

describe('fullCourtSeasonTotalsRow', () => {
  test('sums counting stats, divides by team games, and recomputes shooting', () => {
    const rows = [row(), row({ playerId: 'p-2', games: 1, points: 10, fga: 10, fgm: 5 })];
    const columns = columnsByKey(rows);
    const totals = fullCourtSeasonTotalsRow(rows);
    if (totals === null) throw new Error('Expected a totals row');

    expect(totals.value(columns.get('games'))).toBe(2);
    expect(totals.value(columns.get('points'))).toBe('25.0');
    expect(totals.value(columns.get('fgPct'))).toBe('50.0%');
    expect(totals.value(columns.get('tsPct'))).toBe('53.1%');
    expect(totals.value(columns.get('usagePct'))).toBe('100.0%');
  });

  test('returns null for an empty roster and no usage when omitted', () => {
    expect(fullCourtSeasonTotalsRow([])).toBeNull();

    const rows = [row()];
    const columns = columnsByKey(rows, { includeUsage: true });
    const totals = fullCourtSeasonTotalsRow(rows, { includeUsage: false });
    if (totals === null) throw new Error('Expected a totals row');

    expect(totals.value(columns.get('usagePct'))).toBe('—');
  });
});

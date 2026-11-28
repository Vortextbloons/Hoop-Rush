import { franchiseAbbreviation } from '@hoop-rush/data-contracts';
import type { FullCourtPlayerSeasonRow } from '@hoop-rush/engine';
import type { PlayerStatColumn, PlayerStatsTotals } from '#lib/components/player-stats-table.js';
import { seasonStatColumns } from '#lib/components/season-stat-columns.js';
import {
  perGameText,
  ratioPct,
  trueShootingPct,
  usageSharePct,
  usagePossessions,
} from '#lib/format.js';

export interface FullCourtSeasonStatOptions {
  values?: 'game' | 'totals';
  /** League leader boards compare players from different teams, so usage has no shared denominator. */
  includeUsage?: boolean;
  /** League leader boards name each player's franchise. */
  includeTeamColumn?: boolean;
  /** Attempts and makes only belong on the full roster tables. */
  includeDetailed?: boolean;
}

function pctText(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

/**
 * One builder for every Full Court season table: roster stats, team detail,
 * and the saved-run report. Per-game columns read the engine's rounded
 * averages; totals and attempts are formatted from the same season totals.
 */
export function fullCourtSeasonStatColumns(
  rows: readonly FullCourtPlayerSeasonRow[],
  {
    values = 'game',
    includeUsage = true,
    includeTeamColumn = false,
    includeDetailed = true,
  }: FullCourtSeasonStatOptions = {},
): PlayerStatColumn<FullCourtPlayerSeasonRow>[] {
  const totals = values === 'totals';
  const stat = (total: number, perGame: number, games: number): string => {
    if (totals) return String(Math.round(total));
    return games === 0 ? '0.0' : perGame.toFixed(1);
  };
  const rawStat = (total: number, games: number): string =>
    totals ? String(Math.round(total)) : games === 0 ? '0.0' : perGameText(total, games);

  const columns = seasonStatColumns<FullCourtPlayerSeasonRow>(
    {
      games: (row) => row.games,
      points: (row) => stat(row.points, row.ppg, row.games),
      rebounds: (row) => stat(row.rebounds, row.rpg, row.games),
      assists: (row) => stat(row.assists, row.apg, row.games),
      steals: (row) => stat(row.steals, row.spg, row.games),
      blocks: (row) => stat(row.blocks, row.bpg, row.games),
      turnovers: (row) => stat(row.turnovers, row.topg, row.games),
      fgPct: (row) => pctText(row.fgPct),
      threePct: (row) => pctText(row.tpPct),
      ftPct: (row) => pctText(row.ftPct),
      tsPct: (row) => pctText(row.tsPct),
      ...(includeUsage ? { usagePct: (row) => usageSharePct(row, rows) } : {}),
      fgAttempts: (row) => rawStat(row.fga, row.games),
      threeAttempts: (row) => rawStat(row.tpa, row.games),
      ftAttempts: (row) => rawStat(row.fta, row.games),
      threeMade: (row) => stat(row.tpm, row.tpmPg, row.games),
    },
    { includeGames: true, includeDetailed },
  ).map((column) =>
    column.key === 'points' ? { ...column, cellClass: 'ui-stats-value-strong' } : column,
  );

  const withMinutes: PlayerStatColumn<FullCourtPlayerSeasonRow>[] = [
    ...columns.slice(0, 1),
    {
      key: 'mpg',
      label: totals ? 'MIN' : 'MPG',
      value: (row) => (totals ? String(Math.round(row.minutes)) : row.mpg.toFixed(1)),
    },
    ...columns.slice(1),
  ];

  if (!includeTeamColumn) return withMinutes;
  return [
    {
      key: 'team',
      label: 'Team',
      align: 'start',
      value: (row) => franchiseAbbreviation(row.teamId),
      cellClass: 'text-muted-foreground',
    },
    ...withMinutes,
  ];
}

/** Season totals footer for the roster tables; the leader board has no single team. */
export function fullCourtSeasonTotalsRow(
  rows: readonly FullCourtPlayerSeasonRow[],
  { values = 'game', includeUsage = true }: FullCourtSeasonStatOptions = {},
): PlayerStatsTotals<FullCourtPlayerSeasonRow> | null {
  if (rows.length === 0) return null;

  const totals = values === 'totals';
  const teamGames = rows.reduce((max, row) => Math.max(max, row.games), 0);
  const sum = (pick: (row: FullCourtPlayerSeasonRow) => number): number =>
    rows.reduce((acc, row) => acc + pick(row), 0);
  const pts = sum((row) => row.points);
  const reb = sum((row) => row.rebounds);
  const ast = sum((row) => row.assists);
  const stl = sum((row) => row.steals);
  const blk = sum((row) => row.blocks);
  const tov = sum((row) => row.turnovers);
  const min = sum((row) => row.minutes);
  const fgm = sum((row) => row.fgm);
  const fga = sum((row) => row.fga);
  const tpm = sum((row) => row.tpm);
  const tpa = sum((row) => row.tpa);
  const ftm = sum((row) => row.ftm);
  const fta = sum((row) => row.fta);
  const teamUsage = rows.reduce(
    (total, row) => total + usagePossessions(row.fga, row.fta, row.turnovers),
    0,
  );
  const fmt = (total: number): string =>
    totals ? String(Math.round(total)) : teamGames === 0 ? '0.0' : perGameText(total, teamGames);

  return {
    label: 'Team',
    value: (column) => {
      switch (column.key) {
        case 'games':
          return teamGames;
        case 'mpg':
          return fmt(min);
        case 'points':
          return fmt(pts);
        case 'rebounds':
          return fmt(reb);
        case 'assists':
          return fmt(ast);
        case 'steals':
          return fmt(stl);
        case 'blocks':
          return fmt(blk);
        case 'turnovers':
          return fmt(tov);
        case 'fgPct':
          return ratioPct(fgm, fga);
        case 'threePct':
          return ratioPct(tpm, tpa);
        case 'ftPct':
          return ratioPct(ftm, fta);
        case 'tsPct':
          return trueShootingPct(pts, fga, fta);
        case 'usagePct':
          return includeUsage && teamUsage > 0 ? '100.0%' : '—';
        case 'fgAttempts':
          return fmt(fga);
        case 'threeAttempts':
          return fmt(tpa);
        case 'ftAttempts':
          return fmt(fta);
        case 'threeMade':
          return fmt(tpm);
        default:
          return '—';
      }
    },
  };
}

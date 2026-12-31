import { FULL_COURT_TAPE_STAT_FIELDS } from '@hoop-rush/data-contracts';
import type { FullCourtLineupPairFactRow, FullCourtTapePlayerDelta } from './game-runtime.ts';
import {
  addLineupTotals as addSharedLineupTotals,
  emptyLineupTotals,
  lineupPossessions,
  rawLineupNetRatingPer100,
  type LineupTotals as FullCourtLineupTotals,
} from '../impact/lineup-totals.ts';

export { emptyLineupTotals, lineupPossessions, rawLineupNetRatingPer100, type FullCourtLineupTotals };

export function addLineupTotals(target: FullCourtLineupTotals, source: FullCourtLineupTotals): void {
  addSharedLineupTotals(target, source);
}

export interface FullCourtLineupRowAccumulator extends FullCourtLineupTotals {
  readonly key: string;
  readonly playerIds: readonly string[];
}

export interface FullCourtLineupPairAccumulator {
  readonly key: string;
  readonly homePlayerIds: readonly string[];
  readonly awayPlayerIds: readonly string[];
  homePossessions: number;
  awayPossessions: number;
  homePoints: number;
  awayPoints: number;
  homeFga: number;
  awayFga: number;
  homeFta: number;
  awayFta: number;
  homeTurnovers: number;
  awayTurnovers: number;
  homeAssists: number;
  awayAssists: number;
}

const lineupKeyCache = new WeakMap<readonly string[], string>();
const lineupSortedCache = new WeakMap<readonly string[], readonly string[]>();

export function sortedLineupIds(playerIds: readonly string[]): readonly string[] {
  let sorted = lineupSortedCache.get(playerIds);
  if (sorted === undefined) {
    sorted = [...playerIds].sort();
    lineupSortedCache.set(playerIds, sorted);
  }
  return sorted;
}

export function lineupFactKey(playerIds: readonly string[]): string {
  let key = lineupKeyCache.get(playerIds);
  if (key === undefined) {
    key = sortedLineupIds(playerIds).join('|');
    lineupKeyCache.set(playerIds, key);
  }
  return key;
}

export function lineupPairAccumulatorFor(
  pairRows: Map<string, FullCourtLineupPairAccumulator>,
  homeKey: string,
  awayKey: string,
  homeUnit: readonly string[],
  awayUnit: readonly string[],
): FullCourtLineupPairAccumulator {
  const key = `${homeKey}~${awayKey}`;
  const existing = pairRows.get(key);
  if (existing !== undefined) return existing;
  const created: FullCourtLineupPairAccumulator = {
    key,
    homePlayerIds: sortedLineupIds(homeUnit),
    awayPlayerIds: sortedLineupIds(awayUnit),
    homePossessions: 0,
    awayPossessions: 0,
    homePoints: 0,
    awayPoints: 0,
    homeFga: 0,
    awayFga: 0,
    homeFta: 0,
    awayFta: 0,
    homeTurnovers: 0,
    awayTurnovers: 0,
    homeAssists: 0,
    awayAssists: 0,
  };
  pairRows.set(key, created);
  return created;
}

const TAPE_FGA = FULL_COURT_TAPE_STAT_FIELDS.indexOf('fieldGoalAttempts');
const TAPE_FTA = FULL_COURT_TAPE_STAT_FIELDS.indexOf('freeThrowAttempts');
const TAPE_ASSISTS = FULL_COURT_TAPE_STAT_FIELDS.indexOf('assists');
const TAPE_TURNOVERS = FULL_COURT_TAPE_STAT_FIELDS.indexOf('turnovers');

export function applyLineupPairDeltas(
  pair: FullCourtLineupPairAccumulator,
  homeUnit: readonly string[],
  deltas: readonly FullCourtTapePlayerDelta[] | undefined,
): void {
  if (deltas === undefined) return;
  const homeIds = new Set(homeUnit);
  for (const delta of deltas) {
    const home = homeIds.has(delta.playerId);
    const fga = delta.line[TAPE_FGA] ?? 0;
    if (fga !== 0) {
      if (home) pair.homeFga += fga;
      else pair.awayFga += fga;
    }
    const fta = delta.line[TAPE_FTA] ?? 0;
    if (fta !== 0) {
      if (home) pair.homeFta += fta;
      else pair.awayFta += fta;
    }
    const turnovers = delta.line[TAPE_TURNOVERS] ?? 0;
    if (turnovers !== 0) {
      if (home) pair.homeTurnovers += turnovers;
      else pair.awayTurnovers += turnovers;
    }
    const assists = delta.line[TAPE_ASSISTS] ?? 0;
    if (assists !== 0) {
      if (home) pair.homeAssists += assists;
      else pair.awayAssists += assists;
    }
  }
}

export function lineupPairFactOf(row: FullCourtLineupPairAccumulator | FullCourtLineupPairFactRow) {
  return {
    homePlayerIds: [...row.homePlayerIds],
    awayPlayerIds: [...row.awayPlayerIds],
    homePossessions: row.homePossessions,
    awayPossessions: row.awayPossessions,
    homePoints: row.homePoints,
    awayPoints: row.awayPoints,
    homeFga: row.homeFga,
    awayFga: row.awayFga,
    homeFta: row.homeFta,
    awayFta: row.awayFta,
    homeTurnovers: row.homeTurnovers,
    awayTurnovers: row.awayTurnovers,
    homeAssists: row.homeAssists,
    awayAssists: row.awayAssists,
  };
}

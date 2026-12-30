import { FULL_COURT_TAPE_STAT_FIELDS } from '@hoop-rush/data-contracts';
import type { FullCourtLineupPairFactRow, FullCourtTapePlayerDelta } from './game-runtime.ts';

export interface FullCourtLineupTotals {
  seconds: number;
  offensivePossessions: number;
  defensivePossessions: number;
  pointsFor: number;
  pointsAgainst: number;
}

export interface FullCourtLineupRowAccumulator extends FullCourtLineupTotals {
  readonly key: string;
  readonly playerIds: readonly string[];
}

export function emptyLineupTotals(): FullCourtLineupTotals {
  return {
    seconds: 0,
    offensivePossessions: 0,
    defensivePossessions: 0,
    pointsFor: 0,
    pointsAgainst: 0,
  };
}

export function addLineupTotals(
  target: FullCourtLineupTotals,
  source: FullCourtLineupTotals,
): void {
  target.seconds += source.seconds;
  target.offensivePossessions += source.offensivePossessions;
  target.defensivePossessions += source.defensivePossessions;
  target.pointsFor += source.pointsFor;
  target.pointsAgainst += source.pointsAgainst;
}

export function lineupPossessions(
  totals: Pick<FullCourtLineupTotals, 'offensivePossessions' | 'defensivePossessions'>,
): number {
  return (totals.offensivePossessions + totals.defensivePossessions) / 2;
}

export function rawLineupNetRatingPer100(
  totals: Pick<
    FullCourtLineupTotals,
    'offensivePossessions' | 'defensivePossessions' | 'pointsFor' | 'pointsAgainst'
  >,
): number | null {
  if (totals.offensivePossessions === 0 || totals.defensivePossessions === 0) return null;
  return (
    (totals.pointsFor / totals.offensivePossessions -
      totals.pointsAgainst / totals.defensivePossessions) *
    100
  );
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

export function lineupFactKey(playerIds: readonly string[]): string {
  return [...playerIds].sort().join('|');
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
    homePlayerIds: [...homeUnit].sort(),
    awayPlayerIds: [...awayUnit].sort(),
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
    const add = (
      value: number | undefined,
      field: 'Fga' | 'Fta' | 'Turnovers' | 'Assists',
    ): void => {
      const amount = value ?? 0;
      if (amount === 0) return;
      if (home) pair[`home${field}`] += amount;
      else pair[`away${field}`] += amount;
    };
    add(delta.line[TAPE_FGA], 'Fga');
    add(delta.line[TAPE_FTA], 'Fta');
    add(delta.line[TAPE_TURNOVERS], 'Turnovers');
    add(delta.line[TAPE_ASSISTS], 'Assists');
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

import type {
  UniverseDevelopmentStats,
  UniversePlayerSeasonStats,
} from '@hoop-rush/data-contracts';
import { round1 } from './util.ts';

export interface UniverseDevelopmentImpactSnapshot {
  readonly index: number;
  readonly offense: number;
  readonly defense: number;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function ratio(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return round3(Math.max(0, Math.min(1, numerator / denominator)));
}

/**
 * Compact stat-line snapshot stored on a development entry when a season
 * closes, so career charts can show scoring, shooting, and impact trends
 * without retaining every raw box score from past seasons.
 */
export function buildUniverseDevelopmentStats(
  row: UniversePlayerSeasonStats | null | undefined,
  impact: UniverseDevelopmentImpactSnapshot | null = null,
): UniverseDevelopmentStats | null {
  if (row === undefined || row === null || row.gamesPlayed <= 0) return null;
  const games = row.gamesPlayed;
  const trueShootingDenominator = 2 * (row.fga + 0.44 * row.fta);
  const trueShootingPct =
    trueShootingDenominator > 0
      ? round3(Math.max(0, Math.min(2, row.points / trueShootingDenominator)))
      : null;
  return {
    gamesPlayed: games,
    starts: row.starts,
    minutesPerGame: round1(row.seconds / 60 / games),
    pointsPerGame: round1(row.points / games),
    reboundsPerGame: round1(row.rebounds / games),
    assistsPerGame: round1(row.assists / games),
    stealsPerGame: round1(row.steals / games),
    blocksPerGame: round1(row.blocks / games),
    turnoversPerGame: round1(row.turnovers / games),
    fgPct: ratio(row.fgm, row.fga),
    tpPct: ratio(row.tpm, row.tpa),
    ftPct: ratio(row.ftm, row.fta),
    trueShootingPct,
    impact: impact === null ? null : round1(impact.index),
    impactOffense: impact === null ? null : round1(impact.offense),
    impactDefense: impact === null ? null : round1(impact.defense),
  };
}

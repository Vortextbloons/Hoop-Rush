import type { UniverseDevelopmentStats, UniversePlayerSeasonStats } from '@hoop-rush/data-contracts';
import { trueShootingRate } from '../basketball/statistics/metrics.ts';
import { clamp, round1 } from './util.ts';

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
  const trueShooting = trueShootingRate(row.points, row.fga, row.fta);
  const trueShootingPct = trueShooting === null ? null : round3(Math.max(0, Math.min(2, trueShooting)));
  return {
    gamesPlayed: games,
    starts: row.starts,
    // Clamped to the schema maxima (universeDevelopmentStatsSchema): an
    // overtime-heavy short sample can otherwise average above 48 minutes
    // per game and fail validation when the entry is appended.
    minutesPerGame: clamp(round1(row.seconds / 60 / games), 0, 48),
    pointsPerGame: clamp(round1(row.points / games), 0, 80),
    reboundsPerGame: clamp(round1(row.rebounds / games), 0, 45),
    assistsPerGame: clamp(round1(row.assists / games), 0, 45),
    stealsPerGame: clamp(round1(row.steals / games), 0, 25),
    blocksPerGame: clamp(round1(row.blocks / games), 0, 25),
    turnoversPerGame: clamp(round1(row.turnovers / games), 0, 25),
    fgPct: ratio(row.fgm, row.fga),
    tpPct: ratio(row.tpm, row.tpa),
    ftPct: ratio(row.ftm, row.fta),
    trueShootingPct,
    impact: impact === null ? null : clamp(round1(impact.index), -25, 25),
    impactOffense: impact === null ? null : clamp(round1(impact.offense), -25, 25),
    impactDefense: impact === null ? null : clamp(round1(impact.defense), -25, 25),
  };
}

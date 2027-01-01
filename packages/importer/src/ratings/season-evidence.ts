import { z } from 'zod';
import { clamp } from '../json.ts';
import type { StatsRow } from './stats.ts';

const countFields = [
  'points',
  'rebounds',
  'offensiveRebounds',
  'defensiveRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
  'fgm',
  'fga',
  'tpm',
  'tpa',
  'ftm',
  'fta',
  'insideFgm',
  'insideFga',
  'closeFgm',
  'closeFga',
  'midFgm',
  'midFga',
  'offRebChances',
  'defRebChances',
  'trackedOffensiveRebounds',
  'trackedDefensiveRebounds',
  'passingMinutes',
  'drivesMinutes',
  'hustleMinutes',
  'hustleGamesPlayed',
  'defRimFga',
  'passes',
  'secondaryAssists',
  'potentialAssists',
  'drives',
  'contestedShots',
  'contestedShots2pt',
  'contestedShots3pt',
  'deflections',
  'screenAssists',
  'boxOuts',
  'distanceMiles',
] as const;

const zoneCount = z.number().int().nonnegative();
export const shotZoneSchema = z
  .object({ insideFgm: zoneCount, insideFga: zoneCount, closeFgm: zoneCount, closeFga: zoneCount, midFgm: zoneCount, midFga: zoneCount })
  .refine((row) => row.insideFgm <= row.insideFga && row.closeFgm <= row.closeFga && row.midFgm <= row.midFga);

export interface ShotZoneFields {
  insideFgm: number;
  insideFga: number;
  closeFgm: number;
  closeFga: number;
  midFgm: number;
  midFga: number;
}

const SHOT_ZONE_FIELD_NAMES = ['insideFgm', 'insideFga', 'closeFgm', 'closeFga', 'midFgm', 'midFga'] as const;

/**
 * The one shot-zone validity check shared by production derivation, the
 * attribute estimator, and model training. Zones may arrive nested under
 * `shotZones` or flattened by an upstream stage; either way they are only
 * usable when their makes/attempts reconcile with the player's recorded
 * totals. Invalid zones return undefined so callers fall back to FG2 priors
 * instead of silently reintroducing rejected evidence.
 */
export function validatedShotZoneFields(
  stats: StatsRow,
  totals?: { readonly fgm?: number | null; readonly fga?: number | null; readonly tpm?: number | null; readonly tpa?: number | null },
): ShotZoneFields | undefined {
  const nested = stats.shotZones as Record<string, unknown> | undefined;
  const source: Record<string, unknown> = nested !== undefined && typeof nested === 'object' && nested !== null ? nested : stats;
  const fields = {} as ShotZoneFields;
  for (const name of SHOT_ZONE_FIELD_NAMES) {
    const value = source[name];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
    fields[name] = value;
  }
  const fgm = totals?.fgm ?? (typeof stats.fgm === 'number' ? stats.fgm : null);
  const fga = totals?.fga ?? (typeof stats.fga === 'number' ? stats.fga : null);
  const tpm = totals?.tpm ?? (typeof stats.tpm === 'number' ? stats.tpm : 0);
  const tpa = totals?.tpa ?? (typeof stats.tpa === 'number' ? stats.tpa : 0);
  if (fgm !== null && fgm !== undefined && fga !== null && fga !== undefined) {
    const zoneMatches = (total: number, expected: number) => Math.abs(total - expected) <= Math.max(3, expected * 0.05);
    if (!zoneMatches(fields.insideFga + fields.closeFga + fields.midFga, fga - (tpa ?? 0))) return undefined;
    if (!zoneMatches(fields.insideFgm + fields.closeFgm + fields.midFgm, fgm - (tpm ?? 0))) return undefined;
  }
  return fields;
}

export const seasonStatsEvidenceSchema = z.looseObject({
  shotZones: shotZoneSchema.optional(),
  gamesPlayed: z.number().int().nonnegative().optional(),
  minutes: z.number().nonnegative().nullable().optional(),
  ...Object.fromEntries(countFields.map((key) => [key, z.number().nonnegative().nullable().optional()])),
  tsPct: z.number().min(0).max(1.5).nullable().optional(),
  efgPct: z.number().min(0).max(1.5).nullable().optional(),
  defFgPct: z.number().min(0).max(1).nullable().optional(),
  usageRate: z.number().min(0).max(100).nullable().optional(),
  possessionPace: z.number().min(70).max(150).nullable().optional(),
  leagueTrueShooting: z.number().min(0).max(1).nullable().optional(),
  leagueRimFgPct: z.number().min(0).max(1).nullable().optional(),
  avgSpeed: z.number().nonnegative().nullable().optional(),
  maxVerticalInches: z.number().nonnegative().nullable().optional(),
  wingspanInches: z.number().nonnegative().nullable().optional(),
  // NBA.com CatchShoot / PullUpShot tracking (null on seasons or endpoints
  // where the measures are unavailable).
  catchAndShootAtt: z.number().nonnegative().nullable().optional(),
  catchAndShootPct: z.number().min(0).max(1).nullable().optional(),
  pullUpAtt: z.number().nonnegative().nullable().optional(),
  pullUpPct: z.number().min(0).max(1).nullable().optional(),
  // Per-player shot-type aggregates from bulk shot archives (e.g.
  // Shufinskiy), merged at compute time when the file exists.
  cornerThreeAtt: z.number().nonnegative().nullable().optional(),
  cornerThreeMade: z.number().nonnegative().nullable().optional(),
  dunkAtt: z.number().nonnegative().nullable().optional(),
  dunkMade: z.number().nonnegative().nullable().optional(),
  drivingLayupAtt: z.number().nonnegative().nullable().optional(),
  drivingLayupMade: z.number().nonnegative().nullable().optional(),
});

export function observed(stats: StatsRow, key: string): number | null {
  const value = stats[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function possessionExposure(stats: StatsRow, eraPace = 100): number {
  return (Math.max(0, observed(stats, 'minutes') ?? 0) * (observed(stats, 'possessionPace') ?? eraPace)) / 48;
}

export function ratePer100(stats: StatsRow, key: string, eraPace = 100): number | null {
  const value = observed(stats, key);
  const exposure = fieldPossessionExposure(stats, key, eraPace);
  return value !== null && exposure > 0 ? (value * 100) / exposure : null;
}

export function stabilizedRate(stats: StatsRow, key: string, prior: number, eraPace = 100, priorPossessions = 150): number {
  const value = observed(stats, key);
  const exposure = fieldPossessionExposure(stats, key, eraPace);
  return value !== null && exposure > 0 ? (value * 100 + prior * priorPossessions) / (exposure + priorPossessions) : prior;
}

export function fieldPossessionExposure(stats: StatsRow, key: string, eraPace = 100): number {
  const sampleMinutes: Record<string, string> = {
    secondaryAssists: 'passingMinutes',
    potentialAssists: 'passingMinutes',
    passes: 'passingMinutes',
    drives: 'drivesMinutes',
    contestedShots: 'hustleMinutes',
    contestedShots2pt: 'hustleMinutes',
    contestedShots3pt: 'hustleMinutes',
    deflections: 'hustleMinutes',
    screenAssists: 'hustleMinutes',
    boxOuts: 'hustleMinutes',
  };
  const field = sampleMinutes[key];
  return field === undefined
    ? possessionExposure(stats, eraPace)
    : possessionExposure({ ...stats, minutes: observed(stats, field) }, eraPace);
}

export function shootingRate(stats: StatsRow, made: string, attempted: string, prior: number, priorAttempts: number): number | null {
  const makes = observed(stats, made);
  const attempts = observed(stats, attempted);
  if (makes === null || attempts === null || attempts <= 0) return null;
  return (Math.min(makes, attempts) + prior * priorAttempts) / (attempts + priorAttempts);
}

export function trueShooting(stats: StatsRow): number | null {
  const published = observed(stats, 'tsPct');
  if (published !== null && published >= 0 && published <= 1.5) return published;
  const points = observed(stats, 'points');
  const fga = observed(stats, 'fga');
  const fta = observed(stats, 'fta');
  if (points === null || fga === null || fta === null || fga + 0.44 * fta <= 0) return null;
  return clamp(points / (2 * (fga + 0.44 * fta)), 0, 1.5);
}

export function effectiveTrueShooting(stats: StatsRow, eraThreeRate = 0.39): number | null {
  const ts = trueShooting(stats);
  const league = observed(stats, 'leagueTrueShooting') ?? 0.52 + eraThreeRate * 0.15;
  return ts === null ? null : ts + clamp(0.565 - league, -0.07, 0.07);
}

export function usageFor(stats: StatsRow, eraPace = 100): number {
  const reported = observed(stats, 'usageRate');
  const shots = ratePer100(stats, 'fga', eraPace);
  const implied =
    shots === null ? null : shots + 0.44 * (ratePer100(stats, 'fta', eraPace) ?? 0) + (ratePer100(stats, 'turnovers', eraPace) ?? 0);
  return clamp(implied !== null && (reported === null || implied - reported > 8) ? implied : (reported ?? 18), 0, 45);
}

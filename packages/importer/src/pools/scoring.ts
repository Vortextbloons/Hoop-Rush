import { z } from 'zod';
import {
  overallForScore,
  playerSeasonStatsSchema,
  simulationAnchorsSchema,
  summaryRatingsSchema,
  type OverallScale,
  type PlayerSeasonStats,
  type RatingProfile,
  type SummaryRatings,
} from '@hoop-rush/data-contracts';
import { clamp, clampUnitInterval, safeFloat } from '../json.ts';
import {
  nullableFrom,
  numFrom,
  seasonStatsInputSchema,
  type RawAnchors,
  type RosterInput,
  type SeasonStatsInput,
  type StintInput,
} from './pool-shared.ts';

export type PoolStats = PlayerSeasonStats;
function sanitizeShootingFamily(
  made: number | null,
  attempted: number | null,
): { made: number | null; attempted: number | null } {
  if (made === 0 && attempted === 0) return { made, attempted };
  if (made !== null && (attempted === null || attempted <= 0 || made < 0 || made > attempted)) {
    return { made: null, attempted: null };
  }
  if (attempted !== null && attempted <= 0) {
    return { made: null, attempted: null };
  }
  return { made, attempted };
}
export function buildStats(seasonStats: unknown): PoolStats {
  const parsed = seasonStatsInputSchema.safeParse(seasonStats);
  const input: SeasonStatsInput = parsed.success ? parsed.data : {};
  const truncNullable = (value: unknown): number | null => {
    const n = nullableFrom(value);
    return n === null ? null : Math.trunc(n);
  };
  const fieldGoals = sanitizeShootingFamily(truncNullable(input.fgm), truncNullable(input.fga));
  const freeThrows = sanitizeShootingFamily(truncNullable(input.ftm), truncNullable(input.fta));
  const threes = sanitizeShootingFamily(truncNullable(input.tpm), truncNullable(input.tpa));
  const gamesPlayed = Math.trunc(numFrom(input.gamesPlayed));
  let minutes: number | null = truncNullable(input.minutes);
  const points = Math.trunc(numFrom(input.points));
  if (minutes !== null && minutes > 0 && points / minutes > 1.5) {
    minutes = null;
  }
  let offensiveRebounds = truncNullable(input.offensiveRebounds);
  let defensiveRebounds = truncNullable(input.defensiveRebounds);
  const rebounds = Math.trunc(numFrom(input.rebounds));
  if (
    offensiveRebounds !== null &&
    defensiveRebounds !== null &&
    offensiveRebounds + defensiveRebounds < 0.5 * rebounds
  ) {
    offensiveRebounds = null;
    defensiveRebounds = null;
  }
  const tsPct = fieldGoals.attempted === null ? null : clampUnitInterval(nullableFrom(input.tsPct));
  const efgPct =
    fieldGoals.attempted === null ? null : clampUnitInterval(nullableFrom(input.efgPct));
  const output = {
    gamesPlayed,
    minutes: minutes ?? 0,
    points,
    rebounds,
    offensiveRebounds,
    defensiveRebounds,
    assists: Math.trunc(numFrom(input.assists)),
    steals: truncNullable(input.steals),
    blocks: truncNullable(input.blocks),
    turnovers: truncNullable(input.turnovers),
    fieldGoalsMade: fieldGoals.made ?? 0,
    fieldGoalsAttempted: fieldGoals.attempted ?? 0,
    threesMade: threes.made,
    threesAttempted: threes.attempted,
    freeThrowsMade: freeThrows.made ?? 0,
    freeThrowsAttempted: freeThrows.attempted ?? 0,
    per: nullableFrom(input.per),
    boxPlusMinus: nullableFrom(input.boxPlusMinus),
    usageRate: nullableFrom(input.usageRate),
    tsPct,
    efgPct,
  };
  return playerSeasonStatsSchema.parse(output);
}
const ANCHOR_UNIT_FIELDS = [
  'fieldGoalPct',
  'threePointPct',
  'freeThrowPct',
  'threePointAttemptRate',
  'freeThrowAttemptRate',
] as const;
export function sanitizeAnchors<T extends RawAnchors>(anchors: T): T {
  const out = { ...anchors };
  for (const field of ANCHOR_UNIT_FIELDS) {
    const value = out[field];
    if (typeof value === 'number' && Number.isFinite(value)) {
      out[field] = clamp(value, 0, 1);
    }
  }
  simulationAnchorsSchema.partial().safeParse(out);
  return out;
}
export type SummaryRatingsRaw = Partial<
  Pick<SummaryRatings, 'overallRating' | 'offenseRating' | 'defenseRating'>
>;
const overallScoreProfileSchema = z.looseObject({
  rawOverallScore: z.unknown().optional(),
  canonicalOverall: z.unknown().optional(),
});
type OverallScoreInput = { ratingProfile?: unknown };
export function rawOverallScoreFor(
  player: OverallScoreInput,
  summary: SummaryRatingsRaw | undefined,
): number {
  const profileParsed = overallScoreProfileSchema.safeParse(player.ratingProfile);
  const profile = profileParsed.success ? profileParsed.data : undefined;
  const raw = profile?.rawOverallScore;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  const canonical = profile?.canonicalOverall;
  if (typeof canonical === 'number' && Number.isFinite(canonical)) {
    return canonical;
  }
  return safeFloat(summary?.overallRating);
}
export function selectionScore(peakScore: number): number {
  return Math.round(peakScore * 10000) / 10000;
}
export type Candidate = {
  season: string;
  player: RosterInput;
  stint: StintInput;
  stats: SeasonStatsInput;
};
export function candidateKey(candidate: Candidate): readonly number[] {
  const stint = candidate.stint;
  const summaryParsed = summaryRatingsSchema.safeParse(candidate.player.summaryRatings);
  const summary: SummaryRatingsRaw | undefined = summaryParsed.success
    ? summaryParsed.data
    : undefined;
  const seasonStart = parseInt(candidate.season.split('-')[0] ?? '', 10);
  const minutes = Math.trunc(numFrom(stint.minutes));
  const games = Math.trunc(numFrom(stint.gamesPlayed));
  return [
    selectionScore(rawOverallScoreFor(candidate.player, summary)),
    minutes,
    games,
    -seasonStart,
  ];
}
export function maxBy<T>(items: readonly T[], key: (item: T) => readonly number[]): T {
  const first = items[0];
  if (first === undefined) {
    throw new Error('maxBy: empty list');
  }
  let best: T = first;
  let bestKey = key(first);
  for (const item of items.slice(1)) {
    const itemKey = key(item);
    if (compareSelectionKeys(itemKey, bestKey) > 0) {
      best = item;
      bestKey = itemKey;
    }
  }
  return best;
}
export function compareSelectionKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i];
    const bv = b[i];
    if (av === undefined || bv === undefined) {
      return 0;
    }
    if (av > bv) return 1;
    if (av < bv) return -1;
  }
  return 0;
}
export type PoolOverallRow = {
  playerId: string;
  franchiseId: string;
  seasonKey: string;
  summaryRatings: SummaryRatings;
  ratingProfile?: {
    rawOverallScore?: number | null;
    canonicalOverall?: number;
    overallPercentile?: number;
    overallCohortVersion?: string;
    schemaVersion?: number;
    modelVersion?: string;
    overallDiagnostics?: RatingProfile['overallDiagnostics'];
  } | null;
  eraId?: string;
  minutes?: number | null;
};
export const MINUTES_FLOOR_SAMPLE = 1500;
export const MINUTES_FLOOR_OVERALL = 60;
export interface PoolOverallDiagnostics {
  totalRowCount: number;
  rowsWithoutRawOverall: number;
}
export { overallBandForPercentile } from '@hoop-rush/data-contracts';
function minutesOf(row: PoolOverallRow): number | null {
  if (typeof row.minutes === 'number' && Number.isFinite(row.minutes)) return row.minutes;
  const stats = (row as { stats?: { minutes?: unknown } }).stats;
  const minutes = stats?.minutes;
  return typeof minutes === 'number' && Number.isFinite(minutes) ? minutes : null;
}
export function minutesFloorOverall(overall: number, minutes: number | null): number {
  if (minutes === null || minutes < MINUTES_FLOOR_SAMPLE) return overall;
  return Math.max(MINUTES_FLOOR_OVERALL, overall);
}
function hasRawOverallScore(row: PoolOverallRow): boolean {
  const raw = row.ratingProfile?.rawOverallScore;
  return typeof raw === 'number' && Number.isFinite(raw);
}
export function normalizePoolOveralls(
  rows: PoolOverallRow[],
  scale?: OverallScale,
): PoolOverallDiagnostics {
  let rowsWithoutRawOverall = 0;
  for (const row of rows) {
    const profile = row.ratingProfile;
    if (!hasRawOverallScore(row)) rowsWithoutRawOverall += 1;
    const mapped =
      scale && profile && (profile.schemaVersion ?? 0) >= 3 && hasRawOverallScore(row)
        ? overallForScore(profile.rawOverallScore as number, scale)
        : null;
    row.summaryRatings.overallRating =
      mapped?.overall ??
      minutesFloorOverall(
        profile?.canonicalOverall ?? row.summaryRatings.overallRating,
        minutesOf(row),
      );
    if (mapped && profile && scale) {
      profile.canonicalOverall = row.summaryRatings.overallRating;
      profile.overallPercentile = mapped.percentile;
      profile.overallCohortVersion = scale.version;
    }
  }
  return { totalRowCount: rows.length, rowsWithoutRawOverall };
}

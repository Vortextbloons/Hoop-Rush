import { z } from 'zod';

export const RECONSTRUCTION_SEASONS = [
  '1979-80',
  '1980-81',
  '1981-82',
  '1982-83',
  '1983-84',
] as const;

export function seasonIndexFor(season: string): number {
  const index = RECONSTRUCTION_SEASONS.indexOf(season as (typeof RECONSTRUCTION_SEASONS)[number]);
  if (index === -1)
    return season < RECONSTRUCTION_SEASONS[0] ? 0 : RECONSTRUCTION_SEASONS.length - 1;
  return index;
}

export type PositionGroup = 'G' | 'F' | 'C';
export const positionGroupSchema = z.enum(['G', 'F', 'C']);

export const reconstructionRowSchema = z.object({
  playerExternalId: z.string(),
  season: z.string(),
  seasonIndex: z.number().int(),
  positionGroup: positionGroupSchema,
  heightInches: z.number().int().nullable(),
  weightLbs: z.number().int().nullable(),
  age: z.number().int().nullable(),
  minutes: z.number(),
  fgm: z.number().nullable(),
  fga: z.number().nullable(),
  tpm: z.number().nullable(),
  tpa: z.number().nullable(),
  ftm: z.number().nullable(),
  fta: z.number().nullable(),
  assists: z.number().nullable(),
  statsSource: z.string(),
});
export type ReconstructionRow = z.infer<typeof reconstructionRowSchema>;

export const RECONSTRUCTION_FEATURE_NAMES = [
  'ftRatio',
  'ftPctShrunk',
  'rel2pPct',
  'fgaPer36',
  'ftaPerFga',
  'astPer36',
  'isGuard',
  'isCenter',
  'heightInches',
  'weightLbs',
  'age',
  'seasonIndex',
] as const;

export interface RawFeatures {
  ftRatio: number;
  ftPctShrunk: number;
  rel2pPct: number;
  fgaPer36: number;
  ftaPerFga: number;
  astPer36: number;
  isGuard: number;
  isCenter: number;
  heightInches: number;
  weightLbs: number;
  age: number;
  seasonIndex: number;
  missHeight: number;
  missWeight: number;
}

export interface FeatureContext {
  ftPriors: Record<PositionGroup, number>;
  twoPctMeans: Record<PositionGroup, number>;
  missingDefaults: Record<
    PositionGroup,
    {
      heightInches: number;
      weightLbs: number;
      age: number;
    }
  >;
}

function ratio(numerator: number | null, denominator: number | null): number | null {
  if (numerator === null || denominator === null || denominator <= 0) return null;
  return numerator / denominator;
}

export function extractRawFeatures(row: ReconstructionRow, context: FeatureContext): RawFeatures {
  const { positionGroup: group } = row;
  const ftPrior = context.ftPriors[group];
  const twoPctMean = context.twoPctMeans[group];
  const defaults = context.missingDefaults[group];
  const ftRatio = ratio(row.ftm, row.fta) ?? 0;
  const ftPctShrunk =
    row.ftm !== null && row.fta !== null ? (row.ftm + ftPrior * 80) / (row.fta + 80) : ftPrior;
  const twoPct = ratio(
    row.fgm !== null && row.tpm !== null ? row.fgm - row.tpm : null,
    row.fga !== null && row.tpa !== null ? row.fga - row.tpa : null,
  );
  const rel2pPct = twoPct !== null ? twoPct - twoPctMean : 0;
  const fgaPer36 = row.minutes > 0 && row.fga !== null ? (row.fga / row.minutes) * 36 : 0;
  const ftaPerFga = ratio(row.fta, row.fga) ?? 0;
  const astPer36 = row.minutes > 0 && row.assists !== null ? (row.assists / row.minutes) * 36 : 0;
  const isGuard = group === 'G' ? 1 : 0;
  const isCenter = group === 'C' ? 1 : 0;
  const heightInches = row.heightInches ?? defaults.heightInches;
  const weightLbs = row.weightLbs ?? defaults.weightLbs;
  const age = row.age ?? defaults.age;
  const seasonIndex = row.seasonIndex / Math.max(1, RECONSTRUCTION_SEASONS.length - 1);
  const missHeight = row.heightInches === null ? 1 : 0;
  const missWeight = row.weightLbs === null ? 1 : 0;
  return {
    ftRatio,
    ftPctShrunk,
    rel2pPct,
    fgaPer36,
    ftaPerFga,
    astPer36,
    isGuard,
    isCenter,
    heightInches,
    weightLbs,
    age,
    seasonIndex,
    missHeight,
    missWeight,
  };
}

export function missingFeatureCount(raw: RawFeatures): number {
  return raw.missHeight + raw.missWeight;
}

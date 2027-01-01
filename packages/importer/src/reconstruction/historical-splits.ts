import {
  CORE_RATING_KEYS,
  EXTENDED_RATING_KEYS,
  type CoreRatingKey,
  type ExtendedRatingKey,
  type HistoricalSplitScenarioId,
  type HistoricalSplitsArtifact,
} from '@hoop-rush/data-contracts';
import { clamp } from '../json.ts';
import {
  effectiveTrueShooting,
  observed,
  possessionExposure,
  ratePer100,
  shootingRate,
  stabilizedRate,
  usageFor,
  validatedShotZoneFields,
} from '../ratings/season-evidence.ts';
import type { StatsRow } from '../ratings/stats.ts';

export type HistoricalSplitPositionGroup = 'G' | 'F' | 'C';

export interface HistoricalSplitFeatureContext {
  readonly position: string;
  readonly heightInches: number | null;
  readonly weightLbs?: number | null;
  readonly age?: number | null;
  readonly era: { readonly pace: number; readonly league3PARate: number; readonly league2pPct?: number };
}

/**
 * Era-neutral priors for rate features a given season never recorded. These
 * are the values a masked historical row falls back to, so training (which
 * masks modern rows the same way) and application see identical inputs.
 */
const GROUP_DEFAULTS: Readonly<
  Record<
    HistoricalSplitPositionGroup,
    {
      heightInches: number;
      weightLbs: number;
      assists: number;
      turnovers: number;
      steals: number;
      blocks: number;
      offensiveRebounds: number;
      defensiveRebounds: number;
    }
  >
> = {
  G: {
    heightInches: 76,
    weightLbs: 197,
    assists: 5,
    turnovers: 3,
    steals: 1.6,
    blocks: 0.5,
    offensiveRebounds: 1.2,
    defensiveRebounds: 4.2,
  },
  F: {
    heightInches: 79,
    weightLbs: 220,
    assists: 3.5,
    turnovers: 2.5,
    steals: 1.2,
    blocks: 1,
    offensiveRebounds: 1.8,
    defensiveRebounds: 6,
  },
  C: {
    heightInches: 82,
    weightLbs: 245,
    assists: 2.5,
    turnovers: 2.2,
    steals: 0.8,
    blocks: 2,
    offensiveRebounds: 2.9,
    defensiveRebounds: 7.5,
  },
};

export function historicalSplitPositionGroup(position: string): HistoricalSplitPositionGroup {
  return position === 'PG' || position === 'SG' ? 'G' : position === 'C' ? 'C' : 'F';
}

export const HISTORICAL_SPLIT_FEATURES = [
  'isGuard',
  'isCenter',
  'heightInches',
  'weightLbs',
  'age',
  'pace',
  'league3PARate',
  'usageRate',
  'ptsPer100',
  'astPer100',
  'tovPer100',
  'stlPer100',
  'blkPer100',
  'orebPer100',
  'drebPer100',
  'foulPer100',
  'fgaPer100',
  'threeRate',
  'ftaPerFga',
  'ftPct',
  'fg2Rel',
  'tsRel',
  'hasSteals',
  'hasBlocks',
  'hasTurnovers',
  'hasThree',
  'hasRebSplit',
  'allDefense',
  ...CORE_RATING_KEYS.map((key) => `core_${key}`),
] as const;
export type HistoricalSplitFeatureName = (typeof HISTORICAL_SPLIT_FEATURES)[number];

/**
 * Features available in every era: traditional box score (with whatever
 * fields that season actually recorded), physical profile, era context, and
 * the player's own core ratings. Tracking-only fields are deliberately
 * excluded — the model must work from what a 1965 box score contained.
 * Missing rate fields fall back to position priors and are flagged, so the
 * trainer's masked modern rows and a real historical row look identical.
 */
export function extractHistoricalSplitFeatures(
  stats: StatsRow,
  coreRatings: Readonly<Record<CoreRatingKey, number>>,
  context: HistoricalSplitFeatureContext,
): Record<string, number> {
  const group = historicalSplitPositionGroup(context.position);
  const defaults = GROUP_DEFAULTS[group];
  const pace = context.era.pace;
  const rate = (key: string, prior: number, priorExposure = 150) => stabilizedRate(stats, key, prior, pace, priorExposure);
  const has = (key: string) => observed(stats, key) !== null;
  const hasRebSplit = has('offensiveRebounds') && has('defensiveRebounds');
  const rebPer100 = ratePer100(stats, 'rebounds', pace);
  const orebPer100 = hasRebSplit
    ? rate('offensiveRebounds', defaults.offensiveRebounds, 1000)
    : rebPer100 !== null
      ? rebPer100 * 0.25
      : defaults.offensiveRebounds;
  const drebPer100 = hasRebSplit
    ? rate('defensiveRebounds', defaults.defensiveRebounds, 1000)
    : rebPer100 !== null
      ? rebPer100 * 0.75
      : defaults.defensiveRebounds;
  const fga = observed(stats, 'fga');
  const tpa = observed(stats, 'tpa');
  const threeRate = fga !== null && tpa !== null && fga > 0 ? tpa / fga : clamp(context.era.league3PARate, 0, 0.45);
  const fta = observed(stats, 'fta');
  const ftPct = shootingRate(stats, 'ftm', 'fta', 0.76, 35) ?? 0.76;
  const fgm = observed(stats, 'fgm');
  const tpm = observed(stats, 'tpm');
  const fg2Prior = context.era.league2pPct ?? clamp(0.46 + (100 - pace) * 0.0015 + context.era.league3PARate * 0.16, 0.42, 0.54);
  const fg2 = fgm !== null && fga !== null && tpm !== null && tpa !== null && fga - tpa > 0 ? (fgm - tpm) / (fga - tpa) : fg2Prior;
  const exposure = possessionExposure(stats, pace);
  const features: Record<string, number> = {
    isGuard: group === 'G' ? 1 : 0,
    isCenter: group === 'C' ? 1 : 0,
    heightInches: context.heightInches ?? defaults.heightInches,
    weightLbs: context.weightLbs ?? defaults.weightLbs,
    age: context.age ?? 26,
    pace,
    league3PARate: context.era.league3PARate,
    usageRate: usageFor(stats, pace),
    ptsPer100: exposure > 0 ? ((observed(stats, 'points') ?? 0) / exposure) * 100 : 15,
    astPer100: rate('assists', defaults.assists),
    tovPer100: rate('turnovers', defaults.turnovers),
    stlPer100: rate('steals', defaults.steals, 1000),
    blkPer100: rate('blocks', defaults.blocks, 1000),
    orebPer100,
    drebPer100,
    foulPer100: rate('fouls', 3.8, 1000),
    fgaPer100: rate('fga', 18),
    threeRate,
    ftaPerFga: fga !== null && fta !== null && fga > 0 ? fta / fga : 0.15,
    ftPct,
    fg2Rel: clamp(fg2 - fg2Prior, -0.25, 0.25),
    tsRel: clamp((effectiveTrueShooting(stats, context.era.league3PARate) ?? 0.565) - 0.565, -0.2, 0.2),
    hasSteals: has('steals') ? 1 : 0,
    hasBlocks: has('blocks') ? 1 : 0,
    hasTurnovers: has('turnovers') ? 1 : 0,
    hasThree: has('tpa') ? 1 : 0,
    hasRebSplit: hasRebSplit ? 1 : 0,
    allDefense: (() => {
      const honors = Array.isArray(stats.honors) ? (stats.honors as string[]) : [];
      return honors.includes('DEF1') ? 1 : honors.includes('DEF2') ? 0.65 : 0;
    })(),
  };
  for (const key of CORE_RATING_KEYS) features[`core_${key}`] = coreRatings[key] ?? 0;
  return features;
}

export interface HistoricalSplitPrediction {
  /** Predicted delta from the source core rating, already clamped. */
  readonly delta: number;
  /** Artifact-level shrink weight (0..1) before runtime sample adjustment. */
  readonly weight: number;
  readonly enabled: boolean;
}

/** Winsorize standardized features so one extreme historical line cannot dominate a prediction. */
export function clipHistoricalSplitZ(z: number): number {
  return clamp(z, -3, 3);
}

/** Shrink weight when any feature is far outside the training distribution (e.g. 1960s rebound extremes). */
export function historicalSplitOodFactor(maxAbsZ: number): number {
  return maxAbsZ <= 4 ? 1 : clamp(4 / maxAbsZ, 0.4, 1);
}

/**
 * Which evidence scenario a season belongs to, from the year each stat
 * family began being recorded (see FIELD_AVAILABILITY in config):
 * rebound splits/steals/blocks from 1973-74, turnovers from 1977-78, the
 * three-point line from 1979-80, shot-location zones from 1996-97.
 * Tracking-era seasons use the shot-zone scenario for splits that have no
 * tracking evidence of their own.
 */
/**
 * Scenario from what this record actually contains, downgrading by the
 * first missing evidence family. This is the runtime selector: a modern
 * player-season missing shot zones routes to the 1980-1996 model, a
 * truncated import without defensive stats routes to pre-1974, and a
 * masked training row lands exactly on its mask's scenario.
 */
export function historicalSplitScenarioForStats(stats: StatsRow): HistoricalSplitScenarioId {
  if (observed(stats, 'steals') === null && observed(stats, 'blocks') === null) return 'pre-1974';
  if (observed(stats, 'turnovers') === null) return '1974-1977';
  if (observed(stats, 'tpa') === null) return '1978-1979';
  if (validatedShotZoneFields(stats) === undefined) return '1980-1996';
  return '1997-2013';
}

export function historicalSplitScenarioForSeason(season: string | null | undefined): HistoricalSplitScenarioId {
  if (season === null || season === undefined || season === '') return '1997-2013';
  if (season < '1973-74') return 'pre-1974';
  if (season < '1977-78') return '1974-1977';
  if (season < '1979-80') return '1978-1979';
  if (season < '1996-97') return '1980-1996';
  return '1997-2013';
}

export function predictHistoricalSplits(
  artifact: HistoricalSplitsArtifact,
  features: Readonly<Record<string, number>>,
  scenarioId: HistoricalSplitScenarioId,
): Partial<Record<ExtendedRatingKey, HistoricalSplitPrediction>> {
  const predictions: Partial<Record<ExtendedRatingKey, HistoricalSplitPrediction>> = {};
  for (const key of EXTENDED_RATING_KEYS) {
    const target = artifact.targets[key]?.scenarios[scenarioId];
    if (target === undefined || !target.enabled) continue;
    let delta = target.intercept;
    let maxAbsZ = 0;
    for (const name of artifact.featureNames) {
      const coefficient = target.coefficients[name] ?? 0;
      if (coefficient === 0) continue;
      const norm = artifact.normalization[name];
      const raw = features[name] ?? norm?.mean ?? 0;
      const z = norm === undefined ? raw : (raw - norm.mean) / norm.std;
      maxAbsZ = Math.max(maxAbsZ, Math.abs(z));
      delta += coefficient * clipHistoricalSplitZ(z);
    }
    predictions[key] = {
      delta: clamp(delta, -target.maxDelta, target.maxDelta),
      weight: target.confidenceWeight * historicalSplitOodFactor(maxAbsZ),
      enabled: true,
    };
  }
  return predictions;
}

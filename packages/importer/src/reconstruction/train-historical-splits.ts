import {
  CORE_RATING_KEYS,
  EXTENDED_RATING_KEYS,
  EXTENDED_RATING_SOURCE,
  HISTORICAL_SPLIT_SCENARIOS,
  HISTORICAL_SPLITS_VERSION,
  type CoreRatingKey,
  type ExtendedRatingKey,
  type HistoricalSplitScenarioId,
  type HistoricalSplitsArtifact,
} from '@hoop-rush/data-contracts';
import { clamp } from '../json.ts';
import { estimateAttributes } from '../ratings/statistical-attributes.ts';
import { positionGroup, type DerivationInput } from '../ratings/v2.ts';
import { observed } from '../ratings/season-evidence.ts';
import type { StatsRow } from '../ratings/stats.ts';
import { loadThreePointReconstructionArtifact } from './artifact.ts';
import { fnv1a32 } from './math.ts';
import { predictReconstructedProfile } from './predict.ts';
import { HISTORICAL_SPLIT_FEATURES, extractHistoricalSplitFeatures } from './historical-splits.ts';
import { seasonIndexFor, type ReconstructionRow } from './rows.ts';

export { HISTORICAL_SPLIT_SCENARIOS };

/** Applied shrink used in the shipped artifact; runtime may lower it further per player. */
export const HISTORICAL_SPLIT_VALIDATION_WEIGHT = 0.7;
/** Required holdout improvement over the stronger incumbent baseline, per scenario. */
export const HISTORICAL_SPLIT_GATE_IMPROVEMENT = 0.1;
/** Absolute MAE ceiling: beating a poor baseline is not enough to ship a prediction. */
export const HISTORICAL_SPLIT_ABSOLUTE_MAE_CAP = 10;
const MIN_TEST_SAMPLES = 150;
const MIN_TRAIN_SAMPLES = 150;
const MAX_DELTA = 16;

const TRACKING_FIELDS = [
  'deflections',
  'contestedShots',
  'contestedShots2pt',
  'contestedShots3pt',
  'drives',
  'potentialAssists',
  'secondaryAssists',
  'passes',
  'passingMinutes',
  'drivesMinutes',
  'hustleMinutes',
  'hustleGamesPlayed',
  'defFgPct',
  'defRimFga',
  'offRebChances',
  'defRebChances',
  'trackedOffensiveRebounds',
  'trackedDefensiveRebounds',
  'rebChances',
  'contestedReb',
  'avgSpeed',
  'distanceMiles',
  'screenAssists',
  'boxOuts',
  'shotZones',
  'insideFgm',
  'insideFga',
  'closeFgm',
  'closeFga',
  'midFgm',
  'midFga',
  'catchAndShootAtt',
  'catchAndShootPct',
  'pullUpAtt',
  'pullUpPct',
  'cornerThreeAtt',
  'cornerThreeMade',
  'dunkAtt',
  'dunkMade',
  'drivingLayupAtt',
  'drivingLayupMade',
  'maxVerticalInches',
  'leagueRimFgPct',
  'contested3Pct',
] as const;

const ZONE_FIELDS: readonly string[] = ['shotZones', 'insideFgm', 'insideFga', 'closeFgm', 'closeFga', 'midFgm', 'midFga'];

/** Fields each scenario never recorded; deleted before featurizing/estimating. */
const MASK_DELETIONS: Readonly<Record<HistoricalSplitScenarioId, readonly string[]>> = {
  'pre-1974': [
    ...TRACKING_FIELDS,
    'steals',
    'blocks',
    'turnovers',
    'offensiveRebounds',
    'defensiveRebounds',
    'tpm',
    'tpa',
    'usageRate',
    'per',
    'boxPlusMinus',
  ],
  '1974-1977': [...TRACKING_FIELDS, 'turnovers', 'tpm', 'tpa', 'usageRate'],
  '1978-1979': [...TRACKING_FIELDS, 'tpm', 'tpa'],
  '1980-1996': [...TRACKING_FIELDS],
  '1997-2013': TRACKING_FIELDS.filter((field) => !ZONE_FIELDS.includes(field)),
};

export function maskHistoricalStats(stats: StatsRow, scenario: HistoricalSplitScenarioId): StatsRow {
  const masked: StatsRow = { ...stats };
  for (const key of MASK_DELETIONS[scenario]) delete masked[key];
  return masked;
}

/**
 * Targets the model may learn from. Shot selection is excluded: its
 * "derived" label comes from the incumbent heuristic itself (offensive IQ
 * plus a true-shooting adjustment), so training on it would only teach the
 * model to reproduce our own formula. Screen navigation likewise has no
 * evidence-grade target and is excluded by the derived-kind requirement.
 */
const INELIGIBLE_TARGET_KEYS: ReadonlySet<ExtendedRatingKey> = new Set(['shotSelection']);

export interface HistoricalSplitsTrainingRow {
  readonly playerId: string;
  readonly season: string;
  readonly position: string;
  readonly heightInches: number | null;
  readonly weightLbs?: number | null;
  readonly age?: number | null;
  readonly era: DerivationInput['era'];
  readonly stats: StatsRow;
}

export interface HistoricalSplitsTrainOptions {
  /** Test rows are fold players in seasons >= this label (lexicographic). */
  readonly holdoutFromSeason: string;
  /** Player-disjoint fold: fnv1a(playerId) % modulus === fold is held out. */
  readonly holdoutFoldModulus?: number;
  readonly holdoutFold?: number;
  readonly lambda?: number;
}

export interface HistoricalSplitsTargetReport {
  readonly key: ExtendedRatingKey;
  readonly scenario: HistoricalSplitScenarioId;
  readonly enabled: boolean;
  readonly maeModel: number;
  readonly maeCopyCore: number;
  readonly maeIncumbent: number;
  readonly bias: number;
  readonly count: number;
  readonly trainCount: number;
}

interface TrainingSample {
  readonly features: readonly number[];
  readonly delta: number;
  readonly season: string;
}

function coreValuesOf(estimates: Record<string, { value: number }>): Record<CoreRatingKey, number> {
  const values = {} as Record<CoreRatingKey, number>;
  for (const key of CORE_RATING_KEYS) values[key] = estimates[key]?.value ?? 0;
  return values;
}

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const aug = matrix.map((row, i) => [...row, rhs[i] ?? 0]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(aug[row]?.[col] ?? 0) > Math.abs(aug[pivot]?.[col] ?? 0)) pivot = row;
    }
    if (pivot !== col) {
      const swap = aug[col];
      aug[col] = aug[pivot] as number[];
      aug[pivot] = swap as number[];
    }
    const pivotValue = aug[col]?.[col] ?? 0;
    if (Math.abs(pivotValue) < 1e-12) continue;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = (aug[row]?.[col] ?? 0) / pivotValue;
      if (factor === 0) continue;
      for (let k = col; k <= n; k += 1) {
        const rowCells = aug[row] as number[];
        const pivotCells = aug[col] as number[];
        rowCells[k] = (rowCells[k] ?? 0) - factor * (pivotCells[k] ?? 0);
      }
    }
  }
  return aug.map((row, i) => {
    const diag = row[i] ?? 0;
    return Math.abs(diag) < 1e-12 ? 0 : (row[n] ?? 0) / diag;
  });
}

function fitRidge(samples: readonly TrainingSample[], means: readonly number[], stds: readonly number[], lambda: number) {
  const dim = HISTORICAL_SPLIT_FEATURES.length + 1;
  const xtx: number[][] = Array.from({ length: dim }, () => Array<number>(dim).fill(0));
  const xty: number[] = Array<number>(dim).fill(0);
  for (const sample of samples) {
    const x = [1, ...sample.features.map((value, i) => (value - (means[i] ?? 0)) / (stds[i] ?? 1))];
    for (let a = 0; a < dim; a += 1) {
      xty[a] = (xty[a] ?? 0) + (x[a] ?? 0) * sample.delta;
      for (let b = 0; b < dim; b += 1) {
        const row = xtx[a] as number[];
        row[b] = (row[b] ?? 0) + (x[a] ?? 0) * (x[b] ?? 0);
      }
    }
  }
  for (let i = 1; i < dim; i += 1) {
    const row = xtx[i] as number[];
    row[i] = (row[i] ?? 0) + lambda;
  }
  const beta = solveLinearSystem(xtx, xty);
  return { intercept: beta[0] ?? 0, coefficients: beta.slice(1) };
}

export function trainHistoricalSplits(
  rows: readonly HistoricalSplitsTrainingRow[],
  options: HistoricalSplitsTrainOptions,
): { artifact: HistoricalSplitsArtifact; report: HistoricalSplitsTargetReport[] } {
  const lambda = options.lambda ?? 40;
  const foldModulus = options.holdoutFoldModulus ?? 5;
  const holdoutFold = options.holdoutFold ?? 0;
  const isTestPlayer = (playerId: string) => fnv1a32(playerId) % foldModulus === holdoutFold;

  let reconstructionArtifact: ReturnType<typeof loadThreePointReconstructionArtifact> | null = null;
  try {
    reconstructionArtifact = loadThreePointReconstructionArtifact();
  } catch {
    reconstructionArtifact = null;
  }
  const reconstructedForMasked = (row: HistoricalSplitsTrainingRow, maskedStats: StatsRow) => {
    if (reconstructionArtifact === null || observed(maskedStats, 'tpa') !== null) return undefined;
    const reconstructionRow: ReconstructionRow = {
      playerExternalId: 'unknown',
      season: row.season,
      seasonIndex: seasonIndexFor(row.season),
      positionGroup: positionGroup(row.position),
      heightInches: row.heightInches,
      weightLbs: row.weightLbs ?? null,
      age: row.age ?? null,
      minutes: observed(maskedStats, 'minutes') ?? 0,
      fgm: observed(maskedStats, 'fgm'),
      fga: observed(maskedStats, 'fga'),
      tpm: observed(maskedStats, 'tpm'),
      tpa: observed(maskedStats, 'tpa'),
      ftm: observed(maskedStats, 'ftm'),
      fta: observed(maskedStats, 'fta'),
      assists: observed(maskedStats, 'assists'),
      statsSource: 'derivation',
    };
    return predictReconstructedProfile(reconstructionArtifact, reconstructionRow).profile;
  };

  const baseInputOf = (row: HistoricalSplitsTrainingRow, stats: StatsRow): DerivationInput => ({
    season: row.season,
    position: row.position,
    heightInches: row.heightInches,
    weightLbs: row.weightLbs ?? null,
    age: row.age ?? null,
    stats,
    era: row.era,
  });

  // Fit phase: per (key, scenario) ridge on train-fold players only.
  const samplesByKeyScenario = new Map<string, TrainingSample[]>();
  const trainFeatureVectors: number[][] = [];
  const trainSeasons = new Set<string>();
  const holdoutSeasons = new Set<string>();
  const testRows: HistoricalSplitsTrainingRow[] = [];

  for (const row of rows) {
    const heldOutPlayer = isTestPlayer(row.playerId);
    // Temporal separation: holdout seasons never train, for any player.
    // Player separation: fold players never train, in any season. Test
    // rows are the intersection (unseen players in unseen seasons).
    if (row.season >= options.holdoutFromSeason) {
      if (heldOutPlayer) {
        holdoutSeasons.add(row.season);
        testRows.push(row);
      }
      continue;
    }
    if (heldOutPlayer) continue;
    trainSeasons.add(row.season);
    const fullEstimates = estimateAttributes(baseInputOf(row, row.stats), undefined, null);
    for (const scenario of HISTORICAL_SPLIT_SCENARIOS) {
      const maskedStats = maskHistoricalStats(row.stats, scenario);
      const maskedEstimates = estimateAttributes(baseInputOf(row, maskedStats), reconstructedForMasked(row, maskedStats), null);
      const maskedCore = coreValuesOf(maskedEstimates);
      const featureRecord = extractHistoricalSplitFeatures(maskedStats, maskedCore, {
        position: row.position,
        heightInches: row.heightInches,
        weightLbs: row.weightLbs ?? null,
        age: row.age ?? null,
        era: row.era,
      });
      const features = HISTORICAL_SPLIT_FEATURES.map((name) => featureRecord[name] ?? 0);
      trainFeatureVectors.push(features);
      for (const key of EXTENDED_RATING_KEYS) {
        if (INELIGIBLE_TARGET_KEYS.has(key)) continue;
        const target = fullEstimates[key];
        if (target === undefined || target.kind !== 'derived') continue;
        const source = EXTENDED_RATING_SOURCE[key];
        const sample: TrainingSample = { features, delta: target.value - maskedCore[source], season: row.season };
        const mapKey = `${key}|${scenario}`;
        const list = samplesByKeyScenario.get(mapKey) ?? [];
        list.push(sample);
        samplesByKeyScenario.set(mapKey, list);
      }
    }
  }

  const featureCount = HISTORICAL_SPLIT_FEATURES.length;
  const means: number[] = Array<number>(featureCount).fill(0);
  const stds: number[] = Array<number>(featureCount).fill(1);
  for (let i = 0; i < featureCount; i += 1) {
    if (trainFeatureVectors.length === 0) break;
    const mean = trainFeatureVectors.reduce((sum, vector) => sum + (vector[i] ?? 0), 0) / trainFeatureVectors.length;
    const variance = trainFeatureVectors.reduce((sum, vector) => sum + ((vector[i] ?? 0) - mean) ** 2, 0) / trainFeatureVectors.length;
    means[i] = mean;
    stds[i] = Math.sqrt(variance) > 1e-9 ? Math.sqrt(variance) : 1;
  }
  const normalization = Object.fromEntries(HISTORICAL_SPLIT_FEATURES.map((name, i) => [name, { mean: means[i] ?? 0, std: stds[i] ?? 1 }]));

  // Candidate artifact with every eligible scenario provisionally enabled;
  // the replay below decides what actually ships.
  const candidateTargets: HistoricalSplitsArtifact['targets'] = {} as HistoricalSplitsArtifact['targets'];
  const maxDeltaByKeyScenario = new Map<string, number>();
  for (const key of EXTENDED_RATING_KEYS) {
    const scenarios = {} as HistoricalSplitsArtifact['targets'][ExtendedRatingKey]['scenarios'];
    for (const scenario of HISTORICAL_SPLIT_SCENARIOS) {
      const train = samplesByKeyScenario.get(`${key}|${scenario}`) ?? [];
      const fit = train.length > 0 ? fitRidge(train, means, stds, lambda) : { intercept: 0, coefficients: [] as number[] };
      const absDeltas = train.map((sample) => Math.abs(sample.delta)).sort((a, b) => a - b);
      const p95Delta = absDeltas.length > 0 ? (absDeltas[Math.floor(0.95 * (absDeltas.length - 1))] ?? MAX_DELTA) : MAX_DELTA;
      const maxDelta = clamp(p95Delta * 1.25, 5, MAX_DELTA);
      maxDeltaByKeyScenario.set(`${key}|${scenario}`, maxDelta);
      scenarios[scenario] = {
        intercept: fit.intercept,
        coefficients: Object.fromEntries(HISTORICAL_SPLIT_FEATURES.map((name, i) => [name, fit.coefficients[i] ?? 0])),
        enabled: !INELIGIBLE_TARGET_KEYS.has(key) && train.length >= MIN_TRAIN_SAMPLES,
        confidenceWeight: HISTORICAL_SPLIT_VALIDATION_WEIGHT,
        maxDelta,
      };
    }
    candidateTargets[key] = { sourceCore: EXTENDED_RATING_SOURCE[key], scenarios };
  }
  const candidateArtifact: HistoricalSplitsArtifact = {
    artifactVersion: HISTORICAL_SPLITS_VERSION,
    schemaVersion: 1,
    fitCohort: {
      seasons: [...trainSeasons].sort(),
      holdoutSeasons: [...holdoutSeasons].sort(),
      holdoutFold: {
        modulus: foldModulus,
        fold: holdoutFold,
        description: 'held-out players by fnv1a(playerId) fold, seasons >= holdoutFromSeason',
      },
      maskScenarios: [...HISTORICAL_SPLIT_SCENARIOS],
      description: 'Per-scenario ridge models validated by replaying masked holdout rows through the production estimator.',
    },
    featureNames: [...HISTORICAL_SPLIT_FEATURES],
    normalization,
    regularization: { lambda },
    targets: candidateTargets,
    generatedBy: 'train-historical-splits (offline ridge, era-masked, estimator-replayed validation)',
  };

  // Replay validation: production inference (all shrink/clamp rules) vs
  // incumbent and copy-core baselines, separately per scenario.
  interface ReplayAccumulator {
    maeModel: number;
    maeCopyCore: number;
    maeIncumbent: number;
    bias: number;
    count: number;
  }
  const replayByKeyScenario = new Map<string, ReplayAccumulator>();
  for (const row of testRows) {
    const fullEstimates = estimateAttributes(baseInputOf(row, row.stats), undefined, null);
    for (const scenario of HISTORICAL_SPLIT_SCENARIOS) {
      const maskedStats = maskHistoricalStats(row.stats, scenario);
      const maskedInput = baseInputOf(row, maskedStats);
      const profile = reconstructedForMasked(row, maskedStats);
      const incumbentEstimates = estimateAttributes(maskedInput, profile, null);
      // Explicit scenario: the masked row still carries its modern season
      // label, so production's evidence-based selection must be overridden
      // to the scenario being validated.
      const modelEstimates = estimateAttributes(maskedInput, profile, candidateArtifact, scenario);
      for (const key of EXTENDED_RATING_KEYS) {
        if (INELIGIBLE_TARGET_KEYS.has(key)) continue;
        const target = fullEstimates[key];
        if (target === undefined || target.kind !== 'derived') continue;
        // Score only genuine model predictions: when tracking evidence
        // survived the mask, the estimator reproduces the target through
        // the evidence path and a "perfect" score proves nothing.
        if (modelEstimates[key]?.kind !== 'reconstructed') continue;
        const source = EXTENDED_RATING_SOURCE[key];
        const mapKey = `${key}|${scenario}`;
        const acc = replayByKeyScenario.get(mapKey) ?? { maeModel: 0, maeCopyCore: 0, maeIncumbent: 0, bias: 0, count: 0 };
        const modelPred = modelEstimates[key]?.value ?? incumbentEstimates[key]?.value ?? 0;
        acc.maeModel += Math.abs(modelPred - target.value);
        acc.maeCopyCore += Math.abs((incumbentEstimates[source]?.value ?? 0) - target.value);
        acc.maeIncumbent += Math.abs((incumbentEstimates[key]?.value ?? 0) - target.value);
        acc.bias += modelPred - target.value;
        acc.count += 1;
        replayByKeyScenario.set(mapKey, acc);
      }
    }
  }

  const targets: HistoricalSplitsArtifact['targets'] = {} as HistoricalSplitsArtifact['targets'];
  const report: HistoricalSplitsTargetReport[] = [];
  for (const key of EXTENDED_RATING_KEYS) {
    const scenarios = {} as HistoricalSplitsArtifact['targets'][ExtendedRatingKey]['scenarios'];
    for (const scenario of HISTORICAL_SPLIT_SCENARIOS) {
      const candidate = candidateTargets[key]?.scenarios[
        scenario
      ] as HistoricalSplitsArtifact['targets'][ExtendedRatingKey]['scenarios'][HistoricalSplitScenarioId];
      const acc = replayByKeyScenario.get(`${key}|${scenario}`);
      const trainCount = (samplesByKeyScenario.get(`${key}|${scenario}`) ?? []).length;
      const count = acc?.count ?? 0;
      const maeModel = count > 0 ? (acc?.maeModel ?? 0) / count : 0;
      const maeCopyCore = count > 0 ? (acc?.maeCopyCore ?? 0) / count : 0;
      const maeIncumbent = count > 0 ? (acc?.maeIncumbent ?? 0) / count : 0;
      const bias = count > 0 ? (acc?.bias ?? 0) / count : 0;
      const strongerBaseline = Math.min(maeCopyCore, maeIncumbent);
      const enabled =
        candidate.enabled &&
        count >= MIN_TEST_SAMPLES &&
        trainCount >= MIN_TRAIN_SAMPLES &&
        strongerBaseline > 0 &&
        maeModel <= (1 - HISTORICAL_SPLIT_GATE_IMPROVEMENT) * strongerBaseline &&
        maeModel <= HISTORICAL_SPLIT_ABSOLUTE_MAE_CAP;
      scenarios[scenario] = {
        intercept: candidate.intercept,
        coefficients: candidate.coefficients,
        enabled,
        confidenceWeight: enabled ? HISTORICAL_SPLIT_VALIDATION_WEIGHT : 0,
        maxDelta: maxDeltaByKeyScenario.get(`${key}|${scenario}`) ?? MAX_DELTA,
        holdout: {
          maeModel,
          maeCopyCore,
          maeIncumbent,
          bias,
          count,
          trainCount,
          gateImprovement: HISTORICAL_SPLIT_GATE_IMPROVEMENT,
          absoluteMaeCap: HISTORICAL_SPLIT_ABSOLUTE_MAE_CAP,
        },
      };
      report.push({ key, scenario, enabled, maeModel, maeCopyCore, maeIncumbent, bias, count, trainCount });
    }
    targets[key] = { sourceCore: EXTENDED_RATING_SOURCE[key], scenarios };
  }

  const artifact: HistoricalSplitsArtifact = {
    ...candidateArtifact,
    fitCohort: {
      ...candidateArtifact.fitCohort,
      description:
        'Per-scenario ridge models (pre-1974, 1974-1977, 1978-1979, 1980-1996, 1997-2013 evidence masks) predicting each extended split as a confidence-shrunk delta from its source core. Validated by replaying player-disjoint masked holdout rows through the production estimator; a scenario ships only when it beats copy-core and incumbent formulas by >=10% and MAE <= 10. Shot selection is ineligible (its target is the incumbent heuristic itself).',
    },
    targets,
  };
  return { artifact, report };
}

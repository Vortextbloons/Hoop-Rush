import { z } from 'zod';
import { HISTORICAL_SPLITS_VERSION } from './versions.ts';
import { CORE_RATING_KEYS, EXTENDED_RATING_KEYS } from './simulation.ts';

/**
 * Offline-trained reconstruction models for extended rating splits, one per
 * historical evidence scenario. For each extended split and scenario the
 * model predicts a *delta from its source core rating* using only features
 * that scenario actually recorded. Training masks modern tracking seasons
 * to each scenario's information set; validation replays masked holdout
 * rows through the production estimator (player-disjoint seasons) and a
 * scenario ships only when it beats both the copy-core and incumbent
 * baselines by the recorded relative gate *and* an absolute MAE cap.
 * Application is confidence-weighted with sample/evidence shrink:
 * `final = core + clamp(predictedDelta) * weight`, so thin evidence pulls
 * a split back toward its core instead of inventing an extreme difference.
 */
export const HISTORICAL_SPLIT_SCENARIOS = ['pre-1974', '1974-1977', '1978-1979', '1980-1996', '1997-2013'] as const;
export type HistoricalSplitScenarioId = (typeof HISTORICAL_SPLIT_SCENARIOS)[number];

export const historicalSplitsFeatureNormalizationSchema = z.record(
  z.string().min(1).max(64),
  z.object({ mean: z.number(), std: z.number().positive() }),
);

export const historicalSplitsScenarioHoldoutSchema = z.object({
  maeModel: z.number().nonnegative(),
  maeCopyCore: z.number().nonnegative(),
  maeIncumbent: z.number().nonnegative(),
  bias: z.number(),
  count: z.number().int().nonnegative(),
  trainCount: z.number().int().nonnegative(),
  gateImprovement: z.number().min(0).max(1),
  absoluteMaeCap: z.number().positive(),
});

export const historicalSplitsScenarioModelSchema = z.object({
  intercept: z.number(),
  coefficients: z.record(z.string().min(1).max(64), z.number()),
  enabled: z.boolean(),
  /** Base shrink weight at full sample/evidence; runtime may lower it further. */
  confidenceWeight: z.number().min(0).max(1),
  /** Hard clamp on the predicted delta before weighting, in rating points. */
  maxDelta: z.number().positive().max(40),
  holdout: historicalSplitsScenarioHoldoutSchema.optional(),
});

export const historicalSplitsTargetSchema = z.object({
  sourceCore: z.enum(CORE_RATING_KEYS),
  scenarios: z.record(z.enum(HISTORICAL_SPLIT_SCENARIOS), historicalSplitsScenarioModelSchema).superRefine((scenarios, ctx) => {
    for (const scenario of HISTORICAL_SPLIT_SCENARIOS) {
      if (scenarios[scenario] === undefined) {
        ctx.addIssue({ code: 'custom', message: `historical splits scenario ${scenario} is required`, path: [scenario] });
      }
    }
  }),
});

export const historicalSplitsArtifactSchema = z.object({
  artifactVersion: z.literal(HISTORICAL_SPLITS_VERSION),
  schemaVersion: z.literal(1),
  fitCohort: z.object({
    seasons: z.array(z.string().min(1).max(16)).min(1),
    holdoutSeasons: z.array(z.string().min(1).max(16)).min(1),
    holdoutFold: z.object({
      modulus: z.number().int().positive(),
      fold: z.number().int().nonnegative(),
      description: z.string().min(1).max(256),
    }),
    maskScenarios: z.array(z.enum(HISTORICAL_SPLIT_SCENARIOS)).length(HISTORICAL_SPLIT_SCENARIOS.length),
    description: z.string().min(1).max(512),
  }),
  featureNames: z.array(z.string().min(1).max(64)).min(1),
  normalization: historicalSplitsFeatureNormalizationSchema,
  regularization: z.object({ lambda: z.number().nonnegative() }),
  targets: z.record(z.enum(EXTENDED_RATING_KEYS), historicalSplitsTargetSchema).superRefine((targets, ctx) => {
    for (const key of EXTENDED_RATING_KEYS) {
      if (targets[key] === undefined) {
        ctx.addIssue({ code: 'custom', message: `historical splits target ${key} is required`, path: [key] });
      }
    }
  }),
  generatedBy: z.string().min(1).max(256),
});

export type HistoricalSplitsArtifact = z.infer<typeof historicalSplitsArtifactSchema>;
export type HistoricalSplitsTarget = z.infer<typeof historicalSplitsTargetSchema>;
export type HistoricalSplitsScenarioModel = z.infer<typeof historicalSplitsScenarioModelSchema>;
export type ExtendedRatingKeyForModel = (typeof EXTENDED_RATING_KEYS)[number];

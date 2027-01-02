import { z } from 'zod';

const benchmarkRegressionSchema = z.object({
  metric: z.enum(['medianMs', 'p95Ms']),
  measurement: z.string().min(1).max(64),
  baselineMs: z.number().nonnegative(),
  currentMs: z.number().nonnegative(),
  noiseAllowanceMs: z.number().nonnegative(),
});
const benchmarkDeltaSchema = z.object({
  metric: z.enum(['medianMs', 'p95Ms']),
  measurement: z.string().min(1).max(64),
  label: z.string().min(1).max(64),
  baselineMs: z.number().nonnegative(),
  currentMs: z.number().nonnegative(),
  deltaPct: z.number(),
});
const benchmarkBaselineComparisonSchema = z.object({
  status: z.enum(['not-requested', 'matched', 'skipped-fingerprint', 'regressed']),
  fingerprintMatched: z.boolean(),
  baselineFingerprint: z.string().nullable(),
  regressions: z.array(benchmarkRegressionSchema),
  deltas: z.array(benchmarkDeltaSchema).default([]),
});
const timingStatsSchema = z.object({
  sampleCount: z.number().int().nonnegative(),
  medianMs: z.number().nonnegative(),
  p95Ms: z.number().nonnegative(),
  minMs: z.number().nonnegative(),
  maxMs: z.number().nonnegative(),
});
export const simGameReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('sim game'),
  seed: z.string().min(1).max(64),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  profileVersion: z.string().min(1).max(64),
  fixture: z.string().min(1).max(64),
  result: z.unknown(),
  invariants: z.array(z.string()),
  timingMs: z.number().nonnegative(),
});
export const simBatchReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('sim batch'),
  fixture: z.string().min(1).max(64),
  seedFrom: z.number().int(),
  seedTo: z.number().int(),
  workers: z.number().int().min(1),
  engineVersion: z.string().min(1).max(64),
  games: z.number().int().nonnegative(),
  homeWins: z.number().int().nonnegative(),
  awayWins: z.number().int().nonnegative(),
  overtimeGames: z.number().int().nonnegative(),
  homeWinRate: z.number(),
  averagePoints: z.number(),
  averagePossessions: z.number(),
  averageMargin: z.number(),
  invariantFailures: z.number().int().nonnegative(),
});
export const simSeasonReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('sim season'),
  fixture: z.string().min(1).max(64),
  seasons: z.number().int().nonnegative(),
  engineVersion: z.string().min(1).max(64),
  profileVersion: z.string().min(1).max(64),
  varianceRatioBand: z.tuple([z.number(), z.number()]),
  rows: z.array(
    z.object({
      season: z.number().int().positive(),
      players: z.array(
        z.object({
          playerId: z.string().min(1).max(64),
          displayName: z.string().min(1).max(96),
          games: z.number().int().nonnegative(),
          pointsPerGame: z.number(),
          fieldGoalPct: z.number(),
          threePointPct: z.number(),
          freeThrowPct: z.number(),
          assistsPerGame: z.number(),
          reboundsPerGame: z.number(),
          turnoversPerGame: z.number(),
          usagePerGame: z.number(),
          variance: z.object({ fieldGoalRatio: z.number(), freeThrowRatio: z.number() }),
        }),
      ),
    }),
  ),
});
export const replayReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('replay'),
  seed: z.string().min(1).max(64),
  engineVersion: z.string().min(1).max(64),
  identical: z.boolean(),
  firstDifference: z.string().nullable(),
  expectedValue: z.unknown().nullable(),
  actualValue: z.unknown().nullable(),
});
const byteStatsSchema = z.object({
  sampleCount: z.number().int().nonnegative(),
  medianBytes: z.number().nonnegative(),
  p95Bytes: z.number().nonnegative(),
  minBytes: z.number().nonnegative(),
  maxBytes: z.number().nonnegative(),
});
export const perfUniversePhasesSchema = z.object({
  createLeague: timingStatsSchema,
  serializeSave: timingStatsSchema,
  deserializeSave: timingStatsSchema,
  cloneState: timingStatsSchema,
  advanceRegular10: timingStatsSchema,
  tradeOffers: timingStatsSchema,
  reportCard: timingStatsSchema,
  seasonRegular: timingStatsSchema,
  seasonPlayoffs: timingStatsSchema,
  seasonDraft: timingStatsSchema,
  seasonOffseason: timingStatsSchema,
  seasonProgression: timingStatsSchema,
  seasonNextSeason: timingStatsSchema,
  seasonTotal: timingStatsSchema,
});
export type PerfUniversePhases = z.infer<typeof perfUniversePhasesSchema>;
export const perfUniverseReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('perf universe'),
  environment: z.object({
    node: z.string().min(1).max(64),
    platform: z.string().min(1).max(64),
    arch: z.string().min(1).max(64),
    cpus: z.number().int().positive(),
    fingerprint: z.string().min(1).max(256),
  }),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  fixture: z.string().min(1).max(64),
  samples: z.number().int().positive(),
  counts: z.object({
    teamCount: z.number().int().positive(),
    playerCount: z.number().int().positive(),
    tradeOffersFound: z.number().int().nonnegative(),
  }),
  saveSizeBytes: byteStatsSchema,
  // Late-season (post-regular-season) payloads; defaulted so baselines
  // written before these measurements existed still parse.
  lateSeasonSizeBytes: byteStatsSchema.default({ sampleCount: 0, medianBytes: 0, p95Bytes: 0, minBytes: 0, maxBytes: 0 }),
  lateSeasonLineupBytes: byteStatsSchema.default({ sampleCount: 0, medianBytes: 0, p95Bytes: 0, minBytes: 0, maxBytes: 0 }),
  lateSeasonCompactBytes: byteStatsSchema.default({ sampleCount: 0, medianBytes: 0, p95Bytes: 0, minBytes: 0, maxBytes: 0 }),
  lateSeasonValidate: timingStatsSchema.default({ sampleCount: 0, medianMs: 0, p95Ms: 0, minMs: 0, maxMs: 0 }),
  lateSeasonCompactValidate: timingStatsSchema.default({ sampleCount: 0, medianMs: 0, p95Ms: 0, minMs: 0, maxMs: 0 }),
  lateSeasonCompactEncode: timingStatsSchema.default({ sampleCount: 0, medianMs: 0, p95Ms: 0, minMs: 0, maxMs: 0 }),
  lateSeasonCompactDecode: timingStatsSchema.default({ sampleCount: 0, medianMs: 0, p95Ms: 0, minMs: 0, maxMs: 0 }),
  lateSeasonClone: timingStatsSchema.default({ sampleCount: 0, medianMs: 0, p95Ms: 0, minMs: 0, maxMs: 0 }),
  phases: perfUniversePhasesSchema,
  heap: z.object({ beforeMb: z.number().nonnegative(), afterMb: z.number().nonnegative(), deltaMb: z.number() }),
  baselineComparison: benchmarkBaselineComparisonSchema,
});
const harnessTimingDeltaSchema = z.object({
  metric: z.string().min(1).max(64),
  label: z.string().min(1).max(128),
  baselineMs: z.number().nonnegative(),
  currentMs: z.number().nonnegative(),
  deltaMs: z.number(),
  deltaPct: z.number(),
});
const harnessBaselineComparisonSchema = z.object({
  status: z.enum(['not-requested', 'matched', 'skipped-fingerprint', 'regressed']),
  fingerprintMatched: z.boolean(),
  baselineFingerprint: z.string().nullable(),
  regressions: z.array(harnessTimingDeltaSchema),
  deltas: z.array(harnessTimingDeltaSchema),
});
export const perfHarnessReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('perf harness'),
  environment: z.object({
    runtime: z.string().min(1).max(64),
    platform: z.string().min(1).max(64),
    arch: z.string().min(1).max(64),
    cpus: z.number().int().positive(),
    fingerprint: z.string().min(1).max(256),
  }),
  source: z.object({
    path: z.string().min(1).max(512),
    available: z.boolean(),
    detail: z.string().min(1).max(256),
    base: z.string().nullable(),
    mode: z.object({ all: z.boolean(), fast: z.boolean(), fix: z.boolean(), typeLint: z.boolean() }),
    wallMs: z.number().nonnegative(),
    criticalPathSource: z.enum(['measured-wall', 'measured-offsets', 'estimated', 'unavailable']),
  }),
  totals: z.object({
    taskMs: z.number().nonnegative(),
    criticalPathMs: z.number().nonnegative(),
    taskCount: z.number().int().nonnegative(),
    passed: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  phases: z.array(
    z.object({
      id: z.string().min(1).max(32),
      taskMs: z.number().nonnegative(),
      sharePct: z.number().nonnegative(),
      taskCount: z.number().int().nonnegative(),
      failures: z.number().int().nonnegative(),
    }),
  ),
  packages: z.array(
    z.object({
      dir: z.string().min(1).max(128),
      taskMs: z.number().nonnegative(),
      testMs: z.number().nonnegative(),
      checkMs: z.number().nonnegative(),
      lintMs: z.number().nonnegative(),
      failures: z.number().int().nonnegative(),
      slowestTaskLabel: z.string().min(1).max(256).nullable(),
      slowestTaskMs: z.number().nonnegative(),
      eslintCache: z.boolean(),
      typeLintCache: z.boolean(),
      tsbuildinfo: z.boolean(),
      timingsFiles: z.number().int().nonnegative(),
      slowestTestFile: z.string().min(1).max(512).nullable(),
      slowestTestFileMs: z.number().nonnegative(),
    }),
  ),
  slowestTasks: z.array(
    z.object({ label: z.string().min(1).max(256), ms: z.number().nonnegative(), ok: z.boolean(), phase: z.string().min(1).max(32) }),
  ),
  slowestTestFiles: z.array(
    z.object({ packageDir: z.string().min(1).max(128), file: z.string().min(1).max(512), ms: z.number().nonnegative() }),
  ),
  recommendations: z.array(z.string().min(1).max(384)),
  baselineComparison: harnessBaselineComparisonSchema,
  // Pass = the audit itself succeeded (report readable, no baseline regression).
  // Verify's own pass/fail lives in totals.failed; verify gates that separately.
  pass: z.boolean(),
});
export type PerfHarnessReport = z.infer<typeof perfHarnessReportSchema>;

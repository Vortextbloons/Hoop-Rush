import { z } from 'zod';
import { storySparkReportSchema, wireEraSchema, wireFeedSchema } from '@hoop-rush/data-contracts';
export const labWireReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab wire'),
  scenarioId: z.string().min(1).max(64),
  seasonKey: z.string().min(1).max(16),
  eraId: z.string().min(1).max(64),
  mediaEra: wireEraSchema,
  seed: z.string().min(1).max(64),
  count: z.number().int().min(1).max(5),
  slotsSimulated: z.number().int().nonnegative().max(82),
  gamesScanned: z.number().int().nonnegative(),
  sparksReport: storySparkReportSchema,
  feed: wireFeedSchema,
  feeds: z.array(wireFeedSchema).min(1).max(5),
  timingMs: z.number().nonnegative(),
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
          variance: z.object({
            fieldGoalRatio: z.number(),
            freeThrowRatio: z.number(),
          }),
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
const calibrationMetricStatusSchema = z.enum(['pass', 'fail', 'skippedInsufficientSample']);
export const calibrationMetricSchema = z.object({
  key: z.string().min(1).max(64),
  target: z.number(),
  tolerance: z.number(),
  observed: z.number(),
  status: calibrationMetricStatusSchema,
  pass: z.boolean(),
  sample: z.number().int().nonnegative(),
  minimumSample: z.number().int().nonnegative(),
});
export const calibrateRunReportSchema = z.object({
  schemaVersion: z.literal(2),
  command: z.literal('calibrate run'),
  profileVersion: z.string().min(1).max(64),
  eraId: z.string().min(1).max(24),
  samples: z.number().int().nonnegative(),
  engineVersion: z.string().min(1).max(64),
  pass: z.boolean(),
  metrics: z.array(calibrationMetricSchema),
  openingOpponentWinRateVsStrongUser: z.number().nullable(),
  bracketDistribution: z
    .array(
      z.object({
        opponentId: z.string().min(1).max(64),
        recordedWinRate: z.number().min(0).max(1),
        observedWinRate: z.number().min(0).max(1),
        recordedPercentile: z.number().min(0).max(1),
      }),
    )
    .nullable(),
  bracketMedianObservedWinRate: z.number().nullable(),
  perfectRunRate: z.number().nullable(),
  challengeRuns: z.number().int().nonnegative(),
  invariantFailures: z.number().int().nonnegative(),
});
const sensitivityMetricSchema = z.object({
  family: z.string().min(1).max(64),
  direction: z.string().min(1).max(64),
  baseValue: z.number(),
  changedValue: z.number(),
  relativeShift: z.number(),
  pass: z.boolean(),
});
export const calibrateSensitivityReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('calibrate sensitivity'),
  samples: z.number().int().nonnegative(),
  engineVersion: z.string().min(1).max(64),
  pass: z.boolean(),
  metrics: z.array(sensitivityMetricSchema),
});
export const simChallengeReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('sim challenge'),
  lineup: z.string().min(1).max(320),
  seed: z.string().min(1).max(64),
  eraId: z.string().min(1).max(64),
  chosenSeed: z.string().min(1).max(64),
  attempts: z.number().int().positive(),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  profileVersion: z.string().min(1).max(64),
  bracketVersion: z.string().min(1).max(64),
  scheduleVersion: z.string().min(1).max(64),
  record: z.object({
    wins: z.number().int().nonnegative(),
    losses: z.number().int().nonnegative(),
    gamesPlayed: z.number().int().nonnegative(),
  }),
  outcome: z.enum(['perfect', 'eliminated']),
  firstLossGameNumber: z.number().int().min(1).max(82).nullable(),
  playerTotals: z.array(
    z.object({
      playerId: z.string().min(1).max(64),
      gamesPlayed: z.number().int().nonnegative(),
      minutes: z.number().int().nonnegative(),
      points: z.number().int().nonnegative(),
      rebounds: z.number().int().nonnegative(),
      assists: z.number().int().nonnegative(),
      steals: z.number().int().nonnegative(),
      blocks: z.number().int().nonnegative(),
      turnovers: z.number().int().nonnegative(),
      fouls: z.number().int().nonnegative(),
      fieldGoals: z.object({
        made: z.number().int().nonnegative(),
        attempted: z.number().int().nonnegative(),
      }),
      threes: z.object({
        made: z.number().int().nonnegative(),
        attempted: z.number().int().nonnegative(),
      }),
      freeThrows: z.object({
        made: z.number().int().nonnegative(),
        attempted: z.number().int().nonnegative(),
      }),
    }),
  ),
  teamPossessions: z.number().int().nonnegative(),
  timingMs: z.number().nonnegative(),
  invariantFailures: z.number().int().nonnegative(),
});
export const bracketAuditReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('bracket audit'),
  dataVersion: z.string().min(1).max(64),
  bracketVersion: z.string().min(1).max(64),
  scheduleVersion: z.string().min(1).max(64),
  generationSeed: z.string().min(1).max(64),
  generationVersion: z.string().min(1).max(64),
  difficultyProfileVersion: z.string().min(1).max(64),
  opponents: z.array(
    z.object({
      opponentId: z.string().min(1).max(64),
      teamId: z.string().min(1).max(64),
      winRate: z.number().min(0).max(1),
      percentile: z.number().min(0).max(1),
      sampleCount: z.number().int().positive(),
    }),
  ),
  schedulePreview: z.array(z.string().min(1)).nullable(),
  leagueMedianPercentile: z.number().min(0).max(1),
  minPercentile: z.number().min(0).max(1),
  maxPercentile: z.number().min(0).max(1),
  teamPercentileBand: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
  leagueMedianPercentileBand: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
  pass: z.boolean(),
});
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
export const benchmarkReportSchema = z.object({
  schemaVersion: z.literal(2),
  command: z.literal('benchmark'),
  environment: z.object({
    node: z.string().min(1).max(64),
    platform: z.string().min(1).max(64),
    arch: z.string().min(1).max(64),
    cpus: z.number().int().positive(),
    fingerprint: z.string().min(1).max(256),
  }),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  profileVersion: z.string().min(1).max(64),
  bracketVersion: z.string().min(1).max(64),
  scheduleVersion: z.string().min(1).max(64),
  fixture: z.string().min(1).max(64),
  samples: z.number().int().nonnegative(),
  workers: z.number().int().min(1),
  poolCold: timingStatsSchema,
  poolCached: timingStatsSchema,
  singleGame: timingStatsSchema,
  challenge82: timingStatsSchema,
  calibrationOpsPerSec: z.number().nonnegative().default(0),
  deviceProfile: z.string().min(1).max(64).default('desktop'),
  constraints: z
    .object({
      cpuLoadThreads: z.number().int().nonnegative(),
      memoryPressureMb: z.number().int().nonnegative(),
      storageLatencyMs: z.number().nonnegative(),
    })
    .default({ cpuLoadThreads: 0, memoryPressureMb: 0, storageLatencyMs: 0 }),
  singleGameOps: z.number().nonnegative().default(0),
  challenge82Ops: z.number().nonnegative().default(0),
  rssMb: z.number().nonnegative().default(0),
  heapUsedMb: z.number().nonnegative(),
  heap: z.object({
    beforeMb: z.number().nonnegative(),
    afterMb: z.number().nonnegative(),
    deltaMb: z.number(),
  }),
  baselineComparison: benchmarkBaselineComparisonSchema,
});

const capRushBenchmarkPhasesSchema = z.object({
  seasonSimulate: timingStatsSchema,
  seasonAccept: timingStatsSchema,
  leagueSimulate: timingStatsSchema,
  leagueAccept: timingStatsSchema,
  seasonFinalize: timingStatsSchema,
  standings: timingStatsSchema,
  postseasonStep: timingStatsSchema,
  postseasonSimulate: timingStatsSchema,
  postseasonAccept: timingStatsSchema,
  postseasonFinalize: timingStatsSchema,
  seasonTotal: timingStatsSchema,
  postseasonTotal: timingStatsSchema,
  total: timingStatsSchema,
});

export const capRushBenchmarkReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('cap-rush benchmark'),
  environment: z.object({
    node: z.string().min(1).max(64),
    platform: z.string().min(1).max(64),
    arch: z.string().min(1).max(64),
    cpus: z.number().int().positive(),
    fingerprint: z.string().min(1).max(256),
  }),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  profileVersion: z.string().min(1).max(64),
  bracketHash: z.string().min(1).max(128),
  fixture: z.string().min(1).max(64),
  samples: z.number().int().positive(),
  policies: z.array(
    z.object({
      policy: z.enum(['balanced', 'premium']),
      payrollDollars: z.number().int().nonnegative(),
      payrollStatus: z.enum(['under-cap', 'first-apron', 'second-apron']),
      counts: z.object({
        userSeasonGames: z.number().int().nonnegative(),
        leagueGames: z.number().int().nonnegative(),
        standingsGames: z.number().int().nonnegative(),
        postseasonUserGames: z.number().int().nonnegative(),
        postseasonAiGames: z.number().int().nonnegative(),
        postseasonSteps: z.number().int().nonnegative(),
        postseasonRounds: z.number().int().nonnegative(),
      }),
      phases: capRushBenchmarkPhasesSchema,
      markers: z.object({
        championTeamId: z.string().nullable(),
        userOutcome: z.string(),
        seasonLastResultDigest: z.string(),
        isolations: z.number().int().nonnegative(),
        strikes: z.number().int().nonnegative(),
        consistentAcrossSamples: z.boolean(),
      }),
      auditFailures: z.number().int().nonnegative(),
    }),
  ),
  baselineComparison: benchmarkBaselineComparisonSchema,
});
export type CapRushBenchmarkReport = z.infer<typeof capRushBenchmarkReportSchema>;

const modeAuditPickSchema = z.object({
  round: z.number().int().min(1).max(5),
  playerId: z.string().min(1).max(64),
  slotIndex: z.number().int().min(0).max(4),
});
export const classicAuditReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('classic audit'),
  dataVersion: z.string().min(1).max(64),
  catalogEntries: z.number().int().nonnegative(),
  poolsChecked: z.number().int().nonnegative(),
  minSlotCoverage: z.number().int().nonnegative(),
  rolls: z.array(
    z.object({
      round: z.number().int().min(1).max(5),
      franchiseId: z.string().min(1).max(64),
      eraId: z.string().min(1).max(64),
    }),
  ),
  picks: z.array(modeAuditPickSchema),
  deterministic: z.boolean(),
  pass: z.boolean(),
});
export type ClassicAuditReport = z.infer<typeof classicAuditReportSchema>;

export const sandboxAuditReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('sandbox audit'),
  dataVersion: z.string().min(1).max(64),
  poolsChecked: z.number().int().nonnegative(),
  playersChecked: z.number().int().nonnegative(),
  failures: z.number().int().nonnegative(),
  worstPools: z.array(
    z.object({
      pool: z.string().min(1).max(128),
      failures: z.number().int().nonnegative(),
    }),
  ),
  pass: z.boolean(),
});
export type SandboxAuditReport = z.infer<typeof sandboxAuditReportSchema>;

export const rewriteAuditReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('rewrite audit'),
  dataVersion: z.string().min(1).max(64),
  slotsPerScenario: z.number().int().nonnegative(),
  scenarios: z.array(
    z.object({
      scenarioId: z.string().min(1).max(64),
      eraId: z.string().min(1).max(64),
      gamesSimulated: z.number().int().nonnegative(),
      userGames: z.number().int().nonnegative(),
      wins: z.number().int().nonnegative(),
      losses: z.number().int().nonnegative(),
      deterministic: z.boolean(),
    }),
  ),
  pass: z.boolean(),
});
export type RewriteAuditReport = z.infer<typeof rewriteAuditReportSchema>;

const perfSectionSchema = z.object({
  id: z.string().min(1).max(64),
  ok: z.boolean(),
  headline: z.string().min(1).max(256),
  baselineStatus: z
    .enum(['not-requested', 'matched', 'skipped-fingerprint', 'regressed', 'unavailable'])
    .nullable(),
});
export const perfReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('perf report'),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  samples: z.number().int().nonnegative(),
  sections: z.array(perfSectionSchema),
  latency: z.object({
    available: z.boolean(),
    generatedAt: z.string().nullable(),
    detail: z.string().min(1).max(256),
    tracks: z.array(
      z.object({
        transport: z.string().min(1).max(64),
        roomPairs: z.number().int().nonnegative(),
        clientToClientMedianMs: z.number().nonnegative(),
        clientToClientP95Ms: z.number().nonnegative(),
      }),
    ),
  }),
  pass: z.boolean(),
});
export type PerfReport = z.infer<typeof perfReportSchema>;

export const perfLatencyReportSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('perf latency'),
  generatedAt: z.string().nullable(),
  detail: z.string().min(1).max(256),
  tracks: z.array(
    z.object({
      transport: z.string().min(1).max(64),
      roomPairs: z.number().int().nonnegative(),
      clientToClientMedianMs: z.number().nonnegative(),
      clientToClientP95Ms: z.number().nonnegative(),
    }),
  ),
  pass: z.boolean(),
});
export type PerfLatencyReport = z.infer<typeof perfLatencyReportSchema>;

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
  phases: perfUniversePhasesSchema,
  heap: z.object({
    beforeMb: z.number().nonnegative(),
    afterMb: z.number().nonnegative(),
    deltaMb: z.number(),
  }),
  baselineComparison: benchmarkBaselineComparisonSchema,
});
export type PerfUniverseReport = z.infer<typeof perfUniverseReportSchema>;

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
    mode: z.object({
      all: z.boolean(),
      fast: z.boolean(),
      fix: z.boolean(),
      typeLint: z.boolean(),
    }),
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
    z.object({
      label: z.string().min(1).max(256),
      ms: z.number().nonnegative(),
      ok: z.boolean(),
      phase: z.string().min(1).max(32),
    }),
  ),
  slowestTestFiles: z.array(
    z.object({
      packageDir: z.string().min(1).max(128),
      file: z.string().min(1).max(512),
      ms: z.number().nonnegative(),
    }),
  ),
  recommendations: z.array(z.string().min(1).max(384)),
  baselineComparison: harnessBaselineComparisonSchema,
  // Pass = the audit itself succeeded (report readable, no baseline regression).
  // Verify's own pass/fail lives in totals.failed; verify gates that separately.
  pass: z.boolean(),
});
export type PerfHarnessReport = z.infer<typeof perfHarnessReportSchema>;

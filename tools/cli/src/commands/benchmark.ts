import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { createChallenge, createEngineContext, simulateChallenge } from '@hoop-rush/engine';
import { eraIdSchema, franchiseIdSchema, idSchema } from '@hoop-rush/data-contracts';
import { EXIT_USAGE_OR_DATA_ERROR, makeReport, type CliReport } from '../report.ts';
import { benchmarkReportSchema } from '../report-schemas.ts';
import { compareTimedBaselines, timingStats, type TimedMetric } from '../benchmark-support.ts';
import { createPackagedData, PackagedData, REPO_ROOT } from './data-loader.ts';
import { lineupForTeam, resolveUserTeam } from './challenge.ts';
import { buildInput, chunkRange, fixtureSeed, loadFixture, runSingleGame } from './sim.ts';
import { parseCount, UsageError } from '../args.ts';
function resolveBaselinePath(value: string): string {
  return isAbsolute(value) ? value : resolve(REPO_ROOT, value);
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface DeviceProfileSpec {
  name: string;
  cpuLoadThreads: number;
  memoryPressureMb: number;
  storageLatencyMs: number;
}

export function resolveDeviceProfile(args: {
  'device-profile'?: string;
  'cpu-load-threads'?: string;
  'memory-pressure-mb'?: string;
  'storage-latency-ms'?: string;
}): DeviceProfileSpec {
  const name = args['device-profile'] ?? 'desktop';
  if (name !== 'desktop' && name !== 'low-end') {
    throw new UsageError(`unknown --device-profile "${name}" (valid: desktop, low-end)`);
  }
  const base =
    name === 'low-end'
      ? { cpuLoadThreads: cpus().length, memoryPressureMb: 1024, storageLatencyMs: 8 }
      : { cpuLoadThreads: 0, memoryPressureMb: 0, storageLatencyMs: 0 };
  return {
    name,
    cpuLoadThreads: parseCount(args['cpu-load-threads'], '--cpu-load-threads', base.cpuLoadThreads),
    memoryPressureMb: parseCount(
      args['memory-pressure-mb'],
      '--memory-pressure-mb',
      base.memoryPressureMb,
    ),
    storageLatencyMs: parseCount(
      args['storage-latency-ms'],
      '--storage-latency-ms',
      base.storageLatencyMs,
    ),
  };
}

function calibrateOpsPerSec(): number {
  let iterations = 0;
  let sink = 0;
  const start = performance.now();
  while (performance.now() - start < 120) {
    for (let i = 0; i < 20000; i += 1) {
      sink += Math.sqrt(i + (sink % 97));
      iterations += 1;
    }
  }
  const elapsedMs = performance.now() - start;
  if (sink === Number.NEGATIVE_INFINITY) process.stdout.write('');
  return elapsedMs > 0 ? iterations / (elapsedMs / 1000) : 0;
}

function sleepMs(ms: number): void {
  if (ms <= 0) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      // Simulated storage latency fallback.
    }
  }
}

function startConstraints(spec: DeviceProfileSpec): () => void {
  const workers: Worker[] = [];
  for (let i = 0; i < spec.cpuLoadThreads; i += 1) {
    const worker = new Worker('while (true) {}', { eval: true });
    worker.unref();
    workers.push(worker);
  }
  let pressure: Buffer | null = null;
  if (spec.memoryPressureMb > 0) {
    pressure = Buffer.alloc(spec.memoryPressureMb * 1024 * 1024, 1);
  }
  return () => {
    for (const worker of workers) void worker.terminate();
    if (pressure !== null) pressure = null;
  };
}
export function benchmark(args: {
  fixture?: string;
  samples?: string;
  'seed-from'?: string;
  'seed-to'?: string;
  workers?: string;
  profile?: string;
  baseline?: string;
  'write-baseline'?: string;
  'device-profile'?: string;
  'cpu-load-threads'?: string;
  'memory-pressure-mb'?: string;
  'storage-latency-ms'?: string;
}): CliReport {
  const fixtureId = args.fixture ?? 'equal';
  const samples = parseCount(args.samples, '--samples', 50);
  const seedFrom = parseCount(args['seed-from'], '--seed-from', 0);
  const workers = Math.max(1, parseCount(args.workers, '--workers', 1));
  const deviceProfile = resolveDeviceProfile(args);
  const context = createEngineContext();
  const data = createPackagedData();
  const profile = data.eraProfile();
  const bracket = data.bracket();
  const fixture = loadFixture(fixtureId);
  const stopConstraints = startConstraints(deviceProfile);
  const calibrationOpsPerSec = calibrateOpsPerSec();
  const heapBeforeMb = process.memoryUsage().heapUsed / 1024 / 1024;
  const poolColdSamples: number[] = [];
  for (let i = 0; i < samples; i += 1) {
    const coldData = new PackagedData(data.manifest, data.dir);
    const started = performance.now();
    sleepMs(deviceProfile.storageLatencyMs);
    coldData.pool('lakers', '1990s');
    poolColdSamples.push(performance.now() - started);
  }
  const cachedData = new PackagedData(data.manifest, data.dir);
  cachedData.pool('lakers', '1990s');
  const poolCachedSamples: number[] = [];
  for (let i = 0; i < samples; i += 1) {
    const started = performance.now();
    cachedData.pool('lakers', '1990s');
    poolCachedSamples.push(performance.now() - started);
  }
  for (let i = 0; i < 20; i += 1) {
    void runSingleGame(
      buildInput({ fixture, profile, seed: fixtureSeed('bench-warm', i), variant: false }),
    );
  }
  const singleSamples: number[] = [];
  for (const chunk of chunkRange(seedFrom, seedFrom + samples - 1, workers)) {
    for (let i = chunk.from; i <= chunk.to; i += 1) {
      const input = buildInput({
        fixture,
        profile,
        seed: fixtureSeed('bench-game', i),
        variant: false,
      });
      const started = performance.now();
      runSingleGame(input);
      singleSamples.push(performance.now() - started);
    }
  }
  const userTeam = resolveUserTeam('challenge-user');
  const { lineup, players } = lineupForTeam(userTeam);
  const pool = data.pool('lakers', '1990s');
  const samplePlayer = pool.players[0];
  const challengeSamples: number[] = [];
  const benchFranchiseId = franchiseIdSchema.parse('lakers');
  const benchEraId = eraIdSchema.parse('1990s');
  for (let i = 0; i < samples; i += 1) {
    const started = performance.now();
    const run = createChallenge({
      runId: idSchema.parse(`bench-${String(i)}`),
      mode: 'sandbox',
      franchiseId: benchFranchiseId,
      eraId: benchEraId,
      homeDisplayName: userTeam.displayName,
      lineup,
      players,
      selections: players.map((player) => ({
        playerId: player.playerId,
        franchiseId: benchFranchiseId,
        eraId: benchEraId,
      })),
      runSeed: fixtureSeed('bench-challenge', i),
      dataVersion: profile.dataVersion,
      ratingVersion: samplePlayer?.source.ratingsVersion ?? 'unknown',
      positionNormalizationVersion: samplePlayer?.positions.normalizationVersion ?? 'position-v1',
      engineVersion: context.engineVersion,
      profile,
      bracket,
    });
    simulateChallenge(run, profile, context);
    challengeSamples.push(performance.now() - started);
  }
  const single = timingStats(singleSamples);
  const challenge = timingStats(challengeSamples);
  const heapAfterMb = process.memoryUsage().heapUsed / 1024 / 1024;
  const rssMb = process.memoryUsage().rss / 1024 / 1024;
  const constrained =
    deviceProfile.name !== 'desktop' ||
    deviceProfile.cpuLoadThreads > 0 ||
    deviceProfile.memoryPressureMb > 0 ||
    deviceProfile.storageLatencyMs > 0;
  const fingerprint = [
    process.version,
    process.platform,
    process.arch,
    String(cpus().length),
    context.engineVersion,
    data.manifest.dataVersion,
    profile.profileVersion,
    bracket.bracketVersion,
    bracket.scheduleVersion,
    ...(constrained
      ? [
          `device:${deviceProfile.name}`,
          `cpuload:${String(deviceProfile.cpuLoadThreads)}`,
          `mem:${String(deviceProfile.memoryPressureMb)}`,
          `disk:${String(deviceProfile.storageLatencyMs)}`,
        ]
      : []),
  ].join('|');
  const opsOf = (medianMs: number) => (calibrationOpsPerSec * medianMs) / 1000;
  const payload = benchmarkReportSchema.parse({
    schemaVersion: 2,
    command: 'benchmark',
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpus: cpus().length,
      fingerprint,
    },
    engineVersion: context.engineVersion,
    dataVersion: data.manifest.dataVersion,
    profileVersion: profile.profileVersion,
    bracketVersion: bracket.bracketVersion,
    scheduleVersion: bracket.scheduleVersion,
    fixture: fixtureId,
    samples,
    workers,
    poolCold: timingStats(poolColdSamples),
    poolCached: timingStats(poolCachedSamples),
    singleGame: single,
    challenge82: challenge,
    calibrationOpsPerSec: Math.round(calibrationOpsPerSec),
    deviceProfile: deviceProfile.name,
    constraints: {
      cpuLoadThreads: deviceProfile.cpuLoadThreads,
      memoryPressureMb: deviceProfile.memoryPressureMb,
      storageLatencyMs: deviceProfile.storageLatencyMs,
    },
    singleGameOps: Math.round(opsOf(single.medianMs)),
    challenge82Ops: Math.round(opsOf(challenge.medianMs)),
    rssMb: Math.round(rssMb * 100) / 100,
    heapUsedMb: Math.round(heapAfterMb * 100) / 100,
    heap: {
      beforeMb: Math.round(heapBeforeMb * 100) / 100,
      afterMb: Math.round(heapAfterMb * 100) / 100,
      deltaMb: heapAfterMb - heapBeforeMb,
    },
    baselineComparison: {
      status: 'not-requested',
      fingerprintMatched: false,
      baselineFingerprint: null,
      regressions: [],
      deltas: [],
    },
  });
  const details = [
    `environment: node ${payload.environment.node} · ${payload.environment.platform}/${payload.environment.arch} · ${String(payload.environment.cpus)} cpus`,
    `environment fingerprint: ${payload.environment.fingerprint}`,
    `engine ${payload.engineVersion} · data ${payload.dataVersion} · profile ${payload.profileVersion} · bracket ${payload.bracketVersion} · schedule ${payload.scheduleVersion}`,
    `pool cold (${String(samples)} samples): median ${payload.poolCold.medianMs.toFixed(2)} ms · p95 ${payload.poolCold.p95Ms.toFixed(2)} ms`,
    `pool cached (${String(samples)} samples): median ${payload.poolCached.medianMs.toFixed(2)} ms · p95 ${payload.poolCached.p95Ms.toFixed(2)} ms`,
    `single game (${String(samples)} warm samples): median ${single.medianMs.toFixed(2)} ms · p95 ${single.p95Ms.toFixed(2)} ms · min ${single.minMs.toFixed(2)} · max ${single.maxMs.toFixed(2)}`,
    `82-game run (${String(samples)} samples): median ${challenge.medianMs.toFixed(2)} ms · p95 ${challenge.p95Ms.toFixed(2)} ms · min ${challenge.minMs.toFixed(2)} · max ${challenge.maxMs.toFixed(2)}`,
    `heap used ${String(payload.heapUsedMb)} MB · delta ${payload.heap.deltaMb.toFixed(2)} MB · rss ${payload.rssMb.toFixed(2)} MB`,
    `calibration: ${payload.calibrationOpsPerSec.toLocaleString('en-US')} ops/s · single game ≈ ${payload.singleGameOps.toLocaleString('en-US')} ops · 82-game ≈ ${payload.challenge82Ops.toLocaleString('en-US')} ops (work units are device-independent; estimate other hardware as ops ÷ its ops/s)`,
    ...(constrained
      ? [
          `device profile: ${deviceProfile.name} (simulated) · cpu-load threads ${String(deviceProfile.cpuLoadThreads)} · memory pressure ${String(deviceProfile.memoryPressureMb)} MB · storage latency ${String(deviceProfile.storageLatencyMs)} ms/load`,
        ]
      : []),
  ];
  if (args['write-baseline']) {
    const path = resolveBaselinePath(args['write-baseline']);
    try {
      writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      details.push(`baseline written to ${path}`);
    } catch (error) {
      stopConstraints();
      return makeReport(
        'benchmark',
        { fixture: fixtureId, samples, workers },
        {
          details,
          failures: [`cannot write baseline ${path}: ${errorMessage(error)}`],
          exitCode: EXIT_USAGE_OR_DATA_ERROR,
          payload,
        },
      );
    }
  }
  let failures: string[] = [];
  if (args.baseline) {
    const path = resolveBaselinePath(args.baseline);
    try {
      const baseline = benchmarkReportSchema.parse(
        JSON.parse(readFileSync(path, 'utf8')) as unknown,
      );
      const comparison = compareTimedBaselines({
        currentFingerprint: payload.environment.fingerprint,
        baselineFingerprint: baseline.environment.fingerprint,
        current: payload as unknown as Record<string, TimedMetric>,
        baseline: baseline as unknown as Record<string, TimedMetric>,
        metrics: [
          // Disk/OS-cache sensitive: cross-process p95 varies by ~5 ms at equal code cost.
          { id: 'poolCold', label: 'pool cold', noiseMs: 10 },
          { id: 'poolCached', label: 'pool cached', noiseMs: 2 },
          { id: 'singleGame', label: 'warm single game', noiseMs: 2 },
          { id: 'challenge82', label: '82-game run', noiseMs: 50 },
        ],
        details,
      });
      payload.baselineComparison = comparison.comparison;
      failures = comparison.failures;
    } catch (error) {
      stopConstraints();
      return makeReport(
        'benchmark',
        { fixture: fixtureId, samples, workers, baseline: path },
        {
          details,
          failures: [`cannot read benchmark baseline ${path}: ${errorMessage(error)}`],
          exitCode: EXIT_USAGE_OR_DATA_ERROR,
          payload,
        },
      );
    }
  }
  if (payload.singleGame.medianMs >= 15) {
    failures.push(
      `warm single game median ${payload.singleGame.medianMs.toFixed(2)} ms exceeds the hard 15 ms gate`,
    );
  }
  if (payload.singleGame.p95Ms >= 40) {
    failures.push(
      `warm single game p95 ${payload.singleGame.p95Ms.toFixed(2)} ms exceeds the 40 ms contention guard`,
    );
  }
  stopConstraints();
  return makeReport(
    'benchmark',
    { fixture: fixtureId, samples, workers, ...(args.baseline ? { baseline: args.baseline } : {}) },
    { details, failures, payload },
  );
}

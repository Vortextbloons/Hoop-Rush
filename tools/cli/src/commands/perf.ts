import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseCount } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { perfLatencyReportSchema, perfReportSchema, type PerfReport } from '../report-schemas.ts';
import { benchmark } from './benchmark.ts';
import { capRushBenchmark } from './cap-rush-benchmark.ts';
import { fmtDuration, perfHarness } from './perf-harness.ts';
import { universeBenchmark } from './perf-universe.ts';
import { projectionBenchmark } from './projection.ts';

export { perfHarness } from './perf-harness.ts';
import { REPO_ROOT } from './data-loader.ts';

export interface LatencyTrack {
  transport: string;
  roomPairs: number;
  clientToClientMedianMs: number;
  clientToClientP95Ms: number;
}

export interface LatencySummary {
  available: boolean;
  generatedAt: string | null;
  detail: string;
  tracks: LatencyTrack[];
}

export const LATENCY_LATEST_PATH = resolve(REPO_ROOT, 'tools/latency-harness/results/latest.json');
export const DEFAULT_ENGINE_BASELINE = resolve(REPO_ROOT, 'perf-baseline.json');
export const DEFAULT_LOWEND_BASELINE = resolve(REPO_ROOT, 'perf-baseline-lowend.json');
export const DEFAULT_CAP_RUSH_BASELINE = resolve(REPO_ROOT, 'perf-cap-rush-baseline.json');
export const DEFAULT_UNIVERSE_BASELINE = resolve(REPO_ROOT, 'perf-universe-baseline.json');

export function readLatencySummary(path: string = LATENCY_LATEST_PATH): LatencySummary {
  if (!existsSync(path)) {
    return {
      available: false,
      generatedAt: null,
      detail:
        'no latency results yet; run bun tools/latency-harness/scripts/run.ts (needs Docker + local Supabase)',
      tracks: [],
    };
  }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as {
      generatedAt?: unknown;
      stages?: Array<{
        transport?: unknown;
        roomPairs?: unknown;
        clientToClientMs?: { p50Ms?: unknown; p95Ms?: unknown };
      }>;
      errors?: unknown;
    };
    const tracks: LatencyTrack[] = [];
    for (const stage of raw.stages ?? []) {
      const median = stage.clientToClientMs?.p50Ms;
      const p95 = stage.clientToClientMs?.p95Ms;
      if (
        typeof stage.transport !== 'string' ||
        typeof median !== 'number' ||
        typeof p95 !== 'number'
      )
        continue;
      tracks.push({
        transport: stage.transport,
        roomPairs: typeof stage.roomPairs === 'number' ? stage.roomPairs : 0,
        clientToClientMedianMs: median,
        clientToClientP95Ms: p95,
      });
    }
    if (tracks.length === 0) {
      return {
        available: false,
        generatedAt: null,
        detail: 'latency results contain no usable stages',
        tracks,
      };
    }
    const errorCount = Array.isArray(raw.errors) ? raw.errors.length : 0;
    return {
      available: true,
      generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : null,
      detail:
        errorCount > 0
          ? `recorded with ${String(errorCount)} harness error(s); see tools/latency-harness/results/latest.md`
          : 'recorded by tools/latency-harness (Docker, local Supabase)',
      tracks,
    };
  } catch (error) {
    return {
      available: false,
      generatedAt: null,
      detail: `latency results unreadable: ${(error as Error).message}`,
      tracks: [],
    };
  }
}

export interface PerfSurfaceArgs {
  samples?: string;
  teams?: string;
  baseline?: string;
  'write-baseline'?: string;
  'cap-rush-baseline'?: string;
  policy?: string;
  manifest?: string;
  model?: string;
  era?: string;
  'device-profile'?: string;
  'cpu-load-threads'?: string;
  'memory-pressure-mb'?: string;
  'storage-latency-ms'?: string;
}

function defaultEngineBaseline(deviceProfile: string | undefined): string | undefined {
  const path = deviceProfile === 'low-end' ? DEFAULT_LOWEND_BASELINE : DEFAULT_ENGINE_BASELINE;
  return existsSync(path) ? path : undefined;
}

export function perfEngine(args: PerfSurfaceArgs): CliReport {
  return benchmark({
    samples: args.samples,
    baseline: args.baseline ?? defaultEngineBaseline(args['device-profile']),
    'write-baseline': args['write-baseline'],
    'device-profile': args['device-profile'],
    'cpu-load-threads': args['cpu-load-threads'],
    'memory-pressure-mb': args['memory-pressure-mb'],
    'storage-latency-ms': args['storage-latency-ms'],
  });
}

export function perfCapRush(args: PerfSurfaceArgs): CliReport {
  return capRushBenchmark({
    samples: args.samples,
    policy: args.policy,
    baseline:
      args['cap-rush-baseline'] ??
      (existsSync(DEFAULT_CAP_RUSH_BASELINE) ? DEFAULT_CAP_RUSH_BASELINE : undefined),
    'write-baseline': args['write-baseline'],
  });
}

export function perfUniverse(args: PerfSurfaceArgs): CliReport {
  return universeBenchmark({
    samples: args.samples,
    baseline:
      args.baseline ??
      (existsSync(DEFAULT_UNIVERSE_BASELINE) ? DEFAULT_UNIVERSE_BASELINE : undefined),
    'write-baseline': args['write-baseline'],
    manifest: args.manifest,
    teams: args.teams,
  });
}

export function perfProjection(args: PerfSurfaceArgs): CliReport {
  return projectionBenchmark({
    manifest: args.manifest ?? null,
    model: args.model ?? null,
    era: args.era ?? null,
    samples: args.samples ?? null,
    verbose: false,
  });
}

export function perfLatency(args: { run?: boolean; 'latency-path'?: string }): CliReport {
  const failures: string[] = [];
  const details: string[] = [];
  if (args.run === true) {
    const script = resolve(REPO_ROOT, 'tools/latency-harness/scripts/run.ts');
    const run = spawnSync('bun', [script], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: process.env,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (run.status !== 0) {
      const tail = `${run.stdout}${run.stderr}`.trim().split(/\r?\n/).filter(Boolean).slice(-8);
      failures.push(`latency harness run failed (exit ${String(run.status)})`);
      details.push(...tail);
    }
  }
  const summary = readLatencySummary(args['latency-path']);
  for (const track of summary.tracks) {
    details.push(
      `${track.transport} pairs=${String(track.roomPairs)}: client-to-client median ${track.clientToClientMedianMs.toFixed(2)} ms · p95 ${track.clientToClientP95Ms.toFixed(2)} ms`,
    );
  }
  const pass = summary.available && failures.length === 0;
  if (!summary.available && failures.length === 0) {
    failures.push(summary.detail);
  }
  const payload = perfLatencyReportSchema.parse({
    schemaVersion: 1,
    command: 'perf latency',
    generatedAt: summary.generatedAt,
    detail: summary.detail,
    tracks: summary.tracks,
    pass,
  });
  return makeReport('perf latency', { run: args.run === true }, { failures, details, payload });
}

function firstTimingLine(details: readonly string[]): string {
  return details.find((d) => /ms\b/.test(d)) ?? 'projection benchmark completed';
}

function baselineStatusOf(report: CliReport): PerfReport['sections'][number]['baselineStatus'] {
  const payload = report.payload as { baselineComparison?: { status?: string } } | undefined;
  const status = payload?.baselineComparison?.status;
  if (status === 'matched' || status === 'skipped-fingerprint' || status === 'regressed')
    return status;
  if (status === 'not-requested') return 'not-requested';
  return 'unavailable';
}

export function perfReport(args: {
  samples?: string;
  baseline?: string;
  'write-baseline'?: string;
  'cap-rush-baseline'?: string;
  'latency-path'?: string;
  projection?: boolean;
  harness?: boolean;
  universe?: boolean;
  'device-profile'?: string;
  'cpu-load-threads'?: string;
  'memory-pressure-mb'?: string;
  'storage-latency-ms'?: string;
}): CliReport {
  const samples = parseCount(args.samples, '--samples', 50);
  const engineBaseline = args.baseline ?? defaultEngineBaseline(args['device-profile']);
  const capRushBaseline =
    args['cap-rush-baseline'] ??
    (existsSync(DEFAULT_CAP_RUSH_BASELINE) ? DEFAULT_CAP_RUSH_BASELINE : undefined);

  const failures: string[] = [];
  const details: string[] = [];
  const sections: PerfReport['sections'] = [];

  const engine = benchmark({
    samples: String(samples),
    baseline: engineBaseline,
    'write-baseline': args['write-baseline'],
    'device-profile': args['device-profile'],
    'cpu-load-threads': args['cpu-load-threads'],
    'memory-pressure-mb': args['memory-pressure-mb'],
    'storage-latency-ms': args['storage-latency-ms'],
  });
  const enginePayload = engine.payload as
    { singleGame?: { medianMs: number }; challenge82?: { medianMs: number } } | undefined;
  sections.push({
    id: 'engine-benchmark',
    ok: engine.ok,
    headline:
      enginePayload?.singleGame !== undefined && enginePayload.challenge82 !== undefined
        ? `single game median ${enginePayload.singleGame.medianMs.toFixed(2)} ms · 82-game median ${enginePayload.challenge82.medianMs.toFixed(2)} ms`
        : 'engine benchmark produced no timings',
    baselineStatus: baselineStatusOf(engine),
  });
  if (!engine.ok) failures.push(...engine.failures.map((f) => `engine-benchmark: ${f}`));
  details.push(...engine.details.map((d) => `engine-benchmark: ${d}`));

  const capRush = capRushBenchmark({
    samples: String(Math.min(samples, 20)),
    baseline: capRushBaseline,
  });
  const capPayload = capRush.payload as
    { policies?: Array<{ policy: string; phases: { total: { medianMs: number } } }> } | undefined;
  const capHeadline = capPayload?.policies?.[0];
  sections.push({
    id: 'cap-rush-benchmark',
    ok: capRush.ok,
    headline:
      capHeadline !== undefined
        ? `cap-rush total median ${capHeadline.phases.total.medianMs.toFixed(2)} ms (${capHeadline.policy})`
        : 'cap-rush benchmark produced no timings',
    baselineStatus: baselineStatusOf(capRush),
  });
  if (!capRush.ok) failures.push(...capRush.failures.map((f) => `cap-rush-benchmark: ${f}`));
  details.push(...capRush.details.map((d) => `cap-rush-benchmark: ${d}`));

  if (args.universe === true) {
    const universe = perfUniverse({ samples: String(Math.min(samples, 3)) });
    const universePayload = universe.payload as
      | {
          phases: { seasonTotal: { medianMs: number }; createLeague: { medianMs: number } };
          saveSizeBytes: { medianBytes: number };
        }
      | undefined;
    sections.push({
      id: 'universe-benchmark',
      ok: universe.ok,
      headline:
        universePayload !== undefined
          ? `franchise universe season median ${universePayload.phases.seasonTotal.medianMs.toFixed(2)} ms · create league ${universePayload.phases.createLeague.medianMs.toFixed(2)} ms · save ${(universePayload.saveSizeBytes.medianBytes / 1024).toFixed(0)} KB`
          : 'franchise universe benchmark produced no timings',
      baselineStatus: baselineStatusOf(universe),
    });
    if (!universe.ok) failures.push(...universe.failures.map((f) => `universe-benchmark: ${f}`));
    details.push(...universe.details.map((d) => `universe-benchmark: ${d}`));
  }

  if (args.projection === true) {
    const projection = perfProjection({ samples: args.samples });
    sections.push({
      id: 'projection-benchmark',
      ok: projection.ok,
      headline: firstTimingLine(projection.details),
      baselineStatus: baselineStatusOf(projection),
    });
    if (!projection.ok)
      failures.push(...projection.failures.map((f) => `projection-benchmark: ${f}`));
    details.push(...projection.details.map((d) => `projection-benchmark: ${d}`));
  }

  if (args.harness === true) {
    const harness = perfHarness({});
    const harnessPayload = harness.payload as
      | {
          source: { available: boolean };
          totals: { taskMs: number; criticalPathMs: number; failed: number };
          slowestTasks: Array<{ label: string; ms: number }>;
          pass: boolean;
        }
      | undefined;
    const slowest = harnessPayload?.slowestTasks[0];
    sections.push({
      id: 'harness-audit',
      ok: harnessPayload?.pass ?? false,
      headline:
        harnessPayload?.source.available === true
          ? `verify wall ${fmtDuration(harnessPayload.totals.criticalPathMs)} · summed task time ${fmtDuration(harnessPayload.totals.taskMs)} · ${String(harnessPayload.totals.failed)} failed task(s)${
              slowest !== undefined ? ` · slowest ${slowest.label} ${fmtDuration(slowest.ms)}` : ''
            }`
          : 'no recorded verify report (run bun run verify:ci or perf harness --run)',
      baselineStatus: baselineStatusOf(harness),
    });
    if (!harness.ok) failures.push(...harness.failures.map((f) => `harness-audit: ${f}`));
    details.push(
      ...harness.details
        .filter(
          (d) =>
            d.startsWith('phase ') ||
            d.startsWith('slowest task:') ||
            d.startsWith('recommendation:'),
        )
        .slice(0, 16)
        .map((d) => `harness-audit: ${d}`),
    );
  }

  const latency = readLatencySummary(args['latency-path']);
  for (const track of latency.tracks) {
    details.push(
      `latency ${track.transport} pairs=${String(track.roomPairs)}: client-to-client median ${track.clientToClientMedianMs.toFixed(2)} ms · p95 ${track.clientToClientP95Ms.toFixed(2)} ms`,
    );
  }

  const firstPayload = engine.payload as
    { engineVersion?: string; dataVersion?: string } | undefined;
  const payload = perfReportSchema.parse({
    schemaVersion: 1,
    command: 'perf report',
    engineVersion: firstPayload?.engineVersion ?? 'unknown',
    dataVersion: firstPayload?.dataVersion ?? 'unknown',
    samples,
    sections,
    latency,
    pass: failures.length === 0,
  });
  return makeReport('perf report', { samples }, { failures, details, payload });
}

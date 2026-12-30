import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { parseCount } from '../args.ts';
import { EXIT_USAGE_OR_DATA_ERROR, makeReport, type CliReport } from '../report.ts';
import { perfHarnessReportSchema, type PerfHarnessReport } from '../report-schemas.ts';
import { REPO_ROOT } from './data-loader.ts';

export const BUN_TIMINGS_FILENAME = '.bun-test-timings.json';
export const DEFAULT_HARNESS_BASELINE_FILENAME = 'perf-harness-baseline.json';
const TEST_WORKERS = 3;
const MAX_RECOMMENDATIONS = 12;

export interface HarnessEnvironment {
  runtime: string;
  platform: string;
  arch: string;
  cpus: number;
  fingerprint: string;
}

export interface NormalizedVerifyTask {
  label: string;
  ok: boolean;
  ms: number;
  startOffsetMs?: number;
  endOffsetMs?: number;
}

export interface NormalizedVerifyReport {
  base: string | null;
  mode: { all: boolean; fast: boolean; fix: boolean; typeLint: boolean };
  wallMs?: number;
  generatedAt?: string;
  results: NormalizedVerifyTask[];
}

export interface HarnessPackageInput {
  dir: string;
  timings: Record<string, number> | null;
  eslintCache: boolean;
  typeLintCache: boolean;
  tsbuildinfo: boolean;
}

function finiteNonnegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function parseVerifyReport(raw: unknown): NormalizedVerifyReport {
  const source = (raw ?? {}) as Record<string, unknown>;
  const rawResults = Array.isArray(source.results) ? source.results : [];
  const results: NormalizedVerifyTask[] = [];
  for (const entry of rawResults) {
    if (entry === null || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.label !== 'string' || record.label === '') continue;
    const ms = finiteNonnegative(record.ms);
    if (ms === undefined) continue;
    const ok = typeof record.ok === 'boolean' ? record.ok : record.status === 0;
    const task: NormalizedVerifyTask = { label: record.label, ok, ms };
    const startOffsetMs = finiteNonnegative(record.startOffsetMs);
    const endOffsetMs = finiteNonnegative(record.endOffsetMs);
    if (startOffsetMs !== undefined) task.startOffsetMs = startOffsetMs;
    if (endOffsetMs !== undefined) task.endOffsetMs = endOffsetMs;
    results.push(task);
  }
  const wallMs = finiteNonnegative(source.wallMs);
  return {
    base: typeof source.base === 'string' ? source.base : null,
    mode: {
      all: source.all === true,
      fast: source.fast === true,
      fix: source.fix === true,
      typeLint: source.typeLint === true,
    },
    ...(wallMs !== undefined ? { wallMs } : {}),
    ...(typeof source.generatedAt === 'string' ? { generatedAt: source.generatedAt } : {}),
    results,
  };
}

export function parseBunTimings(raw: unknown): Record<string, number> {
  const wrapped = raw !== null && typeof raw === 'object' && ('files' in raw || 'version' in raw);
  const files = wrapped ? (raw as { files?: unknown }).files : raw;
  if (files === null || typeof files !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [file, value] of Object.entries(files)) {
    const ms = finiteNonnegative(value);
    if (ms !== undefined) out[file] = ms;
  }
  return out;
}

export function phaseOfLabel(label: string): { id: string; dir: string | null } {
  if (label === 'format' || label === 'fix:format') return { id: 'format', dir: null };
  const separator = label.indexOf(':');
  if (separator < 0) return { id: 'other', dir: null };
  const dir = label.slice(0, separator);
  const rest = label.slice(separator + 1);
  if (rest.startsWith('test')) return { id: 'test', dir };
  if (rest === 'check') return { id: 'check', dir };
  if (rest.startsWith('lint:type')) return { id: 'lint:type', dir };
  if (rest.startsWith('lint')) return { id: 'lint', dir };
  return { id: 'other', dir };
}

/** Longest-processing-time makespan: greedy assignment onto `workers` lanes. */
export function greedyMakespan(durations: readonly number[], workers: number): number {
  const lanes = Array.from({ length: Math.max(1, workers) }, () => 0);
  const sorted = [...durations].sort((a, b) => b - a);
  for (const duration of sorted) {
    let lightest = 0;
    for (let i = 1; i < lanes.length; i += 1) {
      if ((lanes[i] ?? 0) < (lanes[lightest] ?? 0)) lightest = i;
    }
    lanes[lightest] = (lanes[lightest] ?? 0) + duration;
  }
  return Math.max(0, ...lanes);
}

export function fmtDuration(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

export function harnessEnvironment(): HarnessEnvironment {
  const bunVersion = (globalThis as { Bun?: { version: string } }).Bun?.version;
  const runtime = bunVersion ?? process.version;
  const platform = process.platform;
  const arch = process.arch;
  const cpuCount = cpus().length;
  return {
    runtime,
    platform,
    arch,
    cpus: cpuCount,
    fingerprint: [runtime, platform, arch, String(cpuCount)].join('|'),
  };
}

export function workspacePackageDirs(root: string = REPO_ROOT): string[] {
  let patterns: string[] = [];
  try {
    const rootPackage = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      workspaces?: { packages?: string[] } | string[];
    };
    patterns = Array.isArray(rootPackage.workspaces)
      ? rootPackage.workspaces
      : (rootPackage.workspaces?.packages ?? []);
  } catch {
    return [];
  }
  const dirs: string[] = [];
  for (const pattern of patterns) {
    const [parent, childPattern] = pattern.split('/');
    if (parent === undefined || childPattern !== '*') continue;
    const parentPath = join(root, parent);
    if (!existsSync(parentPath)) continue;
    for (const entry of readdirSync(parentPath, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(`${parent}/${entry.name}`);
    }
  }
  return dirs;
}

export function discoverHarnessPackages(root: string = REPO_ROOT): HarnessPackageInput[] {
  return workspacePackageDirs(root).map((dir) => {
    const abs = join(root, dir);
    let timings: Record<string, number> | null = null;
    const timingsPath = join(abs, BUN_TIMINGS_FILENAME);
    if (existsSync(timingsPath)) {
      try {
        timings = parseBunTimings(JSON.parse(readFileSync(timingsPath, 'utf8')) as unknown);
      } catch {
        timings = null;
      }
    }
    let tsbuildinfo = false;
    try {
      tsbuildinfo = readdirSync(abs, { withFileTypes: true }).some(
        (entry) => entry.isFile() && entry.name.endsWith('.tsbuildinfo'),
      );
    } catch {
      tsbuildinfo = false;
    }
    return {
      dir,
      timings,
      eslintCache: existsSync(join(abs, '.eslintcache')),
      typeLintCache: existsSync(join(abs, '.eslintcache.typecheck')),
      tsbuildinfo,
    };
  });
}

const SLOW_TEST_FILE_MS = 5000;
const TEST_HINT =
  'split its slowest files (see slowest test files) or confirm --changed scoping covers the run';
const CHECK_HINT = 'cold typecheck: keep the incremental tsbuildinfo cache warm/restored';
const LINT_HINT = 'cold lint: keep .eslintcache warm/restored (see CI cache keys)';
const FORMAT_HINT = 'formatter over the whole tree; prefer bun fmt --changed';

function recommendForTask(label: string, phase: string, sharePct: number, ms: number): string {
  const hint =
    phase === 'test'
      ? TEST_HINT
      : phase === 'check'
        ? CHECK_HINT
        : phase.startsWith('lint')
          ? LINT_HINT
          : phase === 'format'
            ? FORMAT_HINT
            : 'inspect that step directly';
  return `${label} alone is ${sharePct.toFixed(1)}% of summed task time (${fmtDuration(ms)}): ${hint}`;
}

export function analyzeHarness(input: {
  report: NormalizedVerifyReport;
  packages: HarnessPackageInput[];
  environment: HarnessEnvironment;
  sourcePath: string;
  sourceDetail: string;
  top: number;
}): PerfHarnessReport {
  const { report } = input;
  const tasks = report.results.map((task) => ({ ...task, ...phaseOfLabel(task.label) }));
  const taskMsTotal = tasks.reduce((sum, task) => sum + task.ms, 0);
  const passed = tasks.filter((task) => task.ok).length;
  const failed = tasks.length - passed;

  const phaseMap = new Map<string, { taskMs: number; taskCount: number; failures: number }>();
  for (const task of tasks) {
    const phase = phaseMap.get(task.id) ?? { taskMs: 0, taskCount: 0, failures: 0 };
    phase.taskMs += task.ms;
    phase.taskCount += 1;
    if (!task.ok) phase.failures += 1;
    phaseMap.set(task.id, phase);
  }
  const phases = [...phaseMap.entries()]
    .map(([id, phase]) => ({
      id,
      taskMs: Math.round(phase.taskMs),
      sharePct: taskMsTotal > 0 ? (phase.taskMs / taskMsTotal) * 100 : 0,
      taskCount: phase.taskCount,
      failures: phase.failures,
    }))
    .sort((a, b) => b.taskMs - a.taskMs || a.id.localeCompare(b.id));

  const hasOffsets = tasks.every(
    (task) => task.startOffsetMs !== undefined && task.endOffsetMs !== undefined,
  );
  let criticalPathMs: number;
  let criticalPathSource: PerfHarnessReport['source']['criticalPathSource'];
  if (report.wallMs !== undefined) {
    criticalPathMs = report.wallMs;
    criticalPathSource = 'measured-wall';
  } else if (hasOffsets && tasks.length > 0) {
    criticalPathMs = Math.max(...tasks.map((task) => task.endOffsetMs ?? 0));
    criticalPathSource = 'measured-offsets';
  } else {
    const formatMs = tasks.filter((t) => t.id === 'format').reduce((s, t) => s + t.ms, 0);
    const staticMax = Math.max(
      0,
      ...tasks
        .filter((t) => t.id === 'check' || t.id.startsWith('lint') || t.id === 'other')
        .map((t) => t.ms),
    );
    const testMakespan = greedyMakespan(
      tasks.filter((t) => t.id === 'test').map((t) => t.ms),
      TEST_WORKERS,
    );
    criticalPathMs = formatMs + staticMax + testMakespan;
    criticalPathSource = 'estimated';
  }

  const packageInputs = new Map(input.packages.map((pkg) => [pkg.dir, pkg]));
  const dirs = new Set<string>();
  for (const task of tasks) if (task.dir !== null) dirs.add(task.dir);
  for (const pkg of input.packages) if (pkg.timings !== null) dirs.add(pkg.dir);

  const testTaskDurations = tasks.filter((t) => t.id === 'test').map((t) => t.ms);
  const testWindow =
    testTaskDurations.length > 0 &&
    tasks
      .filter((t) => t.id === 'test')
      .every((t) => t.startOffsetMs !== undefined && t.endOffsetMs !== undefined)
      ? Math.max(...tasks.filter((t) => t.id === 'test').map((t) => t.endOffsetMs ?? 0)) -
        Math.min(...tasks.filter((t) => t.id === 'test').map((t) => t.startOffsetMs ?? 0))
      : greedyMakespan(testTaskDurations, TEST_WORKERS);

  const packages = [...dirs].sort().map((dir) => {
    const own = tasks.filter((task) => task.dir === dir);
    const timings = packageInputs.get(dir)?.timings ?? null;
    const timingEntries = timings ? Object.entries(timings) : [];
    const slowestFile = timingEntries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    const slowest = own.sort((a, b) => b.ms - a.ms || a.label.localeCompare(b.label))[0];
    return {
      dir,
      taskMs: Math.round(own.reduce((sum, task) => sum + task.ms, 0)),
      testMs: Math.round(own.filter((t) => t.id === 'test').reduce((s, t) => s + t.ms, 0)),
      checkMs: Math.round(own.filter((t) => t.id === 'check').reduce((s, t) => s + t.ms, 0)),
      lintMs: Math.round(own.filter((t) => t.id.startsWith('lint')).reduce((s, t) => s + t.ms, 0)),
      failures: own.filter((t) => !t.ok).length,
      slowestTaskLabel: slowest?.label ?? null,
      slowestTaskMs: slowest ? Math.round(slowest.ms) : 0,
      eslintCache: packageInputs.get(dir)?.eslintCache ?? false,
      typeLintCache: packageInputs.get(dir)?.typeLintCache ?? false,
      tsbuildinfo: packageInputs.get(dir)?.tsbuildinfo ?? false,
      timingsFiles: timingEntries.length,
      slowestTestFile: slowestFile ? `${dir}/${slowestFile[0]}` : null,
      slowestTestFileMs: slowestFile ? Math.round(slowestFile[1]) : 0,
    };
  });
  packages.sort((a, b) => b.taskMs - a.taskMs || a.dir.localeCompare(b.dir));

  const slowestTasks = [...tasks]
    .sort((a, b) => b.ms - a.ms || a.label.localeCompare(b.label))
    .slice(0, input.top)
    .map((task) => ({
      label: task.label,
      ms: Math.round(task.ms),
      ok: task.ok,
      phase: task.id,
    }));

  const slowestTestFiles = input.packages
    .flatMap((pkg) =>
      pkg.timings === null
        ? []
        : Object.entries(pkg.timings).map(([file, ms]) => ({
            packageDir: pkg.dir,
            file,
            ms: Math.round(ms),
          })),
    )
    .sort(
      (a, b) =>
        b.ms - a.ms || `${a.packageDir}/${a.file}`.localeCompare(`${b.packageDir}/${b.file}`),
    )
    .slice(0, input.top);

  const recommendations: string[] = [];
  if (failed > 0) {
    const worstFailing = tasks.filter((task) => !task.ok).sort((a, b) => b.ms - a.ms)[0];
    recommendations.push(
      `Fix the ${String(failed)} failing verify task(s) first${
        worstFailing
          ? ` (slowest failing: ${worstFailing.label}, ${fmtDuration(worstFailing.ms)})`
          : ''
      }; their timings are included below.`,
    );
  }
  const dominantPhase = phases[0];
  if (dominantPhase && dominantPhase.sharePct >= 35 && taskMsTotal > 0) {
    const slowestInPhase = tasks
      .filter((task) => task.id === dominantPhase.id)
      .sort((a, b) => b.ms - a.ms)[0];
    recommendations.push(
      `The ${dominantPhase.id} phase is ${dominantPhase.sharePct.toFixed(1)}% of summed task time — the biggest lever${
        slowestInPhase
          ? `: ${recommendForTask(slowestInPhase.label, slowestInPhase.id, (slowestInPhase.ms / taskMsTotal) * 100, slowestInPhase.ms)}`
          : '.'
      }`,
    );
  } else if (slowestTasks[0] && taskMsTotal > 0) {
    const slowest = slowestTasks[0];
    const share = (slowest.ms / taskMsTotal) * 100;
    if (share >= 20) {
      recommendations.push(recommendForTask(slowest.label, slowest.phase, share, slowest.ms));
    }
  }
  for (const file of slowestTestFiles
    .filter((entry) => entry.ms >= SLOW_TEST_FILE_MS)
    .slice(0, 2)) {
    recommendations.push(
      `Slowest test file ${file.packageDir}/${file.file} took ${fmtDuration(file.ms)} in the last recorded run — split or shard it; --parallel with --timings already starts slowest files first.`,
    );
  }
  const testTaskList = tasks.filter((task) => task.id === 'test');
  const testSum = testTaskList.reduce((sum, task) => sum + task.ms, 0);
  if (testTaskList.length >= 3 && testSum > 0 && testWindow > 0) {
    const ratio = testSum / testWindow;
    if (ratio < 1.4) {
      const slowestTest = [...testTaskList].sort((a, b) => b.ms - a.ms)[0];
      recommendations.push(
        `Test tasks barely overlap (summed ${fmtDuration(testSum)} vs ~${fmtDuration(testWindow)} window, ${ratio.toFixed(1)}x) — ${slowestTest?.label ?? 'one package'} dominates the ${String(TEST_WORKERS)}-worker pool; splitting its suite would balance the pool.`,
      );
    }
  }
  for (const pkg of packages
    .filter((entry) => entry.testMs > 0 && entry.timingsFiles === 0)
    .slice(0, 3)) {
    recommendations.push(
      `${pkg.dir} recorded test time but has no ${BUN_TIMINGS_FILENAME} — run its test:run/test:changed once (scripts now pass --timings/--update-timings) to record per-file durations.`,
    );
  }
  for (const pkg of packages
    .filter((entry) => entry.lintMs > 0 && !entry.eslintCache)
    .slice(0, 3)) {
    recommendations.push(
      `${pkg.dir} ran lint with no .eslintcache present — cold lint every run until the cache is written/restored (locally by eslint --cache, in CI by the verify cache).`,
    );
  }
  for (const pkg of packages
    .filter((entry) => entry.checkMs > 0 && !entry.tsbuildinfo)
    .slice(0, 3)) {
    recommendations.push(
      `${pkg.dir} ran check with no tsbuildinfo present — cold typecheck; keep the incremental build info (local runs and the CI cache both preserve it).`,
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      'No dominant harness hotspot: no phase, task, test file, or cache gap crosses the audit thresholds — re-run after the next slow verify to confirm.',
    );
  }

  return perfHarnessReportSchema.parse({
    schemaVersion: 1,
    command: 'perf harness',
    environment: input.environment,
    source: {
      path: input.sourcePath,
      available: true,
      detail: input.sourceDetail,
      base: report.base,
      mode: report.mode,
      wallMs: Math.round(report.wallMs ?? criticalPathMs),
      criticalPathSource,
    },
    totals: {
      taskMs: Math.round(taskMsTotal),
      criticalPathMs: Math.round(criticalPathMs),
      taskCount: tasks.length,
      passed,
      failed,
    },
    phases,
    packages,
    slowestTasks,
    slowestTestFiles,
    recommendations: recommendations.slice(0, MAX_RECOMMENDATIONS),
    baselineComparison: {
      status: 'not-requested',
      fingerprintMatched: false,
      baselineFingerprint: null,
      regressions: [],
      deltas: [],
    },
    pass: true,
  });
}

const PHASE_NOISE_MS: Record<string, number> = {
  format: 250,
  check: 1000,
  lint: 1500,
  'lint:type': 1000,
  test: 2000,
  other: 1000,
};

export function compareHarnessBaseline(
  current: PerfHarnessReport,
  baseline: PerfHarnessReport,
): {
  comparison: PerfHarnessReport['baselineComparison'];
  failures: string[];
  details: string[];
} {
  const details: string[] = [];
  const skipped = (status: 'skipped-fingerprint', detail: string) => {
    details.push(detail);
    return {
      comparison: {
        status,
        fingerprintMatched: false,
        baselineFingerprint: baseline.environment.fingerprint,
        regressions: [],
        deltas: [],
      },
      failures: [] as string[],
      details,
    };
  };
  if (baseline.environment.fingerprint !== current.environment.fingerprint) {
    return skipped(
      'skipped-fingerprint',
      'baseline comparison skipped: environment fingerprint does not match (harness baselines are per-machine; regenerate with --write-baseline)',
    );
  }
  const modeOf = (report: PerfHarnessReport) => JSON.stringify(report.source.mode);
  if (modeOf(baseline) !== modeOf(current)) {
    return skipped(
      'skipped-fingerprint',
      `baseline comparison skipped: baseline recorded a different verify mode (${modeOf(baseline)}) than this run (${modeOf(current)})`,
    );
  }
  details.push('baseline environment fingerprint and verify mode matched');
  const metrics: Array<{ id: string; label: string; noiseMs: number; cur: number; base: number }> =
    [
      {
        id: 'total',
        label: 'total task time',
        noiseMs: 2000,
        cur: current.totals.taskMs,
        base: baseline.totals.taskMs,
      },
      {
        id: 'critical-path',
        label: 'critical path',
        noiseMs: 2000,
        cur: current.totals.criticalPathMs,
        base: baseline.totals.criticalPathMs,
      },
    ];
  const baselinePhases = new Map(baseline.phases.map((phase) => [phase.id, phase.taskMs]));
  for (const phase of current.phases) {
    const base = baselinePhases.get(phase.id);
    if (base === undefined) continue;
    metrics.push({
      id: `phase:${phase.id}`,
      label: `${phase.id} phase`,
      noiseMs: PHASE_NOISE_MS[phase.id] ?? 1000,
      cur: phase.taskMs,
      base,
    });
  }
  const failures: string[] = [];
  const regressions: PerfHarnessReport['baselineComparison']['regressions'] = [];
  const deltas: PerfHarnessReport['baselineComparison']['deltas'] = [];
  for (const metric of metrics) {
    const deltaMs = metric.cur - metric.base;
    const deltaPct = metric.base >= 500 ? (deltaMs / metric.base) * 100 : 0;
    const delta = {
      metric: metric.id,
      label: metric.label,
      baselineMs: metric.base,
      currentMs: metric.cur,
      deltaMs,
      deltaPct,
    };
    deltas.push(delta);
    details.push(
      `delta ${metric.label}: ${fmtDuration(metric.base)} → ${fmtDuration(metric.cur)} (${deltaMs >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%)`,
    );
    if (deltaPct > 25 && deltaMs > metric.noiseMs) {
      regressions.push(delta);
      failures.push(
        `${metric.label} regressed from ${fmtDuration(metric.base)} to ${fmtDuration(metric.cur)} (+${deltaPct.toFixed(1)}%)`,
      );
    }
  }
  return {
    comparison: {
      status: regressions.length > 0 ? 'regressed' : 'matched',
      fingerprintMatched: true,
      baselineFingerprint: baseline.environment.fingerprint,
      regressions,
      deltas,
    },
    failures,
    details,
  };
}

export interface PerfHarnessArgs {
  run?: boolean;
  'verify-report'?: string;
  baseline?: string;
  'write-baseline'?: string;
  top?: string;
  root?: string;
}

function resolveAgainst(root: string, value: string): string {
  return isAbsolute(value) ? value : resolve(root, value);
}

export function perfHarness(args: PerfHarnessArgs): CliReport {
  const root = args.root ? resolveAgainst(REPO_ROOT, args.root) : REPO_ROOT;
  const reportPath = args['verify-report']
    ? resolveAgainst(root, args['verify-report'])
    : join(root, '.verify-report.json');
  const parsedTop = args.top === undefined ? 10 : parseCount(args.top, '--top', 10);
  const top = parsedTop === 0 ? 10 : parsedTop;
  const failures: string[] = [];
  const details: string[] = [];

  if (args.run === true) {
    const runStartedAt = Date.now();
    const run = spawnSync(
      'bun',
      [join(REPO_ROOT, 'scripts/verify-agent.mjs'), '--all', '--json', reportPath],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
    );
    if (run.status !== 0) {
      const tail = `${run.stdout ?? ''}${run.stderr ?? ''}`
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .slice(-8);
      failures.push(`verify run failed (exit ${String(run.status)})`);
      details.push(...tail);
      if (existsSync(reportPath)) {
        try {
          if (statSync(reportPath).mtimeMs < runStartedAt) {
            details.push(
              'warning: verify report predates this run (verify may have stopped before writing)',
            );
          }
        } catch {
          // Report readability is handled below.
        }
      }
    }
  }

  const environment = harnessEnvironment();
  let payload: PerfHarnessReport;
  if (!existsSync(reportPath)) {
    const detail =
      'no verify report yet; run bun run verify:ci (or perf harness --run) first — it writes .verify-report.json';
    failures.push(detail);
    payload = perfHarnessReportSchema.parse({
      schemaVersion: 1,
      command: 'perf harness',
      environment,
      source: {
        path: reportPath,
        available: false,
        detail,
        base: null,
        mode: { all: false, fast: false, fix: false, typeLint: false },
        wallMs: 0,
        criticalPathSource: 'unavailable',
      },
      totals: { taskMs: 0, criticalPathMs: 0, taskCount: 0, passed: 0, failed: 0 },
      phases: [],
      packages: [],
      slowestTasks: [],
      slowestTestFiles: [],
      recommendations: [
        'Run bun run verify:ci (or perf harness --run) to record a verify report, then re-run perf harness.',
      ],
      baselineComparison: {
        status: 'not-requested',
        fingerprintMatched: false,
        baselineFingerprint: null,
        regressions: [],
        deltas: [],
      },
      pass: false,
    });
    return makeReport(
      'perf harness',
      { run: args.run === true, top },
      { failures, details, payload },
    );
  }

  let report: NormalizedVerifyReport;
  try {
    report = parseVerifyReport(JSON.parse(readFileSync(reportPath, 'utf8')) as unknown);
  } catch (error) {
    failures.push(`verify report unreadable: ${(error as Error).message}`);
    return makeReport(
      'perf harness',
      { run: args.run === true, top },
      { failures, details, exitCode: EXIT_USAGE_OR_DATA_ERROR },
    );
  }
  if (report.results.length === 0) {
    failures.push('verify report contains no task results; re-run bun run verify:ci');
    return makeReport(
      'perf harness',
      { run: args.run === true, top },
      { failures, details, exitCode: EXIT_USAGE_OR_DATA_ERROR },
    );
  }

  payload = analyzeHarness({
    report,
    packages: discoverHarnessPackages(root),
    environment,
    sourcePath: reportPath,
    sourceDetail: report.generatedAt
      ? `recorded ${report.generatedAt} by scripts/verify-agent.mjs`
      : 'recorded by scripts/verify-agent.mjs (no generatedAt in report)',
    top,
  });

  details.push(
    `verify report: ${reportPath} · wall ${fmtDuration(payload.source.wallMs)} · summed task time ${fmtDuration(payload.totals.taskMs)} across ${String(payload.totals.taskCount)} tasks · critical path ${fmtDuration(payload.totals.criticalPathMs)} (${payload.source.criticalPathSource})`,
  );
  for (const phase of payload.phases) {
    details.push(
      `phase ${phase.id}: ${fmtDuration(phase.taskMs)} (${phase.sharePct.toFixed(1)}%, ${String(phase.taskCount)} tasks${phase.failures > 0 ? `, ${String(phase.failures)} failed` : ''})`,
    );
  }
  for (const task of payload.slowestTasks.slice(0, 5)) {
    details.push(`slowest task: ${task.label} ${fmtDuration(task.ms)}${task.ok ? '' : ' FAIL'}`);
  }
  if (payload.slowestTestFiles.length > 0) {
    for (const file of payload.slowestTestFiles.slice(0, 5)) {
      details.push(`slowest test file: ${file.packageDir}/${file.file} ${fmtDuration(file.ms)}`);
    }
  } else if (payload.packages.some((pkg) => pkg.testMs > 0)) {
    details.push(
      `bun timings: no ${BUN_TIMINGS_FILENAME} found — run a package test:run/test:changed (wired with --timings/--update-timings) to record per-file durations`,
    );
  }
  const coldLint = payload.packages.filter((pkg) => pkg.lintMs > 0 && !pkg.eslintCache);
  if (coldLint.length > 0) {
    details.push(`cold lint (no .eslintcache): ${coldLint.map((pkg) => pkg.dir).join(', ')}`);
  }
  const coldCheck = payload.packages.filter((pkg) => pkg.checkMs > 0 && !pkg.tsbuildinfo);
  if (coldCheck.length > 0) {
    details.push(`cold check (no tsbuildinfo): ${coldCheck.map((pkg) => pkg.dir).join(', ')}`);
  }
  if (payload.totals.failed > 0) {
    details.push(
      `note: ${String(payload.totals.failed)} verify task(s) failed in the recorded run; timings are still audited (verify itself gates pass/fail)`,
    );
  }

  if (args['write-baseline']) {
    const path = resolveAgainst(root, args['write-baseline']);
    try {
      writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      details.push(`baseline written to ${path}`);
    } catch (error) {
      return makeReport(
        'perf harness',
        { run: args.run === true, top },
        {
          failures: [`cannot write baseline ${path}: ${(error as Error).message}`],
          details,
          exitCode: EXIT_USAGE_OR_DATA_ERROR,
          payload,
        },
      );
    }
  }

  const baselinePath =
    args.baseline !== undefined
      ? resolveAgainst(root, args.baseline)
      : existsSync(join(root, DEFAULT_HARNESS_BASELINE_FILENAME))
        ? join(root, DEFAULT_HARNESS_BASELINE_FILENAME)
        : undefined;
  if (baselinePath !== undefined) {
    let baseline: PerfHarnessReport;
    try {
      baseline = perfHarnessReportSchema.parse(
        JSON.parse(readFileSync(baselinePath, 'utf8')) as unknown,
      );
    } catch (error) {
      return makeReport(
        'perf harness',
        { run: args.run === true, top, baseline: baselinePath },
        {
          failures: [`cannot read harness baseline ${baselinePath}: ${(error as Error).message}`],
          details,
          exitCode: EXIT_USAGE_OR_DATA_ERROR,
          payload,
        },
      );
    }
    const comparison = compareHarnessBaseline(payload, baseline);
    payload = { ...payload, baselineComparison: comparison.comparison };
    details.push(...comparison.details);
    failures.push(...comparison.failures);
    if (comparison.comparison.regressions.length > 0) {
      const labels = comparison.comparison.regressions.map((entry) => entry.label).join(', ');
      payload = {
        ...payload,
        recommendations: [
          `Address the harness regression (${labels}) before adding new verify work; compare with the delta lines above.`,
          ...payload.recommendations,
        ].slice(0, MAX_RECOMMENDATIONS),
      };
    }
  }

  for (const recommendation of payload.recommendations) {
    details.push(`recommendation: ${recommendation}`);
  }
  payload = { ...payload, pass: failures.length === 0 && payload.source.available };
  return makeReport(
    'perf harness',
    {
      run: args.run === true,
      top,
      ...(baselinePath !== undefined ? { baseline: baselinePath } : {}),
    },
    { failures, details, payload },
  );
}

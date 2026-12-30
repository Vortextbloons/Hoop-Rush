import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PerfHarnessReport } from '../report-schemas.ts';
import {
  analyzeHarness,
  compareHarnessBaseline,
  fmtDuration,
  greedyMakespan,
  parseBunTimings,
  parseVerifyReport,
  perfHarness,
  phaseOfLabel,
  type HarnessEnvironment,
  type HarnessPackageInput,
  type NormalizedVerifyTask,
} from './perf-harness.ts';

const ENV: HarnessEnvironment = {
  runtime: 'bun-test',
  platform: 'test',
  arch: 'x64',
  cpus: 4,
  fingerprint: 'bun-test|test|x64|4',
};

function analyzeWith(
  results: NormalizedVerifyTask[],
  packages: HarnessPackageInput[] = [],
  reportExtras: { wallMs?: number; mode?: Partial<PerfHarnessReport['source']['mode']> } = {},
): PerfHarnessReport {
  return analyzeHarness({
    report: parseVerifyReport({
      base: 'origin/main',
      wallMs: reportExtras.wallMs,
      ...reportExtras.mode,
      results,
    }),
    packages,
    environment: ENV,
    sourcePath: 'report.json',
    sourceDetail: 'test fixture',
    top: 10,
  });
}

const task = (
  label: string,
  ms: number,
  extra: Partial<NormalizedVerifyTask> = {},
): NormalizedVerifyTask => ({ label, ok: true, ms, ...extra });

describe('bun timings parsing', () => {
  test('reads the {version, files} shape bun writes', () => {
    expect(
      parseBunTimings({ version: 1, files: { 'src/a.test.ts': 42, 'src/b.test.ts': 7 } }),
    ).toEqual({ 'src/a.test.ts': 42, 'src/b.test.ts': 7 });
  });

  test('drops non-numeric and negative entries, tolerates flat maps', () => {
    expect(parseBunTimings({ 'a.ts': 3, 'b.ts': 'slow', 'c.ts': -1 })).toEqual({ 'a.ts': 3 });
    expect(parseBunTimings(null)).toEqual({});
    expect(parseBunTimings({ version: 1 })).toEqual({});
  });
});

describe('verify report parsing', () => {
  test('filters invalid results and derives ok from status when absent', () => {
    const report = parseVerifyReport({
      base: 'HEAD',
      all: true,
      results: [
        { label: 'format', ms: 10, status: 0 },
        { label: 'packages/a:check', ms: 20, status: 1 },
        { label: '', ms: 5 },
        { ms: 5 },
        { label: 'broken', ms: 'fast' },
        null,
      ],
    });
    expect(report.base).toBe('HEAD');
    expect(report.mode.all).toBe(true);
    expect(report.results).toEqual([
      { label: 'format', ok: true, ms: 10 },
      { label: 'packages/a:check', ok: false, ms: 20 },
    ]);
  });
});

describe('label phases', () => {
  test('maps verify labels to phases and owning package', () => {
    expect(phaseOfLabel('format')).toEqual({ id: 'format', dir: null });
    expect(phaseOfLabel('apps/web:check')).toEqual({ id: 'check', dir: 'apps/web' });
    expect(phaseOfLabel('packages/engine:lint')).toEqual({ id: 'lint', dir: 'packages/engine' });
    expect(phaseOfLabel('packages/engine:lint:type')).toEqual({
      id: 'lint:type',
      dir: 'packages/engine',
    });
    expect(phaseOfLabel('apps/web:test:changed')).toEqual({ id: 'test', dir: 'apps/web' });
  });
});

describe('greedy makespan', () => {
  test('balances durations across workers (LPT)', () => {
    expect(greedyMakespan([100, 100, 100, 100], 3)).toBe(200);
    expect(greedyMakespan([6000, 4000, 2000], 3)).toBe(6000);
    expect(greedyMakespan([], 3)).toBe(0);
    expect(fmtDuration(9500)).toBe('9.5s');
    expect(fmtDuration(250)).toBe('250ms');
  });
});

describe('harness analysis', () => {
  const packages: HarnessPackageInput[] = [
    {
      dir: 'packages/a',
      timings: { 'src/big.test.ts': 7000, 'src/small.test.ts': 100 },
      eslintCache: true,
      typeLintCache: true,
      tsbuildinfo: true,
    },
    {
      dir: 'packages/b',
      timings: null,
      eslintCache: false,
      typeLintCache: false,
      tsbuildinfo: false,
    },
  ];
  const results = [
    task('format', 100),
    task('packages/a:check', 1000),
    task('packages/b:check', 500),
    task('packages/a:lint', 2000),
    task('packages/b:lint', 3000, { ok: false }),
    task('packages/a:test:run', 4000),
    task('packages/b:test:run', 6000),
    task('packages/c:test:run', 2000),
  ];

  test('ranks phases, packages, tasks, and test files with an estimated critical path', () => {
    const report = analyzeWith(results, packages);
    expect(report.totals).toEqual({
      taskMs: 18600,
      criticalPathMs: 9100,
      taskCount: 8,
      passed: 7,
      failed: 1,
    });
    expect(report.source.criticalPathSource).toBe('estimated');
    expect(report.phases[0]?.id).toBe('test');
    expect(report.phases[0]?.sharePct).toBeCloseTo(64.5, 1);
    expect(report.slowestTasks[0]?.label).toBe('packages/b:test:run');
    expect(report.slowestTestFiles[0]).toEqual({
      packageDir: 'packages/a',
      file: 'src/big.test.ts',
      ms: 7000,
    });
    const pkgB = report.packages.find((pkg) => pkg.dir === 'packages/b');
    expect(pkgB?.taskMs).toBe(9500);
    expect(pkgB?.eslintCache).toBe(false);
    expect(pkgB?.timingsFiles).toBe(0);
    const joined = report.recommendations.join('\n');
    expect(joined).toContain('failing verify task');
    expect(joined).toContain('test phase is 64.5%');
    expect(joined).toContain('src/big.test.ts');
    expect(joined).toContain('no .bun-test-timings.json');
    expect(joined).toContain('packages/b ran lint with no .eslintcache');
    expect(joined).toContain('packages/b ran check with no tsbuildinfo');
  });

  test('uses measured wall time when the report carries one', () => {
    const report = analyzeWith(results, packages, { wallMs: 5000 });
    expect(report.source.wallMs).toBe(5000);
    expect(report.source.criticalPathSource).toBe('measured-wall');
    expect(report.totals.criticalPathMs).toBe(5000);
  });

  test('derives the critical path from per-task offsets when wallMs is absent', () => {
    const withOffsets = [
      task('format', 100, { startOffsetMs: 0, endOffsetMs: 100 }),
      task('packages/a:test:run', 4000, { startOffsetMs: 100, endOffsetMs: 4100 }),
    ];
    const report = analyzeWith(withOffsets, []);
    expect(report.source.criticalPathSource).toBe('measured-offsets');
    expect(report.totals.criticalPathMs).toBe(4100);
  });
});

describe('harness baseline comparison', () => {
  const baseResults = [task('format', 100), task('packages/a:test:run', 4000)];
  const slowResults = [task('format', 100), task('packages/a:test:run', 9000)];

  test('flags a >25% phase regression past the noise floor', () => {
    const baseline = analyzeWith(baseResults);
    const current = analyzeWith(slowResults);
    const { comparison, failures } = compareHarnessBaseline(current, baseline);
    expect(comparison.status).toBe('regressed');
    expect(comparison.fingerprintMatched).toBe(true);
    expect(failures.some((line) => line.includes('test phase regressed'))).toBe(true);
    expect(comparison.deltas.some((delta) => delta.metric === 'phase:test')).toBe(true);
  });

  test('identical timings match', () => {
    const { comparison, failures } = compareHarnessBaseline(
      analyzeWith(baseResults),
      analyzeWith(baseResults),
    );
    expect(comparison.status).toBe('matched');
    expect(failures).toEqual([]);
  });

  test('skips on fingerprint or verify-mode mismatch', () => {
    const baseline = analyzeWith(baseResults, [], { mode: { all: true } });
    const foreign = analyzeHarness({
      report: parseVerifyReport({ results: baseResults }),
      packages: [],
      environment: { ...ENV, fingerprint: 'other-machine' },
      sourcePath: 'report.json',
      sourceDetail: 'test fixture',
      top: 10,
    });
    expect(compareHarnessBaseline(foreign, baseline).comparison.status).toBe('skipped-fingerprint');
    const otherMode = analyzeWith(baseResults);
    expect(compareHarnessBaseline(otherMode, baseline).comparison.status).toBe(
      'skipped-fingerprint',
    );
  });
});

describe('perf harness command', () => {
  function fixtureRoot(withReport: boolean): string {
    const root = mkdtempSync(join(tmpdir(), 'hoop-harness-'));
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ workspaces: { packages: ['pkgs/*'] } }),
      'utf8',
    );
    mkdirSync(join(root, 'pkgs/a/src'), { recursive: true });
    writeFileSync(join(root, 'pkgs/a/package.json'), '{}', 'utf8');
    writeFileSync(
      join(root, 'pkgs/a/.bun-test-timings.json'),
      JSON.stringify({ version: 1, files: { 'src/x.test.ts': 120 } }),
      'utf8',
    );
    writeFileSync(join(root, 'pkgs/a/.eslintcache'), '[]', 'utf8');
    writeFileSync(join(root, 'pkgs/a/tsconfig.tsbuildinfo'), '{}', 'utf8');
    if (withReport) {
      writeFileSync(
        join(root, '.verify-report.json'),
        JSON.stringify({
          base: 'origin/main',
          wallMs: 3200,
          results: [
            { label: 'format', ok: true, ms: 50 },
            { label: 'pkgs/a:test:run', ok: true, ms: 3000 },
          ],
        }),
        'utf8',
      );
    }
    return root;
  }

  test('audits a recorded report with timings and caches from disk', () => {
    const root = fixtureRoot(true);
    try {
      const report = perfHarness({ root });
      expect(report.ok).toBe(true);
      const payload = report.payload as PerfHarnessReport;
      expect(payload.command).toBe('perf harness');
      expect(payload.source.criticalPathSource).toBe('measured-wall');
      expect(payload.slowestTestFiles).toEqual([
        { packageDir: 'pkgs/a', file: 'src/x.test.ts', ms: 120 },
      ]);
      expect(report.details.some((line) => line.startsWith('phase test:'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('fails helpfully when no verify report exists yet', () => {
    const root = fixtureRoot(false);
    try {
      const report = perfHarness({ root });
      expect(report.ok).toBe(false);
      expect(report.exitCode).toBe(1);
      const payload = report.payload as PerfHarnessReport;
      expect(payload.source.available).toBe(false);
      expect(payload.pass).toBe(false);
      expect(report.failures[0]).toContain('no verify report yet');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('baseline write/read round-trips and matches identical timings', () => {
    const root = fixtureRoot(true);
    try {
      const written = perfHarness({ root, 'write-baseline': 'harness-baseline.json' });
      expect(written.ok).toBe(true);
      expect(existsSync(join(root, 'harness-baseline.json'))).toBe(true);
      const compared = perfHarness({ root, baseline: 'harness-baseline.json' });
      expect(compared.ok).toBe(true);
      const payload = compared.payload as PerfHarnessReport;
      expect(payload.baselineComparison.status).toBe('matched');
      expect(
        compared.details.some((line) =>
          line.includes('baseline environment fingerprint and verify mode matched'),
        ),
      ).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

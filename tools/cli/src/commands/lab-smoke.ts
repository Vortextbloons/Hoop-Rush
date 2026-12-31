import { execFile } from 'node:child_process';
import { cpus } from 'node:os';
import { promisify } from 'node:util';
import { UsageError, parseCount } from '../args.ts';
import { labSmokeEntries, type LabCatalogEntry } from '../lab-catalog.ts';
import { CLI_ENTRY, REPO_ROOT } from '../paths.ts';
import { makeReport, type CliReport } from '../report.ts';

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 64 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 300_000;
const MAX_TIMEOUT_MS = 3_600_000;

interface ParsedCliReport {
  ok?: unknown;
  exitCode?: unknown;
  details?: unknown;
  failures?: unknown;
  command?: unknown;
}

interface LabSmokeResult {
  id: string;
  command: string;
  args: string[];
  ok: boolean;
  exitCode: number;
  timedOut: boolean;
  durationMs: number;
  summary: string;
  failures: string[];
  detailCount: number;
}

function parseCliReport(text: string): ParsedCliReport | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  try {
    const parsed = JSON.parse(text.slice(start)) as unknown;
    return parsed !== null && typeof parsed === 'object' ? (parsed as ParsedCliReport) : null;
  } catch {
    return null;
  }
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function defaultJobs(): number {
  return Math.max(1, Math.min(4, Math.max(1, cpus().length - 1)));
}

function parseOnly(raw: string | undefined): string[] | null {
  if (raw === undefined || raw.trim() === '' || raw.trim().toLowerCase() === 'all') return null;
  const tokens = raw
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
  return tokens.length === 0 ? null : tokens;
}

function fmtDuration(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${String(Math.round(ms))}ms`;
}

async function runOne(entry: LabCatalogEntry, timeoutMs: number): Promise<LabSmokeResult> {
  const commandTokens = entry.command.split(/\s+/);
  const smokeArgs = entry.smokeArgs ?? [];
  const cliArgs = [...commandTokens, ...smokeArgs, '--format', 'json'];
  const started = performance.now();
  let stdout = '';
  let stderr = '';
  let exitCode = 0;
  let timedOut = false;
  let failureMessage: string | null = null;
  try {
    const result = await execFileAsync(process.execPath, [CLI_ENTRY, ...cliArgs], {
      cwd: REPO_ROOT,
      timeout: timeoutMs,
      maxBuffer: MAX_BUFFER,
      windowsHide: true,
    });
    stdout = result.stdout;
    stderr = result.stderr;
  } catch (error) {
    const failure = error as {
      code?: number | string;
      killed?: boolean;
      signal?: string | null;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    stdout = typeof failure.stdout === 'string' ? failure.stdout : '';
    stderr = typeof failure.stderr === 'string' ? failure.stderr : '';
    exitCode = typeof failure.code === 'number' ? failure.code : 1;
    timedOut =
      failure.killed === true || failure.signal === 'SIGTERM' || failure.signal === 'SIGKILL';
    if (timedOut) failureMessage = `timed out after ${String(timeoutMs)}ms`;
    else if (typeof failure.message === 'string' && failure.message.length > 0) {
      failureMessage = failure.message.split('\n')[0] ?? failure.message;
    }
  }
  const durationMs = Math.round((performance.now() - started) * 10) / 10;
  const report = parseCliReport(stdout) ?? parseCliReport(stderr);
  const reportDetails = stringList(report?.details);
  const reportFailures = stringList(report?.failures);
  const summaryLine =
    reportDetails.find((line) => line.trim().length > 0) ??
    (report === null ? ((stderr.trim() || stdout.trim()).split('\n')[0] ?? '') : '');
  const ok = exitCode === 0 && report?.ok !== false && reportFailures.length === 0;
  const failures: string[] = [];
  if (!ok) {
    if (timedOut) failures.push(failureMessage ?? 'timed out');
    else if (reportFailures.length > 0) failures.push(...reportFailures);
    else if (failureMessage !== null) failures.push(failureMessage);
    else if (report === null) failures.push('CLI did not emit a JSON report');
    else failures.push(`exited with code ${String(exitCode)}`);
  }
  return {
    id: entry.id,
    command: entry.command,
    args: [...smokeArgs],
    ok,
    exitCode,
    timedOut,
    durationMs,
    summary: summaryLine.length > 220 ? `${summaryLine.slice(0, 217)}...` : summaryLine,
    failures,
    detailCount: reportDetails.length,
  };
}

export async function labSmoke(
  args: { only?: string; jobs?: string; 'timeout-ms'?: string } = {},
): Promise<CliReport> {
  const onlyTokens = parseOnly(args.only);
  const { selected, unknown } = labSmokeEntries(onlyTokens);
  if (unknown.length > 0) {
    throw new UsageError(
      `unknown lab(s) for --only: ${unknown.join(', ')} (try "bun run hoop-rush lab")`,
    );
  }
  if (selected.length === 0) throw new UsageError('lab smoke selected no labs');
  const jobs = parseCount(args.jobs, '--jobs', defaultJobs());
  if (jobs < 1 || jobs > 32) {
    throw new UsageError(`--jobs must be between 1 and 32 (got ${String(jobs)})`);
  }
  const timeoutMs = parseCount(args['timeout-ms'], '--timeout-ms', DEFAULT_TIMEOUT_MS);
  if (timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new UsageError(
      `--timeout-ms must be between 1 and ${String(MAX_TIMEOUT_MS)} (got ${String(timeoutMs)})`,
    );
  }
  const started = performance.now();
  const results = new Array<LabSmokeResult>(selected.length);
  let nextIndex = 0;
  const lane = async (): Promise<void> => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= selected.length) return;
      const entry = selected[index];
      if (entry === undefined) return;
      results[index] = await runOne(entry, timeoutMs);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, selected.length) }, () => lane()));
  const wallMs = Math.round((performance.now() - started) * 10) / 10;
  const labMs = results.reduce((sum, result) => sum + result.durationMs, 0);
  const failures = results
    .filter((result) => !result.ok)
    .map((result) => `${result.command}: ${result.failures[0] ?? 'failed'}`);
  const details: string[] = [
    `Lab Smoke — ${String(selected.length)} lab(s) · jobs ${String(jobs)} · wall ${fmtDuration(wallMs)} · summed ${fmtDuration(labMs)}`,
  ];
  for (const result of results) {
    const status = result.ok ? 'PASS' : 'FAIL';
    details.push(
      `  ${status} ${result.command.padEnd(26)} ${fmtDuration(result.durationMs).padStart(8)}  ${result.summary}`,
    );
    if (!result.ok) {
      for (const failure of result.failures) details.push(`       FAIL ${failure}`);
    }
  }
  details.push(
    '',
    failures.length === 0
      ? 'All selected labs passed.'
      : `${String(failures.length)} lab(s) failed.`,
  );
  const payload = {
    schemaVersion: 1,
    command: 'lab smoke',
    only: onlyTokens,
    jobs,
    timeoutMs,
    wallMs,
    summedLabMs: Math.round(labMs * 10) / 10,
    results,
  };
  return makeReport(
    'lab smoke',
    {
      ...(onlyTokens === null ? {} : { only: onlyTokens }),
      jobs,
      timeoutMs,
    },
    { details, failures, payload },
  );
}

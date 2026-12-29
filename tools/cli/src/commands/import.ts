import {
  DEFAULT_SEASONS,
  PUBLIC_DATA,
  eraProfile,
  freeze,
  fullCourtHealth,
  manifest,
  pools,
  ratings,
  rewriteCatalog,
  runPythonFetch,
} from '@hoop-rush/importer';
import { makeReport, EXIT_USAGE_OR_DATA_ERROR, type CliReport } from '../report.ts';
function splitList(value: string | null): string[] | null {
  if (value === null || value === '') return null;
  return value
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}
function usageFailure(command: string, input: Record<string, unknown>, message: string): CliReport {
  return makeReport(command, input, {
    failures: [message],
    exitCode: EXIT_USAGE_OR_DATA_ERROR,
  });
}
function parseWorkerCount(raw: string | null | undefined): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) {
    throw new Error(`--workers must be a positive integer (got "${raw}")`);
  }
  return Math.trunc(n);
}
export async function importRatings(args: {
  seasons?: string | null;
  forceRatings?: boolean;
  overallOnly?: boolean;
  workers?: string | null;
}): Promise<CliReport> {
  const seasons = splitList(args.seasons ?? null) ?? DEFAULT_SEASONS;
  try {
    await ratings.run(
      seasons,
      args.forceRatings ?? false,
      parseWorkerCount(args.workers),
      args.overallOnly ?? false,
    );
  } catch (error) {
    return usageFailure(
      'import ratings',
      { seasons },
      `ratings failed: ${(error as Error).message}`,
    );
  }
  return makeReport(
    'import ratings',
    { seasons, force: args.forceRatings ?? false },
    {
      details: [`rated ${String(seasons.length)} season(s)`],
    },
  );
}
export async function importPools(args: {
  pools?: string | null;
  all?: boolean;
  noAssets?: boolean;
  workers?: string | null;
}): Promise<CliReport> {
  let targets: Array<[string, string]> | null = null;
  if (args.all) {
    try {
      targets = pools.allPoolTargets();
    } catch (error) {
      return usageFailure(
        'import pools',
        {},
        `computing --all targets failed: ${(error as Error).message}`,
      );
    }
  } else {
    const raw = splitList(args.pools ?? null);
    if (raw !== null) {
      try {
        targets = pools.parsePoolTargets(raw);
      } catch (error) {
        return usageFailure('import pools', { pools: raw }, (error as Error).message);
      }
    }
  }
  try {
    await pools.run(targets, !(args.noAssets ?? false), parseWorkerCount(args.workers));
  } catch (error) {
    return usageFailure('import pools', { targets }, `pools failed: ${(error as Error).message}`);
  }
  return makeReport(
    'import pools',
    { targets: targets ?? [['lakers', '1990s']], all: args.all ?? false },
    { details: ['pool build complete'] },
  );
}
export function importEraProfile(args: { era?: string | null }): CliReport {
  const eras = splitList(args.era ?? null) ?? undefined;
  try {
    eraProfile.run(eras);
  } catch (error) {
    return usageFailure('import era-profile', { era: eras }, (error as Error).message);
  }
  return makeReport(
    'import era-profile',
    { era: eras ?? 'all' },
    {
      details: ['era simulation profiles written'],
    },
  );
}
export function importFullCourtHealth(args: {
  profiles?: string | null;
  evidence?: string | null;
}): CliReport {
  try {
    const result = fullCourtHealth.packageFullCourtHealthProfiles({
      dataDir: PUBLIC_DATA,
      ...(args.profiles ? { profilesPath: args.profiles } : {}),
      ...(args.evidence ? { evidencePath: args.evidence } : {}),
    });
    const estimated = Object.values(result.profiles.players).filter(
      (profile) => profile.playerEvidence.source === 'player-season',
    ).length;
    return makeReport(
      'import full-court-health',
      { status: result.status },
      {
        details: [
          `${result.status} ${result.asset.url} (${result.asset.contentHash.slice(0, 8)}…)`,
          `${String(Object.keys(result.profiles.players).length)} profiles (${String(estimated)} player-season, ${String(Object.keys(result.profiles.players).length - estimated)} population)`,
        ],
      },
    );
  } catch (error) {
    return usageFailure(
      'import full-court-health',
      {},
      `full-court health failed: ${(error as Error).message}`,
    );
  }
}
export function importRewriteCatalog(): CliReport {
  try {
    const result = rewriteCatalog.writeRewriteCatalog();
    return makeReport(
      'import rewrite-catalog',
      {},
      {
        details: [
          `wrote ${result.path}`,
          `${String(result.scenarioCount)} scenarios, ${String(result.playerCount)} players, ${String(Math.round(result.bytes / 1024))} KB`,
          `sha256 ${result.contentHash}`,
        ],
      },
    );
  } catch (error) {
    return usageFailure(
      'import rewrite-catalog',
      {},
      `rewrite catalog failed: ${(error as Error).message}`,
    );
  }
}

export function importManifest(): CliReport {
  try {
    manifest.run();
  } catch (error) {
    return usageFailure('import manifest', {}, (error as Error).message);
  }
  return makeReport('import manifest', {}, { details: ['manifest content hashes refreshed'] });
}
export function importFreeze(args: { report?: string | null; era?: string | null }): CliReport {
  const reportPath = args.report ?? null;
  if (reportPath === null || reportPath === '') {
    return usageFailure('import freeze', {}, '--report <calibrate-report.json> is required');
  }
  try {
    freeze.run(reportPath, args.era ?? '1990s');
  } catch (error) {
    return usageFailure('import freeze', { report: reportPath }, (error as Error).message);
  }
  return makeReport(
    'import freeze',
    { report: reportPath },
    {
      details: ['era profile targets frozen'],
    },
  );
}
export async function importRunAll(args: {
  seasons?: string | null;
  includeSchedule?: boolean;
  forceStints?: boolean;
  forceRatings?: boolean;
  workers?: string | null;
  skipBbref?: boolean;
  pools?: string | null;
}): Promise<CliReport> {
  const seasons = splitList(args.seasons ?? null) ?? DEFAULT_SEASONS;
  const workers = Math.max(1, Math.min(Number(args.workers ?? 6) || 6, seasons.length));
  const rawTargets = splitList(args.pools ?? null);
  let targets: Array<[string, string]> | null = null;
  if (rawTargets !== null) {
    try {
      targets = pools.parsePoolTargets(rawTargets);
    } catch (error) {
      return usageFailure('import run-all', { pools: rawTargets }, (error as Error).message);
    }
  }
  const fetchArgs: string[] = ['--seasons', ...seasons, '--workers', String(workers)];
  fetchArgs.push('--include-overall-evidence');
  if (args.includeSchedule) fetchArgs.push('--include-schedule');
  if (args.forceStints) fetchArgs.push('--force-stints');
  if (args.skipBbref) fetchArgs.push('--skip-bbref');
  const details: string[] = [];
  const failures: string[] = [];
  try {
    await runPythonFetch(fetchArgs);
    details.push(`python fetch layer: ${String(seasons.length)} season(s)`);
  } catch (error) {
    failures.push((error as Error).message);
  }
  if (failures.length === 0) {
    try {
      await ratings.run(seasons, args.forceRatings ?? false, workers);
      details.push(`ratings: ${String(seasons.length)} season(s)`);
    } catch (error) {
      failures.push(`ratings failed: ${(error as Error).message}`);
    }
  }
  if (failures.length === 0) {
    try {
      await pools.run(targets, true, workers);
      details.push('pools: built');
    } catch (error) {
      failures.push(`pools failed: ${(error as Error).message}`);
    }
  }
  return makeReport(
    'import run-all',
    { seasons, workers, includeSchedule: args.includeSchedule ?? false },
    { details, failures },
  );
}

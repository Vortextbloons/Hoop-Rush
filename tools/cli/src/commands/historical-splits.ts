import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { historicalSplitsArtifactSchema } from '@hoop-rush/data-contracts';
import {
  HISTORICAL_SPLITS_ARTIFACT_FILE,
  NBA_ROOT,
  PUBLIC_DATA,
  positionOverrideFor,
  primaryPositionForSource,
  ratings,
  trainHistoricalSplits,
  type HistoricalSplitsTrainingRow,
} from '@hoop-rush/importer';
import { makeReport, EXIT_USAGE_OR_DATA_ERROR, type CliReport } from '../report.ts';

function defaultSeasons(): string[] {
  const seasons: string[] = [];
  for (let year = 2013; year <= 2025; year += 1) seasons.push(`${year}-${String(year + 1).slice(2)}`);
  return seasons;
}

function num(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function heightOf(row: Record<string, unknown>): number {
  const height = row.height;
  if (typeof height === 'string' && height.includes('-')) {
    const [feet, inches] = height.split('-');
    const total = Number(feet) * 12 + Number(inches);
    if (Number.isFinite(total) && total > 0) return Math.trunc(total);
  }
  if (typeof row.heightInches === 'number' && Number.isFinite(row.heightInches)) return Math.trunc(row.heightInches);
  const numeric = num(height);
  return numeric !== null && numeric > 0 ? Math.trunc(numeric) : 78;
}

function weightOf(row: Record<string, unknown>): number | null {
  const direct = num(row.weightLbs);
  if (direct !== null && direct > 0) return direct;
  const fallback = num(row.weight);
  return fallback !== null && fallback > 0 ? fallback : null;
}

function readJsonArray(path: string): Array<Record<string, unknown>> {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
}

/**
 * Training rows are built with the exact evidence loading and merge order
 * of production rating computation (computeForSeason): season stats parsed
 * through the evidence schema, evidence/shot-zone/shot-type overlays from
 * loadEvidenceMap, overall tracking (including the league rim baseline),
 * then overall evidence (honors, possession pace). Position overrides and
 * height/weight/age derivation mirror compute as well, so masked training
 * inputs differ from production inputs only by the mask itself.
 */
function rowsForSeason(season: string): HistoricalSplitsTrainingRow[] {
  const dir = join(NBA_ROOT, season);
  const rosterRows = readJsonArray(join(dir, 'roster.json'));
  const statsById = new Map<string, Record<string, unknown>>();
  for (const raw of readJsonArray(join(dir, 'season-stats.json'))) {
    try {
      const parsed = ratings.seasonStatsEvidenceSchema.parse(raw) as Record<string, unknown>;
      const pid = String(parsed.playerExternalId ?? '');
      if (pid !== '') statsById.set(pid, parsed);
    } catch {
      continue;
    }
  }
  const evidenceById = ratings.loadEvidenceMap(dir);
  const overallTracking = ratings.loadOverallTracking(season);
  const overallEvidence = ratings.loadOverallEvidence(season, ratings.loadRatingsModelArtifact().schemaVersion === 4);
  const rosterById = new Map(rosterRows.map((row) => [String(row.externalId ?? row.id ?? ''), row]));
  const era = ratings.seasonContext(season);
  const rows: HistoricalSplitsTrainingRow[] = [];
  for (const [id, baseStats] of statsById) {
    const stats: Record<string, unknown> = {
      ...baseStats,
      ...(evidenceById.get(id) ?? {}),
      ...(overallTracking.get(id) ?? {}),
      ...(overallEvidence.get(id) ?? {}),
    };
    const minutes = num(stats.minutes) ?? 0;
    const games = num(stats.gamesPlayed) ?? 0;
    if (minutes < 500 || games < 15) continue;
    const roster = rosterById.get(id) ?? {};
    const override = positionOverrideFor(id);
    const position = override !== null ? override.primary : primaryPositionForSource(String(roster.position ?? 'SF'));
    const ageValue = num(stats.age ?? roster.age);
    rows.push({
      playerId: id,
      season,
      position,
      heightInches: heightOf(roster),
      weightLbs: weightOf(roster),
      age: ageValue !== null && ageValue > 0 ? ageValue : 25,
      era,
      stats,
    });
  }
  return rows;
}

export function trainHistoricalSplitsCommand(args: {
  seasons?: string | null;
  out?: string | null;
  holdoutFrom?: string | null;
}): CliReport {
  const seasons = args.seasons ? args.seasons.split(/[,\s]+/).filter(Boolean) : defaultSeasons();
  const holdoutFrom = args.holdoutFrom ?? '2022-23';
  try {
    const rows = seasons.flatMap(rowsForSeason);
    if (rows.length === 0) {
      return makeReport(
        'import historical-splits',
        { seasons },
        { failures: ['no usable training rows (need >=500 minutes seasons in raw-data)'], exitCode: EXIT_USAGE_OR_DATA_ERROR },
      );
    }
    const { artifact, report } = trainHistoricalSplits(rows, { holdoutFromSeason: holdoutFrom });
    const parsed = historicalSplitsArtifactSchema.safeParse(artifact);
    if (!parsed.success) {
      return makeReport(
        'import historical-splits',
        { seasons },
        { failures: [`artifact failed validation: ${parsed.error.message}`], exitCode: EXIT_USAGE_OR_DATA_ERROR },
      );
    }
    const outPath = args.out && args.out !== '' ? args.out : join(PUBLIC_DATA, HISTORICAL_SPLITS_ARTIFACT_FILE);
    writeFileSync(outPath, `${JSON.stringify(parsed.data, null, 1)}\n`, 'utf8');
    const enabledCount = report.filter((entry) => entry.enabled).length;
    const details = [
      `${enabledCount}/${report.length} (attribute, scenario) models enabled`,
      ...report.map(
        (entry) =>
          `${entry.enabled ? 'ENABLED ' : 'fallback'} ${entry.key.padEnd(24)} ${entry.scenario.padEnd(12)} model ${entry.maeModel.toFixed(2)} vs copy-core ${entry.maeCopyCore.toFixed(2)} vs incumbent ${entry.maeIncumbent.toFixed(2)} (test ${entry.count}, train ${entry.trainCount})`,
      ),
      `wrote ${outPath} from ${rows.length} player-seasons (${seasons.length} seasons, player-disjoint holdout from ${holdoutFrom})`,
    ];
    return makeReport('import historical-splits', { seasons, holdoutFrom }, { details });
  } catch (error) {
    return makeReport(
      'import historical-splits',
      { seasons },
      { failures: [(error as Error).message], exitCode: EXIT_USAGE_OR_DATA_ERROR },
    );
  }
}

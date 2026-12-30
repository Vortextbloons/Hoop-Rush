import { basename, join } from 'node:path';
import { hoopRushManifestSchema, parsePool } from '@hoop-rush/data-contracts';
import { DATA_VERSION } from '../data-version.ts';
import { sha256FileWithRetry, writeJsonRetry } from '../json.ts';
import { LINEAGE_SEGMENTS, MODERN_SLOTS } from '../lineage.ts';
import { loadManifest, manifestPath, type PoolManifest as Manifest } from '../shared/manifest.ts';
import { defaultWorkerCount, runWorker } from '../shared/worker-pool.ts';
import type { CoverageReportEntry } from './coverage.ts';
import { listSeasonKeys, poolDir, type Pool } from './pool-shared.ts';

export function defaultPoolWorkers(): number {
  return defaultWorkerCount(7);
}
export interface PoolWorkerResult {
  results: TargetBuildResult[];
}
export interface PoolWorkerData {
  targets: Array<[string, string]>;
  manifest: Manifest;
  bbrefIds: Record<string, string>;
  careerLabels: Array<[string, string[]]> | null;
  withAssets: boolean;
}
export function partitionPoolTargets(
  targets: ReadonlyArray<[string, string]>,
  workers: number,
): Array<Array<[string, string]>> {
  const count = Math.max(1, Math.trunc(workers));
  if (count <= 1 || targets.length <= 1) {
    return [[...targets]];
  }
  const byEra = new Map<string, Array<[string, string]>>();
  for (const target of targets) {
    let group = byEra.get(target[1]);
    if (group === undefined) {
      group = [];
      byEra.set(target[1], group);
    }
    group.push(target);
  }
  const chunks = [...byEra.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, group]) => group.slice());
  while (chunks.length < count) {
    let largest = -1;
    let largestSize = 0;
    for (let i = 0; i < chunks.length; i += 1) {
      const size = chunks[i]?.length ?? 0;
      if (size > largestSize) {
        largest = i;
        largestSize = size;
      }
    }
    if (largestSize < 2) break;
    const chunk = chunks[largest];
    if (chunk === undefined) break;
    const mid = Math.ceil(chunk.length / 2);
    chunks.splice(largest, 1, chunk.slice(0, mid), chunk.slice(mid));
  }
  return chunks;
}
export function runPoolChunk(
  chunk: Array<[string, string]>,
  manifest: Manifest,
  bbrefIds: Record<string, string>,
  careerLabels: Map<string, Set<string>>,
  withAssets: boolean,
): Promise<PoolWorkerResult> {
  return runWorker<PoolWorkerResult>(new URL('./pool-worker.ts', import.meta.url), {
    targets: chunk,
    manifest,
    bbrefIds,
    careerLabels: [...careerLabels.entries()].map(
      ([pid, labels]) => [pid, [...labels]] as [string, string[]],
    ),
    withAssets,
  } satisfies PoolWorkerData);
}
export function assertPoolValid(pool: Pool): void {
  try {
    parsePool(pool);
  } catch (error) {
    const message = error instanceof Error ? error.message : JSON.stringify(error);
    throw new Error(`invalid pool ${pool.franchiseId}-${pool.eraId}: ${message}`);
  }
}
export function writePool(pool: Pool): string {
  const path = join(poolDir(), `${pool.franchiseId}-${pool.eraId}.json`);
  writeJsonRetry(path, pool);
  const digest = sha256FileWithRetry(path);
  console.log(
    `  [OK] wrote ${basename(path)} (${String(pool.players.length)} players, ${digest.slice(0, 12)}...)`,
  );
  return digest;
}
export function parsePoolTargets(raw: readonly string[]): Array<[string, string]> {
  const targets: Array<[string, string]> = [];
  for (const item of raw) {
    const slash = item.split('/');
    if (slash.length === 2 && slash[0] && slash[1]) {
      targets.push([slash[0], slash[1]]);
      continue;
    }
    const dash = item.lastIndexOf('-');
    if (dash > 0) {
      const franchiseId = item.slice(0, dash);
      const eraId = item.slice(dash + 1);
      if (franchiseId && /^\d{4}s$/.test(eraId)) {
        targets.push([franchiseId, eraId]);
        continue;
      }
    }
    throw new Error(`invalid pool target '${item}' (expected franchiseId/eraId)`);
  }
  return targets;
}
export function allPoolTargets(manifest: Manifest = loadManifest()): Array<[string, string]> {
  const packagedSeasons = new Set(listSeasonKeys());
  const targets: Array<[string, string]> = [];
  for (const slot of MODERN_SLOTS) {
    for (const era of manifest.eras) {
      const hasLineage = LINEAGE_SEGMENTS.some(
        (segment) =>
          segment.modernFranchiseId === slot.franchiseId &&
          segment.validFromSeasonKey <= era.toSeasonKey &&
          (segment.validThroughSeasonKey === undefined ||
            segment.validThroughSeasonKey >= era.fromSeasonKey),
      );
      const overlaps =
        hasLineage &&
        [...packagedSeasons].some(
          (season) => era.fromSeasonKey <= season && season <= era.toSeasonKey,
        );
      if (overlaps) {
        targets.push([slot.franchiseId, era.eraId]);
      }
    }
  }
  return targets;
}
export interface TargetBuildResult {
  entry: {
    franchiseId: string;
    eraId: string;
    url: string;
    contentHash: string;
  } | null;
  coverage: CoverageReportEntry;
}
export function updateManifest(
  entries: Array<{
    franchiseId: string;
    eraId: string;
    url: string;
    contentHash: string;
  }>,
): void {
  const manifest = loadManifest();
  manifest.dataVersion = DATA_VERSION;
  const existing = new Map(
    manifest.pools.map((entry) => [`${entry.franchiseId}/${entry.eraId}`, entry]),
  );
  for (const entry of entries) {
    existing.set(`${entry.franchiseId}/${entry.eraId}`, entry);
  }
  manifest.pools = [...existing.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, entry]) => entry);
  const validated = hoopRushManifestSchema.safeParse(manifest);
  if (!validated.success) {
    const issue = validated.error.issues[0];
    throw new Error(
      `manifest fails validation: ${issue?.path.join('.') || '(root)'} ${issue?.message ?? 'unknown'}`,
    );
  }
  writeJsonRetry(manifestPath(), manifest);
  console.log(
    `  [OK] manifest updated: ${String(manifest.pools.length)} pools, dataVersion ${DATA_VERSION}`,
  );
}

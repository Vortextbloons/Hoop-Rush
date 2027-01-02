import { readFile, stat } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { parseUniverseHistoricalCatalog } from '@hoop-rush/engine';
import {
  eraSimulationProfileSchema,
  hoopRushManifestSchema,
  parseFaceIndex,
  parseSeasonDraftCatalog,
  unavailabilityReasonSchema,
  type HoopRushManifest,
} from '@hoop-rush/data-contracts';
import { makeReport, EXIT_USAGE_OR_DATA_ERROR, type CliReport } from '../report.ts';
import { sha256Hex } from '../io.ts';
import { FRANCHISE_UNIVERSE_CATALOG } from '../paths.ts';

interface AuditResult {
  ok: boolean;
  details: string[];
  failures: string[];
}

const ok = (details: string[], failures: string[]): AuditResult => ({ ok: failures.length === 0, details, failures });

function auditLineage(manifest: HoopRushManifest): AuditResult {
  const failures: string[] = [];
  const details: string[] = [];
  const slotIds = new Set(manifest.modernFranchiseSlots.map((s) => s.franchiseId));
  if (manifest.modernFranchiseSlots.length !== 30) {
    failures.push(`lineage: exactly 30 modern slots required (got ${String(manifest.modernFranchiseSlots.length)})`);
  }
  if (slotIds.size !== manifest.modernFranchiseSlots.length) {
    failures.push('lineage: duplicate modern slot ids');
  }
  const bySlot = new Map<string, typeof manifest.franchiseLineage>();
  for (const segment of manifest.franchiseLineage) {
    if (!slotIds.has(segment.modernFranchiseId)) {
      failures.push(`lineage: segment ${segment.historicalTeamId} references unknown slot ${segment.modernFranchiseId}`);
    }
    if (!segment.sourceIdentityIds.includes(segment.historicalTeamId)) {
      failures.push(`lineage: ${segment.historicalTeamId} missing from sourceIdentityIds`);
    }
    const list = bySlot.get(segment.modernFranchiseId) ?? [];
    list.push(segment);
    bySlot.set(segment.modernFranchiseId, list);
  }
  for (const [franchiseId, segments] of bySlot) {
    const sorted = [...segments].sort((a, b) => a.validFromSeasonKey.localeCompare(b.validFromSeasonKey));
    for (const [i, current] of sorted.entries()) {
      if (current.validThroughSeasonKey !== undefined && current.validThroughSeasonKey < current.validFromSeasonKey) {
        failures.push(`lineage: ${franchiseId} inverted range ${current.validFromSeasonKey}`);
      }
      const next = sorted[i + 1];
      if (
        next &&
        current.validThroughSeasonKey !== undefined &&
        next.validThroughSeasonKey !== undefined &&
        next.validFromSeasonKey <= current.validThroughSeasonKey
      ) {
        failures.push(`lineage: ${franchiseId} overlapping ranges ${current.validFromSeasonKey} vs ${next.validFromSeasonKey}`);
      }
    }
  }
  details.push(`lineage: ${String(manifest.modernFranchiseSlots.length)} slots · ${String(manifest.franchiseLineage.length)} segments`);
  return ok(details, failures);
}

function auditEras(manifest: HoopRushManifest): AuditResult {
  const failures: string[] = [];
  const details: string[] = [];
  const ids = new Set<string>();
  const sorted = [...manifest.eras].sort((a, b) => a.fromSeasonKey.localeCompare(b.fromSeasonKey));
  for (const era of manifest.eras) {
    if (ids.has(era.eraId)) failures.push(`eras: duplicate eraId ${era.eraId}`);
    ids.add(era.eraId);
    if (era.fromSeasonKey > era.toSeasonKey) {
      failures.push(`eras: ${era.eraId} range inverted (${era.fromSeasonKey} > ${era.toSeasonKey})`);
    }
  }
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (prev === undefined || curr === undefined) break;
    if (curr.fromSeasonKey <= prev.toSeasonKey) {
      failures.push(`eras: ranges overlap (${prev.eraId} ends ${prev.toSeasonKey}, ${curr.eraId} starts ${curr.fromSeasonKey})`);
    }
  }
  details.push(`eras: ${String(manifest.eras.length)} decades`);
  return ok(details, failures);
}

function auditAvailability(manifest: HoopRushManifest): AuditResult {
  const failures: string[] = [];
  const details: string[] = [];
  const seen = new Set<string>();
  const poolByKey = new Map(manifest.pools.map((p) => [`${p.franchiseId}/${p.eraId}`, p]));
  for (const entry of manifest.availability) {
    const key = `${entry.franchiseId}/${entry.eraId}`;
    if (seen.has(key)) {
      failures.push(`availability: duplicate entry ${key}`);
    }
    seen.add(key);
    if (entry.status === 'available') {
      const pool = poolByKey.get(key);
      if (!pool) {
        failures.push(`availability: ${key} available without a pools index entry`);
      } else if (pool.url !== entry.url || pool.contentHash !== entry.contentHash) {
        failures.push(`availability: ${key} index/hash mismatch`);
      }
      if (entry.playerCount <= 0) {
        failures.push(`availability: ${key} playerCount must be positive`);
      }
    } else if (!unavailabilityReasonSchema.safeParse(entry.reason).success) {
      failures.push(`availability: ${key} invalid reason`);
    }
  }
  const expected = manifest.modernFranchiseSlots.length * manifest.eras.length;
  const found = new Set(
    [...seen].map((key) => {
      const slash = key.indexOf('/');
      return `${key.slice(0, slash)}/${key.slice(slash + 1)}`;
    }),
  );
  for (const slot of manifest.modernFranchiseSlots) {
    for (const era of manifest.eras) {
      if (!found.has(`${slot.franchiseId}/${era.eraId}`)) {
        failures.push(`availability: missing entry ${slot.franchiseId}/${era.eraId}`);
      }
    }
  }
  details.push(`availability: ${String(manifest.availability.length)}/${String(expected)} matrix entries`);
  return ok(details, failures);
}

async function readHashedAsset(
  manifestDir: string,
  entry: { url: string; contentHash: string },
  label: string,
  failures: string[],
  verbose: boolean,
  details: string[],
): Promise<Buffer | null> {
  const assetPath = isAbsolute(entry.url) ? entry.url : resolve(manifestDir, entry.url);
  let content: Buffer;
  try {
    const info = await stat(assetPath);
    if (!info.isFile()) {
      failures.push(`${label}: asset is not a file (${assetPath})`);
      return null;
    }
    content = await readFile(assetPath);
  } catch {
    failures.push(`${label}: asset missing (${assetPath})`);
    return null;
  }
  if (sha256Hex(content) !== entry.contentHash) {
    failures.push(`${label}: content hash mismatch (${assetPath})`);
    return null;
  }
  if (verbose) details.push(`${label}: hash verified (${assetPath})`);
  return content;
}

async function auditDraftCatalog(manifest: HoopRushManifest, manifestDir: string, verbose: boolean): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const entry = manifest.draftCatalog;
  if (entry === undefined) {
    failures.push('draft-catalog: manifest has no draftCatalog entry');
    return ok(details, failures);
  }
  const content = await readHashedAsset(manifestDir, entry, 'draft-catalog', failures, verbose, details);
  if (content === null) return ok(details, failures);
  const catalog = parseSeasonDraftCatalog(JSON.parse(content.toString('utf8')) as unknown);
  const slotIds = new Set(manifest.modernFranchiseSlots.map((s) => s.franchiseId));
  const eraIds = new Set(manifest.eras.map((e) => e.eraId));
  const franchises = new Set<string>();
  const eras = new Set<string>();
  const seasons = new Set<string>();
  for (const candidate of catalog.candidates) {
    franchises.add(candidate.franchiseId);
    eras.add(candidate.eraId);
    seasons.add(candidate.seasonKey);
    if (!slotIds.has(candidate.franchiseId)) {
      failures.push(`draft-catalog: candidate ${candidate.playerId} references unknown franchise ${candidate.franchiseId}`);
      break;
    }
    if (!eraIds.has(candidate.eraId)) {
      failures.push(`draft-catalog: candidate ${candidate.playerId} references unknown era ${candidate.eraId}`);
      break;
    }
  }
  details.push(
    `draft-catalog: ${String(catalog.candidates.length)} candidates · ${String(franchises.size)} franchises · ${String(eras.size)} eras · ${String(seasons.size)} seasons · ${String(content.length)} bytes`,
  );
  return ok(details, failures);
}

async function auditFaceIndex(manifest: HoopRushManifest, manifestDir: string, verbose: boolean): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const entry = manifest.faceIndex;
  if (entry === undefined) {
    failures.push('face-index: manifest has no faceIndex entry');
    return ok(details, failures);
  }
  const content = await readHashedAsset(manifestDir, entry, 'face-index', failures, verbose, details);
  if (content === null) return ok(details, failures);
  const index = parseFaceIndex(JSON.parse(content.toString('utf8')) as unknown);
  details.push(`face-index: ${String(index.players.length)} entries · ${String(content.length)} bytes`);
  return ok(details, failures);
}

async function auditEraSimulationProfiles(manifest: HoopRushManifest, manifestDir: string, verbose: boolean): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const eraIds = new Set(manifest.eras.map((e) => e.eraId));
  for (const entry of manifest.eraSimulationProfiles) {
    if (!eraIds.has(entry.eraId)) {
      failures.push(`era-sim: unknown eraId ${entry.eraId}`);
    }
    const content = await readHashedAsset(manifestDir, entry, `era-sim ${entry.eraId}`, failures, verbose, details);
    if (content === null) continue;
    const parsed = eraSimulationProfileSchema.safeParse(JSON.parse(content.toString('utf8')) as unknown);
    if (!parsed.success) {
      failures.push(`era-sim: ${entry.eraId} fails the profile schema`);
    } else if (parsed.data.eraId !== entry.eraId) {
      failures.push(`era-sim: ${entry.eraId} asset declares ${parsed.data.eraId}`);
    } else {
      details.push(`era-sim: ${entry.eraId} profile ${parsed.data.profileVersion} (${parsed.data.parameters.source})`);
    }
  }
  details.push(`era-sim: ${String(manifest.eraSimulationProfiles.length)} profiles`);
  return ok(details, failures);
}

async function auditFranchiseUniverseCatalog(manifestDir: string): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const catalogPath = resolve(manifestDir, 'franchise-universe/catalog.json');
  let raw: unknown;
  try {
    raw = JSON.parse((await readFile(catalogPath)).toString('utf8')) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      failures.push(`franchise-universe catalog: asset missing (${catalogPath})`);
    } else {
      failures.push(`franchise-universe catalog: ${(error as Error).message}`);
    }
    return ok(details, failures);
  }
  const catalog = parseUniverseHistoricalCatalog(raw);
  const players = catalog.seasons.reduce((sum, season) => sum + season.teams.reduce((n, team) => n + team.roster.length, 0), 0);
  details.push(
    `franchise-universe catalog: ${String(catalog.seasons.length)} seasons · ${String(players)} players (${catalogPath === FRANCHISE_UNIVERSE_CATALOG ? 'packaged path' : catalogPath})`,
  );
  return ok(details, failures);
}

function auditAssets(manifest: HoopRushManifest): AuditResult {
  const failures: string[] = [];
  const details: string[] = [];
  if (manifest.assets.headshotUrlTemplate && !manifest.assets.headshotUrlTemplate.includes('{playerExternalId}')) {
    failures.push('assets: headshotUrlTemplate lacks {playerExternalId} placeholder');
  }
  if (manifest.assets.headshotUrlTemplateSecondary && !manifest.assets.headshotUrlTemplateSecondary.includes('{altIds.bbref}')) {
    failures.push('assets: headshotUrlTemplateSecondary lacks {altIds.bbref} placeholder');
  }
  if (manifest.assets.logoUrlTemplate && !manifest.assets.logoUrlTemplate.includes('{teamExternalId}')) {
    failures.push('assets: logoUrlTemplate lacks {teamExternalId} placeholder');
  }
  if (manifest.assets.logoUrlTemplateSecondary && !manifest.assets.logoUrlTemplateSecondary.includes('{teamAbbreviation}')) {
    failures.push('assets: logoUrlTemplateSecondary lacks {teamAbbreviation} placeholder');
  }
  details.push(`assets: source "${manifest.assets.source}", cacheVersion ${manifest.assets.cacheVersion}`);
  return ok(details, failures);
}

export async function dataValidate(inputPath: string, verbose: boolean): Promise<CliReport> {
  let raw: string;
  try {
    raw = await readFile(inputPath, 'utf8');
  } catch {
    return makeReport(
      'data validate',
      { input: inputPath },
      { failures: [`manifest not found or unreadable: ${inputPath}`], exitCode: EXIT_USAGE_OR_DATA_ERROR },
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    return makeReport(
      'data validate',
      { input: inputPath },
      { failures: [`manifest is not valid JSON: ${(error as Error).message}`], exitCode: EXIT_USAGE_OR_DATA_ERROR },
    );
  }
  const result = hoopRushManifestSchema.safeParse(parsed);
  if (!result.success) {
    const failures = result.error.issues.map((issue) => `manifest: ${issue.path.join('.') || '(root)'} ${issue.message}`);
    return makeReport('data validate', { input: inputPath }, { failures });
  }
  const manifest = result.data;
  const manifestDir = dirname(inputPath);
  const audits = [
    auditLineage(manifest),
    auditEras(manifest),
    auditAvailability(manifest),
    await auditDraftCatalog(manifest, manifestDir, verbose),
    await auditFaceIndex(manifest, manifestDir, verbose),
    await auditEraSimulationProfiles(manifest, manifestDir, verbose),
    await auditFranchiseUniverseCatalog(manifestDir),
    auditAssets(manifest),
  ];
  const details = [`dataVersion ${manifest.dataVersion}`, ...audits.flatMap((a) => a.details)];
  const failures = audits.flatMap((a) => a.failures);
  return makeReport('data validate', { input: inputPath, dataVersion: manifest.dataVersion }, { details, failures });
}

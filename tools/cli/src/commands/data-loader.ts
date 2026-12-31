import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import {
  DEFAULT_ERA_ID,
  applySeasonPlayoffProfiles,
  eraSimulationProfileSchema,
  franchiseEraPoolSchema,
  hoopRushManifestSchema,
  opponentBracketSchema,
  parseCollectionCatalog,
  parseProjectionModelArtifact,
  parseSeasonDraftCatalog,
  parseSeasonPlayoffProfiles,
  playersIndexSchema,
  type CollectionCatalog,
  type EraSimulationProfile,
  type FranchiseEraPool,
  type HoopRushManifest,
  type OpponentBracket,
  type PlayersIndex,
  type ProjectionModelArtifact,
  type SeasonDraftCatalog,
} from '@hoop-rush/data-contracts';
import { UsageError } from '../args.ts';
import { sha256Hex } from '../io.ts';
import { DEFAULT_MANIFEST, REPO_ROOT } from '../paths.ts';
export { DEFAULT_MANIFEST, REPO_ROOT };
function readJsonBytes(path: string): Buffer {
  try {
    return readFileSync(path);
  } catch (error) {
    throw new Error(`cannot read ${path}: ${(error as Error).message}`);
  }
}
function parseJson(path: string, bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8')) as unknown;
  } catch (error) {
    throw new Error(`cannot read ${path}: ${(error as Error).message}`);
  }
}
function verifyHash(path: string, bytes: Buffer, expected: string): void {
  const actual = sha256Hex(bytes);
  if (actual !== expected) {
    throw new Error(`content hash mismatch for ${path}: expected ${expected}, got ${actual}`);
  }
}
function resolveArtifact(manifestDir: string, url: string): string {
  return isAbsolute(url) ? url : resolve(manifestDir, url);
}
export function loadPackagedData(manifestPath: string = DEFAULT_MANIFEST): {
  manifest: HoopRushManifest;
  dir: string;
} {
  const bytes = readJsonBytes(manifestPath);
  const parsed = hoopRushManifestSchema.safeParse(parseJson(manifestPath, bytes));
  if (!parsed.success) {
    throw new Error(
      `manifest ${manifestPath} fails validation: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
    );
  }
  return { manifest: parsed.data, dir: dirname(manifestPath) };
}
export function createPackagedData(manifestPath: string = DEFAULT_MANIFEST): PackagedData {
  const packaged = loadPackagedData(manifestPath);
  return new PackagedData(packaged.manifest, packaged.dir);
}
export function resolveEraProfile(
  data: PackagedData,
  profilePath: string | undefined,
  eraId?: string,
): EraSimulationProfile {
  return profilePath ? loadProfileFile(profilePath) : data.eraProfile(eraId ?? DEFAULT_ERA_ID);
}
export class PackagedData {
  readonly manifest: HoopRushManifest;
  readonly dir: string;
  private readonly poolCache = new Map<string, FranchiseEraPool>();
  private readonly profileCache = new Map<string, EraSimulationProfile>();
  private projectionModelCache: ProjectionModelArtifact | null = null;
  private bracketCache: OpponentBracket | null = null;
  private indexCache: PlayersIndex | null = null;
  private draftCatalogCache: SeasonDraftCatalog | null = null;
  private collectionCatalogCache: CollectionCatalog | null = null;
  private readonly poolEntries: Map<string, HoopRushManifest['pools'][number]>;
  constructor(manifest: HoopRushManifest, dir: string) {
    this.manifest = manifest;
    this.dir = dir;
    this.poolEntries = new Map(
      manifest.pools.map((entry) => [`${entry.franchiseId}/${entry.eraId}`, entry]),
    );
  }
  private artifact(url: string): {
    path: string;
    bytes: Buffer;
  } {
    const path = resolveArtifact(this.dir, url);
    const bytes = readJsonBytes(path);
    return { path, bytes };
  }
  eraProfile(eraId: string = DEFAULT_ERA_ID): EraSimulationProfile {
    const cached = this.profileCache.get(eraId);
    if (cached) return cached;
    const entry = this.manifest.eraSimulationProfiles.find((e) => e.eraId === eraId);
    if (!entry) throw new Error(`no era simulation profile for ${eraId} in the manifest`);
    const { path, bytes } = this.artifact(entry.url);
    verifyHash(path, bytes, entry.contentHash);
    const parsed = eraSimulationProfileSchema.safeParse(parseJson(path, bytes));
    if (!parsed.success) throw new Error(`profile ${path} fails validation`);
    this.profileCache.set(eraId, parsed.data);
    return parsed.data;
  }
  projectionModel(): ProjectionModelArtifact {
    if (this.projectionModelCache) return this.projectionModelCache;
    const entry = this.manifest.projection?.model;
    if (!entry) throw new Error('no projection model in the manifest');
    const { path, bytes } = this.artifact(entry.url);
    verifyHash(path, bytes, entry.contentHash);
    const parsed = parseProjectionModelArtifact(parseJson(path, bytes));
    this.projectionModelCache = parsed;
    return parsed;
  }
  pool(franchiseId: string, eraId: string): FranchiseEraPool {
    const cacheKey = `${franchiseId}/${eraId}`;
    const cached = this.poolCache.get(cacheKey);
    if (cached) return cached;
    const entry = this.poolEntries.get(cacheKey);
    if (!entry) throw new Error(`no pool for ${franchiseId}/${eraId} in the manifest`);
    const { path, bytes } = this.artifact(entry.url);
    verifyHash(path, bytes, entry.contentHash);
    const parsed = franchiseEraPoolSchema.safeParse(parseJson(path, bytes));
    if (!parsed.success) throw new Error(`pool ${path} fails validation`);
    this.poolCache.set(cacheKey, parsed.data);
    return parsed.data;
  }
  playersIndex(): PlayersIndex {
    if (this.indexCache) return this.indexCache;
    const entry = this.manifest.playersIndex;
    if (!entry) throw new Error('no players index packaged in the manifest');
    const { path, bytes } = this.artifact(entry.url);
    verifyHash(path, bytes, entry.contentHash);
    const parsed = playersIndexSchema.safeParse(parseJson(path, bytes));
    if (!parsed.success) throw new Error(`players index ${path} fails validation`);
    this.indexCache = parsed.data;
    return parsed.data;
  }
  bracket(): OpponentBracket {
    if (this.bracketCache) return this.bracketCache;
    const entry = this.manifest.bracket;
    if (!entry) throw new Error('no bracket packaged in the manifest');
    const { path, bytes } = this.artifact(entry.url);
    verifyHash(path, bytes, entry.contentHash);
    const parsed = opponentBracketSchema.safeParse(parseJson(path, bytes));
    if (!parsed.success) throw new Error(`bracket ${path} fails validation`);
    this.bracketCache = parsed.data;
    return parsed.data;
  }
  draftCatalog(): SeasonDraftCatalog {
    if (this.draftCatalogCache) return this.draftCatalogCache;
    const entry = this.manifest.draftCatalog;
    if (!entry) throw new Error('no draft catalog packaged in the manifest');
    const { path, bytes } = this.artifact(entry.url);
    verifyHash(path, bytes, entry.contentHash);
    this.draftCatalogCache = parseSeasonDraftCatalog(parseJson(path, bytes));
    return this.draftCatalogCache;
  }
  draftCatalogWithPlayoffs(): SeasonDraftCatalog {
    const catalog = this.draftCatalog();
    const entry = this.manifest.playoffProfiles;
    if (!entry) return catalog;
    const { path, bytes } = this.artifact(entry.url);
    verifyHash(path, bytes, entry.contentHash);
    return applySeasonPlayoffProfiles(catalog, parseSeasonPlayoffProfiles(parseJson(path, bytes)));
  }
  collectionCatalog(): CollectionCatalog {
    if (this.collectionCatalogCache) return this.collectionCatalogCache;
    const entry = this.manifest.collection?.catalog;
    if (!entry) throw new Error('no collection catalog packaged in the manifest');
    const { path, bytes } = this.artifact(entry.url);
    verifyHash(path, bytes, entry.contentHash);
    const parsed = parseCollectionCatalog(parseJson(path, bytes));
    this.collectionCatalogCache = parsed;
    return parsed;
  }
}
export function eraIdForSeasonYear(packaged: PackagedData, seasonYear: number): string {
  const decade = `${String(Math.floor(seasonYear / 10) * 10)}s`;
  if (packaged.manifest.eraSimulationProfiles.some((entry) => entry.eraId === decade)) {
    return decade;
  }
  return packaged.manifest.eraSimulationProfiles[0]?.eraId ?? DEFAULT_ERA_ID;
}
export function loadProfileFile(path: string): EraSimulationProfile {
  const parsed = eraSimulationProfileSchema.safeParse(
    JSON.parse(readFileSync(path, 'utf8')) as unknown,
  );
  if (!parsed.success) {
    throw new UsageError(
      `profile ${path} fails validation: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
    );
  }
  return parsed.data;
}
export function loadBracketFile(path: string): OpponentBracket {
  const parsed = opponentBracketSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')) as unknown);
  if (!parsed.success) {
    throw new UsageError(
      `bracket ${path} fails validation: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
    );
  }
  return parsed.data;
}

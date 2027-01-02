/**
 * Cached, runtime-validated loaders for the seasonal staged Universe
 * assets (`assets/data/*` -> `static/data/*` at build time).
 *
 * Everything is fetched over HTTP from base-aware `staticAsset` URLs and
 * validated through `@hoop-rush/data-contracts` parsers; entries that
 * carry a content hash in the manifest are SHA-256 verified before
 * parsing. Promises are cached for the page session and evicted on
 * rejection so a failed load can simply be retried. No IndexedDB,
 * localStorage, or legacy-edition storage is touched.
 */
import {
  loadManifest,
  parseEraSimulationProfile,
  parseFaceIndex,
  parseSeasonDraftCatalog,
  type EraSimulationProfile,
  type FaceIndex,
  type HoopRushManifest,
  type SeasonDraftCatalog,
  type SimProfileIndexEntry,
} from '@hoop-rush/data-contracts';
import { staticAsset } from './asset-url.ts';
import { isAbsoluteUrl, resolveManifestRelativeUrl } from './data/asset-paths.ts';
import { cachedAssetPromise, clearVerifiedJsonCache, loadVerifiedJsonAsset } from './data/verified-json.ts';

export { loadVerifiedJsonAsset } from './data/verified-json.ts';
export { resolveManifestRelativeUrl } from './data/asset-paths.ts';

export interface UniverseAssetUrls {
  readonly manifestUrl: string;
  /** Franchise-universe catalog for worker transport composition. */
  readonly catalogUrl: string;
  readonly franchiseCatalogUrl: string;
  readonly draftCatalogUrl: string;
  readonly faceIndexUrl: string;
  /** Staged-path URL for an era simulation profile (by era id). */
  eraProfileUrl(eraId: string): string;
  eraSimulationProfileUrl(eraId: string): string;
}

/** Base-aware URLs for every staged Universe data asset (no fetching). */
export function universeAssetUrls(): UniverseAssetUrls {
  const eraProfileUrl = (eraId: string): string => staticAsset(`/data/era-sim/${encodeURIComponent(eraId)}.json`);
  const catalogUrl = staticAsset('/data/franchise-universe/catalog.json');
  return {
    manifestUrl: staticAsset('/data/manifest.json'),
    catalogUrl,
    franchiseCatalogUrl: catalogUrl,
    draftCatalogUrl: staticAsset('/data/draft-catalog.json'),
    faceIndexUrl: staticAsset('/data/face-index.json'),
    eraProfileUrl,
    eraSimulationProfileUrl: eraProfileUrl,
  };
}

/** URL handed to the franchise worker transport at composition time. */
export function getFranchiseCatalogUrl(): string {
  return universeAssetUrls().catalogUrl;
}

export function getManifest(): Promise<HoopRushManifest> {
  return cachedAssetPromise('manifest', () => loadManifest(universeAssetUrls().manifestUrl));
}

function urlForManifestEntry(manifestUrl: string, entry: { readonly url: string }): string {
  const url = entry.url.trim();
  if (isAbsoluteUrl(url)) return url;
  if (url.startsWith('/')) return staticAsset(url);
  return resolveManifestRelativeUrl(manifestUrl, url);
}

export async function getDraftCatalog(): Promise<SeasonDraftCatalog> {
  const urls = universeAssetUrls();
  const manifest = await getManifest();
  const entry = manifest.draftCatalog ?? null;
  const url = entry !== null ? urlForManifestEntry(urls.manifestUrl, entry) : urls.draftCatalogUrl;
  return loadVerifiedJsonAsset(url, entry?.contentHash ?? null, parseSeasonDraftCatalog, 'draft catalog');
}

export async function getFaceIndex(): Promise<FaceIndex> {
  const urls = universeAssetUrls();
  const manifest = await getManifest();
  const entry = manifest.faceIndex ?? null;
  const url = entry !== null ? urlForManifestEntry(urls.manifestUrl, entry) : urls.faceIndexUrl;
  return loadVerifiedJsonAsset(url, entry?.contentHash ?? null, parseFaceIndex, 'face index');
}

/**
 * Load one era simulation profile. Accepts an era id (the manifest entry
 * supplies URL + hash) or a manifest entry directly. The parsed profile's
 * era id must match the request.
 */
export async function getEraSimulationProfile(eraId: string | SimProfileIndexEntry): Promise<EraSimulationProfile> {
  const era = typeof eraId === 'string' ? eraId : eraId.eraId;
  const urls = universeAssetUrls();
  const manifest = await getManifest();
  const entry = manifest.eraSimulationProfiles.find((profile) => profile.eraId === era) ?? (typeof eraId === 'object' ? eraId : null);
  if (entry === null) {
    throw new Error(`era simulation profile unavailable: ${era}`);
  }
  const profile = await loadVerifiedJsonAsset(
    urlForManifestEntry(urls.manifestUrl, entry),
    entry.contentHash,
    parseEraSimulationProfile,
    'era simulation profile',
  );
  if (profile.eraId !== era) {
    throw new Error(`era simulation profile mismatch: expected ${era}, got ${profile.eraId}`);
  }
  return profile;
}

/** Drop every cached loader promise (manifest included) so calls retry. */
export function clearUniverseDataCaches(): void {
  clearVerifiedJsonCache();
}

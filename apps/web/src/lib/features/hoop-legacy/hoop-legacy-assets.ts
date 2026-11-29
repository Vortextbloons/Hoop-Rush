import {
  loadPortraitLibrary,
  loadStartingRoster,
  parseStartingRoster,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type HoopRushManifest,
  type ModernRoster,
  type PortraitLibrary,
} from '@hoop-rush/data-contracts';
import { staticAsset } from '#lib/asset-url.js';
import { getEraSimulationProfile, getManifest } from '#lib/data.js';
import { loadManifestAsset } from '#lib/manifest-assets.js';

/** The published starting eras, in product order. */
export const HOOP_LEGACY_ERA_IDS = ['1990s', '2000s', '2010s', '2020s'] as const;
export type HoopLegacyEraId = (typeof HOOP_LEGACY_ERA_IDS)[number];

export function loadHoopLegacyManifest(): Promise<HoopRushManifest> {
  return getManifest();
}

/** Loads the pinned starting roster for one era through its manifest entry. */
export function loadHoopLegacyStartingRoster(eraId: string): Promise<ModernRoster> {
  return loadManifestAsset({
    key: `hoop-legacy/starting-roster/${eraId}`,
    label: 'Hoop Legacy starting roster',
    parse: parseStartingRoster,
    find: (manifest) => startingRosterEntryFor(manifest, eraId),
    load: (url, contentHash) => loadStartingRoster(url, contentHash),
    missingMessage: `The ${eraId} starting roster is unavailable.`,
    indexedDbCache: false,
  });
}

/** Loads the simulation profile that covers the era's packaged starting season. */
export async function loadHoopLegacySimulationProfile(
  eraId: string,
): Promise<EraSimulationProfile> {
  const manifest = await getManifest();
  const entry = manifest.eraSimulationProfiles.find((profile) => profile.eraId === eraId);
  if (entry === undefined) {
    throw new Error(`The ${eraId} simulation profile is unavailable.`);
  }
  return getEraSimulationProfile(entry);
}

/**
 * The portrait library is published independently of the data manifest. Keep
 * the path here so Hoop Legacy can show the original portrait immediately
 * without waiting for a recolour or upscale step.
 */
const PORTRAIT_LIBRARY_VERSION = 'v1';
const PORTRAIT_MANIFEST_URL = staticAsset(
  `portraits/${PORTRAIT_LIBRARY_VERSION}/portraits-manifest.json`,
);

let portraitLibraryPromise: Promise<PortraitLibrary | null> | null = null;

export function loadHoopLegacyPortraitLibrary(): Promise<PortraitLibrary | null> {
  if (portraitLibraryPromise === null) {
    portraitLibraryPromise = loadPortraitLibrary(PORTRAIT_MANIFEST_URL).catch(() => null);
  }
  return portraitLibraryPromise;
}

export function hoopLegacyPortraitUrl(relativePath: string): string {
  return staticAsset(`portraits/${PORTRAIT_LIBRARY_VERSION}/${relativePath.replace(/^\/+/, '')}`);
}

import {
  fullCourtHealthProfileSetSchema,
  loadStartingRoster,
  parseStartingRoster,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type FullCourtHealthProfileSet,
  type HoopRushManifest,
  type ModernRoster,
  type PortraitLibrary,
} from '@hoop-rush/data-contracts';
import { getPortraitLibrary } from '#lib/portraits/portrait-assets.js';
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
 * The packaged injury prior fitted from the same historical catalog. Optional:
 * manifests without the artifact still simulate, just without new injuries.
 */
let healthProfilesPromise: Promise<FullCourtHealthProfileSet | null> | null = null;

export function loadHoopLegacyHealthProfiles(): Promise<FullCourtHealthProfileSet | null> {
  if (healthProfilesPromise === null) {
    healthProfilesPromise = loadManifestAsset({
      key: 'hoop-legacy/health-profiles',
      label: 'Hoop Legacy historical injury profiles',
      parse: (value) => fullCourtHealthProfileSetSchema.parse(value),
      find: (manifest) => manifest.fullCourtHealthProfiles ?? null,
      missingMessage: 'The Hoop Legacy historical injury profiles are unavailable.',
      optional: true,
    }).catch(() => null);
  }
  return healthProfilesPromise;
}

/**
 * The portrait library is published independently of the data manifest. The
 * resolver in `#lib/portraits` owns the versioned path and the fallback rules;
 * this loader only makes a missing library non-fatal for Hoop Legacy.
 */
let portraitLibraryPromise: Promise<PortraitLibrary | null> | null = null;

export function loadHoopLegacyPortraitLibrary(): Promise<PortraitLibrary | null> {
  if (portraitLibraryPromise === null) {
    portraitLibraryPromise = getPortraitLibrary().catch(() => null);
  }
  return portraitLibraryPromise;
}

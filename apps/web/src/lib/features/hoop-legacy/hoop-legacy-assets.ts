import { HOOP_LEGACY_MODERN_ERA_ID } from '@hoop-rush/application/hoop-legacy';
import type { EraSimulationProfile } from '@hoop-rush/data-contracts';
import { getEraSimulationProfile, getManifest } from '#lib/data.js';

/** Loads the shipped modern-era profile that every foundation fixture uses. */
export async function loadHoopLegacySimulationProfile(): Promise<EraSimulationProfile> {
  const manifest = await getManifest();
  const entry = manifest.eraSimulationProfiles.find(
    (profile) => profile.eraId === HOOP_LEGACY_MODERN_ERA_ID,
  );
  if (entry === undefined) {
    throw new Error(`The ${HOOP_LEGACY_MODERN_ERA_ID} simulation profile is unavailable.`);
  }
  return getEraSimulationProfile(entry);
}

import type { EraSimulationProfile } from '../era-sim-profile.ts';
import { eraSimulationProfileSchema } from '../era-sim-profile.ts';
export function parseEraSimulationProfile(value: unknown): EraSimulationProfile {
  return eraSimulationProfileSchema.parse(value);
}

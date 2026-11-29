import type { EraId } from '../ids.ts';
import type { HoopRushManifest, StartingRosterIndexEntry } from '../manifest.ts';
import { modernRosterSchema, type ModernRoster } from '../modern-roster.ts';
import { loadAsset } from './index.ts';

export { parseModernRoster as parseStartingRoster } from './modern-roster.ts';

export function startingRosterEntryFor(
  manifest: HoopRushManifest,
  eraId: EraId,
): StartingRosterIndexEntry | null {
  return manifest.startingRosters?.find((entry) => entry.eraId === eraId) ?? null;
}

export function loadStartingRoster(
  url: string,
  expectedHash?: string,
  init?: RequestInit,
): Promise<ModernRoster> {
  return loadAsset(url, modernRosterSchema, 'starting roster', expectedHash, init);
}

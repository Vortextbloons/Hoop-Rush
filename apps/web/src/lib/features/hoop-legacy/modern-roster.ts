import { parseModernRoster, type ModernRoster } from '@hoop-rush/data-contracts';
import { loadManifestAsset } from '#lib/manifest-assets.js';

export function loadModernRoster(): Promise<ModernRoster> {
  return loadManifestAsset({
    key: 'hoop-legacy/modern-roster',
    label: 'Hoop Legacy starting roster',
    parse: parseModernRoster,
    find: (manifest) => manifest.modernRoster ?? null,
    missingMessage: 'The Hoop Legacy starting roster is unavailable.',
    indexedDbCache: false,
  });
}

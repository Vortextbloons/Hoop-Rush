import type { CapRushCatalogSource, SeasonDraftCatalog } from '@hoop-rush/data-contracts';
import {
  adaptSourceCatalog,
  buildCatalogIndex,
  type SourceCatalogIndex,
} from '../shared/catalog.ts';

export {
  adaptSourceCatalog as adaptCapRushCatalog,
  assertCatalogSourceMatches as assertCapRushCatalogSourceMatches,
  buildCatalogIndex as buildCapRushCatalogIndex,
} from '../shared/catalog.ts';

export type CapRushCatalogIndex = SourceCatalogIndex;

const sharedIndexes = new WeakMap<SeasonDraftCatalog, CapRushCatalogIndex>();

/**
 * Adapts and indexes a packaged catalog once per loaded catalog object. Solo and
 * multiplayer entry points both receive the same cached `SeasonDraftCatalog`
 * instance, so opening a room after a solo draft reuses the index instead of
 * rebuilding it on the main thread.
 */
export function capRushCatalogIndexOf(
  catalog: SeasonDraftCatalog,
  source: CapRushCatalogSource,
): CapRushCatalogIndex {
  const cached = sharedIndexes.get(catalog);
  if (cached !== undefined) return cached;
  const index = buildCatalogIndex(adaptSourceCatalog(catalog, source));
  sharedIndexes.set(catalog, index);
  return index;
}

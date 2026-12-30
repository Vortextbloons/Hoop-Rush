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

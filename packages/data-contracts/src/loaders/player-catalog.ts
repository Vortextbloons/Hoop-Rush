import { collectionCatalogSchema, type CollectionCatalog } from '../collection.ts';

export function parsePlayerCatalog(value: unknown): CollectionCatalog {
  return collectionCatalogSchema.parse(value);
}

/** Compatibility alias for callers on the pre-rename loader API. */
export const parseCollectionCatalog = parsePlayerCatalog;

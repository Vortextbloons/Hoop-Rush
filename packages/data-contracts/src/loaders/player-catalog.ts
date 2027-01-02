import { collectionCatalogSchema, type CollectionCatalog } from '../collection.ts';

export function parsePlayerCatalog(value: unknown): CollectionCatalog {
  return collectionCatalogSchema.parse(value);
}

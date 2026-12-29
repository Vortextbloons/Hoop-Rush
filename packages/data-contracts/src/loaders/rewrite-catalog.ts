import { rewriteCatalogSchema, type RewriteCatalog } from '../rewrite.ts';

export function parseRewriteCatalog(value: unknown): RewriteCatalog {
  return rewriteCatalogSchema.parse(value);
}

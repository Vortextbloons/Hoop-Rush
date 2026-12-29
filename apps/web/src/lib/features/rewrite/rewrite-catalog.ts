import { parseRewriteCatalog, type RewriteCatalog } from '@hoop-rush/data-contracts';
import { resolveAssetUrl } from '#lib/asset-url.js';

let cached: Promise<RewriteCatalog> | null = null;

async function load(): Promise<RewriteCatalog> {
  const response = await fetch(resolveAssetUrl('/data/rewrite/catalog.json'));
  if (!response.ok) {
    throw new Error(`Rewrite catalog unavailable (${String(response.status)}).`);
  }
  return parseRewriteCatalog(await response.json());
}

export function loadRewriteCatalog(): Promise<RewriteCatalog> {
  if (cached === null) {
    const promise = load();
    cached = promise;
    promise.catch(() => {
      if (cached === promise) cached = null;
    });
  }
  return cached;
}

export function clearRewriteCatalogCache(): void {
  cached = null;
}

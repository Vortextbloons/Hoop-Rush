import { parseRewriteCatalog, type RewriteCatalog } from '@hoop-rush/data-contracts';
import { resolveAssetUrl } from '#lib/asset-url.js';

let cached: Promise<RewriteCatalog> | null = null;

async function load(): Promise<RewriteCatalog> {
  const response = await fetch(resolveAssetUrl('/data/rewrite/catalog.json'));
  if (!response.ok) {
    throw new Error(`Historical catalog unavailable (${String(response.status)}).`);
  }
  return parseRewriteCatalog(await response.json());
}

/**
 * The shipped Rewrite-era catalog, now read as the historical-challenge
 * catalog. It remains generated build-time data; never edit by hand.
 */
export function loadHistoricalCatalog(): Promise<RewriteCatalog> {
  if (cached === null) {
    const promise = load();
    cached = promise;
    promise.catch(() => {
      if (cached === promise) cached = null;
    });
  }
  return cached;
}

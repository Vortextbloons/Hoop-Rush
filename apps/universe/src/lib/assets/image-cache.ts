/**
 * Persistent image cache (Cache Storage) for CDN headshots/logos.
 *
 * First sight of a URL: the caller paints from the direct URL while this
 * fetches a copy into the edition image cache in the background. Later
 * mounts get a blob object URL resolved from cache with no network at
 * all. Any failure (no Cache Storage, quota, offline) resolves null and
 * the caller simply keeps the direct URL — this layer can only ever
 * speed things up. Namespaced by `EDITION_IMAGE_CACHE_NAME`; the legacy
 * `hr-images-v1` cache is never read or written.
 *
 * Cross-origin URLs are never fetched/cached: a direct `<img>` can load
 * them without CORS, while `fetch()` would fail noisily on CORS-incapable
 * CDNs (e.g. cdn.nba.com headshots). Those resolve null immediately.
 */
import { EDITION_IMAGE_CACHE_NAME } from '../edition.ts';

export const IMAGE_CACHE_NAME = EDITION_IMAGE_CACHE_NAME;
const MAX_ENTRIES = 300;
const MAX_OBJECT_URLS = 600;

const objectUrls = new Map<string, string>();
const inFlight = new Map<string, Promise<string | null>>();

function remember(url: string, blob: Blob): string {
  const existing = objectUrls.get(url);
  if (existing !== undefined) return existing;
  const objectUrl = URL.createObjectURL(blob);
  objectUrls.set(url, objectUrl);
  if (objectUrls.size > MAX_OBJECT_URLS) {
    const oldest = objectUrls.keys().next().value;
    if (oldest !== undefined && oldest !== url) {
      const stale = objectUrls.get(oldest);
      objectUrls.delete(oldest);
      if (stale !== undefined) URL.revokeObjectURL(stale);
    }
  }
  return objectUrl;
}

async function prune(cache: Cache): Promise<void> {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_ENTRIES) return;
    await Promise.all(keys.slice(0, keys.length - MAX_ENTRIES).map((key) => cache.delete(key)));
  } catch {
    // Pruning is best-effort; an unpruned cache is still correct.
  }
}

/**
 * Whether `url` may go through Cache Storage + `fetch()`: only same-origin
 * URLs relative to `origin` (default: the current page origin when a
 * browser `location` is available). Invalid URLs, cross-origin URLs, and
 * cases where no origin is known (non-browser) are not cacheable.
 */
export function isCacheableImageUrl(url: string, origin?: string): boolean {
  if (url === '') return false;
  const base =
    origin ?? (typeof globalThis.location !== 'undefined' && globalThis.location !== null ? globalThis.location.origin : undefined);
  if (base === undefined || base === '' || base === 'null') return false;
  try {
    const baseUrl = new URL(base);
    if (baseUrl.origin === 'null') return false;
    return new URL(url, baseUrl).origin === baseUrl.origin;
  } catch {
    return false;
  }
}

export function cachedImageObjectUrl(url: string, origin?: string): Promise<string | null> {
  if (
    url === '' ||
    !isCacheableImageUrl(url, origin) ||
    typeof caches === 'undefined' ||
    typeof fetch === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return Promise.resolve(null);
  }
  const known = objectUrls.get(url);
  if (known !== undefined) return Promise.resolve(known);
  const pending = inFlight.get(url);
  if (pending !== undefined) return pending;
  const promise = (async (): Promise<string | null> => {
    try {
      const cache = await caches.open(IMAGE_CACHE_NAME);
      const hit = await cache.match(url);
      if (hit !== undefined) return remember(url, await hit.blob());
      const response = await fetch(url);
      if (!response.ok) return null;
      void cache.put(url, response.clone()).then(
        () => prune(cache),
        () => undefined,
      );
      return remember(url, await response.blob());
    } catch {
      return null;
    } finally {
      inFlight.delete(url);
    }
  })();
  inFlight.set(url, promise);
  return promise;
}

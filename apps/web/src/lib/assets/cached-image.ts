/**
 * Persistent image cache (Cache Storage) for CDN headshots/logos.
 *
 * First sight of a URL: the caller paints from the direct URL while this
 * fetches a copy into `hr-images-v1` in the background. Later mounts get a
 * blob object URL resolved from cache with no network at all. Any failure
 * (no Cache Storage, quota, offline) resolves null and the caller simply
 * keeps the direct URL — this layer can only ever speed things up.
 */
const CACHE_NAME = 'hr-images-v1';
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

export function cachedImageObjectUrl(url: string): Promise<string | null> {
  if (url === '' || typeof caches === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }
  const known = objectUrls.get(url);
  if (known !== undefined) return Promise.resolve(known);
  const pending = inFlight.get(url);
  if (pending !== undefined) return pending;
  const promise = (async (): Promise<string | null> => {
    try {
      const cache = await caches.open(CACHE_NAME);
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

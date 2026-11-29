/**
 * On-demand portrait asset cache backed by Cache Storage.
 *
 * Saves and player records never depend on this cache: a miss or an eviction
 * only means the asset is fetched again. Requests are deduplicated per URL and
 * capped so a roster screen cannot open an unbounded number of connections.
 */

const PORTRAIT_CACHE_NAME = 'hoop-rush-portrait-assets-v1';
const MAX_CONCURRENT_DOWNLOADS = 6;

const downloads = new Map<string, Promise<Blob>>();
const waiting: Array<() => void> = [];
let activeDownloads = 0;

export function portraitAssetCacheAvailable(): boolean {
  return typeof caches !== 'undefined';
}

async function acquireSlot(): Promise<void> {
  if (activeDownloads < MAX_CONCURRENT_DOWNLOADS) {
    activeDownloads += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    waiting.push(resolve);
  });
}

function releaseSlot(): void {
  const next = waiting.shift();
  if (next !== undefined) {
    next();
    return;
  }
  activeDownloads -= 1;
}

async function readCached(url: string): Promise<Blob | null> {
  if (!portraitAssetCacheAvailable()) return null;
  try {
    const cache = await caches.open(PORTRAIT_CACHE_NAME);
    const response = await cache.match(url);
    return response === undefined ? null : await response.blob();
  } catch {
    return null;
  }
}

async function writeCached(url: string, blob: Blob): Promise<void> {
  if (!portraitAssetCacheAvailable()) return;
  try {
    const cache = await caches.open(PORTRAIT_CACHE_NAME);
    await cache.put(
      url,
      new Response(blob, {
        headers: { 'content-type': blob.type === '' ? 'image/webp' : blob.type },
      }),
    );
  } catch {
    // Cache Storage can be full or blocked; the asset still rendered.
  }
}

async function fetchPortraitAsset(url: string): Promise<Blob> {
  const cached = await readCached(url);
  if (cached !== null) return cached;
  await acquireSlot();
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`portrait request failed: ${String(response.status)} ${response.statusText}`);
    }
    const blob = await response.blob();
    await writeCached(url, blob);
    return blob;
  } finally {
    releaseSlot();
  }
}

/** Cached-or-downloaded bytes for one portrait or mask URL. */
export function loadPortraitAsset(url: string): Promise<Blob> {
  const existing = downloads.get(url);
  if (existing !== undefined) return existing;
  const request = fetchPortraitAsset(url);
  downloads.set(url, request);
  const settle = (): void => {
    if (downloads.get(url) === request) downloads.delete(url);
  };
  request.then(settle, settle);
  return request;
}

/** Drops every cached portrait asset. Universe saves are untouched. */
export async function clearPortraitAssets(): Promise<boolean> {
  if (!portraitAssetCacheAvailable()) return false;
  try {
    return await caches.delete(PORTRAIT_CACHE_NAME);
  } catch {
    return false;
  }
}

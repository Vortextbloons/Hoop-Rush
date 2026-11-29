/**
 * On-demand portrait asset cache backed by Cache Storage.
 *
 * Saves and player records never depend on this cache: a miss or an eviction
 * only means the asset is fetched again. Requests are deduplicated per URL and
 * capped so a roster screen cannot open an unbounded number of connections.
 */

const PORTRAIT_CACHE_NAME = 'hoop-rush-portrait-assets-v1';
const ENTRY_BYTES_HEADER = 'x-portrait-bytes';
const ENTRY_CACHED_AT_HEADER = 'x-portrait-cached-at';
const BUDGET_STORAGE_KEY = 'hoop-rush-portrait-assets-bytes';
const MAX_CONCURRENT_DOWNLOADS = 6;
/** Preferred on-device footprint. The browser may also evict under storage pressure. */
const DEFAULT_BUDGET_BYTES = 64 * 1024 * 1024;

const downloads = new Map<string, Promise<Blob>>();
const waiting: Array<() => void> = [];
let activeDownloads = 0;
let budgetBytes = DEFAULT_BUDGET_BYTES;

export function portraitAssetCacheAvailable(): boolean {
  return typeof caches !== 'undefined';
}

/** Sets the preferred on-device footprint for cached portraits. */
export function setPortraitCacheBudget(bytes: number): void {
  budgetBytes = Math.max(0, bytes);
}

function storedBytes(): number | null {
  try {
    const raw = localStorage.getItem(BUDGET_STORAGE_KEY);
    return raw === null ? null : Number(raw);
  } catch {
    return null;
  }
}

function rememberBytes(bytes: number): void {
  try {
    localStorage.setItem(BUDGET_STORAGE_KEY, String(Math.max(0, bytes)));
  } catch {
    // Storage can be blocked; the budget then falls back to measuring the cache.
  }
}

interface CachedEntry {
  readonly url: string;
  readonly bytes: number;
  readonly cachedAt: number;
}

async function entriesOf(store: Cache): Promise<CachedEntry[]> {
  const entries: CachedEntry[] = [];
  for (const request of await store.keys()) {
    const response = await store.match(request);
    entries.push({
      url: request.url,
      bytes: Number(response?.headers.get(ENTRY_BYTES_HEADER) ?? 0),
      cachedAt: Number(response?.headers.get(ENTRY_CACHED_AT_HEADER) ?? 0),
    });
  }
  return entries;
}

/**
 * Evicts the least recently downloaded assets until the cache is back inside its
 * budget. Player assignments are untouched: a later render refetches the asset.
 */
export async function trimPortraitCache(): Promise<number> {
  if (!portraitAssetCacheAvailable()) return 0;
  try {
    const store = await caches.open(PORTRAIT_CACHE_NAME);
    const entries = await entriesOf(store);
    let total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
    rememberBytes(total);
    if (total <= budgetBytes) return 0;

    entries.sort((left, right) => left.cachedAt - right.cachedAt);
    let evicted = 0;
    for (const entry of entries) {
      if (total <= budgetBytes) break;
      await store.delete(entry.url);
      total -= entry.bytes;
      evicted += 1;
    }
    rememberBytes(total);
    return evicted;
  } catch {
    return 0;
  }
}

async function noteWrite(store: Cache, bytes: number): Promise<void> {
  const known = storedBytes();
  if (known === null) {
    // Unknown total (first run, cleared storage): measure once, then track.
    const entries = await entriesOf(store);
    const total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
    rememberBytes(total);
    return;
  }
  rememberBytes(known + bytes);
  if (known + bytes > budgetBytes) void trimPortraitCache();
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
        headers: {
          'content-type': blob.type === '' ? 'image/webp' : blob.type,
          [ENTRY_BYTES_HEADER]: String(blob.size),
          [ENTRY_CACHED_AT_HEADER]: String(Date.now()),
        },
      }),
    );
    await noteWrite(cache, blob.size);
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
    rememberBytes(0);
    return await caches.delete(PORTRAIT_CACHE_NAME);
  } catch {
    return false;
  }
}

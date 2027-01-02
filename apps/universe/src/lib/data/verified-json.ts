import { loadJsonAsset } from '@hoop-rush/data-contracts';

/**
 * Promise-cached, hash-verified JSON asset loading for staged Universe
 * assets. A rejected promise is evicted immediately so the next call
 * retries the network instead of replaying the failure. No IndexedDB or
 * localStorage: the in-memory cache lives for the page session only.
 */
const cache = new Map<string, Promise<unknown>>();

export function cachedAssetPromise<T>(key: string, load: () => Promise<T>): Promise<T> {
  const existing = cache.get(key) as Promise<T> | undefined;
  if (existing !== undefined) return existing;
  const promise = load();
  cache.set(key, promise);
  promise.catch(() => {
    if (cache.get(key) === promise) cache.delete(key);
  });
  return promise;
}

/**
 * Fetch `url`, verify its bytes against `contentHash` when one is known
 * (via data-contracts `loadJsonAsset`/`verifySha256`), and parse the JSON
 * through the runtime validator `parse`. Cached by URL + expected hash.
 */
export function loadVerifiedJsonAsset<T>(
  url: string,
  contentHash: string | null | undefined,
  parse: (value: unknown) => T,
  label: string,
): Promise<T> {
  const hash = contentHash !== null && contentHash !== undefined && contentHash !== '' ? contentHash : undefined;
  return cachedAssetPromise(`verified:${url}\0${hash ?? ''}`, () =>
    loadJsonAsset(url, { label, expectedHash: hash, parse }),
  );
}

export function clearVerifiedJsonCache(): void {
  cache.clear();
}

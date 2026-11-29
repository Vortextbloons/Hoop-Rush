import { beforeEach, describe, expect, it } from 'bun:test';
import {
  clearPortraitAssets,
  loadPortraitAsset,
  setPortraitCacheBudget,
  trimPortraitCache,
} from './portrait-cache.js';

class FakeCache {
  readonly entries = new Map<string, Response>();

  match(target: string | Request): Promise<Response | undefined> {
    return Promise.resolve(this.entries.get(keyOf(target)));
  }

  put(url: string, response: Response): Promise<void> {
    this.entries.set(url, response);
    return Promise.resolve();
  }

  delete(url: string): Promise<boolean> {
    return Promise.resolve(this.entries.delete(url));
  }

  keys(): Promise<Request[]> {
    return Promise.resolve([...this.entries.keys()].map((url) => ({ url }) as unknown as Request));
  }
}

function keyOf(target: string | Request): string {
  return typeof target === 'string' ? target : target.url;
}

class FakeCacheStorage {
  readonly stores = new Map<string, FakeCache>();

  open(name: string): Promise<FakeCache> {
    const existing = this.stores.get(name);
    if (existing !== undefined) return Promise.resolve(existing);
    const created = new FakeCache();
    this.stores.set(name, created);
    return Promise.resolve(created);
  }

  delete(name: string): Promise<boolean> {
    return Promise.resolve(this.stores.delete(name));
  }
}

const ASSET = 'portraits/v1/portraits/0000/portrait_000001.webp';

function installFetch(): { calls: string[]; restore: () => void } {
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = ((input: string) => {
    calls.push(input);
    return Promise.resolve(
      new Response(new Blob(['webp-bytes'], { type: 'image/webp' }), { status: 200 }),
    );
  }) as unknown as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

describe('portrait asset cache', () => {
  let storage: FakeCacheStorage;

  beforeEach(() => {
    storage = new FakeCacheStorage();
    globalThis.caches = storage as unknown as CacheStorage;
  });

  it('deduplicates concurrent downloads of one asset', async () => {
    const fetchSpy = installFetch();
    try {
      const [first, second] = await Promise.all([
        loadPortraitAsset(ASSET),
        loadPortraitAsset(ASSET),
      ]);
      expect(fetchSpy.calls).toEqual([ASSET]);
      expect(first.size).toBe(second.size);
    } finally {
      fetchSpy.restore();
    }
  });

  it('serves a previously downloaded asset without another request', async () => {
    const fetchSpy = installFetch();
    try {
      await loadPortraitAsset(ASSET);
      await loadPortraitAsset(ASSET);
      expect(fetchSpy.calls).toEqual([ASSET]);
      expect(storage.stores.get('hoop-rush-portrait-assets-v1')?.entries.has(ASSET)).toBe(true);
    } finally {
      fetchSpy.restore();
    }
  });

  it('reports a failed download instead of caching it', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(
        new Response('missing', { status: 404, statusText: 'Not Found' }),
      )) as unknown as typeof fetch;
    try {
      let failure: unknown = null;
      try {
        await loadPortraitAsset('portraits/v1/missing.webp');
      } catch (error) {
        failure = error;
      }
      expect(failure instanceof Error ? failure.message : String(failure)).toContain(
        'portrait request failed: 404',
      );
      expect(storage.stores.get('hoop-rush-portrait-assets-v1')?.entries.size ?? 0).toBe(0);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('clears portrait assets without touching anything else', async () => {
    const fetchSpy = installFetch();
    try {
      await loadPortraitAsset(ASSET);
    } finally {
      fetchSpy.restore();
    }
    expect(await clearPortraitAssets()).toBe(true);
    expect(storage.stores.size).toBe(0);
  });

  it('evicts the oldest assets first when the cache is over budget', async () => {
    const store = await storage.open('hoop-rush-portrait-assets-v1');
    const seed = (url: string, bytes: number, cachedAt: number): void => {
      void store.put(
        url,
        new Response(new Blob(['x'.repeat(bytes)]), {
          headers: { 'x-portrait-bytes': String(bytes), 'x-portrait-cached-at': String(cachedAt) },
        }),
      );
    };
    seed('a.webp', 10, 1);
    seed('b.webp', 20, 2);
    seed('c.webp', 30, 3);

    setPortraitCacheBudget(35);
    const evicted = await trimPortraitCache();

    expect(evicted).toBe(2);
    expect(store.entries.has('a.webp')).toBe(false);
    expect(store.entries.has('b.webp')).toBe(false);
    expect(store.entries.has('c.webp')).toBe(true);
  });

  it('keeps the cache intact when it is inside the budget', async () => {
    const store = await storage.open('hoop-rush-portrait-assets-v1');
    await store.put(
      'a.webp',
      new Response(new Blob(['x'.repeat(10)]), {
        headers: { 'x-portrait-bytes': '10', 'x-portrait-cached-at': '1' },
      }),
    );

    setPortraitCacheBudget(1024);
    expect(await trimPortraitCache()).toBe(0);
    expect(store.entries.has('a.webp')).toBe(true);
  });
});

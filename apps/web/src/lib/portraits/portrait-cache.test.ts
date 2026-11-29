import { beforeEach, describe, expect, it } from 'bun:test';
import { clearPortraitAssets, loadPortraitAsset } from './portrait-cache.js';

class FakeCache {
  readonly entries = new Map<string, Response>();

  match(url: string): Promise<Response | undefined> {
    return Promise.resolve(this.entries.get(url));
  }

  put(url: string, response: Response): Promise<void> {
    this.entries.set(url, response);
    return Promise.resolve();
  }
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
});

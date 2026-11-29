import { beforeEach, describe, expect, it } from 'bun:test';
import {
  PORTRAIT_LIBRARY_VERSION,
  clearPortraitLibraryCache,
  getPortraitLibrary,
  portraitAssetUrl,
  portraitManifestUrl,
  resolvePortraitAssets,
} from './portrait-assets.js';

const ENTRY = {
  id: 'portrait_000007',
  portrait: 'portraits/0000/portrait_000007.webp',
  mask: 'masks/0000/portrait_000007_jersey.webp',
  width: 192,
  height: 192,
  bytes: 4880,
  maskBytes: 570,
  appearance: { skinTone: 'rich-mahogany', hairstyle: 'flat-top' },
};

const MANIFEST = {
  schemaVersion: 1,
  namespace: 'hoop-rush-portraits',
  libraryVersion: 'v1',
  assetBase: 'portraits/',
  count: 1,
  totalBytes: 5450,
  portraits: [ENTRY],
};

describe('portrait asset resolution', () => {
  beforeEach(() => {
    clearPortraitLibraryCache();
  });

  it('joins manifest paths against the versioned library directory', () => {
    expect(PORTRAIT_LIBRARY_VERSION).toBe('v1');
    expect(portraitAssetUrl('portraits/0000/portrait_000007.webp')).toBe(
      'portraits/v1/portraits/0000/portrait_000007.webp',
    );
    expect(portraitAssetUrl('/masks/0000/a.webp')).toBe('portraits/v1/masks/0000/a.webp');
    expect(portraitManifestUrl()).toBe('portraits/v1/portraits-manifest.json');
  });

  it('resolves portrait and mask URLs for a known id', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(
        new Response(JSON.stringify(MANIFEST), { status: 200 }),
      )) as unknown as typeof fetch;
    try {
      const assets = await resolvePortraitAssets('portrait_000007');
      expect(assets).toEqual({
        portrait: 'portraits/v1/portraits/0000/portrait_000007.webp',
        mask: 'portraits/v1/masks/0000/portrait_000007_jersey.webp',
      });
      expect((await getPortraitLibrary()).count).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns null for an id the library does not carry', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(
        new Response(JSON.stringify(MANIFEST), { status: 200 }),
      )) as unknown as typeof fetch;
    try {
      expect(await resolvePortraitAssets('portrait_020000')).toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

import { beforeEach, describe, expect, it } from 'bun:test';
import { portraitIdForPlayer, portraitLibrarySchema } from '@hoop-rush/data-contracts';
import {
  PORTRAIT_LIBRARY_VERSION,
  clearPortraitLibraryCache,
  getPortraitLibrary,
  portraitAssetUrl,
  portraitEntryFor,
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

  it('uses the recorded portrait assignment when the library carries it', async () => {
    const library = await loadManifest();
    const entry = portraitEntryFor(library, {
      playerId: 'p-hl-anything',
      portraitId: 'portrait_000007',
    });
    expect(entry?.id).toBe('portrait_000007');
  });

  it('keeps the same face when the library grows', () => {
    const base = {
      ...MANIFEST,
      count: 2,
      portraits: [ENTRY, { ...ENTRY, id: 'portrait_000008' }],
    };
    const grown = {
      ...MANIFEST,
      count: 3,
      portraits: [ENTRY, { ...ENTRY, id: 'portrait_000008' }, { ...ENTRY, id: 'portrait_000009' }],
    };
    const assignment = { playerId: 'p-hl-growth', portraitId: 'portrait_000008' };

    expect(portraitEntryFor(portraitLibrarySchema.parse(base), assignment)?.id).toBe(
      'portrait_000008',
    );
    expect(portraitEntryFor(portraitLibrarySchema.parse(grown), assignment)?.id).toBe(
      'portrait_000008',
    );
  });

  it('folds an unassigned slot into a partial library so a face still renders', () => {
    const library = portraitLibrarySchema.parse({
      ...MANIFEST,
      count: 3,
      portraits: [
        ENTRY,
        { ...ENTRY, id: 'portrait_000008', portrait: 'portraits/0000/p8.webp' },
        { ...ENTRY, id: 'portrait_000009', portrait: 'portraits/0000/p9.webp' },
      ],
    });
    const playerId = 'p-hl-0123456789abcdef';
    expect(portraitIdForPlayer(playerId)).not.toBe('portrait_000007');
    const entry = portraitEntryFor(library, { playerId });
    expect(entry).not.toBeNull();
    expect(library.portraits.some((candidate) => candidate.id === entry?.id)).toBe(true);
    // The same player always resolves to the same face.
    expect(portraitEntryFor(library, { playerId })?.id).toBe(entry?.id);
  });
});

async function loadManifest(): Promise<Awaited<ReturnType<typeof getPortraitLibrary>>> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (() =>
    Promise.resolve(
      new Response(JSON.stringify(MANIFEST), { status: 200 }),
    )) as unknown as typeof fetch;
  try {
    return await getPortraitLibrary();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

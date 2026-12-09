import { describe, expect, it } from 'bun:test';
import { loadPortraitLibrary } from './loaders/portraits.ts';
import {
  PORTRAIT_LIBRARY_CAPACITY,
  assignedPortraitId,
  findPortrait,
  portraitIdForPlayer,
  portraitIdSchema,
  portraitLibrarySchema,
  type PortraitLibrary,
} from './portraits.ts';

const ENTRY = {
  id: 'portrait_000001',
  portrait: 'portraits/0000/portrait_000001.webp',
  mask: 'masks/0000/portrait_000001_jersey.webp',
  width: 192,
  height: 192,
  bytes: 4988,
  maskBytes: 678,
  appearance: { skinTone: 'medium-bronze', hairstyle: 'crew-cut' },
};

function library(overrides: Partial<PortraitLibrary> = {}): unknown {
  return {
    schemaVersion: 1,
    namespace: 'hoop-rush-portraits',
    libraryVersion: 'v1',
    assetBase: 'portraits/',
    count: 1,
    totalBytes: 5666,
    portraits: [ENTRY],
    ...overrides,
  };
}

describe('portrait library contract', () => {
  it('parses the published manifest shape', () => {
    const parsed = portraitLibrarySchema.parse(library());
    expect(parsed.portraits[0]?.id).toBe('portrait_000001');
    expect(findPortrait(parsed, 'portrait_000001')?.mask).toBe(ENTRY.mask);
    expect(findPortrait(parsed, 'portrait_999999')).toBeNull();
  });

  it('rejects a count that disagrees with the entries', () => {
    expect(() => portraitLibrarySchema.parse(library({ count: 2 }))).toThrow();
  });

  it('rejects unknown entry fields', () => {
    expect(() =>
      portraitLibrarySchema.parse(
        library({
          portraits: [{ ...ENTRY, seed: 'abc' } as never] as PortraitLibrary['portraits'],
        }),
      ),
    ).toThrow();
  });

  it('keeps portrait ids in the assigned form', () => {
    expect(portraitIdSchema.parse('portrait_020000')).toBe('portrait_020000');
    expect(() => portraitIdSchema.parse('000001')).toThrow();
  });

  it('derives a stable portrait id from the player identity', () => {
    const first = portraitIdForPlayer('p-hl-0123456789abcdef');
    expect(first).toBe(portraitIdForPlayer('p-hl-0123456789abcdef'));
    expect(first).not.toBe(portraitIdForPlayer('p-hl-fedcba9876543210'));
    const slot = Number(first.slice('portrait_'.length));
    expect(slot).toBeGreaterThanOrEqual(1);
    expect(slot).toBeLessThanOrEqual(PORTRAIT_LIBRARY_CAPACITY);
    expect(first.length).toBe('portrait_000000'.length);
  });

  it('prefers the recorded assignment over the derivation', () => {
    expect(assignedPortraitId({ playerId: 'p-hl-abc', portraitId: 'portrait_000042' })).toBe(
      'portrait_000042',
    );
    expect(assignedPortraitId({ playerId: 'p-hl-abc' })).toBe(portraitIdForPlayer('p-hl-abc'));
  });

  it('loads the manifest over HTTP', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(
        new Response(JSON.stringify(library()), { status: 200 }),
      )) as unknown as typeof fetch;
    try {
      const loaded = await loadPortraitLibrary('http://localhost/portraits/v1/manifest.json');
      expect(loaded.count).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

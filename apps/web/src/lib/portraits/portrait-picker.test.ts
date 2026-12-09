import { describe, expect, it } from 'bun:test';
import { portraitLibrarySchema, type PortraitLibraryEntry } from '@hoop-rush/data-contracts';
import {
  PORTRAIT_PAGE_SIZE,
  portraitAppearanceLabel,
  portraitCategories,
  portraitGalleryPage,
  portraitPageOf,
  randomPortraitEntry,
  withPortraitFilter,
  withoutPortraitFilter,
  type PortraitFilter,
} from './portrait-picker.js';

function entry(id: string, appearance: Record<string, string>) {
  return {
    id,
    portrait: `portraits/0000/${id}.webp`,
    mask: `masks/0000/${id}_jersey.webp`,
    width: 192,
    height: 192,
    bytes: 5000,
    maskBytes: 600,
    appearance,
  };
}

const LIBRARY = portraitLibrarySchema.parse({
  schemaVersion: 1,
  namespace: 'hoop-rush-portraits',
  libraryVersion: 'v1',
  assetBase: 'portraits/',
  count: 5,
  totalBytes: 25000,
  portraits: [
    entry('portrait_000001', { skinTone: 'fair', hairstyle: 'buzz-cut' }),
    entry('portrait_000002', { skinTone: 'fair', hairstyle: 'curls' }),
    entry('portrait_000003', { skinTone: 'deep-brown', hairstyle: 'buzz-cut' }),
    entry('portrait_000004', { skinTone: 'fair', hairstyle: 'buzz-cut' }),
    entry('portrait_000005', { skinTone: 'deep-brown', hairstyle: 'fade' }),
  ],
});

describe('portrait picker', () => {
  it('lists categories and their variations in taxonomy order', () => {
    const categories = portraitCategories(LIBRARY);
    expect(categories.map((category) => category.id)).toEqual(['skinTone', 'hairstyle']);
    expect(categories[1]?.variations).toEqual(['buzz-cut', 'curls', 'fade']);
  });

  it('filters by one appearance variation', () => {
    const page = portraitGalleryPage(LIBRARY, {
      filter: { category: 'hairstyle', variation: 'buzz-cut' },
      page: 1,
    });
    expect(page.total).toBe(3);
    expect(page.entries.map((entry) => entry.id)).toEqual([
      'portrait_000001',
      'portrait_000003',
      'portrait_000004',
    ]);
  });

  it('combines two filters, clears each independently, and pages the result', () => {
    const combined: readonly PortraitFilter[] = withPortraitFilter([], {
      category: 'skinTone',
      variation: 'fair',
    });
    const both = withPortraitFilter(combined, { category: 'hairstyle', variation: 'buzz-cut' });
    expect(both).toEqual([
      { category: 'skinTone', variation: 'fair' },
      { category: 'hairstyle', variation: 'buzz-cut' },
    ]);

    const page = portraitGalleryPage(LIBRARY, { filters: both, page: 1, pageSize: 1 });
    expect(page.total).toBe(2);
    expect(page.pageCount).toBe(2);
    expect(page.entries.map((entry) => entry.id)).toEqual(['portrait_000001']);
    expect(
      portraitGalleryPage(LIBRARY, { filters: both, page: 2, pageSize: 1 }).entries.map(
        (entry) => entry.id,
      ),
    ).toEqual(['portrait_000004']);
    expect(portraitPageOf(LIBRARY, both, 'portrait_000004', 1)).toBe(2);
    // A portrait hidden by the combined filter is not on any filtered page.
    expect(
      portraitGalleryPage(LIBRARY, { filters: both, page: 1, pageSize: 10 }).entries.map(
        (entry) => entry.id,
      ),
    ).not.toContain('portrait_000002');

    // Clearing one dimension leaves the other filter in place.
    const hairOnly = withoutPortraitFilter(both, 'skinTone');
    expect(portraitGalleryPage(LIBRARY, { filters: hairOnly, page: 1 }).total).toBe(3);
    const toneOnly = withoutPortraitFilter(both, 'hairstyle');
    expect(toneOnly).toEqual([{ category: 'skinTone', variation: 'fair' }]);
    expect(portraitGalleryPage(LIBRARY, { filters: toneOnly, page: 1 }).total).toBe(3);
    expect(withoutPortraitFilter(toneOnly, 'skinTone')).toEqual([]);

    // Replacing a variation keeps one entry per category.
    expect(withPortraitFilter(both, { category: 'hairstyle', variation: 'curls' })).toEqual([
      { category: 'skinTone', variation: 'fair' },
      { category: 'hairstyle', variation: 'curls' },
    ]);
  });

  it('pages the filtered list and clamps out-of-range pages', () => {
    const first = portraitGalleryPage(LIBRARY, { filter: null, page: 1, pageSize: 2 });
    expect(first.pageCount).toBe(3);
    expect(first.entries).toHaveLength(2);

    const last = portraitGalleryPage(LIBRARY, { filter: null, page: 99, pageSize: 2 });
    expect(last.page).toBe(3);
    expect(last.entries.map((entry) => entry.id)).toEqual(['portrait_000005']);

    const under = portraitGalleryPage(LIBRARY, { filter: null, page: 0, pageSize: 2 });
    expect(under.page).toBe(1);
  });

  it('finds the page a portrait sits on', () => {
    expect(portraitPageOf(LIBRARY, null, 'portrait_000003', 2)).toBe(2);
    expect(portraitPageOf(LIBRARY, null, 'portrait_999999', 2)).toBe(1);
    expect(PORTRAIT_PAGE_SIZE).toBe(24);
  });

  it('picks a random published portrait within the injected draw', () => {
    expect(randomPortraitEntry(LIBRARY, () => 0)?.id).toBe('portrait_000001');
    expect(randomPortraitEntry(LIBRARY, () => 0.999)?.id).toBe('portrait_000005');
    expect(randomPortraitEntry(LIBRARY, () => 0.4)?.id).toBe('portrait_000003');
  });

  it('describes a portrait by its looked-up appearance', () => {
    expect(portraitAppearanceLabel(LIBRARY.portraits[0] as PortraitLibraryEntry)).toBe(
      'fair, buzz-cut',
    );
  });

  it('returns an empty page for a variation with no portraits', () => {
    const page = portraitGalleryPage(LIBRARY, {
      filter: { category: 'skinTone', variation: 'not-a-tone' },
      page: 1,
    });
    expect(page.entries).toEqual([]);
    expect(page.total).toBe(0);
    expect(page.pageCount).toBe(1);
  });
});

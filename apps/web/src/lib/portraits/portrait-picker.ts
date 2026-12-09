/**
 * Character-creation portrait browsing: category filters, paging, and random
 * selection over the published library. Pure over the manifest so the builder
 * can render a page of thumbnails without touching the whole library.
 */

import type { PortraitLibrary, PortraitLibraryEntry } from '@hoop-rush/data-contracts';

export const PORTRAIT_PAGE_SIZE = 24;

export interface PortraitFilter {
  readonly category: string;
  readonly variation: string;
}

export interface PortraitCategoryOption {
  readonly id: string;
  readonly variations: readonly string[];
}

export interface PortraitGalleryPage {
  readonly entries: readonly PortraitLibraryEntry[];
  readonly page: number;
  readonly pageCount: number;
  readonly total: number;
}

export interface PortraitGalleryQuery {
  /** Legacy single-dimension filter; combined with `filters` when both are set. */
  readonly filter?: PortraitFilter | null;
  /** Combined filters: a portrait must match every dimension. */
  readonly filters?: readonly PortraitFilter[];
  readonly page: number;
  readonly pageSize?: number;
}

interface LibraryIndex {
  readonly categories: readonly PortraitCategoryOption[];
  readonly filtered: ReadonlyMap<string, readonly PortraitLibraryEntry[]>;
}

const indexes = new WeakMap<PortraitLibrary, LibraryIndex>();

function filterKey(category: string, variation: string): string {
  return `${category}\u0000${variation}`;
}

function indexOf(library: PortraitLibrary): LibraryIndex {
  const cached = indexes.get(library);
  if (cached !== undefined) return cached;

  const categoryOrder: string[] = [];
  const variations = new Map<string, Set<string>>();
  const filtered = new Map<string, PortraitLibraryEntry[]>();

  for (const entry of library.portraits) {
    for (const [category, variation] of Object.entries(entry.appearance)) {
      if (!variations.has(category)) {
        variations.set(category, new Set());
        categoryOrder.push(category);
      }
      variations.get(category)?.add(variation);
      const key = filterKey(category, variation);
      const bucket = filtered.get(key);
      if (bucket === undefined) filtered.set(key, [entry]);
      else bucket.push(entry);
    }
  }

  const index: LibraryIndex = {
    categories: categoryOrder.map((id) => ({
      id,
      variations: [...(variations.get(id) ?? [])].sort((left, right) => left.localeCompare(right)),
    })),
    filtered,
  };
  indexes.set(library, index);
  return index;
}

/** Every appearance category with its published variations, in taxonomy order. */
export function portraitCategories(library: PortraitLibrary): readonly PortraitCategoryOption[] {
  return indexOf(library).categories;
}

/** Dedupe by category (last wins) so one dimension never appears twice. */
function normalizeFilters(filters: readonly PortraitFilter[]): readonly PortraitFilter[] {
  const byCategory = new Map<string, PortraitFilter>();
  for (const filter of filters) byCategory.set(filter.category, filter);
  return [...byCategory.values()];
}

function queryFilters(query: PortraitGalleryQuery): readonly PortraitFilter[] {
  return normalizeFilters([
    ...(query.filters ?? []),
    ...(query.filter === null || query.filter === undefined ? [] : [query.filter]),
  ]);
}

/** Replace the variation for a category, or append it when not yet filtered. */
export function withPortraitFilter(
  filters: readonly PortraitFilter[],
  filter: PortraitFilter,
): readonly PortraitFilter[] {
  if (!filters.some((existing) => existing.category === filter.category)) {
    return [...filters, filter];
  }
  return filters.map((existing) => (existing.category === filter.category ? filter : existing));
}

/** Drop one dimension, leaving every other active filter untouched. */
export function withoutPortraitFilter(
  filters: readonly PortraitFilter[],
  category: string,
): readonly PortraitFilter[] {
  return filters.filter((filter) => filter.category !== category);
}

function entriesFor(library: PortraitLibrary, filters: readonly PortraitFilter[]) {
  if (filters.length === 0) return library.portraits;
  const [first, ...rest] = filters as [PortraitFilter, ...PortraitFilter[]];
  const bucket = indexOf(library).filtered.get(filterKey(first.category, first.variation)) ?? [];
  if (rest.length === 0) return bucket;
  return bucket.filter((entry) =>
    rest.every((filter) => entry.appearance[filter.category] === filter.variation),
  );
}

/** One page of thumbnails for the current filter; the page is clamped to the range. */
export function portraitGalleryPage(
  library: PortraitLibrary,
  query: PortraitGalleryQuery,
): PortraitGalleryPage {
  const pageSize = Math.max(1, query.pageSize ?? PORTRAIT_PAGE_SIZE);
  const entries = entriesFor(library, queryFilters(query));
  const pageCount = Math.max(1, Math.ceil(entries.length / pageSize));
  const page = Math.min(Math.max(1, Math.trunc(query.page)), pageCount);
  const start = (page - 1) * pageSize;
  return {
    entries: entries.slice(start, start + pageSize),
    page,
    pageCount,
    total: entries.length,
  };
}

/** The page a specific portrait appears on under the given filter(s). */
export function portraitPageOf(
  library: PortraitLibrary,
  filter: PortraitFilter | readonly PortraitFilter[] | null,
  portraitId: string,
  pageSize: number = PORTRAIT_PAGE_SIZE,
): number {
  const filters = normalizeFilters(
    filter === null ? [] : Array.isArray(filter) ? filter : [filter],
  );
  const entries = entriesFor(library, filters);
  const index = entries.findIndex((entry) => entry.id === portraitId);
  if (index < 0) return 1;
  return Math.floor(index / Math.max(1, pageSize)) + 1;
}

/** Random published portrait. `random` is injected so callers stay testable. */
export function randomPortraitEntry(
  library: PortraitLibrary,
  random: () => number,
): PortraitLibraryEntry | null {
  if (library.portraits.length === 0) return null;
  const index = Math.min(
    library.portraits.length - 1,
    Math.max(0, Math.floor(random() * library.portraits.length)),
  );
  return library.portraits[index] ?? null;
}

/** Short label for a portrait's appearance, used as the thumbnail description. */
export function portraitAppearanceLabel(entry: PortraitLibraryEntry): string {
  const { skinTone, hairstyle, facialHair } = entry.appearance;
  return [skinTone, hairstyle, facialHair].filter((value) => value !== undefined).join(', ');
}

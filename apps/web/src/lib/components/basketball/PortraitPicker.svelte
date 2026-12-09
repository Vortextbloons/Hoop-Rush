<script lang="ts">
  import { findPortrait, type PortraitId, type PortraitLibrary } from '@hoop-rush/data-contracts';
  import Button from '../ui/Button.svelte';
  import { portraitAssetUrl } from '#lib/portraits/portrait-assets.js';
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
  } from '#lib/portraits/portrait-picker.js';

  let {
    library,
    selectedId,
    busy = false,
    onSelect,
  }: {
    library: PortraitLibrary | null;
    selectedId: PortraitId | null;
    busy?: boolean;
    onSelect: (id: PortraitId) => void;
  } = $props();

  let filters = $state<readonly PortraitFilter[]>([]);
  let page = $state(1);

  const categories = $derived(library === null ? [] : portraitCategories(library));
  const gallery = $derived(
    library === null
      ? null
      : portraitGalleryPage(library, { filters, page, pageSize: PORTRAIT_PAGE_SIZE }),
  );
  const availableCategories = $derived(
    categories.filter((category) => !filters.some((filter) => filter.category === category.id)),
  );
  const selectedEntry = $derived(
    library === null || selectedId === null ? null : findPortrait(library, selectedId),
  );
  const selectedInFilter = $derived(
    selectedEntry !== null &&
      filters.every((filter) => selectedEntry.appearance[filter.category] === filter.variation),
  );

  function categoryLabel(categoryId: string): string {
    return categoryId.replace(/([A-Z])/g, ' $1').toLowerCase();
  }

  function categoryOf(id: string) {
    return categories.find((category) => category.id === id) ?? null;
  }

  function addFilter(categoryId: string): void {
    const category = categoryOf(categoryId);
    if (category === null || category.variations.length === 0) return;
    filters = withPortraitFilter(filters, {
      category: category.id,
      variation: category.variations[0]!,
    });
    page = 1;
  }

  function chooseVariation(categoryId: string, variation: string): void {
    filters = withPortraitFilter(filters, { category: categoryId, variation });
    page = 1;
  }

  function clearFilter(categoryId: string): void {
    filters = withoutPortraitFilter(filters, categoryId);
    page = 1;
  }

  function showSelected(): void {
    if (library === null || selectedEntry === null) return;
    filters = [];
    page = portraitPageOf(library, [], selectedEntry.id, PORTRAIT_PAGE_SIZE);
  }

  function pageBy(delta: number): void {
    if (gallery === null) return;
    page = Math.min(Math.max(1, gallery.page + delta), gallery.pageCount);
  }

  function randomize(): void {
    if (library === null) return;
    const entry = randomPortraitEntry(library, Math.random);
    if (entry === null) return;
    filters = [];
    page = portraitPageOf(library, [], entry.id, PORTRAIT_PAGE_SIZE);
    onSelect(entry.id);
  }
</script>

<section class="flex flex-col gap-4" aria-labelledby="hl-portrait-picker-title">
  <div class="flex flex-wrap items-start justify-between gap-3">
    <div>
      <p class="ui-label text-muted-foreground">Portrait</p>
      <h3 id="hl-portrait-picker-title" class="font-display text-lg font-bold">Choose your look</h3>
      <p class="mt-1 text-xs text-muted-foreground">
        Cosmetic only. It follows you through the draft, your career, and your record.
      </p>
    </div>
    <Button tone="secondary" disabled={busy || library === null} onclick={randomize}>
      Randomize
    </Button>
  </div>

  {#if library === null}
    <p class="text-sm text-muted-foreground" role="status">
      Portraits are unavailable right now. Your player keeps a stable fallback until they load.
    </p>
  {:else}
    <div class="flex flex-wrap items-end gap-3">
      <label class="flex min-w-40 flex-col gap-1">
        <span class="ui-label text-muted-foreground">Appearance</span>
        <select
          class="rounded-md border border-border bg-surface-1 px-2 py-1.5 text-sm"
          value=""
          disabled={busy || availableCategories.length === 0}
          onchange={(event) => addFilter(event.currentTarget.value)}
        >
          <option value="">{filters.length === 0 ? 'All portraits' : 'Add another filter'}</option>
          {#each availableCategories as category (category.id)}
            <option value={category.id}>{categoryLabel(category.id)}</option>
          {/each}
        </select>
      </label>

      {#each filters as activeFilter (activeFilter.category)}
        {@const activeCategory = categoryOf(activeFilter.category)}
        {#if activeCategory !== null}
          <label class="flex min-w-40 flex-col gap-1">
            <span class="ui-label text-muted-foreground">{categoryLabel(activeCategory.id)}</span>
            <select
              class="rounded-md border border-border bg-surface-1 px-2 py-1.5 text-sm"
              value={activeFilter.variation}
              disabled={busy}
              onchange={(event) =>
                chooseVariation(activeFilter.category, event.currentTarget.value)}
            >
              {#each activeCategory.variations as variation (variation)}
                <option value={variation}>{variation.replaceAll('-', ' ')}</option>
              {/each}
            </select>
          </label>
          <Button
            tone="ghost"
            size="sm"
            disabled={busy}
            aria-label={`Clear ${categoryLabel(activeCategory.id)} filter`}
            onclick={() => clearFilter(activeFilter.category)}
          >
            Clear {categoryLabel(activeCategory.id)}
          </Button>
        {/if}
      {/each}
    </div>

    {#if selectedEntry !== null}
      <div class="flex flex-wrap items-center gap-3" role="status">
        <img
          src={portraitAssetUrl(selectedEntry.portrait)}
          alt=""
          width="48"
          height="48"
          class="h-12 w-12 rounded-md border border-primary object-cover"
        />
        <div>
          <p class="ui-label text-muted-foreground">Selected portrait</p>
          <p class="text-xs text-muted-foreground">
            {portraitAppearanceLabel(selectedEntry)}
            {#if !selectedInFilter}
              · Not in the current filters — it stays selected while you browse.
            {/if}
          </p>
        </div>
        {#if !selectedInFilter}
          <Button tone="ghost" size="sm" disabled={busy} onclick={showSelected}>
            Show selected
          </Button>
        {/if}
      </div>
    {/if}

    {#if gallery !== null && gallery.entries.length > 0}
      <ul
        class="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8"
        aria-label="Available portraits"
      >
        {#each gallery.entries as entry (entry.id)}
          {@const selected = entry.id === selectedId}
          <li>
            <button
              type="button"
              class="block aspect-square w-full overflow-hidden rounded-lg border bg-surface-3 transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              class:border-primary={selected}
              class:ring-2={selected}
              class:ring-primary={selected}
              class:border-border={!selected}
              aria-pressed={selected}
              aria-label={`Portrait ${entry.id}: ${portraitAppearanceLabel(entry)}`}
              disabled={busy}
              onclick={() => onSelect(entry.id)}
            >
              <img
                src={portraitAssetUrl(entry.portrait)}
                alt=""
                width="96"
                height="96"
                loading="lazy"
                decoding="async"
                class="h-full w-full object-cover"
              />
            </button>
          </li>
        {/each}
      </ul>

      <div class="flex items-center justify-between gap-3">
        <Button
          tone="secondary"
          size="sm"
          disabled={busy || gallery.page <= 1}
          onclick={() => pageBy(-1)}
        >
          Previous
        </Button>
        <span class="text-xs text-muted-foreground">
          Page {gallery.page} of {gallery.pageCount} · {gallery.total} portraits
        </span>
        <Button
          tone="secondary"
          size="sm"
          disabled={busy || gallery.page >= gallery.pageCount}
          onclick={() => pageBy(1)}
        >
          Next
        </Button>
      </div>
    {:else}
      <p class="text-sm text-muted-foreground" role="status">
        No portraits match those filters yet. Clear a filter to widen the search.
      </p>
    {/if}
  {/if}
</section>

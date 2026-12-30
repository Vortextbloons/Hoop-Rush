<script lang="ts">
  import { Search } from '@lucide/svelte';
  import { SLOT_LABELS } from '#lib/player-positions.js';

  let {
    search,
    position,
    onsearch,
    onposition,
  }: {
    search: string;
    position: number | null;
    onsearch: (value: string) => void;
    onposition: (value: number | null) => void;
  } = $props();
</script>

<div class="flex min-w-0 flex-col gap-2">
  <div class="relative min-w-0">
    <Search
      class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
      aria-hidden="true"
    />
    <input
      type="search"
      value={search}
      oninput={(event) => onsearch(event.currentTarget.value)}
      placeholder="Search players…"
      aria-label="Search players by name"
      class="draft-filter-search h-[var(--ui-control-height,2.75rem)] w-full rounded-[var(--ui-control-radius,0.625rem)] border border-[var(--ui-field-border)] bg-[var(--ui-field-bg)] pr-3 pl-9 text-sm outline-none transition-colors placeholder:text-muted-foreground hover:border-[var(--ui-field-border-hover)] focus-visible:ring-2 focus-visible:ring-ring"
    />
  </div>
  <div class="ui-chip-strip" role="group" aria-label="Filter by position">
    <button
      type="button"
      class="ui-chip"
      aria-pressed={position === null}
      onclick={() => onposition(null)}
    >
      All
    </button>
    {#each SLOT_LABELS as label, index (label)}
      <button
        type="button"
        class="ui-chip"
        aria-pressed={position === index}
        onclick={() => onposition(position === index ? null : index)}
      >
        {label}
      </button>
    {/each}
  </div>
</div>

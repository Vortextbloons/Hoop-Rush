<script module lang="ts">
  export interface FilterOption<V extends string = string> {
    readonly value: V;
    readonly label: string;
  }
</script>

<script lang="ts" generics="T extends string">
  import { Search } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import TextField from './TextField.svelte';
  import { trackScrollEdges } from '#lib/actions/scroll-edges.js';

  let {
    search = $bindable(''),
    searchLabel = 'Search',
    searchPlaceholder = 'Search…',
    options = [],
    value = undefined,
    onchange = undefined,
    optionsLabel = 'Filter options',
    countLabel = null,
    trailing = null,
    class: className = '',
  }: {
    search?: string;
    searchLabel?: string;
    searchPlaceholder?: string;
    options?: readonly FilterOption<T>[];
    value?: T;
    onchange?: (value: T) => void;
    optionsLabel?: string;
    countLabel?: string | null;
    trailing?: Snippet | null;
    class?: string;
  } = $props();
</script>

<div class={['ui-filter-bar', className]}>
  <TextField
    bind:value={search}
    type="search"
    label={searchLabel}
    hideLabel
    placeholder={searchPlaceholder}
    class="ui-filter-search"
  >
    {#snippet leading()}
      <Search size={15} />
    {/snippet}
  </TextField>

  {#if options.length > 0 && onchange !== undefined}
    <div
      use:trackScrollEdges
      class="ui-chip-strip scroll-fade-x ui-filter-pills"
      role="group"
      aria-label={optionsLabel}
    >
      {#each options as option (option.value)}
        {@const active = value === option.value}
        <button
          type="button"
          class="ui-chip"
          aria-pressed={active}
          onclick={() => onchange(option.value)}
        >
          {option.label}
        </button>
      {/each}
    </div>
  {/if}

  {#if countLabel !== null || trailing !== null}
    <div class="ui-filter-meta">
      {#if countLabel !== null}
        <span class="ui-micro">{countLabel}</span>
      {/if}
      {@render trailing?.()}
    </div>
  {/if}
</div>

<style>
  .ui-filter-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.65rem;
    min-width: 0;
  }

  .ui-filter-bar :global(.ui-filter-search) {
    flex: 1 1 15rem;
    min-width: 0;
  }

  .ui-filter-meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
    white-space: nowrap;
  }
</style>

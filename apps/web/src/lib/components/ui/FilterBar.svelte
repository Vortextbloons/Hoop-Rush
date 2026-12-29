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
    <div class="ui-filter-pills" role="group" aria-label={optionsLabel}>
      {#each options as option (option.value)}
        {@const active = value === option.value}
        <button
          type="button"
          class="ui-filter-pill"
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
    gap: 0.65rem;
    min-width: 0;
  }

  .ui-filter-bar :global(.ui-filter-search) {
    flex: 1 1 14rem;
    min-width: 0;
  }

  .ui-filter-pills {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    overflow-x: auto;
    scrollbar-width: none;
    max-width: 100%;
  }

  .ui-filter-pills::-webkit-scrollbar {
    display: none;
  }

  .ui-filter-pill {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    min-height: 2.25rem;
    padding: 0.375rem 0.75rem;
    border: 1px solid var(--color-line-soft);
    border-radius: 999px;
    background: var(--color-surface-2);
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
    cursor: pointer;
    outline: none;
    touch-action: manipulation;
    transition:
      border-color var(--duration-fast, 150ms) var(--ease-standard, ease),
      background-color var(--duration-fast, 150ms) var(--ease-standard, ease),
      color var(--duration-fast, 150ms) var(--ease-standard, ease);
  }

  .ui-filter-pill:hover {
    border-color: var(--color-line-strong);
    color: var(--color-foreground);
  }

  .ui-filter-pill[aria-pressed='true'] {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: var(--color-primary-foreground);
  }

  .ui-filter-pill:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .ui-filter-meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
  }

  @media (pointer: coarse) {
    .ui-filter-pill {
      min-height: 2.75rem;
      padding-inline: 0.9rem;
    }
  }
</style>

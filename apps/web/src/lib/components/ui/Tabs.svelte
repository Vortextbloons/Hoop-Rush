<script module lang="ts">
  import type { Snippet } from 'svelte';

  export interface TabOption<V extends string = string> {
    readonly value: V;
    readonly label: string;
    readonly disabled?: boolean;
    readonly badge?: string | number | null;
    readonly icon?: Snippet;
  }
</script>

<script lang="ts" generics="T extends string">
  import { trackScrollEdges } from '#lib/actions/scroll-edges.js';

  let {
    label,
    value,
    options,
    onchange,
    variant = 'underline',
    fullWidth = false,
    idPrefix = 'tabs',
    class: className = '',
  }: {
    label: string;
    value: T;
    options: readonly TabOption<T>[];
    onchange: (value: T) => void;
    variant?: 'underline' | 'pill';
    fullWidth?: boolean;
    idPrefix?: string;
    class?: string;
  } = $props();

  let tabRefs = $state<(HTMLButtonElement | null)[]>([]);

  function focusIndex(index: number) {
    const enabled = options.map((opt, i) => (opt.disabled ? -1 : i)).filter((i) => i >= 0);
    if (enabled.length === 0) return;
    const target = enabled[((index % enabled.length) + enabled.length) % enabled.length]!;
    onchange(options[target]!.value);
    tabRefs[target]?.focus();
  }

  function handleKeydown(event: KeyboardEvent, currentIndex: number) {
    const enabled = options.map((opt, i) => (opt.disabled ? -1 : i)).filter((i) => i >= 0);
    const pos = enabled.indexOf(currentIndex);
    if (pos < 0) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusIndex(pos + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusIndex(pos - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusIndex(enabled.length - 1);
    }
  }
</script>

<div
  use:trackScrollEdges
  class={['ui-tabs scroll-fade-x', className]}
  data-variant={variant}
  data-full={fullWidth ? 'true' : undefined}
  role="tablist"
  aria-label={label}
>
  {#each options as option, index (option.value)}
    {@const selected = value === option.value}
    <button
      bind:this={tabRefs[index]}
      type="button"
      role="tab"
      id={`${idPrefix}-tab-${option.value}`}
      aria-controls={`${idPrefix}-panel-${option.value}`}
      aria-selected={selected}
      tabindex={selected ? 0 : -1}
      disabled={option.disabled}
      class="ui-tab"
      onclick={() => onchange(option.value)}
      onkeydown={(event) => handleKeydown(event, index)}
    >
      {#if option.icon}
        <span class="ui-tab-icon" aria-hidden="true">{@render option.icon()}</span>
      {/if}
      <span>{option.label}</span>
      {#if option.badge !== undefined && option.badge !== null && option.badge !== ''}
        <span class="ui-tab-badge">{option.badge}</span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .ui-tabs {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .ui-tabs::-webkit-scrollbar {
    display: none;
  }

  .ui-tabs[data-variant='underline'] {
    border-bottom: 1px solid var(--color-border);
    gap: 0.15rem;
  }

  .ui-tabs[data-variant='pill'] {
    width: fit-content;
    max-width: 100%;
    padding: 0.2rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius, 0.875rem);
    background: var(--color-surface-2);
  }

  .ui-tabs[data-full='true'] {
    width: 100%;
  }

  .ui-tabs[data-full='true'] .ui-tab {
    flex: 1 1 0;
  }

  .ui-tab {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    min-height: var(--ui-tab-height, 2.5rem);
    padding: 0.5rem var(--ui-tab-padding-inline, 0.9rem);
    border: 0;
    background: transparent;
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: var(--ui-chip-font-size, 0.6875rem);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    white-space: nowrap;
    cursor: pointer;
    outline: none;
    touch-action: manipulation;
    transition:
      color var(--duration-fast, 150ms) var(--ease-standard, ease),
      background-color var(--duration-fast, 150ms) var(--ease-standard, ease);
  }

  .ui-tab:hover:not(:disabled) {
    color: var(--color-foreground);
  }

  .ui-tab:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: -2px;
    border-radius: var(--ui-tab-radius, var(--ui-control-radius-sm, 0.5rem));
  }

  .ui-tab:disabled {
    cursor: not-allowed;
    opacity: var(--ui-disabled-opacity, 0.45);
  }

  .ui-tabs[data-variant='underline'] .ui-tab::after {
    content: '';
    position: absolute;
    inset-inline: 0.5rem;
    bottom: 0;
    height: 2px;
    border-radius: var(--ui-pill-radius, 999px);
    background: var(--ui-active-bg, var(--color-primary));
    transform: scaleX(0);
    transition: transform var(--duration-base, 220ms) var(--ease-out, ease-out);
  }

  .ui-tabs[data-variant='underline'] .ui-tab[aria-selected='true'] {
    color: var(--color-foreground);
  }

  .ui-tabs[data-variant='underline'] .ui-tab[aria-selected='true']::after {
    transform: scaleX(1);
  }

  .ui-tabs[data-variant='pill'] .ui-tab {
    min-height: var(--ui-control-height-sm, 2.25rem);
    padding: 0.375rem var(--ui-chip-padding-inline, 0.875rem);
    border-radius: var(--ui-tab-radius, var(--ui-control-radius-sm, 0.5rem));
  }

  .ui-tabs[data-variant='pill'] .ui-tab[aria-selected='true'] {
    background: var(--ui-active-bg, var(--color-primary));
    color: var(--ui-active-fg, var(--color-primary-foreground));
  }

  .ui-tab-icon {
    display: inline-flex;
    align-items: center;
  }

  .ui-tab-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.05rem 0.4rem;
    border-radius: 999px;
    background: color-mix(in oklab, currentColor 14%, transparent);
    font-size: 0.6875rem;
    line-height: 1.4;
  }

  @media (prefers-reduced-motion: reduce) {
    .ui-tab,
    .ui-tabs[data-variant='underline'] .ui-tab::after {
      transition: none;
    }
  }
</style>

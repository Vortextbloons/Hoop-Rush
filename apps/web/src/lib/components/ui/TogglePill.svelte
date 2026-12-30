<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  let {
    active = false,
    class: className = '',
    children,
    ...rest
  }: {
    active?: boolean;
    class?: string;
    children: Snippet;
  } & Omit<HTMLButtonAttributes, 'class' | 'children'> = $props();
</script>

<button
  type="button"
  aria-pressed={rest['aria-pressed'] ?? active}
  class={['ui-toggle-pill', className]}
  data-active={active ? 'true' : undefined}
  {...rest}
>
  {@render children()}
</button>

<style>
  .ui-toggle-pill {
    display: inline-flex;
    min-height: var(--ui-chip-height, 2.75rem);
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    padding: 0.375rem var(--ui-chip-padding-inline, 0.875rem);
    border: 1px solid var(--ui-field-border, var(--color-line-soft));
    border-radius: var(--ui-chip-radius, 999px);
    background: var(--color-card);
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
      border-color var(--duration-fast, 150ms) var(--ease-standard, ease),
      color var(--duration-fast, 150ms) var(--ease-standard, ease),
      background-color var(--duration-fast, 150ms) var(--ease-standard, ease);
  }

  .ui-toggle-pill:hover {
    border-color: var(--ui-field-border-hover, var(--color-line-strong));
    color: var(--color-foreground);
  }

  .ui-toggle-pill[data-active='true'] {
    border-color: var(--ui-active-soft-border);
    background: var(--ui-active-soft-bg);
    color: var(--ui-active-soft-fg);
  }

  .ui-toggle-pill:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  @media (pointer: coarse) {
    .ui-toggle-pill {
      min-height: 2.75rem;
    }
  }
</style>

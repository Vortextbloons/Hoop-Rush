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
    min-height: 2rem;
    align-items: center;
    gap: 0.375rem;
    padding: 0.375rem 0.75rem;
    border: 1px solid var(--color-line-soft);
    border-radius: 999px;
    background: var(--color-card);
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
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
    border-color: var(--color-line-strong);
    color: var(--color-foreground);
  }

  .ui-toggle-pill[data-active='true'] {
    border-color: color-mix(in oklab, var(--color-primary) 50%, transparent);
    background: color-mix(in oklab, var(--color-primary) 12%, var(--color-card));
    color: var(--color-primary);
  }

  .ui-toggle-pill:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }
</style>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLSelectAttributes } from 'svelte/elements';

  let {
    label,
    value = $bindable(''),
    id = undefined,
    hint = null,
    error = null,
    size = 'md',
    hideLabel = false,
    class: className = '',
    selectClass = '',
    children,
    ...rest
  }: {
    label: string;
    value?: string | number;
    id?: string;
    hint?: string | null;
    error?: string | null;
    size?: 'sm' | 'md';
    hideLabel?: boolean;
    class?: string;
    selectClass?: string;
    children: Snippet;
  } & Omit<HTMLSelectAttributes, 'value' | 'size' | 'id' | 'class'> = $props();
</script>

<label class={['ui-field', className]}>
  <span class={['ui-label', hideLabel && 'sr-only']} data-tone="muted">{label}</span>
  <select
    {...rest}
    {id}
    bind:value
    data-size={size}
    class={['ui-select', selectClass]}
    aria-label={hideLabel ? label : rest['aria-label']}
    aria-invalid={error !== null ? 'true' : undefined}
  >
    {@render children()}
  </select>
  {#if error !== null}
    <span class="ui-field-error">{error}</span>
  {:else if hint !== null}
    <span class="ui-field-hint">{hint}</span>
  {/if}
</label>

<style>
  .ui-field {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    min-width: 0;
  }

  .ui-select {
    width: 100%;
    min-width: 0;
    min-height: var(--ui-control-height, 2.75rem);
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--ui-field-border, var(--color-line-soft));
    border-radius: var(--ui-control-radius, 0.625rem);
    background: var(--ui-field-bg, var(--color-surface-2));
    color: var(--color-foreground);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    line-height: 1.25;
    outline: none;
    transition: border-color var(--duration-fast, 150ms) var(--ease-standard, ease);
  }

  .ui-select[data-size='sm'] {
    min-height: var(--ui-control-height-sm, 2.25rem);
    border-radius: var(--ui-control-radius-sm, 0.625rem);
    padding: 0.35rem 0.65rem;
    font-size: 0.8125rem;
  }

  .ui-select:hover:not(:disabled) {
    border-color: var(--color-line-strong);
  }

  .ui-select:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .ui-select:disabled {
    cursor: not-allowed;
    opacity: var(--ui-disabled-opacity, 0.45);
  }

  .ui-field-hint {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
  }

  .ui-field-error {
    color: var(--color-negative);
    font-size: 0.75rem;
    font-weight: 600;
  }
</style>

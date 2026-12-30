<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLInputAttributes } from 'svelte/elements';

  let {
    label,
    value = $bindable(''),
    type = 'text',
    id = undefined,
    hint = null,
    error = null,
    prefix = null,
    leading = null,
    trailing = null,
    size = 'md',
    hideLabel = false,
    class: className = '',
    inputClass = '',
    ...rest
  }: {
    label: string;
    value?: string | number;
    type?: HTMLInputAttributes['type'];
    id?: string;
    hint?: string | null;
    error?: string | null;
    prefix?: string | null;
    leading?: Snippet | null;
    trailing?: Snippet | null;
    size?: 'sm' | 'md';
    hideLabel?: boolean;
    class?: string;
    inputClass?: string;
  } & Omit<HTMLInputAttributes, 'value' | 'type' | 'id' | 'size' | 'class'> = $props();
</script>

<label class={['ui-field', className]}>
  <span class={['ui-label', hideLabel && 'sr-only']} data-tone="muted">{label}</span>
  <span class="ui-input-wrap" data-size={size} data-invalid={error !== null ? 'true' : undefined}>
    {#if leading !== null}
      <span class="ui-input-affix" aria-hidden="true">{@render leading()}</span>
    {/if}
    {#if prefix !== null}
      <span class="ui-input-prefix" aria-hidden="true">{prefix}</span>
    {/if}
    <input
      {...rest}
      {id}
      {type}
      bind:value
      class={['ui-input', inputClass]}
      aria-label={hideLabel ? label : rest['aria-label']}
      aria-invalid={error !== null ? 'true' : undefined}
    />
    {#if trailing !== null}
      <span class="ui-input-affix">{@render trailing()}</span>
    {/if}
  </span>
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

  .ui-input-wrap {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    min-height: var(--ui-control-height, 2.75rem);
    padding-inline: 0.75rem;
    border: 1px solid var(--ui-field-border, var(--color-line-soft));
    border-radius: var(--ui-control-radius, 0.625rem);
    background: var(--ui-field-bg, var(--color-surface-2));
    transition: border-color var(--duration-fast, 150ms) var(--ease-standard, ease);
  }

  .ui-input-wrap[data-size='sm'] {
    min-height: var(--ui-control-height-sm, 2.25rem);
    border-radius: var(--ui-control-radius-sm, 0.625rem);
    padding-inline: 0.65rem;
  }

  .ui-input-wrap:hover {
    border-color: var(--color-line-strong);
  }

  .ui-input-wrap:focus-within {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .ui-input-wrap[data-invalid='true'] {
    border-color: var(--color-negative);
  }

  .ui-input {
    width: 100%;
    min-width: 0;
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--color-foreground);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    line-height: 1.25;
    outline: none;
  }

  .ui-input::placeholder {
    color: var(--color-muted-foreground);
  }

  .ui-input:disabled {
    cursor: not-allowed;
    opacity: var(--ui-disabled-opacity, 0.45);
  }

  .ui-input-affix,
  .ui-input-prefix {
    display: inline-flex;
    flex: none;
    align-items: center;
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 700;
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

<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';

  let {
    label,
    checked = $bindable(false),
    description = null,
    class: className = '',
    ...rest
  }: {
    label: string;
    checked?: boolean;
    description?: string | null;
    class?: string;
  } & Omit<HTMLInputAttributes, 'checked' | 'type' | 'class'> = $props();
</script>

<label class={['ui-checkbox-field', className]} data-disabled={rest.disabled ? 'true' : undefined}>
  <input {...rest} type="checkbox" class="ui-checkbox" bind:checked />
  <span class="ui-checkbox-copy">
    <span class="ui-checkbox-label">{label}</span>
    {#if description !== null}
      <span class="ui-checkbox-desc">{description}</span>
    {/if}
  </span>
</label>

<style>
  .ui-checkbox-field {
    display: inline-flex;
    align-items: flex-start;
    gap: 0.55rem;
    min-width: 0;
    cursor: pointer;
    touch-action: manipulation;
  }

  .ui-checkbox-field[data-disabled='true'] {
    cursor: not-allowed;
    opacity: var(--ui-disabled-opacity, 0.45);
  }

  .ui-checkbox {
    width: 1rem;
    height: 1rem;
    margin-top: 0.1rem;
    flex: none;
    accent-color: var(--color-primary);
    cursor: inherit;
    outline: none;
  }

  .ui-checkbox:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .ui-checkbox-copy {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .ui-checkbox-label {
    color: var(--color-foreground);
    font-size: 0.8125rem;
    font-weight: 600;
    line-height: 1.35;
  }

  .ui-checkbox-desc {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    line-height: 1.45;
  }
</style>

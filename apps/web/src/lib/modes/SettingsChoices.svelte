<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { SettingsChoice, SettingsProps } from './types';
  let {
    fields,
    value,
    onchange,
    disabled = false,
  }: SettingsProps & { fields: readonly SettingsChoice[] } = $props();
</script>

{#each fields as field (field.key)}
  <fieldset {disabled}>
    <legend>{field.label}</legend>
    <div class="choices">
      {#each field.options as option (option.value)}
        <Button
          variant="surface"
          aria-pressed={value[field.key] === option.value}
          onclick={() => onchange({ ...value, [field.key]: option.value })}
        >
          <strong>{option.label}</strong>
          {#if option.description}<small>{option.description}</small>{/if}
        </Button>
      {/each}
    </div>
  </fieldset>
{/each}

<style>
  fieldset {
    border: 0;
    padding: 0;
    margin-bottom: 22px;
    min-width: 0;
  }
  legend {
    font: 700 14px var(--font-display);
    text-transform: uppercase;
    letter-spacing: 0.03em;
    margin-bottom: 10px;
  }
  .choices {
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
  }
  @media (min-width: 520px) {
    .choices {
      grid-template-columns: 1fr 1fr;
    }
  }
  .choices :global(button) {
    min-width: 0;
    min-height: 2.75rem;
    padding: 12px 11px;
    border: 1px solid var(--ui-field-border, var(--color-line-soft));
    border-radius: var(--ui-control-radius, 0.625rem);
    text-align: left;
    background: var(--ui-field-bg, var(--color-surface-1));
    cursor: pointer;
    transition:
      border-color var(--duration-fast, 150ms) var(--ease-standard, ease),
      background-color var(--duration-fast, 150ms) var(--ease-standard, ease);
  }
  .choices :global(button:hover:not(:disabled)) {
    border-color: var(--ui-field-border-hover, var(--color-line-strong));
  }
  .choices :global(button:disabled) {
    opacity: var(--ui-disabled-opacity, 0.45);
    cursor: default;
  }
  .choices :global(button:focus-visible) {
    outline: 2px solid var(--ui-focus, var(--color-ring));
    outline-offset: 2px;
  }
  .choices :global(button[aria-pressed='true']) {
    border-color: var(--ui-active-soft-border, var(--color-primary));
    background: var(--ui-active-soft-bg);
  }
  strong {
    display: block;
    font: 700 16px var(--font-display);
    line-height: 1.2;
  }
  small {
    display: block;
    color: var(--color-muted-foreground);
    font-size: 11px;
    margin-top: 5px;
  }
</style>

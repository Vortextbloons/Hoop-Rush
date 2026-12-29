<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';

  let {
    label,
    value = $bindable(0),
    min = 0,
    max = 100,
    step = 1,
    valueLabel = null,
    hideLabel = false,
    class: className = '',
    ...rest
  }: {
    label: string;
    value?: number;
    min?: number;
    max?: number;
    step?: number;
    valueLabel?: string | null;
    hideLabel?: boolean;
    class?: string;
  } & Omit<HTMLInputAttributes, 'value' | 'min' | 'max' | 'step' | 'type' | 'class'> = $props();

  const progress = $derived(
    max <= min ? 0 : Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)),
  );
</script>

<div class={['ui-slider-field', className]}>
  {#if !hideLabel || valueLabel !== null}
    <div class="ui-slider-head">
      <span class={['ui-label', hideLabel && 'sr-only']} data-tone="muted">{label}</span>
      {#if valueLabel !== null}
        <span class="ui-slider-value">{valueLabel}</span>
      {/if}
    </div>
  {/if}
  <input
    {...rest}
    type="range"
    class="ui-range"
    style:--ui-range-progress={`${progress}%`}
    bind:value
    {min}
    {max}
    {step}
    aria-label={rest['aria-label'] ?? label}
  />
</div>

<style>
  .ui-slider-field {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }

  .ui-slider-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .ui-slider-value {
    color: var(--color-foreground);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
</style>

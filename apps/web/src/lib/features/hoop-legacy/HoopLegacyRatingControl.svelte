<script lang="ts">
  import { Minus, Plus } from '@lucide/svelte';
  import type { HoopLegacyRatingEdit, HoopLegacyRatingView } from './hoop-legacy-builder-view.js';

  let {
    rating,
    athleteName,
    disabled = false,
    onchange,
  }: {
    rating: HoopLegacyRatingView;
    athleteName: string;
    disabled?: boolean;
    onchange: (edit: HoopLegacyRatingEdit) => void;
  } = $props();

  const fill = $derived(`${String(Math.min(100, Math.max(0, rating.value)))}%`);
</script>

<div class="hl-rating-row">
  <span class="hl-rating-copy">
    <span class="hl-rating-label">{rating.label}</span>
    <span class="hl-rating-cost">
      Cost: {rating.cost} pt
      {#if rating.effectiveValue != null && rating.delta != null && rating.delta !== 0}
        · Eff {rating.effectiveValue} ({rating.delta > 0 ? '+' : ''}{rating.delta})
      {/if}
    </span>
  </span>

  <span class="hl-rating-track" aria-hidden="true">
    <span class="hl-rating-fill" style:width={fill}></span>
  </span>

  <span class="hl-rating-value">{rating.value}</span>

  <span class="hl-rating-steps">
    <button
      type="button"
      class="hl-rating-step"
      disabled={disabled || !rating.canDecrease}
      aria-label={`Decrease ${rating.label} for ${athleteName}`}
      onclick={() => onchange({ key: rating.key, delta: -1 })}
    >
      <Minus size={14} aria-hidden="true" />
    </button>
    <button
      type="button"
      class="hl-rating-step"
      disabled={disabled || !rating.canIncrease}
      aria-label={`Increase ${rating.label} for ${athleteName}`}
      onclick={() => onchange({ key: rating.key, delta: 1 })}
    >
      <Plus size={14} aria-hidden="true" />
    </button>
  </span>
</div>

<style>
  .hl-rating-row {
    display: grid;
    grid-template-areas: 'copy track value steps';
    grid-template-columns: minmax(0, 1fr) minmax(3.5rem, 0.85fr) 2rem auto;
    align-items: center;
    gap: 0.55rem 0.65rem;
    padding: 0.42rem 0;
    border-top: 1px solid color-mix(in srgb, var(--hl-line) 72%, transparent);
  }

  .hl-rating-row:first-child {
    border-top: 0;
  }

  .hl-rating-copy {
    display: flex;
    grid-area: copy;
    min-width: 0;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.1rem 0.5rem;
  }

  .hl-rating-label {
    color: var(--hl-paper);
    font-size: 0.78rem;
    font-weight: 600;
    line-height: 1.25;
  }

  .hl-rating-cost {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }

  .hl-rating-track {
    display: block;
    grid-area: track;
    height: 0.42rem;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--hl-navy) 70%, var(--hl-line));
  }

  .hl-rating-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hl-blue), var(--hl-focus));
  }

  .hl-rating-value {
    grid-area: value;
    color: var(--hl-paper);
    font-family: var(--font-mono);
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    text-align: right;
  }

  .hl-rating-steps {
    display: inline-flex;
    grid-area: steps;
    gap: 0.28rem;
  }

  .hl-rating-step {
    display: inline-grid;
    width: 2.75rem;
    height: 2.75rem;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.5rem;
    background: var(--hl-panel-raised);
    color: var(--hl-paper);
    cursor: pointer;
    outline: none;
    transition:
      border-color 120ms ease,
      background-color 120ms ease;
  }

  .hl-rating-step:hover:not(:disabled) {
    border-color: var(--hl-focus);
    background: color-mix(in srgb, var(--hl-blue) 25%, var(--hl-panel-raised));
  }

  .hl-rating-step:focus-visible {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-rating-step:disabled {
    cursor: not-allowed;
    opacity: 0.38;
  }

  @media (max-width: 560px) {
    .hl-rating-row {
      grid-template-areas:
        'copy value steps'
        'track track track';
      grid-template-columns: minmax(0, 1fr) 2rem auto;
      gap: 0.4rem 0.5rem;
      padding: 0.55rem 0;
    }

    .hl-rating-label {
      font-size: 0.82rem;
    }

    .hl-rating-step {
      width: 2.75rem;
      height: 2.75rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-rating-step {
      transition: none;
    }
  }
</style>

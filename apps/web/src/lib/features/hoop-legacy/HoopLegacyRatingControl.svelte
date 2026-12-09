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

  let editingText = $state<string | null>(null);

  const displayedText = $derived(editingText ?? String(rating.value));
  const sliderMax = $derived(Math.max(rating.value, rating.maxAffordable));
  const sliderDisabled = $derived(disabled || (!rating.canDecrease && sliderMax <= rating.value));
  const fill = $derived.by(() => {
    const span = sliderMax - rating.min;
    const ratio = span <= 0 ? 0 : (rating.value - rating.min) / span;
    return `--ui-range-progress: ${String(Math.min(100, Math.max(0, ratio * 100)))}%`;
  });
  const inputId = $derived(`hl-rating-${rating.key}-value`);
  const noticeId = $derived(`hl-rating-${rating.key}-notice`);
  const capValue = $derived(rating.cap ?? null);
  const headroom = $derived(capValue === null ? null : capValue - rating.value);
  const meterSpan = $derived(Math.max(1, (capValue ?? rating.max) - rating.min));
  const meterFill = $derived(
    `${String(Math.min(100, Math.max(0, ((rating.value - rating.min) / meterSpan) * 100)))}%`,
  );
  const meterCap = $derived(
    capValue === null
      ? null
      : `${String(Math.min(100, Math.max(0, ((capValue - rating.min) / meterSpan) * 100)))}%`,
  );

  function applyValue(value: number): void {
    if (!Number.isFinite(value)) return;
    onchange({ key: rating.key, value: Math.round(value) });
  }

  function commitEntry(): void {
    const text = editingText;
    editingText = null;
    if (text === null || text.trim() === '') return;
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) return;
    const next = Math.round(parsed);
    if (next === rating.value) return;
    onchange({ key: rating.key, value: next });
  }
</script>

<div class="hl-rating-row">
  <span class="hl-rating-copy">
    <span class="hl-rating-label">{rating.label}</span>
    {#if rating.cap != null}
      <span class="hl-rating-cap">
        {#key rating.value}
          <span class="hl-rating-now">{rating.value}</span>
        {/key}
        <span class="hl-rating-cap-sep">now /</span>
        <span class="hl-rating-cap-value">{rating.cap} cap</span>
        {#if (rating.breakerPoints ?? 0) > 0}
          <span class="hl-rating-breaker">
            +{rating.breakerPoints} breaker{rating.breakerPoints === 1 ? '' : 's'}
          </span>
        {/if}
      </span>
    {/if}
    <span class="hl-rating-cost">
      {#if rating.value >= rating.max && rating.maxAffordable <= rating.value}
        At cap
      {:else if rating.cost === 0}
        Next point free
      {:else}
        Next point {rating.cost} pt
      {/if}
      {#if rating.unlimited}
        · No budget limit
      {:else}
        · Highest affordable {rating.maxAffordable}
      {/if}
      {#if rating.effectiveValue != null && rating.delta != null && rating.delta !== 0}
        · Eff {rating.effectiveValue} ({rating.delta > 0 ? '+' : ''}{rating.delta})
      {/if}
    </span>
  </span>

  <span class="hl-rating-controls">
    <button
      type="button"
      class="hl-rating-step"
      disabled={disabled || !rating.canDecrease}
      aria-label={`Decrease ${rating.label} for ${athleteName}`}
      onclick={() => onchange({ key: rating.key, delta: -1 })}
    >
      <Minus size={14} aria-hidden="true" />
    </button>

    <label class="hl-rating-value" for={inputId}>
      <span class="hl-rating-value-sr">{rating.label} for {athleteName}</span>
      <input
        id={inputId}
        class="hl-rating-input"
        type="number"
        inputmode="numeric"
        min={rating.min}
        max={rating.max}
        step="1"
        value={displayedText}
        {disabled}
        aria-describedby={rating.notice ? noticeId : undefined}
        onfocus={() => {
          editingText = String(rating.value);
        }}
        oninput={(event) => {
          editingText = event.currentTarget.value;
        }}
        onblur={commitEntry}
        onkeydown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commitEntry();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            editingText = null;
            event.currentTarget.blur();
          }
        }}
      />
    </label>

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

  <input
    class="hl-rating-slider ui-range"
    type="range"
    min={rating.min}
    max={sliderMax}
    step="1"
    value={rating.value}
    disabled={sliderDisabled}
    style={fill}
    aria-label={`${rating.label} slider for ${athleteName}`}
    aria-valuetext={rating.unlimited
      ? `${String(rating.value)} of ${String(rating.max)}. No budget limit.`
      : `${String(rating.value)} of ${String(rating.max)}. Highest affordable ${String(rating.maxAffordable)}.`}
    oninput={(event) => applyValue(event.currentTarget.valueAsNumber)}
  />

  {#if capValue !== null}
    <span class="hl-rating-meter-row">
      <span
        class="hl-rating-meter"
        data-at-cap={headroom !== null && headroom <= 0}
        aria-hidden="true"
      >
        <span class="hl-rating-meter-fill" style:width={meterFill}></span>
        {#if meterCap !== null}
          <span class="hl-rating-meter-cap" style:left={meterCap}></span>
        {/if}
      </span>
      <span class="hl-rating-headroom">
        {headroom !== null && headroom > 0 ? `${String(headroom)} to cap` : 'At cap'}
      </span>
    </span>
  {/if}

  {#if rating.notice}
    <p class="hl-rating-notice" id={noticeId} role="status">{rating.notice}</p>
  {/if}
</div>

<style>
  .hl-rating-row {
    display: grid;
    grid-template-areas:
      'copy controls'
      'track track'
      'meter meter'
      'notice notice';
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.35rem 0.65rem;
    padding: 0.5rem 0;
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
    gap: 0.1rem 0.5rem;
  }

  .hl-rating-label {
    color: var(--hl-paper);
    font-size: 0.78rem;
    font-weight: 600;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .hl-rating-cost {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.02em;
    line-height: 1.35;
  }

  .hl-rating-cap {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.15rem 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.02em;
    line-height: 1.35;
  }

  .hl-rating-now {
    color: var(--hl-paper);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    animation: hl-rating-pop 220ms ease-out;
  }

  @keyframes hl-rating-pop {
    from {
      color: var(--hl-focus);
      transform: translateY(1px) scale(1.18);
    }
    to {
      transform: none;
    }
  }

  .hl-rating-meter-row {
    display: flex;
    grid-area: meter;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .hl-rating-meter {
    position: relative;
    display: block;
    height: 0.3rem;
    flex: 1 1 auto;
    overflow: visible;
    border-radius: 999px;
    background: color-mix(in srgb, var(--hl-navy) 72%, var(--hl-line));
  }

  .hl-rating-meter-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hl-blue), var(--hl-focus));
    transition: width 160ms ease;
  }

  .hl-rating-meter[data-at-cap='true'] .hl-rating-meter-fill {
    background: linear-gradient(90deg, var(--hl-blue), var(--hl-gold));
  }

  .hl-rating-meter-cap {
    position: absolute;
    top: -0.14rem;
    bottom: -0.14rem;
    width: 2px;
    margin-left: -1px;
    border-radius: 1px;
    background: var(--hl-gold);
  }

  .hl-rating-headroom {
    flex: none;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }

  .hl-rating-cap-sep {
    color: color-mix(in srgb, var(--hl-muted) 70%, transparent);
  }

  .hl-rating-cap-value {
    color: var(--hl-focus);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  .hl-rating-breaker {
    padding: 0.03rem 0.28rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 50%, transparent);
    border-radius: 999px;
    color: var(--hl-gold);
    font-size: 0.5rem;
    letter-spacing: 0.03em;
    white-space: nowrap;
  }

  .hl-rating-controls {
    display: inline-flex;
    grid-area: controls;
    align-items: center;
    gap: 0.28rem;
  }

  .hl-rating-value {
    display: block;
  }

  .hl-rating-value-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .hl-rating-input {
    width: 3.4rem;
    height: 2.75rem;
    padding: 0 0.35rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 55%, var(--hl-panel));
    color: var(--hl-paper);
    font-family: var(--font-mono);
    font-size: 0.82rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    outline: none;
    text-align: center;
  }

  .hl-rating-input:focus-visible {
    border-color: var(--hl-focus);
    outline: 3px solid var(--hl-focus);
    outline-offset: 1px;
  }

  .hl-rating-slider {
    grid-area: track;
    width: 100%;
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

  .hl-rating-notice {
    grid-area: notice;
    margin: 0;
    color: var(--hl-gold);
    font-size: 0.62rem;
    line-height: 1.4;
  }

  @media (max-width: 400px) {
    .hl-rating-row {
      grid-template-areas:
        'copy copy'
        'controls controls'
        'track track'
        'meter meter'
        'notice notice';
    }

    .hl-rating-controls {
      width: 100%;
      justify-content: flex-end;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-rating-step,
    .hl-rating-meter-fill {
      transition: none;
    }

    .hl-rating-now {
      animation: none;
    }
  }
</style>

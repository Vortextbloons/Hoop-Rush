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
  const stepClass =
    'grid min-h-11 min-w-11 place-items-center rounded-lg border border-[var(--hl-line-strong)] bg-[var(--hl-panel-raised)] text-[var(--hl-paper)] disabled:opacity-45';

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

<div
  class="grid min-w-0 gap-1.5 border-t border-[color-mix(in_srgb,var(--hl-line)_65%,transparent)] py-3"
>
  <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
    <span class="grid min-w-0 gap-0.5">
      <span class="font-bold">{rating.label}</span>
      {#if rating.cap != null}
        <span class="hl-muted text-sm">
          {#key rating.value}<span>{rating.value}</span>{/key}
          <span>now /</span>
          <span class="text-[var(--hl-paper)]">{rating.cap} cap</span>
          {#if (rating.breakerPoints ?? 0) > 0}
            <span class="font-semibold text-[var(--hl-gold)]">
              +{rating.breakerPoints} breaker{rating.breakerPoints === 1 ? '' : 's'}
            </span>
          {/if}
        </span>
      {/if}
      <span class="hl-muted text-xs">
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

    <span class="flex items-center gap-1.5">
      <button
        type="button"
        class={stepClass}
        disabled={disabled || !rating.canDecrease}
        aria-label={`Decrease ${rating.label} for ${athleteName}`}
        onclick={() => onchange({ key: rating.key, delta: -1 })}
      >
        <Minus size={14} aria-hidden="true" />
      </button>
      <label for={inputId}>
        <span class="sr-only">{rating.label} for {athleteName}</span>
        <input
          id={inputId}
          class="hl-in w-[4.25rem] text-center font-bold"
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
        class={stepClass}
        disabled={disabled || !rating.canIncrease}
        aria-label={`Increase ${rating.label} for ${athleteName}`}
        onclick={() => onchange({ key: rating.key, delta: 1 })}
      >
        <Plus size={14} aria-hidden="true" />
      </button>
    </span>
  </div>

  <input
    class="ui-range w-full"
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
    <span class="flex items-center gap-2">
      <span
        class="hl-meter min-w-0 flex-1"
        data-at-cap={headroom !== null && headroom <= 0}
        aria-hidden="true"
      >
        <span style:width={meterFill}></span>
        {#if meterCap !== null}
          <span class="hl-meter-cap" style:left={meterCap}></span>
        {/if}
      </span>
      <span class="hl-muted font-mono text-[0.65rem] font-bold uppercase tracking-wide">
        {headroom !== null && headroom > 0 ? `${String(headroom)} to cap` : 'At cap'}
      </span>
    </span>
  {/if}

  {#if rating.notice}
    <p class="text-sm text-[var(--hl-gold)]" id={noticeId} role="status">{rating.notice}</p>
  {/if}
</div>

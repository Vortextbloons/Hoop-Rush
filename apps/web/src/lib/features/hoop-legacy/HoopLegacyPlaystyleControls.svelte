<script lang="ts">
  import type { HoopLegacyPlaystyleTendencyKey } from '@hoop-rush/data-contracts';
  import type { HoopLegacyPlaystyleControlView } from './hoop-legacy-view.js';

  let {
    controls,
    disabled = false,
    idPrefix = 'hl-playstyle',
    onchange,
    onclear,
  }: {
    readonly controls: readonly HoopLegacyPlaystyleControlView[];
    readonly disabled?: boolean;
    readonly idPrefix?: string;
    readonly onchange: (key: HoopLegacyPlaystyleTendencyKey, value: number) => void;
    readonly onclear?: (key: HoopLegacyPlaystyleTendencyKey) => void;
  } = $props();

  function fillFor(value: number): string {
    return `--ui-range-progress: ${String(Math.min(100, Math.max(0, value)))}%`;
  }

  function commitEntry(key: HoopLegacyPlaystyleTendencyKey, raw: string, current: number): void {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const next = Math.min(100, Math.max(0, Math.round(parsed)));
    if (next !== current) onchange(key, next);
  }
</script>

<div class="hl-style-controls">
  {#each controls as control (control.key)}
    {@const inputId = `${idPrefix}-${control.key}-value`}
    {@const sliderId = `${idPrefix}-${control.key}-slider`}
    <div class="hl-style-row">
      <div class="hl-style-copy">
        <label class="hl-style-label" for={sliderId}>{control.label}</label>
        <p class="hl-style-summary" id={`${idPrefix}-${control.key}-summary`}>{control.summary}</p>
        {#if control.statusLabel !== null}
          <p class="hl-style-status">{control.statusLabel}</p>
        {/if}
      </div>
      <div class="hl-style-entry">
        <label class="hl-style-sr" for={inputId}>{control.label} value, 0 to 100</label>
        <input
          id={inputId}
          class="hl-style-input"
          type="number"
          inputmode="numeric"
          min="0"
          max="100"
          step="1"
          value={control.value}
          {disabled}
          aria-describedby={`${idPrefix}-${control.key}-summary`}
          onchange={(event) => commitEntry(control.key, event.currentTarget.value, control.value)}
        />
        {#if control.canClear && onclear !== undefined}
          <button
            type="button"
            class="hl-style-clear"
            {disabled}
            aria-label={control.clearLabel ?? `Reset ${control.label}`}
            onclick={() => onclear(control.key)}
          >
            {control.clearLabel ?? 'Reset'}
          </button>
        {/if}
      </div>
      <input
        id={sliderId}
        class="hl-style-slider ui-range"
        type="range"
        min="0"
        max="100"
        step="1"
        value={control.value}
        {disabled}
        style={fillFor(control.value)}
        aria-describedby={`${idPrefix}-${control.key}-summary`}
        aria-valuetext={`${control.label} ${String(control.value)} of 100`}
        onchange={(event) => onchange(control.key, Math.round(event.currentTarget.valueAsNumber))}
        oninput={(event) => onchange(control.key, Math.round(event.currentTarget.valueAsNumber))}
      />
    </div>
  {/each}
</div>

<style>
  .hl-style-controls {
    display: grid;
    gap: 0.85rem;
    margin-top: 0.9rem;
  }

  .hl-style-row {
    display: grid;
    grid-template-areas:
      'copy entry'
      'track track';
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    gap: 0.35rem 0.9rem;
    padding-top: 0.85rem;
    border-top: 1px solid color-mix(in srgb, var(--hl-line) 72%, transparent);
  }

  .hl-style-row:first-child {
    border-top: 0;
    padding-top: 0;
  }

  .hl-style-copy {
    grid-area: copy;
    min-width: 0;
  }

  .hl-style-label {
    color: var(--hl-paper);
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1.3;
  }

  .hl-style-summary {
    margin: 0.15rem 0 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hl-style-status {
    margin: 0.2rem 0 0;
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.02em;
  }

  .hl-style-entry {
    display: flex;
    grid-area: entry;
    align-items: center;
    gap: 0.45rem;
  }

  .hl-style-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .hl-style-input {
    width: 4rem;
    min-height: 2.75rem;
    padding: 0.45rem 0.35rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 55%, var(--hl-panel));
    color: var(--hl-paper);
    font: inherit;
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    text-align: center;
    outline: none;
  }

  .hl-style-input:focus-visible {
    border-color: var(--hl-focus);
    outline: 3px solid var(--hl-focus);
    outline-offset: 1px;
  }

  .hl-style-clear {
    min-height: 2.75rem;
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.5rem;
    background: var(--hl-panel-raised);
    color: var(--hl-paper);
    font: inherit;
    font-size: 0.72rem;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }

  .hl-style-clear:hover:not(:disabled) {
    border-color: var(--hl-focus);
    background: color-mix(in srgb, var(--hl-blue) 25%, var(--hl-panel-raised));
  }

  .hl-style-clear:focus-visible {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-style-clear:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .hl-style-slider {
    grid-area: track;
    width: 100%;
    min-height: 2.75rem;
  }

  @media (max-width: 560px) {
    .hl-style-row {
      grid-template-areas:
        'copy copy'
        'entry entry'
        'track track';
    }

    .hl-style-entry {
      justify-content: flex-end;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-style-clear {
      transition: none;
    }
  }
</style>

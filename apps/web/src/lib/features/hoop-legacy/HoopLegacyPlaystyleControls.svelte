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

<div class="grid gap-4">
  {#each controls as control (control.key)}
    {@const inputId = `${idPrefix}-${control.key}-value`}
    {@const sliderId = `${idPrefix}-${control.key}-slider`}
    <div class="grid min-w-0 gap-2">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="min-w-0">
          <label class="font-bold" for={sliderId}>{control.label}</label>
          <p class="hl-muted mt-0.5 text-sm" id={`${idPrefix}-${control.key}-summary`}>
            {control.summary}
          </p>
          {#if control.statusLabel !== null}
            <p class="mt-0.5 text-sm font-semibold text-[var(--hl-gold)]">{control.statusLabel}</p>
          {/if}
        </div>
        <div class="flex items-center gap-2">
          <label class="sr-only" for={inputId}>{control.label} value, 0 to 100</label>
          <input
            id={inputId}
            class="hl-in w-20"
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
              class="min-h-11 rounded-lg border border-[var(--hl-line-strong)] bg-[var(--hl-panel-raised)] px-3 font-bold text-[var(--hl-muted)]"
              {disabled}
              aria-label={control.clearLabel ?? `Reset ${control.label}`}
              onclick={() => onclear(control.key)}
            >
              {control.clearLabel ?? 'Reset'}
            </button>
          {/if}
        </div>
      </div>
      <input
        id={sliderId}
        class="ui-range w-full"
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

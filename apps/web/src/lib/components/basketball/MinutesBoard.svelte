<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Lock, LockOpen, Minus, Plus } from '@lucide/svelte';
  import type { MinutesBoardGroup, MinutesBoardRow } from '#lib/ui/player-view.js';
  import Meter from '../ui/Meter.svelte';
  import PlayerPortrait from './PlayerPortrait.svelte';
  import RatingRing from './RatingRing.svelte';

  let {
    groups,
    budgetTotal,
    maxPerPlayer,
    title = 'Team minute budget',
    budgetUnitLabel = undefined,
    lockedLabel = 'locked',
    showLock = true,
    showSlider = true,
    disabled = false,
    onMinutes,
    onToggleLock = null,
    message = null,
    note = null,
    presets = null,
    rowExtras = null,
    class: className = '',
  }: {
    groups: readonly MinutesBoardGroup[];
    budgetTotal: number;
    maxPerPlayer: number;
    title?: string;
    budgetUnitLabel?: string;
    lockedLabel?: string;
    showLock?: boolean;
    showSlider?: boolean;
    disabled?: boolean;
    onMinutes: (playerId: string, minutes: number) => void;
    onToggleLock?: ((playerId: string) => void) | null;
    /** Optional override for the live summary line under the budget meter. */
    message?: string | null;
    note?: string | null;
    presets?: Snippet | null;
    rowExtras?: Snippet<[MinutesBoardRow]> | null;
    class?: string;
  } = $props();

  const allRows = $derived(groups.flatMap((group) => group.rows));
  const lockedCount = $derived(allRows.filter((row) => row.locked === true).length);
  const totalMinutes = $derived(allRows.reduce((sum, row) => sum + row.minutes, 0));
  const remainingMinutes = $derived(budgetTotal - totalMinutes);
  const budgetTone = $derived(
    remainingMinutes === 0 ? 'positive' : remainingMinutes < 0 ? 'negative' : 'primary',
  );
  const budgetSummary = $derived(
    remainingMinutes === 0
      ? `All ${String(budgetTotal)} minutes assigned.`
      : remainingMinutes > 0
        ? `${String(remainingMinutes)} ${remainingMinutes === 1 ? 'minute' : 'minutes'} left to assign.`
        : `${String(Math.abs(remainingMinutes))} ${Math.abs(remainingMinutes) === 1 ? 'minute' : 'minutes'} over ${String(budgetTotal)}.`,
  );
  const statusMessage = $derived(message ?? budgetSummary);
  const unitLabel = $derived(budgetUnitLabel ?? `/ ${String(budgetTotal)} min`);
  const canLock = $derived(showLock && onToggleLock !== null);

  function clampValue(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(maxPerPlayer, Math.round(value)));
  }
</script>

<div class={['minutes-board', className]} aria-label="Minutes plan">
  <div class="min-budget">
    <div class="min-budget-head">
      <div>
        <p class="min-kicker">{title}</p>
        <p class="min-total">
          <strong>{totalMinutes}</strong>
          <span>{unitLabel}</span>
        </p>
      </div>
      <div class="min-budget-chips">
        {#if lockedCount > 0}
          <span class="min-chip">{lockedCount} {lockedLabel}</span>
        {/if}
        <span class="min-chip" data-tone={budgetTone}>
          {remainingMinutes === 0
            ? 'Balanced'
            : remainingMinutes > 0
              ? `${remainingMinutes} left`
              : `${Math.abs(remainingMinutes)} over`}
        </span>
      </div>
    </div>
    <Meter
      value={Math.min(totalMinutes, budgetTotal)}
      min={0}
      max={budgetTotal}
      tone={budgetTone}
      size="lg"
      ariaLabel={`${String(totalMinutes)} of ${String(budgetTotal)} minutes assigned`}
      valueText={budgetSummary}
    />
    <p class="min-status" aria-live="polite">{statusMessage}</p>
  </div>

  {#if presets !== null}
    <div class="min-presets">{@render presets()}</div>
  {/if}

  <div class="min-groups">
    {#each groups as group (group.key)}
      {@const groupTotal = group.rows.reduce((sum, row) => sum + row.minutes, 0)}
      <section class="min-group" aria-label={`${group.label} minutes`}>
        <header class="min-group-head">
          <p class="min-kicker">{group.label}</p>
          <p class="min-group-total">{groupTotal} min</p>
        </header>
        <ul class="min-rows">
          {#each group.rows as row (row.id)}
            {@const locked = row.locked === true}
            {@const controlsDisabled = disabled || row.disabled === true || locked}
            <li class="min-row" data-locked={locked ? 'true' : undefined}>
              <div class="min-player">
                <span class="min-avatar">
                  <PlayerPortrait
                    playerId={row.portraitId ?? row.id}
                    descriptor={row.portrait}
                    displayName={row.name}
                    variant="circle"
                  />
                </span>
                <div class="min-player-text">
                  <strong class="min-name">{row.name}</strong>
                  <span class="min-meta">
                    {#if row.meta !== undefined && row.meta !== ''}
                      <span>{row.meta}</span>
                    {/if}
                    {#if row.overall !== undefined && row.overall !== null}
                      <RatingRing overall={row.overall} size="xs" />
                    {/if}
                    {#if row.injured}
                      <span class="min-tag" data-kind="out">Out</span>
                    {/if}
                    {#if locked}
                      <span class="min-tag" data-kind="lock">Locked</span>
                    {/if}
                    {#each row.badges ?? [] as badge (badge.label)}
                      <span class="min-tag" data-kind={badge.kind ?? 'accent'}>{badge.label}</span>
                    {/each}
                  </span>
                </div>
              </div>

              <div class="min-control">
                <div class="min-line">
                  <button
                    type="button"
                    class="min-step"
                    disabled={controlsDisabled || row.minutes <= 0}
                    aria-label={`Decrease minutes for ${row.name}`}
                    onclick={() => onMinutes(row.id, clampValue(row.minutes - 1))}
                  >
                    <Minus size={13} aria-hidden="true" />
                  </button>
                  <label class="min-number-wrap">
                    <span class="sr-only">Minutes for {row.name}</span>
                    <input
                      type="number"
                      inputmode="numeric"
                      min="0"
                      max={maxPerPlayer}
                      step="1"
                      class="min-number"
                      value={row.minutes}
                      disabled={controlsDisabled}
                      oninput={(event) => {
                        const raw = event.currentTarget.valueAsNumber;
                        if (Number.isFinite(raw)) onMinutes(row.id, clampValue(raw));
                      }}
                      onblur={(event) => {
                        if (!Number.isFinite(event.currentTarget.valueAsNumber)) {
                          event.currentTarget.value = String(row.minutes);
                        }
                      }}
                    />
                    <span class="min-unit" aria-hidden="true">min</span>
                  </label>
                  <button
                    type="button"
                    class="min-step"
                    disabled={controlsDisabled || row.minutes >= maxPerPlayer}
                    aria-label={`Increase minutes for ${row.name}`}
                    onclick={() => onMinutes(row.id, clampValue(row.minutes + 1))}
                  >
                    <Plus size={13} aria-hidden="true" />
                  </button>
                  {#if canLock}
                    <button
                      type="button"
                      class="min-lock"
                      data-locked={locked ? 'true' : undefined}
                      disabled={disabled || row.disabled === true}
                      aria-pressed={locked}
                      aria-label={locked
                        ? `Unlock minutes for ${row.name}`
                        : `Lock minutes for ${row.name}`}
                      onclick={() => onToggleLock?.(row.id)}
                    >
                      {#if locked}
                        <Lock size={13} aria-hidden="true" />
                      {:else}
                        <LockOpen size={13} aria-hidden="true" />
                      {/if}
                    </button>
                  {/if}
                </div>
                {#if showSlider}
                  <input
                    type="range"
                    class="min-slider"
                    min="0"
                    max={maxPerPlayer}
                    step="1"
                    value={row.minutes}
                    disabled={controlsDisabled}
                    style={`--min-pct:${(row.minutes / maxPerPlayer) * 100}%`}
                    aria-label={`Minutes slider for ${row.name}`}
                    aria-valuetext={`${String(row.minutes)} minutes`}
                    oninput={(event) =>
                      onMinutes(row.id, clampValue(event.currentTarget.valueAsNumber))}
                  />
                {/if}
              </div>

              {#if rowExtras !== null}
                <div class="min-extra">{@render rowExtras(row)}</div>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>

  {#if note !== null && note !== ''}
    <p class="min-note">{note}</p>
  {/if}
</div>

<style>
  .minutes-board {
    display: grid;
    min-width: 0;
    gap: 0.75rem;
  }

  .min-kicker {
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: var(--ui-text-label, 0.75rem);
    font-weight: 600;
    letter-spacing: 0.01em;
    line-height: 1.3;
  }

  .min-budget {
    display: grid;
    gap: 0.4rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-radius: 0.32rem;
    background:
      radial-gradient(
        65% 130% at 0% 0%,
        color-mix(in oklab, var(--ui-accent) 14%, transparent) 0%,
        transparent 68%
      ),
      color-mix(in oklab, var(--ui-surface-well, #080a0e) 72%, transparent);
  }

  .min-budget-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .min-total {
    display: flex;
    align-items: baseline;
    gap: 0.32rem;
    margin: 0.1rem 0 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .min-total strong {
    font-size: clamp(2rem, 3.4vw, 2.65rem);
    font-weight: 800;
    letter-spacing: -0.02em;
  }

  .min-total span {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .min-budget-chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.375rem;
  }

  .min-chip {
    display: inline-flex;
    align-items: center;
    padding: 0.2rem 0.48rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-radius: 0.2rem;
    background: color-mix(in oklab, var(--ui-surface-2, #171b23) 82%, transparent);
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.2;
    white-space: nowrap;
  }

  .min-chip[data-tone='positive'] {
    border-color: color-mix(in oklab, var(--ui-good, #2ec971) 45%, transparent);
    background: color-mix(in oklab, var(--ui-good, #2ec971) 12%, transparent);
    color: color-mix(in oklab, var(--ui-good, #2ec971) 60%, white);
  }

  .min-chip[data-tone='primary'] {
    border-color: var(--ui-accent-border, var(--ui-accent));
    background: var(--ui-accent-soft, color-mix(in oklab, var(--ui-accent) 16%, transparent));
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .min-chip[data-tone='negative'] {
    border-color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 50%, transparent);
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 13%, transparent);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 45%, white);
  }

  .min-status {
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.35;
  }

  .min-presets {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  .min-groups {
    display: grid;
    min-width: 0;
    gap: 0.85rem;
  }

  @media (min-width: 1320px) {
    .min-groups {
      grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
      align-items: start;
    }
  }

  .min-group {
    display: grid;
    min-width: 0;
    align-content: start;
    gap: 0.375rem;
  }

  .min-group-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0 0.125rem;
  }

  .min-group-total {
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
    font-weight: 600;
  }

  .min-rows {
    display: grid;
    gap: 0.375rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .min-row {
    display: grid;
    min-width: 0;
    gap: 0.45rem;
    padding: 0.5rem 0.55rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
    border-left: 3px solid color-mix(in oklab, var(--ui-accent) 55%, transparent);
    border-radius: 0.3rem;
    background: color-mix(in oklab, var(--ui-surface-1, #11141a) 76%, transparent);
  }

  .min-row[data-locked='true'] {
    border-color: var(--ui-accent-border, var(--ui-accent));
    border-left-color: var(--ui-accent);
    background: color-mix(in oklab, var(--ui-accent) 8%, var(--ui-surface-1, #11141a));
  }

  .min-player {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
  }

  .min-avatar {
    display: block;
    width: 2.25rem;
    height: 2.25rem;
    flex: none;
    overflow: hidden;
    border-radius: 999px;
    background: var(--ui-surface-2, #171b23);
  }

  .min-player-text {
    display: grid;
    min-width: 0;
    gap: 0.125rem;
  }

  .min-name {
    overflow: hidden;
    color: var(--ui-ink, #f3f1eb);
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .min-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.1875rem 0.375rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
  }

  .min-control {
    display: grid;
    min-width: 0;
    gap: 0.35rem;
  }

  .min-line {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }

  .min-step,
  .min-lock {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    min-width: 2.25rem;
    padding: 0;
    border: 1px solid var(--ui-line-strong, rgb(243 241 235 / 0.22));
    border-radius: 0.24rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 82%, transparent);
    color: var(--ui-ink, #f3f1eb);
    cursor: pointer;
    outline: none;
  }

  .min-step:hover:not(:disabled) {
    border-color: var(--ui-accent);
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .min-step:focus-visible,
  .min-lock:focus-visible,
  .min-number:focus-visible,
  .min-slider:focus-visible {
    outline: 2px solid var(--ui-accent);
    outline-offset: 2px;
  }

  .min-step:disabled,
  .min-lock:disabled {
    cursor: not-allowed;
    opacity: 0.38;
  }

  .min-lock {
    margin-left: auto;
    border-radius: 999px;
  }

  .min-lock[data-locked='true'] {
    border-color: var(--ui-accent);
    background: var(--ui-accent);
    color: var(--ui-accent-ink, #f7f9fc);
  }

  .min-number-wrap {
    display: inline-flex;
    min-width: 0;
    flex: 1;
    align-items: baseline;
    justify-content: center;
    gap: 0.22rem;
    padding: 0.15rem 0.35rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-radius: 0.24rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 62%, transparent);
  }

  .min-number {
    width: 2.25rem;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.86rem;
    font-weight: 700;
    text-align: right;
    outline: none;
    font-variant-numeric: tabular-nums;
    appearance: textfield;
    -moz-appearance: textfield;
  }

  .min-number::-webkit-outer-spin-button,
  .min-number::-webkit-inner-spin-button {
    margin: 0;
    appearance: none;
  }

  .min-number:disabled {
    opacity: 0.65;
  }

  .min-unit {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
    font-weight: 600;
  }

  .min-slider {
    --min-pct: 50%;
    width: 100%;
    height: 1.35rem;
    margin: 0;
    background: transparent;
    cursor: pointer;
    outline: none;
    appearance: none;
    -webkit-appearance: none;
  }

  .min-slider:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .min-slider::-webkit-slider-runnable-track {
    height: 0.42rem;
    border: 1px solid var(--ui-line-strong, rgb(243 241 235 / 0.22));
    border-radius: 999px;
    background: linear-gradient(
      to right,
      var(--ui-accent) 0 var(--min-pct),
      color-mix(in oklab, var(--ui-surface-well, #080a0e) 90%, transparent) var(--min-pct) 100%
    );
  }

  .min-slider::-webkit-slider-thumb {
    box-sizing: border-box;
    width: 0.95rem;
    height: 0.95rem;
    margin-top: -0.33rem;
    border: 2px solid var(--ui-surface-well, #0b0d10);
    border-radius: 999px;
    background: var(--ui-ink, #f3f1eb);
    appearance: none;
    -webkit-appearance: none;
  }

  .min-slider::-moz-range-track {
    height: 0.42rem;
    border: 1px solid var(--ui-line-strong, rgb(243 241 235 / 0.22));
    border-radius: 999px;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 90%, transparent);
  }

  .min-slider::-moz-range-progress {
    height: 0.42rem;
    border-radius: 999px;
    background: var(--ui-accent);
  }

  .min-slider::-moz-range-thumb {
    box-sizing: border-box;
    width: 0.95rem;
    height: 0.95rem;
    border: 2px solid var(--ui-surface-well, #0b0d10);
    border-radius: 999px;
    background: var(--ui-ink, #f3f1eb);
  }

  .min-tag {
    display: inline-flex;
    align-items: center;
    padding: 0.05rem 0.26rem;
    border-radius: 0.12rem;
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.5625rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .min-tag[data-kind='out'] {
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 20%, transparent);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 45%, white);
  }

  .min-tag[data-kind='lock'] {
    background: var(--ui-accent-soft, color-mix(in oklab, var(--ui-accent) 16%, transparent));
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .min-tag[data-kind='accent'] {
    background: color-mix(in oklab, var(--ui-accent-2, var(--ui-accent)) 20%, transparent);
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .min-extra {
    min-width: 0;
  }

  .min-note {
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.35;
  }

  /* Shared desktop scale-up (>=1024px) — keeps the Hot Seat density. */
  @media (min-width: 1024px) {
    .min-budget {
      gap: 0.488rem;
      padding: 0.793rem 0.915rem;
    }
    .min-budget-head {
      gap: 0.61rem;
    }
    .min-total {
      gap: 0.3904rem;
    }
    .min-total span {
      font-size: 0.8731rem;
    }
    .min-chip {
      padding: 0.244rem 0.5856rem;
      font-size: 0.7937rem;
    }
    .min-groups {
      gap: 1.037rem;
    }
    .min-row {
      gap: 0.549rem;
      padding: 0.61rem 0.671rem;
    }
    .min-player {
      gap: 0.61rem;
    }
    .min-control {
      gap: 0.427rem;
    }
    .min-line {
      gap: 0.366rem;
    }
    .min-step,
    .min-lock {
      width: 2.79rem;
      height: 2.79rem;
      min-width: 2.79rem;
    }
    .min-number-wrap {
      gap: 0.2684rem;
      padding: 0.183rem 0.427rem;
    }
    .min-number {
      font-size: 1.0492rem;
    }
    .min-unit {
      font-size: 0.7937rem;
    }
    .min-slider::-webkit-slider-thumb {
      width: 1.178rem;
      height: 1.178rem;
    }
    .min-slider::-moz-range-thumb {
      width: 1.178rem;
      height: 1.178rem;
    }
    .min-tag {
      padding: 0.061rem 0.3172rem;
      font-size: 0.7425rem;
    }
  }
</style>

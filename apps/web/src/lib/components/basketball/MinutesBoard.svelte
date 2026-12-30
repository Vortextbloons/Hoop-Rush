<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte';
  import { Lock, LockOpen, Minus, Plus, RefreshCw } from '@lucide/svelte';
  import type { MinutesBoardGroup, MinutesBoardRow } from '#lib/ui/player-view.js';
  import Meter, { type MeterSegment } from '../ui/Meter.svelte';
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
    onAutoBalance = null,
    autoBalanceLabel = 'Auto-balance',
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
    /** When set, a contextual auto-balance action appears in the budget header while the total is off. */
    onAutoBalance?: (() => void) | null;
    autoBalanceLabel?: string;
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

  const groupTotals = $derived(
    groups.map((group) => ({
      key: group.key,
      label: group.label,
      total: group.rows.reduce((sum, row) => sum + row.minutes, 0),
    })),
  );

  // Segmented budget meter: one segment per group. Balanced reads green,
  // in-progress uses the accent pair, and over-budget scales segments to the
  // full bar in warn tones (a plain fill would cap at 100% and hide the overage).
  const budgetSegments = $derived.by(
    (): ReadonlyArray<{
      label: string;
      total: number;
      widthPct: number;
      tone: MeterSegment['tone'];
    }> | null => {
      if (groups.length < 2 || totalMinutes <= 0) return null;
      const over = remainingMinutes < 0;
      const balanced = remainingMinutes === 0;
      return groupTotals.map((group, index) => {
        const widthPct = over
          ? (group.total / totalMinutes) * 100
          : (group.total / budgetTotal) * 100;
        const tone: MeterSegment['tone'] = over
          ? index % 2 === 0
            ? 'negative'
            : 'warning'
          : balanced
            ? 'positive'
            : index % 2 === 0
              ? 'accent'
              : 'primary';
        return { label: group.label, total: group.total, widthPct, tone };
      });
    },
  );

  const scaleMarks = $derived([
    ...new Set([0, 0.25, 0.5, 0.75, 1].map((fraction) => Math.round(fraction * maxPerPlayer))),
  ]);
  const sliderTickPcts = [0, 25, 50, 75, 100] as const;

  // Debounce the polite live region so a slider drag does not queue an
  // announcement per minute tick; the visible status text stays instant.
  let announcedStatus = $state('');
  $effect(() => {
    const value = statusMessage;
    const timer = setTimeout(() => {
      announcedStatus = value;
    }, 450);
    return () => clearTimeout(timer);
  });

  // Compact sticky budget: the sentinel above the budget flips `budgetStuck`
  // once the header pins, so the status/legend collapse while it is pinned.
  let budgetStuck = $state(false);
  function trackSentinel(el: HTMLDivElement): (() => void) | undefined {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        budgetStuck =
          entry !== undefined && !entry.isIntersecting && entry.boundingClientRect.top < 0;
      },
      { rootMargin: '-8px 0px 0px 0px', threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }

  function clampValue(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(maxPerPlayer, Math.round(value)));
  }

  function isRowDisabled(row: MinutesBoardRow): boolean {
    return disabled || row.disabled === true || row.locked === true;
  }

  function stepRow(playerId: string, delta: number): void {
    const row = allRows.find((candidate) => candidate.id === playerId);
    if (row === undefined || isRowDisabled(row)) return;
    const next = clampValue(row.minutes + delta);
    if (next !== row.minutes) onMinutes(row.id, next);
  }

  // Press-and-hold stepper repeat: a quick tap still lands exactly one step
  // via the click handler; a hold repeats and suppresses that trailing click.
  let holdTimeout: ReturnType<typeof setTimeout> | undefined = undefined;
  let holdInterval: ReturnType<typeof setInterval> | undefined = undefined;
  let suppressStepClick = false;

  function clearHoldTimers(): void {
    if (holdTimeout !== undefined) {
      clearTimeout(holdTimeout);
      holdTimeout = undefined;
    }
    if (holdInterval !== undefined) {
      clearInterval(holdInterval);
      holdInterval = undefined;
    }
  }

  function stopHold(): void {
    const wasRepeating = holdInterval !== undefined;
    clearHoldTimers();
    if (wasRepeating) {
      suppressStepClick = true;
      setTimeout(() => {
        suppressStepClick = false;
      }, 150);
    }
  }

  function startHold(playerId: string, delta: number, event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    clearHoldTimers();
    holdTimeout = setTimeout(() => {
      stepRow(playerId, delta);
      holdInterval = setInterval(() => stepRow(playerId, delta), 70);
    }, 380);
  }

  function handleStepClick(playerId: string, delta: number): void {
    if (suppressStepClick) {
      suppressStepClick = false;
      return;
    }
    stepRow(playerId, delta);
  }

  onDestroy(clearHoldTimers);
</script>

<div
  class={['minutes-board', className]}
  aria-label="Minutes plan"
  data-stuck={budgetStuck ? 'true' : undefined}
>
  <div {@attach trackSentinel} class="min-sentinel" aria-hidden="true"></div>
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
        {#if remainingMinutes !== 0 && onAutoBalance !== null}
          <button
            type="button"
            class="min-autobalance"
            {disabled}
            onclick={() => onAutoBalance?.()}
          >
            <RefreshCw size={12} aria-hidden="true" />
            {autoBalanceLabel}
          </button>
        {/if}
      </div>
    </div>
    <Meter
      value={Math.min(totalMinutes, budgetTotal)}
      min={0}
      max={budgetTotal}
      tone={budgetTone}
      size="lg"
      segments={budgetSegments}
      class="min-budget-meter"
      ariaLabel={`${String(totalMinutes)} of ${String(budgetTotal)} minutes assigned`}
      valueText={budgetSummary}
    />
    {#if budgetSegments !== null}
      <div class="min-legend" aria-hidden="true">
        {#each budgetSegments as segment (segment.label)}
          <span class="min-legend-item">
            <i data-tone={segment.tone}></i>
            {segment.label}
            {segment.total} min
          </span>
        {/each}
      </div>
    {/if}
    <p class="min-status">{statusMessage}</p>
    <span class="sr-only" aria-live="polite">{announcedStatus}</span>
  </div>

  {#if presets !== null}
    <div class="min-presets">{@render presets()}</div>
  {/if}

  <div class="min-groups">
    {#each groups as group, groupIndex (group.key)}
      {@const groupTotal = group.rows.reduce((sum, row) => sum + row.minutes, 0)}
      <section
        class="min-group"
        data-first={groupIndex === 0 ? 'true' : undefined}
        aria-label={`${group.label} minutes`}
      >
        <header class="min-group-head">
          <p class="min-kicker">{group.label}</p>
          <p class="min-group-total">{groupTotal} min</p>
        </header>
        <p class="min-scale" aria-hidden="true">
          {#each scaleMarks as mark (mark)}
            <span>{mark}</span>
          {/each}
        </p>
        <ul class="min-rows">
          {#each group.rows as row (row.id)}
            {@const locked = row.locked === true}
            {@const controlsDisabled = disabled || row.disabled === true || locked}
            <li
              class="min-row"
              data-locked={locked ? 'true' : undefined}
              data-injured={row.injured ? 'true' : undefined}
            >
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
                      <RatingRing overall={row.overall} size="sm" />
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
                    onclick={() => handleStepClick(row.id, -1)}
                    onpointerdown={(event) => startHold(row.id, -1, event)}
                    onpointerup={stopHold}
                    onpointercancel={stopHold}
                    onpointerleave={stopHold}
                    oncontextmenu={(event) => event.preventDefault()}
                  >
                    <Minus size={17} aria-hidden="true" />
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
                      onfocus={(event) => event.currentTarget.select()}
                      onkeydown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          event.currentTarget.blur();
                        } else if (event.key === 'Escape') {
                          event.currentTarget.value = String(row.minutes);
                          event.currentTarget.blur();
                        }
                      }}
                      onblur={(event) => {
                        const raw = event.currentTarget.valueAsNumber;
                        if (Number.isFinite(raw)) {
                          onMinutes(row.id, clampValue(raw));
                        } else {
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
                    onclick={() => handleStepClick(row.id, 1)}
                    onpointerdown={(event) => startHold(row.id, 1, event)}
                    onpointerup={stopHold}
                    onpointercancel={stopHold}
                    onpointerleave={stopHold}
                    oncontextmenu={(event) => event.preventDefault()}
                  >
                    <Plus size={17} aria-hidden="true" />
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
                        <Lock size={16} aria-hidden="true" />
                      {:else}
                        <LockOpen size={16} aria-hidden="true" />
                      {/if}
                    </button>
                  {/if}
                </div>
                {#if showSlider}
                  <div
                    class="min-slider-wrap"
                    data-over={remainingMinutes < 0 ? 'true' : undefined}
                    style={`--min-pct:${(row.minutes / maxPerPlayer) * 100}`}
                  >
                    <span class="min-bubble" aria-hidden="true">
                      {row.minutes}
                      {#if remainingMinutes < 0}
                        <span class="min-bubble-over">+{Math.abs(remainingMinutes)} over</span>
                      {/if}
                    </span>
                    <input
                      type="range"
                      class="min-slider"
                      min="0"
                      max={maxPerPlayer}
                      step="1"
                      value={row.minutes}
                      disabled={controlsDisabled}
                      aria-label={`Minutes slider for ${row.name}`}
                      aria-valuetext={`${String(row.minutes)} minutes`}
                      oninput={(event) =>
                        onMinutes(row.id, clampValue(event.currentTarget.valueAsNumber))}
                    />
                    <div class="min-ticks" aria-hidden="true">
                      {#each sliderTickPcts as pct (pct)}
                        <i style:left={`${String(pct)}%`}></i>
                      {/each}
                    </div>
                  </div>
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
    /* Layout breakpoints below are against the board's own width, not the
       viewport: the board often shares a row with a preview sidebar. */
    container-type: inline-size;
    --min-thumb: 1.45rem;
    display: grid;
    min-width: 0;
    gap: 0.9rem;
  }

  .min-sentinel {
    height: 1px;
    margin-bottom: -0.7rem;
  }

  .min-kicker {
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .min-budget {
    /* Stays reachable while long minute lists scroll: pinned under the
       viewport top (modes with shell chrome can offset via the variable). */
    position: sticky;
    top: var(--min-sticky-top, 0.5rem);
    z-index: 20;
    align-self: start;
    display: grid;
    gap: 0.4rem;
    padding: 0.85rem 0.95rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-radius: 0.4rem;
    background:
      radial-gradient(
        65% 130% at 0% 0%,
        color-mix(in oklab, var(--ui-accent) 14%, transparent) 0%,
        transparent 68%
      ),
      color-mix(in oklab, var(--ui-surface-well, #080a0e) 88%, transparent);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }

  .minutes-board[data-stuck='true'] .min-budget {
    padding-block: 0.5rem;
    box-shadow: 0 0.75rem 1.5rem rgb(0 0 0 / 0.35);
  }

  .minutes-board[data-stuck='true'] .min-status,
  .minutes-board[data-stuck='true'] .min-legend {
    display: none;
  }

  .minutes-board[data-stuck='true'] .min-total strong {
    font-size: 1.45rem;
  }

  .min-autobalance {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2.75rem;
    padding: 0.4rem 0.8rem;
    border: 1px solid var(--ui-accent-border, var(--ui-accent));
    border-radius: 0.3rem;
    background: var(--ui-accent-soft, color-mix(in oklab, var(--ui-accent) 16%, transparent));
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.85rem;
    font-weight: 700;
    line-height: 1.2;
    cursor: pointer;
    white-space: nowrap;
  }

  .min-autobalance:hover:not(:disabled) {
    filter: brightness(1.15);
  }

  .min-autobalance:focus-visible {
    outline: 2px solid var(--ui-accent);
    outline-offset: 2px;
  }

  .min-autobalance:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .min-budget-meter :global(.ui-meter-segment + .ui-meter-segment) {
    border-left: 2px solid var(--color-background, #0b0d10);
  }

  .min-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 1rem;
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.78rem;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .min-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .min-legend-item i {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 999px;
    background: var(--ui-muted, #a8b0be);
  }

  .min-legend-item i[data-tone='accent'] {
    background: var(--color-accent);
  }

  .min-legend-item i[data-tone='primary'] {
    background: var(--color-primary);
  }

  .min-legend-item i[data-tone='positive'] {
    background: var(--color-positive);
  }

  .min-legend-item i[data-tone='warning'] {
    background: color-mix(in oklab, var(--color-accent) 72%, var(--color-negative));
  }

  .min-legend-item i[data-tone='negative'] {
    background: var(--color-negative);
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
    min-height: 2rem;
    padding: 0.3rem 0.65rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-radius: 999px;
    background: color-mix(in oklab, var(--ui-surface-2, #171b23) 82%, transparent);
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.78rem;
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
    font-size: 0.9rem;
    font-weight: 600;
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

  /* Wide board (by its own width): groups side by side, rows stacked in
     each narrower column. Mid-width single column goes one-line per row. */
  @container (min-width: 64rem) {
    .min-groups {
      grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
      align-items: start;
    }
  }

  @container (min-width: 40rem) and (max-width: 63.999rem) {
    .min-row {
      grid-template-columns: minmax(11rem, 15rem) minmax(0, 1fr);
      align-items: center;
    }

    .min-control {
      display: flex;
      align-items: center;
      gap: 0.65rem;
    }

    .min-slider-wrap {
      order: -1;
      flex: 1;
      min-width: 0;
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
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    background: color-mix(in oklab, var(--ui-surface-2, #171b23) 82%, transparent);
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.8rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .min-scale {
    display: flex;
    justify-content: space-between;
    /* Aligns the end labels with the slider ticks (thumb-radius inset). */
    margin: 0 calc(var(--min-thumb, 1.15rem) / 2);
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.68rem;
    font-weight: 600;
    line-height: 1.2;
    opacity: 0.85;
  }

  .min-scale span:first-child {
    text-align: left;
  }

  .min-scale span:last-child {
    text-align: right;
  }

  .min-rows {
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .min-row {
    display: grid;
    min-width: 0;
    gap: 0.6rem;
    padding: 0.75rem 0.8rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
    border-left: 4px solid color-mix(in oklab, var(--ui-accent) 55%, transparent);
    border-radius: 0.4rem;
    background: color-mix(in oklab, var(--ui-surface-1, #11141a) 76%, transparent);
  }

  .min-group[data-first='true'] .min-row {
    border-left-color: var(--color-accent, var(--ui-accent));
    background: color-mix(
      in oklab,
      var(--color-accent, var(--ui-accent)) 6%,
      color-mix(in oklab, var(--ui-surface-1, #11141a) 82%, transparent)
    );
  }

  .min-row[data-locked='true'] {
    border-color: var(--ui-accent-border, var(--ui-accent));
    border-left-color: var(--ui-accent);
    background: color-mix(in oklab, var(--ui-accent) 8%, var(--ui-surface-1, #11141a));
  }

  .min-row:hover {
    border-color: var(--ui-line-strong, rgb(243 241 235 / 0.22));
  }

  .min-row[data-injured='true'] .min-player {
    opacity: 0.72;
  }

  .min-player {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
  }

  .min-avatar {
    display: block;
    width: 3rem;
    height: 3rem;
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
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1.1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .min-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.45rem;
    margin-top: 0.15rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.78rem;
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
    width: 2.75rem;
    height: 2.75rem;
    min-width: 2.75rem;
    padding: 0;
    border: 1px solid var(--ui-line-strong, rgb(243 241 235 / 0.22));
    border-radius: 0.3rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 82%, transparent);
    color: var(--ui-ink, #f3f1eb);
    cursor: pointer;
    outline: none;
    touch-action: manipulation;
    user-select: none;
    -webkit-user-select: none;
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
    border-radius: 999px;
  }

  /* Unlocked locks are minor actions: quiet until the row is engaged
     (hover-capable pointers only — touch always sees the lock). */
  @media (hover: hover) {
    .min-lock:not([data-locked='true']) {
      opacity: 0.45;
    }

    .min-row:hover .min-lock,
    .min-row:focus-within .min-lock {
      opacity: 1;
    }
  }

  .min-lock[data-locked='true'] {
    border-color: var(--ui-accent);
    background: var(--ui-accent);
    color: var(--ui-accent-ink, #f7f9fc);
  }

  .min-number-wrap {
    /* Fixed-width readout glued to the steppers: stretching it across the
       row pinned −/+ to opposite edges and wasted the tap travel. */
    display: inline-flex;
    flex: none;
    width: 5.1rem;
    min-height: 2.75rem;
    align-items: center;
    justify-content: center;
    gap: 0.25rem;
    padding: 0.15rem 0.4rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-radius: 0.3rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 62%, transparent);
  }

  .min-number {
    width: 2.6rem;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 1.15rem;
    font-weight: 800;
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
    font-size: 0.75rem;
    font-weight: 700;
  }

  .min-slider-wrap {
    --min-fill: var(--ui-accent);
    position: relative;
    min-width: 0;
  }

  .min-slider-wrap[data-over='true'] {
    --min-fill: var(--ui-bad, #ef4d4d);
  }

  .min-bubble {
    position: absolute;
    top: 0;
    left: clamp(
      1.1rem,
      calc(var(--min-thumb) / 2 + (100% - var(--min-thumb)) * var(--min-pct, 0) / 100),
      calc(100% - 1.1rem)
    );
    z-index: 3;
    display: inline-flex;
    align-items: baseline;
    gap: 0.3rem;
    padding: 0.12rem 0.45rem;
    border-radius: 999px;
    background: var(--ui-accent);
    color: var(--ui-accent-ink, #f7f9fc);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.85rem;
    font-weight: 800;
    line-height: 1.3;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transform: translate(-50%, -130%);
    transition:
      opacity 120ms ease,
      transform 120ms ease;
  }

  .min-slider-wrap[data-over='true'] .min-bubble {
    background: var(--ui-bad, #ef4d4d);
  }

  .min-bubble-over {
    font-size: 0.5625rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .min-slider-wrap:focus-within .min-bubble,
  .min-slider-wrap:has(.min-slider:active) .min-bubble {
    opacity: 1;
    transform: translate(-50%, -115%);
  }

  @media (prefers-reduced-motion: reduce) {
    .min-bubble {
      transition: none;
    }
  }

  .min-slider {
    width: 100%;
    height: 2.1rem;
    margin: 0;
    background: transparent;
    cursor: grab;
    outline: none;
    appearance: none;
    -webkit-appearance: none;
  }

  .min-slider:active {
    cursor: grabbing;
  }

  .min-slider:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .min-slider::-webkit-slider-runnable-track {
    height: 0.8rem;
    border: 1px solid var(--ui-line-strong, rgb(243 241 235 / 0.22));
    border-radius: 999px;
    background: linear-gradient(
      to right,
      var(--min-fill) 0 calc(var(--min-pct, 0) * 1%),
      color-mix(in oklab, var(--ui-surface-well, #080a0e) 90%, transparent)
        calc(var(--min-pct, 0) * 1%) 100%
    );
  }

  .min-slider::-webkit-slider-thumb {
    box-sizing: border-box;
    width: var(--min-thumb);
    height: var(--min-thumb);
    margin-top: calc((0.8rem - var(--min-thumb)) / 2);
    border: 2px solid var(--ui-surface-well, #0b0d10);
    border-radius: 999px;
    background: var(--ui-ink, #f3f1eb);
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
    appearance: none;
    -webkit-appearance: none;
  }

  .min-slider::-moz-range-track {
    height: 0.8rem;
    border: 1px solid var(--ui-line-strong, rgb(243 241 235 / 0.22));
    border-radius: 999px;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 90%, transparent);
  }

  .min-slider::-moz-range-progress {
    height: 0.8rem;
    border-radius: 999px;
    background: var(--min-fill);
  }

  .min-slider::-moz-range-thumb {
    box-sizing: border-box;
    width: var(--min-thumb);
    height: var(--min-thumb);
    border: 2px solid var(--ui-surface-well, #0b0d10);
    border-radius: 999px;
    background: var(--ui-ink, #f3f1eb);
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
  }

  .min-ticks {
    position: relative;
    height: 0.3rem;
    margin: -0.2rem calc(var(--min-thumb) / 2) 0;
  }

  .min-ticks i {
    position: absolute;
    top: 0;
    width: 1px;
    height: 100%;
    background: var(--ui-line-strong, rgb(243 241 235 / 0.22));
    transform: translateX(-0.5px);
  }

  /* Touch: match the shared .ui-range coarse metrics (44px hit area,
     1.4rem thumb) — a finger covers the thumb, so the bubble above it
     (not the thumb itself) carries the value while dragging. */
  @media (pointer: coarse) {
    .min-step,
    .min-lock {
      width: 2.75rem;
      height: 2.75rem;
      min-width: 2.75rem;
    }

    .min-number-wrap {
      min-height: 2.75rem;
    }

    .min-autobalance {
      min-height: 2.75rem;
    }

    .minutes-board {
      --min-thumb: 1.75rem;
    }

    .min-slider {
      height: 2.75rem;
    }
  }

  .min-tag {
    display: inline-flex;
    align-items: center;
    padding: 0.12rem 0.4rem;
    border-radius: 999px;
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.7rem;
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
    font-size: 0.85rem;
    line-height: 1.45;
  }

  /* Desktop scale-up (>=1024px): a further step up from the chunky base
     sizes so rows stay big and tactile on large monitors. */
  @media (min-width: 1024px) {
    .min-chip {
      font-size: 0.9rem;
    }
    .min-row {
      gap: 0.7rem;
      padding: 0.9rem 0.95rem;
    }
    .min-avatar {
      width: 3.4rem;
      height: 3.4rem;
    }
    .min-name {
      font-size: 1.3rem;
    }
    .min-meta {
      font-size: 0.88rem;
    }
    .min-step,
    .min-lock {
      width: 3rem;
      height: 3rem;
      min-width: 3rem;
    }
    .min-number-wrap {
      min-height: 3rem;
    }
    .min-number {
      font-size: 1.3rem;
    }
    .minutes-board {
      --min-thumb: 1.65rem;
    }
  }
</style>

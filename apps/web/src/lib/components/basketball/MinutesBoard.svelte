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
    message?: string | null;
    note?: string | null;
    presets?: Snippet | null;
    rowExtras?: Snippet<[MinutesBoardRow]> | null;
    onAutoBalance?: (() => void) | null;
    autoBalanceLabel?: string;
    class?: string;
  } = $props();

  const allRows = $derived(groups.flatMap((group) => group.rows));
  const lockedCount = $derived(allRows.filter((row) => row.locked === true).length);
  const activeCount = $derived(allRows.filter((row) => row.minutes > 0).length);
  const dnpCount = $derived(allRows.length - activeCount);
  const totalMinutes = $derived(allRows.reduce((sum, row) => sum + row.minutes, 0));
  const remainingMinutes = $derived(budgetTotal - totalMinutes);
  const budgetState = $derived(
    remainingMinutes === 0 ? 'balanced' : remainingMinutes < 0 ? 'over' : 'under',
  );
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
    groups.map((group) => {
      const total = group.rows.reduce((sum, row) => sum + row.minutes, 0);
      const pct = budgetTotal > 0 ? Math.round((total / budgetTotal) * 100) : 0;
      const active = group.rows.filter((row) => row.minutes > 0).length;
      return {
        key: group.key,
        label: group.label,
        total,
        pct,
        active,
        count: group.rows.length,
      };
    }),
  );

  const budgetSegments = $derived.by(
    (): ReadonlyArray<{
      label: string;
      total: number;
      pct: number;
      widthPct: number;
      tone: MeterSegment['tone'];
      role: 'primary' | 'secondary' | 'over';
    }> | null => {
      if (groups.length < 2 || totalMinutes <= 0) return null;
      const over = remainingMinutes < 0;
      return groupTotals.map((group, index) => {
        const widthPct = over
          ? (group.total / totalMinutes) * 100
          : (group.total / budgetTotal) * 100;
        const tone: MeterSegment['tone'] = over
          ? index % 2 === 0
            ? 'negative'
            : 'warning'
          : index % 2 === 0
            ? 'primary'
            : 'accent';
        return {
          label: group.label,
          total: group.total,
          pct: group.pct,
          widthPct,
          tone,
          role: over ? 'over' : index % 2 === 0 ? 'primary' : 'secondary',
        };
      });
    },
  );

  const scaleMarks = $derived([
    ...new Set([0, 0.25, 0.5, 0.75, 1].map((fraction) => Math.round(fraction * maxPerPlayer))),
  ]);

  let draggingId = $state<string | null>(null);

  let announcedStatus = $state('');
  $effect(() => {
    const value = statusMessage;
    const timer = setTimeout(() => {
      announcedStatus = value;
    }, 450);
    return () => clearTimeout(timer);
  });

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

  // Publishes the first group's natural list height as --min-bench-cap so
  // later groups cap (and scroll) at exactly the starters' height instead
  // of a guessed rem value that drifts from the real row height.
  function syncBenchCap(el: HTMLUListElement): (() => void) | undefined {
    if (!el.matches('.min-group[data-first="true"] .min-rows')) return undefined;
    const board = el.closest('.minutes-board');
    if (!(board instanceof HTMLElement) || typeof ResizeObserver === 'undefined') return undefined;
    const apply = () => {
      board.style.setProperty('--min-bench-cap', `${String(el.offsetHeight)}px`);
    };
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    apply();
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

  function formatDelta(delta: number): string {
    return delta > 0 ? `+${String(delta)}` : `−${String(Math.abs(delta))}`;
  }

  function fatigueLevel(fatigue: number): 'high' | 'mid' | 'low' {
    if (fatigue >= 70) return 'high';
    if (fatigue >= 45) return 'mid';
    return 'low';
  }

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
  data-state={budgetState}
>
  <div {@attach trackSentinel} class="min-sentinel" aria-hidden="true"></div>

  <div class="min-budget">
    <div class="min-budget-head">
      <div class="min-total-row">
        <p class="min-kicker-sr sr-only">{title}</p>
        <p class="min-total" data-state={budgetState}>
          <strong>{totalMinutes}</strong>
          <span>{unitLabel}</span>
        </p>
        <span class="min-status-pill" data-tone={budgetTone}>
          {#if remainingMinutes === 0}
            <span class="min-status-dot" aria-hidden="true"></span>Balanced
          {:else if remainingMinutes > 0}
            {remainingMinutes} left
          {:else}
            +{Math.abs(remainingMinutes)} over
          {/if}
        </span>
      </div>

      <div class="min-budget-right">
        {#if budgetSegments !== null}
          <div class="min-legend" aria-hidden="true">
            {#each budgetSegments as segment (segment.label)}
              <span class="min-legend-item">
                <i data-role={segment.role}></i>
                <span class="min-legend-label">{segment.label}</span>
                <strong>{segment.total}m</strong>
                <span class="min-legend-pct">{segment.pct}%</span>
              </span>
            {/each}
          </div>
        {/if}
        <span class="min-chip">
          <b>{activeCount}</b> active{#if dnpCount > 0}
            <span class="min-chip-sep">·</span>{dnpCount} DNP
          {/if}
        </span>
        {#if lockedCount > 0}
          <span class="min-chip" data-kind="locked">
            <Lock size={11} aria-hidden="true" />
            {lockedCount}
            {lockedLabel}
          </span>
        {/if}
        {#if onAutoBalance !== null}
          <button
            type="button"
            class="min-autobalance"
            data-hidden={remainingMinutes === 0 ? 'true' : undefined}
            disabled={disabled || remainingMinutes === 0}
            onclick={() => onAutoBalance?.()}
          >
            <RefreshCw size={14} aria-hidden="true" />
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
      size="md"
      segments={budgetSegments}
      class="min-budget-meter"
      ariaLabel={`${String(totalMinutes)} of ${String(budgetTotal)} minutes assigned`}
      valueText={budgetSummary}
    />

    {#if presets !== null}
      <div class="min-presets">{@render presets()}</div>
    {/if}
    <span class="sr-only" aria-live="polite">{announcedStatus}</span>
  </div>

  <div class="min-groups">
    {#each groups as group, groupIndex (group.key)}
      {@const groupStat = groupTotals[groupIndex]}
      {@const isFirstGroup = groupIndex === 0}
      <section
        class="min-group"
        data-first={isFirstGroup ? 'true' : undefined}
        aria-label={`${group.label} minutes`}
      >
        <header class="min-group-head">
          <div class="min-group-title-wrap">
            <p class="min-kicker">{group.label}</p>
            <span class="min-group-total">
              <strong>{groupStat?.total ?? 0}</strong><small>m</small>
              {#if budgetTotal > 0}
                <span class="min-group-pct">{groupStat?.pct ?? 0}%</span>
              {/if}
            </span>
          </div>
          {#if showSlider}
            <div class="min-scale" aria-hidden="true">
              {#each scaleMarks as mark, markIndex (mark)}
                <span>{mark}{markIndex === scaleMarks.length - 1 ? 'm' : ''}</span>
              {/each}
            </div>
          {/if}
        </header>

        <ul class="min-rows" {@attach syncBenchCap}>
          {#each group.rows as row (row.id)}
            {@const locked = row.locked === true}
            {@const controlsDisabled = disabled || row.disabled === true || locked}
            {@const pct =
              maxPerPlayer > 0 ? Math.max(0, Math.min(100, (row.minutes / maxPerPlayer) * 100)) : 0}
            {@const isStarter = isFirstGroup || row.isStarter === true}
            {@const isBenchZero = !isStarter && row.minutes === 0 && !row.injured}
            {@const isHeavy = row.minutes >= 36}
            {@const limit = row.limitMinutes ?? null}
            {@const limitPct =
              limit !== null && maxPerPlayer > 0
                ? Math.max(0, Math.min(100, (limit / maxPerPlayer) * 100))
                : null}
            {@const overLimit = limit !== null && row.minutes > limit}
            {@const delta = row.delta ?? 0}
            {@const hasFatigue =
              row.fatigue !== undefined && row.fatigue !== null && row.fatigue >= 30}
            <li
              class="min-row"
              data-starter={isStarter ? 'true' : undefined}
              data-locked={locked ? 'true' : undefined}
              data-injured={row.injured ? 'true' : undefined}
              data-zero={isBenchZero ? 'true' : undefined}
              data-heavy={isHeavy && !overLimit ? 'true' : undefined}
              data-over-limit={overLimit ? 'true' : undefined}
              data-dragging={draggingId === row.id ? 'true' : undefined}
              style={`--min-pct:${pct}`}
            >
              <div class="row-portrait" aria-hidden="true">
                <PlayerPortrait
                  playerId={row.portraitId ?? row.id}
                  descriptor={row.portrait}
                  displayName={row.name}
                  variant="cutout"
                  frame="card"
                  eager={isStarter}
                />
              </div>
              <div class="row-portrait-fade" aria-hidden="true"></div>

              <div class="row-body">
                <div class="row-top">
                  <div class="row-id">
                    <div class="row-name-line">
                      {#if row.slotLabel}
                        <span class="min-slot">{row.slotLabel}</span>
                      {/if}
                      <strong class="min-name">{row.name}</strong>
                      {#if row.overall !== undefined && row.overall !== null}
                        <RatingRing overall={row.overall} size="sm" label={false} />
                      {/if}
                    </div>
                    <div class="min-meta">
                      {#if row.meta !== undefined && row.meta !== ''}
                        <span>{row.meta}</span>
                      {/if}
                      {#if hasFatigue}
                        {@const f = Math.round(row.fatigue ?? 0)}
                        <span
                          class="min-fatigue"
                          data-level={fatigueLevel(f)}
                          title={`Fatigue ${String(f)} / 100`}
                        >
                          <i aria-hidden="true"></i>{f}%
                        </span>
                      {/if}
                      {#if row.injured}
                        <span class="min-tag" data-kind="out">Out</span>
                      {/if}
                      {#if isBenchZero}
                        <span class="min-tag" data-kind="muted">DNP</span>
                      {/if}
                      {#if overLimit}
                        <span class="min-tag" data-kind="warn">Cap {limit}m</span>
                      {:else if isHeavy && !row.injured}
                        <span class="min-tag" data-kind="warn">Heavy</span>
                      {/if}
                      {#each row.badges ?? [] as badge (badge.label)}
                        <span class="min-tag" data-kind={badge.kind ?? 'accent'}>
                          {badge.label}
                        </span>
                      {/each}
                    </div>
                  </div>

                  <div class="row-controls">
                    <span
                      class="min-delta"
                      data-dir={delta > 0 ? 'up' : 'down'}
                      data-hidden={delta === 0 ? 'true' : undefined}
                      aria-hidden={delta === 0 ? true : undefined}
                      aria-label={`${delta > 0 ? 'Up' : 'Down'} ${String(Math.abs(delta))} minutes from saved`}
                    >
                      {formatDelta(delta)}
                    </span>
                    <div class="min-stepper">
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
                        <Minus size={16} aria-hidden="true" />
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
                        <span class="min-unit" aria-hidden="true">m</span>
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
                        <Plus size={16} aria-hidden="true" />
                      </button>
                    </div>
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
                        title={locked ? 'Unlock minutes' : 'Lock minutes during auto-balance'}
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
                </div>

                {#if showSlider}
                  <div
                    class="min-slider-wrap"
                    data-over={remainingMinutes < 0 ? 'true' : undefined}
                    data-over-limit={overLimit ? 'true' : undefined}
                    data-heavy={isHeavy && !overLimit ? 'true' : undefined}
                    data-starter={isStarter ? 'true' : undefined}
                  >
                    <div class="min-track-layer" aria-hidden="true">
                      <div class="min-track-rail">
                        <span class="min-track-fill"></span>
                        <span class="min-track-grid">
                          <i style:left="25%"></i>
                          <i data-mid="true" style:left="50%"></i>
                          <i style:left="75%"></i>
                        </span>
                        {#if limitPct !== null}
                          <span
                            class="min-limit-mark"
                            style:left={`${String(limitPct)}%`}
                            title={`Minutes limit: ${String(limit)}m`}
                          ></span>
                        {/if}
                      </div>
                    </div>
                    <span class="min-bubble" aria-hidden="true">
                      {row.minutes}<small>m</small>
                      {#if overLimit}
                        <span class="min-bubble-note">Cap {limit}</span>
                      {:else if remainingMinutes < 0}
                        <span class="min-bubble-note">+{Math.abs(remainingMinutes)}</span>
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
                      onpointerdown={() => (draggingId = row.id)}
                      onpointerup={() => {
                        if (draggingId === row.id) draggingId = null;
                      }}
                      onpointercancel={() => {
                        if (draggingId === row.id) draggingId = null;
                      }}
                      onblur={() => {
                        if (draggingId === row.id) draggingId = null;
                      }}
                      oninput={(event) =>
                        onMinutes(row.id, clampValue(event.currentTarget.valueAsNumber))}
                    />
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
    container-type: inline-size;
    --min-thumb: 0.72rem;
    --min-thumb-h: 1.5rem;
    --min-track-h: 0.75rem;
    display: grid;
    min-width: 0;
    gap: 0.65rem;
  }

  .min-sentinel {
    height: 1px;
    margin-bottom: -0.55rem;
  }

  .min-kicker {
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 0.92rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    line-height: 1;
    text-transform: uppercase;
  }

  /* ------------------------------------------------------------------------ */
  /* Lean sticky budget bar                                                   */
  /* ------------------------------------------------------------------------ */

  .min-budget {
    position: sticky;
    top: var(--min-sticky-top, 0.5rem);
    z-index: 25;
    align-self: start;
    display: grid;
    gap: 0.38rem;
    padding: 0.55rem 0.78rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-top: 2px solid var(--ui-accent);
    border-radius: 0.42rem;
    background:
      radial-gradient(
        50% 140% at 0% 0%,
        color-mix(in oklab, var(--ui-accent) 16%, transparent) 0%,
        transparent 62%
      ),
      color-mix(in oklab, var(--ui-surface-well, #080a0e) 93%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    box-shadow: 0 12px 24px -20px rgb(0 0 0 / 0.85);
    transition:
      padding 160ms ease,
      border-top-color 160ms ease,
      box-shadow 160ms ease;
  }

  .minutes-board[data-state='balanced'] .min-budget {
    border-top-color: var(--ui-good, #2ec971);
  }

  .minutes-board[data-state='over'] .min-budget {
    border-top-color: var(--ui-bad, #ef4d4d);
  }

  .minutes-board[data-stuck='true'] .min-budget {
    padding-block: 0.4rem;
    box-shadow: 0 14px 28px -12px rgb(0 0 0 / 0.72);
  }

  .minutes-board[data-stuck='true'] .min-legend {
    display: none;
  }

  .minutes-board[data-stuck='true'] .min-total strong {
    font-size: 1.45rem;
  }

  .min-budget-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.75rem;
  }

  .min-total-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .min-total {
    display: flex;
    align-items: baseline;
    gap: 0.25rem;
    margin: 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .min-total strong {
    font-size: clamp(1.6rem, 2.2vw, 1.95rem);
    font-weight: 800;
    letter-spacing: -0.02em;
    transition:
      font-size 160ms ease,
      color 160ms ease;
  }

  .min-total[data-state='over'] strong {
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 60%, white);
  }

  .min-total span {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.66rem;
    font-weight: 600;
    text-transform: uppercase;
  }

  .min-status-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.14rem 0.48rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.12));
    border-radius: 999px;
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.7rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    line-height: 1.2;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .min-status-pill[data-tone='positive'] {
    border-color: color-mix(in oklab, var(--ui-good, #2ec971) 50%, transparent);
    background: color-mix(in oklab, var(--ui-good, #2ec971) 14%, transparent);
    color: color-mix(in oklab, var(--ui-good, #2ec971) 68%, white);
  }

  .min-status-pill[data-tone='primary'] {
    border-color: var(--ui-accent-border, var(--ui-accent));
    background: var(--ui-accent-soft, color-mix(in oklab, var(--ui-accent) 16%, transparent));
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .min-status-pill[data-tone='negative'] {
    border-color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 58%, transparent);
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 16%, transparent);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 58%, white);
  }

  .min-status-dot {
    width: 0.38rem;
    height: 0.38rem;
    border-radius: 999px;
    background: var(--ui-good, #2ec971);
    box-shadow: 0 0 8px color-mix(in oklab, var(--ui-good, #2ec971) 80%, transparent);
  }

  .min-budget-right {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.35rem 0.65rem;
  }

  .min-legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.75rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.72rem;
    font-weight: 600;
  }

  .min-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }

  .min-legend-item i {
    width: 0.46rem;
    height: 0.46rem;
    border-radius: 2px;
    background: var(--ui-muted, #a8b0be);
  }

  .min-legend-item i[data-role='primary'] {
    background: var(--ui-accent);
  }

  .min-legend-item i[data-role='secondary'] {
    background: color-mix(in oklab, var(--ui-accent-2, #c8d0df) 85%, #f3f1eb);
  }

  .min-legend-item i[data-role='over'] {
    background: var(--ui-bad, #ef4d4d);
  }

  .min-legend-label {
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .min-legend-item strong {
    color: var(--ui-ink, #f3f1eb);
    font-variant-numeric: tabular-nums;
  }

  .min-legend-pct {
    color: var(--ui-dim, #818a9a);
  }

  .min-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.26rem;
    min-height: 1.8rem;
    padding: 0.12rem 0.55rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-radius: 999px;
    background: color-mix(in oklab, var(--ui-surface-2, #171b23) 78%, transparent);
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.72rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .min-chip b {
    color: var(--ui-ink, #f3f1eb);
  }

  .min-chip-sep {
    opacity: 0.45;
  }

  .min-chip[data-kind='locked'] {
    border-color: var(--ui-accent-border, var(--ui-accent));
    background: var(--ui-accent-soft, color-mix(in oklab, var(--ui-accent) 16%, transparent));
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .min-autobalance {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    min-height: 1.9rem;
    padding: 0.2rem 0.75rem;
    border: 1px solid var(--ui-accent);
    border-radius: 999px;
    background: var(--ui-accent);
    color: var(--ui-accent-ink, #0b0d10);
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.8rem;
    font-weight: 800;
    cursor: pointer;
    white-space: nowrap;
  }

  .min-autobalance:hover:not(:disabled) {
    filter: brightness(1.1);
  }

  .min-autobalance:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .min-budget-meter :global(.ui-meter-track) {
    height: 0.42rem;
    background: color-mix(in oklab, var(--ui-surface-3, #202530) 90%, black);
    box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.55);
  }

  .min-budget-meter :global(.ui-meter-segment[data-tone='primary']) {
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--ui-accent) 78%, black),
      var(--ui-accent)
    );
  }

  .min-budget-meter :global(.ui-meter-segment[data-tone='accent']) {
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--ui-accent-2, #9aa4b6) 72%, var(--ui-surface-2, #171b23)),
      color-mix(in oklab, var(--ui-accent-2, #c8d0df) 88%, #f3f1eb)
    );
  }

  .min-budget-meter :global(.ui-meter-segment + .ui-meter-segment) {
    border-left: 2px solid var(--ui-surface-well, #080a0e);
  }

  .min-presets {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  /* ------------------------------------------------------------------------ */
  /* Single vertical hierarchy: Starters first, then Bench                    */
  /* ------------------------------------------------------------------------ */

  .min-groups {
    display: grid;
    min-width: 0;
    gap: 1.05rem;
  }

  .min-group {
    display: grid;
    min-width: 0;
    align-content: start;
    gap: 0.42rem;
  }

  .min-group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0 0.15rem 0.22rem;
    border-bottom: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.08));
  }

  .min-group-title-wrap {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .min-group[data-first='true'] .min-kicker {
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .min-group-total {
    display: inline-flex;
    align-items: baseline;
    gap: 0.08rem;
    margin: 0;
    padding: 0.08rem 0.42rem;
    border-radius: 999px;
    background: color-mix(in oklab, var(--ui-surface-2, #171b23) 90%, transparent);
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.08));
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.78rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .min-group-total small {
    color: var(--ui-muted, #a8b0be);
    font-size: 0.68rem;
  }

  .min-group-pct {
    margin-left: 0.28rem;
    padding-left: 0.28rem;
    border-left: 1px solid var(--ui-line, rgb(243 241 235 / 0.14));
    color: var(--ui-muted, #a8b0be);
    font-size: 0.72rem;
    font-weight: 600;
  }

  .min-scale {
    display: flex;
    justify-content: space-between;
    width: clamp(9rem, 32%, 15rem);
    color: var(--ui-dim, #818a9a);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.72rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  /* ------------------------------------------------------------------------ */
  /* Space-efficient BIG-portrait horizontal box                              */
  /* ------------------------------------------------------------------------ */

  .min-rows {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* Wide boards pair rows into cards so the slider track stays a useful
     length instead of stretching across the whole row into a void. */
  @container (min-width: 62rem) {
    .min-rows {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.55rem;
    }
  }

  .min-row {
    --card-accent: color-mix(in oklab, var(--ui-accent-2, #8e98aa) 78%, var(--ui-surface-3));
    position: relative;
    display: flex;
    min-width: 0;
    min-height: 5.35rem;
    overflow: hidden;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.1));
    border-left: 3px solid color-mix(in oklab, var(--card-accent) 72%, transparent);
    border-radius: 0.42rem;
    background: color-mix(in oklab, var(--ui-surface-1, #11141a) 88%, black);
    transition:
      border-color 140ms ease,
      box-shadow 140ms ease,
      opacity 160ms ease;
  }

  .min-row[data-starter='true'] {
    --card-accent: var(--ui-accent);
    border-left-color: var(--ui-accent);
    background: linear-gradient(
      115deg,
      color-mix(in oklab, var(--ui-accent) 13%, var(--ui-surface-2, #171b23)) 0%,
      color-mix(in oklab, var(--ui-surface-1, #11141a) 96%, black) 48%
    );
  }

  .min-row:hover {
    border-color: color-mix(in oklab, var(--card-accent) 52%, var(--ui-line-strong));
    box-shadow: 0 8px 22px -18px rgb(0 0 0 / 0.9);
  }

  .min-row[data-dragging='true'] {
    border-color: var(--ui-accent);
    box-shadow:
      0 0 0 1px color-mix(in oklab, var(--ui-accent) 36%, transparent),
      0 10px 24px -16px color-mix(in oklab, var(--ui-accent) 55%, transparent);
  }

  .min-row[data-locked='true'] {
    border-color: color-mix(in oklab, var(--ui-accent) 62%, transparent);
    border-left-color: var(--ui-accent);
  }

  .min-row[data-zero='true'] {
    opacity: 0.6;
    border-left-color: var(--ui-line, rgb(243 241 235 / 0.14));
  }

  .min-row[data-zero='true']:hover,
  .min-row[data-zero='true']:focus-within {
    opacity: 0.97;
  }

  .min-row[data-zero='true'] .row-portrait {
    filter: grayscale(0.72) brightness(0.84);
  }

  .min-row[data-zero='true']:hover .row-portrait,
  .min-row[data-zero='true']:focus-within .row-portrait {
    filter: none;
  }

  .min-row[data-injured='true'] .row-portrait {
    filter: grayscale(0.45) brightness(0.8);
  }

  .row-portrait {
    position: absolute;
    inset: 0.1rem auto 0 -0.1rem;
    z-index: 1;
    width: 6.2rem;
    pointer-events: none;
    transition:
      filter 160ms ease,
      transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .min-row:hover .row-portrait {
    transform: scale(1.04);
  }

  .row-portrait
    :global(
      .hs-portrait[data-variant='cutout'][data-frame='card'] .hs-portrait-img[data-nba='false']
    ) {
    border: 0;
    border-radius: 0;
    box-shadow: none;
    aspect-ratio: auto;
  }

  .row-portrait :global(.hs-portrait[data-frame='card'] .hs-portrait-crest) {
    border: 0;
    border-radius: 0;
    box-shadow: none;
    background: transparent;
  }

  .row-portrait :global(.hs-portrait[data-frame='card'] .hs-portrait-crest-initials) {
    font-size: 1.95rem;
    opacity: 0.45;
  }

  .row-portrait-fade {
    position: absolute;
    inset: 0;
    z-index: 2;
    background: linear-gradient(
      90deg,
      transparent 0%,
      transparent 3.6rem,
      color-mix(in oklab, var(--ui-surface-1, #11141a) 84%, transparent) 5.5rem,
      color-mix(in oklab, var(--ui-surface-1, #11141a) 96%, black) 6.9rem
    );
    pointer-events: none;
  }

  .row-body {
    position: relative;
    z-index: 3;
    display: grid;
    flex: 1;
    min-width: 0;
    align-content: space-between;
    gap: 0.32rem;
    padding: 0.52rem 0.72rem 0.42rem 5.45rem;
  }

  .row-top {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.35rem 0.6rem;
  }

  .row-id {
    display: grid;
    min-width: 0;
    flex: 1 1 8.5rem;
    gap: 0.14rem;
  }

  .row-name-line {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.32rem;
  }

  .min-slot {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    padding: 0.12rem 0.4rem;
    border: 1px solid color-mix(in oklab, var(--ui-accent) 48%, transparent);
    border-radius: 0.2rem;
    background: color-mix(in oklab, var(--ui-accent) 18%, #080a0e);
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1.15;
  }

  .min-name {
    overflow: hidden;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.42rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.015em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .min-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.2rem 0.32rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.78rem;
    line-height: 1.3;
  }

  .min-fatigue {
    display: inline-flex;
    align-items: center;
    gap: 0.18rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .min-fatigue i {
    width: 0.34rem;
    height: 0.34rem;
    border-radius: 999px;
    background: var(--ui-good, #2ec971);
  }

  .min-fatigue[data-level='mid'] {
    color: var(--ui-warn, #f0a83a);
  }

  .min-fatigue[data-level='mid'] i {
    background: var(--ui-warn, #f0a83a);
  }

  .min-fatigue[data-level='high'] {
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 58%, white);
  }

  .min-fatigue[data-level='high'] i {
    background: var(--ui-bad, #ef4d4d);
  }

  /* ------------------------------------------------------------------------ */
  /* Controls pinned right                                                    */
  /* ------------------------------------------------------------------------ */

  .row-controls {
    display: flex;
    flex: none;
    align-items: center;
    gap: 0.3rem;
  }

  .min-delta {
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .min-delta[data-dir='up'] {
    color: color-mix(in oklab, var(--ui-good, #2ec971) 75%, white);
  }

  .min-delta[data-dir='down'] {
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 65%, white);
  }

  .min-stepper {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.14));
    border-radius: 0.3rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 82%, transparent);
    overflow: hidden;
  }

  .min-step {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2.2rem;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ui-muted, #a8b0be);
    cursor: pointer;
    outline: none;
    touch-action: manipulation;
    user-select: none;
    -webkit-user-select: none;
    transition:
      background-color 120ms ease,
      color 120ms ease;
  }

  .min-step:hover:not(:disabled) {
    background: color-mix(in oklab, var(--ui-accent) 20%, transparent);
    color: var(--ui-ink, #f3f1eb);
  }

  .min-step:focus-visible,
  .min-lock:focus-visible,
  .min-number:focus-visible {
    outline: 2px solid var(--ui-select-bg, #ffda46);
    outline-offset: -2px;
  }

  .min-step:disabled,
  .min-lock:disabled {
    cursor: not-allowed;
    opacity: 0.32;
  }

  .min-number-wrap {
    display: inline-flex;
    flex: none;
    width: 3.4rem;
    height: 2.2rem;
    align-items: center;
    justify-content: center;
    gap: 0.06rem;
    padding-inline: 0.18rem;
    border-inline: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.09));
    background: color-mix(in oklab, var(--ui-surface-1, #11141a) 55%, transparent);
  }

  .min-number {
    width: 2.1rem;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 1.05rem;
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

  .min-unit {
    color: var(--ui-dim, #818a9a);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.75rem;
    font-weight: 700;
  }

  .min-lock {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.2rem;
    height: 2.2rem;
    padding: 0;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.14));
    border-radius: 999px;
    background: transparent;
    color: var(--ui-muted, #a8b0be);
    cursor: pointer;
    outline: none;
    touch-action: manipulation;
    transition:
      opacity 140ms ease,
      border-color 140ms ease,
      background-color 140ms ease,
      color 140ms ease;
  }

  .min-lock:hover:not(:disabled) {
    border-color: var(--ui-accent-border, var(--ui-accent));
    color: var(--ui-ink, #f3f1eb);
  }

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
    color: var(--ui-accent-ink, #0b0d10);
    opacity: 1;
    box-shadow: 0 0 10px -2px color-mix(in oklab, var(--ui-accent) 65%, transparent);
  }

  /* ------------------------------------------------------------------------ */
  /* Wide sculpted slider track                                               */
  /* ------------------------------------------------------------------------ */

  .min-slider-wrap {
    --min-fill-a: color-mix(
      in oklab,
      var(--ui-accent-2, #8e98aa) 58%,
      var(--ui-surface-3, #202530)
    );
    --min-fill-b: color-mix(in oklab, var(--ui-accent-2, #c9d2e2) 86%, #f3f1eb);
    --min-glow: color-mix(in oklab, var(--ui-accent-2, #b8c2d6) 35%, transparent);
    position: relative;
    display: flex;
    align-items: center;
    min-width: 0;
    height: 1.7rem;
  }

  .min-slider-wrap[data-starter='true'] {
    --min-fill-a: color-mix(in oklab, var(--ui-accent) 72%, #090b0f);
    --min-fill-b: color-mix(in oklab, var(--ui-accent) 92%, white);
    --min-glow: color-mix(in oklab, var(--ui-accent) 55%, transparent);
  }

  .min-slider-wrap[data-heavy='true'] {
    --min-fill-b: color-mix(in oklab, var(--ui-warn, #f0a83a) 88%, var(--ui-accent));
    --min-glow: color-mix(in oklab, var(--ui-warn, #f0a83a) 55%, transparent);
  }

  .min-slider-wrap[data-over-limit='true'] {
    --min-fill-a: color-mix(in oklab, var(--ui-warn, #f0a83a) 72%, #1b1107);
    --min-fill-b: var(--ui-warn, #f0a83a);
    --min-glow: color-mix(in oklab, var(--ui-warn, #f0a83a) 60%, transparent);
  }

  .min-slider-wrap[data-over='true'] {
    --min-fill-a: color-mix(in oklab, var(--ui-bad, #ef4d4d) 65%, #160909);
    --min-fill-b: var(--ui-bad, #ef4d4d);
    --min-glow: color-mix(in oklab, var(--ui-bad, #ef4d4d) 55%, transparent);
  }

  .min-track-layer {
    position: absolute;
    inset-inline: calc(var(--min-thumb) / 2);
    top: 50%;
    height: var(--min-track-h);
    transform: translateY(-50%);
    pointer-events: none;
  }

  .min-track-rail {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 999px;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.14));
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 94%, black);
    box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.72);
  }

  .min-track-fill {
    position: absolute;
    inset-block: 0;
    left: 0;
    width: calc(var(--min-pct, 0) * 1%);
    border-radius: 999px;
    background: linear-gradient(90deg, var(--min-fill-a), var(--min-fill-b));
    box-shadow: 0 0 10px -2px var(--min-glow);
    transition:
      width 180ms cubic-bezier(0.22, 1, 0.36, 1),
      background 160ms ease;
  }

  .min-row[data-dragging='true'] .min-track-fill,
  .min-slider-wrap:has(.min-slider:active) .min-track-fill {
    transition: none;
  }

  .min-track-grid {
    position: absolute;
    inset: 0;
    border-radius: 999px;
    overflow: hidden;
  }

  .min-track-grid i {
    position: absolute;
    inset-block: 0;
    width: 1px;
    background: rgb(255 255 255 / 0.11);
    transform: translateX(-0.5px);
  }

  .min-track-grid i[data-mid='true'] {
    background: rgb(255 255 255 / 0.24);
  }

  .min-limit-mark {
    position: absolute;
    top: -0.2rem;
    bottom: -0.2rem;
    width: 2px;
    border-radius: 1px;
    background: var(--ui-warn, #f0a83a);
    box-shadow: 0 0 6px color-mix(in oklab, var(--ui-warn, #f0a83a) 85%, transparent);
    transform: translateX(-1px);
  }

  .min-bubble {
    position: absolute;
    top: -0.15rem;
    left: clamp(
      1.2rem,
      calc(var(--min-thumb) / 2 + (100% - var(--min-thumb)) * var(--min-pct, 0) / 100),
      calc(100% - 1.2rem)
    );
    z-index: 6;
    display: inline-flex;
    align-items: baseline;
    gap: 0.2rem;
    padding: 0.12rem 0.42rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 999px;
    background: color-mix(in oklab, var(--min-fill-b) 92%, #0b0d10);
    color: #090b0f;
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.72rem;
    font-weight: 800;
    line-height: 1.2;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    box-shadow: 0 4px 12px -4px rgb(0 0 0 / 0.8);
    transform: translate(-50%, -100%);
    transition:
      opacity 120ms ease,
      transform 120ms ease;
  }

  .min-bubble small {
    font-size: 0.58rem;
    opacity: 0.8;
  }

  .min-bubble-note {
    font-size: 0.54rem;
    font-weight: 800;
    text-transform: uppercase;
  }

  .min-slider-wrap:focus-within .min-bubble,
  .min-slider-wrap:has(.min-slider:active) .min-bubble,
  .min-row[data-dragging='true'] .min-bubble {
    opacity: 1;
    transform: translate(-50%, -112%);
  }

  .min-slider {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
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
    opacity: 0.45;
  }

  .min-slider:focus-visible {
    outline: 2px solid var(--ui-select-bg, #ffda46);
    outline-offset: 1px;
    border-radius: 999px;
  }

  .min-slider::-webkit-slider-runnable-track {
    height: var(--min-track-h);
    background: transparent;
    border: 0;
  }

  .min-slider::-webkit-slider-thumb {
    box-sizing: border-box;
    width: var(--min-thumb);
    height: var(--min-thumb-h);
    margin-top: calc((var(--min-track-h) - var(--min-thumb-h)) / 2);
    border: 1.5px solid #090b0f;
    border-radius: 999px;
    background: var(--ui-ink, #f3f1eb);
    box-shadow:
      0 2px 6px rgb(0 0 0 / 0.68),
      0 0 0 1px rgb(255 255 255 / 0.25);
    appearance: none;
    -webkit-appearance: none;
    transition:
      transform 120ms ease,
      background-color 120ms ease,
      box-shadow 120ms ease;
  }

  .min-slider:hover:not(:disabled)::-webkit-slider-thumb,
  .min-slider:active:not(:disabled)::-webkit-slider-thumb {
    background: #fff;
    transform: scaleY(1.12) scaleX(1.18);
    box-shadow:
      0 0 10px var(--min-glow),
      0 2px 6px rgb(0 0 0 / 0.72);
  }

  .min-slider::-moz-range-track {
    height: var(--min-track-h);
    background: transparent;
    border: 0;
  }

  .min-slider::-moz-range-progress {
    background: transparent;
  }

  .min-slider::-moz-range-thumb {
    box-sizing: border-box;
    width: var(--min-thumb);
    height: var(--min-thumb-h);
    border: 1.5px solid #090b0f;
    border-radius: 999px;
    background: var(--ui-ink, #f3f1eb);
    box-shadow:
      0 2px 6px rgb(0 0 0 / 0.68),
      0 0 0 1px rgb(255 255 255 / 0.25);
    transition:
      transform 120ms ease,
      background-color 120ms ease,
      box-shadow 120ms ease;
  }

  .min-slider:hover:not(:disabled)::-moz-range-thumb,
  .min-slider:active:not(:disabled)::-moz-range-thumb {
    background: #fff;
    transform: scaleY(1.12) scaleX(1.18);
    box-shadow:
      0 0 10px var(--min-glow),
      0 2px 6px rgb(0 0 0 / 0.72);
  }

  /* ------------------------------------------------------------------------ */
  /* Badges & note                                                            */
  /* ------------------------------------------------------------------------ */

  .min-tag {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.4rem;
    border-radius: 0.16rem;
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.65rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .min-tag[data-kind='out'] {
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 24%, transparent);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 55%, white);
  }

  .min-tag[data-kind='warn'] {
    background: color-mix(in oklab, var(--ui-warn, #f0a83a) 22%, transparent);
    color: color-mix(in oklab, var(--ui-warn, #f0a83a) 78%, white);
  }

  .min-tag[data-kind='good'] {
    background: color-mix(in oklab, var(--ui-good, #2ec971) 20%, transparent);
    color: color-mix(in oklab, var(--ui-good, #2ec971) 75%, white);
  }

  .min-tag[data-kind='muted'] {
    background: rgb(255 255 255 / 0.08);
    color: var(--ui-dim, #818a9a);
  }

  .min-tag[data-kind='lock'] {
    background: var(--ui-accent-soft, color-mix(in oklab, var(--ui-accent) 18%, transparent));
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .min-tag[data-kind='accent'] {
    background: color-mix(in oklab, var(--ui-accent) 24%, transparent);
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .min-extra {
    width: 100%;
    padding: 0 0.65rem 0.4rem 4.7rem;
    min-width: 0;
  }

  .min-note {
    margin: 0;
    color: var(--ui-dim, #818a9a);
    font-size: 0.8rem;
    line-height: 1.4;
  }

  @container (max-width: 28rem) {
    .row-portrait {
      width: 4.3rem;
    }

    .row-portrait-fade {
      background: linear-gradient(
        90deg,
        transparent 0%,
        transparent 2.4rem,
        color-mix(in oklab, var(--ui-surface-1, #11141a) 88%, transparent) 3.9rem,
        color-mix(in oklab, var(--ui-surface-1, #11141a) 97%, black) 4.9rem
      );
    }

    .row-body {
      padding-left: 3.6rem;
    }
  }

  @media (pointer: coarse) {
    .minutes-board {
      --min-thumb: 1.15rem;
      --min-thumb-h: 1.6rem;
    }

    .min-slider-wrap {
      height: 2.3rem;
    }

    .min-step,
    .min-number-wrap {
      height: 2.35rem;
    }

    .min-lock {
      width: 2.35rem;
      height: 2.35rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .min-budget,
    .min-total strong,
    .min-row,
    .row-portrait,
    .min-track-fill,
    .min-bubble,
    .min-lock,
    .min-step,
    .min-autobalance,
    .min-slider::-webkit-slider-thumb,
    .min-slider::-moz-range-thumb {
      transition: none;
    }
  }

  /* One-line rows in side-by-side conference-style group columns: portrait,
     identity, slider, and stepper share a single compact line per player —
     no tall cards, no stretched void. */
  @media (min-width: 1024px) {
    .min-groups {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
      gap: 1.25rem;
    }
  }
  @container (min-width: 62rem) {
    .min-rows {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .min-kicker {
    font-size: 1.3rem;
  }
  .min-group-total {
    padding: 0.15rem 0.65rem;
    font-size: 0.85rem;
  }
  .min-row {
    min-height: 0;
    align-items: center;
  }
  .row-portrait {
    position: relative;
    inset: auto;
    flex: none;
    width: 3rem;
    height: 3rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--ui-surface-3, #202530);
  }
  .row-portrait :global(.hs-portrait-img) {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 18%;
  }
  .row-portrait-fade {
    display: none;
  }
  .row-body {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 0.8rem;
    min-width: 0;
    padding: 0.45rem 0.7rem 0.45rem 0.3rem;
  }
  .row-top {
    flex: none;
    flex-wrap: nowrap;
    align-items: center;
  }
  .row-id {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 0.1rem 0.5rem;
    flex: 0 1 auto;
  }
  .min-slider-wrap {
    flex: 1 1 auto;
    min-width: 5rem;
  }
  @container (max-width: 28rem) {
    .row-portrait {
      width: 2.6rem;
      height: 2.6rem;
    }
    .row-body {
      padding-left: 0.3rem;
    }
  }
  /* One-line rows are shorter than the old cards: give the display name a
     sane line box and let rows overflow visibly so glyphs and the slider
     bubble aren't clipped by the row edge. */
  .min-row {
    overflow: visible;
  }
  .min-name {
    line-height: 1.15;
  }
  .row-body {
    padding-block: 0.55rem;
  }
  .row-id {
    row-gap: 0.15rem;
  }
  /* Controls without boxes-in-boxes: the stepper is a soft borderless well
     (segment dividers only), the lock is a bare icon button, and the slot
     chip is a tint without an outline. */
  .min-stepper {
    border: 0;
    background: rgb(243 241 235 / 0.05);
  }
  .min-lock {
    border: 0;
    background: transparent;
  }
  .min-lock:hover:not(:disabled) {
    background: color-mix(in oklab, var(--ui-accent) 18%, transparent);
  }
  .min-slot {
    border-color: transparent;
  }
  .min-number {
    font-size: 1.15rem;
  }
  .min-number-wrap {
    width: 3.6rem;
  }
  /* Standstill while changing minutes: reserve the slots that used to pop
     in/out (delta readout, auto-balance button, stuck-state legend) and
     keep meta on one line so rows never grow or shift. */
  .min-delta {
    min-width: 2.2rem;
    text-align: right;
  }
  .min-delta[data-hidden='true'],
  .min-autobalance[data-hidden='true'] {
    visibility: hidden;
  }
  .minutes-board[data-stuck='true'] .min-legend {
    display: flex;
    visibility: hidden;
  }
  .min-meta {
    flex-wrap: nowrap;
    overflow: hidden;
  }
  .min-meta > * {
    flex: none;
  }
  .min-status-pill {
    min-width: 6.5rem;
    justify-content: center;
  }
  /* Both lists cap at the starters' height (five one-line rows) and scroll
     internally, so Starters and Bench stay the same size instead of the
     bench stretching the column with void under the starters. */
  .min-rows {
    max-height: 19.25rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    scrollbar-width: thin;
    scrollbar-color: var(--ui-line-strong, rgb(243 241 235 / 0.3)) transparent;
    padding-right: 0.35rem;
  }
  /* Scroll containers must not compress rows: pack tracks at content height
     and floor each row so the capped list scrolls instead of overlapping. */
  .min-rows {
    align-content: start;
  }
  .min-row {
    min-height: 3.1rem;
  }
  /* Restore the tall starter cards (previous size): absolute portrait with
     fade, identity on top, slider below. Bench is capped at the starters'
     natural height (five tall rows) and scrolls; starters never scrolls. */
  .min-row {
    min-height: 5.35rem;
    align-items: stretch;
  }
  .row-portrait {
    position: absolute;
    inset: 0.1rem auto 0 -0.1rem;
    width: 6.2rem;
    height: auto;
    overflow: visible;
    border-radius: 0;
    background: transparent;
  }
  .row-portrait-fade {
    display: block;
  }
  .row-body {
    display: grid;
    align-content: space-between;
    padding: 0.52rem 0.72rem 0.42rem 5.45rem;
  }
  .row-top {
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
  }
  .row-id {
    display: grid;
    flex: 1 1 8.5rem;
    gap: 0.14rem;
  }
  .min-slider-wrap {
    flex: none;
    height: 1.7rem;
  }
  .min-group[data-first='true'] .min-rows {
    max-height: none;
    overflow: visible;
  }
  .min-group:not([data-first='true']) .min-rows {
    /* Capped at the starters' natural height (set inline by syncBenchCap);
       the 42rem fallback covers the first frame before the observer runs. */
    max-height: var(--min-bench-cap, 42rem);
  }
  @container (min-width: 62rem) {
    .min-rows {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @container (max-width: 28rem) {
    .row-portrait {
      width: 4.3rem;
      height: auto;
    }
    .row-body {
      padding-left: 3.6rem;
    }
  }
  /* Rows always take their content height: without this, tracks in the
     height-capped bench list shrink below content and sliders spill out of
     their row borders into the next row. */
  .min-rows {
    grid-auto-rows: max-content;
  }
</style>

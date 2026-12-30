<script lang="ts">
  import type { Snippet } from 'svelte';
  import { FastForward, Square } from '@lucide/svelte';
  import Button from '../ui/Button.svelte';
  import SeasonCalendar from './SeasonCalendar.svelte';
  import {
    formatSeasonSimStatus,
    type SeasonCalendarGame,
    type SeasonCalendarMonth,
    type SeasonCalendarOffCell,
    type SeasonSimLatestResult,
    type SeasonSimMetric,
  } from './season-calendar.ts';

  /**
   * Shared broadcast season-simulation surface (replaces SimulationProgress
   * progress bars): command strip + live status line + continuous season
   * calendar + owner inspector slot. Phase B migration notes:
   * - Pass `games` (every fixture across the season, each with `monthKey`) and
   *   `months` (from `buildSeasonMonths`); the calendar buckets months itself.
   * - Pass `simActions` with the mode's sim buttons (Sim next game / Sim 10 /
   *   Sim series…); disable them while `simulating`.
   * - Pass `onStop` (+ optional `simSpeed`/`onToggleSpeed`) and the surface
   *   renders Stop/speed controls in the strip whenever simulating, so the
   *   user can always stop without a sticky dock. No progress bar is drawn.
   * - Drive the live line with `simStatusLine`, or let the surface build it
   *   from `simulating` + `statusLabel` + `recordLabel` + `latestResult`.
   * - `children` renders below the calendar (selected-game matchup strip,
   *   emphasis, box score, bracket…); `footer` renders the legend/status
   *   strip under it; `headerLead` renders an optional team/logo snippet
   *   before the title.
   */
  let {
    eyebrow = null,
    title,
    metrics = [],
    statusLabel = null,
    recordLabel = null,
    months,
    games,
    onSelectGame = undefined,
    offDay = null,
    offDayTitle = undefined,
    label = 'Season schedule',
    simulating = false,
    simActions = undefined,
    onStop = undefined,
    stopRequested = false,
    stopLabel = 'Pause',
    simSpeed = null,
    simSpeedLabel = null,
    onToggleSpeed = undefined,
    simStatusLine = null,
    latestResult = null,
    headerLead = undefined,
    aboveCalendar = undefined,
    children = undefined,
    footer = undefined,
  }: {
    eyebrow?: string | null;
    title: string;
    /** Header status metrics, e.g. record / seed / date. */
    metrics?: readonly SeasonSimMetric[];
    /** e.g. "GAME 12 OF 82" — used in the title meta and live sim line. */
    statusLabel?: string | null;
    /** e.g. "7–4" — appended to the live sim line. */
    recordLabel?: string | null;
    months: readonly SeasonCalendarMonth[];
    games: readonly SeasonCalendarGame[];
    onSelectGame?: ((key: string) => void) | undefined;
    offDay?: Snippet<[SeasonCalendarOffCell]> | null;
    offDayTitle?: (cell: {
      readonly monthKey: string;
      readonly day: number;
      readonly label: string;
    }) => string | null;
    label?: string;
    simulating?: boolean;
    /** Mode-owned sim buttons, rendered in the command strip. */
    simActions?: Snippet | undefined;
    onStop?: (() => void) | undefined;
    stopRequested?: boolean;
    stopLabel?: string;
    simSpeed?: 'normal' | 'fast' | string | null;
    simSpeedLabel?: string | null;
    onToggleSpeed?: (() => void) | undefined;
    /** Explicit live status line; overrides the composed statusLabel/record/latest line. */
    simStatusLine?: string | null;
    latestResult?: SeasonSimLatestResult | null;
    headerLead?: Snippet | undefined;
    aboveCalendar?: Snippet | undefined;
    children?: Snippet | undefined;
    footer?: Snippet | undefined;
  } = $props();

  const liveStatus = $derived(
    formatSeasonSimStatus({
      simulating,
      statusLabel,
      recordLabel,
      latest: latestResult,
      explicitLine: simStatusLine,
    }),
  );
  const speedText = $derived(
    simSpeedLabel ?? (simSpeed === 'fast' ? 'FAST' : simSpeed === 'normal' ? '1×' : null),
  );
</script>

<div class="season-sim-surface">
  <header class="sim-strip">
    <div class="sim-head">
      {#if headerLead !== undefined}
        <div class="sim-lead">{@render headerLead()}</div>
      {/if}
      <div class="sim-head-text">
        {#if eyebrow !== null}
          <p class="sim-eyebrow">{eyebrow}</p>
        {/if}
        <h2 class="sim-title">{title}</h2>
        {#if statusLabel !== null || metrics.length > 0}
          <div class="sim-metrics">
            {#if statusLabel !== null}
              <span>{statusLabel}</span>
            {/if}
            {#each metrics as metric (metric.label)}
              <span>{metric.label}: <strong>{metric.value}</strong></span>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    <div class="sim-actions">
      {#if simulating && onToggleSpeed !== undefined && speedText !== null}
        <Button
          size="sm"
          tone="secondary"
          class="sim-speed-btn"
          data-fast={simSpeed === 'fast' ? 'true' : undefined}
          aria-label="Toggle simulation speed"
          onclick={() => onToggleSpeed?.()}
        >
          <FastForward size={13} aria-hidden="true" />
          {speedText}
        </Button>
      {/if}
      {#if simulating && onStop !== undefined}
        <Button
          tone="danger"
          size="sm"
          class="sim-stop-btn"
          disabled={stopRequested}
          onclick={() => onStop?.()}
        >
          <Square size={11} aria-hidden="true" />
          {stopRequested ? 'STOPPING' : stopLabel}
        </Button>
      {/if}
      {#if simActions !== undefined}
        {@render simActions()}
      {/if}
    </div>
  </header>

  {#if liveStatus !== null}
    <p class="sim-live" role="status" aria-live="polite">
      <i class="sim-live-dot" aria-hidden="true"></i>
      <span>{liveStatus}</span>
    </p>
  {/if}

  {#if aboveCalendar !== undefined}
    {@render aboveCalendar()}
  {/if}

  <SeasonCalendar {months} {games} {label} {onSelectGame} {offDay} {offDayTitle} />

  {#if children !== undefined}
    {@render children()}
  {/if}

  {#if footer !== undefined}
    {@render footer()}
  {/if}
</div>

<style>
  .season-sim-surface {
    /* Semantic app theme first (orange default, Havoc navy/gold), then shared
       broadcast tokens, then Rewrite's --rw-* aliases, then literals. Inside
       .broadcast-root the --color-* vars remap to Rewrite lime/obsidian. */
    --sim-line: var(--color-border, var(--bcast-line, var(--rw-line, rgb(255 255 255 / 0.11))));
    --sim-line-soft: var(
      --color-line-soft,
      var(--bcast-line-soft, var(--rw-line-soft, rgb(255 255 255 / 0.06)))
    );
    --sim-bg: var(--color-background, var(--bcast-bg, var(--rw-bg, #0c0d11)));
    --sim-bg-elev: var(--color-surface-1, var(--bcast-bg-elev, var(--rw-bg-elev, #16171d)));
    --sim-ink: var(--color-foreground, var(--bcast-ink, var(--rw-ink, #f8f9fb)));
    --sim-muted: var(--color-muted-foreground, var(--bcast-muted, var(--rw-muted, #9ca3b0)));
    --sim-lime: var(--color-primary, var(--bcast-accent, var(--rw-lime, #ff7a29)));
    --sim-bad: var(--color-negative, var(--bcast-bad, var(--rw-bad, #ef4444)));
    display: grid;
    gap: 0.65rem;
    color: var(--sim-ink);
  }

  .sim-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem 1rem;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--sim-line);
    border-radius: 0.25rem;
    background: var(--sim-bg-elev);
  }

  .sim-head {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }

  .sim-lead {
    display: grid;
    place-items: center;
    flex: none;
  }

  .sim-head-text {
    display: grid;
    min-width: 0;
    gap: 0.2rem;
  }

  .sim-eyebrow {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    color: var(--sim-lime);
    text-transform: uppercase;
  }

  .sim-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.08rem;
    line-height: 1.05;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .sim-metrics {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.85rem;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--sim-muted);
  }

  .sim-metrics strong {
    color: var(--sim-ink);
  }

  .sim-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
  }

  .sim-actions :global(.ui-btn) {
    min-height: 2.2rem;
  }

  .sim-actions :global(.sim-stop-btn) {
    border-color: var(--sim-bad);
    background: var(--sim-bad);
    font-family: var(--font-display);
    font-size: 0.86rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    color: #ffffff;
  }

  .sim-actions :global(.sim-speed-btn[data-fast='true']) {
    border-color: var(--sim-lime);
    background: color-mix(in oklab, var(--sim-lime) 18%, transparent);
    color: var(--sim-lime);
  }

  .sim-live {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    padding: 0.45rem 0.7rem;
    border: 1px solid color-mix(in oklab, var(--sim-lime) 40%, transparent);
    border-radius: 0.22rem;
    background: color-mix(in oklab, var(--sim-bg) 96%, transparent);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.07em;
    color: var(--sim-ink);
    text-transform: uppercase;
  }

  .sim-live-dot {
    flex: none;
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 999px;
    background: var(--sim-lime);
  }

  @media (prefers-reduced-motion: no-preference) {
    .sim-live-dot {
      animation: sim-surface-pulse 900ms ease-in-out infinite alternate;
    }
    @keyframes sim-surface-pulse {
      from {
        opacity: 0.35;
        transform: scale(0.85);
      }
      to {
        opacity: 1;
        transform: scale(1.15);
      }
    }
  }

  /* Edge-to-edge inside a padded broadcast frame on narrow screens. */
  @media (max-width: 759px) {
    .season-sim-surface {
      margin-inline: calc(-1 * clamp(0.75rem, 1.8vw, 1.35rem));
      padding-inline: clamp(0.75rem, 1.8vw, 1.35rem);
    }
    .sim-actions :global(.ui-btn) {
      min-height: 2.75rem;
    }
  }
</style>

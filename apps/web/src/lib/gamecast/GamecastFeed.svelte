<script module lang="ts">
  export interface BroadcastFeedRow {
    key: string | number;
    period: number;
    clockSeconds: number;
    side: 'local' | 'opponent' | null;
    team: string;
    tag?: string;
    summary: string;
    points: number;
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import './gamecast-broadcast.css';
  import { formatClock } from '#lib/format.js';
  import { gamecastPeriodLabel } from './gamecast-broadcast-view';

  let {
    rows,
    countLabel,
    title = 'Live feed',
    label = 'Play-by-play feed',
    emptyMessage = 'Waiting for the first possession.',
    showTags = true,
    minHeight = undefined,
    fixedHeight = undefined,
    item = null,
    periodLabel = gamecastPeriodLabel,
    clockLabel = (seconds: number) => formatClock(Math.max(0, Math.floor(seconds))),
  }: {
    rows: readonly BroadcastFeedRow[];
    countLabel: string;
    title?: string;
    label?: string;
    emptyMessage?: string;
    showTags?: boolean;
    /** Minimum height for the list (and empty state); a number is read as px. */
    minHeight?: string | number | undefined;
    /** Fixed height for the list (and empty state); a number is read as px. */
    fixedHeight?: string | number | undefined;
    /**
     * Replaces the summary/points cells with caller content (e.g. ability
     * activations). Receives the row and its index, latest first.
     */
    item?: Snippet<[BroadcastFeedRow, number]> | null;
    periodLabel?: (period: number) => string;
    clockLabel?: (seconds: number) => string;
  } = $props();

  const toCss = (value: string | number) => (typeof value === 'number' ? `${value}px` : value);
  const listMinHeight = $derived(minHeight === undefined ? undefined : toCss(minHeight));
  const listFixedHeight = $derived(fixedHeight === undefined ? undefined : toCss(fixedHeight));
</script>

<section class="bc-feed" aria-label={label}>
  <header class="bc-feed-head">
    <h3>{title}</h3>
    <span class="bc-feed-count">{countLabel}</span>
  </header>
  {#if rows.length > 0}
    <ul
      class="bc-feed-list"
      aria-live="polite"
      style:min-height={listMinHeight}
      style:height={listFixedHeight}
    >
      {#each rows as line, index (line.key)}
        <li
          class="bc-feed-line"
          class:latest={index === 0}
          data-offense={line.side}
          data-tags={showTags}
          data-negative={line.points < 0}
        >
          <span class="bc-feed-clock">
            {periodLabel(line.period)}
            {clockLabel(line.clockSeconds)}
          </span>
          <span class="bc-feed-team" data-side={line.side}>{line.team}</span>
          {#if showTags}
            <span class="bc-feed-tag" data-points={line.points > 0 ? 'yes' : 'no'}>{line.tag}</span>
          {/if}
          {#if item !== null}
            {@render item(line, index)}
          {:else}
            <span class="bc-feed-summary">{line.summary}</span>
            {#if line.points !== 0}
              <span
                class="bc-feed-pts"
                class:text-negative={line.points < 0}
                data-negative={line.points < 0}
              >
                {line.points > 0 ? '+' : ''}{line.points}
              </span>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="bc-feed-empty" style:min-height={listMinHeight} style:height={listFixedHeight}>
      {emptyMessage}
    </p>
  {/if}
</section>

<style>
  .bc-feed-summary {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .bc-feed-pts[data-negative='true'] {
    color: var(--color-negative);
  }
</style>

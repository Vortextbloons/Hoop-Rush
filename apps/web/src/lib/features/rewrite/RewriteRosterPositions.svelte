<script lang="ts">
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { RewritePositionMinutes } from './rewrite-roster-types.js';

  let {
    positionMinutes,
  }: {
    positionMinutes: readonly RewritePositionMinutes[];
  } = $props();

  const balancedCount = $derived(positionMinutes.filter((position) => position.balanced).length);
</script>

<!-- Roomier positional balance view, split out of the rotation table. -->
<Panel as="section" padding="md" aria-labelledby="rw-pos-title" class="grid gap-4">
  <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
    <div>
      <p class="bcast-kicker">ROTATION BALANCE</p>
      <h3
        id="rw-pos-title"
        class="mt-0.5 mb-0 font-display text-[1.35rem] leading-none font-extrabold uppercase"
      >
        Minutes per Position
      </h3>
      <p class="rw-pos-hint">
        Primary minutes count at each player's first position; secondary minutes show other
        positions they can cover.
      </p>
    </div>
    <div class="rw-pos-summary">
      <span class="rw-pos-target">Target · 48 min primary</span>
      <span
        class="rw-pos-balanced"
        data-all={balancedCount === positionMinutes.length ? 'true' : undefined}
      >
        {balancedCount} of {positionMinutes.length} balanced
      </span>
    </div>
  </div>

  <div class="grid gap-2.5">
    {#each positionMinutes as p (p.pos)}
      <div class="rw-pos-row" data-balanced={p.balanced ? 'true' : 'false'}>
        <div class="rw-pos-id">
          <span class="rw-pos-code">{p.pos}</span>
          <span class="rw-pos-count">{p.count} rostered</span>
        </div>
        <div
          class="rw-pos-track"
          role="img"
          aria-label={`${p.pos}: ${p.primary} primary minutes, ${p.secondary} secondary minutes`}
        >
          <span
            class="rw-pos-fill"
            data-balanced={p.balanced ? 'true' : 'false'}
            style:width={`${p.pct}%`}
          ></span>
          <i class="rw-pos-target-line" style:left="66.6%"></i>
        </div>
        <div class="rw-pos-numbers">
          <strong>{p.primary}<small>MIN</small></strong>
          <span>{p.secondary} SEC</span>
        </div>
        <span class="rw-pos-status" data-balanced={p.balanced ? 'true' : 'false'}>
          {p.balanced ? 'Balanced' : 'Needs minutes'}
        </span>
      </div>
    {/each}
  </div>

  <p class="m-0 text-[0.74rem] leading-[1.5] text-[var(--rw-muted)]">
    Balanced means 40–56 primary minutes at a position. Adjust minutes and tiers on Rotation Board;
    this view updates live.
  </p>
</Panel>

<style>
  .rw-pos-hint {
    max-width: 52ch;
    margin: 0.4rem 0 0;
    color: var(--rw-muted);
    font-size: 0.74rem;
    line-height: 1.5;
  }
  .rw-pos-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }
  .rw-pos-target,
  .rw-pos-balanced {
    display: inline-flex;
    align-items: center;
    padding: 0.32rem 0.55rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.18rem;
    background: #111218;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    line-height: 1.1;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .rw-pos-balanced {
    border-color: rgb(245 158 11 / 0.45);
    background: rgb(245 158 11 / 0.12);
    color: var(--rw-warn);
  }
  .rw-pos-balanced[data-all='true'] {
    border-color: rgb(34 197 94 / 0.45);
    background: rgb(34 197 94 / 0.12);
    color: var(--rw-good);
  }

  .rw-pos-row {
    display: grid;
    grid-template-columns: 6rem minmax(0, 1fr) 7.5rem 7.5rem;
    align-items: center;
    gap: 0.85rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.22rem;
    background: #111218;
  }
  .rw-pos-row[data-balanced='false'] {
    border-color: rgb(245 158 11 / 0.22);
  }

  .rw-pos-id {
    display: grid;
    gap: 0.15rem;
    line-height: 1;
  }
  .rw-pos-code {
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    color: var(--rw-ink);
  }
  .rw-pos-count {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
  }

  .rw-pos-track {
    position: relative;
    height: 0.62rem;
    border-radius: 999px;
    background: #272a36;
    overflow: visible;
  }
  .rw-pos-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    transition: width 300ms ease;
  }
  .rw-pos-fill[data-balanced='true'] {
    background: linear-gradient(90deg, #16a34a, #4ade80);
  }
  .rw-pos-fill[data-balanced='false'] {
    background: linear-gradient(90deg, #d97706, #f59e0b);
  }
  .rw-pos-target-line {
    position: absolute;
    top: -0.22rem;
    bottom: -0.22rem;
    width: 2px;
    background: rgb(255 255 255 / 0.55);
  }

  .rw-pos-numbers {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.16rem;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    line-height: 1;
    white-space: nowrap;
  }
  .rw-pos-numbers strong {
    color: #ffffff;
    font-size: 0.9rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .rw-pos-numbers small {
    margin-left: 0.22rem;
    color: var(--rw-dim);
    font-size: 0.6875rem;
    font-weight: 700;
  }
  .rw-pos-numbers span {
    color: var(--rw-dim);
    font-weight: 700;
  }

  .rw-pos-status {
    justify-self: end;
    display: inline-flex;
    align-items: center;
    padding: 0.26rem 0.48rem;
    border-radius: 0.16rem;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .rw-pos-status[data-balanced='true'] {
    background: rgb(34 197 94 / 0.14);
    color: var(--rw-good);
  }
  .rw-pos-status[data-balanced='false'] {
    background: rgb(245 158 11 / 0.14);
    color: var(--rw-warn);
  }

  @media (max-width: 780px) {
    .rw-pos-row {
      grid-template-columns: 5rem minmax(0, 1fr) 6.5rem;
    }
    .rw-pos-status {
      grid-column: 1 / -1;
      justify-self: start;
    }
  }
  @media (max-width: 560px) {
    .rw-pos-row {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0.6rem 0.75rem;
    }
    .rw-pos-track {
      grid-column: 1 / -1;
      grid-row: 2;
    }
    .rw-pos-numbers {
      grid-column: 2;
      grid-row: 1;
    }
  }
</style>

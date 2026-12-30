<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import HotSeatGameDay from './HotSeatGameDay.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    deadlineStatusOf,
    regularSeasonPacingOf,
    userRecordOf,
  } from './hot-seat-presentation.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  const record = $derived(userRecordOf(run));
  const pacing = $derived(regularSeasonPacingOf(run));
  const deadline = $derived(deadlineStatusOf(run));
</script>

<section class="hs-schedule hs-deck" aria-label="Regular season schedule">
  <header class="hs-schedule-head">
    <div class="hs-schedule-title">
      <p class="hs-label text-[var(--hs-rim-text)]">Regular season · {run.seasonKey}</p>
      <h2 class="hs-heading">Season schedule</h2>
    </div>
    <div class="hs-schedule-meta">
      <span class="hs-schedule-meta-item">
        Game <strong>{pacing.gamesPlayed}</strong> / {pacing.totalGames}
      </span>
      <span class="hs-schedule-meta-item">
        Record <strong>{record.wins}–{record.losses}</strong>
      </span>
      <span
        class="hs-schedule-deadline"
        data-urgent={deadline.urgent ? 'true' : undefined}
        data-open={deadline.open ? 'true' : undefined}
      >
        {deadline.label}: {deadline.value}
      </span>
    </div>
  </header>

  <div class="hs-schedule-body">
    <HotSeatGameDay {run} />
  </div>
</section>

<style>
  .hs-schedule {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.8rem;
  }
  .hs-schedule-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.55rem;
  }
  .hs-schedule-title {
    display: grid;
    gap: 0.12rem;
  }
  .hs-schedule-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }
  .hs-schedule-meta-item,
  .hs-schedule-deadline {
    display: inline-flex;
    align-items: baseline;
    gap: 0.25rem;
    padding: 0.18rem 0.45rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    color: var(--hs-muted);
    font-size: 0.62rem;
  }
  .hs-schedule-meta-item strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
  }
  .hs-schedule-deadline[data-urgent='true'] {
    border-color: rgb(239 77 77 / 0.45);
    color: #fca5a5;
  }
  .hs-schedule-deadline[data-open='false'] {
    color: var(--hs-dim);
  }
  .hs-schedule-body {
    min-width: 0;
  }
  .hs-schedule-body :global(.season-sim-surface) {
    min-width: 0;
  }
  .hs-schedule-body :global(.hs-gd-deadline) {
    font-size: 0.6rem;
  }
  .hs-schedule-body :global(.cal) {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-schedule-body :global(.cal-jump) {
    display: flex;
    flex-wrap: wrap;
    gap: 0.32rem;
  }
  .hs-schedule-body :global(.cal-jump-btn) {
    display: grid;
    gap: 0.04rem;
    padding: 0.28rem 0.45rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: transparent;
    color: var(--hs-muted);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .hs-schedule-body :global(.cal-jump-btn:hover) {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }
  .hs-schedule-body :global(.cal-jump-btn[data-active='true']) {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 10%, transparent);
    color: var(--hs-ink);
  }
  .hs-schedule-body :global(.cal-jump-name) {
    font-size: 0.64rem;
    font-weight: 700;
  }
  .hs-schedule-body :global(.cal-jump-meta) {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.54rem;
  }
  .hs-schedule-body :global(.cal-viewport) {
    overflow-x: auto;
  }
  .hs-schedule-body :global(.cal-weekdays),
  .hs-schedule-body :global(.cal-grid) {
    display: grid;
    grid-template-columns: repeat(7, minmax(4.5rem, 1fr));
    gap: 0.25rem;
    min-width: 34rem;
  }
  .hs-schedule-body :global(.cal-weekdays span) {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    text-align: center;
    text-transform: uppercase;
  }
  .hs-schedule-body :global(.cal-grid .cell) {
    min-height: 4.4rem;
    padding: 0.2rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.02);
  }
  .hs-schedule-body :global(.cal-grid .cell-off) {
    opacity: 0.45;
  }
  .hs-schedule-body :global(.cal-grid .cell-off .cell-date) {
    color: var(--hs-dim);
  }
  .hs-schedule-body :global(.cal-grid .off-slot) {
    min-height: 2.4rem;
  }
  .hs-schedule-body :global(.cal-grid .game) {
    display: grid;
    gap: 0.08rem;
    padding: 0.16rem;
    border-radius: 0.2rem;
    background: rgb(15 19 27 / 0.85);
  }
  .hs-schedule-body :global(.cal-grid .game[data-next='true']) {
    outline: 1px solid var(--hs-select);
  }
  .hs-schedule-body :global(.cal-grid .game[data-selected='true']) {
    background: color-mix(in oklab, var(--hs-select) 14%, transparent);
  }
  .hs-schedule-body :global(.cal-grid .g-logo .team-logo[data-size='lg']) {
    width: 1.35rem;
    height: 1.35rem;
  }
  .hs-schedule-body :global(.cal-grid .abbr) {
    font-family: var(--hs-font-mono);
    font-size: 0.52rem;
    font-weight: 700;
  }
  .hs-schedule-body :global(.cal-grid .g-date strong) {
    font-size: 0.5rem;
  }
  .hs-schedule-body :global(.cal-grid .vs) {
    color: var(--hs-dim);
    font-size: 0.48rem;
  }
  .hs-schedule-body :global(.cal-grid .wl) {
    font-size: 0.56rem;
    font-weight: 800;
  }
  .hs-schedule-body :global(.hs-gd-inspector) {
    margin-top: 0.3rem;
  }
  .hs-schedule-body :global(.hs-gd-inspector h3) {
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 800;
    text-transform: uppercase;
  }
  .hs-schedule-body :global(.hs-gd-close-btn) {
    border: 1px solid var(--hs-line);
    background: transparent;
    color: var(--hs-muted);
  }
  .hs-schedule-body :global(.game) {
    min-width: 0;
  }
  .hs-schedule-body :global(.g-opp .name) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  @media (max-width: 639px) {
    .hs-schedule {
      padding: 0.65rem;
    }
  }
</style>

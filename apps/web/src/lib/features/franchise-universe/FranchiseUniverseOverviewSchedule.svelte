<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import FranchiseUniverseGameDay from './FranchiseUniverseGameDay.svelte';
  import { useUniverseController } from './universe-context.js';
  import { deadlineStatusOf, regularSeasonPacingOf, userRecordOf } from './universe-presentation.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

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
        class="hs-schedule-deadline inline-flex items-baseline rounded-full text-[var(--hs-muted)] hs-type-ui font-semibold"
        data-urgent={deadline.urgent ? 'true' : undefined}
        data-open={deadline.open ? 'true' : undefined}
      >
        {deadline.label}: {deadline.value}
      </span>
    </div>
  </header>

  <div class="hs-schedule-body">
    <FranchiseUniverseGameDay {run} />
  </div>
</section>

<style>
  .hs-schedule {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    padding: 0.7rem 0.85rem;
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
    gap: 0.3rem;
    min-height: 2rem;
    padding: 0.3rem 0.65rem;
    border: 1px solid var(--hs-line);
  }
  .hs-schedule-meta-item strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
  }
  .hs-schedule-deadline[data-urgent='true'] {
    border-color: rgb(239 77 77 / 0.45);
    color: var(--hs-bad-ink);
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
  /* SeasonCalendar owns the calendar grid (list on mobile, 7-column board on
     desktop). This wrapper only scales its chrome up — forcing a second
     grid/min-width here fought the owner and clipped cells at ~34rem. */
  .hs-schedule-body :global(.cal) {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-schedule-body :global(.cal-jump) {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .hs-schedule-body :global(.cal-jump-btn) {
    display: inline-flex;
    align-items: baseline;
    gap: 0.4rem;
    min-height: 2.75rem;
    padding: 0.45rem 0.75rem;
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
    font-size: 0.82rem;
    font-weight: 800;
  }
  .hs-schedule-body :global(.cal-jump-meta) {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
  }
  .hs-schedule-body :global(.sim-title) {
    font-size: clamp(1.05rem, 1.6vw, 1.3rem);
  }
  .hs-schedule-body :global(.sim-actions .ui-btn) {
    min-height: 2.75rem;
    padding-inline: 0.85rem;
    font-size: 0.88rem;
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
      padding: 0.75rem 0.8rem;
      gap: 0.6rem;
    }
    /* Month jump becomes one swipeable rail instead of two ragged rows;
       the partly-visible next chip hints that it scrolls. */
    .hs-schedule-body :global(.cal-jump) {
      flex-wrap: nowrap;
      overflow-x: auto;
      padding-bottom: 0.35rem;
      scrollbar-width: none;
    }
    .hs-schedule-body :global(.cal-jump::-webkit-scrollbar) {
      display: none;
    }
    .hs-schedule-body :global(.cal-jump-btn) {
      flex: none;
    }
    /* Game / Record / Deadline as three equal cells instead of ragged
       wrapped pills under the title. */
    .hs-schedule-meta {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      width: 100%;
    }
    .hs-schedule-meta-item,
    .hs-schedule-deadline {
      justify-content: center;
      min-width: 0;
      padding-inline: 0.35rem;
      text-align: center;
      white-space: normal;
      line-height: 1.25;
    }
  }
</style>

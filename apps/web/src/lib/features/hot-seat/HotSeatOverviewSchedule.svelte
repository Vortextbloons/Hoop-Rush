<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import HotSeatGameDay from './HotSeatGameDay.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    deadlineStatusOf,
    regularSeasonPacingOf,
    userRecordOf,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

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
    <HotSeatGameDay {controller} {run} />
  </div>
</section>

<style>
  .hs-schedule {
    overflow: hidden;
    border-radius: 0.5rem;
    border-color: var(--hs-line);
    background: var(--hs-surface-1);
  }

  .hs-schedule-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem 1rem;
    padding: 0.72rem 0.9rem;
    border-bottom: 1px solid var(--hs-line-soft);
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--hs-rim) 13%, transparent) 0%,
      transparent 58%
    );
  }

  .hs-schedule-title {
    display: grid;
    gap: 0.16rem;
    min-width: 0;
  }

  .hs-schedule-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.55rem;
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 500;
    line-height: 1.2;
  }

  .hs-schedule-meta-item {
    display: inline-flex;
    align-items: baseline;
    gap: 0.2rem;
    padding-right: 0.55rem;
    border-right: 1px solid var(--hs-line-soft);
    white-space: nowrap;
  }

  .hs-schedule-meta-item strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 0.94rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-schedule-deadline {
    display: inline-flex;
    align-items: center;
    padding: 0.2rem 0.48rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.22rem;
    background: rgb(8 10 14 / 0.5);
    font-size: 0.68rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .hs-schedule-deadline[data-urgent='true'] {
    border-color: rgb(245 158 11 / 0.58);
    background: rgb(245 158 11 / 0.14);
    color: #fcd34d;
  }

  .hs-schedule-deadline[data-open='false'] {
    opacity: 0.72;
  }

  .hs-schedule-body {
    min-width: 0;
    padding: 0.72rem 0.75rem 0.78rem;
  }

  .hs-schedule-body :global(.hs-gd),
  .hs-schedule-body :global(.season-sim-surface) {
    gap: 0.48rem;
  }

  .hs-schedule-body :global(.sim-strip),
  .hs-schedule-body :global(.sim-live),
  .hs-schedule-body :global(.hs-gd-bar),
  .hs-schedule-body :global(.hs-gd-legend),
  .hs-schedule-body :global(.hs-gd-deadline) {
    display: none;
  }

  .hs-schedule-body :global(.cal) {
    gap: 0.4rem;
  }

  .hs-schedule-body :global(.cal-jump) {
    gap: 0.22rem;
    padding-bottom: 0;
  }

  .hs-schedule-body :global(.cal-jump-btn) {
    min-height: 2rem;
    padding: 0.22rem 0.52rem;
    border-color: var(--hs-line);
    border-radius: 0.22rem;
    background: rgb(13 16 22 / 0.82);
  }

  .hs-schedule-body :global(.cal-jump-btn:hover) {
    background: rgb(28 33 43 / 0.9);
  }

  .hs-schedule-body :global(.cal-jump-btn[data-active='true']) {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  .hs-schedule-body :global(.cal-jump-name) {
    font-size: 0.76rem;
    letter-spacing: 0.04em;
  }

  .hs-schedule-body :global(.cal-jump-meta) {
    font-size: 0.64rem;
  }

  .hs-schedule-body :global(.cal-viewport) {
    max-height: clamp(15.5rem, 39vh, 24.5rem);
    gap: 0.45rem;
    padding-right: 3px;
  }

  .hs-schedule-body :global(.cal-weekdays) {
    padding: 0.2rem 0.25rem;
    border-color: var(--hs-line);
    background: #12161e;
    box-shadow: 0 1px 0 var(--hs-line-strong);
  }

  .hs-schedule-body :global(.cal-weekdays span) {
    color: var(--hs-dim);
    font-size: 0.6rem;
    letter-spacing: 0.08em;
  }

  .hs-schedule-body :global(.cal-grid) {
    gap: 1px;
    padding: 1px;
    border-color: var(--hs-line);
    background: #080a0e;
  }

  .hs-schedule-body :global(.cal-grid .cell),
  .hs-schedule-body :global(.cal-grid .cell-game) {
    min-height: 3.95rem;
  }

  .hs-schedule-body :global(.cal-grid .cell) {
    padding: 0.28rem 0.34rem;
  }

  .hs-schedule-body :global(.cal-grid .cell-off) {
    background: rgb(255 255 255 / 0.018);
    box-shadow: none;
  }

  .hs-schedule-body :global(.cal-grid .cell-off .cell-date) {
    color: rgb(243 241 235 / 0.28);
    font-size: 0.59rem;
    font-weight: 600;
  }

  .hs-schedule-body :global(.cal-grid .off-slot) {
    display: none;
  }

  .hs-schedule-body :global(.cal-grid .game) {
    padding: 0.28rem 0.34rem;
    border-radius: 0.12rem;
  }

  .hs-schedule-body :global(.cal-grid .game[data-next='true']) {
    box-shadow: inset 0 0 0 2px var(--hs-select);
  }

  .hs-schedule-body :global(.cal-grid .game[data-next='true'] .next) {
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  .hs-schedule-body :global(.cal-grid .game[data-selected='true']) {
    outline: 2px solid var(--hs-select);
    outline-offset: -2px;
  }

  .hs-schedule-body :global(.cal-grid .g-logo),
  .hs-schedule-body :global(.cal-grid .g-logo .team-logo[data-size='lg']) {
    width: 2.35rem;
    height: 2.35rem;
  }

  .hs-schedule-body :global(.cal-grid .cell-game:has(> .game:nth-child(2)) .g-logo),
  .hs-schedule-body
    :global(.cal-grid .cell-game:has(> .game:nth-child(2)) .g-logo .team-logo[data-size='lg']) {
    width: 1.75rem;
    height: 1.75rem;
  }

  .hs-schedule-body :global(.cal-grid .abbr) {
    font-size: 1.05rem;
    letter-spacing: 0.02em;
  }

  .hs-schedule-body :global(.cal-grid .g-date strong) {
    font-size: 0.61rem;
  }

  .hs-schedule-body :global(.cal-grid .vs) {
    font-size: 0.6rem;
  }

  .hs-schedule-body :global(.cal-grid .next),
  .hs-schedule-body :global(.cal-grid .wl) {
    padding: 0.04rem 0.22rem;
    font-size: 0.6rem;
  }

  .hs-schedule-body :global(.hs-gd-inspector) {
    gap: 0.45rem;
    padding: 0.58rem 0.7rem;
    border-color: var(--hs-line);
    border-radius: 0.35rem;
    background: rgb(9 11 15 / 0.52);
  }

  .hs-schedule-body :global(.hs-gd-inspector h3) {
    font-size: clamp(1.08rem, 1.9vw, 1.45rem);
  }

  .hs-schedule-body :global(.hs-gd-close-btn) {
    width: 2rem;
    height: 2rem;
  }

  @media (min-width: 640px) {
    .hs-schedule-head {
      padding: 0.76rem 1rem;
    }

    .hs-schedule-body {
      padding: 0.78rem 0.95rem 0.85rem;
    }
  }

  @media (max-width: 759px) {
    .hs-schedule-body :global(.cal-grid .cell),
    .hs-schedule-body :global(.cal-grid .cell-game) {
      min-height: 0;
    }

    .hs-schedule-head {
      padding: 0.68rem 0.72rem;
    }

    .hs-schedule-meta-item {
      padding-right: 0.45rem;
    }

    .hs-schedule-body {
      padding: 0.62rem 0.6rem 0.7rem;
    }

    .hs-schedule-body :global(.cal-jump) {
      gap: 0.25rem;
    }

    .hs-schedule-body :global(.cal-jump-btn) {
      min-height: 2.75rem;
      padding: 0.3rem 0.6rem;
    }

    .hs-schedule-body :global(.cal-viewport) {
      max-height: min(52vh, 26rem);
      gap: 0.35rem;
    }

    .hs-schedule-body :global(.cal-grid) {
      gap: 0.22rem;
      padding: 0.3rem;
    }

    .hs-schedule-body :global(.game) {
      grid-template-columns: 2.75rem 1.65rem minmax(0, 1fr) auto;
      gap: 0.4rem;
      min-height: 2.6rem;
      padding: 0.35rem 0.45rem;
    }

    .hs-schedule-body :global(.g-logo),
    .hs-schedule-body :global(.g-logo .team-logo[data-size='lg']) {
      width: 1.65rem;
      height: 1.65rem;
    }

    .hs-schedule-body :global(.g-opp .name) {
      font-size: 0.86rem;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-schedule-head {
      gap: 0.549rem 1.22rem;
      padding: 0.8784rem 1.098rem;
    }
    .hs-schedule-title {
      gap: 0.1952rem;
    }
    .hs-schedule-meta {
      gap: 0.427rem 0.671rem;
      font-size: 0.9144rem;
    }
    .hs-schedule-meta-item {
      gap: 0.244rem;
      padding-right: 0.671rem;
    }
    .hs-schedule-meta-item strong {
      font-size: 1.1092rem;
    }
    .hs-schedule-deadline {
      padding: 0.244rem 0.5856rem;
      font-size: 0.8636rem;
    }
    .hs-schedule-body {
      padding: 0.8784rem 0.915rem 0.9516rem;
    }
    .hs-schedule-body :global(.hs-gd),
    .hs-schedule-body :global(.season-sim-surface) {
      gap: 0.5856rem;
    }
    .hs-schedule-body :global(.cal) {
      gap: 0.488rem;
    }
    .hs-schedule-body :global(.cal-jump) {
      gap: 0.2684rem;
    }
    .hs-schedule-body :global(.cal-jump-btn) {
      padding: 0.2684rem 0.6344rem;
    }
    .hs-schedule-body :global(.cal-jump-name) {
      font-size: 0.9272rem;
    }
    .hs-schedule-body :global(.cal-jump-meta) {
      font-size: 0.8128rem;
    }
    .hs-schedule-body :global(.cal-viewport) {
      gap: 0.549rem;
      padding-right: 0.2288rem;
    }
    .hs-schedule-body :global(.cal-weekdays) {
      padding: 0.244rem 0.305rem;
    }
    .hs-schedule-body :global(.cal-weekdays span) {
      font-size: 0.792rem;
    }
    .hs-schedule-body :global(.cal-grid) {
      gap: 0.0762rem;
      padding: 0.0762rem;
    }
    .hs-schedule-body :global(.cal-grid .cell) {
      padding: 0.3416rem 0.4148rem;
    }
    .hs-schedule-body :global(.cal-grid .cell-off .cell-date) {
      font-size: 0.7788rem;
    }
    .hs-schedule-body :global(.cal-grid .game) {
      padding: 0.3416rem 0.4148rem;
    }
    .hs-schedule-body :global(.cal-grid .g-logo),
    .hs-schedule-body :global(.cal-grid .g-logo .team-logo[data-size='lg']) {
      width: 2.914rem;
      height: 2.914rem;
    }
    .hs-schedule-body :global(.cal-grid .cell-game:has(> .game:nth-child(2)) .g-logo),
    .hs-schedule-body
      :global(.cal-grid .cell-game:has(> .game:nth-child(2)) .g-logo .team-logo[data-size='lg']) {
      width: 2.17rem;
      height: 2.17rem;
    }
    .hs-schedule-body :global(.cal-grid .abbr) {
      font-size: 1.239rem;
    }
    .hs-schedule-body :global(.cal-grid .g-date strong) {
      font-size: 0.8052rem;
    }
    .hs-schedule-body :global(.cal-grid .vs) {
      font-size: 0.792rem;
    }
    .hs-schedule-body :global(.cal-grid .next),
    .hs-schedule-body :global(.cal-grid .wl) {
      padding: 0.0488rem 0.2684rem;
      font-size: 0.792rem;
    }
    .hs-schedule-body :global(.hs-gd-inspector) {
      gap: 0.549rem;
      padding: 0.7076rem 0.854rem;
    }
    .hs-schedule-body :global(.hs-gd-close-btn) {
      width: 2.48rem;
      height: 2.48rem;
    }
  }
</style>

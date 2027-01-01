<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { flip } from 'svelte/animate';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import FranchiseUniverseGameDay from './FranchiseUniverseGameDay.svelte';
  import FranchiseUniverseOverviewMarquee from './FranchiseUniverseOverviewMarquee.svelte';
  import FranchiseUniverseOverviewSchedule from './FranchiseUniverseOverviewSchedule.svelte';
  import FranchiseUniverseOverviewStakes from './FranchiseUniverseOverviewStakes.svelte';
  import FranchiseUniverseSimRecap from './FranchiseUniverseSimRecap.svelte';
  import FranchiseUniversePhaseDesk from './FranchiseUniversePhaseDesk.svelte';
  import { useUniverseController } from './universe-context.js';
  import {
    canOpenFrozenReport,
    isGoldGrade,
    seatStatusLabel,
    seatStatusTone,
    showsOwnerPressure,
    variantOfRun,
  } from './universe-presentation.js';
  import { flipDurationMs } from './universe-motion.js';

  const flipDuration = flipDurationMs();

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();
  const ownerPressure = $derived(showsOwnerPressure(variantOfRun(run)) && run.challenge === undefined);
  // Home carries only the sim decision and essential context: wire and
  // record watches live on their own destinations, development watch in
  // Coaching, and the front-office outlook in Front Office.
</script>

<div class="hs-overview" data-phase={run.phase}>
  <div class="hs-overview-grid">
    <div class="hs-overview-main">
      {#key run.phase}
        <div class="hs-enter grid min-w-0 gap-[0.9rem]">
          {#if run.phase === 'regular-season'}
            <div class="hs-ov-slot hs-ov-slot-marquee">
              <FranchiseUniverseOverviewMarquee {run} />
            </div>
            {#if controller.simRecap !== null}
              <div class="hs-ov-slot hs-ov-slot-recap">
                <FranchiseUniverseSimRecap {run} recap={controller.simRecap} />
              </div>
            {/if}
            <div class="hs-ov-slot hs-ov-slot-schedule">
              <FranchiseUniverseOverviewSchedule {run} />
            </div>
          {:else if run.phase === 'playoffs'}
            <div class="hs-ov-slot hs-overview-playoffs">
              <FranchiseUniverseGameDay {run} />
            </div>
          {:else}
            <div class="hs-ov-slot">
              <FranchiseUniversePhaseDesk {run} />
            </div>
          {/if}
        </div>
      {/key}
    </div>

    <div class="hs-ov-slot hs-ov-slot-stakes grid content-start gap-3">
      <FranchiseUniverseOverviewStakes {run} />
    </div>
  </div>

  {#if ownerPressure && run.seatAssessments.length > 0}
    <section class="hs-seat-log hs-deck" aria-label="Annual ownership reviews">
      <header class="hs-seat-log-head">
        <div class="grid gap-0.5">
          <p class="hs-label text-[var(--hs-rim-text)]">Ownership reviews</p>
          <h2 class="hs-heading text-[var(--hs-ink)]">Annual seat log</h2>
        </div>
        {#if canOpenFrozenReport(run)}
          <Button tone="secondary" size="sm" onclick={() => controller.openFrozenReport()}>View challenge report</Button>
        {/if}
      </header>
      <div class="hs-seat-log-grid">
        {#each run.seatAssessments as assessment (assessment.assessmentId)}
          <article
            animate:flip={{ duration: flipDuration }}
            class={['hs-seat-log-card', isGoldGrade(assessment.grade) ? 'hs-gold-seal' : undefined]}
          >
            <div class="flex items-center justify-between gap-2">
              <span class="hs-mono-num hs-type-label font-medium text-[var(--hs-muted)]">
                {assessment.seasonKey}
              </span>
              <Badge tone={seatStatusTone(assessment.seatStatus)}>
                {seatStatusLabel(assessment.seatStatus)}
              </Badge>
            </div>
            <strong class={['hs-score-xl mt-1.5 block', isGoldGrade(assessment.grade) ? 'hs-gold-text' : 'text-[var(--hs-ink)]']}>
              {assessment.grade}
            </strong>
            <p class="mt-1 mb-0 hs-type-ui leading-snug text-[var(--hs-muted)]">
              {assessment.expectationLabel}
            </p>
          </article>
        {/each}
      </div>
    </section>
  {/if}
</div>

<style>
  .hs-overview {
    display: grid;
    width: 100%;
    min-width: 0;
    gap: 0.6rem;
  }

  .hs-overview-grid {
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: 0.6rem;
  }

  .hs-overview-main {
    display: grid;
    min-width: 0;
    gap: 0.6rem;
  }

  .hs-overview-playoffs {
    min-width: 0;
  }

  .hs-seat-log {
    display: grid;
    gap: 0.75rem;
    padding: 0.9rem 1rem 1rem;
    overflow: hidden;
    border-radius: var(--hs-radius-lg);
  }

  .hs-seat-log-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem;
  }

  .hs-seat-log-grid {
    display: grid;
    gap: 0.55rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 10.5rem), 1fr));
  }

  .hs-seat-log-card {
    padding: 0.68rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.32rem;
    background: rgb(8 10 14 / 0.5);
  }

  @media (min-width: 1100px) {
    .hs-overview-grid {
      grid-template-columns: minmax(0, 1fr) minmax(23rem, 27rem);
      gap: 0.75rem;
    }
  }

  /* Phones/tablets: one deliberate reading order — next matchup and the
     sim decision first, then the last-results recap, the upcoming
     schedule, development watch, and finally the stakes/context rail.
     Every slot carries an explicit order so nothing unordered can jump
     ahead of the matchup; secondary rail extras (record watch, wire
     highlights) stay on wide screens only, where the rail has room. */
  @media (max-width: 1099px) {
    .hs-overview-grid {
      display: flex;
      flex-direction: column;
    }
    .hs-overview-main {
      display: contents;
    }
    .hs-overview-main > * {
      display: contents;
    }
    .hs-ov-slot-marquee,
    .hs-overview-playoffs {
      order: 1;
    }
    .hs-ov-slot-recap {
      order: 2;
    }
    .hs-ov-slot-schedule {
      order: 3;
    }
    .hs-ov-slot-stakes {
      order: 4;
    }
    .hs-ov-slot {
      min-width: 0;
    }
  }
</style>

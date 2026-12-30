<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import { flip } from 'svelte/animate';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatGameDay from './HotSeatGameDay.svelte';
  import HotSeatOverviewMarquee from './HotSeatOverviewMarquee.svelte';
  import HotSeatOverviewSchedule from './HotSeatOverviewSchedule.svelte';
  import HotSeatOverviewStakes from './HotSeatOverviewStakes.svelte';
  import HotSeatPhaseDesk from './HotSeatPhaseDesk.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    canOpenFrozenReport,
    isGoldGrade,
    moodDotColor,
    patienceBandLabel,
    patienceBandTone,
    seatStatusLabel,
    seatStatusTone,
    showsOwnerPressure,
    variantOfRun,
  } from './hot-seat-presentation.js';
  import { flipDurationMs } from './hot-seat-motion.js';

  const flipDuration = flipDurationMs();

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();
  const ownerPressure = $derived(showsOwnerPressure(variantOfRun(run)));

  const patience = $derived(controller.patienceBoard);
  const riskyPlayers = $derived(
    patience === null
      ? []
      : patience.players.filter(
          (player) => player.teamId === run.userTeamId && player.patience < 65,
        ),
  );
</script>

<div class="hs-overview" data-phase={run.phase}>
  <div class="hs-overview-grid">
    <div class="hs-overview-main">
      {#key run.phase}
        <div class="hs-enter grid min-w-0 gap-[0.9rem]">
          {#if run.phase === 'regular-season'}
            <HotSeatOverviewMarquee {run} />
            <HotSeatOverviewSchedule {run} />
          {:else if run.phase === 'playoffs'}
            <div class="hs-overview-playoffs">
              <HotSeatGameDay {run} />
            </div>
          {:else}
            <HotSeatPhaseDesk {run} />
          {/if}
        </div>
      {/key}
    </div>

    <HotSeatOverviewStakes {run} />
  </div>

  {#if riskyPlayers.length > 0}
    <Alert tone="warning" title="Locker-room patience watch">
      <div class="flex flex-wrap gap-3">
        {#each riskyPlayers as player (player.playerId)}
          <span class="inline-flex items-center gap-2 text-[0.8125rem]">
            <span
              class="hs-mood-dot"
              style:background={moodDotColor(player.patience)}
              aria-hidden="true"
            ></span>
            <strong class="text-[var(--hs-ink)]">{player.displayName}</strong>
            <Badge tone={patienceBandTone(player.band)}>
              {patienceBandLabel(player.band)} · {player.patience}
            </Badge>
          </span>
        {/each}
      </div>
    </Alert>
  {/if}

  {#if ownerPressure && run.seatAssessments.length > 0}
    <section class="hs-seat-log hs-deck" aria-label="Annual ownership reviews">
      <header class="hs-seat-log-head">
        <div class="grid gap-0.5">
          <p class="hs-label text-[var(--hs-rim-text)]">Ownership reviews</p>
          <h2 class="hs-heading text-[var(--hs-ink)]">Annual seat log</h2>
        </div>
        {#if canOpenFrozenReport(run)}
          <Button tone="secondary" size="sm" onclick={() => controller.openFrozenReport()}>
            View challenge report
          </Button>
        {/if}
      </header>
      <div class="hs-seat-log-grid">
        {#each run.seatAssessments as assessment (assessment.assessmentId)}
          <article
            animate:flip={{ duration: flipDuration }}
            class={['hs-seat-log-card', isGoldGrade(assessment.grade) ? 'hs-gold-seal' : undefined]}
          >
            <div class="flex items-center justify-between gap-2">
              <span class="hs-mono-num text-[0.72rem] font-medium text-[var(--hs-muted)]">
                {assessment.seasonKey}
              </span>
              <Badge tone={seatStatusTone(assessment.seatStatus)}>
                {seatStatusLabel(assessment.seatStatus)}
              </Badge>
            </div>
            <strong
              class={[
                'hs-score-xl mt-1.5 block',
                isGoldGrade(assessment.grade) ? 'hs-gold-text' : 'text-[var(--hs-ink)]',
              ]}
            >
              {assessment.grade}
            </strong>
            <p class="mt-1 mb-0 text-[0.78rem] leading-snug text-[var(--hs-muted)]">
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
    gap: 0.9rem;
  }

  .hs-overview-grid {
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: 0.9rem;
  }

  .hs-overview-main {
    display: grid;
    min-width: 0;
    gap: 0.9rem;
  }

  .hs-overview-playoffs {
    min-width: 0;
  }

  .hs-seat-log {
    display: grid;
    gap: 0.75rem;
    padding: 0.9rem 1rem 1rem;
    overflow: hidden;
    border-radius: 0.5rem;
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
      gap: 1.1rem;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-overview {
      gap: 1.098rem;
    }
    .hs-overview-grid {
      gap: 1.098rem;
    }
    .hs-overview-main {
      gap: 1.098rem;
    }
    .hs-seat-log {
      gap: 0.915rem;
      padding: 1.098rem 1.22rem 1.22rem;
    }
    .hs-seat-log-head {
      gap: 0.671rem;
    }
    .hs-seat-log-grid {
      gap: 0.671rem;
    }
    .hs-seat-log-card {
      padding: 0.8296rem 0.915rem;
    }
  }
</style>

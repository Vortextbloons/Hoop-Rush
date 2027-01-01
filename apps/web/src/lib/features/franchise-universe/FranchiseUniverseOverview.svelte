<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { flip } from 'svelte/animate';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import FranchiseUniverseGameDay from './FranchiseUniverseGameDay.svelte';
  import FranchiseUniverseOverviewMarquee from './FranchiseUniverseOverviewMarquee.svelte';
  import FranchiseUniverseOverviewSchedule from './FranchiseUniverseOverviewSchedule.svelte';
  import FranchiseUniverseOverviewStakes from './FranchiseUniverseOverviewStakes.svelte';
  import FranchiseUniverseRecordWatch from './FranchiseUniverseRecordWatch.svelte';
  import FranchiseUniverseSimRecap from './FranchiseUniverseSimRecap.svelte';
  import FranchiseUniverseWireHighlights from './FranchiseUniverseWireHighlights.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import { developmentSpotlightForRun } from './universe-development-spotlight.ts';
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
  const orgPlan = $derived(run.livingAi?.organizationalPlans?.find((entry) => entry.teamId === run.userTeamId) ?? null);
  const devSpotlight = $derived(developmentSpotlightForRun(run));
  const preseasonExp = $derived(run.livingAi?.preseasonExpectations?.find((entry) => entry.teamId === run.userTeamId) ?? null);
  const windowLabel = (value: string): string =>
    value === 'open'
      ? 'Window open'
      : value === 'closing'
        ? 'Window closing'
        : value === 'emerging'
          ? 'Emerging core'
          : value === 'rebuilding'
            ? 'Rebuilding'
            : 'Evaluating';
</script>

<div class="hs-overview" data-phase={run.phase}>
  <div class="hs-overview-grid">
    <div class="hs-overview-main">
      {#key run.phase}
        <div class="hs-enter grid min-w-0 gap-[0.9rem]">
          {#if run.phase === 'regular-season'}
            {#if controller.simRecap !== null}
              <div class="hs-ov-slot">
                <FranchiseUniverseSimRecap recap={controller.simRecap} />
              </div>
            {/if}
            <div class="hs-ov-slot hs-ov-slot-marquee">
              <FranchiseUniverseOverviewMarquee {run} />
            </div>
            <div class="hs-ov-slot hs-ov-slot-schedule">
              <FranchiseUniverseOverviewSchedule {run} />
            </div>
            {#if devSpotlight.length > 0}
              <div class="hs-ov-slot">
                <Panel as="section" padding="md" class="hs-glass grid gap-2" aria-label="Development watch">
                  <p class="hs-label m-0 text-[var(--hs-good)]">Development watch</p>
                  {#each devSpotlight as line (line.playerId)}
                    <p class="m-0 text-sm text-[var(--hs-muted)]">
                      <strong class="text-[var(--hs-ink)]">{line.playerName}</strong>
                      {#if line.teamName !== null}
                        · {line.teamName}{/if}
                      · {line.headline} — {line.detail}
                    </p>
                  {/each}
                </Panel>
              </div>
            {/if}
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
      <FranchiseUniverseRecordWatch {run} />
      <FranchiseUniverseWireHighlights {run} />
    </div>
  </div>

  {#if orgPlan !== null}
    <section class="hs-seat-log hs-deck" aria-label="Front office outlook">
      <header class="hs-seat-log-head">
        <div class="grid gap-0.5">
          <p class="hs-label text-[var(--hs-rim-text)]">Front office outlook</p>
          <h2 class="hs-heading text-[var(--hs-ink)]">{orgPlan.directionSummary}</h2>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Badge
            tone={orgPlan.championshipWindow === 'closing'
              ? 'negative'
              : orgPlan.championshipWindow === 'open' || orgPlan.championshipWindow === 'emerging'
                ? 'accent'
                : 'neutral'}
          >
            {windowLabel(orgPlan.championshipWindow)}
          </Badge>
          {#if preseasonExp !== null}
            <Badge tone="neutral">{preseasonExp.expectedWins} proj. W · {preseasonExp.label}</Badge>
          {/if}
        </div>
      </header>
      <div class="flex flex-wrap gap-x-6 gap-y-1 hs-type-ui text-[var(--hs-muted)]">
        <span>Need: <strong class="text-[var(--hs-ink)] capitalize">{orgPlan.primaryNeed}</strong></span>
        <span>Patience: <strong class="text-[var(--hs-ink)]">{orgPlan.patienceRemaining} yr</strong></span>
        <span>Started: <strong class="text-[var(--hs-ink)]">{orgPlan.startedSeasonYear}</strong></span>
        <span>Eval year: <strong class="text-[var(--hs-ink)]">{orgPlan.evaluationYear}</strong></span>
      </div>
    </section>
  {/if}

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

  /* Phones: the mandate/core briefing sits between the next-game marquee
     and the 82-game schedule instead of after all of it. The wrappers
     become flex items in reading order; desktop keeps the 2-col grid. */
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
    .hs-ov-slot-stakes {
      order: 2;
    }
    .hs-ov-slot-schedule {
      order: 3;
    }
    .hs-ov-slot {
      min-width: 0;
    }
  }
</style>

<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { ArrowRight, CalendarDays, TrendingUp } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import FranchiseUniverseDraftRoom from './FranchiseUniverseDraftRoom.svelte';
  import FranchiseUniverseFrontOfficeAssets from './FranchiseUniverseFrontOfficeAssets.svelte';
  import FranchiseUniverseRosterMoves from './FranchiseUniverseRosterMoves.svelte';
  import OffseasonDesk from './offseason/OffseasonDesk.svelte';
  import FranchiseUniverseProgressionPanel from './FranchiseUniverseProgressionPanel.svelte';
  import { useUniverseController } from './universe-context.js';
  import {
    offseasonSectionLabelForPhase,
    phaseLabel,
    seasonTransitionSteps,
    showsOwnerPressure,
    variantOfRun,
    type UniverseFrontOfficeSection,
  } from './universe-presentation.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const variant = $derived(variantOfRun(run));
  const ownerPressure = $derived(showsOwnerPressure(variant) && run.challenge === undefined);
  const section = $derived(controller.frontOfficeSection);
  const transitionSteps = $derived(seasonTransitionSteps(run.phase));

  // Trades live in their own top-level destination. Here the third tab
  // names the current offseason activity instead of a generic Transition.
  const sectionOptions: readonly { readonly value: UniverseFrontOfficeSection; readonly label: string }[] = [
    { value: 'assets', label: 'Contracts & cap' },
    { value: 'moves', label: 'Roster moves' },
    { value: 'transition', label: offseasonSectionLabelForPhase(run.phase) },
  ];
  const effectiveSection = $derived(section === 'trade' ? 'assets' : section);

  // Front-office outlook (moved off Home): the organization's read on
  // its own window, need, and patience horizon.
  const orgPlan = $derived(run.livingAi?.organizationalPlans?.find((entry) => entry.teamId === run.userTeamId) ?? null);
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

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <div class="hs-fo-sections flex min-w-0 flex-wrap items-center justify-between gap-2">
    <Tabs
      label="Front office section"
      value={effectiveSection}
      onchange={(next) => {
        controller.setFrontOfficeSection(next);
      }}
      options={sectionOptions}
      variant="pill"
      idPrefix="hs-office-section"
    />
  </div>

  {#if orgPlan !== null}
    <section class="hs-deck grid gap-2 p-4" aria-label="Front office outlook">
      <header class="flex flex-wrap items-center justify-between gap-2">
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

  {#key effectiveSection}
    <div
      class="hs-enter min-w-0"
      role="tabpanel"
      id={`hs-office-section-panel-${effectiveSection}`}
      aria-labelledby={`hs-office-section-tab-${effectiveSection}`}
    >
      {#if effectiveSection === 'moves'}
        <FranchiseUniverseRosterMoves {run} />
      {:else if effectiveSection === 'transition'}
        <div class="grid min-w-0 gap-4">
          {#if run.phase !== 'options-extensions-fa'}
            <Panel as="section" padding="roomy" class="hs-glass hs-glass-rim grid gap-3">
              <SectionHeading level={2} size="lg" eyebrow="Season transition" title={phaseLabel(run.phase)}>
                <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
                  {#if run.phase === 'lottery-and-draft'}
                    Reveal the lottery, work out prospects, and draft the next piece of your roster.
                  {:else if run.phase === 'progression-and-retirements'}
                    Run player growth, aging, and retirements before rolling the calendar.
                  {:else if run.phase === 'next-season-setup'}
                    {#if ownerPressure}
                      Lock this season into the archive and trigger the next ownership review.
                    {:else}
                      Lock this season into the archive and roll the calendar into the next year.
                    {/if}
                  {:else}
                    The postseason, lottery, draft, free agency, and progression run through here once the regular season ends.
                  {/if}
                </p>
              </SectionHeading>
            </Panel>
          {/if}

          {#if run.phase === 'lottery-and-draft'}
            <FranchiseUniverseDraftRoom {run} />
          {:else if run.phase === 'options-extensions-fa'}
            <OffseasonDesk {run} />
          {:else if run.phase === 'progression-and-retirements'}
            <Card as="section" padding="none" class="hs-oc-card hs-phase-bar">
              <SectionHeading level={2} size="lg" eyebrow="League progression" title="Run progression" />
              <Button
                tone="primary"
                class="hs-phase-cta"
                disabled={controller.busy}
                loading={controller.busy}
                onclick={() => void controller.dispatch({ type: 'advance-hot-seat-progression' }, { busyLabel: 'Running progression…' })}
              >
                <TrendingUp size={17} aria-hidden="true" /> Run progression
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
            </Card>
            <FranchiseUniverseProgressionPanel {run} />
          {:else if run.phase === 'next-season-setup'}
            <Card as="section" padding="none" class="hs-oc-card hs-phase-bar">
              <SectionHeading level={2} size="lg" eyebrow="Roll the calendar" title="Start next season" />
              <Button
                tone="primary"
                class="hs-phase-cta"
                disabled={controller.busy}
                loading={controller.busy}
                onclick={() => void controller.dispatch({ type: 'advance-hot-seat-next-season' }, { busyLabel: 'Rolling to next season…' })}
              >
                <CalendarDays size={16} aria-hidden="true" />
                Start next season
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
            </Card>
            <FranchiseUniverseProgressionPanel {run} />
          {:else}
            <Panel as="section" padding="roomy" class="hs-glass grid gap-3">
              <SectionHeading level={2} size="md" eyebrow="Postseason runway" title="Season transition opens after the regular season">
                <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
                  Finish the {phaseLabel(run.phase).toLowerCase()} and the lottery, draft, free agency, and progression steps run through this
                  workspace.
                </p>
              </SectionHeading>
              <ol class="grid list-none gap-0 p-0 sm:grid-cols-2">
                {#each transitionSteps as step, index (step.id)}
                  <li
                    class="flex items-center gap-2 border-t border-[var(--hs-line-soft)] py-2 first:border-t-0 sm:[&:nth-child(2)]:border-t-0"
                  >
                    <span class="hs-mono-num text-xs font-bold text-[var(--hs-rim-text)]">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span class="text-xs font-semibold">{step.label}</span>
                  </li>
                {/each}
              </ol>
            </Panel>
          {/if}
        </div>
      {:else}
        <FranchiseUniverseFrontOfficeAssets {run} />
      {/if}
    </div>
  {/key}
</div>

<style>
  /* Phase action cards keep the rim-lit card surface shared with the rest of
     the Franchise Universe screens. */
  :global(.hs-oc-card) {
    --ui-card-line: var(--hs-line);
    --ui-card-radius: 0.56rem;
    --ui-card-bg:
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%, transparent 64%),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    --ui-card-shadow: inset 0 1px 0 rgb(255 255 255 / 0.055), 0 18px 38px -30px rgb(0 0 0 / 0.94);
    --ui-card-body-gap: 0.65rem;
    position: relative;
    overflow: hidden;
  }
  /* Phase action bar: heading left, the big commit button right — slimmer
     than the old full panel that held one small button. */
  :global(.hs-phase-bar) {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1rem;
    padding: 1rem 1.1rem;
  }
  :global(.hs-phase-cta) {
    min-height: 3rem;
    padding-inline: 1.4rem;
    font-size: 1rem;
    font-weight: 800;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      0 12px 26px -12px color-mix(in oklab, var(--hs-rim) 75%, transparent);
  }
  /* Phones: natural-width tabs in one swipeable row. Equal thirds squeezed
     "Contracts & cap" / the offseason label into unreadable truncations. */
  @media (max-width: 639px) {
    .hs-fo-sections :global(.ui-tabs) {
      display: flex;
      width: 100%;
      max-width: 100%;
      overflow-x: auto;
      scrollbar-width: thin;
    }
    .hs-fo-sections :global(.ui-tab) {
      flex: none;
      min-height: 3rem;
      padding-inline: 0.85rem;
      font-size: 0.85rem;
      line-height: 1.15;
      white-space: nowrap;
    }
  }
</style>

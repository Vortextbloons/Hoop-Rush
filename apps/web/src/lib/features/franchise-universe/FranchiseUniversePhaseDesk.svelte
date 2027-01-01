<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { ArrowRight } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { useUniverseController } from './universe-context.js';
  import FranchiseUniverseProgressionPanel from './FranchiseUniverseProgressionPanel.svelte';
  import { universeAutomationSettingsOf } from '@hoop-rush/engine';
  import { clockLabelForRun, phaseLabel, seasonLoopSteps, showsOwnerPressure, userTeamOf, variantOfRun } from './universe-presentation.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const team = $derived(userTeamOf(run));
  const variant = $derived(variantOfRun(run));
  const ownerPressure = $derived(showsOwnerPressure(variant) && run.challenge === undefined);
  const nextSeasonLabel = 'Start next season';
  const steps = $derived(seasonLoopSteps(run.phase));
  const currentStep = $derived(Math.max(1, steps.findIndex((step) => step.state === 'current') + 1));
  const draftCompletePending = $derived(run.phase === 'lottery-and-draft' && run.draft?.completed === true);
  const autoCompleteOffseason = $derived(universeAutomationSettingsOf(run).autoCompleteOffseason);
  const showProgression = $derived(run.phase === 'progression-and-retirements' || run.phase === 'next-season-setup');
</script>

<section class="hs-phase-desk hs-glass hs-glass-rim" aria-label={`${phaseLabel(run.phase)} command desk`}>
  <div class="hs-phase-top">
    <div class="hs-phase-copy">
      <p class="hs-label text-[var(--hs-rim-text)]">
        {run.seasonKey} · {clockLabelForRun(run, variant)} · {team.abbreviation} · Phase {currentStep} of {steps.length}
      </p>
      <h2 class="hs-phase-title m-0 font-display font-extrabold uppercase">
        {phaseLabel(run.phase)}
      </h2>
      {#key `${run.phase}:${draftCompletePending ? 'draft-done' : 'phase'}`}
        <p class="hs-phase-body hs-enter-fast m-0 text-[var(--hs-muted)] hs-type-subhead">
          {#if draftCompletePending}
            Every draft pick is complete. Advance directly into the offseason desk to decide team options, pitch extensions, and bid in free
            agency.
          {:else if run.phase === 'lottery-and-draft'}
            Reveal the draft lottery, spend up to 3 private workouts on prospects, and draft the next cornerstone piece for {team.displayName}.
          {:else if run.phase === 'options-extensions-fa'}
            Decide team options, pitch early extensions, work trades, and compete across three free agency waves.
          {:else if run.phase === 'progression-and-retirements'}
            Process player growth, aging curves, and league retirements before rolling the calendar into the next season.
          {:else if ownerPressure}
            Roll the calendar forward to lock this season into the franchise archive and trigger the annual ownership review.
          {:else}
            Roll the calendar forward to lock this season into franchise history and start the next year.
          {/if}
        </p>
      {/key}
    </div>

    <div class="hs-phase-actions">
      {#key `${run.phase}:${draftCompletePending ? 'draft-done' : 'phase'}`}
        <div class="hs-phase-actions-row hs-enter-fast">
          {#if draftCompletePending}
            <Button
              tone="secondary"
              disabled={controller.busy}
              loading={controller.busy}
              onclick={() => void controller.dispatch({ type: 'run-hot-seat-draft' }, { busyLabel: 'Opening offseason…' })}
            >
              Start offseason <ArrowRight size={16} aria-hidden="true" />
            </Button>
          {:else if run.phase === 'lottery-and-draft'}
            <Button tone="secondary" onclick={() => controller.openFrontOffice('transition')}>
              Open Lottery &amp; Draft <ArrowRight size={16} aria-hidden="true" />
            </Button>
          {:else if run.phase === 'options-extensions-fa'}
            <Button tone="secondary" onclick={() => controller.openFrontOffice('transition')}>
              Open Offseason <ArrowRight size={16} aria-hidden="true" />
            </Button>
            <Button tone="secondary" onclick={() => controller.openFrontOffice('trade')}>Trade desk</Button>
            {#if autoCompleteOffseason}
              <Button tone="primary" disabled={controller.busy} loading={controller.busy} onclick={() => void controller.finishOffseason()}>
                Finish offseason <ArrowRight size={16} aria-hidden="true" />
              </Button>
            {/if}
          {:else if run.phase === 'progression-and-retirements'}
            <Button
              tone="secondary"
              disabled={controller.busy}
              onclick={() => void controller.dispatch({ type: 'advance-hot-seat-progression' }, { busyLabel: 'Running progression…' })}
            >
              Run progression <ArrowRight size={16} aria-hidden="true" />
            </Button>
          {:else}
            <Button
              tone="secondary"
              disabled={controller.busy}
              onclick={() => void controller.dispatch({ type: 'advance-hot-seat-next-season' }, { busyLabel: 'Rolling to next season…' })}
            >
              {nextSeasonLabel}
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          {/if}
        </div>
      {/key}
    </div>
  </div>

  {#if showProgression}
    <div class="hs-phase-progression">
      <FranchiseUniverseProgressionPanel {run} />
    </div>
  {/if}
</section>

<style>
  .hs-phase-desk {
    position: relative;
    display: grid;
    gap: 0.85rem;
    min-width: 0;
    padding: 1rem 1.25rem;
    overflow: hidden;
    border-radius: var(--hs-radius-lg);
    background:
      radial-gradient(56% 115% at 0% 0%, color-mix(in oklab, var(--hs-rim) 24%, transparent) 0%, transparent 68%),
      radial-gradient(42% 100% at 100% 0%, color-mix(in oklab, var(--hs-rim-2) 12%, transparent) 0%, transparent 68%),
      linear-gradient(155deg, #171c25 0%, #10141b 58%, #0b0e13 100%);
  }
  .hs-phase-desk::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 2px;
    background: linear-gradient(90deg, var(--hs-rim), var(--hs-rim-2));
  }
  :global([data-lite]) .hs-phase-desk {
    background: var(--hs-surface-1);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow: none;
  }
  .hs-phase-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.7rem 2rem;
    min-width: 0;
  }
  .hs-phase-copy {
    display: grid;
    gap: 0.35rem;
    flex: 1 1 24rem;
    min-width: 0;
  }
  .hs-phase-title {
    color: #ffffff;
    font-size: clamp(2rem, 4vw, 3.2rem);
    line-height: 0.92;
    letter-spacing: 0.01em;
    text-shadow: 0 2px 0 rgb(0 0 0 / 0.28);
    text-wrap: balance;
  }
  .hs-phase-body {
    max-width: 56ch;
    line-height: 1.5;
  }
  .hs-phase-actions {
    flex: none;
    margin-left: auto;
    min-width: 0;
  }
  .hs-phase-actions-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .hs-phase-actions :global(.ui-btn) {
    min-height: 2.75rem;
  }
  .hs-phase-progression {
    min-width: 0;
    padding-top: 0.8rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  /* Phones: actions go full-width so the one job of the screen is
     thumb-sized. */
  @media (max-width: 759px) {
    .hs-phase-desk {
      padding: 1rem 0.95rem;
    }
    .hs-phase-title {
      font-size: clamp(1.9rem, 8vw, 2.4rem);
    }
    .hs-phase-actions {
      flex: 1 1 100%;
      margin-left: 0;
    }
    .hs-phase-actions :global(.ui-btn) {
      flex: 1 1 auto;
      justify-content: center;
    }
  }
  @media (min-width: 1024px) {
    .hs-phase-desk {
      gap: 0.95rem;
      padding: 1.15rem 1.4rem;
    }
    .hs-phase-body {
      font-size: 1.062rem;
    }
    .hs-phase-actions-row {
      gap: 0.61rem;
    }
  }
</style>

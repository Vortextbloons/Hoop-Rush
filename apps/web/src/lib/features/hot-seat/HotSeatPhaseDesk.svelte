<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import { ArrowRight } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import StepIndicator from '#lib/components/ui/StepIndicator.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import HotSeatProgressionPanel from './HotSeatProgressionPanel.svelte';
  import {
    clockLabelForRun,
    phaseLabel,
    seasonLoopSteps,
    showsOwnerPressure,
    userTeamOf,
    variantOfRun,
  } from './hot-seat-presentation.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  const team = $derived(userTeamOf(run));
  const variant = $derived(variantOfRun(run));
  const ownerPressure = $derived(showsOwnerPressure(variant));
  const steps = $derived(seasonLoopSteps(run.phase));
  const currentStep = $derived(
    Math.max(1, steps.findIndex((step) => step.state === 'current') + 1),
  );
  const draftCompletePending = $derived(
    run.phase === 'lottery-and-draft' && run.draft?.completed === true,
  );
</script>

<section
  class="hs-phase-desk hs-glass hs-glass-rim"
  aria-label={`${phaseLabel(run.phase)} command desk`}
>
  <span class="hs-phase-ghost" aria-hidden="true">{currentStep}</span>
  <div class="hs-phase-copy">
    <p class="hs-label text-[var(--hs-rim-text)]">
      {run.seasonKey} · {clockLabelForRun(run, variant)} · {team.abbreviation}
    </p>
    <h2 class="hs-phase-title">{phaseLabel(run.phase)}</h2>

    {#key `${run.phase}:${draftCompletePending ? 'draft-done' : 'phase'}`}
      <div class="hs-enter-fast grid content-start gap-[0.72rem]">
        {#if draftCompletePending}
          <p class="hs-phase-body">
            Every draft pick is complete. Advance directly into the offseason desk to decide team
            options, pitch extensions, and bid in free agency.
          </p>
          <div class="hs-phase-actions">
            <Button
              tone="primary"
              class="hs-phase-cta"
              disabled={controller.busy}
              loading={controller.busy}
              onclick={() =>
                void controller.dispatch(
                  { type: 'run-hot-seat-draft' },
                  { busyLabel: 'Opening offseason…' },
                )}
            >
              Start offseason <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </div>
        {:else if run.phase === 'lottery-and-draft'}
          <p class="hs-phase-body">
            Reveal the draft lottery, spend up to 3 private workouts on prospects, and draft the
            next cornerstone piece for {team.displayName}.
          </p>
          <div class="hs-phase-actions">
            <Button
              tone="primary"
              class="hs-phase-cta"
              onclick={() => controller.openFrontOffice('transition')}
            >
              Open Lottery &amp; Draft <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </div>
        {:else if run.phase === 'options-extensions-fa'}
          <p class="hs-phase-body">
            Decide team options, pitch early extensions, work trades, and compete across three free
            agency waves.
          </p>
          <div class="hs-phase-actions">
            <Button
              tone="primary"
              class="hs-phase-cta"
              onclick={() => controller.openFrontOffice('transition')}
            >
              Open Offseason <ArrowRight size={16} aria-hidden="true" />
            </Button>
            <Button tone="secondary" onclick={() => controller.openFrontOffice('trade')}>
              Trade desk
            </Button>
          </div>
        {:else if run.phase === 'progression-and-retirements'}
          <p class="hs-phase-body">
            Process player growth, aging curves, and league retirements before rolling the calendar
            into the next season.
          </p>
          <HotSeatProgressionPanel {run} />
          <div class="hs-phase-actions">
            <Button
              tone="primary"
              class="hs-phase-cta"
              disabled={controller.busy}
              onclick={() =>
                void controller.dispatch(
                  { type: 'advance-hot-seat-progression' },
                  { busyLabel: 'Running progression…' },
                )}
            >
              Run progression <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </div>
        {:else}
          <p class="hs-phase-body">
            {#if ownerPressure}
              Roll the calendar forward to lock this season into the franchise archive and trigger
              the annual ownership review.
            {:else if variant === 'historical'}
              Close out the one-season challenge and compare this ending against what actually
              happened.
            {:else}
              Roll the calendar forward to lock this season into franchise history and start the
              next year.
            {/if}
          </p>
          <HotSeatProgressionPanel {run} />
          <div class="hs-phase-actions">
            <Button
              tone="primary"
              class="hs-phase-cta"
              disabled={controller.busy}
              onclick={() =>
                void controller.dispatch(
                  { type: 'advance-hot-seat-next-season' },
                  { busyLabel: 'Rolling to next season…' },
                )}
            >
              Start next season <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </div>
        {/if}
      </div>
    {/key}
  </div>

  <div class="hs-phase-side">
    <div class="hs-phase-side-head">
      <span class="hs-label">Season clock</span>
      <span class="hs-phase-side-count">Phase {currentStep} / {steps.length}</span>
    </div>
    <strong class="hs-phase-side-year">{run.seasonKey.replace('-', '–')}</strong>
    <div class="hs-phase-steps hs-phase-rail">
      <StepIndicator {steps} variant="chips" ariaLabel="Season phase" />
    </div>
  </div>
</section>

<style>
  .hs-phase-desk {
    position: relative;
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.3rem;
    padding: 1.6rem 1.5rem 1.7rem;
    overflow: hidden;
    border-radius: 0.5rem;
    background:
      radial-gradient(
        56% 115% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 24%, transparent) 0%,
        transparent 68%
      ),
      radial-gradient(
        42% 100% at 100% 0%,
        color-mix(in oklab, var(--hs-rim-2) 12%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(155deg, #171c25 0%, #10141b 58%, #0b0e13 100%);
  }

  .hs-phase-ghost {
    display: none;
    position: absolute;
    top: -1.25rem;
    right: 0.75rem;
    z-index: 0;
    color: transparent;
    -webkit-text-stroke: 1px color-mix(in oklab, var(--hs-gold) 24%, transparent);
    font-family: var(--hs-font-display);
    font-size: clamp(10rem, 22vw, 17rem);
    font-weight: 800;
    line-height: 0.8;
    pointer-events: none;
  }

  :global([data-lite]) .hs-phase-desk {
    background: var(--hs-surface-1);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow: none;
  }

  .hs-phase-copy {
    position: relative;
    z-index: 1;
    display: grid;
    align-content: start;
    gap: 0.85rem;
    min-width: 0;
  }

  .hs-phase-title {
    margin: 0;
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: clamp(2.6rem, 5.2vw, 4.4rem);
    font-weight: 800;
    line-height: 0.86;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-shadow: 0 2px 0 rgb(0 0 0 / 0.28);
    text-wrap: balance;
  }

  .hs-phase-body {
    margin: 0;
    max-width: 62ch;
    color: var(--hs-muted);
    font-size: 1.02rem;
    line-height: 1.55;
  }

  .hs-phase-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding-top: 0.15rem;
  }

  .hs-phase-actions :global(.ui-btn) {
    min-height: 2.75rem;
  }

  .hs-phase-actions :global(.ui-btn.hs-phase-cta[data-tone='primary']) {
    min-height: 3.4rem;
    padding-inline: 1.35rem;
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    letter-spacing: 0.035em;
    text-transform: uppercase;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.36),
      0 10px 24px -12px rgb(255 218 70 / 0.72);
  }

  .hs-phase-actions :global(.ui-btn.hs-phase-cta[data-tone='primary']:hover:not(:disabled)) {
    filter: brightness(1.06);
  }

  .hs-phase-side {
    position: relative;
    z-index: 1;
    display: grid;
    align-content: start;
    gap: 0.55rem;
    min-width: 0;
  }

  .hs-phase-side-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.3rem 0.5rem;
  }

  .hs-phase-side-count {
    color: var(--hs-muted);
    font-size: 0.8rem;
    font-weight: 600;
  }

  .hs-phase-side-year {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(2.9rem, 4.8vw, 3.9rem);
    font-weight: 800;
    line-height: 0.86;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
  }

  .hs-phase-steps {
    padding-top: 0.15rem;
    min-width: 0;
  }

  @media (min-width: 760px) {
    .hs-phase-desk {
      grid-template-columns: minmax(0, 1fr) minmax(16rem, 20rem);
      align-items: center;
      gap: 2rem;
      padding: 1.8rem 1.7rem 1.9rem;
    }
    .hs-phase-ghost {
      display: block;
    }
    .hs-phase-side {
      padding-left: 1.6rem;
      border-left: 1px solid var(--hs-line-soft);
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-phase-desk {
      gap: 1.6rem;
      padding: 2.05rem 1.95rem 2.15rem;
    }
    .hs-phase-copy {
      gap: 0.8784rem;
    }
    .hs-phase-body {
      font-size: 1.062rem;
    }
    .hs-phase-actions {
      gap: 0.61rem;
      padding-top: 0.183rem;
    }
    .hs-phase-actions :global(.ui-btn.hs-phase-cta[data-tone='primary']) {
      padding-inline: 1.464rem;
      font-size: 1.3664rem;
    }
    .hs-phase-side {
      gap: 0.67rem;
      padding-left: 1.9rem;
    }
    .hs-phase-side-head {
      gap: 0.366rem 0.61rem;
    }
    .hs-phase-side-count {
      font-size: 0.889rem;
    }
    .hs-phase-steps {
      padding-top: 0.183rem;
    }
  }
</style>

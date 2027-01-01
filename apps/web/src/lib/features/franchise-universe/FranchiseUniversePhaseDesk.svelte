<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { ArrowRight } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { useUniverseController } from './universe-context.js';
  import FranchiseUniverseProgressionPanel from './FranchiseUniverseProgressionPanel.svelte';
  import { rosterCountsForTeam, universeAutomationSettingsOf } from '@hoop-rush/engine';
  import { UNIVERSE_MAX_ROSTER_SIZE } from '@hoop-rush/data-contracts';
  import {
    capPresentationForState,
    clockLabelForRun,
    formatMoneyForScenario,
    phaseLabel,
    seasonLoopSteps,
    showsOwnerPressure,
    userRosterOf,
    userTeamOf,
    variantOfRun,
    waveLabel,
  } from './universe-presentation.js';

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

  // Phase decision strip: the numbers that define this phase's job, from
  // recorded state only. Items with nothing behind them are hidden.
  const roster = $derived(userRosterOf(run));
  const scenarioId = $derived(run.header.scenarioId);
  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));
  const openSpots = $derived(Math.max(0, UNIVERSE_MAX_ROSTER_SIZE - rosterCountsForTeam(run, run.userTeamId).standardSlotsUsed));
  const pendingOfferCount = $derived(run.incomingTradeOffers.filter((offer) => offer.status === 'pending').length);

  interface PhaseFact {
    readonly label: string;
    readonly value: string;
    readonly warn?: boolean;
  }

  const phaseFacts = $derived.by((): PhaseFact[] => {
    const facts: PhaseFact[] = [];
    if (run.phase === 'lottery-and-draft' && run.draft !== null) {
      const selections = run.draft.order
        .filter((slot) => slot.teamId === run.userTeamId)
        .sort((left, right) => left.pickNumber - right.pickNumber)
        .map((slot) => `#${String(slot.pickNumber)}`);
      if (selections.length > 0) {
        facts.push({ label: 'Your selections', value: selections.join(' · ') });
      }
      const workoutsLeft = Math.max(0, 3 - (run.draft.workoutProspectIds?.length ?? 0));
      facts.push({ label: 'Workouts left', value: String(workoutsLeft) });
      const picksMade = run.draft.picks.filter((pick) => pick.teamId === run.userTeamId).length;
      if (picksMade > 0) facts.push({ label: 'Picks made', value: String(picksMade) });
    } else if (run.phase === 'options-extensions-fa') {
      const board = controller.offseasonBoard;
      if (board !== null) {
        facts.push({ label: 'Free agency', value: waveLabel(board.currentWave) });
        if (board.pendingOptions.length > 0) {
          facts.push({ label: 'Team options', value: `${String(board.pendingOptions.length)} to decide`, warn: true });
        }
      }
      const capSpace = capPresentation.summary?.capSpaceDollars;
      if (capSpace !== undefined && capSpace !== null) {
        facts.push({ label: 'Cap room', value: formatMoneyForScenario(capSpace, scenarioId), warn: capSpace < 0 });
      }
      facts.push({ label: 'Open roster spots', value: String(openSpots) });
      if (pendingOfferCount > 0) {
        facts.push({ label: 'Pending offers', value: String(pendingOfferCount) });
      }
    } else if (run.phase === 'progression-and-retirements') {
      const breakout = roster.filter(
        (player) => player.age <= 23 && player.potentialOverall - player.summaryRatings.overallRating >= 6,
      ).length;
      const declineRisk = roster.filter((player) => player.age >= 34).length;
      if (breakout > 0) facts.push({ label: 'Breakout candidates', value: String(breakout) });
      if (declineRisk > 0) facts.push({ label: 'Veterans 34+', value: String(declineRisk) });
      if (facts.length === 0) facts.push({ label: 'Roster profile', value: 'No extreme movers' });
    } else if (run.phase === 'next-season-setup') {
      const starterIds = new Set<string>((run.coaching.startingFive ?? []).map((id) => String(id)));
      const returning = roster.filter((player) => starterIds.has(player.playerId)).length;
      facts.push({ label: 'Returning starters', value: `${String(returning)}/5` });
      facts.push({ label: 'Roster size', value: `${String(roster.length)}/${String(UNIVERSE_MAX_ROSTER_SIZE)}` });
      if (roster.length > 0) {
        const avg = Math.round(roster.reduce((sum, player) => sum + player.summaryRatings.overallRating, 0) / roster.length);
        facts.push({ label: 'Team overall', value: String(avg) });
      }
    }
    return facts;
  });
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

  {#if phaseFacts.length > 0}
    <dl class="hs-phase-strip" aria-label="Phase decisions at a glance">
      {#each phaseFacts as fact (fact.label)}
        <div class="hs-phase-fact">
          <dt>{fact.label}</dt>
          <dd data-warn={fact.warn === true ? 'true' : undefined}>{fact.value}</dd>
        </div>
      {/each}
    </dl>
  {/if}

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
  .hs-phase-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem 1.6rem;
    margin: 0;
    padding: 0.75rem 0 0.1rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-phase-fact {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }
  .hs-phase-fact dt {
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-phase-fact dd {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1.05;
    color: #ffffff;
    font-variant-numeric: tabular-nums;
  }
  .hs-phase-fact dd[data-warn='true'] {
    color: var(--hs-bad-ink);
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

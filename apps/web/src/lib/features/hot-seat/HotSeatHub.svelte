<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import {
    ArrowLeft,
    CheckCircle2,
    LoaderCircle,
    Newspaper,
    RefreshCw,
    TriangleAlert,
    Trophy,
  } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import StepIndicator from '#lib/components/ui/StepIndicator.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatCoaching from './HotSeatCoaching.svelte';
  import HotSeatFrontOffice from './HotSeatFrontOffice.svelte';
  import HotSeatLeague from './HotSeatLeague.svelte';
  import HotSeatOverview from './HotSeatOverview.svelte';
  import HotSeatRoster from './HotSeatRoster.svelte';
  import HotSeatSeatGauge from './HotSeatSeatGauge.svelte';
  import HotSeatWireDrawer from './HotSeatWireDrawer.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    deadlineStatusOf,
    isDarkLogoTeam,
    phaseLabel,
    regularSeasonPacingOf,
    seasonIndexOf,
    seasonLoopSteps,
    teamIdentityOf,
    themeVarsForScenario,
    titlesWonByUser,
    userRecordOf,
    userTeamOf,
    type HotSeatHubTab,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId ?? 'okc-2012');
  const record = $derived(userRecordOf(run));
  const pacing = $derived(regularSeasonPacingOf(run));
  const deadline = $derived(deadlineStatusOf(run));
  const outlook = $derived(controller.seatOutlook);
  const darkLogo = $derived(isDarkLogoTeam(team.teamId));
  const titles = $derived(titlesWonByUser(run));
  const steps = $derived(seasonLoopSteps(run.phase));
  const wireBadgeCount = $derived(run.gmLedger.length + run.patienceEvents.length);

  const tabOptions: readonly { readonly value: HotSeatHubTab; readonly label: string }[] = [
    { value: 'overview', label: 'Overview' },
    { value: 'roster', label: 'Roster' },
    { value: 'coaching', label: 'Coaching' },
    { value: 'front-office', label: 'Front Office' },
    { value: 'league', label: 'League' },
  ];

  const primaryAction = $derived.by(() => {
    switch (run.phase) {
      case 'regular-season': {
        if (pacing.atLastChance) {
          return {
            label: 'Close deadline',
            run: () => void controller.closeDeadlineAndSim(),
          };
        }
        if (pacing.afterDeadline && pacing.gamesLeftToSeasonEnd > 10) {
          return {
            label: 'Finish regular season',
            run: () => void controller.finishRegularSeason(),
          };
        }
        const step = Math.max(1, pacing.simTenStep);
        return {
          label: pacing.gamesLeftToSeasonEnd <= 1 ? 'Sim finale' : `Sim ${String(step)}`,
          run: () => void controller.advanceRegularGames(step),
        };
      }
      case 'playoffs':
        return {
          label: 'Finish playoffs',
          run: () =>
            void controller.dispatch(
              { type: 'advance-hot-seat-playoffs', finish: true },
              { busyLabel: 'Finishing playoffs…' },
            ),
        };
      case 'lottery-and-draft':
        if (run.draft?.completed === true) {
          return {
            label: 'Start offseason',
            run: () =>
              void controller.dispatch(
                { type: 'run-hot-seat-draft' },
                { busyLabel: 'Opening offseason…' },
              ),
          };
        }
        if (controller.activeTab !== 'front-office' || controller.frontOfficeSection !== 'draft') {
          return {
            label: 'Open Draft',
            run: () => controller.openFrontOffice('draft'),
          };
        }
        if (run.draft === null || run.draft.lotteryRevealCount < run.draft.lottery.reveal.length) {
          return {
            label: 'Reveal lottery',
            run: () =>
              void controller.dispatch(
                { type: 'reveal-hot-seat-lottery', entries: 1 },
                { busyLabel: 'Revealing lottery…' },
              ),
          };
        }
        return {
          label: 'Auto-draft rest',
          run: () =>
            void controller.dispatch(
              { type: 'run-hot-seat-draft' },
              { busyLabel: 'Completing draft…' },
            ),
        };
      case 'options-extensions-fa':
        if (
          controller.activeTab !== 'front-office' ||
          controller.frontOfficeSection !== 'offseason'
        ) {
          return {
            label: 'Open Offseason',
            run: () => controller.openFrontOffice('offseason'),
          };
        }
        if (run.offseason === null) {
          return {
            label: 'Start offseason',
            run: () =>
              void controller.dispatch(
                { type: 'start-hot-seat-offseason' },
                { busyLabel: 'Opening offseason…' },
              ),
          };
        }
        return {
          label: 'Auto-complete',
          run: () =>
            void controller.dispatch(
              { type: 'advance-hot-seat-offseason' },
              { busyLabel: 'Completing offseason…' },
            ),
        };
      case 'progression-and-retirements':
        return {
          label: 'Run progression',
          run: () =>
            void controller.dispatch(
              { type: 'advance-hot-seat-progression' },
              { busyLabel: 'Progressing league…' },
            ),
        };
      case 'next-season-setup':
        return {
          label: 'Next season',
          run: () =>
            void controller.dispatch(
              { type: 'advance-hot-seat-next-season' },
              { busyLabel: 'Rolling to next season…' },
            ),
        };
    }
  });
</script>

<div
  class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4"
  data-scenario={scenarioId}
  style={themeVarsForScenario(scenarioId)}
>
  <header
    class="hs-scorebar hs-glass hs-glass-rim sticky top-[var(--ui-header-height,3.5rem)] z-20 md:top-[var(--ui-header-height-desktop,4rem)]"
    aria-label="Franchise scorebar"
  >
    <div class="hs-scorebar-top">
      <div class="hs-scorebar-identity">
        <span class={['shrink-0', darkLogo && 'hs-logo-plate']}>
          <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="md" eager />
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <strong class="hs-scorebar-team">{team.displayName}</strong>
            {#if titles > 0}
              <span
                class="hs-gold-seal inline-flex items-center gap-1 rounded-[0.25rem] px-2 py-0.5 text-[0.75rem] font-bold"
              >
                <Trophy size={12} class="hs-gold-text" aria-hidden="true" />
                {titles} title{titles === 1 ? '' : 's'}
              </span>
            {/if}
          </div>
          <p class="hs-scorebar-meta">
            <span>{run.seasonKey}</span>
            <span class="hs-meta-sep" aria-hidden="true">·</span>
            <span>Year {seasonIndexOf(run)} of {run.header.clockYears}</span>
            <span class="hs-meta-sep" aria-hidden="true">·</span>
            <span>{phaseLabel(run.phase)}</span>
            {#if deadline.open}
              <span class="hs-meta-sep" aria-hidden="true">·</span>
              <span class={deadline.urgent ? 'font-semibold text-[#fcd34d]' : undefined}>
                {deadline.lastChance
                  ? 'Deadline: last chance'
                  : `${deadline.label}: ${deadline.value}`}
              </span>
            {/if}
          </p>
        </div>
      </div>

      <div class="hs-scorebar-pulse">
        <div
          class="hs-scorebar-record"
          aria-label={`Record ${record.wins} wins, ${record.losses} losses`}
        >
          <span class="hs-score-xl text-[var(--hs-ink)]">{record.wins}–{record.losses}</span>
          <span class="hs-scorebar-record-label">
            {#if run.phase === 'regular-season'}
              Game {pacing.gamesPlayed}/{pacing.totalGames}
            {:else}
              Record
            {/if}
          </span>
        </div>

        <span class="hs-scorebar-divider" aria-hidden="true"></span>

        <HotSeatSeatGauge
          status={outlook?.seatStatus ?? 'safe'}
          ungraded={run.status === 'continued'}
          variant="compact"
        />
      </div>

      <div class="hs-scorebar-actions">
        <span
          class="hidden items-center gap-1.5 text-[0.75rem] font-medium text-[var(--hs-muted)] 2xl:inline-flex"
          aria-live="polite"
        >
          {#if controller.saveStatus === 'saving'}
            <LoaderCircle size={13} class="animate-spin" aria-hidden="true" /> Saving
          {:else if controller.saveStatus === 'saved'}
            <CheckCircle2 size={13} class="text-[var(--hs-good)]" aria-hidden="true" /> Saved
          {:else if controller.saveStatus === 'error'}
            <TriangleAlert size={13} class="text-[var(--hs-bad)]" aria-hidden="true" /> Save error
          {/if}
        </span>

        <Button
          size="sm"
          tone="ghost"
          aria-label="Back to Pressure Wall"
          onclick={() => controller.backToShelf()}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span class="hidden sm:inline">Wall</span>
        </Button>

        {#if run.frozenOutcome !== null}
          <Button size="sm" tone="ghost" onclick={() => controller.openFrozenReport()}>
            Report
          </Button>
        {/if}

        <Button size="sm" tone="secondary" onclick={() => controller.setWireOpen(true)}>
          <Newspaper size={14} aria-hidden="true" />
          <span>Wire</span>
          {#if wireBadgeCount > 0}
            <span class="hs-wire-count">{wireBadgeCount}</span>
          {/if}
        </Button>

        <Button
          size="sm"
          tone="primary"
          class="hs-scorebar-cta"
          loading={controller.busy}
          onclick={() => primaryAction.run()}
        >
          {controller.busy && controller.busyLabel ? controller.busyLabel : primaryAction.label}
        </Button>
      </div>
    </div>

    <div class="hs-scorebar-nav">
      <div class="hs-hub-tabs-wrap">
        <Tabs
          label="Hot Seat hub"
          value={controller.activeTab}
          options={tabOptions}
          onchange={(next) => controller.setTab(next)}
          variant="underline"
          idPrefix="hs-hub"
        />
      </div>
      <div class="hs-phase-rail hidden shrink-0 xl:block">
        <StepIndicator {steps} variant="chips" ariaLabel="Season phase" />
      </div>
    </div>
  </header>

  {#if controller.error !== null}
    <Alert tone="danger" title="Hot Seat action failed">
      {controller.error}
      {#snippet actions()}
        <Button size="sm" tone="secondary" onclick={() => void controller.load()}>
          <RefreshCw size={14} aria-hidden="true" /> Reload save
        </Button>
        <Button size="sm" tone="ghost" onclick={() => controller.clearError()}>Dismiss</Button>
      {/snippet}
    </Alert>
  {/if}

  {#if controller.notice !== null}
    <div
      role="status"
      class={[
        'flex items-center justify-between gap-3 rounded-[0.3rem] border px-3.5 py-2.5 text-[0.8125rem]',
        controller.notice.tone === 'negative'
          ? 'border-[rgb(239_77_77/0.45)] bg-[rgb(239_77_77/0.1)] text-[#fca5a5]'
          : 'border-[var(--hs-line)] bg-[var(--hs-surface-1)] text-[var(--hs-ink)]',
      ]}
    >
      <span>{controller.notice.text}</span>
      <button
        type="button"
        class="shrink-0 cursor-pointer rounded-[0.2rem] px-2 py-0.5 text-[0.75rem] font-semibold text-[var(--hs-muted)] hover:bg-white/[0.06] hover:text-[var(--hs-ink)]"
        onclick={() => controller.clearNotice()}
      >
        Dismiss
      </button>
    </div>
  {/if}

  <div
    id={`hs-hub-panel-${controller.activeTab}`}
    role="tabpanel"
    aria-labelledby={`hs-hub-tab-${controller.activeTab}`}
    class="min-w-0"
  >
    {#if controller.activeTab === 'overview'}
      <HotSeatOverview {controller} {run} />
    {:else if controller.activeTab === 'roster'}
      <HotSeatRoster {controller} {run} />
    {:else if controller.activeTab === 'coaching'}
      <HotSeatCoaching {controller} {run} />
    {:else if controller.activeTab === 'front-office'}
      <HotSeatFrontOffice {controller} {run} />
    {:else}
      <HotSeatLeague {controller} {run} />
    {/if}
  </div>
</div>

<HotSeatWireDrawer {controller} />

<style>
  .hs-scorebar {
    display: grid;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
  }

  .hs-scorebar-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1.25rem;
    padding: 0.7rem 0.9rem;
  }

  @media (min-width: 640px) {
    .hs-scorebar-top {
      padding: 0.75rem 1.15rem;
    }
  }

  .hs-scorebar-identity {
    display: flex;
    min-width: 0;
    flex: 1 1 15rem;
    align-items: center;
    gap: 0.75rem;
  }

  .hs-scorebar-team {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.3rem, 2vw, 1.65rem);
    font-weight: 800;
    line-height: 0.96;
    letter-spacing: -0.005em;
    text-transform: uppercase;
  }

  .hs-scorebar-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.15rem 0.42rem;
    margin: 0.22rem 0 0;
    color: var(--hs-muted);
    font-size: 0.8125rem;
    line-height: 1.25;
  }

  .hs-meta-sep {
    opacity: 0.45;
  }

  .hs-scorebar-pulse {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    flex: none;
  }

  .hs-scorebar-record {
    display: grid;
    justify-items: end;
    gap: 0.12rem;
  }

  .hs-scorebar-record-label {
    color: var(--hs-muted);
    font-size: 0.75rem;
    font-weight: 500;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-scorebar-divider {
    width: 1px;
    height: 2rem;
    background: var(--hs-line);
  }

  .hs-scorebar-actions {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.45rem;
  }

  .hs-wire-count {
    display: inline-grid;
    place-items: center;
    min-width: 1.25rem;
    height: 1.25rem;
    padding-inline: 0.3rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.12);
    font-size: 0.6875rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-scorebar-nav {
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0 0.6rem;
    border-top: 1px solid var(--hs-line-soft);
    background: rgb(9 11 15 / 0.42);
  }

  @media (min-width: 640px) {
    .hs-scorebar-nav {
      padding: 0 1rem;
    }
  }

  @media (max-width: 639px) {
    .hs-scorebar-top {
      gap: 0.65rem;
    }

    .hs-scorebar-pulse {
      width: 100%;
      justify-content: space-between;
      padding-top: 0.55rem;
      border-top: 1px solid var(--hs-line-soft);
    }

    .hs-scorebar-record {
      display: flex;
      align-items: baseline;
      gap: 0.55rem;
    }

    .hs-scorebar-divider {
      display: none;
    }

    .hs-scorebar-actions {
      width: 100%;
      justify-content: flex-start;
    }

    .hs-scorebar-actions :global(.hs-scorebar-cta) {
      margin-left: auto;
    }
  }
</style>

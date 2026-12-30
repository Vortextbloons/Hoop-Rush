<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import {
    ArrowLeft,
    CheckCircle2,
    LoaderCircle,
    Newspaper,
    RefreshCw,
    TriangleAlert,
  } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import StepIndicator from '#lib/components/ui/StepIndicator.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatCoaching from './HotSeatCoaching.svelte';
  import HotSeatFrontOffice from './HotSeatFrontOffice.svelte';
  import HotSeatLeague from './HotSeatLeague.svelte';
  import HotSeatOverview from './HotSeatOverview.svelte';
  import HotSeatRoster from './HotSeatRoster.svelte';
  import HotSeatWireDrawer from './HotSeatWireDrawer.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    deadlineStatusOf,
    isDarkLogoTeam,
    phaseLabel,
    regularSeasonPacingOf,
    seatHeatMeta,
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
  const heat = $derived(seatHeatMeta(outlook?.seatStatus ?? 'safe', run.status === 'continued'));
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
  class="hs-grid-safe grid w-full min-w-0 max-w-full gap-3.5 sm:gap-4"
  style={themeVarsForScenario(scenarioId)}
>
  <div
    class="hs-glass hs-glass-rim sticky top-[var(--ui-header-height,3.5rem)] z-20 grid w-full min-w-0 max-w-full gap-2 px-3 py-2.5 sm:gap-2.5 sm:px-4 md:top-[var(--ui-header-height-desktop,4rem)]"
  >
    <div
      class="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
    >
      <div class="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
        <span class={['shrink-0', darkLogo && 'hs-logo-plate']}>
          <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="sm" eager />
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
            <strong
              class="min-w-0 truncate font-display text-lg leading-none font-extrabold uppercase sm:text-xl"
            >
              {team.displayName}
            </strong>
            <span
              class="hs-heat-pill shrink-0"
              style={`color:${heat.color};background:${heat.bg};border-color:${heat.border};`}
              title={outlook ? `Seat heat: ${heat.label}` : phaseLabel(run.phase)}
            >
              <span class="hs-heat-pips" aria-hidden="true">
                {#each heat.pipColors as pipColor, idx (pipColor)}
                  <span
                    class="hs-heat-pip"
                    style={idx < heat.level
                      ? `background:${pipColor};opacity:1;box-shadow:0 0 6px ${pipColor};`
                      : `background:${pipColor};opacity:0.2;`}
                  ></span>
                {/each}
              </span>
              <span
                >{outlook || run.status === 'continued' ? heat.label : phaseLabel(run.phase)}</span
              >
            </span>
          </div>
          <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span class="hs-hub-chip">
              <strong
                class="hs-num text-[0.95rem] leading-none font-extrabold text-[var(--hs-ink)]"
              >
                {record.wins}–{record.losses}
              </strong>
              <span class="font-mono text-[0.625rem] text-[var(--hs-muted)] uppercase">W–L</span>
            </span>
            <span class="hs-hub-chip">
              <strong class="hs-mono-num text-[0.7rem] leading-none font-bold text-[var(--hs-ink)]">
                Yr {seasonIndexOf(run)}/{run.header.clockYears}
              </strong>
              <span class="font-mono text-[0.625rem] text-[var(--hs-muted)]">
                {run.seasonKey}
              </span>
            </span>
            {#if run.phase === 'regular-season'}
              <span class="hs-hub-chip">
                <strong
                  class="hs-mono-num text-[0.7rem] leading-none font-bold text-[var(--hs-ink)]"
                >
                  G{pacing.gamesPlayed}/{pacing.totalGames}
                </strong>
              </span>
            {/if}
            <span class={['hs-hub-chip', deadline.lastChance && 'hs-hub-chip-urgent']}>
              <span class="font-mono text-[0.625rem] text-[var(--hs-muted)] uppercase">
                {deadline.lastChance ? 'Deadline' : deadline.label}
              </span>
              <strong
                class={[
                  'hs-mono-num text-[0.7rem] leading-none font-bold',
                  deadline.urgent ? 'text-[#fcd34d]' : 'text-[var(--hs-ink)]',
                ]}
              >
                {deadline.value}
              </strong>
            </span>
            {#if titles > 0}
              <Badge tone="neutral" class="hs-gold-seal shrink-0">
                {titles} title{titles === 1 ? '' : 's'}
              </Badge>
            {/if}
          </div>
        </div>
      </div>

      <div
        class="flex w-full min-w-0 flex-wrap items-center gap-1.5 sm:w-auto sm:shrink-0 sm:justify-end"
      >
        <span
          class="hidden items-center gap-1 font-mono text-[0.6875rem] text-[var(--hs-muted)] sm:inline-flex"
        >
          {#if controller.saveStatus === 'saving'}
            <LoaderCircle size={12} class="animate-spin" aria-hidden="true" /> Saving
          {:else if controller.saveStatus === 'saved'}
            <CheckCircle2 size={12} class="text-[var(--hs-good)]" aria-hidden="true" /> Saved
          {:else if controller.saveStatus === 'error'}
            <TriangleAlert size={12} class="text-[var(--hs-bad)]" aria-hidden="true" /> Save error
          {/if}
        </span>

        <Button size="sm" tone="secondary" onclick={() => controller.setWireOpen(true)}>
          <Newspaper size={14} aria-hidden="true" />
          <span>Wire</span>
          {#if wireBadgeCount > 0}
            <span class="font-mono text-[0.6875rem] opacity-80">{wireBadgeCount}</span>
          {/if}
        </Button>

        {#if run.frozenOutcome !== null}
          <Button size="sm" tone="ghost" onclick={() => controller.openFrozenReport()}>
            Report
          </Button>
        {/if}

        <Button
          size="sm"
          tone="ghost"
          aria-label="Back to Pressure Wall"
          onclick={() => controller.backToShelf()}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span class="hidden sm:inline">Wall</span>
        </Button>

        <Button
          size="sm"
          tone="primary"
          class="ml-auto sm:ml-0"
          loading={controller.busy}
          onclick={() => primaryAction.run()}
        >
          {controller.busy && controller.busyLabel ? controller.busyLabel : primaryAction.label}
        </Button>
      </div>
    </div>

    <div
      class="flex min-w-0 items-center justify-between gap-2 border-t border-[var(--hs-line-soft)] pt-1.5 sm:pt-2"
    >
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
      <div class="hidden shrink-0 xl:block">
        <StepIndicator {steps} variant="chips" ariaLabel="Season phase" />
      </div>
    </div>
  </div>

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
        'flex items-center justify-between gap-3 rounded-[0.35rem] border px-3 py-2 text-xs',
        controller.notice.tone === 'negative'
          ? 'border-[rgb(239_68_68/0.45)] bg-[rgb(239_68_68/0.1)] text-[#fca5a5]'
          : 'border-[var(--hs-line)] bg-[rgb(255_255_255/0.04)] text-[var(--hs-ink)]',
      ]}
    >
      <span>{controller.notice.text}</span>
      <button
        type="button"
        class="cursor-pointer font-mono text-[0.6875rem] text-[var(--hs-muted)] uppercase hover:text-[var(--hs-ink)]"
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

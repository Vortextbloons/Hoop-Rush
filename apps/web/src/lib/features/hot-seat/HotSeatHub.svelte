<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import { tick } from 'svelte';
  import { RefreshCw } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatAutomationSettingsDialog from './HotSeatAutomationSettingsDialog.svelte';
  import HotSeatDraftPickTheater from './HotSeatDraftPickTheater.svelte';
  import HotSeatFrontOffice from './HotSeatFrontOffice.svelte';
  import HotSeatHistory from './HotSeatHistory.svelte';
  import HotSeatLeague from './HotSeatLeague.svelte';
  import HotSeatLiveOfferAlert from './HotSeatLiveOfferAlert.svelte';
  import HotSeatOverview from './HotSeatOverview.svelte';
  import HotSeatShellHeader from './HotSeatShellHeader.svelte';
  import HotSeatTeam from './HotSeatTeam.svelte';
  import HotSeatWireDrawer from './HotSeatWireDrawer.svelte';
  import HistoricalResult from '../mynba/HistoricalResult.svelte';
  import type { HistorySection, LeagueSection } from './hot-seat-league.js';
  import { useHotSeatController } from './hot-seat-context.js';
  import { revealTabPanel } from './hot-seat-motion.js';
  import {
    brandOfRun,
    canOpenFrozenReport,
    historySectionDeepLink,
    leagueSectionDeepLink,
    shellTabForControllerTab,
    themeVarsForRun,
    userTeamOf,
    variantOfRun,
  } from './hot-seat-presentation.js';
  import { primaryActionFor } from './hot-seat-primary-action.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  const variant = $derived(variantOfRun(run));
  const brand = $derived(brandOfRun(run));
  const shellTab = $derived(shellTabForControllerTab(controller.activeTab));
  // Historical outcome freezes at the Finals (phase lottery-and-draft) and
  // stays available during continued play; use the same frozen-report gate as
  // the report shell so the History tab exposes the archive/result view.
  const historicalResultOpen = $derived(variant === 'historical' && canOpenFrozenReport(run));
  const userTeam = $derived(userTeamOf(run));

  let lastTab = shellTab;
  $effect(() => {
    const tab = shellTab;
    if (tab === lastTab) return;
    lastTab = tab;
    void tick().then(() => revealTabPanel(`hs-hub-panel-${tab}`));
  });

  // League/History section deep-links: the legacy controller tabs 'around'
  // and 'awards' open the matching section inside the single League/History
  // tabs; every other entry leaves section choice to those components'
  // defaults. Internal section clicks flow back through onSectionChange.
  let leagueSection = $state<LeagueSection | null>(null);
  let historySection = $state<HistorySection | null>(null);
  let lastShellTab = shellTab;
  $effect(() => {
    const tab = shellTab;
    const ctrlTab = controller.activeTab;
    if (tab !== lastShellTab) {
      lastShellTab = tab;
      if (tab === 'league') {
        leagueSection = leagueSectionDeepLink(ctrlTab);
        // Entering via the 'around' alias skips the controller's standings
        // load, and the News badge reads wireFeed — warm both (cached by
        // revision, fire-and-forget).
        void controller.ensureStandings();
        void controller.ensureWire();
      }
      if (tab === 'history') historySection = historySectionDeepLink(ctrlTab);
      return;
    }
    const leagueLink = leagueSectionDeepLink(ctrlTab);
    if (leagueLink !== null) leagueSection = leagueLink;
    const historyLink = historySectionDeepLink(ctrlTab);
    if (historyLink !== null) historySection = historyLink;
  });

  $effect(() => {
    if (leagueSection === 'news') void controller.ensureWire();
  });

  const primaryAction = $derived(primaryActionFor(controller, run));
</script>

<div
  class="hs-hub hs-grid-safe grid w-full min-w-0 max-w-full gap-3 sm:gap-3.5 lg:gap-5"
  data-scenario={run.header.scenarioId ?? variant}
  data-variant={variant}
  style={themeVarsForRun(run)}
>
  <HotSeatShellHeader {run} {primaryAction} />

  {#if controller.error !== null}
    <Alert tone="danger" title={`${brand.shortLabel} action failed`}>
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
        'hs-hub-notice flex items-center justify-between gap-3 rounded-[0.3rem] border px-3 py-2 text-[0.78rem] leading-snug',
        controller.notice.tone === 'negative'
          ? 'border-[rgb(239_77_77/0.45)] bg-[rgb(239_77_77/0.1)] text-[#fca5a5]'
          : 'border-[var(--hs-line)] bg-[var(--hs-surface-1)] text-[var(--hs-ink)]',
      ]}
    >
      <span class="min-w-0">{controller.notice.text}</span>
      <button
        type="button"
        class="shrink-0 cursor-pointer rounded-[0.2rem] px-2 py-0.5 text-[0.72rem] font-semibold text-[var(--hs-muted)] hover:bg-white/[0.06] hover:text-[var(--hs-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hs-select)]"
        onclick={() => controller.clearNotice()}
      >
        Dismiss
      </button>
    </div>
  {/if}

  <HotSeatLiveOfferAlert {run} />

  <div
    id={`hs-hub-panel-${shellTab}`}
    role="tabpanel"
    aria-labelledby={`hs-hub-tab-${shellTab}`}
    class="hs-tab-panel min-w-0"
  >
    {#key shellTab}
      <div class="hs-enter min-w-0">
        {#if shellTab === 'home'}
          <HotSeatOverview {run} />
        {:else if shellTab === 'team'}
          <HotSeatTeam {run} />
        {:else if shellTab === 'office'}
          <HotSeatFrontOffice {run} />
        {:else if shellTab === 'league'}
          <HotSeatLeague
            {run}
            section={leagueSection}
            onSectionChange={(next) => (leagueSection = next)}
          />
        {:else if historicalResultOpen}
          <div class="grid min-w-0 gap-4">
            <HistoricalResult
              state={run}
              continueBusy={controller.busy}
              onContinue={run.status === 'continued'
                ? undefined
                : () =>
                    void controller.dispatch(
                      { type: 'continue-hot-seat-run' },
                      { busyLabel: 'Continuing ungraded…' },
                    )}
              onBack={() =>
                run.status === 'continued' ? controller.openActiveRun() : controller.backToShelf()}
              onReplayScenario={(scenarioId) =>
                void controller.startMyNba(
                  { kind: 'historical', scenarioId },
                  `${userTeam.displayName} ${run.seasonKey} — Historical`,
                )}
            />
            <HotSeatHistory
              {run}
              section={historySection}
              onSectionChange={(next) => (historySection = next)}
            />
          </div>
        {:else}
          <HotSeatHistory
            {run}
            section={historySection}
            onSectionChange={(next) => (historySection = next)}
          />
        {/if}
      </div>
    {/key}
  </div>
</div>

<HotSeatWireDrawer />
<HotSeatDraftPickTheater {run} />
<HotSeatAutomationSettingsDialog
  {run}
  open={controller.settingsOpen}
  onOpenChange={(open) => controller.setSettingsOpen(open)}
/>

<style>
  /* The notice is dispatch feedback and fires on every button click, so it
     renders as a fixed toast instead of an in-flow banner — appearing or
     dismissing it never pushes the panel content around. The entrance
     keyframe carries the centering transform so the fill mode can't
     override it after the animation ends. */
  .hs-hub-notice {
    position: fixed;
    left: 50%;
    bottom: max(1rem, env(safe-area-inset-bottom, 0px));
    z-index: 70;
    width: min(34rem, calc(100vw - 2rem));
    max-height: 40dvh;
    overflow-y: auto;
    box-shadow: 0 18px 44px -16px rgb(0 0 0 / 0.85);
    animation: hs-hub-notice-in 260ms ease-out both;
  }
  @keyframes hs-hub-notice-in {
    from {
      opacity: 0;
      transform: translate(-50%, 8px);
    }
    to {
      opacity: 1;
      transform: translate(-50%, 0);
    }
  }
  @media (max-width: 640px) {
    .hs-hub-notice {
      /* Sit above the sticky offseason progress bar on narrow screens. */
      bottom: 5.75rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-hub-notice {
      animation: none;
    }
  }
</style>

<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import { tick } from 'svelte';
  import { RefreshCw } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatAroundLeague from './HotSeatAroundLeague.svelte';
  import HotSeatAwards from './HotSeatAwards.svelte';
  import HotSeatDraftPickTheater from './HotSeatDraftPickTheater.svelte';
  import HotSeatFrontOffice from './HotSeatFrontOffice.svelte';
  import HotSeatLeague from './HotSeatLeague.svelte';
  import HotSeatLegacy from './HotSeatLegacy.svelte';
  import HotSeatLiveOfferAlert from './HotSeatLiveOfferAlert.svelte';
  import HotSeatOverview from './HotSeatOverview.svelte';
  import HotSeatShellHeader from './HotSeatShellHeader.svelte';
  import HotSeatTeam from './HotSeatTeam.svelte';
  import HotSeatWireDrawer from './HotSeatWireDrawer.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import { revealTabPanel } from './hot-seat-motion.js';
  import { regularSeasonPacingOf, themeVarsForScenario } from './hot-seat-presentation.js';
  import { liveHotSeatIncomingOffers, offseasonPrimaryActionOf } from './hot-seat-trade.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId ?? 'okc-2012');
  const pacing = $derived(regularSeasonPacingOf(run));
  const liveOffers = $derived(liveHotSeatIncomingOffers(run));
  const showHeaderPrimary = $derived(controller.activeTab !== 'home' || run.phase === 'playoffs');

  let lastTab = controller.activeTab;
  $effect(() => {
    const tab = controller.activeTab;
    if (tab === lastTab) return;
    lastTab = tab;
    void tick().then(() => revealTabPanel(`hs-hub-panel-${tab}`));
  });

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
        const quick = controller.simPreference === 'quick';
        return {
          label:
            pacing.gamesLeftToSeasonEnd <= 1
              ? quick
                ? 'Quick finale'
                : 'Sim finale'
              : quick
                ? `Quick sim ${String(step)}`
                : step === 1
                  ? 'Play next game'
                  : `Sim ${String(step)}`,
          run: () => void controller.advanceRegularGames(step),
        };
      }
      case 'playoffs':
        return {
          label: 'Finish playoffs',
          run: () => void controller.finishPlayoffs(),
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
        if (controller.activeTab !== 'office' || controller.frontOfficeSection !== 'transition') {
          return {
            label: 'Open Draft',
            run: () => controller.openFrontOffice('transition'),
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
      case 'options-extensions-fa': {
        const action = offseasonPrimaryActionOf({
          offseasonCompleted: run.offseason?.completed === true,
          offseasonStarted: run.offseason !== null,
          liveOfferCount: liveOffers.length,
          inOffseasonView:
            controller.activeTab === 'office' && controller.frontOfficeSection === 'transition',
        });
        switch (action.kind) {
          case 'review-live-offers':
            return {
              label:
                action.count === 1
                  ? 'Review live offer'
                  : `Review ${String(action.count)} live offers`,
              run: () => controller.openTradeOffers(),
            };
          case 'continue-to-progression':
            return {
              label: 'Continue to progression',
              run: () =>
                void controller.dispatch(
                  { type: 'advance-hot-seat-offseason' },
                  { busyLabel: 'Opening progression…' },
                ),
            };
          case 'open-offseason':
            return {
              label: 'Open Offseason',
              run: () => controller.openFrontOffice('transition'),
            };
          case 'start-offseason':
            return {
              label: 'Start offseason',
              run: () =>
                void controller.dispatch(
                  { type: 'start-hot-seat-offseason' },
                  { busyLabel: 'Opening offseason…' },
                ),
            };
          case 'auto-complete':
            return {
              label: 'Auto-complete',
              run: () =>
                void controller.dispatch(
                  { type: 'advance-hot-seat-offseason' },
                  { busyLabel: 'Completing offseason…' },
                ),
            };
        }
      }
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
  class="hs-hub hs-grid-safe grid w-full min-w-0 max-w-full gap-3 sm:gap-3.5 lg:gap-5"
  data-scenario={scenarioId}
  style={themeVarsForScenario(scenarioId)}
>
  <HotSeatShellHeader {controller} {run} primaryAction={showHeaderPrimary ? primaryAction : null} />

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
        'hs-hub-notice hs-enter-fast flex items-center justify-between gap-3 rounded-[0.3rem] border px-3 py-2 text-[0.78rem] leading-snug',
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

  <HotSeatLiveOfferAlert {controller} {run} />

  <div
    id={`hs-hub-panel-${controller.activeTab}`}
    role="tabpanel"
    aria-labelledby={`hs-hub-tab-${controller.activeTab}`}
    class="hs-tab-panel min-w-0"
  >
    {#key controller.activeTab}
      <div class="hs-enter min-w-0">
        {#if controller.activeTab === 'home'}
          <HotSeatOverview {controller} {run} />
        {:else if controller.activeTab === 'team'}
          <HotSeatTeam {controller} {run} />
        {:else if controller.activeTab === 'office'}
          <HotSeatFrontOffice {controller} {run} />
        {:else if controller.activeTab === 'around'}
          <HotSeatAroundLeague {controller} {run} />
        {:else if controller.activeTab === 'league'}
          <HotSeatLeague {controller} {run} />
        {:else if controller.activeTab === 'awards'}
          <HotSeatAwards {run} />
        {:else}
          <HotSeatLegacy {controller} {run} />
        {/if}
      </div>
    {/key}
  </div>
</div>

<HotSeatWireDrawer {controller} />
<HotSeatDraftPickTheater {run} />

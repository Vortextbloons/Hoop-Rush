<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { Lock } from '@lucide/svelte';
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatTradeRoom from './HotSeatTradeRoom.svelte';
  import { liveHotSeatIncomingOffers, tradeMarketWindowOf, type HotSeatTradeRoomView } from './hot-seat-trade.js';
  import { deadlineStatusOf, themeVarsForRun } from './hot-seat-presentation.js';

  let {
    run,
    open,
    initialView = 'builder',
    onOpenChange,
  }: {
    run: HotSeatState;
    open: boolean;
    initialView?: HotSeatTradeRoomView;
    onOpenChange: (open: boolean) => void;
  } = $props();

  let tradeView = $state<HotSeatTradeRoomView>(initialView);
  let wasOpen = open;
  $effect(() => {
    if (open && !wasOpen) tradeView = initialView;
    wasOpen = open;
  });

  const deadline = $derived(deadlineStatusOf(run));
  const marketWindow = $derived(
    tradeMarketWindowOf({
      phase: run.phase,
      completedRegularSlots: run.season.completedRegularSlots,
      tradeDeadlineSlot: run.header.tradeDeadlineSlot,
    }),
  );
  const incomingOfferCount = $derived(liveHotSeatIncomingOffers(run).length);

  const tabOptions = $derived([
    { value: 'builder' as const, label: 'Builder', badge: null },
    { value: 'players' as const, label: 'Players', badge: null },
    { value: 'teams' as const, label: 'Teams', badge: null },
    { value: 'shop' as const, label: 'Shop', badge: null },
    {
      value: 'incoming' as const,
      label: 'Offers',
      badge: incomingOfferCount > 0 ? String(Math.min(incomingOfferCount, 99)) : null,
    },
  ] satisfies readonly {
    value: HotSeatTradeRoomView;
    label: string;
    badge: string | null;
  }[]);
</script>

<DialogShell
  {open}
  {onOpenChange}
  size="xl"
  layout="center"
  closeLabel="Close trade war room"
  interactOutsideBehavior="ignore"
  contentClass="hs-root hs-trade-dialog"
  overlayClass="hs-dialog-overlay hs-trade-dialog-overlay"
  headerClass="hs-trade-dialog-head"
>
  {#snippet header()}
    <div
      class="hs-trade-dialog-scope grid min-w-0"
      data-scenario={run.header.scenarioId}
      style={themeVarsForRun(run)}
    >
      <div class="flex flex-wrap items-center gap-2 pr-8">
        <Dialog.Title class="hs-heading m-0">Trade war room</Dialog.Title>
        <Dialog.Description class="sr-only">
          Build two-sided trades, browse players and teams, shop assets, and review incoming offers.
        </Dialog.Description>
        <div class="flex flex-wrap items-center gap-1.5">
          <Badge tone={deadline.open ? (deadline.urgent ? 'negative' : 'positive') : 'neutral'}>
            {#if !deadline.open}<Lock size={11} class="mr-1" aria-hidden="true" />{/if}
            {deadline.label}: {deadline.value}
          </Badge>
          <Badge tone={marketWindow.key === 'deadline-week' ? 'accent' : 'neutral'}>
            {marketWindow.label}
          </Badge>
        </div>
      </div>

      <div class="hs-trade-tabs-wrap">
        <Tabs
          label="Trade war room views"
          value={tradeView}
          options={tabOptions}
          onchange={(next) => (tradeView = next)}
          variant="underline"
          fullWidth
          idPrefix="hs-trade"
        />
      </div>
    </div>
  {/snippet}

  {#if open}
    <div
      class="hs-root hs-theme hs-trade-dialog-body"
      data-scenario={run.header.scenarioId}
      style={themeVarsForRun(run)}
    >
      <div
        id={`hs-trade-panel-${tradeView}`}
        role="tabpanel"
        aria-labelledby={`hs-trade-tab-${tradeView}`}
        class="hs-tab-panel min-w-0"
      >
        <HotSeatTradeRoom
          {run}
          view={tradeView}
          onViewChange={(next) => (tradeView = next)}
        />
      </div>
    </div>
  {/if}
</DialogShell>

<style>
  :global(.ui-dialog-center.hs-trade-dialog) {
    width: min(96rem, calc(100vw - 1.5rem)) !important;
    max-width: min(96rem, calc(100vw - 1.5rem)) !important;
    max-height: 93dvh;
    display: flex;
    flex-direction: column;
    padding: 0 !important;
    overflow: hidden;
    border-color: color-mix(
      in oklab,
      var(--hs-rim, #007ac1) 38%,
      rgb(243 241 235 / 0.18)
    ) !important;
    border-radius: 0.6rem;
    background: #090c11 !important;
    box-shadow:
      0 42px 110px -32px rgb(0 0 0 / 0.96),
      0 0 0 1px rgb(255 255 255 / 0.04);
  }

  :global(.ui-dialog-center.hs-trade-dialog[data-state='open']) {
    animation: hs-trade-pop-in 220ms var(--hs-ease-out, ease-out) both;
  }

  :global(.ui-dialog-center.hs-trade-dialog[data-state='closed']) {
    animation: hs-trade-pop-out 160ms ease-in both;
  }

  :global(.ui-dialog-center.hs-trade-dialog .hs-trade-dialog-head) {
    flex: none;
    align-items: stretch;
    margin: 0;
    padding: 0.85rem 1.15rem 0;
    border-bottom: 1px solid var(--hs-line);
    background:
      radial-gradient(
        46% 140% at 0% 0%,
        color-mix(in oklab, var(--hs-rim, #007ac1) 22%, transparent),
        transparent 72%
      ),
      #10141b;
  }

  :global(.hs-trade-dialog-scope) {
    gap: 0.6rem;
    min-width: 0;
  }

  :global(.hs-trade-dialog-head .ui-icon-btn) {
    flex: none;
    color: var(--hs-muted);
  }

  :global(.hs-trade-tabs-wrap) {
    width: 100%;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  :global(.hs-trade-tabs-wrap::-webkit-scrollbar) {
    display: none;
  }

  :global(.hs-trade-tabs-wrap .ui-tabs) {
    width: 100%;
    min-width: max-content;
    border-bottom: 0;
  }

  :global(.hs-trade-tabs-wrap .ui-tab[aria-selected='true']) {
    color: var(--hs-ink);
  }

  :global(.hs-trade-tabs-wrap .ui-tab[aria-selected='true']::after) {
    background: var(--hs-select);
    height: 3px;
  }

  :global(.hs-trade-tabs-wrap .ui-tab:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: -2px;
  }

  :global(.hs-trade-dialog-body) {
    flex: 1;
    min-height: 0;
    padding: 0.9rem 1.15rem 1.25rem;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  @keyframes hs-trade-pop-in {
    from {
      opacity: 0;
      transform: translate(-50%, -48%) scale(0.985);
    }
    to {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
  }

  @keyframes hs-trade-pop-out {
    from {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
    to {
      opacity: 0;
      transform: translate(-50%, -48%) scale(0.985);
    }
  }

  @media (max-width: 639px) {
    :global(.ui-dialog-center.hs-trade-dialog) {
      width: calc(100vw - 0.75rem) !important;
      max-width: calc(100vw - 0.75rem) !important;
      max-height: 95dvh;
      border-radius: 0.4rem;
    }

    :global(.ui-dialog-center.hs-trade-dialog .hs-trade-dialog-head) {
      padding: 0.7rem 0.85rem 0;
    }

    :global(.hs-trade-dialog-body) {
      padding: 0.75rem 0.65rem 1rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.ui-dialog-center.hs-trade-dialog[data-state='open']),
    :global(.ui-dialog-center.hs-trade-dialog[data-state='closed']) {
      animation: none;
    }
  }
</style>

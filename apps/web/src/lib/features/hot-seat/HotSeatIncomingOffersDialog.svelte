<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { ChevronLeft, ChevronRight, RefreshCw } from '@lucide/svelte';
  import type {
    HotSeatIncomingTradeOffer,
    HotSeatState,
    HotSeatTeam,
    TradeGmPersonality,
    TradeOffer,
  } from '@hoop-rush/data-contracts';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import HotSeatTradeOfferCard from './HotSeatTradeOfferCard.svelte';
  import { themeVarsForScenario } from './hot-seat-presentation.js';
  import type { TradeAssetLine } from './hot-seat-trade.js';

  type IncomingOfferView = {
    readonly offerId: string;
    readonly source: 'live' | 'market';
    readonly partner: HotSeatTeam | null;
    readonly sent: readonly TradeAssetLine[];
    readonly received: readonly TradeAssetLine[];
    readonly partnerPersonality: TradeGmPersonality;
    readonly best: boolean;
    readonly expiryLabel: string | null;
    readonly liveOffer: HotSeatIncomingTradeOffer | null;
    readonly marketOffer: TradeOffer | null;
  };

  let {
    run,
    open,
    onOpenChange,
    offers,
    busy,
    error,
    acceptDisabled,
    acceptTitle = null,
    cycleLocked = false,
    onAccept,
    onDecline,
    onEdit,
    onRefresh,
  }: {
    run: HotSeatState;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    offers: readonly IncomingOfferView[];
    busy: boolean;
    error: string | null;
    acceptDisabled: boolean;
    acceptTitle?: string | null;
    /** True while a confirm dialog sits on top — arrows must not cycle behind it. */
    cycleLocked?: boolean;
    onAccept: (view: IncomingOfferView) => void;
    onDecline: (view: IncomingOfferView) => void;
    onEdit: (view: IncomingOfferView) => void;
    onRefresh: () => void;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);

  let offerIndex = $state(0);
  let wasOpen = false;
  $effect(() => {
    if (open && !wasOpen) offerIndex = 0;
    wasOpen = open;
  });

  const currentIndex = $derived(offers.length === 0 ? 0 : Math.min(offerIndex, offers.length - 1));
  const currentView = $derived(offers[currentIndex] ?? null);
  const liveCount = $derived(offers.filter((view) => view.source === 'live').length);

  function step(delta: number): void {
    if (cycleLocked || offers.length < 2) return;
    offerIndex = Math.min(Math.max(currentIndex + delta, 0), offers.length - 1);
  }

  function close(): void {
    onOpenChange(false);
  }

  $effect(() => {
    if (!open || cycleLocked) return;
    function onKeydown(event: KeyboardEvent): void {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'ArrowRight') step(1);
      else if (event.key === 'ArrowLeft') step(-1);
    }
    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
  });

  const title = $derived(
    busy && offers.length === 0
      ? 'Checking the inbox'
      : offers.length > 0
        ? `${offers.length} incoming offer${offers.length === 1 ? '' : 's'}`
        : 'Incoming offers',
  );
</script>

<DialogShell
  {open}
  {onOpenChange}
  size="lg"
  layout="center"
  closeLabel="Close incoming offers"
  contentClass="hs-theme hs-dialog hs-incoming-dialog"
  overlayClass="hs-dialog-overlay"
  headerClass="hs-incoming-dialog-head"
>
  {#snippet header()}
    <div class="incoming-dialog-head">
      <div class="min-w-0">
        <p class="hs-kicker">Incoming offers</p>
        <Dialog.Title><span class="incoming-dialog-title">{title}</span></Dialog.Title>
        <Dialog.Description class="sr-only">
          Rival offers and market pitches. Cycle through them, accept one, decline live offers, or
          open one in the trade builder.
        </Dialog.Description>
      </div>
      {#if offers.length > 1}
        <Badge tone="accent">Best value first</Badge>
      {/if}
    </div>
  {/snippet}

  <div
    class="hs-incoming-dialog-scope"
    data-scenario={scenarioId}
    style={themeVarsForScenario(scenarioId)}
  >
    {#if busy && offers.length === 0}
      <div class="incoming-dialog-state">
        <LoadingState variant="skeleton" lines={4} title="Checking the inbox…" />
      </div>
    {:else if error !== null && offers.length === 0}
      <div class="incoming-dialog-state">
        <Alert tone="danger" title="Trade block failed">{error}</Alert>
        <div class="incoming-dialog-state-actions">
          <Button size="sm" tone="secondary" onclick={onRefresh}>Retry</Button>
          <Button size="sm" tone="ghost" onclick={close}>Close</Button>
        </div>
      </div>
    {:else if offers.length === 0}
      <div class="incoming-dialog-state">
        <EmptyState
          surface="none"
          title="Quiet inbox"
          message="No rival GMs are pitching right now. Simming games heats the market — offers land here with a clock on them. Use Shop or Builder to initiate talks."
        />
        <div class="incoming-dialog-state-actions">
          <Button size="sm" tone="secondary" onclick={onRefresh}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </Button>
          <Button size="sm" tone="ghost" onclick={close}>Close</Button>
        </div>
      </div>
    {:else if currentView !== null}
      {@const view = currentView}
      {#key view.offerId}
        <div class="incoming-deck-card hs-enter-fast">
          <HotSeatTradeOfferCard
            partner={view.partner}
            seasonKey={run.seasonKey}
            sent={view.sent}
            received={view.received}
            partnerPersonality={view.partnerPersonality}
            variant="incoming"
            best={view.best}
            expiryLabel={view.expiryLabel}
            {acceptDisabled}
            {acceptTitle}
            onEdit={() => onEdit(view)}
            onAccept={() => onAccept(view)}
            onDecline={view.source === 'live' ? () => onDecline(view) : undefined}
          />
        </div>
      {/key}

      {#if offers.length > 1}
        <div class="incoming-deck-controls">
          <IconButton
            label="Previous offer"
            disabled={currentIndex === 0 || cycleLocked}
            onclick={() => step(-1)}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </IconButton>
          <div class="incoming-deck-dots" aria-label="Incoming offers">
            {#each offers as dotView, dotIndex (dotView.offerId)}
              <button
                type="button"
                class="incoming-deck-dot"
                data-current={dotIndex === currentIndex ? 'true' : undefined}
                aria-current={dotIndex === currentIndex ? 'true' : undefined}
                aria-label={`Show offer ${dotIndex + 1} from ${dotView.partner?.displayName ?? 'rival front office'}`}
                disabled={cycleLocked}
                onclick={() => (offerIndex = dotIndex)}
              ></button>
            {/each}
          </div>
          <span class="incoming-deck-counter" aria-live="polite">
            Offer {currentIndex + 1} of {offers.length}{#if liveCount > 0}
              · {liveCount} live{/if}
          </span>
          <IconButton
            label="Next offer"
            disabled={currentIndex >= offers.length - 1 || cycleLocked}
            onclick={() => step(1)}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </IconButton>
        </div>
      {/if}
    {/if}
  </div>
</DialogShell>

<style>
  :global(.ui-dialog-center.hs-incoming-dialog) {
    width: min(44rem, calc(100vw - 2rem)) !important;
    max-width: min(44rem, calc(100vw - 2rem)) !important;
    max-height: 92dvh;
    padding: 1.05rem 1.15rem 1.2rem;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    border-color: color-mix(
      in oklab,
      var(--hs-rim, #007ac1) 38%,
      rgb(243 241 235 / 0.18)
    ) !important;
    border-radius: 0.6rem;
    background:
      radial-gradient(
        60% 40% at 0% 0%,
        color-mix(in oklab, var(--hs-rim, #007ac1) 16%, transparent),
        transparent 70%
      ),
      #0b0f16 !important;
    box-shadow:
      0 42px 110px -32px rgb(0 0 0 / 0.96),
      0 0 0 1px rgb(255 255 255 / 0.04);
  }

  :global(.ui-dialog-center.hs-incoming-dialog[data-state='open']) {
    animation: hs-incoming-pop-in 220ms var(--hs-ease-out, ease-out) both;
  }

  :global(.ui-dialog-center.hs-incoming-dialog[data-state='closed']) {
    animation: hs-incoming-pop-out 160ms ease-in both;
  }

  @keyframes hs-incoming-pop-in {
    from {
      opacity: 0;
      transform: translate(-50%, -48%) scale(0.985);
    }
    to {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
  }

  @keyframes hs-incoming-pop-out {
    from {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
    to {
      opacity: 0;
      transform: translate(-50%, -48%) scale(0.985);
    }
  }

  .incoming-dialog-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.45rem 0.9rem;
    min-width: 0;
    padding-right: 2.25rem;
  }

  .incoming-dialog-title {
    display: block;
    margin: 0.1rem 0 0;
    overflow: hidden;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.45rem, 3vw, 1.9rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.95;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-incoming-dialog-scope {
    min-width: 0;
    margin-top: 0.85rem;
  }

  .incoming-dialog-state {
    display: grid;
    gap: 0.75rem;
  }

  .incoming-dialog-state-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .incoming-deck-card {
    min-width: 0;
  }

  .incoming-deck-controls {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    margin-top: 0.8rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
  }

  .incoming-deck-dots {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .incoming-deck-dot {
    flex: none;
    width: 0.55rem;
    height: 0.55rem;
    padding: 0;
    border: 1px solid rgb(255 218 70 / 0.45);
    border-radius: 999px;
    background: transparent;
    cursor: pointer;
  }

  .incoming-deck-dot:hover:not(:disabled) {
    background: rgb(255 218 70 / 0.45);
  }

  .incoming-deck-dot[data-current='true'] {
    background: var(--trade-gold, #ffda46);
    box-shadow: 0 0 10px -2px rgb(255 218 70 / 0.8);
  }

  .incoming-deck-dot:focus-visible {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  .incoming-deck-dot:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .incoming-deck-counter {
    flex: none;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.74rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  @media (max-width: 639px) {
    :global(.ui-dialog-center.hs-incoming-dialog) {
      width: calc(100vw - 1rem) !important;
      max-width: calc(100vw - 1rem) !important;
      max-height: 94dvh;
      padding: 0.85rem 0.8rem 1rem;
      border-radius: 0.45rem;
    }

    .incoming-dialog-title {
      white-space: normal;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.ui-dialog-center.hs-incoming-dialog[data-state='open']),
    :global(.ui-dialog-center.hs-incoming-dialog[data-state='closed']) {
      animation: none;
    }
  }
</style>

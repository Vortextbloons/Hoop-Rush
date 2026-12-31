<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { ChevronLeft, ChevronRight, RotateCcw } from '@lucide/svelte';
  import type {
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

  type ShopOfferView = {
    readonly offer: TradeOffer;
    readonly partner: HotSeatTeam | null;
    readonly sent: readonly TradeAssetLine[];
    readonly received: readonly TradeAssetLine[];
    readonly partnerPersonality: TradeGmPersonality;
    readonly best: boolean;
  };

  let {
    run,
    open,
    onOpenChange,
    targetLabel,
    deckKey,
    busy,
    error,
    offers,
    acceptDisabled,
    acceptTitle = null,
    cycleLocked = false,
    onAccept,
    onEdit,
    onRetry,
  }: {
    run: HotSeatState;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Display name of the shopped player or draft asset. */
    targetLabel: string;
    /** Changes when a fresh market response lands; resets the deck. */
    deckKey: string;
    busy: boolean;
    error: string | null;
    offers: readonly ShopOfferView[];
    acceptDisabled: boolean;
    acceptTitle?: string | null;
    /** True while a confirm dialog sits on top — arrows must not cycle behind it. */
    cycleLocked?: boolean;
    onAccept: (offer: TradeOffer) => void;
    onEdit: (offer: TradeOffer) => void;
    onRetry: () => void;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);

  let passedOfferIds = $state<string[]>([]);
  let offerIndex = $state(0);
  let lastDeckKey = '';

  $effect(() => {
    if (deckKey === lastDeckKey) return;
    lastDeckKey = deckKey;
    passedOfferIds = [];
    offerIndex = 0;
  });

  const visibleOffers = $derived(
    offers.filter((view) => !passedOfferIds.includes(view.offer.offerId)),
  );
  const currentIndex = $derived(
    visibleOffers.length === 0 ? 0 : Math.min(offerIndex, visibleOffers.length - 1),
  );
  const currentView = $derived(visibleOffers[currentIndex] ?? null);
  const passedCount = $derived(offers.length - visibleOffers.length);

  function step(delta: number): void {
    if (cycleLocked || visibleOffers.length < 2) return;
    offerIndex = Math.min(Math.max(currentIndex + delta, 0), visibleOffers.length - 1);
  }

  function passOffer(offerId: string): void {
    passedOfferIds = [...passedOfferIds, offerId];
  }

  function bringBackOffers(): void {
    passedOfferIds = [];
    offerIndex = 0;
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
    busy
      ? `Shopping ${targetLabel}`
      : offers.length > 0
        ? `${offers.length} offer${offers.length === 1 ? '' : 's'} for ${targetLabel}`
        : `Offers for ${targetLabel}`,
  );
</script>

<DialogShell
  {open}
  {onOpenChange}
  size="lg"
  layout="center"
  closeLabel="Close shop offers"
  contentClass="hs-theme hs-dialog hs-shop-dialog"
  overlayClass="hs-dialog-overlay"
  headerClass="hs-shop-dialog-head"
>
  {#snippet header()}
    <div class="shop-dialog-head">
      <div class="min-w-0">
        <p class="hs-kicker">Shop offers</p>
        <Dialog.Title><span class="shop-dialog-title">{title}</span></Dialog.Title>
        <Dialog.Description class="sr-only">
          Rival offers for {targetLabel}. Cycle through them, accept one, decline the rest, or open
          one in the trade builder.
        </Dialog.Description>
      </div>
      {#if !busy && offers.length > 1}
        <Badge tone="accent">Best value first</Badge>
      {/if}
    </div>
  {/snippet}

  <div
    class="hs-shop-dialog-scope"
    data-scenario={scenarioId}
    style={themeVarsForScenario(scenarioId)}
  >
    {#if busy}
      <div class="shop-dialog-state">
        <p class="shop-dialog-state-copy">
          Calling rival front offices for <strong>{targetLabel}</strong>…
        </p>
        <LoadingState variant="skeleton" lines={4} title="Calling rival front offices…" />
      </div>
    {:else if error !== null}
      <div class="shop-dialog-state">
        <Alert tone="danger" title="Shop search failed">{error}</Alert>
        <div class="shop-dialog-state-actions">
          <Button size="sm" tone="secondary" onclick={onRetry}>Try again</Button>
          <Button size="sm" tone="ghost" onclick={close}>Close</Button>
        </div>
      </div>
    {:else if offers.length === 0}
      <div class="shop-dialog-state">
        <EmptyState
          surface="none"
          title={`No takers for ${targetLabel}`}
          message="Rivals wouldn't meet legality and value rules for this solo piece. Try pairing it with a pick or player in the Builder."
        />
        <div class="shop-dialog-state-actions">
          <Button size="sm" tone="secondary" onclick={close}>Close</Button>
        </div>
      </div>
    {:else if currentView === null}
      <div class="shop-dialog-state">
        <EmptyState
          surface="none"
          title="You passed on every offer"
          message={`No live offers for ${targetLabel} remain. Bring the declined packages back, or close and try a different piece.`}
        />
        <div class="shop-dialog-state-actions">
          <Button size="sm" tone="secondary" onclick={bringBackOffers}>
            <RotateCcw size={14} aria-hidden="true" /> Bring back offers
          </Button>
          <Button size="sm" tone="ghost" onclick={close}>Close</Button>
        </div>
      </div>
    {:else}
      {@const view = currentView}
      {#key view.offer.offerId}
        <div class="shop-deck-card hs-enter-fast">
          <HotSeatTradeOfferCard
            partner={view.partner}
            seasonKey={run.seasonKey}
            sent={view.sent}
            received={view.received}
            partnerPersonality={view.partnerPersonality}
            variant="shop"
            best={view.best}
            {acceptDisabled}
            {acceptTitle}
            onEdit={() => onEdit(view.offer)}
            onAccept={() => onAccept(view.offer)}
            onDecline={() => passOffer(view.offer.offerId)}
          />
        </div>
      {/key}

      {#if visibleOffers.length > 1}
        <div class="shop-deck-controls">
          <IconButton
            label="Previous offer"
            disabled={currentIndex === 0 || cycleLocked}
            onclick={() => step(-1)}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </IconButton>
          <div class="shop-deck-dots" aria-label="Shop offers">
            {#each visibleOffers as dotView, dotIndex (dotView.offer.offerId)}
              <button
                type="button"
                class="shop-deck-dot"
                data-current={dotIndex === currentIndex ? 'true' : undefined}
                aria-current={dotIndex === currentIndex ? 'true' : undefined}
                aria-label={`Show offer ${dotIndex + 1} from ${dotView.partner?.displayName ?? 'rival front office'}`}
                disabled={cycleLocked}
                onclick={() => (offerIndex = dotIndex)}
              ></button>
            {/each}
          </div>
          <span class="shop-deck-counter" aria-live="polite">
            Offer {currentIndex + 1} of {visibleOffers.length}{#if passedCount > 0}
              · {passedCount} passed{/if}
          </span>
          <IconButton
            label="Next offer"
            disabled={currentIndex >= visibleOffers.length - 1 || cycleLocked}
            onclick={() => step(1)}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </IconButton>
        </div>
      {:else if passedCount > 0}
        <p class="shop-deck-passed-note">
          {passedCount} offer{passedCount === 1 ? '' : 's'} passed
          <button type="button" class="shop-deck-undo" onclick={bringBackOffers}>
            Bring back
          </button>
        </p>
      {/if}
    {/if}
  </div>
</DialogShell>

<style>
  :global(.ui-dialog-center.hs-shop-dialog) {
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

  :global(.ui-dialog-center.hs-shop-dialog[data-state='open']) {
    animation: hs-shop-pop-in 220ms var(--hs-ease-out, ease-out) both;
  }

  :global(.ui-dialog-center.hs-shop-dialog[data-state='closed']) {
    animation: hs-shop-pop-out 160ms ease-in both;
  }

  @keyframes hs-shop-pop-in {
    from {
      opacity: 0;
      transform: translate(-50%, -48%) scale(0.985);
    }
    to {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
  }

  @keyframes hs-shop-pop-out {
    from {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
    to {
      opacity: 0;
      transform: translate(-50%, -48%) scale(0.985);
    }
  }

  .shop-dialog-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.45rem 0.9rem;
    min-width: 0;
    padding-right: 2.25rem;
  }

  .shop-dialog-title {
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

  .hs-shop-dialog-scope {
    min-width: 0;
    margin-top: 0.85rem;
  }

  .shop-dialog-state {
    display: grid;
    gap: 0.75rem;
  }

  .shop-dialog-state-copy {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.88rem;
    line-height: 1.45;
  }

  .shop-dialog-state-copy strong {
    color: var(--hs-ink, #f3f1eb);
  }

  .shop-dialog-state-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .shop-deck-card {
    min-width: 0;
  }

  .shop-deck-controls {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    margin-top: 0.8rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
  }

  .shop-deck-dots {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .shop-deck-dot {
    flex: none;
    width: 0.55rem;
    height: 0.55rem;
    padding: 0;
    border: 1px solid rgb(255 218 70 / 0.45);
    border-radius: 999px;
    background: transparent;
    cursor: pointer;
  }

  .shop-deck-dot:hover:not(:disabled) {
    background: rgb(255 218 70 / 0.45);
  }

  .shop-deck-dot[data-current='true'] {
    background: var(--trade-gold, #ffda46);
    box-shadow: 0 0 10px -2px rgb(255 218 70 / 0.8);
  }

  .shop-deck-dot:focus-visible {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  .shop-deck-dot:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .shop-deck-counter {
    flex: none;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.74rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .shop-deck-passed-note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    margin: 0.7rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.76rem;
  }

  .shop-deck-undo {
    padding: 0;
    border: 0;
    background: none;
    color: #ffec9e;
    font: inherit;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .shop-deck-undo:hover {
    color: var(--trade-gold, #ffda46);
  }

  @media (max-width: 639px) {
    :global(.ui-dialog-center.hs-shop-dialog) {
      width: calc(100vw - 1rem) !important;
      max-width: calc(100vw - 1rem) !important;
      max-height: 94dvh;
      padding: 0.85rem 0.8rem 1rem;
      border-radius: 0.45rem;
    }

    .shop-dialog-title {
      white-space: normal;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.ui-dialog-center.hs-shop-dialog[data-state='open']),
    :global(.ui-dialog-center.hs-shop-dialog[data-state='closed']) {
      animation: none;
    }
  }
</style>

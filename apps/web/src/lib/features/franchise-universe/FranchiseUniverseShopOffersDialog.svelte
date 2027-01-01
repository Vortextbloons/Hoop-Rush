<script lang="ts">
  import { RotateCcw } from '@lucide/svelte';
  import type { UniverseState, FranchiseUniverseTeam, TradeGmPersonality, TradeOffer } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import FranchiseUniverseOfferDeckDialog from './FranchiseUniverseOfferDeckDialog.svelte';
  import FranchiseUniversePlayerProfileDialog from './FranchiseUniversePlayerProfileDialog.svelte';
  import FranchiseUniverseTradeOfferCard from './FranchiseUniverseTradeOfferCard.svelte';
  import type { TradeAssetLine } from './universe-trade-pieces.ts';
  import type { TradeCapLineDisplay } from './universe-trade-verdict.ts';

  type ShopOfferView = {
    readonly offer: TradeOffer;
    readonly partner: FranchiseUniverseTeam | null;
    readonly sent: readonly TradeAssetLine[];
    readonly received: readonly TradeAssetLine[];
    readonly capLines: readonly TradeCapLineDisplay[];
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
    run: UniverseState;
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

  // Clicking a player in an offer opens their profile on top of this deck.
  let profilePlayerId = $state<string | null>(null);
  const profilePlayer = $derived(
    profilePlayerId === null ? null : (run.players.find((player) => player.playerId === profilePlayerId) ?? null),
  );

  let passedOfferIds = $state<string[]>([]);
  let bringBackNonce = $state(0);
  let lastDeckKey = '';
  $effect(() => {
    if (deckKey === lastDeckKey) return;
    lastDeckKey = deckKey;
    passedOfferIds = [];
  });

  const visibleOffers = $derived(offers.filter((view) => !passedOfferIds.includes(view.offer.offerId)));
  const passedCount = $derived(offers.length - visibleOffers.length);
  const viewState = $derived<'loading' | 'error' | 'empty' | 'ready'>(
    busy ? 'loading' : error !== null ? 'error' : visibleOffers.length === 0 ? 'empty' : 'ready',
  );
  const title = $derived(
    busy
      ? `Shopping ${targetLabel}`
      : offers.length > 0
        ? `${offers.length} offer${offers.length === 1 ? '' : 's'} for ${targetLabel}`
        : `Offers for ${targetLabel}`,
  );

  function passOffer(offerId: string): void {
    passedOfferIds = [...passedOfferIds, offerId];
  }

  function bringBackOffers(): void {
    passedOfferIds = [];
    bringBackNonce += 1;
  }

  function close(): void {
    onOpenChange(false);
  }
</script>

<FranchiseUniverseOfferDeckDialog
  {open}
  {onOpenChange}
  {scenarioId}
  closeLabel="Close shop offers"
  kicker="Shop offers"
  {title}
  description={`Rival offers for ${targetLabel}. Cycle through them, accept one, decline the rest, or open one in the trade builder.`}
  showBadge={!busy && offers.length > 1}
  {viewState}
  items={visibleOffers}
  itemKey={(view) => view.offer.offerId}
  partnerLabel={(view) => view.partner?.displayName ?? 'rival front office'}
  dotsLabel="Shop offers"
  counterNote={passedCount > 0 ? ` · ${passedCount} passed` : null}
  {cycleLocked}
  resetKey={`${deckKey}:${bringBackNonce}`}
>
  {#snippet loading()}
    <div class="hs-offer-state">
      <p class="hs-offer-state-copy">
        Calling rival front offices for <strong>{targetLabel}</strong>…
      </p>
      <LoadingState variant="skeleton" lines={4} title="Calling rival front offices…" />
    </div>
  {/snippet}

  {#snippet error()}
    <div class="hs-offer-state">
      <Alert tone="danger" title="Shop search failed">{error}</Alert>
      <div class="hs-offer-state-actions">
        <Button size="sm" tone="secondary" onclick={onRetry}>Try again</Button>
        <Button size="sm" tone="ghost" onclick={close}>Close</Button>
      </div>
    </div>
  {/snippet}

  {#snippet empty()}
    {#if offers.length === 0}
      <div class="hs-offer-state">
        <EmptyState
          surface="none"
          title={`No takers for ${targetLabel}`}
          message="Rivals wouldn't meet legality and value rules for this solo piece. Try pairing it with a pick or player in the Builder."
        />
        <div class="hs-offer-state-actions">
          <Button size="sm" tone="secondary" onclick={close}>Close</Button>
        </div>
      </div>
    {:else}
      <div class="hs-offer-state">
        <EmptyState
          surface="none"
          title="You passed on every offer"
          message={`No live offers for ${targetLabel} remain. Bring the declined packages back, or close and try a different piece.`}
        />
        <div class="hs-offer-state-actions">
          <Button size="sm" tone="secondary" onclick={bringBackOffers}>
            <RotateCcw size={14} aria-hidden="true" /> Bring back offers
          </Button>
          <Button size="sm" tone="ghost" onclick={close}>Close</Button>
        </div>
      </div>
    {/if}
  {/snippet}

  {#snippet card(view)}
    <FranchiseUniverseTradeOfferCard
      partner={view.partner}
      seasonKey={run.seasonKey}
      sent={view.sent}
      received={view.received}
      capLines={view.capLines}
      {scenarioId}
      partnerPersonality={view.partnerPersonality}
      variant="shop"
      best={view.best}
      {acceptDisabled}
      {acceptTitle}
      onEdit={() => onEdit(view.offer)}
      onAccept={() => onAccept(view.offer)}
      onDecline={() => passOffer(view.offer.offerId)}
      onViewPlayer={(playerId) => (profilePlayerId = playerId)}
    />
  {/snippet}

  {#snippet after()}
    {#if visibleOffers.length <= 1 && passedCount > 0}
      <p class="hs-offer-passed-note">
        {passedCount} offer{passedCount === 1 ? '' : 's'} passed
        <Button variant="surface" class="hs-offer-undo" onclick={bringBackOffers}>Bring back</Button>
      </p>
    {/if}
  {/snippet}
</FranchiseUniverseOfferDeckDialog>

<FranchiseUniversePlayerProfileDialog {run} player={profilePlayer} zLayer="top" onClose={() => (profilePlayerId = null)} />

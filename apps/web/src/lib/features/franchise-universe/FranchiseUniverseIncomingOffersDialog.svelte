<script lang="ts">
  import { RefreshCw } from '@lucide/svelte';
  import type {
    UniverseIncomingTradeOffer,
    UniverseState,
    FranchiseUniverseTeam,
    TradeGmPersonality,
    TradeOffer,
  } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import FranchiseUniverseOfferDeckDialog from './FranchiseUniverseOfferDeckDialog.svelte';
  import FranchiseUniversePlayerProfileDialog from './FranchiseUniversePlayerProfileDialog.svelte';
  import FranchiseUniverseTradeOfferCard from './FranchiseUniverseTradeOfferCard.svelte';
  import type { TradeAssetLine } from './universe-trade-pieces.ts';
  import type { TradeCapLineDisplay } from './universe-trade-verdict.ts';

  type IncomingOfferView = {
    readonly offerId: string;
    readonly source: 'live' | 'market';
    readonly partner: FranchiseUniverseTeam | null;
    readonly sent: readonly TradeAssetLine[];
    readonly received: readonly TradeAssetLine[];
    readonly capLines: readonly TradeCapLineDisplay[];
    readonly partnerPersonality: TradeGmPersonality;
    readonly best: boolean;
    readonly expiryLabel: string | null;
    readonly liveOffer: UniverseIncomingTradeOffer | null;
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
    onDeclineAll = undefined,
    onEdit,
    onRefresh,
  }: {
    run: UniverseState;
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
    /** One-sweep decline of every live offer (single offers keep the card button). */
    onDeclineAll?: (() => void) | undefined;
    onEdit: (view: IncomingOfferView) => void;
    onRefresh: () => void;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);

  // Clicking a player in an offer opens their profile on top of this deck.
  let profilePlayerId = $state<string | null>(null);
  const profilePlayer = $derived(
    profilePlayerId === null ? null : (run.players.find((player) => player.playerId === profilePlayerId) ?? null),
  );
  const liveCount = $derived(offers.filter((view) => view.source === 'live').length);
  const viewState = $derived<'loading' | 'error' | 'empty' | 'ready'>(
    busy && offers.length === 0 ? 'loading' : error !== null && offers.length === 0 ? 'error' : offers.length === 0 ? 'empty' : 'ready',
  );
  const title = $derived(
    busy && offers.length === 0
      ? 'Checking the inbox'
      : offers.length > 0
        ? `${offers.length} incoming offer${offers.length === 1 ? '' : 's'}`
        : 'Incoming offers',
  );

  function close(): void {
    onOpenChange(false);
  }
</script>

<FranchiseUniverseOfferDeckDialog
  {open}
  {onOpenChange}
  {scenarioId}
  closeLabel="Close incoming offers"
  kicker="Incoming offers"
  {title}
  description="Rival offers and market pitches. Cycle through them, accept one, decline live offers, or open one in the trade builder. Closing this is fine too — unanswered offers lapse on their own."
  showBadge={offers.length > 1}
  {viewState}
  items={offers}
  itemKey={(view) => view.offerId}
  partnerLabel={(view) => view.partner?.displayName ?? 'rival front office'}
  dotsLabel="Incoming offers"
  counterNote={liveCount > 0 ? ` · ${liveCount} live` : null}
  {cycleLocked}
  resetKey={open}
>
  {#snippet loading()}
    <div class="hs-offer-state">
      <LoadingState variant="skeleton" lines={4} title="Checking the inbox…" />
    </div>
  {/snippet}

  {#snippet error()}
    <div class="hs-offer-state">
      <Alert tone="danger" title="Trade block failed">{error}</Alert>
      <div class="hs-offer-state-actions">
        <Button size="sm" tone="secondary" onclick={onRefresh}>Retry</Button>
        <Button size="sm" tone="ghost" onclick={close}>Close</Button>
      </div>
    </div>
  {/snippet}

  {#snippet empty()}
    <div class="hs-offer-state">
      <EmptyState
        surface="none"
        title="Quiet inbox"
        message="No rival GMs are pitching right now. Simming games heats the market — offers land here with a clock on them. Use Shop or Builder to initiate talks."
      />
      <div class="hs-offer-state-actions">
        <Button size="sm" tone="secondary" onclick={onRefresh}>
          <RefreshCw size={14} aria-hidden="true" /> Refresh
        </Button>
        <Button size="sm" tone="ghost" onclick={close}>Close</Button>
      </div>
    </div>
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
      variant="incoming"
      best={view.best}
      expiryLabel={view.expiryLabel}
      {acceptDisabled}
      {acceptTitle}
      onEdit={() => onEdit(view)}
      onAccept={() => onAccept(view)}
      onDecline={view.source === 'live' ? () => onDecline(view) : undefined}
      onViewPlayer={(playerId) => (profilePlayerId = playerId)}
    />
  {/snippet}

  {#snippet after()}
    {#if onDeclineAll !== undefined && liveCount > 1}
      <div class="incoming-decline-all">
        <Button size="sm" tone="ghost" disabled={acceptDisabled || cycleLocked} onclick={() => onDeclineAll?.()}>
          Decline all {String(liveCount)} live offers
        </Button>
        <span class="incoming-decline-all-note">Market pitches stay untouched.</span>
      </div>
    {/if}
  {/snippet}
</FranchiseUniverseOfferDeckDialog>

<FranchiseUniversePlayerProfileDialog {run} player={profilePlayer} zLayer="top" onClose={() => (profilePlayerId = null)} />

<style>
  .incoming-decline-all {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.6rem;
    margin-top: 0.65rem;
  }

  .incoming-decline-all-note {
    color: var(--hs-muted);
    font-size: 0.76rem;
  }
</style>

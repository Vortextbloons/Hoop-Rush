<script lang="ts">
  import type {
    FranchiseId,
    UniverseIncomingTradeOffer,
    UniverseState,
    PlayerId,
    TradeOffer,
    TradeProposal,
  } from '@hoop-rush/data-contracts';
  import FranchiseUniverseIncomingOffersDialog from './FranchiseUniverseIncomingOffersDialog.svelte';
  import FranchiseUniverseShopOffersDialog from './FranchiseUniverseShopOffersDialog.svelte';
  import FranchiseUniverseTradeConfirmDialog from './FranchiseUniverseTradeConfirmDialog.svelte';
  import { useUniverseController } from './universe-context.js';
  import { assetShortLabel } from './universe-presentation.js';
  import { ownerAbbrOf } from './universe-presentation-teams.ts';
  import { tradeProposalLines } from './universe-trade.js';
  import { buildUniverseTradeRoomModel } from './universe-trade-room-model.js';

  /**
   * Hub-level trade offer decks. Clicking Shop on a roster player/pick or
   * "Review live offers" anywhere outside the Trade Room opens these
   * popups in place over the current screen — no navigation, and nothing
   * trades until an offer is accepted here (and confirmed). The only
   * exit into the Trade Room is an explicit "edit in builder".
   */
  let {
    run,
  }: {
    run: UniverseState;
  } = $props();

  const controller = useUniverseController();

  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const playerById = $derived(
    new Map<PlayerId, UniverseState['players'][number]>(
      run.players.map((player) => [player.playerId as PlayerId, player]),
    ),
  );
  const assetById = $derived(new Map(run.draftAssets.map((asset) => [asset.pickId, asset])));

  function abbrOf(id: string): string {
    return ownerAbbrOf(id, teamById.get(id as FranchiseId));
  }

  function nameOfPlayer(id: string): string {
    return playerById.get(id as PlayerId)?.displayName ?? id;
  }

  function labelOfAsset(id: string): string {
    const asset = assetById.get(id);
    if (asset === undefined) return id;
    return assetShortLabel(asset, abbrOf);
  }

  const {
    deadline,
    blockLoading,
    blockError,
    lockReason,
    incomingOfferViews,
    shopOfferViews,
    shopDeckKey,
    playerValueById,
    assetValueById,
    statLineByPlayerId,
  } = $derived(
    buildUniverseTradeRoomModel({
      run,
      capSummary: controller.capSummary,
      tradeBlock: controller.tradeBlock,
      queryLoading: controller.queryLoading,
      queryErrors: controller.queryErrors,
      busy: controller.busy,
      partnerId: '',
      sendPlayerIds: [],
      sendAssetIds: [],
      recvPlayerIds: [],
      recvAssetIds: [],
      thirdId: '',
      thirdEnabled: false,
      thirdPlayerIds: [],
      thirdAssetIds: [],
      shopKind: 'player',
      shopTargetId: '',
      shopOffers: controller.shopOffers,
      shopOffersRevision: controller.shopOffersRevision,
      shoppedLabel: controller.shoppedLabel,
      evaluation: null,
      evalKey: '',
      evalBusy: false,
      evalError: null,
    }),
  );

  // External Shop clicks (roster / assets) land here: open in place.
  $effect(() => {
    void controller.shopTargetRequest;
    const target = controller.consumePendingShopTarget();
    if (target !== null) void controller.openShopOffersFor(target);
  });

  $effect(() => {
    if (controller.incomingOffersOpen) void controller.ensureTradeBlock();
  });

  let pendingProposal = $state<{
    readonly proposal: TradeProposal | null;
    readonly partnerName: string;
    readonly summary: string;
    readonly confirmLabel?: string;
    readonly offerId?: string;
    readonly offerIds?: readonly string[];
    readonly action?: 'accept' | 'decline' | 'decline-all';
  } | null>(null);

  function requestExecuteOffer(offer: TradeOffer): void {
    const partner = teamById.get(offer.partnerTeamId);
    const userSide = offer.proposal.sides.find((side) => side.teamId === run.userTeamId);
    const otherSide = offer.proposal.sides.find((side) => side.teamId !== run.userTeamId);
    const sendList = [
      ...(userSide?.playerIds.map(nameOfPlayer) ?? []),
      ...(userSide?.assetIds.map(labelOfAsset) ?? []),
    ].join(', ');
    const recvList = [
      ...(otherSide?.playerIds.map(nameOfPlayer) ?? []),
      ...(otherSide?.assetIds.map(labelOfAsset) ?? []),
    ].join(', ');
    pendingProposal = {
      proposal: offer.proposal,
      partnerName: partner?.displayName ?? offer.partnerTeamId,
      summary: `You send: ${sendList || 'nothing'} · You receive: ${recvList || 'nothing'}`,
    };
  }

  function requestRespondOffer(
    offer: UniverseIncomingTradeOffer,
    action: 'accept' | 'decline',
  ): void {
    const lines = tradeProposalLines(
      offer.proposal,
      run.userTeamId,
      playerById,
      assetById,
      abbrOf,
      run.header.scenarioId,
    );
    const sendList = lines.sent.map((line) => line.label).join(', ');
    const recvList = lines.received.map((line) => line.label).join(', ');
    pendingProposal = {
      proposal: offer.proposal,
      partnerName: offer.partnerTeamName,
      summary:
        action === 'accept'
          ? `You send: ${sendList || 'nothing'} · You receive: ${recvList || 'nothing'}`
          : `Decline the package from ${offer.partnerTeamName}? They may call again when the market moves.`,
      confirmLabel: action === 'accept' ? 'Accept offer' : 'Decline offer',
      offerId: offer.offerId,
      action,
    };
  }

  type IncomingOfferActionView = {
    readonly source: 'live' | 'market';
    readonly liveOffer: UniverseIncomingTradeOffer | null;
    readonly marketOffer: TradeOffer | null;
  };

  function acceptIncomingOffer(view: IncomingOfferActionView): void {
    if (view.liveOffer !== null) {
      requestRespondOffer(view.liveOffer, 'accept');
    } else if (view.marketOffer !== null) {
      requestExecuteOffer(view.marketOffer);
    }
  }

  function declineIncomingOffer(view: IncomingOfferActionView): void {
    if (view.liveOffer !== null) requestRespondOffer(view.liveOffer, 'decline');
  }

  function requestDeclineAllOffers(): void {
    const liveOfferIds = incomingOfferViews
      .map((view) => view.liveOffer?.offerId)
      .filter((offerId): offerId is string => offerId !== undefined);
    if (liveOfferIds.length === 0) return;
    pendingProposal = {
      proposal: null,
      partnerName: `${String(liveOfferIds.length)} rival front offices`,
      summary: `Decline all ${String(liveOfferIds.length)} live offers? Market pitches stay in the deck, and rivals may call again when the market moves.`,
      confirmLabel: `Decline ${String(liveOfferIds.length)} offers`,
      offerIds: liveOfferIds,
      action: 'decline-all',
    };
  }

  function editIncomingOffer(view: IncomingOfferActionView): void {
    if (view.liveOffer !== null) {
      controller.openTradeProposal(view.liveOffer.proposal, view.liveOffer.offerId);
    } else if (view.marketOffer !== null) {
      controller.openTradeProposal(view.marketOffer.proposal);
    }
  }

  async function confirmExecute(): Promise<void> {
    const pending = pendingProposal;
    if (pending === null) return;
    pendingProposal = null;
    let ok: boolean;
    if (pending.action === 'decline-all') {
      const declined = await controller.declineAllLiveOffers(pending.offerIds ?? []);
      ok = declined > 0;
      if (ok) controller.setIncomingOffersOpen(false);
    } else if (pending.action === 'decline' && pending.offerId !== undefined) {
      ok = await controller.dispatch(
        { type: 'respond-hot-seat-incoming-offer', offerId: pending.offerId, action: 'decline' },
        { busyLabel: `Declining ${pending.partnerName}'s offer…` },
      );
    } else if (pending.action === 'accept' && pending.offerId !== undefined) {
      ok = await controller.dispatch(
        { type: 'respond-hot-seat-incoming-offer', offerId: pending.offerId, action: 'accept' },
        { busyLabel: `Accepting ${pending.partnerName}'s offer…` },
      );
    } else if (pending.proposal !== null) {
      ok = await controller.dispatch(
        { type: 'execute-hot-seat-trade', proposal: pending.proposal },
        { busyLabel: `Completing trade with ${pending.partnerName}…` },
      );
    } else {
      ok = false;
    }
    if (ok) {
      controller.shopOffers = null;
      controller.setShopDialogOpen(false);
      if (pending.action !== 'decline') controller.setIncomingOffersOpen(false);
    }
  }
</script>

<FranchiseUniverseShopOffersDialog
  {run}
  open={controller.shopDialogOpen}
  onOpenChange={(open) => controller.setShopDialogOpen(open)}
  targetLabel={controller.shoppedLabel}
  deckKey={shopDeckKey}
  busy={controller.shopBusy}
  error={controller.shopError}
  offers={shopOfferViews}
  acceptDisabled={!deadline.open || controller.busy}
  acceptTitle={lockReason}
  cycleLocked={pendingProposal !== null}
  onAccept={requestExecuteOffer}
  onEdit={(offer) => controller.openTradeProposal(offer.proposal)}
  onRetry={() => controller.retryShopOffers()}
/>

<FranchiseUniverseIncomingOffersDialog
  {run}
  open={controller.incomingOffersOpen}
  onOpenChange={(open) => controller.setIncomingOffersOpen(open)}
  offers={incomingOfferViews}
  busy={blockLoading}
  error={blockError}
  acceptDisabled={!deadline.open || controller.busy}
  acceptTitle={lockReason}
  cycleLocked={pendingProposal !== null}
  onAccept={acceptIncomingOffer}
  onDecline={declineIncomingOffer}
  onDeclineAll={() => requestDeclineAllOffers()}
  onEdit={editIncomingOffer}
  onRefresh={() => void controller.ensureTradeBlock(true)}
/>

<FranchiseUniverseTradeConfirmDialog
  {run}
  open={pendingProposal !== null}
  onOpenChange={(open) => {
    if (!open) pendingProposal = null;
  }}
  title={pendingProposal
    ? pendingProposal.action === 'decline-all'
      ? 'Decline all live offers?'
      : `Confirm trade with ${pendingProposal.partnerName}`
    : 'Confirm trade'}
  description={pendingProposal?.summary ?? ''}
  confirmLabel={pendingProposal?.confirmLabel ?? 'Execute trade'}
  cancelLabel="Cancel"
  busy={controller.busy}
  proposal={pendingProposal?.proposal ?? null}
  partnerEvaluation={null}
  blockers={[]}
  canExecute={true}
  {playerValueById}
  {assetValueById}
  {statLineByPlayerId}
  onConfirm={() => void confirmExecute()}
/>

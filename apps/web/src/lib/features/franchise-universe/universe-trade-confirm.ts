import type { TradeProposal } from '@hoop-rush/data-contracts';
import type { UniverseController } from './universe-controller.svelte.js';

export interface PendingTradeConfirmation {
  readonly proposal: TradeProposal | null;
  readonly partnerName: string;
  readonly summary: string;
  readonly confirmLabel?: string;
  readonly offerId?: string;
  readonly offerIds?: readonly string[];
  readonly action?: 'accept' | 'decline' | 'edit' | 'decline-all';
}

/** Dispatches the confirmed trade/offer action and closes the offer decks on success. */
export async function confirmPendingTrade(
  controller: UniverseController,
  pending: PendingTradeConfirmation,
): Promise<boolean> {
  let ok = false;
  if (pending.action === 'decline-all') {
    ok = (await controller.declineAllLiveOffers(pending.offerIds ?? [])) > 0;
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
  } else if (pending.action === 'edit' && pending.offerId !== undefined && pending.proposal !== null) {
    ok = await controller.dispatch(
      { type: 'edit-hot-seat-incoming-offer', offerId: pending.offerId, proposal: pending.proposal },
      { busyLabel: `Sending counter to ${pending.partnerName}…` },
    );
  } else if (pending.proposal !== null) {
    ok = await controller.dispatch(
      { type: 'execute-hot-seat-trade', proposal: pending.proposal },
      { busyLabel: `Completing trade with ${pending.partnerName}…` },
    );
  }
  if (ok) {
    controller.shopOffers = null;
    controller.setShopDialogOpen(false);
    if (pending.action !== 'decline') controller.setIncomingOffersOpen(false);
  }
  return ok;
}

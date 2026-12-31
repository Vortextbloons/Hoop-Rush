import type {
  UniverseIncomingTradeOffer,
  UniversePlayer,
  UniverseState,
  Position,
} from '@hoop-rush/data-contracts';
import { rosterNeedFor } from '../offseason/market.ts';
import { tradeIncomingRefs } from '../trade/legality.ts';
import { universeUserTradeEvaluation } from './trade-counters.ts';
import { universePendingIncomingOffers } from './trade-offers.ts';
import { universeAutomationSettingsOf } from './automation-settings.ts';

/** Minimum roster-need score for staff to consider an incoming player a need. */
export const UNIVERSE_NEED_FILL_THRESHOLD = 0.3;
/** Staff declines need-fillers that are clearly short on trade value. */
export const UNIVERSE_NEED_VALUE_FLOOR_RATIO = -0.18;

export interface IncomingOfferNeedVerdict {
  readonly keep: boolean;
  readonly reason: string;
}

function overallOf(player: UniversePlayer): number {
  return Math.round(player.summaryRatings.overallRating);
}

function playableOf(player: UniversePlayer): readonly Position[] {
  return player.positions.playable;
}

/**
 * Staff's quick read of whether an incoming package addresses a real roster
 * hole without giving away clearly more value than comes back. It is a
 * heuristic on purpose: staff see positional group depth and raw overall,
 * not your personal fit, so an occasional marginal offer slips through or
 * gets filtered.
 */
export function evaluateIncomingOfferNeed(
  state: UniverseState,
  offer: UniverseIncomingTradeOffer,
): IncomingOfferNeedVerdict {
  const userSideIndex = offer.proposal.sides.findIndex((side) => side.teamId === state.userTeamId);
  const userSide = offer.proposal.sides[userSideIndex];
  if (userSideIndex < 0 || userSide === undefined) {
    return { keep: false, reason: 'Staff declined: package does not include your club.' };
  }
  const incomingRefs = tradeIncomingRefs(offer.proposal, userSideIndex);
  const outgoingIds = new Set(userSide.playerIds.map(String));
  const incomingPlayers = incomingRefs.playerIds
    .map((playerId) => state.players.find((player) => player.playerId === playerId))
    .filter((player): player is UniversePlayer => player !== undefined);
  if (incomingPlayers.length === 0) {
    return {
      keep: false,
      reason: 'Staff declined: pick-only offer does not fill a roster need.',
    };
  }
  const remaining = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .filter((player) => !outgoingIds.has(String(player.playerId)))
    .map((player) => ({ overall: overallOf(player), positions: playableOf(player) }));
  let bestPlayer: UniversePlayer | null = null;
  let bestNeed = 0;
  for (const player of incomingPlayers) {
    const need = rosterNeedFor(
      { overall: overallOf(player), positions: playableOf(player) },
      remaining,
    );
    if (need > bestNeed) {
      bestNeed = need;
      bestPlayer = player;
    }
  }
  if (bestPlayer === null || bestNeed < UNIVERSE_NEED_FILL_THRESHOLD) {
    return {
      keep: false,
      reason: 'Staff declined: offer does not upgrade a position of need.',
    };
  }
  const evaluation = universeUserTradeEvaluation(state, offer.proposal);
  if (evaluation === null) {
    return { keep: false, reason: 'Staff declined: package could not be evaluated.' };
  }
  const ratio = evaluation.outgoingValue > 0 ? evaluation.netGain / evaluation.outgoingValue : 1;
  if (ratio < UNIVERSE_NEED_VALUE_FLOOR_RATIO) {
    return {
      keep: false,
      reason: `Staff declined: ${bestPlayer.displayName} fills a need but the value is short.`,
    };
  }
  return {
    keep: true,
    reason: `${bestPlayer.displayName} fills a roster need at workable value.`,
  };
}

/**
 * Apply the incoming-offer inbox policy. Runs after every accepted command
 * (and inside each simulated slot) so staff-filtered offers never interrupt
 * the player and every auto-decline stays in the inbox audit log.
 */
export function autoDeclineIncomingOffers(state: UniverseState): {
  readonly count: number;
  readonly declinedIds: readonly string[];
} {
  const settings = universeAutomationSettingsOf(state);
  if (settings.incomingOffers === 'review') return { count: 0, declinedIds: [] };
  const pending = universePendingIncomingOffers(state);
  const declinedIds: string[] = [];
  for (const offer of pending) {
    let note: string;
    if (settings.incomingOffers === 'decline-all') {
      note = 'Staff declined: inbox policy is decline all incoming offers.';
    } else {
      const verdict = evaluateIncomingOfferNeed(state, offer);
      if (verdict.keep) continue;
      note = verdict.reason;
    }
    offer.status = 'declined';
    offer.resolvedSlot =
      state.phase === 'regular-season' ? state.season.completedRegularSlots : null;
    offer.resolvedBy = 'staff';
    offer.resolutionNote = note.slice(0, 240);
    declinedIds.push(offer.offerId);
  }
  return { count: declinedIds.length, declinedIds };
}

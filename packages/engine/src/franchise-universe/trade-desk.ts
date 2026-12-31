import type { UniverseIncomingTradeOffer, UniversePlayer, UniverseState, Position } from '@hoop-rush/data-contracts';
import { rosterNeedFor } from '../offseason/market.ts';
import { tradeIncomingRefs } from '../trade/legality.ts';
import { universeUserTradeEvaluation } from './trade-counters.ts';
import { universePendingIncomingOffers } from './trade-offers.ts';
import { staffAggressivenessOf, universeAutomationSettingsOf } from './automation-settings.ts';
import { executeUniverseTrade } from './commands/trade.ts';
import { UNIVERSE_YOUNG_CORE_MIN_OVERALL } from './trade-tools.ts';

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
 * Staff's gain ratio for a user-side evaluation. Positive outgoing value
 * prices gain against what leaves; a negative-value outgoing package (a bad
 * contract being shed) prices against its magnitude, so taking back an even
 * worse contract reads as the loss it is instead of a free "100% gain".
 * A zero-value package keeps the legacy read: pure incoming gain is a clear
 * win (1), an even swap is neutral (0), a pure loss is -1.
 */
function staffGainRatio(evaluation: { readonly netGain: number; readonly outgoingValue: number }): number {
  const { netGain, outgoingValue } = evaluation;
  if (outgoingValue > 0) return netGain / outgoingValue;
  if (outgoingValue < 0) return netGain / Math.abs(outgoingValue);
  return netGain > 0 ? 1 : netGain < 0 ? -1 : 0;
}

/** True when any side of the package carries a first-round pick (either direction). */
export function involvesFirstRoundPick(state: UniverseState, offer: UniverseIncomingTradeOffer): boolean {
  const assetIds = new Set<string>();
  for (const side of offer.proposal.sides) {
    for (const assetId of side.assetIds) assetIds.add(String(assetId));
  }
  if (assetIds.size === 0) return false;
  return state.draftAssets.some((asset) => assetIds.has(String(asset.pickId)) && asset.round === 1);
}

/** True when the package ships one of your franchise players (85+ OVR) and star protection is on. */
export function involvesProtectedStar(state: UniverseState, offer: UniverseIncomingTradeOffer): boolean {
  if (!universeAutomationSettingsOf(state).protectStarPlayers) return false;
  const userSide = offer.proposal.sides.find((side) => side.teamId === state.userTeamId);
  if (userSide === undefined) return false;
  return userSide.playerIds.some((playerId) => {
    const player = state.players.find((entry) => entry.playerId === playerId);
    return player !== undefined && player.summaryRatings.overallRating >= UNIVERSE_YOUNG_CORE_MIN_OVERALL;
  });
}

/** The outgoing young player with real untapped ceiling, if the package ships one. */
function outgoingYoungUpsideOf(state: UniverseState, offer: UniverseIncomingTradeOffer): UniversePlayer | undefined {
  const userSide = offer.proposal.sides.find((side) => side.teamId === state.userTeamId);
  if (userSide === undefined) return undefined;
  return userSide.playerIds
    .map((playerId) => state.players.find((player) => player.playerId === playerId))
    .find(
      (player): player is UniversePlayer =>
        player !== undefined && player.age <= 23 && player.potentialOverall - player.summaryRatings.overallRating >= 6,
    );
}

/**
 * Staff's quick read of whether an incoming package addresses a real roster
 * hole without giving away clearly more value than comes back. It is a
 * heuristic on purpose: staff see positional group depth and raw overall,
 * not your personal fit, so an occasional marginal offer slips through or
 * gets filtered.
 */
export function evaluateIncomingOfferNeed(state: UniverseState, offer: UniverseIncomingTradeOffer): IncomingOfferNeedVerdict {
  const userSideIndex = offer.proposal.sides.findIndex((side) => side.teamId === state.userTeamId);
  const userSide = offer.proposal.sides[userSideIndex];
  if (userSideIndex < 0 || userSide === undefined) {
    return { keep: false, reason: 'Staff declined: package does not include your club.' };
  }
  const settings = universeAutomationSettingsOf(state);
  const preset = staffAggressivenessOf(state);
  if (settings.protectFirstRoundPicks && involvesFirstRoundPick(state, offer)) {
    return { keep: true, reason: 'Staff held: package involves first-round picks — yours to judge.' };
  }
  if (involvesProtectedStar(state, offer)) {
    return {
      keep: true,
      reason: `Staff held: package ships a franchise player (${String(UNIVERSE_YOUNG_CORE_MIN_OVERALL)}+ OVR) — yours to judge.`,
    };
  }
  const incomingRefs = tradeIncomingRefs(offer.proposal, userSideIndex);
  const outgoingIds = new Set(userSide.playerIds.map(String));
  const incomingPlayers = incomingRefs.playerIds
    .map((playerId) => state.players.find((player) => player.playerId === playerId))
    .filter((player): player is UniversePlayer => player !== undefined);
  if (incomingPlayers.length === 0) {
    return { keep: false, reason: 'Staff declined: pick-only offer does not fill a roster need.' };
  }
  const remaining = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .filter((player) => !outgoingIds.has(String(player.playerId)))
    .map((player) => ({ overall: overallOf(player), positions: playableOf(player) }));
  // Injury cover is a need positional counts cannot see: a starting-caliber
  // player out for weeks opens his position groups no matter how deep the
  // healthy bench chart looks on paper.
  const userHealth = state.season.health[state.userTeamId]?.players ?? {};
  const hurtPositions = new Set<Position>();
  for (const player of state.players) {
    if (player.teamId !== state.userTeamId) continue;
    if ((userHealth[player.playerId]?.injuryGamesRemaining ?? 0) < 5) continue;
    if (player.summaryRatings.overallRating < 72) continue;
    for (const position of playableOf(player)) hurtPositions.add(position);
  }
  let bestPlayer: UniversePlayer | null = null;
  let bestNeed = 0;
  for (const player of incomingPlayers) {
    const positional = rosterNeedFor({ overall: overallOf(player), positions: playableOf(player) }, remaining);
    const injuryCover =
      player.summaryRatings.overallRating >= 70 && playableOf(player).some((position) => hurtPositions.has(position))
        ? preset.injuryCoverNeed
        : 0;
    const need = Math.max(positional, injuryCover);
    if (need > bestNeed) {
      bestNeed = need;
      bestPlayer = player;
    }
  }
  if (bestPlayer === null || bestNeed < preset.needThreshold) {
    return { keep: false, reason: 'Staff declined: offer does not upgrade a position of need.' };
  }
  const evaluation = universeUserTradeEvaluation(state, offer.proposal);
  if (evaluation === null) {
    return { keep: false, reason: 'Staff declined: package could not be evaluated.' };
  }
  const ratio = staffGainRatio(evaluation);
  if (ratio < preset.needValueFloor) {
    return { keep: false, reason: `Staff declined: ${bestPlayer.displayName} fills a need but the value is short.` };
  }
  // Never quietly swap a young player's untapped ceiling for a veteran
  // rental at near-even value — that is the exact trade a rebuilding
  // staff exists to refuse.
  const outgoingYoungUpside = outgoingYoungUpsideOf(state, offer);
  if (outgoingYoungUpside !== undefined && bestPlayer.age >= 29 && ratio < 0.25) {
    return {
      keep: false,
      reason: `Staff declined: sending ${outgoingYoungUpside.displayName}'s upside out for veteran filler (${bestPlayer.displayName}).`,
    };
  }
  return { keep: true, reason: `${bestPlayer.displayName} fills a roster need at workable value.` };
}

/** Youth-for-veteran swaps need a fat margin before staff will touch them, either direction. */
const YOUNG_UPSIDE_GUARD_RATIO = 0.35;

/**
 * Apply the incoming-offer inbox policy. Runs after every accepted command
 * (and inside each simulated slot) so staff-filtered offers never interrupt
 * the player and every auto-decline stays in the inbox audit log.
 * `auto-accept` executes clear bargains through the same trade path a
 * manual accept uses; anything the gates cannot price stays pending.
 */
export function autoDeclineIncomingOffers(state: UniverseState): {
  readonly count: number;
  readonly declinedIds: readonly string[];
  readonly acceptedIds: readonly string[];
} {
  const settings = universeAutomationSettingsOf(state);
  if (settings.incomingOffers === 'review') return { count: 0, declinedIds: [], acceptedIds: [] };
  const preset = staffAggressivenessOf(state);
  const pending = universePendingIncomingOffers(state);
  const declinedIds: string[] = [];
  const acceptedIds: string[] = [];
  const resolvedSlot = (): number | null => (state.phase === 'regular-season' ? state.season.completedRegularSlots : null);

  const tryAutoAccept = (offer: UniverseIncomingTradeOffer): boolean => {
    if (settings.protectFirstRoundPicks && involvesFirstRoundPick(state, offer)) return false;
    if (involvesProtectedStar(state, offer)) return false;
    const evaluation = universeUserTradeEvaluation(state, offer.proposal);
    if (evaluation === null) return false;
    const ratio = staffGainRatio(evaluation);
    const threshold = settings.autoAcceptMinRatio + preset.autoAcceptRatioShift;
    if (ratio < threshold) return false;
    // Symmetric youth guard: even a "bargain" that ships real upside out
    // for a veteran body needs to clear a fatter bar before staff act.
    const youngOut = outgoingYoungUpsideOf(state, offer);
    if (youngOut !== undefined) {
      const userSideIndex = offer.proposal.sides.findIndex((side) => side.teamId === state.userTeamId);
      const incomingRefs = tradeIncomingRefs(offer.proposal, userSideIndex);
      const takesVeteran = incomingRefs.playerIds.some((playerId) => {
        const incoming = state.players.find((player) => player.playerId === playerId);
        return incoming !== undefined && incoming.age >= 29;
      });
      if (takesVeteran && ratio < YOUNG_UPSIDE_GUARD_RATIO) return false;
    }
    const executed = executeUniverseTrade(state, offer.proposal);
    if (!executed.ok) return false;
    offer.status = 'accepted';
    offer.resolvedSlot = resolvedSlot();
    offer.resolvedBy = 'staff';
    offer.resolutionNote = `Staff accepted: net value clears your bar (ratio ${ratio.toFixed(2)}).`.slice(0, 240);
    acceptedIds.push(offer.offerId);
    return true;
  };

  for (const offer of pending) {
    if (settings.incomingOffers === 'auto-accept') {
      tryAutoAccept(offer);
      continue;
    }
    if (settings.protectFirstRoundPicks && involvesFirstRoundPick(state, offer)) continue;
    if (involvesProtectedStar(state, offer)) continue;
    let note: string;
    if (settings.incomingOffers === 'decline-all') {
      note = 'Staff declined: inbox policy is decline all incoming offers.';
    } else {
      const verdict = evaluateIncomingOfferNeed(state, offer);
      if (verdict.keep) continue;
      note = verdict.reason;
    }
    offer.status = 'declined';
    offer.resolvedSlot = resolvedSlot();
    offer.resolvedBy = 'staff';
    offer.resolutionNote = note.slice(0, 240);
    declinedIds.push(offer.offerId);
  }
  return { count: declinedIds.length, declinedIds, acceptedIds };
}

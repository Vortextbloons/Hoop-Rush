import type {
  HotSeatIncomingTradeOffer,
  HotSeatState,
  HotSeatTradeRumor,
  HotSeatTradeRumorKind,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import type { Rng } from '../../sim/rng.ts';
import {
  hotSeatPendingIncomingOffers,
  hotSeatShopTradeAsset,
  hotSeatShopTradePlayer,
  hotSeatTeamTradeAcceptance,
} from './trade-tools.ts';
import { hotSeatLedgerEntryId } from './seeds.ts';
import { compareIds, round1 } from './util.ts';
import { _proposalKey, _teamNameOf } from './ai-gm-support.ts';
import type { HotSeatTradeWindow } from './ai-gm-support.ts';
import type { _FoundProposal, _MarketCandidate } from './ai-gm-market.ts';

export function _dealSummary(state: HotSeatState, proposal: TradeProposal, reason: string): string {
  const names = proposal.sides.map((side) => _teamNameOf(state, side.teamId));
  const joined = names.join(' + ');
  return `${joined} agreed: ${reason}`.slice(0, 320);
}

function rumorHeadline(
  kind: HotSeatTradeRumorKind,
  state: HotSeatState,
  candidate: _MarketCandidate,
  partnerTeamId: string | null,
): string {
  const teamName = _teamNameOf(state, candidate.sellerTeamId);
  const playerName =
    candidate.playerId === null
      ? null
      : (state.players.find((player) => player.playerId === candidate.playerId)?.displayName ??
        null);
  const partnerName = partnerTeamId === null ? null : _teamNameOf(state, partnerTeamId);
  switch (kind) {
    case 'star-demand':
      return `${playerName ?? 'Star'} camp pushing for a fresh start`;
    case 'seller-window':
      return `${teamName} open for business around ${playerName ?? 'their veterans'}`;
    case 'salary-dump':
      return `${teamName} shopping ${playerName ?? 'an expiring contract'} hard`;
    case 'pick-shopping':
      return `${teamName} listening on future first-round picks`;
    case 'three-team':
      return `Three-team talks heating up around ${playerName ?? 'the block'}`;
    case 'buyer-window':
      return `${partnerName ?? 'A rival'} circling ${playerName ?? 'the market'}`;
    default:
      return `Quiet phones buzzing around ${playerName ?? teamName}`;
  }
}

function pushRumor(state: HotSeatState, rumor: HotSeatTradeRumor): void {
  state.tradeRumors = [...state.tradeRumors, rumor].slice(-60);
}

function trimIncomingOffers(state: HotSeatState): void {
  if (state.incomingTradeOffers.length <= 24) return;
  const pending = state.incomingTradeOffers.filter((offer) => offer.status === 'pending');
  const resolved = state.incomingTradeOffers.filter((offer) => offer.status !== 'pending');
  state.incomingTradeOffers = [...resolved.slice(-(24 - pending.length)), ...pending].slice(-24);
}

export function _maybeCreateIncomingOffer(
  state: HotSeatState,
  slot: number | null,
  window: HotSeatTradeWindow,
  rng: Rng,
): boolean {
  const pendingCap = window === 'deadline-week' ? 3 : 2;
  if (hotSeatPendingIncomingOffers(state).length >= pendingCap) return false;
  // An offer pitched at the deadline slot itself would already be dead
  // (in-season trades lock once the deadline slot completes).
  if (slot !== null && slot >= state.header.tradeDeadlineSlot) return false;
  if (slot !== null) {
    const createdSlots = state.incomingTradeOffers
      .filter((offer) => offer.seasonKey === state.seasonKey)
      .map((offer) => offer.createdSlot)
      .filter((value): value is number => value !== null);
    const lastCreated = createdSlots.length > 0 ? Math.max(...createdSlots) : null;
    if (lastCreated !== null && slot - lastCreated < 5) return false;
  }
  const collected: ReturnType<typeof hotSeatShopTradePlayer> = [];
  const userPlayers = [...state.players]
    .filter((player) => player.teamId === state.userTeamId)
    .filter(
      (player) => !(player.age <= 23 && Math.round(player.summaryRatings.overallRating) >= 85),
    )
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )
    .slice(0, 4);
  for (const player of userPlayers) {
    try {
      collected.push(...hotSeatShopTradePlayer(state, player.playerId, { maxOffers: 2 }));
    } catch {
      // Player may have moved since the snapshot; skip quietly.
    }
  }
  const userPicks = state.draftAssets
    .filter(
      (asset) =>
        asset.ownerTeamId === state.userTeamId &&
        asset.kind === 'pick' &&
        asset.round === 1 &&
        asset.draftYear > state.seasonYear,
    )
    .sort((left, right) => compareIds(left.pickId, right.pickId))
    .slice(0, 2);
  for (const asset of userPicks) {
    try {
      collected.push(...hotSeatShopTradeAsset(state, asset.pickId, { maxOffers: 2 }));
    } catch {
      continue;
    }
  }
  if (collected.length === 0) return false;
  collected.sort(
    (left, right) =>
      right.returnValueToShopTeam -
        right.outgoingValueFromShopTeam -
        (left.returnValueToShopTeam - left.outgoingValueFromShopTeam) ||
      compareIds(left.offerId, right.offerId),
  );
  const offer = collected[rng.nextInt(0, Math.min(collected.length, 3) - 1)] ?? collected[0];
  if (offer === undefined) return false;
  const partnerName = _teamNameOf(state, offer.partnerTeamId);
  const userAcceptance = hotSeatTeamTradeAcceptance(state, offer.proposal, state.userTeamId);
  const partnerAcceptance = hotSeatTeamTradeAcceptance(state, offer.proposal, offer.partnerTeamId);
  const offerId = hotSeatLedgerEntryId(
    state.runSeed,
    'incoming-offer',
    state.seasonYear,
    `${slot === null ? 'offseason' : String(slot)}:${_proposalKey(offer.proposal)}`,
  );
  if (state.incomingTradeOffers.some((entry) => entry.offerId === offerId)) return false;
  const deadline = state.header.tradeDeadlineSlot;
  const expiresSlot =
    slot === null
      ? null
      : Math.min(
          deadline,
          slot + (window === 'deadline-week' ? rng.nextInt(2, 4) : rng.nextInt(7, 12)),
        );
  const incoming: HotSeatIncomingTradeOffer = {
    offerId,
    seasonKey: state.seasonKey,
    partnerTeamId: offer.partnerTeamId,
    partnerTeamName: partnerName,
    proposal: offer.proposal,
    reason: `${offer.reason} Timeline fit checked against your direction before the call.`.slice(
      0,
      320,
    ),
    status: 'pending',
    marketWindow: window,
    createdSlot: slot,
    expiresSlot,
    resolvedSlot: null,
    edited: false,
    userNetGain: round1(userAcceptance?.netGain ?? 0),
    partnerNetGain: round1(partnerAcceptance?.netGain ?? 0),
  };
  state.incomingTradeOffers = [...state.incomingTradeOffers, incoming];
  trimIncomingOffers(state);
  return true;
}

export function _createRumor(
  state: HotSeatState,
  slot: number | null,
  window: HotSeatTradeWindow,
  candidate: _MarketCandidate,
  found: _FoundProposal | null,
  rng: Rng,
): HotSeatTradeRumor {
  const deadline = state.header.tradeDeadlineSlot;
  const gap =
    window === 'deadline-week'
      ? rng.nextInt(1, 3)
      : window === 'ramp-up'
        ? rng.nextInt(3, 7)
        : rng.nextInt(6, 13);
  const resolveSlot = slot === null ? null : Math.min(deadline, slot + gap);
  const kind: HotSeatTradeRumorKind =
    found !== null && found.proposal.sides.length === 3 ? 'three-team' : candidate.kind;
  const baseConfidence: Record<HotSeatTradeRumorKind, number> = {
    'quiet-feeler': 45,
    'buyer-window': 60,
    'seller-window': 62,
    'star-demand': 78,
    'pick-shopping': 66,
    'salary-dump': 58,
    'three-team': 54,
  };
  const windowBonus =
    window === 'deadline-week' ? 14 : window === 'ramp-up' ? 8 : window === 'offseason' ? 6 : 0;
  const confidence = Math.max(
    25,
    Math.min(
      94,
      (found === null ? baseConfidence[kind] - 18 : baseConfidence[kind]) +
        windowBonus +
        rng.nextInt(-6, 8),
    ),
  );
  const player =
    candidate.playerId === null
      ? undefined
      : state.players.find((entry) => entry.playerId === candidate.playerId);
  const proposal = found?.proposal ?? null;
  const partnerTeamId = found?.partnerTeamId ?? null;
  const third = proposal?.sides[2] ?? null;
  const headline = rumorHeadline(kind, state, candidate, partnerTeamId);
  const detail =
    found === null
      ? `${_teamNameOf(state, candidate.sellerTeamId)} is gauging the market${player === undefined ? '' : ` on ${player.displayName}`}; no framework is real yet.`
      : `${_teamNameOf(state, candidate.sellerTeamId)} and ${_teamNameOf(state, found.partnerTeamId)} built a real framework${third === null ? '' : ` with ${_teamNameOf(state, third.teamId)} brokering the math`}. ${found.reason}`;
  let rumorId = hotSeatLedgerEntryId(
    state.runSeed,
    'trade-rumor',
    state.seasonYear,
    `${slot === null ? 'offseason' : String(slot)}:${proposal === null ? `${candidate.sellerTeamId}:${candidate.playerId ?? candidate.assetId ?? ''}` : _proposalKey(proposal)}`,
  );
  let suffix = 0;
  while (state.tradeRumors.some((entry) => entry.rumorId === rumorId)) {
    suffix += 1;
    rumorId = `${rumorId}-${String(suffix)}`;
  }
  const rumor: HotSeatTradeRumor = {
    rumorId,
    seasonKey: state.seasonKey,
    marketWindow: window,
    kind,
    status: 'open',
    slot,
    resolveSlot,
    playerId: candidate.playerId,
    playerName: player?.displayName ?? null,
    teamId: candidate.sellerTeamId,
    teamName: _teamNameOf(state, candidate.sellerTeamId),
    partnerTeamId,
    partnerTeamName: partnerTeamId === null ? null : _teamNameOf(state, partnerTeamId),
    thirdTeamId: third?.teamId ?? null,
    thirdTeamName: third === null ? null : _teamNameOf(state, third.teamId),
    headline: headline.slice(0, 160),
    detail: detail.slice(0, 320),
    confidence,
    proposal,
  };
  pushRumor(state, rumor);
  return rumor;
}

/**
 * Daily seeded trade-market tick for the regular season. Quiet early
 * weeks mostly whisper (rumors build, rarely close); ramp-up converts
 * some; deadline week is active every day. Due rumors close through the
 * same legality/acceptance gates as direct deals, and rival offers land
 * in the user's persistent inbox with a real clock on them.
 */

import { teamNameOf } from './systems/util.ts';
import type {
  UniverseIncomingTradeOffer,
  UniverseState,
  UniverseTradeRumor,
  UniverseTradeRumorKind,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import type { Rng } from '../sim/rng.ts';
import { toTradeLeagueIndex } from './projections.ts';
import {
  _neutralTradeRatiosForIndex,
  universePendingIncomingOffers,
  universeShopTradeAsset,
  universeShopTradePlayer,
  universeTeamTradeAcceptanceForIndex,
} from './trade-tools.ts';
import { universeLedgerEntryId } from './seeds.ts';
import { _universeCandidateFilter } from './trade-shop.ts';
import { neutralPackageTradeValue } from '../trade/valuation.ts';
import { compareIds, round1 } from './util.ts';
import { _proposalKey } from './ai-gm-support.ts';
import type { UniverseTradeWindow } from './ai-gm-support.ts';
import type { _FoundProposal, _MarketCandidate } from './ai-gm-market.ts';

export function _dealSummary(state: UniverseState, proposal: TradeProposal, detail?: string): string {
  const names = proposal.sides.map((side) => teamNameOf(state, side.teamId));
  const joined = names.join(' + ');
  return (detail === undefined ? `${joined} agreed on a deal.` : `${joined} agreed: ${detail}`).slice(0, 320);
}

function rumorHeadline(
  kind: UniverseTradeRumorKind,
  state: UniverseState,
  candidate: _MarketCandidate,
  partnerTeamId: string | null,
): string {
  const teamName = teamNameOf(state, candidate.sellerTeamId);
  const playerName =
    candidate.playerId === null ? null : (state.players.find((player) => player.playerId === candidate.playerId)?.displayName ?? null);
  const partnerName = partnerTeamId === null ? null : teamNameOf(state, partnerTeamId);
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

function pushRumor(state: UniverseState, rumor: UniverseTradeRumor): void {
  state.tradeRumors = [...state.tradeRumors, rumor].slice(-60);
}

function trimIncomingOffers(state: UniverseState): void {
  if (state.incomingTradeOffers.length <= 24) return;
  const pending = state.incomingTradeOffers.filter((offer) => offer.status === 'pending');
  const resolved = state.incomingTradeOffers.filter((offer) => offer.status !== 'pending');
  state.incomingTradeOffers = [...resolved.slice(-(24 - pending.length)), ...pending].slice(-24);
}

export function _maybeCreateIncomingOffer(
  state: UniverseState,
  slot: number | null,
  window: UniverseTradeWindow,
  rng: Rng,
  index: ReturnType<typeof toTradeLeagueIndex>,
): boolean {
  const pendingCap = window === 'deadline-week' ? 3 : 2;
  if (universePendingIncomingOffers(state).length >= pendingCap) return false;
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
  // Rotate targets through the roster instead of pitching the same best
  // player every time: jitter the ranking of the top rotation pool and
  // penalize assets/partners already pitched repeatedly this season.
  const targetCounts = new Map<string, number>();
  const partnerCounts = new Map<string, number>();
  const seenProposalKeys = new Set<string>();
  for (const previous of state.incomingTradeOffers) {
    if (previous.seasonKey !== state.seasonKey) continue;
    seenProposalKeys.add(_proposalKey(previous.proposal));
    partnerCounts.set(previous.partnerTeamId, (partnerCounts.get(previous.partnerTeamId) ?? 0) + 1);
    const previousUserSide = previous.proposal.sides.find((side) => side.teamId === state.userTeamId);
    for (const id of previousUserSide?.playerIds ?? []) {
      targetCounts.set(id, (targetCounts.get(id) ?? 0) + 1);
    }
    for (const id of previousUserSide?.assetIds ?? []) {
      targetCounts.set(id, (targetCounts.get(id) ?? 0) + 1);
    }
  }
  const collected: ReturnType<typeof universeShopTradePlayer> = [];
  const playerPool = [...state.players]
    .filter((player) => player.teamId === state.userTeamId)
    .filter((player) => !(player.age <= 23 && Math.round(player.summaryRatings.overallRating) >= 85))
    .filter((player) => player.contract.noTradeClause !== true)
    .sort(
      (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
    )
    .slice(0, 10);
  const userPlayers = playerPool
    .map((player) => ({
      player,
      draw: player.summaryRatings.overallRating + rng.next() * 12 - (targetCounts.get(player.playerId) ?? 0) * 6,
    }))
    .sort((left, right) => right.draw - left.draw || compareIds(left.player.playerId, right.player.playerId))
    .slice(0, 5)
    .map((entry) => entry.player);
  const baseFilter = _universeCandidateFilter(state, index);
  // The same neutral-value fairness band the trade-shopping preview applies
  // (incoming-to-user worth 0.90-1.15x what the user sends out, in
  // personality-free market value), so a real inbox offer cannot be a deal
  // that only looks fair through the rival GM's pricing distortions. The
  // band keeps negotiating texture — offers may still shade toward either
  // GM — and the wider-tier fallbacks below (plus a base-filter retry when
  // a thin league yields nothing) keep it from starving the inbox.
  const neutralBandFilter: typeof baseFilter = (input) => {
    if (!baseFilter(input)) return false;
    const partnerSide = input.proposal.sides.find((side) => side.teamId === input.partnerTeamId);
    const userSide = input.proposal.sides.find((side) => side.teamId === state.userTeamId);
    if (partnerSide === undefined || userSide === undefined) return false;
    try {
      const neutralIncomingToUser = neutralPackageTradeValue(index, partnerSide);
      const neutralOutgoingFromUser = neutralPackageTradeValue(index, userSide);
      if (neutralOutgoingFromUser > 0) {
        const neutralRatio = neutralIncomingToUser / neutralOutgoingFromUser;
        if (neutralRatio < 0.9 || neutralRatio > 1.15) return false;
      }
    } catch {
      return true;
    }
    return true;
  };
  const firstRoundPool = state.draftAssets
    .filter(
      (asset) => asset.ownerTeamId === state.userTeamId && asset.kind === 'pick' && asset.round === 1 && asset.draftYear > state.seasonYear,
    )
    .sort((left, right) => compareIds(left.pickId, right.pickId));
  // Second-rounders are live targets in their own right (rebuilders and
  // playoff chasers both shop them), not only a fallback when no future
  // first is eligible.
  const secondRoundPool = state.draftAssets
    .filter(
      (asset) => asset.ownerTeamId === state.userTeamId && asset.kind === 'pick' && asset.round === 2 && asset.draftYear > state.seasonYear,
    )
    .sort((left, right) => compareIds(left.pickId, right.pickId));
  const drawPicks = (pool: typeof firstRoundPool, take: number): typeof firstRoundPool =>
    pool
      .map((asset) => ({ asset, draw: rng.next() * 3 - (targetCounts.get(asset.pickId) ?? 0) * 2 }))
      .sort((left, right) => right.draw - left.draw || compareIds(left.asset.pickId, right.asset.pickId))
      .slice(0, take)
      .map((entry) => entry.asset);
  const userPicks = [...drawPicks(firstRoundPool, 2), ...drawPicks(secondRoundPool, 1)];
  const collectWith = (filterCandidate: typeof baseFilter): ReturnType<typeof universeShopTradePlayer> => {
    const offers: ReturnType<typeof universeShopTradePlayer> = [];
    for (const player of userPlayers) {
      try {
        offers.push(...universeShopTradePlayer(state, player.playerId, { maxOffers: 2, index, filterCandidate }));
      } catch {
        // Player may have moved since the snapshot; skip quietly.
      }
    }
    for (const asset of userPicks) {
      try {
        offers.push(...universeShopTradeAsset(state, asset.pickId, { maxOffers: 2, index, filterCandidate }));
      } catch {
        continue;
      }
    }
    return offers;
  };
  collected.push(...collectWith(neutralBandFilter));
  if (collected.length === 0) collected.push(...collectWith(baseFilter));
  if (collected.length === 0) return false;
  // Rival offers should be deals the rival can plausibly believe in: on a
  // personality-free valuation the partner must not be fleeced, and the
  // user must not walk away with a stacked return. Fall back through wider
  // tiers only when a thin roster/league yields nothing in the tight band.
  const fresh = collected.filter((entry) => !seenProposalKeys.has(_proposalKey(entry.proposal)));
  const candidates = fresh.length > 0 ? fresh : collected;
  const withNeutral = candidates.map((entry) => {
    const ratios = _neutralTradeRatiosForIndex(index, entry.proposal);
    const userIndex = entry.proposal.sides.findIndex((side) => side.teamId === state.userTeamId);
    const partnerIndex = entry.proposal.sides.findIndex((side) => side.teamId === entry.partnerTeamId);
    return {
      offer: entry,
      userRatio: userIndex < 0 ? null : (ratios[userIndex] ?? null),
      partnerRatio: partnerIndex < 0 ? null : (ratios[partnerIndex] ?? null),
    };
  });
  const tier1 = withNeutral.filter(
    (entry) => (entry.partnerRatio === null || entry.partnerRatio >= 0.88) && (entry.userRatio === null || entry.userRatio <= 1.18),
  );
  const tier2 = withNeutral.filter(
    (entry) => (entry.partnerRatio === null || entry.partnerRatio >= 0.78) && (entry.userRatio === null || entry.userRatio <= 1.28),
  );
  const pool = tier1.length > 0 ? tier1 : tier2.length > 0 ? tier2 : withNeutral;
  const scored = pool.map((entry) => {
    const userSide = entry.offer.proposal.sides.find((side) => side.teamId === state.userTeamId);
    const repeatPenalty =
      (userSide?.playerIds ?? []).reduce((sum, id) => sum + (targetCounts.get(id) ?? 0) * 10, 0) +
      (userSide?.assetIds ?? []).reduce((sum, id) => sum + (targetCounts.get(id) ?? 0) * 6, 0) +
      (partnerCounts.get(entry.offer.partnerTeamId) ?? 0) * 8;
    const realism = entry.partnerRatio === null ? 0 : Math.abs(entry.partnerRatio - 1) * 40;
    return { ...entry, score: -realism - repeatPenalty + rng.next() * 4 };
  });
  scored.sort((left, right) => right.score - left.score || compareIds(left.offer.offerId, right.offer.offerId));
  const offer = scored[0]?.offer;
  if (offer === undefined) return false;
  const partnerName = teamNameOf(state, offer.partnerTeamId);
  const userAcceptance = universeTeamTradeAcceptanceForIndex(index, offer.proposal, state.userTeamId);
  const partnerAcceptance = universeTeamTradeAcceptanceForIndex(index, offer.proposal, offer.partnerTeamId);
  const offerId = universeLedgerEntryId(
    state.runSeed,
    'incoming-offer',
    state.seasonYear,
    `${slot === null ? 'offseason' : String(slot)}:${_proposalKey(offer.proposal)}`,
  );
  if (state.incomingTradeOffers.some((entry) => entry.offerId === offerId)) return false;
  const deadline = state.header.tradeDeadlineSlot;
  const expiresSlot =
    slot === null ? null : Math.min(deadline, slot + (window === 'deadline-week' ? rng.nextInt(2, 4) : rng.nextInt(7, 12)));
  const incoming: UniverseIncomingTradeOffer = {
    offerId,
    seasonKey: state.seasonKey,
    partnerTeamId: offer.partnerTeamId,
    partnerTeamName: partnerName,
    proposal: offer.proposal,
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
  state: UniverseState,
  slot: number | null,
  window: UniverseTradeWindow,
  candidate: _MarketCandidate,
  found: _FoundProposal | null,
  rng: Rng,
): UniverseTradeRumor {
  const deadline = state.header.tradeDeadlineSlot;
  const gap = window === 'deadline-week' ? rng.nextInt(1, 3) : window === 'ramp-up' ? rng.nextInt(3, 7) : rng.nextInt(6, 13);
  const resolveSlot = slot === null ? null : Math.min(deadline, slot + gap);
  const kind: UniverseTradeRumorKind = found !== null && found.proposal.sides.length === 3 ? 'three-team' : candidate.kind;
  const baseConfidence: Record<UniverseTradeRumorKind, number> = {
    'quiet-feeler': 45,
    'buyer-window': 60,
    'seller-window': 62,
    'star-demand': 78,
    'pick-shopping': 66,
    'salary-dump': 58,
    'three-team': 54,
  };
  const windowBonus = window === 'deadline-week' ? 14 : window === 'ramp-up' ? 8 : window === 'offseason' ? 6 : 0;
  const confidence = Math.max(
    25,
    Math.min(94, (found === null ? baseConfidence[kind] - 18 : baseConfidence[kind]) + windowBonus + rng.nextInt(-6, 8)),
  );
  const player = candidate.playerId === null ? undefined : state.players.find((entry) => entry.playerId === candidate.playerId);
  const proposal = found?.proposal ?? null;
  const partnerTeamId = found?.partnerTeamId ?? null;
  const third = proposal?.sides[2] ?? null;
  const headline = rumorHeadline(kind, state, candidate, partnerTeamId);
  const detail =
    found === null
      ? `${teamNameOf(state, candidate.sellerTeamId)} is gauging the market${player === undefined ? '' : ` on ${player.displayName}`}; no framework is real yet.`
      : `${teamNameOf(state, candidate.sellerTeamId)} and ${teamNameOf(state, found.partnerTeamId)} built a real framework${third === null ? '' : ` with ${teamNameOf(state, third.teamId)} brokering the math`}.`;
  let rumorId = universeLedgerEntryId(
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
  const rumor: UniverseTradeRumor = {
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
    teamName: teamNameOf(state, candidate.sellerTeamId),
    partnerTeamId,
    partnerTeamName: partnerTeamId === null ? null : teamNameOf(state, partnerTeamId),
    thirdTeamId: third?.teamId ?? null,
    thirdTeamName: third === null ? null : teamNameOf(state, third.teamId),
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

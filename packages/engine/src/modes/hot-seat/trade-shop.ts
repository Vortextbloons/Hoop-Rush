import { HOT_SEAT_TWO_WAY_MAX } from '@hoop-rush/data-contracts';
import type {
  HotSeatState,
  HotSeatTradeShopTarget,
  PlayerId,
  TradeOffer,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import { evaluateTeamTradeSide } from '../../trade/gm.ts';
import { shopTradeDraftAsset, shopTradePlayer } from '../../trade/finder.ts';
import { playerTradeValue } from '../../trade/valuation.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { rosterSlotOf } from './roster.ts';
import { compareIds } from './util.ts';
import {
  HOT_SEAT_TRADE_GAIN_RATIO_LIMIT,
  HOT_SEAT_YOUNG_CORE_MAX_AGE,
  HOT_SEAT_YOUNG_CORE_MIN_OVERALL,
  HOT_SEAT_YOUNG_CORE_MIN_RETURN_RATIO,
  hotSeatTradeRosterBoundsForPhase,
} from './trade-tools.ts';
import { _standardSlotCounts, _twoWayCounts } from './trade-support.ts';
import { _rawPackageValueFor } from './trade-acceptance.ts';
import { _hardCapViolationsForProposal, _hotSeatTradePhaseRejection } from './trade-verdict.ts';

export function _hotSeatCandidateFilter(
  state: HotSeatState,
  index: ReturnType<typeof toTradeLeagueIndex>,
  options: { readonly partnerTeamId?: string } = {},
): (input: {
  readonly proposal: TradeProposal;
  readonly partnerTeamId: string;
  readonly partnerEvaluation: ReturnType<typeof evaluateTeamTradeSide>;
}) => boolean {
  const bounds = hotSeatTradeRosterBoundsForPhase(state.phase);
  const phaseLocked = _hotSeatTradePhaseRejection(state) !== null;
  const baseCounts = _standardSlotCounts(state);
  const baseTwoWayCounts = _twoWayCounts(state);
  const slotByPlayer = new Map(
    state.players.map((player) => [player.playerId as string, rosterSlotOf(player)]),
  );
  const invalidBaseline = new Set<string>();
  for (const team of state.teams) {
    const count = baseCounts.get(team.teamId) ?? 0;
    if (count > bounds.max) invalidBaseline.add(team.teamId);
  }
  const effectiveMinFor = (teamId: string): number =>
    Math.min(bounds.min, baseCounts.get(teamId) ?? bounds.min);
  const ratioLimit = HOT_SEAT_TRADE_GAIN_RATIO_LIMIT;
  const minRatio = 1 / ratioLimit;
  const youngReturnRatio = HOT_SEAT_YOUNG_CORE_MIN_RETURN_RATIO;
  return ({ proposal, partnerTeamId, partnerEvaluation }) => {
    if (phaseLocked) return false;
    if (_hardCapViolationsForProposal(state, proposal).length > 0) return false;
    if (options.partnerTeamId !== undefined && partnerTeamId !== options.partnerTeamId) {
      return false;
    }
    if (!partnerEvaluation.accepted) return false;
    const userSide = proposal.sides.find((side) => side.teamId === state.userTeamId);
    const partnerSide = proposal.sides.find((side) => side.teamId === partnerTeamId);
    if (userSide === undefined || partnerSide === undefined) return false;

    for (const teamId of invalidBaseline) {
      if (teamId !== state.userTeamId && teamId !== partnerTeamId) return false;
    }
    const standardDelta = (playerIds: readonly string[]): number =>
      playerIds.filter((playerId) => slotByPlayer.get(playerId) !== 'two-way').length;
    const twoWayDelta = (playerIds: readonly string[]): number =>
      playerIds.filter((playerId) => slotByPlayer.get(playerId) === 'two-way').length;
    const partnerUserCount =
      (baseCounts.get(state.userTeamId) ?? 0) -
      standardDelta(userSide.playerIds) +
      standardDelta(partnerSide.playerIds);
    if (partnerUserCount < effectiveMinFor(state.userTeamId) || partnerUserCount > bounds.max) {
      return false;
    }
    const partnerCount =
      (baseCounts.get(partnerTeamId) ?? 0) -
      standardDelta(partnerSide.playerIds) +
      standardDelta(userSide.playerIds);
    if (partnerCount < effectiveMinFor(partnerTeamId) || partnerCount > bounds.max) return false;
    const userTwoWayCount =
      (baseTwoWayCounts.get(state.userTeamId) ?? 0) -
      twoWayDelta(userSide.playerIds) +
      twoWayDelta(partnerSide.playerIds);
    if (userTwoWayCount > HOT_SEAT_TWO_WAY_MAX) return false;
    const partnerTwoWayCount =
      (baseTwoWayCounts.get(partnerTeamId) ?? 0) -
      twoWayDelta(partnerSide.playerIds) +
      twoWayDelta(userSide.playerIds);
    if (partnerTwoWayCount > HOT_SEAT_TWO_WAY_MAX) return false;

    const partnerIncomingRaw = _rawPackageValueFor(index, partnerTeamId, userSide);
    const partnerOutgoingRaw = _rawPackageValueFor(index, partnerTeamId, partnerSide);
    if (partnerOutgoingRaw > 0) {
      const partnerRatio = partnerIncomingRaw / partnerOutgoingRaw;
      if (partnerRatio < minRatio) return false;
    }
    for (const playerId of partnerSide.playerIds) {
      const player = index.playerById.get(playerId);
      if (player === undefined) continue;
      if (
        player.age <= HOT_SEAT_YOUNG_CORE_MAX_AGE &&
        player.overall >= HOT_SEAT_YOUNG_CORE_MIN_OVERALL
      ) {
        const value = playerTradeValue(index, playerId, partnerTeamId);
        if (value > 0 && partnerIncomingRaw < value * youngReturnRatio) return false;
      }
    }

    const userAndIncomingRaw = _rawPackageValueFor(index, state.userTeamId, partnerSide);
    const userOutgoingRaw = _rawPackageValueFor(index, state.userTeamId, userSide);
    if (userOutgoingRaw > 0 && userAndIncomingRaw / userOutgoingRaw > ratioLimit) return false;
    return true;
  };
}

function shopTradeTargetWithIndex(
  state: HotSeatState,
  index: ReturnType<typeof toTradeLeagueIndex>,
  target: HotSeatTradeShopTarget,
  options: { readonly maxOffers?: number } = {},
): TradeOffer[] {
  const maxOffers = options.maxOffers ?? 5;
  const phaseLocked = _hotSeatTradePhaseRejection(state) !== null;
  if (target.kind === 'player') {
    const player = index.playerById.get(target.playerId);
    if (player === undefined || player.teamId !== state.userTeamId) {
      throw new Error(`hot seat trade: ${target.playerId} is not on your roster`);
    }
    if (phaseLocked) return [];
    return shopTradePlayer(index, state.userTeamId, target.playerId, {
      maxOffers,
      filterCandidate: _hotSeatCandidateFilter(state, index),
    });
  }
  const asset = state.draftAssets.find((entry) => entry.pickId === target.assetId);
  if (asset === undefined || asset.ownerTeamId !== state.userTeamId) {
    throw new Error(`hot seat trade: ${target.assetId} is not owned by your team`);
  }
  if (phaseLocked) {
    if (index.assetOwnerById.get(target.assetId)?.teamId === state.userTeamId) return [];
    shopTradeDraftAsset(index, state.userTeamId, target.assetId, { maxOffers });
    return [];
  }
  return shopTradeDraftAsset(index, state.userTeamId, target.assetId, {
    maxOffers,
    filterCandidate: _hotSeatCandidateFilter(state, index),
  });
}

export function hotSeatShopTradeTarget(
  state: HotSeatState,
  target: HotSeatTradeShopTarget,
  options: { readonly maxOffers?: number } = {},
): TradeOffer[] {
  return shopTradeTargetWithIndex(state, toTradeLeagueIndex(state), target, options);
}

export function hotSeatShopTradePlayer(
  state: HotSeatState,
  playerId: string,
  options: { readonly maxOffers?: number } = {},
): TradeOffer[] {
  return hotSeatShopTradeTarget(state, { kind: 'player', playerId: playerId as PlayerId }, options);
}

export function hotSeatShopTradeAsset(
  state: HotSeatState,
  assetId: string,
  options: { readonly maxOffers?: number } = {},
): TradeOffer[] {
  return hotSeatShopTradeTarget(state, { kind: 'draft-asset', assetId }, options);
}

export function hotSeatTradeOffersForDraftAsset(
  state: HotSeatState,
  assetId: string,
  options: { readonly maxOffers?: number } = {},
): TradeOffer[] {
  return hotSeatShopTradeAsset(state, assetId, options);
}

export function _hotSeatIncomingTradeOffersWithIndex(
  state: HotSeatState,
  index: ReturnType<typeof toTradeLeagueIndex>,
  options: { readonly maxOffers?: number } = {},
): TradeOffer[] {
  const limit = Math.max(1, Math.min(5, options.maxOffers ?? 3));
  const userPlayers = [...(index.playersByTeam.get(state.userTeamId) ?? [])]
    .sort(
      (left, right) => right.overall - left.overall || compareIds(left.playerId, right.playerId),
    )
    .slice(0, 2);
  const offers: TradeOffer[] = [];
  const seen = new Set<string>();
  for (const player of userPlayers) {
    const playerOffers = shopTradeTargetWithIndex(
      state,
      index,
      { kind: 'player', playerId: player.playerId },
      { maxOffers: limit },
    );
    for (const offer of playerOffers) {
      const key = `${offer.partnerTeamId}:${(offer.proposal.sides[0]?.playerIds ?? []).join(',')}:${(offer.proposal.sides[1]?.playerIds ?? []).join(',')}:${(offer.proposal.sides[1]?.assetIds ?? []).join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      offers.push(offer);
    }
  }
  offers.sort(
    (left, right) =>
      right.returnValueToShopTeam - left.returnValueToShopTeam ||
      compareIds(left.offerId, right.offerId),
  );
  return offers.slice(0, limit);
}

export function hotSeatIncomingTradeOffers(
  state: HotSeatState,
  options: { readonly maxOffers?: number } = {},
): TradeOffer[] {
  return _hotSeatIncomingTradeOffersWithIndex(state, toTradeLeagueIndex(state), options);
}

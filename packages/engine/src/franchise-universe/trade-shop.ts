import { UNIVERSE_TWO_WAY_MAX } from '@hoop-rush/data-contracts';
import type { UniverseState, UniverseTradeShopTarget, PlayerId, TradeOffer, TradeProposal } from '@hoop-rush/data-contracts';
import { evaluateTeamTradeSide } from '../trade/gm.ts';
import { shopTradeDraftAsset, shopTradePackage, shopTradePlayer } from '../trade/finder.ts';
import { neutralPackageTradeValue, playerTradeValue } from '../trade/valuation.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { rosterSlotOf } from './roster.ts';
import { compareIds } from './util.ts';
import {
  UNIVERSE_YOUNG_CORE_MAX_AGE,
  UNIVERSE_YOUNG_CORE_MIN_OVERALL,
  UNIVERSE_YOUNG_CORE_MIN_RETURN_RATIO,
  universeTradeRosterBoundsForPhase,
  universeTradeStandardsOf,
} from './trade-tools.ts';
import { _standardSlotCounts, _twoWayCounts } from './trade-support.ts';
import { _rawPackageValueFor } from './trade-acceptance.ts';
import { _hardCapViolationsForProposal, _universeTradePhaseRejection, tradePayrollSnapshotOf } from './trade-verdict.ts';
import { rebuildRushTradeRestrictionRejection } from './variants/rebuild-rush/restrictions.ts';

export function _universeCandidateFilter(
  state: UniverseState,
  index: ReturnType<typeof toTradeLeagueIndex>,
  options: { readonly partnerTeamId?: string } = {},
): (input: {
  readonly proposal: TradeProposal;
  readonly partnerTeamId: string;
  readonly partnerEvaluation: ReturnType<typeof evaluateTeamTradeSide>;
}) => boolean {
  const bounds = universeTradeRosterBoundsForPhase(state.phase);
  const phaseLocked = _universeTradePhaseRejection(state) !== null;
  const payroll = tradePayrollSnapshotOf(state);
  const baseCounts = _standardSlotCounts(state);
  const baseTwoWayCounts = _twoWayCounts(state);
  const slotByPlayer = new Map(state.players.map((player) => [player.playerId as string, rosterSlotOf(player)]));
  const invalidBaseline = new Set<string>();
  for (const team of state.teams) {
    const count = baseCounts.get(team.teamId) ?? 0;
    if (count > bounds.max) invalidBaseline.add(team.teamId);
  }
  const effectiveMinFor = (teamId: string): number => Math.min(bounds.min, baseCounts.get(teamId) ?? bounds.min);
  const ratioLimit = universeTradeStandardsOf(state).gainRatioLimit;
  const minRatio = 1 / ratioLimit;
  const youngReturnRatio = UNIVERSE_YOUNG_CORE_MIN_RETURN_RATIO;
  return ({ proposal, partnerTeamId, partnerEvaluation }) => {
    if (phaseLocked) return false;
    if (rebuildRushTradeRestrictionRejection(state, proposal) !== null) return false;
    if (_hardCapViolationsForProposal(state, proposal, payroll).length > 0) return false;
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
      (baseCounts.get(state.userTeamId) ?? 0) - standardDelta(userSide.playerIds) + standardDelta(partnerSide.playerIds);
    if (partnerUserCount < effectiveMinFor(state.userTeamId) || partnerUserCount > bounds.max) {
      return false;
    }
    const partnerCount = (baseCounts.get(partnerTeamId) ?? 0) - standardDelta(partnerSide.playerIds) + standardDelta(userSide.playerIds);
    if (partnerCount < effectiveMinFor(partnerTeamId) || partnerCount > bounds.max) return false;
    const userTwoWayCount =
      (baseTwoWayCounts.get(state.userTeamId) ?? 0) - twoWayDelta(userSide.playerIds) + twoWayDelta(partnerSide.playerIds);
    if (userTwoWayCount > UNIVERSE_TWO_WAY_MAX) return false;
    const partnerTwoWayCount =
      (baseTwoWayCounts.get(partnerTeamId) ?? 0) - twoWayDelta(partnerSide.playerIds) + twoWayDelta(userSide.playerIds);
    if (partnerTwoWayCount > UNIVERSE_TWO_WAY_MAX) return false;

    const partnerIncomingRaw = _rawPackageValueFor(index, partnerTeamId, userSide);
    const partnerOutgoingRaw = _rawPackageValueFor(index, partnerTeamId, partnerSide);
    if (partnerOutgoingRaw > 0) {
      const partnerRatio = partnerIncomingRaw / partnerOutgoingRaw;
      if (partnerRatio < minRatio) return false;
    }
    for (const playerId of partnerSide.playerIds) {
      const player = index.playerById.get(playerId);
      if (player === undefined) continue;
      if (player.age <= UNIVERSE_YOUNG_CORE_MAX_AGE && player.overall >= UNIVERSE_YOUNG_CORE_MIN_OVERALL) {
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
  state: UniverseState,
  index: ReturnType<typeof toTradeLeagueIndex>,
  target: UniverseTradeShopTarget,
  options: UniverseShopTradeOptions = {},
): TradeOffer[] {
  const maxOffers = options.maxOffers ?? 5;
  const phaseLocked = _universeTradePhaseRejection(state) !== null;
  if (target.kind === 'player') {
    const player = index.playerById.get(target.playerId);
    if (player === undefined || player.teamId !== state.userTeamId) {
      throw new Error(`hot seat trade: ${target.playerId} is not on your roster`);
    }
    if (phaseLocked) return [];
    return shopTradePlayer(index, state.userTeamId, target.playerId, {
      maxOffers,
      depthFilter: true,
      filterCandidate: options.filterCandidate ?? _universeCandidateFilter(state, index),
    });
  }
  if (target.kind === 'package') {
    const playerIds = [...new Set(target.playerIds)];
    const assetIds = [...new Set(target.assetIds)];
    if (playerIds.length + assetIds.length === 0) {
      throw new Error('hot seat trade: package target must include at least one player or pick');
    }
    for (const playerId of playerIds) {
      const player = index.playerById.get(playerId);
      if (player === undefined || player.teamId !== state.userTeamId) {
        throw new Error(`hot seat trade: ${playerId} is not on your roster`);
      }
    }
    for (const assetId of assetIds) {
      const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset === undefined || asset.ownerTeamId !== state.userTeamId) {
        throw new Error(`hot seat trade: ${assetId} is not owned by your team`);
      }
    }
    if (phaseLocked) return [];
    return shopTradePackage(
      index,
      state.userTeamId,
      { playerIds, assetIds },
      { maxOffers, depthFilter: true, filterCandidate: options.filterCandidate ?? _universeCandidateFilter(state, index) },
    );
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
    filterCandidate: options.filterCandidate ?? _universeCandidateFilter(state, index),
  });
}

export interface UniverseShopTradeOptions {
  readonly maxOffers?: number;
  /** Reuse a caller-built index across shops over an unchanged state. */
  readonly index?: ReturnType<typeof toTradeLeagueIndex>;
  /** Internal: reuse the universe candidate filter across shops in one market pass. */
  readonly filterCandidate?: (input: {
    readonly proposal: TradeProposal;
    readonly partnerTeamId: string;
    readonly partnerEvaluation: ReturnType<typeof evaluateTeamTradeSide>;
  }) => boolean;
}

export function universeShopTradeTarget(
  state: UniverseState,
  target: UniverseTradeShopTarget,
  options: UniverseShopTradeOptions = {},
): TradeOffer[] {
  return shopTradeTargetWithIndex(state, options.index ?? toTradeLeagueIndex(state), target, options);
}

export function universeShopTradePlayer(state: UniverseState, playerId: string, options: UniverseShopTradeOptions = {}): TradeOffer[] {
  return universeShopTradeTarget(state, { kind: 'player', playerId: playerId as PlayerId }, options);
}

export function universeShopTradeAsset(state: UniverseState, assetId: string, options: UniverseShopTradeOptions = {}): TradeOffer[] {
  return universeShopTradeTarget(state, { kind: 'draft-asset', assetId }, options);
}

/** Shops an exact multi-piece package: the user's players/picks together. */
export function universeShopTradePackage(
  state: UniverseState,
  refs: { readonly playerIds: readonly PlayerId[]; readonly assetIds: readonly string[] },
  options: UniverseShopTradeOptions = {},
): TradeOffer[] {
  return universeShopTradeTarget(state, { kind: 'package', playerIds: [...refs.playerIds], assetIds: [...refs.assetIds] }, options);
}
export function _universeIncomingTradeOffersWithIndex(
  state: UniverseState,
  index: ReturnType<typeof toTradeLeagueIndex>,
  options: { readonly maxOffers?: number } = {},
): TradeOffer[] {
  const limit = Math.max(1, Math.min(5, options.maxOffers ?? 3));
  const ranked = [...(index.playersByTeam.get(state.userTeamId) ?? [])].sort(
    (left, right) => right.overall - left.overall || compareIds(left.playerId, right.playerId),
  );
  // Rotate a three-player window through the top eight by overall as the
  // season advances, so rival interest is not forever aimed at the same
  // two names. The window is a pure function of the slot: stable within a
  // slot, different next week.
  const pool = ranked.slice(0, 8);
  const windowStart = pool.length === 0 ? 0 : state.season.completedRegularSlots % pool.length;
  const userPlayers = pool.length <= 3 ? pool : [0, 1, 2].map((offset) => pool[(windowStart + offset) % pool.length]);
  const perTarget: TradeOffer[][] = [];
  const seen = new Set<string>();
  const baseFilter = _universeCandidateFilter(state, index);
  const incomingOfferFilter = (input: Parameters<typeof baseFilter>[0]): boolean => {
    if (!baseFilter(input)) return false;
    const sideIndex = input.proposal.sides.findIndex((side) => side.teamId === input.partnerTeamId);
    const partnerSide = sideIndex >= 0 ? input.proposal.sides[sideIndex] : undefined;
    const userSide = input.proposal.sides.find((side) => side.teamId === state.userTeamId);
    if (partnerSide === undefined || userSide === undefined) return false;
    try {
      const neutralIncomingToUser = neutralPackageTradeValue(index, partnerSide);
      const neutralOutgoingFromUser = neutralPackageTradeValue(index, userSide);
      if (neutralOutgoingFromUser > 0) {
        const neutralRatio = neutralIncomingToUser / neutralOutgoingFromUser;
        // Inbox offers must make sense in neutral market value too, not only
        // through the partner GM's personality lens.
        if (neutralRatio < 0.9 || neutralRatio > 1.15) return false;
      }
    } catch {
      return true;
    }
    return true;
  };
  for (const player of userPlayers) {
    if (player === undefined) continue;
    const playerOffers = shopTradeTargetWithIndex(
      state,
      index,
      { kind: 'player', playerId: player.playerId },
      { maxOffers: limit, filterCandidate: incomingOfferFilter },
    );
    const fresh: TradeOffer[] = [];
    for (const offer of playerOffers) {
      const key = `${offer.partnerTeamId}:${(offer.proposal.sides[0]?.playerIds ?? []).join(',')}:${(offer.proposal.sides[1]?.playerIds ?? []).join(',')}:${(offer.proposal.sides[1]?.assetIds ?? []).join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      fresh.push(offer);
    }
    fresh.sort(
      (left, right) =>
        right.returnValueToShopTeam - right.outgoingValueFromShopTeam - (left.returnValueToShopTeam - left.outgoingValueFromShopTeam) ||
        compareIds(left.offerId, right.offerId),
    );
    perTarget.push(fresh);
  }
  // Round-robin across targets so the preview shows interest in several
  // players instead of five offers for the single most valuable one.
  const offers: TradeOffer[] = [];
  for (let round = 0; offers.length < limit; round += 1) {
    let added = false;
    for (const targetOffers of perTarget) {
      const offer = targetOffers[round];
      if (offer === undefined) continue;
      offers.push(offer);
      added = true;
      if (offers.length >= limit) break;
    }
    if (!added) break;
  }
  return offers;
}

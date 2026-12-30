import { hotSeatTradeCounterSchema, tradeProposalSchema } from '@hoop-rush/data-contracts';
import type {
  HotSeatState,
  HotSeatTradeCounter,
  TradeOffer,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import { evaluateTeamTradeSide, evaluateTradeProposal } from '../../trade/gm.ts';
import { tradeIncomingRefs } from '../../trade/legality.ts';
import { findTradeOffers } from '../../trade/finder.ts';
import { draftAssetTradeValue, playerTradeValue } from '../../trade/valuation.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { hotSeatLedgerEntryId } from './seeds.ts';
import { compareIds } from './util.ts';
import { _assetShortLabel, _shopTargetFor } from './trade-support.ts';
import { _hotSeatTradeVerdictWithIndex } from './trade-verdict.ts';
import { _hotSeatCandidateFilter } from './trade-shop.ts';

function proposalKey(proposal: TradeProposal): string {
  return JSON.stringify({
    sides: proposal.sides.map((side) => ({
      teamId: side.teamId,
      playerIds: [...side.playerIds].sort(),
      assetIds: [...side.assetIds].sort(),
    })),
  });
}

function namesOf(
  state: HotSeatState,
  playerIds: readonly string[],
  assetIds: readonly string[],
): string {
  const parts: string[] = [];
  for (const playerId of playerIds) {
    const name = state.players.find((player) => player.playerId === playerId)?.displayName;
    if (name !== undefined) parts.push(name);
  }
  for (const assetId of assetIds) {
    const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
    if (asset !== undefined) parts.push(_assetShortLabel(asset));
  }
  return parts.length === 0 ? 'no assets' : parts.join(', ');
}

export function hotSeatLegalTradeCounters(
  state: HotSeatState,
  proposalInput: TradeProposal,
  options: { readonly maxCounters?: number } = {},
): HotSeatTradeCounter[] {
  const proposal = tradeProposalSchema.parse(proposalInput);
  const maxCounters = Math.max(1, Math.min(10, options.maxCounters ?? 5));
  const index = toTradeLeagueIndex(state);
  const userSideIndex = proposal.sides.findIndex((side) => side.teamId === state.userTeamId);
  if (userSideIndex < 0) return [];
  const userSide = proposal.sides[userSideIndex];
  const partnerSide = proposal.sides.find((side) => side.teamId !== state.userTeamId);
  if (userSide === undefined || partnerSide === undefined) return [];
  const partnerName =
    state.teams.find((team) => team.teamId === partnerSide.teamId)?.displayName ??
    partnerSide.teamId;
  const counters: HotSeatTradeCounter[] = [];
  const seen = new Set<string>();
  const addCounter = (input: {
    kind: HotSeatTradeCounter['kind'];
    proposal: TradeProposal;
    reason: string;
  }): void => {
    const canonical = `${input.kind}:${proposalKey(input.proposal)}`;
    if (seen.has(canonical)) return;
    if (!_hotSeatTradeVerdictWithIndex(state, input.proposal, index).executable) return;
    const evaluation = evaluateTradeProposal(index, input.proposal);
    const partnerEval = evaluation.teams.find((entry) => entry.teamId === partnerSide.teamId);
    const userEval = evaluation.teams.find((entry) => entry.teamId === state.userTeamId);
    if (partnerEval === undefined || !partnerEval.accepted || userEval === undefined) return;
    seen.add(canonical);
    const counterId = hotSeatLedgerEntryId(
      state.runSeed,
      'trade-counter',
      state.seasonYear,
      canonical,
    );
    const counterSides = input.proposal.sides;
    const counterUser = counterSides.find((side) => side.teamId === state.userTeamId);
    const counterPartner = counterSides.find((side) => side.teamId === partnerSide.teamId);
    if (counterUser === undefined || counterPartner === undefined) return;
    counters.push(
      hotSeatTradeCounterSchema.parse({
        counterId,
        kind: input.kind,
        partnerTeamId: partnerSide.teamId,
        partnerTeamName: partnerName,
        proposal: input.proposal,
        userNetGain: userEval.netGain,
        partnerNetGain: partnerEval.netGain,
        summary: `Send ${namesOf(state, counterUser.playerIds, counterUser.assetIds)} for ${namesOf(state, counterPartner.playerIds, counterPartner.assetIds)}.`,
        reason: input.reason.slice(0, 320),
      }),
    );
  };

  const originalPartnerAccepted = _hotSeatTradeVerdictWithIndex(
    state,
    proposal,
    index,
  ).partnerAccepted;

  const targets: Array<{ kind: 'player' | 'draft-asset'; id: string }> = [
    ...userSide.playerIds.map((id) => ({ kind: 'player' as const, id })),
    ...userSide.assetIds.map((id) => ({ kind: 'draft-asset' as const, id })),
  ];
  const partnerOffers: TradeOffer[] = [];
  // Partner-package counters come from the two-team finder; three-team
  // proposals negotiate through the add-sweetener path below instead.
  const twoTeam = proposal.sides.length === 2;
  for (const target of twoTeam ? targets : []) {
    if (target.kind === 'player') {
      const owned = index.playersByTeam
        .get(state.userTeamId)
        ?.some((player) => player.playerId === target.id);
      if (owned !== true) continue;
    } else {
      const asset = state.draftAssets.find((entry) => entry.pickId === target.id);
      if (asset === undefined || asset.ownerTeamId !== state.userTeamId) continue;
    }
    let offers: TradeOffer[] = [];
    try {
      offers = findTradeOffers(index, _shopTargetFor(target, state.userTeamId), {
        maxOffers: 5,
        filterCandidate: _hotSeatCandidateFilter(state, index, {
          partnerTeamId: partnerSide.teamId,
        }),
      });
    } catch {
      continue;
    }
    for (const offer of offers) {
      if (offer.partnerTeamId === partnerSide.teamId) partnerOffers.push(offer);
    }
  }
  partnerOffers.sort(
    (left, right) =>
      right.returnValueToShopTeam -
        right.outgoingValueFromShopTeam -
        (left.returnValueToShopTeam - left.outgoingValueFromShopTeam) ||
      compareIds(left.offerId, right.offerId),
  );
  for (const offer of partnerOffers) {
    addCounter({
      kind: 'partner-package',
      proposal: offer.proposal,
      reason: offer.reason,
    });
    if (counters.length >= maxCounters) return counters;
  }

  if (!originalPartnerAccepted) {
    const usedPlayers = new Set(userSide.playerIds);
    const usedAssets = new Set(userSide.assetIds);
    const userAssetCandidates = state.draftAssets
      .filter(
        (asset) =>
          asset.ownerTeamId === state.userTeamId &&
          asset.draftYear > state.seasonYear &&
          !usedAssets.has(asset.pickId),
      )
      .map((asset) => ({
        kind: 'asset' as const,
        id: asset.pickId,
        value: draftAssetTradeValue(index, asset.pickId, state.userTeamId),
      }))
      .sort((left, right) => left.value - right.value || compareIds(left.id, right.id))
      .slice(0, 4);
    const userPlayerCandidates = (index.playersByTeam.get(state.userTeamId) ?? [])
      .filter((player) => !usedPlayers.has(player.playerId))
      .map((player) => ({
        kind: 'player' as const,
        id: player.playerId,
        value: playerTradeValue(index, player.playerId, state.userTeamId),
      }))
      .sort((left, right) => left.value - right.value || compareIds(left.id, right.id))
      .slice(0, 3);
    for (const extra of [...userAssetCandidates, ...userPlayerCandidates]) {
      const nextSides = proposal.sides.map((side) =>
        side.teamId === userSide.teamId
          ? {
              teamId: userSide.teamId,
              playerIds: [...userSide.playerIds, ...(extra.kind === 'player' ? [extra.id] : [])],
              assetIds: [...userSide.assetIds, ...(extra.kind === 'asset' ? [extra.id] : [])],
            }
          : {
              teamId: side.teamId,
              playerIds: [...side.playerIds],
              assetIds: [...side.assetIds],
            },
      ) as TradeProposal['sides'];
      const nextProposal = tradeProposalSchema.parse({ sides: nextSides });
      const evalResult = evaluateTradeProposal(index, nextProposal);
      const partnerEval = evalResult.teams.find((entry) => entry.teamId === partnerSide.teamId);
      addCounter({
        kind: 'add-sweetener',
        proposal: nextProposal,
        reason: partnerEval?.accepted
          ? `${partnerName} accepts once ${namesOf(state, extra.kind === 'player' ? [extra.id] : [], extra.kind === 'asset' ? [extra.id] : [])} is added (incoming ${partnerEval.incomingValue.toFixed(1)} vs outgoing ${partnerEval.outgoingValue.toFixed(1)}).`
          : `${partnerName} still passes.`,
      });
      if (counters.length >= maxCounters) break;
    }
    // Pair sweeteners: when no single chip lifts the package over the
    // rival's bar, two modest chips together often clear it.
    if (counters.length < maxCounters) {
      // Pairs draw on the strongest remaining chips: two firsts can clear
      // a bar no single sweetener reaches without breaking roster counts.
      const strongAssets = state.draftAssets
        .filter(
          (asset) =>
            asset.ownerTeamId === state.userTeamId &&
            asset.draftYear > state.seasonYear &&
            !usedAssets.has(asset.pickId),
        )
        .map((asset) => ({
          id: asset.pickId,
          value: draftAssetTradeValue(index, asset.pickId, state.userTeamId),
        }))
        .sort((left, right) => right.value - left.value || compareIds(left.id, right.id))
        .slice(0, 4);
      const strongPlayers = (index.playersByTeam.get(state.userTeamId) ?? [])
        .filter((player) => !usedPlayers.has(player.playerId))
        .map((player) => ({
          id: player.playerId,
          value: playerTradeValue(index, player.playerId, state.userTeamId),
        }))
        .sort((left, right) => right.value - left.value || compareIds(left.id, right.id))
        .slice(0, 2);
      const pairCombos: Array<readonly [string, string]> = [];
      for (const asset of strongAssets.slice(0, 2)) {
        for (const player of strongPlayers) {
          pairCombos.push([asset.id, player.id]);
        }
      }
      // Every pairing of the strongest assets: Stepien blocks consecutive
      // future firsts, so non-consecutive pairs must be in reach.
      for (let left = 0; left < strongAssets.length; left += 1) {
        for (let right = left + 1; right < strongAssets.length; right += 1) {
          const firstAsset = strongAssets[left];
          const secondAsset = strongAssets[right];
          if (firstAsset !== undefined && secondAsset !== undefined) {
            pairCombos.push([firstAsset.id, secondAsset.id]);
          }
        }
      }
      const firstPlayer = strongPlayers[0];
      const secondPlayer = strongPlayers[1];
      if (firstPlayer !== undefined && secondPlayer !== undefined) {
        pairCombos.push([firstPlayer.id, secondPlayer.id]);
      }
      const assetIdsOf = new Set([
        ...userAssetCandidates.map((entry) => entry.id),
        ...strongAssets.map((entry) => entry.id),
      ]);
      for (const [extraA, extraB] of pairCombos) {
        if (counters.length >= maxCounters) break;
        const extras = [extraA, extraB];
        const nextSides = proposal.sides.map((side) =>
          side.teamId === userSide.teamId
            ? {
                teamId: userSide.teamId,
                playerIds: [...userSide.playerIds, ...extras.filter((id) => !assetIdsOf.has(id))],
                assetIds: [...userSide.assetIds, ...extras.filter((id) => assetIdsOf.has(id))],
              }
            : {
                teamId: side.teamId,
                playerIds: [...side.playerIds],
                assetIds: [...side.assetIds],
              },
        ) as TradeProposal['sides'];
        const nextProposal = tradeProposalSchema.parse({ sides: nextSides });
        const evalResult = evaluateTradeProposal(index, nextProposal);
        const partnerEval = evalResult.teams.find((entry) => entry.teamId === partnerSide.teamId);
        addCounter({
          kind: 'add-sweetener',
          proposal: nextProposal,
          reason: partnerEval?.accepted
            ? `${partnerName} accepts once ${namesOf(
                state,
                extras.filter((id) => !assetIdsOf.has(id)),
                extras.filter((id) => assetIdsOf.has(id)),
              )} join the package (incoming ${partnerEval.incomingValue.toFixed(1)} vs outgoing ${partnerEval.outgoingValue.toFixed(1)}).`
            : `${partnerName} still passes.`,
        });
      }
    }
  }
  return counters.slice(0, maxCounters);
}

export function hotSeatUserTradeEvaluation(
  state: HotSeatState,
  proposal: TradeProposal,
): ReturnType<typeof evaluateTeamTradeSide> | null {
  const index = toTradeLeagueIndex(state);
  const userSideIndex = proposal.sides.findIndex((side) => side.teamId === state.userTeamId);
  if (userSideIndex < 0) return null;
  const userSide = proposal.sides[userSideIndex];
  if (userSide === undefined) return null;
  return evaluateTeamTradeSide(
    index,
    state.userTeamId,
    tradeIncomingRefs(proposal, userSideIndex),
    { playerIds: userSide.playerIds, assetIds: userSide.assetIds },
  );
}

/**
 * Whether the package an offer pitches is still the package both sides
 * own. A player waived/traded away (or dropped from the roster pool at
 * rollover) or a pick that changed hands kills the offer even inside
 * its clock; acceptance validation would reject it anyway.
 */

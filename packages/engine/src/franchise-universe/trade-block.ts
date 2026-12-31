import { universeTradeBlockSchema } from '@hoop-rush/data-contracts';
import type {
  UniverseState,
  UniverseTradeBlock,
  UniverseTradeBlockTag,
} from '@hoop-rush/data-contracts';
import { patienceBandFor } from '../offseason/patience.ts';
import {
  draftAssetTradeValue,
  playerContractSurplusDollars,
  playerTradeValue,
} from '../trade/valuation.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { compareIds, round1 } from './util.ts';
import { UNIVERSE_YOUNG_CORE_MAX_AGE, UNIVERSE_YOUNG_CORE_MIN_OVERALL } from './trade-tools.ts';
import { _assetShortLabel } from './trade-support.ts';
import { _universeIncomingTradeOffersWithIndex } from './trade-shop.ts';
import {
  _prioritizeTags,
  universePendingIncomingOffers,
  universeTradeDirectionFor,
} from './trade-offers.ts';

export function universeTradeBlock(state: UniverseState): UniverseTradeBlock {
  const index = toTradeLeagueIndex(state);
  const direction = universeTradeDirectionFor(state);
  const pending = universePendingIncomingOffers(state);
  const targetedPlayers = new Set<string>();
  const targetedAssets = new Set<string>();
  for (const offer of pending) {
    const userSide = offer.proposal.sides.find((side) => side.teamId === state.userTeamId);
    for (const playerId of userSide?.playerIds ?? []) targetedPlayers.add(playerId);
    for (const assetId of userSide?.assetIds ?? []) targetedAssets.add(assetId);
  }
  const patienceByPlayer = new Map(
    state.players.map((player) => [player.playerId as string, player.starPatience]),
  );
  const roster = [...(index.playersByTeam.get(state.userTeamId) ?? [])].sort(
    (left, right) => right.overall - left.overall || compareIds(left.playerId, right.playerId),
  );
  const assets = [...(index.assetsByTeam.get(state.userTeamId) ?? [])].sort((left, right) =>
    compareIds(left.assetId, right.assetId),
  );
  const tagsForPlayer = (player: (typeof roster)[number]): UniverseTradeBlockTag[] => {
    const tags: UniverseTradeBlockTag[] = [];
    const youngCore =
      player.age <= UNIVERSE_YOUNG_CORE_MAX_AGE &&
      player.overall >= UNIVERSE_YOUNG_CORE_MIN_OVERALL;
    if (youngCore) tags.push('untouchable');
    if (player.overall >= 88 && player.age <= 27) tags.push('franchise-core');
    if (targetedPlayers.has(player.playerId)) tags.push('rival-interest');
    const patience = patienceByPlayer.get(player.playerId);
    if (
      patience !== undefined &&
      patienceBandFor(patience) === 'trade-demand' &&
      player.overall >= 78
    ) {
      tags.push('demand-watch');
    }
    if (player.contract.yearsRemaining === 1 && player.age >= 29) tags.push('expiring');
    if (
      (direction.direction === 'contender' &&
        player.contract.yearsRemaining <= 2 &&
        player.age >= 28 &&
        player.overall >= 74) ||
      (direction.direction === 'rebuilder' && player.age >= 27 && player.overall >= 72) ||
      (direction.direction !== 'contender' && player.contract.yearsRemaining === 1)
    ) {
      tags.push('available');
    }
    if (playerContractSurplusDollars(player, index.snapshot.seasonYear) < 0)
      tags.push('salary-match');
    return _prioritizeTags(tags);
  };
  const tagsForAsset = (asset: (typeof assets)[number]): UniverseTradeBlockTag[] => {
    const tags: UniverseTradeBlockTag[] = [];
    if (targetedAssets.has(asset.assetId)) tags.push('rival-interest');
    if (asset.kind === 'swap' || asset.round === 2) {
      tags.push('sweetener');
    } else if (direction.direction === 'contender') {
      tags.push('win-now-chip');
    } else if (direction.direction === 'rebuilder') {
      tags.push('rebuild-chip');
    } else {
      tags.push('sweetener');
    }
    return _prioritizeTags(tags);
  };
  const universeAssets = new Map(state.draftAssets.map((asset) => [asset.pickId, asset]));
  return universeTradeBlockSchema.parse({
    userTeamId: state.userTeamId,
    players: roster.map((player) => ({
      playerId: player.playerId,
      displayName: player.displayName,
      age: player.age,
      overall: player.overall,
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      tradeValue: round1(playerTradeValue(index, player.playerId, state.userTeamId)),
      surplusDollars: playerContractSurplusDollars(player, index.snapshot.seasonYear),
      tags: tagsForPlayer(player),
    })),
    assets: assets.map((asset) => {
      const source = universeAssets.get(asset.assetId);
      const label = source === undefined ? asset.assetId : _assetShortLabel(source);
      return {
        assetId: asset.assetId,
        kind: asset.kind,
        round: asset.round,
        draftYear: asset.year,
        protection: asset.protection,
        originalTeamId: asset.kind === 'pick' ? asset.originalTeamId : state.userTeamId,
        counterpartyTeamId: asset.kind === 'swap' ? asset.counterpartyTeamId : null,
        label,
        tradeValue: round1(draftAssetTradeValue(index, asset.assetId, state.userTeamId)),
        tags: tagsForAsset(asset),
      };
    }),
    incomingOffers: _universeIncomingTradeOffersWithIndex(state, index, { maxOffers: 5 }),
    direction,
    rumors: state.tradeRumors.filter((rumor) => rumor.seasonKey === state.seasonKey).slice(-8),
    pendingOffers: pending.slice(0, 5),
  });
}

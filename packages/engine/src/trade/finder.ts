import type {
  TradeDraftAsset,
  TradeGmPersonality,
  TradeOffer,
  TradePlayer,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import {
  canonicalJson,
  fnv1a32,
  franchiseAbbreviation,
  franchiseIdSchema,
  hex32,
  tradeOfferSchema,
} from '@hoop-rush/data-contracts';
import { evaluateTeamTradeSide } from './gm.ts';
import { formatTradeDollars, validateTrade } from './legality.ts';
import {
  TRADE_GM_PERSONALITY_LABELS,
  TRADE_PICK_PROTECTION_LABELS,
  draftAssetTradeValue,
  isImmediateStarter,
  packageTradeValue,
  packageTradeValueForTeam,
  playerContractSurplusDollars,
  playerTradeValue,
  type TradeAssetRefs,
  type TradeLeagueIndex,
} from './valuation.ts';

export type TradeShopTarget =
  | {
      readonly kind: 'player';
      readonly teamId: string;
      readonly playerId: string;
    }
  | {
      readonly kind: 'draft-asset';
      readonly teamId: string;
      readonly assetId: string;
    };

export interface TradeCandidateFilterInput {
  readonly target: TradeShopTarget;
  readonly proposal: TradeProposal;
  readonly partnerTeamId: string;
  readonly partnerEvaluation: ReturnType<typeof evaluateTeamTradeSide>;
}

export interface TradeFinderOptions {
  readonly maxOffers?: number;
  readonly filterOffer?: (offer: TradeOffer) => boolean;
  /**
   * Fast-path filter for callers that only need the candidate's proposal and
   * already-computed partner evaluation. Runs before offer metadata is built,
   * avoiding a second evaluation/legality pass per candidate.
   */
  readonly filterCandidate?: (input: TradeCandidateFilterInput) => boolean;
}

export const TRADE_FINDER_DEFAULT_MAX_OFFERS = 5;
export const TRADE_FINDER_MIN_REALISM_RETURN_RATIO = 0.5;
export const TRADE_FINDER_MAX_REALISM_RETURN_RATIO = 1.15;

interface ShopVariant {
  readonly playerIds: readonly string[];
  readonly assetIds: readonly string[];
}

interface PartnerItem {
  readonly kind: 'player' | 'asset';
  readonly id: string;
  readonly valueToPartner: number;
  readonly valueToShop: number;
  readonly player: TradePlayer | null;
  readonly asset: TradeDraftAsset | null;
}

interface PartnerCombo {
  readonly items: readonly PartnerItem[];
  readonly playerIds: readonly string[];
  readonly assetIds: readonly string[];
  readonly valueToPartner: number;
  readonly valueToShop: number;
}

interface CandidateOffer {
  readonly offer: TradeOffer;
  readonly score: number;
  readonly shopAssetCount: number;
}

function compareIds(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function roundValue(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function formatValue(value: number): string {
  return `${value.toFixed(1)} pts`;
}

function assetShortLabel(asset: TradeDraftAsset): string {
  const round = asset.round === 1 ? '1st' : '2nd';
  if (asset.kind === 'swap') {
    return `${String(asset.year)} ${round}-round swap (${TRADE_PICK_PROTECTION_LABELS[asset.protection]})`;
  }
  return `${String(asset.year)} ${round}-round pick (${TRADE_PICK_PROTECTION_LABELS[asset.protection]})`;
}

function assetLongLabel(index: TradeLeagueIndex, asset: TradeDraftAsset): string {
  if (asset.kind === 'swap') {
    return `${assetShortLabel(asset)} with ${franchiseAbbreviation(asset.counterpartyTeamId)}`;
  }
  return `${assetShortLabel(asset)} via ${franchiseAbbreviation(asset.originalTeamId)}`;
}

function playerSummary(player: TradePlayer): string {
  return `${player.displayName} (${String(player.overall)} OVR, age ${String(player.age)})`;
}

function packageShortLabel(index: TradeLeagueIndex, refs: TradeAssetRefs, limit = 2): string {
  const parts: string[] = [];
  for (const playerId of refs.playerIds) {
    const player = index.playerById.get(playerId);
    if (player !== undefined) parts.push(player.displayName);
  }
  for (const assetId of refs.assetIds) {
    const asset = index.assetById.get(assetId);
    if (asset !== undefined) parts.push(assetShortLabel(asset));
  }
  if (parts.length === 0) return 'no outgoing assets';
  const shown = parts.slice(0, limit).join(' + ');
  return parts.length > limit ? `${shown} + ${String(parts.length - limit)} more` : shown;
}

function truncateReason(text: string): string {
  return text.length <= 320 ? text : `${text.slice(0, 317)}...`;
}

function buildOfferReason(
  index: TradeLeagueIndex,
  partnerTeamId: string,
  partnerEvaluation: ReturnType<typeof evaluateTeamTradeSide>,
): string {
  const personality = partnerEvaluation.personality;
  const label = TRADE_GM_PERSONALITY_LABELS[personality];
  const incomingPlayerValues = partnerEvaluation.incoming.playerIds.map((playerId) => ({
    player: index.playerById.get(playerId),
    value: playerTradeValue(index, playerId, partnerTeamId),
  }));
  const incomingPlayers = incomingPlayerValues.flatMap((entry) =>
    entry.player === undefined ? [] : [entry.player],
  );
  const incomingAssets = partnerEvaluation.incoming.assetIds.flatMap((assetId) => {
    const asset = index.assetById.get(assetId);
    return asset === undefined ? [] : [asset];
  });
  const outgoingLabel = packageShortLabel(index, partnerEvaluation.outgoing);
  const incomingAssetLabel =
    incomingAssets.length === 0
      ? ''
      : incomingAssets
          .slice(0, 2)
          .map((asset) => assetLongLabel(index, asset))
          .join(', ');

  const allIncomingPlayersNegative =
    incomingPlayers.length > 0 &&
    incomingPlayerValues.every((entry) => entry.value < 0) &&
    incomingAssets.length > 0;
  if (allIncomingPlayersNegative) {
    const worst = [...incomingPlayerValues].sort((left, right) => left.value - right.value)[0];
    const playerName = worst?.player?.displayName ?? 'the contract';
    const sweetener = incomingAssetLabel || 'the attached draft asset';
    const textMap: Record<TradeGmPersonality, string> = {
      'tank-commander': `absorbs ${playerName} to land ${sweetener}.`,
      'win-now-desperate': `takes ${playerName} only because ${sweetener} can be flipped later.`,
      'analytics-lab': `absorbs ${playerName}'s negative surplus because ${sweetener} clears the value bar.`,
      'chaos-gm': `will gamble on absorbing ${playerName} for ${sweetener}.`,
      balanced: `takes ${playerName}'s contract with ${sweetener} as compensation.`,
    };
    return truncateReason(`${label}: ${textMap[personality]}`);
  }

  const bestPlayerEntry = [...incomingPlayerValues].sort(
    (left, right) => right.value - left.value,
  )[0];
  const bestPlayer = bestPlayerEntry?.player;
  const topPick = [...incomingAssets].sort((left, right) => {
    const leftValue = draftAssetTradeValue(index, left.assetId, partnerTeamId);
    const rightValue = draftAssetTradeValue(index, right.assetId, partnerTeamId);
    return rightValue - leftValue || compareIds(left.assetId, right.assetId);
  })[0];
  const headliner =
    bestPlayer !== undefined && bestPlayerEntry !== undefined && bestPlayerEntry.value >= 0
      ? playerSummary(bestPlayer)
      : topPick !== undefined
        ? assetLongLabel(index, topPick)
        : bestPlayer !== undefined
          ? playerSummary(bestPlayer)
          : 'the incoming package';

  const incomingValue = formatValue(partnerEvaluation.incomingValue);
  const outgoingValue = formatValue(partnerEvaluation.outgoingValue);

  if (personality === 'tank-commander') {
    const young = [...incomingPlayers]
      .filter((player) => player.age <= 25)
      .sort((left, right) => {
        const leftValue = playerTradeValue(index, left.playerId, partnerTeamId);
        const rightValue = playerTradeValue(index, right.playerId, partnerTeamId);
        return rightValue - leftValue || compareIds(left.playerId, right.playerId);
      })[0];
    if (young !== undefined) {
      const pickNote = topPick === undefined ? '' : ` + ${assetLongLabel(index, topPick)}`;
      return truncateReason(
        `${label}: adds ${playerSummary(young)}${pickNote}; sends ${outgoingLabel} (${incomingValue} vs ${outgoingValue}).`,
      );
    }
    if (topPick !== undefined) {
      return truncateReason(
        `${label}: stockpiles ${assetLongLabel(index, topPick)} for the rebuild (${incomingValue} vs ${outgoingValue}).`,
      );
    }
    return truncateReason(
      `${label}: adds ${headliner} for ${outgoingLabel} (${incomingValue} vs ${outgoingValue}).`,
    );
  }

  if (personality === 'win-now-desperate') {
    const starter = incomingPlayers.find(isImmediateStarter);
    if (starter !== undefined) {
      return truncateReason(
        `${label}: immediate starter ${playerSummary(starter)} upgrades the rotation for ${outgoingLabel} (${incomingValue} vs ${outgoingValue}).`,
      );
    }
    return truncateReason(
      `${label}: adds ${headliner} as a ready-now piece for ${outgoingLabel} (${incomingValue} vs ${outgoingValue}).`,
    );
  }

  if (personality === 'analytics-lab') {
    if (bestPlayer !== undefined) {
      const surplus = playerContractSurplusDollars(bestPlayer, index.snapshot.seasonYear);
      const contractNote =
        surplus >= 0
          ? `${formatTradeDollars(surplus)} surplus contract`
          : `${formatTradeDollars(-surplus)} below-market overpay`;
      return truncateReason(
        `${label}: ${bestPlayer.displayName} grades as a ${contractNote}; incoming ${incomingValue} vs outgoing ${outgoingValue} (${outgoingLabel}).`,
      );
    }
    return truncateReason(
      `${label}: ${headliner} clears its value bar (${incomingValue} vs ${outgoingValue} for ${outgoingLabel}).`,
    );
  }

  if (personality === 'chaos-gm') {
    return truncateReason(
      `${label}: loves ${headliner} and will gamble on the fit for ${outgoingLabel} (${incomingValue} vs ${outgoingValue}).`,
    );
  }

  return truncateReason(
    `${label}: fair-value deal adds ${headliner} for ${outgoingLabel} (${incomingValue} vs ${outgoingValue}).`,
  );
}

function baseVariantFor(target: TradeShopTarget): ShopVariant {
  return target.kind === 'player'
    ? { playerIds: [target.playerId], assetIds: [] }
    : { playerIds: [], assetIds: [target.assetId] };
}

function sweetenerVariants(
  index: TradeLeagueIndex,
  target: TradeShopTarget,
): readonly ShopVariant[] {
  if (target.kind !== 'player') return [];
  const player = index.playerById.get(target.playerId);
  if (player === undefined) return [];
  const surplus = playerContractSurplusDollars(player, index.snapshot.seasonYear);
  const valueToShop = playerTradeValue(index, target.playerId, target.teamId);
  if (surplus >= -5_000_000 && valueToShop > 0) return [];

  const ownedAssets = [...(index.assetsByTeam.get(target.teamId) ?? [])].sort((left, right) => {
    const leftValue = draftAssetTradeValue(index, left.assetId, target.teamId);
    const rightValue = draftAssetTradeValue(index, right.assetId, target.teamId);
    return leftValue - rightValue || compareIds(left.assetId, right.assetId);
  });
  const shortlist: TradeDraftAsset[] = ownedAssets.slice(0, 3);
  const cheapestFirst = ownedAssets.find((asset) => asset.kind === 'pick' && asset.round === 1);
  if (
    cheapestFirst !== undefined &&
    !shortlist.some((asset) => asset.assetId === cheapestFirst.assetId)
  ) {
    shortlist.push(cheapestFirst);
  }

  const variants: ShopVariant[] = [];
  for (const asset of shortlist) {
    variants.push({
      playerIds: [target.playerId],
      assetIds: [asset.assetId],
    });
  }
  const pairPool = shortlist.slice(0, 2);
  if (pairPool.length === 2) {
    const first = pairPool[0];
    const second = pairPool[1];
    if (first !== undefined && second !== undefined) {
      variants.push({
        playerIds: [target.playerId],
        assetIds: [first.assetId, second.assetId],
      });
    }
  }
  return variants;
}

function partnerItemsFor(
  index: TradeLeagueIndex,
  partnerTeamId: string,
  shopTeamId: string,
): PartnerItem[] {
  const players = [...(index.playersByTeam.get(partnerTeamId) ?? [])].sort((left, right) =>
    compareIds(left.playerId, right.playerId),
  );
  const assets = [...(index.assetsByTeam.get(partnerTeamId) ?? [])].sort((left, right) =>
    compareIds(left.assetId, right.assetId),
  );
  const items: PartnerItem[] = [];
  for (const player of players) {
    items.push({
      kind: 'player',
      id: player.playerId,
      valueToPartner: playerTradeValue(index, player.playerId, partnerTeamId),
      valueToShop: playerTradeValue(index, player.playerId, shopTeamId),
      player,
      asset: null,
    });
  }
  for (const asset of assets) {
    items.push({
      kind: 'asset',
      id: asset.assetId,
      valueToPartner: draftAssetTradeValue(index, asset.assetId, partnerTeamId),
      valueToShop: draftAssetTradeValue(index, asset.assetId, shopTeamId),
      player: null,
      asset,
    });
  }
  return items;
}

function partnerCombos(items: readonly PartnerItem[]): PartnerCombo[] {
  const combos: PartnerCombo[] = [];

  const push = (chosen: readonly PartnerItem[]): void => {
    const playerIds: string[] = [];
    const assetIds: string[] = [];
    const valueToShopValues: number[] = [];
    for (const item of chosen) {
      if (item.kind === 'player') playerIds.push(item.id);
      else assetIds.push(item.id);
      valueToShopValues.push(item.valueToShop);
    }
    combos.push({
      items: chosen,
      playerIds,
      assetIds,
      valueToPartner: packageTradeValue(chosen.map((item) => item.valueToPartner)),
      valueToShop: packageTradeValue(valueToShopValues),
    });
  };

  push([]);
  for (let i = 0; i < items.length; i += 1) {
    const a = items[i];
    if (a === undefined) continue;
    push([a]);
    for (let j = i + 1; j < items.length; j += 1) {
      const b = items[j];
      if (b === undefined) continue;
      push([a, b]);
      for (let k = j + 1; k < items.length; k += 1) {
        const c = items[k];
        if (c === undefined) continue;
        push([a, b, c]);
      }
    }
  }
  return combos;
}

function validateTarget(index: TradeLeagueIndex, target: TradeShopTarget): void {
  if (!index.teamById.has(target.teamId)) {
    throw new Error(`trade finder: unknown team ${target.teamId}`);
  }
  if (target.kind === 'player') {
    const player = index.playerById.get(target.playerId);
    if (player === undefined || player.teamId !== target.teamId) {
      throw new Error(`trade finder: team ${target.teamId} does not own player ${target.playerId}`);
    }
    return;
  }
  const owner = index.assetOwnerById.get(target.assetId);
  if (owner === undefined || owner.teamId !== target.teamId) {
    throw new Error(
      `trade finder: team ${target.teamId} does not own draft asset ${target.assetId}`,
    );
  }
}

interface VariantSearchState {
  readonly bestByPartner: Map<string, CandidateOffer>;
  readonly filterOffer?: ((offer: TradeOffer) => boolean) | undefined;
  readonly filterCandidate?: ((input: TradeCandidateFilterInput) => boolean) | undefined;
}

function considerVariant(
  index: TradeLeagueIndex,
  target: TradeShopTarget,
  variant: ShopVariant,
  partnerData: ReadonlyMap<string, readonly PartnerCombo[]>,
  state: VariantSearchState,
): void {
  const shopTeamId = target.teamId;
  const outgoingShopValue = packageTradeValueForTeam(index, shopTeamId, {
    playerIds: variant.playerIds,
    assetIds: variant.assetIds,
  });
  const minReturn = Math.max(0, outgoingShopValue * TRADE_FINDER_MIN_REALISM_RETURN_RATIO);
  const maxReturn =
    outgoingShopValue > 0
      ? outgoingShopValue * TRADE_FINDER_MAX_REALISM_RETURN_RATIO
      : Number.POSITIVE_INFINITY;
  const shopAssetCount = variant.playerIds.length + variant.assetIds.length;

  const targetPlayer = target.kind === 'player' ? index.playerById.get(target.playerId) : undefined;
  const primeStarTarget =
    targetPlayer !== undefined && targetPlayer.age >= 26 && targetPlayer.overall >= 86;

  for (const partner of index.teams) {
    const partnerTeamId = partner.teamId;
    if (partnerTeamId === shopTeamId) continue;
    if (primeStarTarget && index.gmByTeam.get(partnerTeamId) === 'tank-commander') continue;
    const combos = partnerData.get(partnerTeamId) ?? [];
    const incomingToPartner: TradeAssetRefs = {
      playerIds: variant.playerIds,
      assetIds: variant.assetIds,
    };
    const incomingValueToPartner = packageTradeValueForTeam(
      index,
      partnerTeamId,
      incomingToPartner,
    );
    const maxAffordable = incomingValueToPartner / 0.84 + 0.01;

    for (const combo of combos) {
      if (combo.valueToPartner > maxAffordable) continue;
      if (combo.valueToShop + 1e-6 < minReturn) continue;
      if (combo.valueToShop > maxReturn) continue;
      const outgoingFromPartner: TradeAssetRefs = {
        playerIds: combo.playerIds,
        assetIds: combo.assetIds,
      };
      const partnerEvaluation = evaluateTeamTradeSide(
        index,
        partnerTeamId,
        incomingToPartner,
        outgoingFromPartner,
      );
      if (!partnerEvaluation.accepted) continue;

      const proposal = {
        sides: [
          {
            teamId: target.teamId,
            playerIds: [...variant.playerIds],
            assetIds: [...variant.assetIds],
          },
          {
            teamId: partner.teamId,
            playerIds: [...combo.playerIds],
            assetIds: [...combo.assetIds],
          },
        ],
      } as TradeProposal;
      const legality = validateTrade(index.snapshot, proposal);
      if (!legality.legal) continue;
      if (
        state.filterCandidate !== undefined &&
        !state.filterCandidate({
          target,
          proposal,
          partnerTeamId,
          partnerEvaluation,
        })
      ) {
        continue;
      }

      const reason = buildOfferReason(index, partnerTeamId, partnerEvaluation);
      const offerKey = canonicalJson({
        shopTeamId,
        partnerTeamId,
        proposal,
      });
      const offer: TradeOffer = {
        offerId: `offer-${hex32(fnv1a32(offerKey))}`,
        shopTeamId: franchiseIdSchema.parse(proposal.sides[0]?.teamId ?? shopTeamId),
        partnerTeamId: proposal.sides[1]?.teamId ?? partnerTeamId,
        partnerPersonality: partnerEvaluation.personality,
        proposal,
        returnValueToShopTeam: roundValue(combo.valueToShop),
        outgoingValueFromShopTeam: roundValue(outgoingShopValue),
        partnerIncomingValue: partnerEvaluation.incomingValue,
        partnerOutgoingValue: partnerEvaluation.outgoingValue,
        partnerAcceptanceThreshold: partnerEvaluation.threshold,
        reason,
      };
      if (state.filterOffer !== undefined && !state.filterOffer(offer)) continue;
      const score = roundValue(combo.valueToShop - outgoingShopValue);
      const existing = state.bestByPartner.get(partnerTeamId);
      const better =
        existing === undefined ||
        score > existing.score ||
        (score === existing.score &&
          offer.returnValueToShopTeam > existing.offer.returnValueToShopTeam) ||
        (score === existing.score &&
          offer.returnValueToShopTeam === existing.offer.returnValueToShopTeam &&
          shopAssetCount < existing.shopAssetCount) ||
        (score === existing.score &&
          offer.returnValueToShopTeam === existing.offer.returnValueToShopTeam &&
          shopAssetCount === existing.shopAssetCount &&
          compareIds(offer.offerId, existing.offer.offerId) < 0);
      if (better) {
        state.bestByPartner.set(partnerTeamId, {
          offer,
          score,
          shopAssetCount,
        });
      }
    }
  }
}

function sortedOffers(state: VariantSearchState, limit: number): TradeOffer[] {
  const candidates = [...state.bestByPartner.values()];
  candidates.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    if (right.offer.returnValueToShopTeam !== left.offer.returnValueToShopTeam) {
      return right.offer.returnValueToShopTeam - left.offer.returnValueToShopTeam;
    }
    if (left.shopAssetCount !== right.shopAssetCount) {
      return left.shopAssetCount - right.shopAssetCount;
    }
    const teamCompare = compareIds(left.offer.partnerTeamId, right.offer.partnerTeamId);
    if (teamCompare !== 0) return teamCompare;
    return compareIds(left.offer.offerId, right.offer.offerId);
  });
  return candidates.slice(0, limit).map((candidate) => tradeOfferSchema.parse(candidate.offer));
}

export function findTradeOffers(
  index: TradeLeagueIndex,
  target: TradeShopTarget,
  options: TradeFinderOptions = {},
): TradeOffer[] {
  validateTarget(index, target);
  const limit = Math.max(
    1,
    Math.min(TRADE_FINDER_DEFAULT_MAX_OFFERS, options.maxOffers ?? TRADE_FINDER_DEFAULT_MAX_OFFERS),
  );
  const partners = [...index.teams]
    .filter((team) => team.teamId !== target.teamId)
    .sort((left, right) => compareIds(left.teamId, right.teamId));
  const partnerData = new Map<string, readonly PartnerCombo[]>();
  for (const partner of partners) {
    const items = partnerItemsFor(index, partner.teamId, target.teamId);
    partnerData.set(partner.teamId, partnerCombos(items));
  }

  const state: VariantSearchState = {
    bestByPartner: new Map(),
    filterOffer: options.filterOffer,
    filterCandidate: options.filterCandidate,
  };
  considerVariant(index, target, baseVariantFor(target), partnerData, state);
  if (target.kind === 'player') {
    const player = index.playerById.get(target.playerId);
    const hasToxicSalary =
      player !== undefined &&
      (playerContractSurplusDollars(player, index.snapshot.seasonYear) < -5_000_000 ||
        playerTradeValue(index, target.playerId, target.teamId) <= 0);
    if (state.bestByPartner.size < 3 || hasToxicSalary) {
      for (const variant of sweetenerVariants(index, target)) {
        considerVariant(index, target, variant, partnerData, state);
      }
    }
  }
  return sortedOffers(state, limit);
}

export function shopTradePlayer(
  index: TradeLeagueIndex,
  teamId: string,
  playerId: string,
  options: TradeFinderOptions = {},
): TradeOffer[] {
  return findTradeOffers(index, { kind: 'player', teamId, playerId }, options);
}

export function shopTradeDraftAsset(
  index: TradeLeagueIndex,
  teamId: string,
  assetId: string,
  options: TradeFinderOptions = {},
): TradeOffer[] {
  return findTradeOffers(index, { kind: 'draft-asset', teamId, assetId }, options);
}

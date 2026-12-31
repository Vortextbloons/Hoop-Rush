import type { TradeDraftAsset, TradeOffer, TradePlayer, TradeProposal } from '@hoop-rush/data-contracts';
import { canonicalJson, fnv1a32, franchiseIdSchema, hex32, tradeOfferSchema } from '@hoop-rush/data-contracts';
import { compareIds } from '../domain/math.ts';
import { evaluateTeamTradeSide } from './gm.ts';
import { validateTrade } from './legality.ts';
import {
  TRADE_PACKAGE_DIMINISHING_WEIGHTS,
  draftAssetTradeValue,
  packageTradeValueForTeam,
  playerContractSurplusDollars,
  playerTradeValue,
  type TradeAssetRefs,
  type TradeLeagueIndex,
} from './valuation.ts';

export type TradeShopTarget =
  | { readonly kind: 'player'; readonly teamId: string; readonly playerId: string }
  | { readonly kind: 'draft-asset'; readonly teamId: string; readonly assetId: string };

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
  readonly valueToPartner: number;
  readonly valueToShop: number;
}

interface CandidateOffer {
  readonly offer: TradeOffer;
  readonly score: number;
  readonly shopAssetCount: number;
}

function roundValue(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function baseVariantFor(target: TradeShopTarget): ShopVariant {
  return target.kind === 'player' ? { playerIds: [target.playerId], assetIds: [] } : { playerIds: [], assetIds: [target.assetId] };
}

function sweetenerVariants(index: TradeLeagueIndex, target: TradeShopTarget): readonly ShopVariant[] {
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
  if (cheapestFirst !== undefined && !shortlist.some((asset) => asset.assetId === cheapestFirst.assetId)) {
    shortlist.push(cheapestFirst);
  }

  const variants: ShopVariant[] = [];
  for (const asset of shortlist) {
    variants.push({ playerIds: [target.playerId], assetIds: [asset.assetId] });
  }
  const pairPool = shortlist.slice(0, 2);
  if (pairPool.length === 2) {
    const first = pairPool[0];
    const second = pairPool[1];
    if (first !== undefined && second !== undefined) {
      variants.push({ playerIds: [target.playerId], assetIds: [first.assetId, second.assetId] });
    }
  }
  return variants;
}

function partnerItemsFor(index: TradeLeagueIndex, partnerTeamId: string, shopTeamId: string): PartnerItem[] {
  const players = [...(index.playersByTeam.get(partnerTeamId) ?? [])].sort((left, right) => compareIds(left.playerId, right.playerId));
  const assets = [...(index.assetsByTeam.get(partnerTeamId) ?? [])].sort((left, right) => compareIds(left.assetId, right.assetId));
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

/** packageTradeValue for up to three values, in identical arithmetic order. */
function packageOfThree(a: number, b: number, c: number): number {
  let total = 0;
  if (a < 0) total += a;
  if (b < 0) total += b;
  if (c < 0) total += c;
  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  for (const value of [a, b, c]) {
    if (value <= p3) continue;
    if (value > p1) {
      p3 = p2;
      p2 = p1;
      p1 = value;
    } else if (value > p2) {
      p3 = p2;
      p2 = value;
    } else {
      p3 = value;
    }
  }
  if (p1 > 0) total += p1 * (TRADE_PACKAGE_DIMINISHING_WEIGHTS[0] ?? 0);
  if (p2 > 0) total += p2 * (TRADE_PACKAGE_DIMINISHING_WEIGHTS[1] ?? 0);
  if (p3 > 0) total += p3 * (TRADE_PACKAGE_DIMINISHING_WEIGHTS[2] ?? 0);
  return roundValue(total);
}

function partnerCombos(items: readonly PartnerItem[]): PartnerCombo[] {
  const combos: PartnerCombo[] = [];

  const push = (chosen: readonly PartnerItem[]): void => {
    const first = chosen[0];
    const second = chosen[1];
    const third = chosen[2];
    combos.push({
      items: chosen,
      valueToPartner: packageOfThree(first?.valueToPartner ?? 0, second?.valueToPartner ?? 0, third?.valueToPartner ?? 0),
      valueToShop: packageOfThree(first?.valueToShop ?? 0, second?.valueToShop ?? 0, third?.valueToShop ?? 0),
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
  // Highest return first so a strong incumbent is found early and the
  // score prune in considerVariant can skip the long tail of combos.
  combos.sort(
    (left, right) =>
      right.valueToShop - left.valueToShop || left.items.length - right.items.length || right.valueToPartner - left.valueToPartner,
  );
  return combos;
}

const partnerComboCache = new WeakMap<TradeLeagueIndex, Map<string, Map<string, PartnerCombo[]>>>();

function partnerCombosFor(index: TradeLeagueIndex, shopTeamId: string, partnerTeamId: string): PartnerCombo[] {
  let byShopTeam = partnerComboCache.get(index);
  if (byShopTeam === undefined) {
    byShopTeam = new Map();
    partnerComboCache.set(index, byShopTeam);
  }
  let byPartner = byShopTeam.get(shopTeamId);
  if (byPartner === undefined) {
    byPartner = new Map();
    byShopTeam.set(shopTeamId, byPartner);
  }
  let combos = byPartner.get(partnerTeamId);
  if (combos === undefined) {
    combos = partnerCombos(partnerItemsFor(index, partnerTeamId, shopTeamId));
    byPartner.set(partnerTeamId, combos);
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
    throw new Error(`trade finder: team ${target.teamId} does not own draft asset ${target.assetId}`);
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
  const outgoingShopValue = packageTradeValueForTeam(index, shopTeamId, { playerIds: variant.playerIds, assetIds: variant.assetIds });
  const minReturn = Math.max(0, outgoingShopValue * TRADE_FINDER_MIN_REALISM_RETURN_RATIO);
  const maxReturn = outgoingShopValue > 0 ? outgoingShopValue * TRADE_FINDER_MAX_REALISM_RETURN_RATIO : Number.POSITIVE_INFINITY;
  const shopAssetCount = variant.playerIds.length + variant.assetIds.length;

  const targetPlayer = target.kind === 'player' ? index.playerById.get(target.playerId) : undefined;
  const primeStarTarget = targetPlayer !== undefined && targetPlayer.age >= 26 && targetPlayer.overall >= 86;

  for (const partner of index.teams) {
    const partnerTeamId = partner.teamId;
    if (partnerTeamId === shopTeamId) continue;
    if (primeStarTarget && index.gmByTeam.get(partnerTeamId) === 'tank-commander') continue;
    const combos = partnerData.get(partnerTeamId) ?? [];
    const incomingToPartner: TradeAssetRefs = { playerIds: variant.playerIds, assetIds: variant.assetIds };
    const incomingValueToPartner = packageTradeValueForTeam(index, partnerTeamId, incomingToPartner);
    const maxAffordable = incomingValueToPartner / 0.84 + 0.01;

    for (const combo of combos) {
      if (combo.valueToPartner > maxAffordable) continue;
      if (combo.valueToShop + 1e-6 < minReturn) continue;
      if (combo.valueToShop > maxReturn) continue;
      // Score-bound prune: the per-partner winner is ordered by (score,
      // return, asset count, offer id); combos strictly worse than the
      // stored best on the first three keys can never replace it, so skip
      // evaluation entirely. Full ties fall through to the offer-id check.
      const score = roundValue(combo.valueToShop - outgoingShopValue);
      const existing = state.bestByPartner.get(partnerTeamId);
      if (existing !== undefined && score < existing.score) continue;
      if (existing !== undefined && score === existing.score) {
        const returnValue = roundValue(combo.valueToShop);
        if (returnValue < existing.offer.returnValueToShopTeam) continue;
        if (returnValue === existing.offer.returnValueToShopTeam && shopAssetCount > existing.shopAssetCount) continue;
      }
      const comboPlayerIds: string[] = [];
      const comboAssetIds: string[] = [];
      for (const item of combo.items) {
        if (item.kind === 'player') comboPlayerIds.push(item.id);
        else comboAssetIds.push(item.id);
      }
      const outgoingFromPartner: TradeAssetRefs = { playerIds: comboPlayerIds, assetIds: comboAssetIds };
      const partnerEvaluation = evaluateTeamTradeSide(index, partnerTeamId, incomingToPartner, outgoingFromPartner);
      if (!partnerEvaluation.accepted) continue;

      const proposal = {
        sides: [
          { teamId: target.teamId, playerIds: [...variant.playerIds], assetIds: [...variant.assetIds] },
          { teamId: partner.teamId, playerIds: [...comboPlayerIds], assetIds: [...comboAssetIds] },
        ],
      } as TradeProposal;
      const legality = validateTrade(index.snapshot, proposal);
      if (!legality.legal) continue;
      if (state.filterCandidate !== undefined && !state.filterCandidate({ target, proposal, partnerTeamId, partnerEvaluation })) {
        continue;
      }

      const offerKey = canonicalJson({ shopTeamId, partnerTeamId, proposal });
      const offerId = `offer-${hex32(fnv1a32(offerKey))}`;
      const current = state.bestByPartner.get(partnerTeamId);
      if (
        current !== undefined &&
        score === current.score &&
        roundValue(combo.valueToShop) === current.offer.returnValueToShopTeam &&
        shopAssetCount === current.shopAssetCount &&
        compareIds(offerId, current.offer.offerId) >= 0
      ) {
        continue;
      }
      const offer: TradeOffer = {
        offerId,
        shopTeamId: franchiseIdSchema.parse(proposal.sides[0]?.teamId ?? shopTeamId),
        partnerTeamId: proposal.sides[1]?.teamId ?? partnerTeamId,
        partnerPersonality: partnerEvaluation.personality,
        proposal,
        returnValueToShopTeam: roundValue(combo.valueToShop),
        outgoingValueFromShopTeam: roundValue(outgoingShopValue),
        partnerIncomingValue: partnerEvaluation.incomingValue,
        partnerOutgoingValue: partnerEvaluation.outgoingValue,
        partnerAcceptanceThreshold: partnerEvaluation.threshold,
      };
      if (state.filterOffer !== undefined && !state.filterOffer(offer)) continue;
      state.bestByPartner.set(partnerTeamId, { offer, score, shopAssetCount });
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

export function findTradeOffers(index: TradeLeagueIndex, target: TradeShopTarget, options: TradeFinderOptions = {}): TradeOffer[] {
  validateTarget(index, target);
  const limit = Math.max(1, Math.min(TRADE_FINDER_DEFAULT_MAX_OFFERS, options.maxOffers ?? TRADE_FINDER_DEFAULT_MAX_OFFERS));
  const partners = [...index.teams]
    .filter((team) => team.teamId !== target.teamId)
    .sort((left, right) => compareIds(left.teamId, right.teamId));
  const partnerData = new Map<string, readonly PartnerCombo[]>();
  for (const partner of partners) {
    partnerData.set(partner.teamId, partnerCombosFor(index, target.teamId, partner.teamId));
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

export function shopTradePlayer(index: TradeLeagueIndex, teamId: string, playerId: string, options: TradeFinderOptions = {}): TradeOffer[] {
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

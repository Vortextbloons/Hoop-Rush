import type { TradeDraftAsset, TradeOffer, TradePlayer, TradeProposal } from '@hoop-rush/data-contracts';
import { canonicalJson, fnv1a32, franchiseIdSchema, hex32, tradeOfferSchema } from '@hoop-rush/data-contracts';
import { compareIds } from '../domain/math.ts';
import { evaluateTeamTradeSide } from './gm.ts';
import { isTradeProposalLegal } from './legality.ts';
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
  | { readonly kind: 'draft-asset'; readonly teamId: string; readonly assetId: string }
  /**
   * A bundle shopped as one package: the finder looks for partners who
   * accept exactly these players and picks together (no automatic
   * sweeteners added or pieces dropped). Used by the Trade Finder /
   * "shop package" flows where the user picks several pieces at once.
   */
  | { readonly kind: 'package'; readonly teamId: string; readonly playerIds: readonly string[]; readonly assetIds: readonly string[] };

export interface TradeCandidateFilterInput {
  readonly target: TradeShopTarget;
  readonly proposal: TradeProposal;
  readonly partnerTeamId: string;
  readonly partnerEvaluation: ReturnType<typeof evaluateTeamTradeSide>;
}

export interface TradeFinderOptions {
  readonly maxOffers?: number;
  readonly filterOffer?: (offer: TradeOffer) => boolean;
  /** Skip partner teams entirely before their trade packages are generated. */
  readonly filterPartner?: (partnerTeamId: string) => boolean;
  /**
   * Apply the position-depth partner filter (skip teams already starting an
   * equal-caliber player at the target's primary position, with
   * tier-upgrade/slide/cheap-spark exceptions). Opt-in: the user-facing
   * Universe shop enables it; AI-vs-AI market searches leave it off so
   * league trade volume is not throttled by fit filtering.
   */
  readonly depthFilter?: boolean;
  /**
   * Fast-path filter for callers that only need the candidate's proposal and
   * already-computed partner evaluation. Runs before offer metadata is built,
   * avoiding a second evaluation/legality pass per candidate.
   */
  readonly filterCandidate?: (input: TradeCandidateFilterInput) => boolean;
}

export const TRADE_FINDER_DEFAULT_MAX_OFFERS = 5;
export const TRADE_FINDER_MIN_REALISM_RETURN_RATIO = 0.4;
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
}

interface PartnerCombo {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly valueToPartner: number;
  readonly valueToShop: number;
}

interface PartnerBundle {
  readonly items: readonly PartnerItem[];
  readonly combos: readonly PartnerCombo[];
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

function dedupeIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

function baseVariantFor(target: TradeShopTarget): ShopVariant {
  if (target.kind === 'player') return { playerIds: [target.playerId], assetIds: [] };
  if (target.kind === 'package') {
    return { playerIds: dedupeIds(target.playerIds), assetIds: dedupeIds(target.assetIds) };
  }
  return { playerIds: [], assetIds: [target.assetId] };
}

function sweetenerVariants(index: TradeLeagueIndex, target: TradeShopTarget): readonly ShopVariant[] {
  if (target.kind !== 'player') return [];
  const player = index.playerById.get(target.playerId);
  if (player === undefined) return [];
  const surplus = playerContractSurplusDollars(player, index.snapshot.seasonYear);
  const valueToShop = playerTradeValue(index, target.playerId, target.teamId);
  if (surplus >= -5_000_000 && valueToShop > 0) return [];

  const frozen = index.snapshot.frozenPickAssetIds;
  const ownedAssets = [...(index.assetsByTeam.get(target.teamId) ?? [])]
    .filter((asset) => frozen === undefined || !frozen.includes(asset.assetId))
    .sort((left, right) => {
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
  const frozen = index.snapshot.frozenPickAssetIds;
  const players = [...(index.playersByTeam.get(partnerTeamId) ?? [])].sort((left, right) => compareIds(left.playerId, right.playerId));
  const assets = [...(index.assetsByTeam.get(partnerTeamId) ?? [])].sort((left, right) => compareIds(left.assetId, right.assetId));
  const items: PartnerItem[] = [];
  for (const player of players) {
    if (player.contract.noTradeClause === true) continue;
    items.push({
      kind: 'player',
      id: player.playerId,
      valueToPartner: playerTradeValue(index, player.playerId, partnerTeamId),
      valueToShop: playerTradeValue(index, player.playerId, shopTeamId),
    });
  }
  for (const asset of assets) {
    if (frozen !== undefined && frozen.includes(asset.assetId)) continue;
    items.push({
      kind: 'asset',
      id: asset.assetId,
      valueToPartner: draftAssetTradeValue(index, asset.assetId, partnerTeamId),
      valueToShop: draftAssetTradeValue(index, asset.assetId, shopTeamId),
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
  for (let index = 0; index < 3; index += 1) {
    const value = index === 0 ? a : index === 1 ? b : c;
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

function comboLength(combo: PartnerCombo): number {
  return combo.c >= 0 ? 3 : combo.b >= 0 ? 2 : combo.a >= 0 ? 1 : 0;
}

function partnerCombos(items: readonly PartnerItem[]): PartnerCombo[] {
  const combos: PartnerCombo[] = [];
  const push = (a: number, b: number, c: number): void => {
    const first = a >= 0 ? items[a] : undefined;
    const second = b >= 0 ? items[b] : undefined;
    const third = c >= 0 ? items[c] : undefined;
    combos.push({
      a,
      b,
      c,
      valueToPartner: packageOfThree(first?.valueToPartner ?? 0, second?.valueToPartner ?? 0, third?.valueToPartner ?? 0),
      valueToShop: packageOfThree(first?.valueToShop ?? 0, second?.valueToShop ?? 0, third?.valueToShop ?? 0),
    });
  };

  push(-1, -1, -1);
  for (let i = 0; i < items.length; i += 1) {
    push(i, -1, -1);
    for (let j = i + 1; j < items.length; j += 1) {
      push(i, j, -1);
      for (let k = j + 1; k < items.length; k += 1) {
        push(i, j, k);
      }
    }
  }
  // Highest return first so a strong incumbent is found early and the
  // score prune in considerVariant can skip the long tail of combos.
  combos.sort(
    (left, right) =>
      right.valueToShop - left.valueToShop || comboLength(left) - comboLength(right) || right.valueToPartner - left.valueToPartner,
  );
  return combos;
}

const partnerComboCache = new WeakMap<TradeLeagueIndex, Map<string, Map<string, PartnerBundle>>>();

function partnerCombosFor(index: TradeLeagueIndex, shopTeamId: string, partnerTeamId: string): PartnerBundle {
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
  let bundle = byPartner.get(partnerTeamId);
  if (bundle === undefined) {
    const items = partnerItemsFor(index, partnerTeamId, shopTeamId);
    bundle = { items, combos: partnerCombos(items) };
    byPartner.set(partnerTeamId, bundle);
  }
  return bundle;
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
  if (target.kind === 'package') {
    const variant = baseVariantFor(target);
    if (variant.playerIds.length + variant.assetIds.length === 0) {
      throw new Error(`trade finder: package target for team ${target.teamId} must include at least one player or draft asset`);
    }
    for (const playerId of variant.playerIds) {
      const player = index.playerById.get(playerId);
      if (player === undefined || player.teamId !== target.teamId) {
        throw new Error(`trade finder: team ${target.teamId} does not own player ${playerId}`);
      }
    }
    for (const assetId of variant.assetIds) {
      const owner = index.assetOwnerById.get(assetId);
      if (owner === undefined || owner.teamId !== target.teamId) {
        throw new Error(`trade finder: team ${target.teamId} does not own draft asset ${assetId}`);
      }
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

function comboRefs(items: readonly PartnerItem[], combo: PartnerCombo): TradeAssetRefs {
  const playerIds: string[] = [];
  const assetIds: string[] = [];
  const first = combo.a >= 0 ? items[combo.a] : undefined;
  if (first !== undefined) {
    if (first.kind === 'player') playerIds.push(first.id);
    else assetIds.push(first.id);
  }
  const second = combo.b >= 0 ? items[combo.b] : undefined;
  if (second !== undefined) {
    if (second.kind === 'player') playerIds.push(second.id);
    else assetIds.push(second.id);
  }
  const third = combo.c >= 0 ? items[combo.c] : undefined;
  if (third !== undefined) {
    if (third.kind === 'player') playerIds.push(third.id);
    else assetIds.push(third.id);
  }
  return { playerIds, assetIds };
}

function considerVariant(
  index: TradeLeagueIndex,
  target: TradeShopTarget,
  variant: ShopVariant,
  partnerData: ReadonlyMap<string, PartnerBundle>,
  state: VariantSearchState,
): void {
  const shopTeamId = target.teamId;
  const outgoingShopValue = packageTradeValueForTeam(index, shopTeamId, { playerIds: variant.playerIds, assetIds: variant.assetIds });
  const minReturn = Math.max(0, outgoingShopValue * TRADE_FINDER_MIN_REALISM_RETURN_RATIO);
  const maxReturn = outgoingShopValue > 0 ? outgoingShopValue * TRADE_FINDER_MAX_REALISM_RETURN_RATIO : Number.POSITIVE_INFINITY;
  const shopAssetCount = variant.playerIds.length + variant.assetIds.length;

  // Any prime star in the outgoing variant (the shopped player, or any
  // player inside a shopped package) keeps tank-commander GMs out.
  const primeStarTarget = variant.playerIds.some((playerId) => {
    const player = index.playerById.get(playerId);
    return player !== undefined && player.age >= 26 && player.overall >= 86;
  });

  for (const partner of index.teams) {
    const partnerTeamId = partner.teamId;
    if (partnerTeamId === shopTeamId) continue;
    if (primeStarTarget && index.gmByTeam.get(partnerTeamId) === 'tank-commander') continue;
    const bundle = partnerData.get(partnerTeamId);
    if (bundle === undefined) continue;
    const { items, combos } = bundle;
    const incomingToPartner: TradeAssetRefs = { playerIds: variant.playerIds, assetIds: variant.assetIds };
    const incomingValueToPartner = packageTradeValueForTeam(index, partnerTeamId, incomingToPartner);
    const maxAffordable = incomingValueToPartner / 0.84 + 0.01;

    // Combos are sorted by valueToShop descending: binary-search past combos
    // above the return ceiling, then scan until below the realism floor.
    let low = 0;
    let high = combos.length;
    if (maxReturn !== Number.POSITIVE_INFINITY) {
      while (low < high) {
        const mid = (low + high) >>> 1;
        if ((combos[mid]?.valueToShop ?? 0) > maxReturn) low = mid + 1;
        else high = mid;
      }
    }
    for (let comboIndex = low; comboIndex < combos.length; comboIndex += 1) {
      const combo = combos[comboIndex]!;
      // Combos are sorted by valueToShop descending, so once below the
      // realism return floor every remaining combo is too.
      if (combo.valueToShop + 1e-6 < minReturn) break;
      if (combo.valueToPartner > maxAffordable) continue;
      // Score-bound prune: the per-partner winner is ordered by (score,
      // return, asset count, offer id); combos strictly worse than the
      // stored best on the first three keys can never replace it. Because
      // valueToShop is nonincreasing, a strictly lower score or return can
      // stop the scan for this partner.
      const score = roundValue(combo.valueToShop - outgoingShopValue);
      const existing = state.bestByPartner.get(partnerTeamId);
      if (existing !== undefined) {
        if (score < existing.score) break;
        if (score === existing.score) {
          const returnValue = roundValue(combo.valueToShop);
          if (returnValue < existing.offer.returnValueToShopTeam) break;
          if (returnValue === existing.offer.returnValueToShopTeam && shopAssetCount > existing.shopAssetCount) continue;
        }
      }
      const outgoingFromPartner = comboRefs(items, combo);
      const proposal = {
        sides: [
          { teamId: target.teamId, playerIds: variant.playerIds, assetIds: variant.assetIds },
          { teamId: partner.teamId, playerIds: outgoingFromPartner.playerIds, assetIds: outgoingFromPartner.assetIds },
        ],
      } as TradeProposal;
      if (!isTradeProposalLegal(index.snapshot, proposal, undefined, true)) continue;
      const partnerEvaluation = evaluateTeamTradeSide(index, partnerTeamId, incomingToPartner, outgoingFromPartner, {
        incomingValue: incomingValueToPartner,
        outgoingValue: combo.valueToPartner,
      });
      if (!partnerEvaluation.accepted) continue;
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

/**
 * Position-depth fit for shopped players: a partner that already starts an
 * equal-caliber player at the target's primary position is skipped —
 * unless the target is a clear tier upgrade (+5 OVR over their incumbent),
 * can slide to another playable position where the partner is thin
 * (<68 OVR best), or is a cheap bench-spark rental (≤$3.5M, ≤76 OVR).
 * Smart fit, not a rigid lock: value-driven star consolidations and
 * smallball slides still surface.
 */
function partnerDepthCompatible(index: TradeLeagueIndex, targetPlayer: TradePlayer, partnerTeamId: string): boolean {
  const roster = index.playersByTeam.get(partnerTeamId) ?? [];
  const bestAt = (position: string): number =>
    Math.max(0, ...roster.filter((player) => player.positions.includes(position as never)).map((player) => player.overall));
  const primary = targetPlayer.primaryPosition ?? targetPlayer.positions[0] ?? 'SF';
  const partnerBest = bestAt(primary);
  if (partnerBest < targetPlayer.overall - 4) return true;
  if (targetPlayer.overall >= partnerBest + 5) return true;
  if (targetPlayer.positions.some((position) => position !== primary && bestAt(position) < 68)) return true;
  if (targetPlayer.contract.salaryDollars <= 3_500_000 && targetPlayer.overall <= 76) return true;
  return false;
}

export function findTradeOffers(index: TradeLeagueIndex, target: TradeShopTarget, options: TradeFinderOptions = {}): TradeOffer[] {
  validateTarget(index, target);
  if (target.kind === 'player') {
    const targetPlayer = index.playerById.get(target.playerId);
    if (targetPlayer?.contract.noTradeClause === true) return [];
  } else if (target.kind === 'package') {
    // A package containing an untouchable piece has no takers: a no-trade
    // clause player or a frozen pick poisons the exact bundle.
    const variant = baseVariantFor(target);
    if (variant.playerIds.some((playerId) => index.playerById.get(playerId)?.contract.noTradeClause === true)) return [];
    const frozen = index.snapshot.frozenPickAssetIds;
    if (frozen !== undefined && variant.assetIds.some((assetId) => frozen.includes(assetId))) return [];
  } else {
    const frozen = index.snapshot.frozenPickAssetIds;
    if (frozen !== undefined && frozen.includes(target.assetId)) return [];
  }
  const limit = Math.max(1, Math.min(TRADE_FINDER_DEFAULT_MAX_OFFERS, options.maxOffers ?? TRADE_FINDER_DEFAULT_MAX_OFFERS));
  const filterPartner = options.filterPartner;
  // Position-depth fit keys off the best player being shopped: the sole
  // target player, or the highest-overall player inside a package.
  const depthTarget = ((): TradePlayer | undefined => {
    if (options.depthFilter !== true) return undefined;
    const ids = target.kind === 'player' ? [target.playerId] : target.kind === 'package' ? dedupeIds(target.playerIds) : [];
    let best: TradePlayer | undefined;
    for (const id of ids) {
      const player = index.playerById.get(id);
      if (player !== undefined && (best === undefined || player.overall > best.overall)) best = player;
    }
    return best;
  })();
  const partners = [...index.teams]
    .filter((team) => team.teamId !== target.teamId && (filterPartner === undefined || filterPartner(team.teamId)))
    .filter((team) => depthTarget === undefined || partnerDepthCompatible(index, depthTarget, team.teamId))
    .sort((left, right) => compareIds(left.teamId, right.teamId));
  const partnerData = new Map<string, PartnerBundle>();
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

/**
 * Shops an exact outgoing package (players and/or picks together) and
 * returns partners who accept that precise bundle. Unlike the single-player
 * shop, no sweetener variants are added — the caller chose the pieces.
 */
export function shopTradePackage(
  index: TradeLeagueIndex,
  teamId: string,
  refs: TradeAssetRefs,
  options: TradeFinderOptions = {},
): TradeOffer[] {
  return findTradeOffers(index, { kind: 'package', teamId, playerIds: refs.playerIds, assetIds: refs.assetIds }, options);
}

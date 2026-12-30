import type {
  HotSeatDraftAsset,
  HotSeatIncomingTradeOffer,
  HotSeatPlayer,
  HotSeatState,
  HotSeatTradeEvaluationView,
  PlayerId,
  TradeProposal,
  TradeSide,
} from '@hoop-rush/data-contracts';
import { hotSeatPendingIncomingOffers } from '@hoop-rush/engine';
import {
  assetShortLabel,
  formatMoneyForScenario,
  formatSignedMoneyForScenario,
} from './hot-seat-presentation.js';

export const TRADE_GOLD = '#ffda46';

export type TradeVerdictTone =
  'empty' | 'incomplete' | 'pending' | 'approved' | 'declined' | 'illegal' | 'locked' | 'error';

export interface TradeVerdict {
  readonly tone: TradeVerdictTone;
  readonly label: string;
  readonly detail: string;
  readonly canExecute: boolean;
}

export interface TradeVerdictInput {
  readonly hasUserSide: boolean;
  readonly hasPartnerSide: boolean;
  readonly deadlineOpen: boolean;
  readonly evalBusy: boolean;
  readonly evalError: string | null;
  readonly evaluation: HotSeatTradeEvaluationView | null;
  readonly busy: boolean;
}

export interface TradeSalaryImpact {
  readonly currentSim: number;
  readonly projectedSim: number;
  readonly deltaSim: number;
}

export type TradeAssetLine =
  | {
      readonly kind: 'player';
      readonly id: string;
      readonly playerId: string | null;
      readonly label: string;
      readonly meta: string;
      readonly overall: number | null;
    }
  | {
      readonly kind: 'pick';
      readonly id: string;
      readonly label: string;
      readonly meta: string;
    };

export interface TradeProposalLines {
  readonly sent: readonly TradeAssetLine[];
  readonly received: readonly TradeAssetLine[];
  /** Team whose package the user receives (predecessor in the deal cycle). */
  readonly receivedFromTeamId: string | null;
}

export type TradeMarketWindowKey = 'quiet-early' | 'ramp-up' | 'deadline-week' | 'offseason';

export function tradeMarketWindowOf(input: {
  readonly phase: string;
  readonly completedRegularSlots: number;
  readonly tradeDeadlineSlot: number;
}): { readonly key: TradeMarketWindowKey; readonly label: string; readonly detail: string } {
  if (input.phase === 'options-extensions-fa') {
    return {
      key: 'offseason',
      label: 'Offseason market',
      detail: 'Post-free-agency deals are live on the wire.',
    };
  }
  if (input.phase !== 'regular-season') {
    return {
      key: 'quiet-early',
      label: 'Market quiet',
      detail: 'The phone tree wakes up with the season.',
    };
  }
  const slot = input.completedRegularSlots;
  const deadline = input.tradeDeadlineSlot;
  if (slot >= deadline) {
    return {
      key: 'deadline-week',
      label: 'Deadline passed',
      detail: 'The in-season window is shut.',
    };
  }
  if (slot >= deadline - 6) {
    return {
      key: 'deadline-week',
      label: 'Deadline week',
      detail: 'Phones are hot — rivals close or fold by the slot.',
    };
  }
  if (slot >= deadline - 13) {
    return {
      key: 'ramp-up',
      label: 'Ramp-up',
      detail: 'Buyers and sellers are starting to blink first.',
    };
  }
  return {
    key: 'quiet-early',
    label: 'Quiet early market',
    detail: 'Feelers and rumors — real frameworks take shape later.',
  };
}

export function incomingOfferExpiryLabel(offer: {
  readonly expiresSlot: number | null;
  readonly marketWindow: string;
}): string {
  if (offer.marketWindow === 'offseason' || offer.expiresSlot === null) {
    return 'Lapses when the offseason ends';
  }
  return `Expires after G${String(offer.expiresSlot)}`;
}

/**
 * Inbox offers that are actually live right now. The engine owns the
 * expiry and ownership rules (and the expiry-first ordering); derived
 * shop pitches are not included — those live on the trade block with
 * no clock.
 */
export function liveHotSeatIncomingOffers(run: HotSeatState): readonly HotSeatIncomingTradeOffer[] {
  // Legacy saves and partial test fixtures may omit the inbox entirely.
  if (!Array.isArray(run.incomingTradeOffers) || run.incomingTradeOffers.length === 0) return [];
  return hotSeatPendingIncomingOffers(run);
}

export type HotSeatOffseasonPrimaryAction =
  | { readonly kind: 'review-live-offers'; readonly count: number }
  | { readonly kind: 'continue-to-progression' }
  | { readonly kind: 'open-offseason' }
  | { readonly kind: 'start-offseason' }
  | { readonly kind: 'auto-complete' };

/**
 * Primary action for the options/extensions/free-agency phase. A completed
 * offseason can be held open by a just-landed live offer: while one is
 * live the only primary move is reviewing it (advancing first forfeits
 * it in the engine). Once it is answered — accepted, declined, or edited
 * into a settled counter — the completed session continues straight to
 * progression, wherever the user is standing in the hub.
 */
export function offseasonPrimaryActionOf(input: {
  readonly offseasonCompleted: boolean;
  readonly offseasonStarted: boolean;
  readonly liveOfferCount: number;
  readonly inOffseasonView: boolean;
}): HotSeatOffseasonPrimaryAction {
  if (input.liveOfferCount > 0) {
    return { kind: 'review-live-offers', count: input.liveOfferCount };
  }
  if (input.offseasonCompleted) return { kind: 'continue-to-progression' };
  if (!input.inOffseasonView) return { kind: 'open-offseason' };
  if (!input.offseasonStarted) return { kind: 'start-offseason' };
  return { kind: 'auto-complete' };
}

export const TRADE_BLOCK_TAG_LABELS: Readonly<Record<string, string>> = {
  untouchable: 'Untouchable',
  'franchise-core': 'Franchise core',
  available: 'Available',
  expiring: 'Expiring',
  'win-now-chip': 'Win-now chip',
  'rebuild-chip': 'Rebuild chip',
  sweetener: 'Sweetener',
  'salary-match': 'Salary match',
  'demand-watch': 'Demand watch',
  'rival-interest': 'Rival interest',
};

export function tradeBlockTagLabel(tag: string): string {
  return TRADE_BLOCK_TAG_LABELS[tag] ?? tag;
}

export type TradeHeadline =
  | { readonly kind: 'player'; readonly player: HotSeatPlayer; readonly selected: boolean }
  | { readonly kind: 'pick'; readonly asset: HotSeatDraftAsset; readonly selected: boolean }
  | null;

export function tradeSalaryImpact(
  currentSim: number,
  outgoingSim: number,
  incomingSim: number,
): TradeSalaryImpact {
  return {
    currentSim,
    projectedSim: Math.max(0, currentSim - outgoingSim + incomingSim),
    deltaSim: incomingSim - outgoingSim,
  };
}

export function formatSignedTradeMoney(
  simulationDollars: number,
  scenarioId: string | undefined,
): string {
  if (simulationDollars > 0) {
    return `+${formatMoneyForScenario(simulationDollars, scenarioId)}`;
  }
  return formatSignedMoneyForScenario(simulationDollars, scenarioId);
}

export function packageCountLabel(playerCount: number, assetCount: number): string {
  const players = `${String(playerCount)} player${playerCount === 1 ? '' : 's'}`;
  const picks = `${String(assetCount)} pick${assetCount === 1 ? '' : 's'}`;
  return `${players} · ${picks}`;
}

export function buildTradeSideLines(
  side: TradeSide,
  playerById: ReadonlyMap<PlayerId, HotSeatPlayer>,
  assetById: ReadonlyMap<string, HotSeatDraftAsset>,
  abbrOf: (id: string) => string,
  scenarioId: string | undefined,
): TradeAssetLine[] {
  const lines: TradeAssetLine[] = [];
  for (const playerId of side.playerIds) {
    const player = playerById.get(playerId);
    if (player === undefined) {
      lines.push({
        kind: 'player',
        id: playerId,
        playerId: null,
        label: playerId,
        meta: 'Player details unavailable',
        overall: null,
      });
      continue;
    }
    lines.push({
      kind: 'player',
      id: player.playerId,
      playerId: player.playerId,
      label: player.displayName,
      meta: `${player.positions.primary} · ${String(player.contract.yearsRemaining)}y · ${formatMoneyForScenario(
        player.contract.salaryDollars,
        scenarioId,
      )}`,
      overall: Math.round(player.summaryRatings.overallRating),
    });
  }
  for (const assetId of side.assetIds) {
    const asset = assetById.get(assetId);
    if (asset === undefined) {
      lines.push({
        kind: 'pick',
        id: assetId,
        label: assetId,
        meta: 'Draft asset details unavailable',
      });
      continue;
    }
    const kindLabel = asset.kind === 'swap' ? 'Pick swap' : 'Draft pick';
    lines.push({
      kind: 'pick',
      id: asset.pickId,
      label: assetShortLabel(asset, abbrOf),
      meta: `${kindLabel} · ${asset.protection}`,
    });
  }
  return lines;
}

export function tradeProposalLines(
  proposal: TradeProposal,
  userTeamId: string,
  playerById: ReadonlyMap<PlayerId, HotSeatPlayer>,
  assetById: ReadonlyMap<string, HotSeatDraftAsset>,
  abbrOf: (id: string) => string,
  scenarioId: string | undefined,
): TradeProposalLines {
  const userIndex = proposal.sides.findIndex((side) => side.teamId === userTeamId);
  const userSide = userIndex >= 0 ? proposal.sides[userIndex] : undefined;
  const predecessor =
    userIndex >= 0
      ? proposal.sides[(userIndex - 1 + proposal.sides.length) % proposal.sides.length]
      : undefined;
  if (userSide === undefined || predecessor === undefined) {
    return { sent: [], received: [], receivedFromTeamId: null };
  }
  return {
    sent: buildTradeSideLines(userSide, playerById, assetById, abbrOf, scenarioId),
    received: buildTradeSideLines(predecessor, playerById, assetById, abbrOf, scenarioId),
    receivedFromTeamId: predecessor.teamId,
  };
}

export function offerValueDelta(offer: {
  readonly returnValueToShopTeam: number;
  readonly outgoingValueFromShopTeam: number;
}): number {
  return offer.returnValueToShopTeam - offer.outgoingValueFromShopTeam;
}

export function sortOffersByValue<
  T extends {
    readonly returnValueToShopTeam: number;
    readonly outgoingValueFromShopTeam: number;
  },
>(offers: readonly T[]): T[] {
  return [...offers].sort((left, right) => offerValueDelta(right) - offerValueDelta(left));
}

export function headlineAssetFor(
  roster: readonly HotSeatPlayer[],
  selectedPlayerIds: readonly string[],
  assets: readonly HotSeatDraftAsset[],
  selectedAssetIds: readonly string[],
): TradeHeadline {
  const selectedPlayer = selectedPlayerIds
    .map((id) => roster.find((player) => player.playerId === id))
    .find((player): player is HotSeatPlayer => player !== undefined);
  if (selectedPlayer !== undefined) {
    return { kind: 'player', player: selectedPlayer, selected: true };
  }
  const selectedAsset = selectedAssetIds
    .map((id) => assets.find((asset) => asset.pickId === id))
    .find((asset): asset is HotSeatDraftAsset => asset !== undefined);
  if (selectedAsset !== undefined) {
    return { kind: 'pick', asset: selectedAsset, selected: true };
  }
  const bestPlayer = roster.reduce<HotSeatPlayer | null>((best, player) => {
    if (best === null) return player;
    return player.summaryRatings.overallRating > best.summaryRatings.overallRating ? player : best;
  }, null);
  if (bestPlayer !== null) {
    return { kind: 'player', player: bestPlayer, selected: false };
  }
  const firstAsset = assets[0];
  if (firstAsset !== undefined) {
    return { kind: 'pick', asset: firstAsset, selected: false };
  }
  return null;
}

export function tradeVerdictOf(input: TradeVerdictInput): TradeVerdict {
  if (input.evalError !== null) {
    return {
      tone: 'error',
      label: 'Review failed',
      detail: 'Retry the evaluation to check legality and the rival GM’s response.',
      canExecute: false,
    };
  }
  if (!input.hasUserSide && !input.hasPartnerSide) {
    return {
      tone: 'empty',
      label: 'Build a two-sided deal',
      detail: 'Add at least one player or pick from each team to open the trade ledger.',
      canExecute: false,
    };
  }
  if (!input.hasUserSide) {
    return {
      tone: 'incomplete',
      label: 'Your side is empty',
      detail: 'Add a player or pick from your board to send out.',
      canExecute: false,
    };
  }
  if (!input.hasPartnerSide) {
    return {
      tone: 'incomplete',
      label: 'Waiting on the return',
      detail: 'Add a player or pick from your trade partner’s board.',
      canExecute: false,
    };
  }
  if (input.evalBusy) {
    return {
      tone: 'pending',
      label: 'Trade committee reviewing',
      detail: 'Checking CBA legality and the rival GM’s value threshold.',
      canExecute: false,
    };
  }
  const evaluation = input.evaluation;
  if (!input.deadlineOpen) {
    let detail =
      'You can keep planning this package, but it cannot be executed until the window opens.';
    if (evaluation !== null && !evaluation.legal) {
      detail = 'The trade window is locked, and this package also has rule violations below.';
    } else if (evaluation !== null && !evaluation.partnerAccepted) {
      detail = 'The trade window is locked, and the partner also rejects this package as built.';
    }
    return { tone: 'locked', label: 'Trade window locked', detail, canExecute: false };
  }
  if (evaluation === null) {
    return {
      tone: 'pending',
      label: 'Preparing review',
      detail: 'The trade committee will check this package automatically in a moment.',
      canExecute: false,
    };
  }
  if (!evaluation.legal) {
    return {
      tone: 'illegal',
      label: 'Trade is illegal',
      detail: 'Fix every rule violation below before this deal can be submitted.',
      canExecute: false,
    };
  }
  if (!evaluation.partnerAccepted) {
    return {
      tone: 'declined',
      label: 'Partner rejects this package',
      detail: 'Improve the return or ask for a counter-offer from the rival GM.',
      canExecute: false,
    };
  }
  if (!evaluation.acceptedByAll) {
    return {
      tone: 'declined',
      label: 'Not accepted by both sides',
      detail: 'Both front offices must approve the package before it can be executed.',
      canExecute: false,
    };
  }
  return {
    tone: 'approved',
    label: 'Both sides approve',
    detail: 'The package is legal and accepted. Review the ledger and execute when ready.',
    canExecute: !input.busy,
  };
}

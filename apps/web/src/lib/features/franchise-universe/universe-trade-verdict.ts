import type {
  UniverseDraftAsset,
  UniversePlayer,
  UniverseTeamTradeEvaluationView,
  UniverseTradeEvaluationView,
  PlayerId,
  TradeProposal,
  TradeSide,
} from '@hoop-rush/data-contracts';
import type { TradeVerdictView } from '#lib/components/basketball/trade/trade-view.ts';
import { shoppingListForTeam } from '@hoop-rush/engine';
import type { UniverseState } from '@hoop-rush/data-contracts';
import { assetShortLabel, teamColorsOf } from './universe-presentation.js';
import { playerTradePieceOf, type TradeAssetLine, type TradeProposalLines, type TradeSideLineExtras } from './universe-trade-pieces.ts';

export interface TradeVerdictInput {
  readonly hasUserSide: boolean;
  readonly hasPartnerSide: boolean;
  readonly deadlineOpen: boolean;
  readonly evalBusy: boolean;
  readonly evalError: string | null;
  readonly evaluation: UniverseTradeEvaluationView | null;
  readonly busy: boolean;
}

export function buildTradeSideLines(
  side: TradeSide,
  playerById: ReadonlyMap<PlayerId, UniversePlayer>,
  assetById: ReadonlyMap<string, UniverseDraftAsset>,
  abbrOf: (id: string) => string,
  scenarioId: string | undefined,
  extras: TradeSideLineExtras = {},
): TradeAssetLine[] {
  const lines: TradeAssetLine[] = [];
  for (const playerId of side.playerIds) {
    const player = playerById.get(playerId);
    if (player === undefined) {
      lines.push({ kind: 'player', id: playerId, playerId: null, label: playerId, meta: 'Player details unavailable', overall: null });
      continue;
    }
    const piece = playerTradePieceOf(player, scenarioId, [], null, {
      includeContractTags: true,
      statLine: extras.statLineByPlayerId?.get(player.playerId) ?? null,
    });
    lines.push({
      kind: 'player',
      id: player.playerId,
      playerId: player.playerId,
      label: piece.label,
      meta: piece.meta,
      overall: piece.overall,
      appearance: player.appearance,
      tags: piece.tags,
      statLine: piece.statLine,
      locked: piece.locked,
      lockLabel: piece.lockLabel,
    });
  }
  for (const assetId of side.assetIds) {
    const asset = assetById.get(assetId);
    if (asset === undefined) {
      lines.push({ kind: 'pick', id: assetId, label: assetId, meta: 'Draft asset details unavailable' });
      continue;
    }
    const kindLabel = asset.kind === 'swap' ? 'Pick swap' : 'Draft pick';
    const clubId = asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId;
    lines.push({
      kind: 'pick',
      id: asset.pickId,
      label: assetShortLabel(asset, abbrOf),
      meta: `${kindLabel} · ${asset.protection}`,
      round: asset.round,
      draftYear: asset.draftYear,
      pickKind: asset.kind === 'swap' ? 'swap' : 'pick',
      accentColor: teamColorsOf(clubId).primary,
    });
  }
  return lines;
}

export function tradeProposalLines(
  proposal: TradeProposal,
  userTeamId: string,
  playerById: ReadonlyMap<PlayerId, UniversePlayer>,
  assetById: ReadonlyMap<string, UniverseDraftAsset>,
  abbrOf: (id: string) => string,
  scenarioId: string | undefined,
  extras: TradeSideLineExtras = {},
): TradeProposalLines {
  const userIndex = proposal.sides.findIndex((side) => side.teamId === userTeamId);
  const userSide = userIndex >= 0 ? proposal.sides[userIndex] : undefined;
  const predecessor = userIndex >= 0 ? proposal.sides[(userIndex - 1 + proposal.sides.length) % proposal.sides.length] : undefined;
  if (userSide === undefined || predecessor === undefined) {
    return { sent: [], received: [], receivedFromTeamId: null };
  }
  return {
    sent: buildTradeSideLines(userSide, playerById, assetById, abbrOf, scenarioId, extras),
    received: buildTradeSideLines(predecessor, playerById, assetById, abbrOf, scenarioId, extras),
    receivedFromTeamId: predecessor.teamId,
  };
}

export function offerValueDelta(offer: { readonly returnValueToShopTeam: number; readonly outgoingValueFromShopTeam: number }): number {
  return offer.returnValueToShopTeam - offer.outgoingValueFromShopTeam;
}

export function sortOffersByValue<T extends { readonly returnValueToShopTeam: number; readonly outgoingValueFromShopTeam: number }>(
  offers: readonly T[],
): T[] {
  return [...offers].sort((left, right) => offerValueDelta(right) - offerValueDelta(left));
}
/**
 * The partner GM's specific ask when a package is short: derived from
 * their actual shopping list (engine derivation over their roster) and
 * what this package sends them — a lead guard, real shooting, size, a
 * first nearer the draft, or relief from extra salary years. Turns a
 * bare rejection into a negotiation the user can act on.
 */
export function partnerAskOf(
  run: UniverseState,
  proposal: TradeProposal | null,
  evaluation: UniverseTradeEvaluationView | null,
): string | null {
  if (proposal === null || evaluation === null || evaluation.partner === null || evaluation.partner.accepted) return null;
  const partnerTeamId = evaluation.partner.teamId;
  const partnerIndex = proposal.sides.findIndex((side) => side.teamId === partnerTeamId);
  if (partnerIndex < 0) return null;
  const predecessor = proposal.sides[(partnerIndex - 1 + proposal.sides.length) % proposal.sides.length];
  if (predecessor === undefined) return null;
  const playerById = new Map(run.players.map((player) => [player.playerId, player]));
  const incoming = predecessor.playerIds
    .map((playerId) => playerById.get(playerId))
    .filter((player): player is UniversePlayer => player !== undefined);
  const incomingAssets = predecessor.assetIds
    .map((assetId) => run.draftAssets.find((asset) => asset.pickId === assetId))
    .filter((asset): asset is UniverseDraftAsset => asset !== undefined);
  const needs = shoppingListForTeam(run, partnerTeamId).needs;
  const partnerTeam = run.teams.find((team) => team.teamId === partnerTeamId);

  if (needs.includes('ballhandler') && !incoming.some((player) => player.positions.playable.includes('PG'))) {
    return `They'd need a lead guard coming back — their creation column is bare.`;
  }
  if (needs.includes('wing-shooter') && !incoming.some((player) => player.detailedRatings.threePoint >= 66)) {
    return `They'd need real shooting coming back — spacing is the ask.`;
  }
  if (
    (needs.includes('rim-protector') || needs.includes('glass-cleaner')) &&
    !incoming.some((player) => player.positions.playable.includes('C') || player.positions.playable.includes('PF'))
  ) {
    return `They'd need size up front coming back — the frontcourt is thin.`;
  }
  if (incomingAssets.length === 0 && partnerTeam?.gmPersonality === 'tank-commander') {
    return `We're looking for a first closer to the ${String(run.seasonYear + 2)} draft.`;
  }
  if (
    incoming.length > 0 &&
    incoming.every((player) => player.contract.yearsRemaining >= 3) &&
    partnerTeam?.gmPersonality === 'tank-commander'
  ) {
    return `We won't take on another year of salary without a sweetener.`;
  }
  if (needs.length > 0 && incomingAssets.length === 0 && incoming.length === 0) {
    return `They'd need a player or a pick coming back — right now the return is empty.`;
  }
  return null;
}

export function tradeVerdictOf(input: TradeVerdictInput): TradeVerdictView {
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
    let detail = 'You can keep planning this package, but it cannot be executed until the window opens.';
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

/** One team's payroll before a proposal and projected after it lands. */
export interface TradeCapLineView {
  readonly teamId: string;
  readonly beforeDollars: number;
  readonly afterDollars: number;
  readonly deltaDollars: number;
}

/** Display-ready cap line with the team label already resolved. */
export interface TradeCapLineDisplay {
  readonly label: string;
  readonly beforeDollars: number;
  readonly afterDollars: number;
  readonly deltaDollars: number;
}

/**
 * Payroll before/after for every side of a proposal, in proposal order.
 * Incoming salary follows the deal cycle: side `i` receives its
 * predecessor's players, mirroring the engine's legality accounting.
 */
export function tradeCapLinesOf(
  proposal: TradeProposal,
  payrollOf: (teamId: string) => number,
  salaryOf: (playerId: string) => number | undefined,
): TradeCapLineView[] {
  const salarySum = (ids: readonly string[]): number => ids.reduce((sum, id) => sum + (salaryOf(id) ?? 0), 0);
  return proposal.sides.map((side, index) => {
    const predecessor = proposal.sides[(index - 1 + proposal.sides.length) % proposal.sides.length];
    const outgoing = salarySum(side.playerIds);
    const incoming = predecessor === undefined ? 0 : salarySum(predecessor.playerIds);
    const before = payrollOf(side.teamId);
    return {
      teamId: side.teamId,
      beforeDollars: before,
      afterDollars: Math.max(0, before - outgoing + incoming),
      deltaDollars: incoming - outgoing,
    };
  });
}

/**
 * How close a rival GM is to accepting, from the engine's own numbers:
 * `pct` is the share of the partner's demand the package meets. It reaches
 * 100 exactly when the gap closes; vetoes are reported separately because
 * no return clears them. Only the share is surfaced — never the underlying
 * trade values themselves.
 */
export interface TradePartnerClosenessView {
  readonly teamId: string;
  readonly accepted: boolean;
  readonly hasVetoes: boolean;
  readonly vetoes: readonly string[];
  readonly pct: number;
}

export function tradePartnerClosenessOf(team: UniverseTeamTradeEvaluationView | null): TradePartnerClosenessView | null {
  if (team === null) return null;
  const requiredIncomingValue = Math.max(0, team.outgoingValue + team.requiredNetGain);
  const incomingValue = Math.max(0, team.incomingValue);
  const rawPct = requiredIncomingValue > 0 ? (incomingValue / requiredIncomingValue) * 100 : incomingValue > 0 ? 100 : 0;
  return {
    teamId: team.teamId,
    accepted: team.accepted,
    hasVetoes: team.vetoes.length > 0,
    vetoes: team.vetoes,
    pct: Math.min(100, Math.max(0, rawPct)),
  };
}

export interface TradeBlockerView {
  readonly teamId: string | null;
  readonly message: string;
}

/**
 * Everything stopping a package right now — CBA violations first, then
 * rival-GM vetoes — deduplicated so the deal tray can list each reason
 * once, in the words the engine produced it.
 */
export function tradeEvaluationBlockersOf(evaluation: UniverseTradeEvaluationView | null): TradeBlockerView[] {
  if (evaluation === null) return [];
  const seen = new Set<string>();
  const blockers: TradeBlockerView[] = [];
  const push = (teamId: string | null, message: string): void => {
    if (seen.has(message)) return;
    seen.add(message);
    blockers.push({ teamId, message });
  };
  for (const violation of evaluation.violations) push(violation.teamId, violation.message);
  for (const team of [evaluation.partner, ...evaluation.others]) {
    if (team === null) continue;
    for (const veto of team.vetoes) push(team.teamId, veto);
  }
  return blockers;
}

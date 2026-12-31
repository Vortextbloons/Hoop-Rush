import type { UniverseState, TradeProposal } from '@hoop-rush/data-contracts';
import { evaluateTeamTradeSide } from '../trade/gm.ts';
import { tradePredecessorIndex } from '../trade/legality.ts';
import type { TradeLeagueIndex } from '../trade/valuation.ts';
import {
  draftAssetTradeValue,
  neutralPackageTradeValue,
  playerTradeValue,
} from '../trade/valuation.ts';
import { toTradeLeagueIndex } from './projections.ts';
import {
  UNIVERSE_TRADE_GAIN_RATIO_LIMIT,
  UNIVERSE_YOUNG_CORE_MAX_AGE,
  UNIVERSE_YOUNG_CORE_MIN_OVERALL,
  UNIVERSE_YOUNG_CORE_MIN_RETURN_RATIO,
} from './trade-tools.ts';

export interface UniverseTeamTradeAcceptance {
  readonly teamId: string;
  readonly accepted: boolean;
  readonly netGain: number;
  readonly incomingRawValue: number;
  readonly outgoingRawValue: number;
  readonly gainRatio: number | null;
  readonly fleecing: boolean;
  readonly fleeced: boolean;
  readonly youngCoreBlocked: boolean;
  readonly reasons: readonly string[];
}

export function _rawPackageValueFor(
  index: ReturnType<typeof toTradeLeagueIndex>,
  evaluatingTeamId: string,
  refs: { readonly playerIds: readonly string[]; readonly assetIds: readonly string[] },
): number {
  let total = 0;
  for (const playerId of refs.playerIds) {
    total += playerTradeValue(index, playerId, evaluatingTeamId);
  }
  for (const assetId of refs.assetIds) {
    total += draftAssetTradeValue(index, assetId, evaluatingTeamId);
  }
  return total;
}

/**
 * Single Hot Seat partner-acceptance evaluation shared by shop offers,
 * legal counters, and AI-vs-AI execution. `accepted` is the shared GM
 * evaluation (thresholds and vetoes). The raw-value safeguards use
 * undiminished per-team values: `fleecing` means this team receives more
 * than 1.6x what it sends in raw value, `fleeced` is the mirror image, and
 * `youngCoreBlocked` means the team is sending a player aged 23 or younger
 * at 85+ overall for under 75% of that player's raw value to the sender.
 * Callers decide which flags block: rival-facing offers filter out fleeced
 * partners, fleecing returns, and young-core dumps, while a user may still
 * freely overpay (a low gain ratio for the user is never itself a block).
 */
function incomingSideFor(
  proposal: TradeProposal,
  sideIndex: number,
): TradeProposal['sides'][number] | undefined {
  return proposal.sides[tradePredecessorIndex(proposal.sides.length, sideIndex)];
}

export function _teamTradeAcceptanceWithIndex(
  index: ReturnType<typeof toTradeLeagueIndex>,
  proposal: TradeProposal,
  teamId: string,
): UniverseTeamTradeAcceptance | null {
  const sideIndex = proposal.sides.findIndex((side) => side.teamId === teamId);
  if (sideIndex < 0) return null;
  const side = proposal.sides[sideIndex];
  const other = incomingSideFor(proposal, sideIndex);
  if (side === undefined || other === undefined) return null;
  const evaluation = evaluateTeamTradeSide(
    index,
    teamId,
    { playerIds: other.playerIds, assetIds: other.assetIds },
    { playerIds: side.playerIds, assetIds: side.assetIds },
  );
  const incomingRawValue = _rawPackageValueFor(index, teamId, other);
  const outgoingRawValue = _rawPackageValueFor(index, teamId, side);
  const gainRatio = outgoingRawValue > 0 ? incomingRawValue / outgoingRawValue : null;
  const fleecing = gainRatio !== null && gainRatio > UNIVERSE_TRADE_GAIN_RATIO_LIMIT;
  const fleeced = gainRatio !== null && gainRatio < 1 / UNIVERSE_TRADE_GAIN_RATIO_LIMIT;
  let youngCoreBlocked = false;
  for (const playerId of side.playerIds) {
    const player = index.playerById.get(playerId);
    if (player === undefined) continue;
    if (
      player.age > UNIVERSE_YOUNG_CORE_MAX_AGE ||
      player.overall < UNIVERSE_YOUNG_CORE_MIN_OVERALL
    ) {
      continue;
    }
    const playerValue = playerTradeValue(index, playerId, teamId);
    if (playerValue > 0 && incomingRawValue < playerValue * UNIVERSE_YOUNG_CORE_MIN_RETURN_RATIO) {
      youngCoreBlocked = true;
    }
  }
  const reasons: string[] = [...evaluation.vetoes];
  if (fleecing) reasons.push('Raw return exceeds 1.6x the outgoing raw value.');
  if (fleeced) reasons.push('Raw return is below 0.625x the outgoing raw value.');
  if (youngCoreBlocked) reasons.push('Young franchise player moved below 75% of his raw value.');
  return {
    teamId,
    accepted: evaluation.accepted,
    netGain: evaluation.netGain,
    incomingRawValue,
    outgoingRawValue,
    gainRatio,
    fleecing,
    fleeced,
    youngCoreBlocked,
    reasons,
  };
}

export function universeTeamTradeAcceptance(
  state: UniverseState,
  proposal: TradeProposal,
  teamId: string,
): UniverseTeamTradeAcceptance | null {
  return _teamTradeAcceptanceWithIndex(toTradeLeagueIndex(state), proposal, teamId);
}

/** Acceptance for one team against a prebuilt index (AI market searches reuse one index). */
export function universeTeamTradeAcceptanceForIndex(
  index: TradeLeagueIndex,
  proposal: TradeProposal,
  teamId: string,
): UniverseTeamTradeAcceptance | null {
  return _teamTradeAcceptanceWithIndex(index, proposal, teamId);
}

/** Per-team Hot Seat acceptance for every side of a (possibly three-team) proposal. */
export function universeAllTradeAcceptances(
  state: UniverseState,
  proposal: TradeProposal,
): UniverseTeamTradeAcceptance[] {
  const index = toTradeLeagueIndex(state);
  const acceptances: UniverseTeamTradeAcceptance[] = [];
  for (const side of proposal.sides) {
    const acceptance = _teamTradeAcceptanceWithIndex(index, proposal, side.teamId);
    if (acceptance !== null) acceptances.push(acceptance);
  }
  return acceptances;
}

/**
 * Neutral fairness band for AI-generated deals. Each side's incoming
 * package, valued without any personality distortion, must be worth
 * between 78% and 128% of what it sends out. The raw-value safeguards
 * (0.625x-1.6x) stay as the outer anti-fleecing rail for user-negotiated
 * trades; this tighter band is what stops the AI from manufacturing deals
 * that only "work" because two GMs price the same assets wildly
 * differently (a win-now GM pricing firsts at 60 cents on the dollar
 * against a tank pricing them at 145).
 */
export const UNIVERSE_AI_TRADE_NEUTRAL_MIN_RATIO = 0.78;
export const UNIVERSE_AI_TRADE_NEUTRAL_MAX_RATIO = 1.28;

/** Neutral incoming/outgoing ratio per side, or null when outgoing value is not positive. */
export function _neutralTradeRatiosForIndex(
  index: ReturnType<typeof toTradeLeagueIndex>,
  proposal: TradeProposal,
): (number | null)[] {
  return proposal.sides.map((side, sideIndex) => {
    const incoming = incomingSideFor(proposal, sideIndex);
    if (incoming === undefined) return null;
    try {
      const outgoingValue = neutralPackageTradeValue(index, side);
      if (!(outgoingValue > 0)) return null;
      const incomingValue = neutralPackageTradeValue(index, incoming);
      return incomingValue / outgoingValue;
    } catch {
      // Refs outside the snapshot (e.g. picks beyond the valuation window)
      // cannot be neutral-priced; the remaining safeguards still apply.
      return null;
    }
  });
}

export function _passesNeutralFairnessForIndex(
  index: ReturnType<typeof toTradeLeagueIndex>,
  proposal: TradeProposal,
  minRatio: number = UNIVERSE_AI_TRADE_NEUTRAL_MIN_RATIO,
  maxRatio: number = UNIVERSE_AI_TRADE_NEUTRAL_MAX_RATIO,
): boolean {
  for (const ratio of _neutralTradeRatiosForIndex(index, proposal)) {
    if (ratio === null) continue;
    if (ratio < minRatio || ratio > maxRatio) return false;
  }
  return true;
}

export function universePartnerTradeAcceptance(
  state: UniverseState,
  proposal: TradeProposal,
): UniverseTeamTradeAcceptance | null {
  const userSide = proposal.sides.find((side) => side.teamId === state.userTeamId);
  const partnerSide = proposal.sides.find((side) => side.teamId !== state.userTeamId);
  if (userSide === undefined || partnerSide === undefined) return null;
  return universeTeamTradeAcceptance(state, proposal, partnerSide.teamId);
}

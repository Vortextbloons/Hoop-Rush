import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  hotSeatTradeBlockSchema,
  hotSeatTradeCounterSchema,
  tradeProposalSchema,
  type HotSeatCommandRejection,
  type HotSeatDraftAsset,
  type HotSeatState,
  type HotSeatTradeBlock,
  type HotSeatTradeCounter,
  type HotSeatTradeShopTarget,
  type PlayerId,
  type TradeOffer,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { evaluateTeamTradeSide, evaluateTradeProposal } from '../../trade/gm.ts';
import { validateTrade } from '../../trade/legality.ts';
import {
  findTradeOffers,
  shopTradeDraftAsset,
  shopTradePlayer,
  type TradeShopTarget,
} from '../../trade/finder.ts';
import {
  draftAssetTradeValue,
  playerContractSurplusDollars,
  playerTradeValue,
} from '../../trade/valuation.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { hotSeatLedgerEntryId } from './seeds.ts';
import { compareIds, round1 } from './util.ts';

function assetShortLabel(asset: HotSeatDraftAsset): string {
  const round = asset.round === 1 ? '1st' : '2nd';
  if (asset.kind === 'swap') {
    return `${String(asset.draftYear)} ${round}-round swap (${asset.protection})`;
  }
  return `${String(asset.draftYear)} ${round}-round pick (${asset.protection})`;
}

function shopTargetFor(
  target:
    | { readonly kind: 'player'; readonly id: string }
    | { readonly kind: 'draft-asset'; readonly id: string },
  teamId: string,
): TradeShopTarget {
  if (target.kind === 'player') {
    return { kind: 'player', teamId, playerId: target.id };
  }
  return { kind: 'draft-asset', teamId, assetId: target.id };
}

export const HOT_SEAT_TRADE_OFFSEASON_ROSTER_MIN = 5;
export const HOT_SEAT_TRADE_ROSTER_MAX = HOT_SEAT_MAX_ROSTER_SIZE;

/**
 * Post-trade roster bounds for the trade window in `phase`. In-season
 * trades must leave every roster at the shared season bounds
 * (8-12) so no team plays shorthanded. Offseason consolidation may
 * dip to five because next-season setup refills every roster to the
 * shared minimum before the next season; the maximum always applies.
 */
export function hotSeatTradeRosterBoundsForPhase(phase: HotSeatState['phase']): {
  readonly min: number;
  readonly max: number;
} {
  return {
    min:
      phase === 'options-extensions-fa'
        ? HOT_SEAT_TRADE_OFFSEASON_ROSTER_MIN
        : HOT_SEAT_MIN_ROSTER_SIZE,
    max: HOT_SEAT_TRADE_ROSTER_MAX,
  };
}
export const HOT_SEAT_TRADE_GAIN_RATIO_LIMIT = 1.6;
export const HOT_SEAT_YOUNG_CORE_MAX_AGE = 23;
export const HOT_SEAT_YOUNG_CORE_MIN_OVERALL = 85;
export const HOT_SEAT_YOUNG_CORE_MIN_RETURN_RATIO = 0.75;

export interface HotSeatTeamTradeAcceptance {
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

function rawPackageValueFor(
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
function teamTradeAcceptanceWithIndex(
  index: ReturnType<typeof toTradeLeagueIndex>,
  proposal: TradeProposal,
  teamId: string,
): HotSeatTeamTradeAcceptance | null {
  const sideIndex = proposal.sides.findIndex((side) => side.teamId === teamId);
  if (sideIndex < 0) return null;
  const side = proposal.sides[sideIndex];
  const other = proposal.sides[1 - sideIndex];
  if (side === undefined || other === undefined) return null;
  const evaluation = evaluateTeamTradeSide(
    index,
    teamId,
    { playerIds: other.playerIds, assetIds: other.assetIds },
    { playerIds: side.playerIds, assetIds: side.assetIds },
  );
  const incomingRawValue = rawPackageValueFor(index, teamId, other);
  const outgoingRawValue = rawPackageValueFor(index, teamId, side);
  const gainRatio = outgoingRawValue > 0 ? incomingRawValue / outgoingRawValue : null;
  const fleecing = gainRatio !== null && gainRatio > HOT_SEAT_TRADE_GAIN_RATIO_LIMIT;
  const fleeced = gainRatio !== null && gainRatio < 1 / HOT_SEAT_TRADE_GAIN_RATIO_LIMIT;
  let youngCoreBlocked = false;
  for (const playerId of side.playerIds) {
    const player = index.playerById.get(playerId);
    if (player === undefined) continue;
    if (
      player.age > HOT_SEAT_YOUNG_CORE_MAX_AGE ||
      player.overall < HOT_SEAT_YOUNG_CORE_MIN_OVERALL
    ) {
      continue;
    }
    const playerValue = playerTradeValue(index, playerId, teamId);
    if (playerValue > 0 && incomingRawValue < playerValue * HOT_SEAT_YOUNG_CORE_MIN_RETURN_RATIO) {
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

export function hotSeatTeamTradeAcceptance(
  state: HotSeatState,
  proposal: TradeProposal,
  teamId: string,
): HotSeatTeamTradeAcceptance | null {
  return teamTradeAcceptanceWithIndex(toTradeLeagueIndex(state), proposal, teamId);
}

export function hotSeatPartnerTradeAcceptance(
  state: HotSeatState,
  proposal: TradeProposal,
): HotSeatTeamTradeAcceptance | null {
  const userSide = proposal.sides.find((side) => side.teamId === state.userTeamId);
  const partnerSide = proposal.sides.find((side) => side.teamId !== state.userTeamId);
  if (userSide === undefined || partnerSide === undefined) return null;
  return hotSeatTeamTradeAcceptance(state, proposal, partnerSide.teamId);
}

export interface HotSeatTradeViolation {
  readonly code: string;
  readonly teamId: string | null;
  readonly message: string;
}

export interface HotSeatRosterCountAfterTrade {
  readonly teamId: string;
  readonly count: number;
}

/**
 * Pure Hot Seat trade verdict shared by preview, shop offers, counters,
 * and execution. `rejection` is the first gate `executeHotSeatTrade`
 * would reject on (in execution precedence order) and `executable` is
 * true exactly when execution would accept; `reasons` and `violations`
 * list every applicable gate failure for display. `legal` folds the
 * generic salary/structural legality together with the Hot Seat trade
 * window and post-trade roster bounds; `partnerAccepted` is the
 * partner's effective acceptance for execution (generic GM acceptance
 * minus the fleeced, young-core, and user-fleecing safeguards), so
 * `legal && partnerAccepted` holds exactly when the deal is
 * executable. A user who voluntarily overpays is never blocked for
 * that alone: only the user *fleecing* the partner (raw return above
 * the gain-ratio limit) blocks.
 */
export interface HotSeatTradeVerdict {
  readonly executable: boolean;
  readonly legal: boolean;
  readonly genericLegal: boolean;
  readonly partnerAccepted: boolean;
  readonly partnerTeamId: string | null;
  readonly violations: readonly HotSeatTradeViolation[];
  readonly reasons: readonly string[];
  readonly rejection: HotSeatCommandRejection | null;
  readonly userAcceptance: HotSeatTeamTradeAcceptance | null;
  readonly partnerAcceptance: HotSeatTeamTradeAcceptance | null;
  readonly rosterCountsAfter: readonly HotSeatRosterCountAfterTrade[];
}

function hotSeatTradePhaseRejection(state: HotSeatState): HotSeatCommandRejection | null {
  if (state.phase === 'regular-season') {
    if (state.season.completedRegularSlots >= state.header.tradeDeadlineSlot) {
      return {
        code: 'trade-deadline-passed',
        message: `Trade deadline passed at slot ${String(state.header.tradeDeadlineSlot)}; trades reopen in the offseason.`,
      };
    }
    return null;
  }
  if (state.phase !== 'options-extensions-fa') {
    return {
      code: 'trade-locked',
      message: `Trades are locked during ${state.phase}.`,
    };
  }
  return null;
}

function rosterCountsAfterTrade(
  state: HotSeatState,
  proposal: TradeProposal,
  index: ReturnType<typeof toTradeLeagueIndex>,
): HotSeatRosterCountAfterTrade[] {
  const counts = new Map<string, number>();
  for (const team of state.teams) {
    counts.set(team.teamId, index.playersByTeam.get(team.teamId)?.length ?? 0);
  }
  for (const [side, otherSide] of [
    [proposal.sides[0], proposal.sides[1]],
    [proposal.sides[1], proposal.sides[0]],
  ] as const) {
    counts.set(
      side.teamId,
      (counts.get(side.teamId) ?? 0) - side.playerIds.length + otherSide.playerIds.length,
    );
  }
  return [...counts.entries()].map(([teamId, count]) => ({ teamId, count }));
}

function hotSeatTradeVerdictWithIndex(
  state: HotSeatState,
  proposal: TradeProposal,
  index: ReturnType<typeof toTradeLeagueIndex>,
): HotSeatTradeVerdict {
  const legality = validateTrade(index.snapshot, proposal);
  const phaseRejection = hotSeatTradePhaseRejection(state);
  const userSide = proposal.sides.find((side) => side.teamId === state.userTeamId);
  const partnerSide = proposal.sides.find((side) => side.teamId !== state.userTeamId);
  const partnerTeamId = partnerSide?.teamId ?? null;
  const partnerName =
    partnerTeamId === null
      ? 'Partner'
      : (state.teams.find((team) => team.teamId === partnerTeamId)?.displayName ?? partnerTeamId);
  const refsExist = proposal.sides.every(
    (side) =>
      side.playerIds.every((playerId) => index.playerById.has(playerId)) &&
      side.assetIds.every((assetId) => index.assetById.has(assetId)),
  );
  const partnerAcceptance =
    refsExist && partnerSide !== undefined
      ? teamTradeAcceptanceWithIndex(index, proposal, partnerSide.teamId)
      : null;
  const userAcceptance =
    refsExist && userSide !== undefined
      ? teamTradeAcceptanceWithIndex(index, proposal, state.userTeamId)
      : null;
  const rosterCountsAfter = rosterCountsAfterTrade(state, proposal, index);
  const rosterBounds = hotSeatTradeRosterBoundsForPhase(state.phase);
  const rosterViolations = rosterCountsAfter.filter(
    (entry) => entry.count < rosterBounds.min || entry.count > rosterBounds.max,
  );
  const rosterMessage = (entry: HotSeatRosterCountAfterTrade): string =>
    `Trade would leave ${entry.teamId} with ${String(entry.count)} players (needs ${String(rosterBounds.min)}-${String(rosterBounds.max)}).`;

  const fleecedMessage =
    partnerAcceptance?.fleeced === true
      ? `${partnerName} rejects the package: raw return is below 0.625x the outgoing raw value.`
      : null;
  const youngCoreMessage =
    partnerAcceptance?.youngCoreBlocked === true
      ? `${partnerName} will not move a young franchise cornerstone for under 75% of his raw value.`
      : null;
  const userFleecingMessage =
    userAcceptance?.fleecing === true
      ? `Trade rejected: it would fleece ${partnerName} (your raw return exceeds 1.6x what you send).`
      : null;
  const partnerRejectionMessage =
    partnerAcceptance !== null && !partnerAcceptance.accepted
      ? (partnerAcceptance.reasons[0] ?? `${partnerName} rejected the trade package.`)
      : null;

  const sidesMessage =
    userSide === undefined || partnerSide === undefined
      ? 'Trade needs your team and one partner team.'
      : null;

  let rejection: HotSeatCommandRejection | null = phaseRejection;
  if (rejection === null && sidesMessage !== null) {
    rejection = { code: 'trade-invalid', message: sidesMessage };
  }
  if (rejection === null && !legality.legal) {
    rejection = {
      code: 'trade-illegal',
      message: legality.violations[0]?.message.slice(0, 320) ?? 'Trade is not legal.',
    };
  }
  if (rejection === null && (partnerAcceptance === null || userAcceptance === null)) {
    rejection = {
      code: 'trade-invalid',
      message: sidesMessage ?? 'Trade needs your team and one partner team.',
    };
  }
  if (rejection === null && partnerAcceptance?.fleeced === true && fleecedMessage !== null) {
    rejection = { code: 'trade-partner-fleeced', message: fleecedMessage };
  }
  if (
    rejection === null &&
    partnerAcceptance?.youngCoreBlocked === true &&
    youngCoreMessage !== null
  ) {
    rejection = { code: 'trade-young-core-blocked', message: youngCoreMessage };
  }
  if (rejection === null && userAcceptance?.fleecing === true && userFleecingMessage !== null) {
    rejection = { code: 'trade-user-fleecing', message: userFleecingMessage };
  }
  if (rejection === null && partnerRejectionMessage !== null) {
    rejection = { code: 'trade-rejected', message: partnerRejectionMessage.slice(0, 320) };
  }
  const firstRosterViolation = rosterViolations[0];
  if (rejection === null && firstRosterViolation !== undefined) {
    rejection = {
      code: 'trade-roster-invalid',
      message: rosterMessage(firstRosterViolation),
    };
  }

  const reasons: string[] = [];
  const addReason = (message: string | null): void => {
    if (message !== null && !reasons.includes(message)) reasons.push(message.slice(0, 320));
  };
  addReason(phaseRejection?.message ?? null);
  addReason(sidesMessage);
  for (const violation of legality.violations) addReason(violation.message);
  addReason(fleecedMessage);
  addReason(youngCoreMessage);
  addReason(userFleecingMessage);
  addReason(partnerRejectionMessage);
  for (const entry of rosterViolations) addReason(rosterMessage(entry));

  const violations: HotSeatTradeViolation[] = legality.violations.map((violation) => ({
    code: violation.code,
    teamId: violation.teamId,
    message: violation.message.slice(0, 320),
  }));
  if (phaseRejection !== null) {
    violations.push({
      code: phaseRejection.code,
      teamId: null,
      message: phaseRejection.message.slice(0, 320),
    });
  }
  if (sidesMessage !== null) {
    violations.push({ code: 'trade-invalid', teamId: null, message: sidesMessage });
  }
  if (fleecedMessage !== null) {
    violations.push({
      code: 'trade-partner-fleeced',
      teamId: partnerTeamId,
      message: fleecedMessage.slice(0, 320),
    });
  }
  if (youngCoreMessage !== null) {
    violations.push({
      code: 'trade-young-core-blocked',
      teamId: partnerTeamId,
      message: youngCoreMessage.slice(0, 320),
    });
  }
  if (userFleecingMessage !== null) {
    violations.push({
      code: 'trade-user-fleecing',
      teamId: state.userTeamId,
      message: userFleecingMessage.slice(0, 320),
    });
  }
  for (const entry of rosterViolations) {
    violations.push({
      code: 'trade-roster-invalid',
      teamId: entry.teamId,
      message: rosterMessage(entry).slice(0, 320),
    });
  }

  return {
    executable: rejection === null,
    legal:
      legality.legal &&
      phaseRejection === null &&
      sidesMessage === null &&
      rosterViolations.length === 0,
    genericLegal: legality.legal,
    partnerAccepted:
      partnerAcceptance?.accepted === true &&
      !partnerAcceptance.fleeced &&
      !partnerAcceptance.youngCoreBlocked &&
      userAcceptance?.fleecing !== true,
    partnerTeamId,
    violations,
    reasons,
    rejection,
    userAcceptance,
    partnerAcceptance,
    rosterCountsAfter,
  };
}

export function hotSeatTradeVerdict(
  state: HotSeatState,
  proposal: TradeProposal,
): HotSeatTradeVerdict {
  return hotSeatTradeVerdictWithIndex(state, proposal, toTradeLeagueIndex(state));
}

function hotSeatCandidateFilter(
  state: HotSeatState,
  index: ReturnType<typeof toTradeLeagueIndex>,
  options: { readonly partnerTeamId?: string } = {},
): (input: {
  readonly proposal: TradeProposal;
  readonly partnerTeamId: string;
  readonly partnerEvaluation: ReturnType<typeof evaluateTeamTradeSide>;
}) => boolean {
  const bounds = hotSeatTradeRosterBoundsForPhase(state.phase);
  const phaseLocked = hotSeatTradePhaseRejection(state) !== null;
  const baseCounts = new Map<string, number>();
  const invalidBaseline = new Set<string>();
  for (const team of state.teams) {
    const count = index.playersByTeam.get(team.teamId)?.length ?? 0;
    baseCounts.set(team.teamId, count);
    if (count < bounds.min || count > bounds.max) invalidBaseline.add(team.teamId);
  }
  const ratioLimit = HOT_SEAT_TRADE_GAIN_RATIO_LIMIT;
  const minRatio = 1 / ratioLimit;
  const youngReturnRatio = HOT_SEAT_YOUNG_CORE_MIN_RETURN_RATIO;
  return ({ proposal, partnerTeamId, partnerEvaluation }) => {
    if (phaseLocked) return false;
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
    const partnerUserCount =
      (baseCounts.get(state.userTeamId) ?? 0) -
      userSide.playerIds.length +
      partnerSide.playerIds.length;
    if (partnerUserCount < bounds.min || partnerUserCount > bounds.max) return false;
    const partnerCount =
      (baseCounts.get(partnerTeamId) ?? 0) -
      partnerSide.playerIds.length +
      userSide.playerIds.length;
    if (partnerCount < bounds.min || partnerCount > bounds.max) return false;

    const partnerIncomingRaw = rawPackageValueFor(index, partnerTeamId, userSide);
    const partnerOutgoingRaw = rawPackageValueFor(index, partnerTeamId, partnerSide);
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

    const userAndIncomingRaw = rawPackageValueFor(index, state.userTeamId, partnerSide);
    const userOutgoingRaw = rawPackageValueFor(index, state.userTeamId, userSide);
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
  const phaseLocked = hotSeatTradePhaseRejection(state) !== null;
  if (target.kind === 'player') {
    const player = index.playerById.get(target.playerId);
    if (player === undefined || player.teamId !== state.userTeamId) {
      throw new Error(`hot seat trade: ${target.playerId} is not on your roster`);
    }
    if (phaseLocked) return [];
    return shopTradePlayer(index, state.userTeamId, target.playerId, {
      maxOffers,
      filterCandidate: hotSeatCandidateFilter(state, index),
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
    filterCandidate: hotSeatCandidateFilter(state, index),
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

function hotSeatIncomingTradeOffersWithIndex(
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
      const key = `${offer.partnerTeamId}:${offer.proposal.sides[0].playerIds.join(',')}:${offer.proposal.sides[1].playerIds.join(',')}:${offer.proposal.sides[1].assetIds.join(',')}`;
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
  return hotSeatIncomingTradeOffersWithIndex(state, toTradeLeagueIndex(state), options);
}

export function hotSeatTradeBlock(state: HotSeatState): HotSeatTradeBlock {
  const index = toTradeLeagueIndex(state);
  const roster = [...(index.playersByTeam.get(state.userTeamId) ?? [])].sort(
    (left, right) => right.overall - left.overall || compareIds(left.playerId, right.playerId),
  );
  const assets = [...(index.assetsByTeam.get(state.userTeamId) ?? [])].sort((left, right) =>
    compareIds(left.assetId, right.assetId),
  );
  const hotSeatAssets = new Map(state.draftAssets.map((asset) => [asset.pickId, asset]));
  return hotSeatTradeBlockSchema.parse({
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
    })),
    assets: assets.map((asset) => {
      const source = hotSeatAssets.get(asset.assetId);
      const label = source === undefined ? asset.assetId : assetShortLabel(source);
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
      };
    }),
    incomingOffers: hotSeatIncomingTradeOffersWithIndex(state, index, { maxOffers: 5 }),
  });
}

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
    if (asset !== undefined) parts.push(assetShortLabel(asset));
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
  const partnerSide = proposal.sides[1 - userSideIndex];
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
    if (!hotSeatTradeVerdictWithIndex(state, input.proposal, index).executable) return;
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

  const originalPartnerAccepted = hotSeatTradeVerdictWithIndex(
    state,
    proposal,
    index,
  ).partnerAccepted;

  const targets: Array<{ kind: 'player' | 'draft-asset'; id: string }> = [
    ...userSide.playerIds.map((id) => ({ kind: 'player' as const, id })),
    ...userSide.assetIds.map((id) => ({ kind: 'draft-asset' as const, id })),
  ];
  const partnerOffers: TradeOffer[] = [];
  for (const target of targets) {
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
      offers = findTradeOffers(index, shopTargetFor(target, state.userTeamId), {
        maxOffers: 5,
        filterCandidate: hotSeatCandidateFilter(state, index, {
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
      const nextSides = [
        {
          teamId: userSide.teamId,
          playerIds: [...userSide.playerIds, ...(extra.kind === 'player' ? [extra.id] : [])],
          assetIds: [...userSide.assetIds, ...(extra.kind === 'asset' ? [extra.id] : [])],
        },
        {
          teamId: partnerSide.teamId,
          playerIds: [...partnerSide.playerIds],
          assetIds: [...partnerSide.assetIds],
        },
      ] as TradeProposal['sides'];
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
  }
  return counters.slice(0, maxCounters);
}

export function hotSeatUserTradeEvaluation(
  state: HotSeatState,
  proposal: TradeProposal,
): ReturnType<typeof evaluateTeamTradeSide> | null {
  const index = toTradeLeagueIndex(state);
  const userSide = proposal.sides.find((side) => side.teamId === state.userTeamId);
  const partnerSide = proposal.sides.find((side) => side.teamId !== state.userTeamId);
  if (userSide === undefined || partnerSide === undefined) return null;
  return evaluateTeamTradeSide(
    index,
    state.userTeamId,
    { playerIds: partnerSide.playerIds, assetIds: partnerSide.assetIds },
    { playerIds: userSide.playerIds, assetIds: userSide.assetIds },
  );
}

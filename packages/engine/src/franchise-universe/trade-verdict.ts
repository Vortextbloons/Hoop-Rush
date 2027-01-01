import { teamNameOf } from './systems/util.ts';
import { UNIVERSE_TWO_WAY_MAX } from '@hoop-rush/data-contracts';
import type { UniverseCommandRejection, UniverseState, TradeProposal } from '@hoop-rush/data-contracts';
import { tradeIncomingRefs, validateTrade } from '../trade/legality.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { universeHardCapViolationMessage, universeTeamPayrollDollars } from './hard-cap.ts';
import { rosterSlotOf } from './roster.ts';
import { universeTradeRosterBoundsForPhase } from './trade-tools.ts';
import { _standardSlotCounts, _twoWayCounts } from './trade-support.ts';
import { _teamTradeAcceptanceWithIndex } from './trade-acceptance.ts';
import type { UniverseTeamTradeAcceptance } from './trade-acceptance.ts';
import { rebuildRushProtectedPlayers } from './variants/rebuild-rush/protection.ts';
import { rebuildRushTradeRestrictionViolations } from './variants/rebuild-rush/restrictions.ts';

export interface UniverseTradeViolation {
  readonly code: string;
  readonly teamId: string | null;
  readonly message: string;
}

export interface UniverseRosterCountAfterTrade {
  readonly teamId: string;
  readonly count: number;
}

/**
 * Pure Hot Seat trade verdict shared by preview, shop offers, counters,
 * and execution. `rejection` is the first gate `executeUniverseTrade`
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
export interface UniverseTradeVerdict {
  readonly executable: boolean;
  readonly legal: boolean;
  readonly genericLegal: boolean;
  readonly partnerAccepted: boolean;
  readonly partnerTeamId: string | null;
  readonly violations: readonly UniverseTradeViolation[];
  readonly reasons: readonly string[];
  readonly rejection: UniverseCommandRejection | null;
  readonly userAcceptance: UniverseTeamTradeAcceptance | null;
  readonly partnerAcceptance: UniverseTeamTradeAcceptance | null;
  readonly partnerAcceptances: readonly UniverseTeamTradeAcceptance[];
  readonly rosterCountsAfter: readonly UniverseRosterCountAfterTrade[];
}

export function _universeTradePhaseRejection(state: UniverseState): UniverseCommandRejection | null {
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
    return { code: 'trade-locked', message: `Trades are locked during ${state.phase}.` };
  }
  return null;
}

function rosterCountsAfterTrade(
  state: UniverseState,
  proposal: TradeProposal,
  index: ReturnType<typeof toTradeLeagueIndex>,
): UniverseRosterCountAfterTrade[] {
  void index;
  const counts = _standardSlotCounts(state);
  const slotByPlayer = new Map(state.players.map((player) => [player.playerId as string, rosterSlotOf(player)]));
  const standardDelta = (playerIds: readonly string[]): number =>
    playerIds.filter((playerId) => slotByPlayer.get(playerId) !== 'two-way').length;
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    if (side === undefined) continue;
    const incoming = tradeIncomingRefs(proposal, sideIndex);
    counts.set(side.teamId, (counts.get(side.teamId) ?? 0) - standardDelta(side.playerIds) + standardDelta(incoming.playerIds));
  }
  return [...counts.entries()].map(([teamId, count]) => ({ teamId, count }));
}

function twoWayCountsAfterTrade(state: UniverseState, proposal: TradeProposal): Map<string, number> {
  const counts = _twoWayCounts(state);
  const slotByPlayer = new Map(state.players.map((player) => [player.playerId as string, rosterSlotOf(player)]));
  const twoWayDelta = (playerIds: readonly string[]): number =>
    playerIds.filter((playerId) => slotByPlayer.get(playerId) === 'two-way').length;
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    if (side === undefined) continue;
    const incoming = tradeIncomingRefs(proposal, sideIndex);
    counts.set(side.teamId, (counts.get(side.teamId) ?? 0) - twoWayDelta(side.playerIds) + twoWayDelta(incoming.playerIds));
  }
  return counts;
}

export interface TradePayrollSnapshot {
  readonly salaryByPlayer: ReadonlyMap<string, number>;
  readonly payrollByTeam: ReadonlyMap<string, number>;
}

/** One-pass salary/payroll sums for repeated verdict checks over an unchanged state. */
export function tradePayrollSnapshotOf(state: UniverseState): TradePayrollSnapshot {
  const salaryByPlayer = new Map<string, number>();
  const payrollByTeam = new Map<string, number>();
  for (const player of state.players) {
    salaryByPlayer.set(player.playerId, player.contract.salaryDollars);
    payrollByTeam.set(player.teamId, (payrollByTeam.get(player.teamId) ?? 0) + player.contract.salaryDollars);
  }
  for (const buyout of state.buyouts) {
    if (buyout.seasonKey !== state.seasonKey) continue;
    payrollByTeam.set(buyout.teamId, (payrollByTeam.get(buyout.teamId) ?? 0) + buyout.dueThisSeasonDollars);
  }
  return { salaryByPlayer, payrollByTeam };
}

/**
 * December-15 rule (NBA-style): a player signed this season
 * (`signedSeasonKey` === current season) cannot be traded until slot
 * {@link RECENTLY_SIGNED_TRADE_LOCK_SLOT} of the regular season. Offseason
 * sign-and-trade remains a designed feature and is not gated here; the
 * lock only applies while the regular season is live and early.
 */
export const RECENTLY_SIGNED_TRADE_LOCK_SLOT = 25;

export function _recentlySignedLockViolations(
  state: UniverseState,
  proposal: TradeProposal,
  slot: number,
): UniverseTradeViolation[] {
  if (state.phase !== 'regular-season' || slot >= RECENTLY_SIGNED_TRADE_LOCK_SLOT) return [];
  // Opening-day rosters are grandfathered: at creation every contract is
  // stamped with the starting season key synthetically, so the lock would
  // freeze the entire league until slot 25 of season 1. From the first
  // rollover onward, signedSeasonKey marks real in-save signings.
  if (state.seasonYear <= state.header.startedSeasonYear) return [];
  const playerById = new Map(state.players.map((player) => [String(player.playerId), player]));
  const violations: UniverseTradeViolation[] = [];
  for (const side of proposal.sides) {
    for (const playerId of side.playerIds) {
      const player = playerById.get(String(playerId));
      if (player === undefined || player.contract.signedSeasonKey !== state.seasonKey) continue;
      violations.push({
        code: 'recently-signed-lock',
        teamId: String(player.teamId),
        message: `${player.displayName} signed this season and cannot be traded until slot ${String(RECENTLY_SIGNED_TRADE_LOCK_SLOT)} (December-15 rule).`,
      });
    }
  }
  return violations;
}

export function _hardCapViolationsForProposal(
  state: UniverseState,
  proposal: TradeProposal,
  payroll?: TradePayrollSnapshot,
): UniverseTradeViolation[] {
  const violations: UniverseTradeViolation[] = [];
  const salaryOf = (playerId: string): number =>
    payroll?.salaryByPlayer.get(playerId) ?? state.players.find((player) => player.playerId === playerId)?.contract.salaryDollars ?? 0;
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    if (side === undefined) continue;
    const incoming = tradeIncomingRefs(proposal, sideIndex);
    const outgoingSalary = side.playerIds.reduce((sum, id) => sum + salaryOf(id), 0);
    const incomingSalary = incoming.playerIds.reduce((sum, id) => sum + salaryOf(id), 0);
    const projectedPayrollDollars =
      (payroll?.payrollByTeam.get(side.teamId) ?? universeTeamPayrollDollars(state, side.teamId)) - outgoingSalary + incomingSalary;
    const message = universeHardCapViolationMessage(state, side.teamId, projectedPayrollDollars);
    if (message !== null) {
      violations.push({ code: 'hard-cap-exceeded', teamId: side.teamId, message });
    }
  }
  return violations;
}

export function _universeTradeVerdictWithIndex(
  state: UniverseState,
  proposal: TradeProposal,
  index: ReturnType<typeof toTradeLeagueIndex>,
): UniverseTradeVerdict {
  const legality = validateTrade(index.snapshot, proposal);
  const phaseRejection = _universeTradePhaseRejection(state);
  const userSide = proposal.sides.find((side) => side.teamId === state.userTeamId);
  const partnerSides = proposal.sides.filter((side) => side.teamId !== state.userTeamId);
  const partnerSide = partnerSides[0];
  const partnerTeamId = partnerSide?.teamId ?? null;
  const partnerName = partnerTeamId === null ? 'Partner' : teamNameOf(state, partnerTeamId);
  const hardCapViolations = _hardCapViolationsForProposal(state, proposal);
  const recentlySignedViolations = _recentlySignedLockViolations(state, proposal, state.season.completedRegularSlots);
  const protectedOutgoingViolations =
    userSide === undefined || partnerSides.length === 0
      ? []
      : rebuildRushProtectedPlayers(state)
          .filter((entry) => entry.tradeBlocked && userSide.playerIds.some((playerId) => String(playerId) === entry.playerId))
          .map((entry) => ({
            code: 'challenge-player-protected',
            teamId: state.userTeamId as string,
            message: `${entry.displayName} cannot be traded or otherwise removed while the Rebuild Rush objective “${entry.objectiveLabel}” is active.`,
          }));
  const challengeRestrictionViolations =
    userSide === undefined || partnerSides.length === 0
      ? []
      : rebuildRushTradeRestrictionViolations(state, proposal).map((violation) => ({
          code: violation.code,
          teamId: state.userTeamId as string,
          message: violation.message,
        }));
  const refsExist = proposal.sides.every(
    (side) =>
      side.playerIds.every((playerId) => index.playerById.has(playerId)) && side.assetIds.every((assetId) => index.assetById.has(assetId)),
  );
  const partnerAcceptances: UniverseTeamTradeAcceptance[] = refsExist
    ? partnerSides.flatMap((side) => {
        const acceptance = _teamTradeAcceptanceWithIndex(index, proposal, side.teamId);
        return acceptance === null ? [] : [acceptance];
      })
    : [];
  const partnerAcceptance = partnerAcceptances[0] ?? null;
  const userAcceptance = refsExist && userSide !== undefined ? _teamTradeAcceptanceWithIndex(index, proposal, state.userTeamId) : null;
  const rosterCountsAfter = rosterCountsAfterTrade(state, proposal, index);
  const rosterBounds = universeTradeRosterBoundsForPhase(state.phase);
  const baselineStandard = _standardSlotCounts(state);
  const effectiveMinFor = (teamId: string): number => Math.min(rosterBounds.min, baselineStandard.get(teamId) ?? rosterBounds.min);
  const rosterViolations = rosterCountsAfter.filter(
    (entry) => entry.count < effectiveMinFor(entry.teamId) || entry.count > rosterBounds.max,
  );
  const rosterMessage = (entry: UniverseRosterCountAfterTrade): string =>
    `Trade would leave ${entry.teamId} with ${String(entry.count)} standard-slot players (needs ${String(effectiveMinFor(entry.teamId))}-${String(rosterBounds.max)}).`;
  const twoWayViolations = [...twoWayCountsAfterTrade(state, proposal).entries()]
    .filter(([, count]) => count > UNIVERSE_TWO_WAY_MAX)
    .map(([teamId, count]) => ({
      teamId,
      count,
      message: `Trade would leave ${teamId} with ${String(count)} two-way players (max ${String(UNIVERSE_TWO_WAY_MAX)}).`,
    }));

  const fleecedAcceptance = partnerAcceptances.find((entry) => entry.fleeced) ?? null;
  const fleecedMessage =
    fleecedAcceptance !== null
      ? `${teamNameOf(state, fleecedAcceptance.teamId)} rejects the package: raw return is below 0.625x the outgoing raw value.`
      : null;
  const youngCoreAcceptance = partnerAcceptances.find((entry) => entry.youngCoreBlocked) ?? null;
  const youngCoreMessage =
    youngCoreAcceptance !== null
      ? `${teamNameOf(state, youngCoreAcceptance.teamId)} will not move a young franchise cornerstone for under ${String(Math.round((youngCoreAcceptance.youngCoreReturnFloor ?? 0.9) * 100))}% of his raw value.`
      : null;
  const userFleecingMessage =
    userAcceptance?.fleecing === true
      ? `Trade rejected: it would fleece ${partnerName} (your raw return exceeds 1.6x what you send).`
      : null;
  const rejectingAcceptance = partnerAcceptances.find((entry) => !entry.accepted) ?? null;
  const partnerRejectionMessage =
    rejectingAcceptance !== null
      ? (rejectingAcceptance.reasons[0] ?? `${teamNameOf(state, rejectingAcceptance.teamId)} rejected the trade package.`)
      : null;

  // Connect persisted Phase 2 player trade availability tiers to real trade verdicts.
  const availabilityByPlayer = new Map((state.livingAi?.tradeAvailability ?? []).map((entry) => [entry.playerId, entry] as const));
  let cornerstoneBlock: { readonly teamId: string; readonly message: string } | null = null;
  const availabilityNotes: string[] = [];
  for (const side of partnerSides) {
    const acceptance = partnerAcceptances.find((entry) => entry.teamId === side.teamId);
    for (const pid of side.playerIds) {
      const avail = availabilityByPlayer.get(pid);
      if (avail === undefined) continue;
      const playerName = state.players.find((p) => p.playerId === pid)?.displayName ?? pid;
      if (avail.tier === 'cornerstone' && (acceptance === undefined || acceptance.netGain < 0)) {
        cornerstoneBlock = {
          teamId: side.teamId,
          message: `${teamNameOf(state, side.teamId)} considers ${playerName} a franchise cornerstone (${avail.reason}).`,
        };
      } else if (avail.tier === 'must-move' || avail.tier === 'actively-shopping' || avail.tier === 'salary-dump') {
        availabilityNotes.push(`${playerName} (${avail.tier.replace('-', ' ')}): ${avail.reason}`);
      }
    }
  }

  const sidesMessage = userSide === undefined || partnerSide === undefined ? 'Trade needs your team and at least one partner team.' : null;

  let rejection: UniverseCommandRejection | null = phaseRejection;
  if (rejection === null && sidesMessage !== null) {
    rejection = { code: 'trade-invalid', message: sidesMessage };
  }
  if (rejection === null && protectedOutgoingViolations[0] !== undefined) {
    rejection = { code: protectedOutgoingViolations[0].code, message: protectedOutgoingViolations[0].message.slice(0, 320) };
  }
  if (rejection === null && challengeRestrictionViolations[0] !== undefined) {
    rejection = { code: challengeRestrictionViolations[0].code, message: challengeRestrictionViolations[0].message.slice(0, 320) };
  }
  if (rejection === null && !legality.legal) {
    rejection = { code: 'trade-illegal', message: legality.violations[0]?.message.slice(0, 320) ?? 'Trade is not legal.' };
  }
  if (rejection === null && hardCapViolations[0] !== undefined) {
    rejection = { code: hardCapViolations[0].code, message: hardCapViolations[0].message.slice(0, 320) };
  }
  if (rejection === null && recentlySignedViolations[0] !== undefined) {
    rejection = { code: recentlySignedViolations[0].code, message: recentlySignedViolations[0].message.slice(0, 320) };
  }
  if (rejection === null && (partnerAcceptances.length !== partnerSides.length || userAcceptance === null)) {
    rejection = { code: 'trade-invalid', message: sidesMessage ?? 'Trade needs your team and at least one partner team.' };
  }
  if (rejection === null && fleecedAcceptance !== null && fleecedMessage !== null) {
    rejection = { code: 'trade-partner-fleeced', message: fleecedMessage };
  }
  if (rejection === null && youngCoreAcceptance !== null && youngCoreMessage !== null) {
    rejection = { code: 'trade-young-core-blocked', message: youngCoreMessage };
  }
  if (rejection === null && cornerstoneBlock !== null) {
    rejection = { code: 'trade-cornerstone-blocked', message: cornerstoneBlock.message.slice(0, 320) };
  }
  if (rejection === null && userAcceptance?.fleecing === true && userFleecingMessage !== null) {
    rejection = { code: 'trade-user-fleecing', message: userFleecingMessage };
  }
  if (rejection === null && partnerRejectionMessage !== null) {
    rejection = { code: 'trade-rejected', message: partnerRejectionMessage.slice(0, 320) };
  }
  const firstRosterViolation = rosterViolations[0];
  if (rejection === null && firstRosterViolation !== undefined) {
    rejection = { code: 'trade-roster-invalid', message: rosterMessage(firstRosterViolation) };
  }
  if (rejection === null && twoWayViolations[0] !== undefined) {
    rejection = { code: 'trade-roster-invalid', message: twoWayViolations[0].message };
  }

  const reasons: string[] = [];
  const addReason = (message: string | null): void => {
    if (message !== null && !reasons.includes(message)) reasons.push(message.slice(0, 320));
  };
  addReason(phaseRejection?.message ?? null);
  addReason(sidesMessage);
  for (const violation of legality.violations) addReason(violation.message);
  for (const violation of hardCapViolations) addReason(violation.message);
  for (const violation of recentlySignedViolations) addReason(violation.message);
  for (const violation of protectedOutgoingViolations) addReason(violation.message);
  for (const violation of challengeRestrictionViolations) addReason(violation.message);
  addReason(fleecedMessage);
  addReason(youngCoreMessage);
  addReason(cornerstoneBlock?.message ?? null);
  addReason(userFleecingMessage);
  addReason(partnerRejectionMessage);
  for (const note of availabilityNotes) addReason(note);
  for (const entry of rosterViolations) addReason(rosterMessage(entry));
  for (const entry of twoWayViolations) addReason(entry.message);

  const violations: UniverseTradeViolation[] = legality.violations.map((violation) => ({
    code: violation.code,
    teamId: violation.teamId,
    message: violation.message.slice(0, 320),
  }));
  for (const violation of hardCapViolations) {
    violations.push({ ...violation, message: violation.message.slice(0, 320) });
  }
  for (const violation of recentlySignedViolations) {
    violations.push({ ...violation, message: violation.message.slice(0, 320) });
  }
  for (const violation of protectedOutgoingViolations) {
    violations.push({
      code: violation.code,
      teamId: violation.teamId as UniverseState['userTeamId'],
      message: violation.message.slice(0, 320),
    });
  }
  for (const violation of challengeRestrictionViolations) {
    violations.push({
      code: violation.code,
      teamId: violation.teamId as UniverseState['userTeamId'],
      message: violation.message.slice(0, 320),
    });
  }
  if (phaseRejection !== null) {
    violations.push({ code: phaseRejection.code, teamId: null, message: phaseRejection.message.slice(0, 320) });
  }
  if (sidesMessage !== null) {
    violations.push({ code: 'trade-invalid', teamId: null, message: sidesMessage });
  }
  if (fleecedMessage !== null) {
    violations.push({
      code: 'trade-partner-fleeced',
      teamId: fleecedAcceptance?.teamId ?? partnerTeamId,
      message: fleecedMessage.slice(0, 320),
    });
  }
  if (youngCoreMessage !== null) {
    violations.push({
      code: 'trade-young-core-blocked',
      teamId: youngCoreAcceptance?.teamId ?? partnerTeamId,
      message: youngCoreMessage.slice(0, 320),
    });
  }
  if (cornerstoneBlock !== null) {
    violations.push({
      code: 'trade-cornerstone-blocked',
      teamId: cornerstoneBlock.teamId as UniverseState['userTeamId'],
      message: cornerstoneBlock.message.slice(0, 320),
    });
  }
  if (userFleecingMessage !== null) {
    violations.push({ code: 'trade-user-fleecing', teamId: state.userTeamId, message: userFleecingMessage.slice(0, 320) });
  }
  for (const entry of rosterViolations) {
    violations.push({ code: 'trade-roster-invalid', teamId: entry.teamId, message: rosterMessage(entry).slice(0, 320) });
  }
  for (const entry of twoWayViolations) {
    violations.push({ code: 'trade-roster-invalid', teamId: entry.teamId, message: entry.message.slice(0, 320) });
  }

  return {
    executable: rejection === null,
    legal:
      legality.legal &&
      phaseRejection === null &&
      sidesMessage === null &&
      hardCapViolations.length === 0 &&
      recentlySignedViolations.length === 0 &&
      protectedOutgoingViolations.length === 0 &&
      challengeRestrictionViolations.length === 0 &&
      rosterViolations.length === 0 &&
      twoWayViolations.length === 0,
    genericLegal: legality.legal,
    partnerAccepted:
      partnerSides.length > 0 &&
      partnerAcceptances.length === partnerSides.length &&
      partnerAcceptances.every((entry) => entry.accepted && !entry.fleeced && !entry.youngCoreBlocked) &&
      cornerstoneBlock === null &&
      userAcceptance?.fleecing !== true,
    partnerTeamId,
    violations,
    reasons,
    rejection,
    userAcceptance,
    partnerAcceptance,
    partnerAcceptances,
    rosterCountsAfter,
  };
}

export function universeTradeVerdict(state: UniverseState, proposal: TradeProposal): UniverseTradeVerdict {
  return _universeTradeVerdictWithIndex(state, proposal, toTradeLeagueIndex(state));
}

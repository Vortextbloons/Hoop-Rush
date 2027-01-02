import { UNIVERSE_MAX_ROSTER_SIZE, UNIVERSE_MIN_ROSTER_SIZE, UNIVERSE_TWO_WAY_MAX } from '@hoop-rush/data-contracts';
import type { FranchiseId, UniverseDraftState, UniverseState, TradeProposal } from '@hoop-rush/data-contracts';
import { toTradeLeagueIndex } from '../projections.ts';
import { evaluateTradeProposal } from '../../trade/gm.ts';
import { validateTrade } from '../../trade/legality.ts';
import { universeHardCapViolationMessage, universeTeamPayrollDollars } from '../hard-cap.ts';
import { rosterCountsForTeam, rosterSlotOf } from '../roster.ts';
import { ensureUniverseDraftStarted } from './draft.ts';
import { rebuildRushProtectedPlayerRejection } from '../variants/rebuild-rush/protection.ts';
import { rebuildRushTradeRestrictionRejection } from '../variants/rebuild-rush/restrictions.ts';
import { cloneUniverseState } from '../clone-state.ts';

export interface UniverseDraftTradeRosterCount {
  readonly teamId: FranchiseId;
  readonly standard: number;
  readonly twoWay: number;
}

export interface UniverseDraftTradeViolation {
  readonly code: string;
  readonly message: string;
}

/** Read-only verdict for one draft-night package (same gates as execution). */
export interface UniverseDraftTradePreview {
  readonly legal: boolean;
  readonly executable: boolean;
  readonly partnerAccepted: boolean | null;
  readonly partnerTeamId: FranchiseId | null;
  readonly reasons: readonly string[];
  readonly violations: readonly UniverseDraftTradeViolation[];
  readonly rosterCountsAfter: readonly UniverseDraftTradeRosterCount[];
}

interface PreparedDraftTrade {
  readonly draft: UniverseDraftState;
  readonly initiatorSide: TradeProposal['sides'][number];
  readonly partnerSide: TradeProposal['sides'][number];
  readonly partnerTeamId: FranchiseId;
  readonly rosterCountsAfter: UniverseDraftTradeRosterCount[];
  readonly rosterViolations: UniverseDraftTradeViolation[];
}

function draftTradeRosterCounts(
  state: UniverseState,
  initiatorSide: TradeProposal['sides'][number],
  partnerSide: TradeProposal['sides'][number],
): { counts: UniverseDraftTradeRosterCount[]; violations: UniverseDraftTradeViolation[] } {
  const deltaFor = (playerIds: readonly string[]): { standard: number; twoWay: number } => {
    let standard = 0;
    let twoWay = 0;
    for (const playerId of playerIds) {
      const player = state.players.find((entry) => entry.playerId === playerId);
      if (player !== undefined && rosterSlotOf(player) === 'two-way') twoWay += 1;
      else standard += 1;
    }
    return { standard, twoWay };
  };
  const counts: UniverseDraftTradeRosterCount[] = [];
  const violations: UniverseDraftTradeViolation[] = [];
  for (const [side, other] of [
    [initiatorSide, partnerSide],
    [partnerSide, initiatorSide],
  ] as const) {
    const baseline = rosterCountsForTeam(state, side.teamId);
    const outgoing = deltaFor(side.playerIds);
    const incoming = deltaFor(other.playerIds);
    const standard = baseline.standardSlotsUsed - outgoing.standard + incoming.standard;
    const twoWay = baseline.twoWay - outgoing.twoWay + incoming.twoWay;
    counts.push({ teamId: side.teamId, standard, twoWay });
    const effectiveMin = Math.min(UNIVERSE_MIN_ROSTER_SIZE, baseline.standardSlotsUsed);
    if (standard > UNIVERSE_MAX_ROSTER_SIZE) {
      violations.push({
        code: 'roster-invalid',
        message: `hot seat draft: trade would leave ${side.teamId} with ${String(standard)} standard-slot players (max ${String(UNIVERSE_MAX_ROSTER_SIZE)})`,
      });
    }
    if (standard < effectiveMin) {
      violations.push({
        code: 'roster-invalid',
        message: `hot seat draft: trade would leave ${side.teamId} with ${String(standard)} standard-slot players (needs ${String(effectiveMin)}-${String(UNIVERSE_MAX_ROSTER_SIZE)})`,
      });
    }
    if (twoWay > UNIVERSE_TWO_WAY_MAX) {
      violations.push({
        code: 'roster-invalid',
        message: `hot seat draft: trade would leave ${side.teamId} with ${String(twoWay)} two-way players (max ${String(UNIVERSE_TWO_WAY_MAX)})`,
      });
    }
  }
  return { counts, violations };
}

/**
 * Validate and price one draft-night package without touching the real
 * state. The virtual snapshot promotes every remaining live slot to a
 * tradeable pick asset so pick swaps price like future picks. Packages
 * may combine live picks, future picks, and players; swap rights and
 * no-trade-clause players cannot move, and every piece must be owned by
 * the side sending it — there is no draft-night bypass around either rule.
 */
function prepareDraftTrade(
  state: UniverseState,
  proposal: TradeProposal,
): PreparedDraftTrade & {
  readonly legality: ReturnType<typeof validateTrade>;
  readonly evaluation: ReturnType<typeof evaluateTradeProposal>;
} {
  const draft = ensureUniverseDraftStarted(state);
  if (draft.completed) throw new Error('hot seat draft: the draft is already complete');
  if (draft.lotteryRevealCount < draft.lottery.reveal.length) {
    throw new Error('hot seat draft: reveal the full lottery before trading on draft night');
  }
  if (proposal.sides.length !== 2) {
    throw new Error('hot seat draft: draft-night trades take exactly two teams');
  }
  // The initiator is the user's side for user trades; CPU-vs-CPU draft-night
  // trades (the auto-draft pass) initiate from the buying team (sides[0]).
  const initiatorSide = proposal.sides.find((side) => side.teamId === state.userTeamId) ?? proposal.sides[0];
  const partnerSide = proposal.sides.find((side) => side.teamId !== initiatorSide?.teamId);
  if (initiatorSide === undefined || partnerSide === undefined) {
    throw new Error('hot seat draft: trade needs exactly two teams');
  }
  const partnerTeamId = partnerSide.teamId;

  const seenPlayers = new Set<string>();
  const seenAssets = new Set<string>();
  for (const side of proposal.sides) {
    for (const playerId of side.playerIds) {
      if (seenPlayers.has(playerId)) {
        throw new Error(`hot seat draft: player ${playerId} appears more than once`);
      }
      seenPlayers.add(playerId);
    }
    for (const assetId of side.assetIds) {
      if (seenAssets.has(assetId)) {
        throw new Error(`hot seat draft: pick ${assetId} appears more than once`);
      }
      seenAssets.add(assetId);
    }
  }

  // Ownership before spending an evaluation: live slots for this draft,
  // future pick assets beyond it. Swap rights stay put — reassigning a
  // swap's holder would corrupt the counterparty's side of the obligation.
  const liveSlots = draft.order.slice(draft.picks.length);
  const liveByPickId = new Map(liveSlots.map((slot) => [slot.pickId, slot]));
  for (const side of proposal.sides) {
    for (const assetId of side.assetIds) {
      const slot = liveByPickId.get(assetId);
      if (slot !== undefined) {
        if (slot.teamId !== side.teamId) {
          throw new Error(`hot seat draft: pick ${assetId} is not owned by ${side.teamId}`);
        }
        continue;
      }
      const alreadyMade = draft.order.find((entry) => entry.pickId === assetId);
      if (alreadyMade !== undefined) {
        throw new Error(`hot seat draft: pick ${assetId} was already made`);
      }
      const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset === undefined) {
        throw new Error(`hot seat draft: unknown pick ${assetId}`);
      }
      if (asset.kind === 'swap') {
        throw new Error(`hot seat draft: swap rights (${assetId}) cannot be traded on draft night`);
      }
      if (asset.ownerTeamId !== side.teamId) {
        throw new Error(`hot seat draft: pick ${assetId} is not owned by ${side.teamId}`);
      }
    }
    for (const playerId of side.playerIds) {
      const player = state.players.find((entry) => entry.playerId === playerId);
      if (player === undefined || player.teamId !== side.teamId) {
        throw new Error(`hot seat draft: ${playerId} is not on ${side.teamId}`);
      }
      if (player.contract.noTradeClause === true) {
        throw new Error(`hot seat draft: ${player.displayName} has a no-trade clause and cannot be traded without consent`);
      }
      const protectionMessage = rebuildRushProtectedPlayerRejection(state, playerId, 'trade');
      if (protectionMessage !== null) {
        throw new Error(`hot seat draft: ${protectionMessage}`);
      }
    }
  }
  const restrictionRejection = rebuildRushTradeRestrictionRejection(state, proposal);
  if (restrictionRejection !== null) {
    throw new Error(`hot seat draft: ${restrictionRejection.message}`);
  }
  const roster = draftTradeRosterCounts(state, initiatorSide, partnerSide);

  // Virtual snapshot: live slots become pick assets owned by their holder.
  const virtual = cloneUniverseState(state);
  const virtualDraft = virtual.draft as NonNullable<typeof virtual.draft>;
  const assetByPickId = new Map(virtual.draftAssets.map((asset) => [asset.pickId, asset]));
  for (const slot of liveSlots) {
    const existing = assetByPickId.get(slot.pickId);
    if (existing !== undefined) {
      existing.ownerTeamId = slot.teamId;
    } else {
      const created = {
        kind: 'pick' as const,
        pickId: slot.pickId,
        round: slot.round,
        draftYear: virtualDraft.draftYear,
        protection: 'unprotected' as const,
        ownerTeamId: slot.teamId,
        originalTeamId: slot.originalTeamId,
      };
      virtual.draftAssets.push(created);
      assetByPickId.set(slot.pickId, created);
    }
  }
  const index = toTradeLeagueIndex(virtual);
  const legality = validateTrade(index.snapshot, proposal);
  const evaluation = evaluateTradeProposal(index, proposal);
  const salaryOf = (playerId: string): number => state.players.find((player) => player.playerId === playerId)?.contract.salaryDollars ?? 0;
  for (const [side, other] of [
    [initiatorSide, partnerSide],
    [partnerSide, initiatorSide],
  ] as const) {
    const outgoingSalary = side.playerIds.reduce((sum, id) => sum + salaryOf(id), 0);
    const incomingSalary = other.playerIds.reduce((sum, id) => sum + salaryOf(id), 0);
    const hardCapMessage = universeHardCapViolationMessage(
      state,
      side.teamId,
      universeTeamPayrollDollars(state, side.teamId) - outgoingSalary + incomingSalary,
    );
    if (hardCapMessage !== null) throw new Error(`hot seat draft: ${hardCapMessage}`);
  }
  return {
    draft,
    initiatorSide,
    partnerSide,
    partnerTeamId,
    rosterCountsAfter: roster.counts,
    rosterViolations: roster.violations,
    legality,
    evaluation,
  };
}

/** Price a draft-night package without executing it (never mutates state). */
export function evaluateUniverseDraftTrade(state: UniverseState, proposal: TradeProposal): UniverseDraftTradePreview {
  if (state.draft === null) {
    const message = 'hot seat draft: the draft has not started';
    return {
      legal: false,
      executable: false,
      partnerAccepted: null,
      partnerTeamId:
        proposal.sides.find(
          (side) => side.teamId !== (proposal.sides.find((entry) => entry.teamId === state.userTeamId) ?? proposal.sides[0])?.teamId,
        )?.teamId ?? null,
      reasons: [message],
      violations: [{ code: 'draft-trade-invalid', message }],
      rosterCountsAfter: [],
    };
  }
  const fallbackCounts = (): UniverseDraftTradeRosterCount[] => {
    const initiatorSide = proposal.sides.find((side) => side.teamId === state.userTeamId) ?? proposal.sides[0];
    const partnerSide = proposal.sides.find((side) => side.teamId !== initiatorSide?.teamId);
    if (initiatorSide === undefined || partnerSide === undefined) return [];
    return [initiatorSide, partnerSide].map((side) => {
      const counts = rosterCountsForTeam(state, side.teamId);
      return { teamId: side.teamId, standard: counts.standardSlotsUsed, twoWay: counts.twoWay };
    });
  };
  const partnerSideOf = (): FranchiseId | null => {
    const initiatorId = (proposal.sides.find((side) => side.teamId === state.userTeamId) ?? proposal.sides[0])?.teamId;
    return proposal.sides.find((side) => side.teamId !== initiatorId)?.teamId ?? null;
  };
  let prepared: ReturnType<typeof prepareDraftTrade>;
  try {
    prepared = prepareDraftTrade(state, proposal);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'hot seat draft: trade is not legal';
    return {
      legal: false,
      executable: false,
      partnerAccepted: null,
      partnerTeamId: partnerSideOf(),
      reasons: [message],
      violations: [{ code: 'draft-trade-invalid', message }],
      rosterCountsAfter: fallbackCounts(),
    };
  }
  const partnerEval = prepared.evaluation.teams.find((entry) => entry.teamId === prepared.partnerTeamId);
  const partnerAccepted = partnerEval?.accepted ?? false;
  const violations: UniverseDraftTradeViolation[] = [
    ...prepared.legality.violations.map((violation) => ({ code: violation.code, message: violation.message })),
    ...prepared.rosterViolations,
  ];
  const reasons: string[] = violations.map((violation) => violation.message);
  if (!partnerAccepted) {
    reasons.push(partnerEval?.vetoes[0] ?? `${prepared.partnerTeamId} rejected the draft-night package.`);
  }
  const legal = prepared.legality.legal && prepared.rosterViolations.length === 0;
  return {
    legal,
    executable: legal && partnerAccepted,
    partnerAccepted,
    partnerTeamId: prepared.partnerTeamId,
    reasons: [...new Set(reasons)].slice(0, 16),
    violations: violations.slice(0, 16),
    rosterCountsAfter: prepared.rosterCountsAfter,
  };
}

/**
 * Live draft-night trade through the shared trade machinery. Execution
 * rewrites the live order (and any future assets/players) on the real
 * state once the prepared package clears legality, roster bounds, and
 * the partner GM.
 */
export function executeUniverseDraftTrade(state: UniverseState, proposal: TradeProposal): { summary: string; partnerTeamId: FranchiseId } {
  const prepared = prepareDraftTrade(state, proposal);
  const { draft, initiatorSide, partnerSide, partnerTeamId } = prepared;
  if (!prepared.legality.legal) {
    throw new Error(prepared.legality.violations[0]?.message ?? 'hot seat draft: trade is not legal');
  }
  const partnerEval = prepared.evaluation.teams.find((entry) => entry.teamId === partnerTeamId);
  if (partnerEval === undefined || !partnerEval.accepted) {
    throw new Error(partnerEval?.vetoes[0] ?? `${partnerTeamId} rejected the draft-night package.`);
  }
  const firstRosterViolation = prepared.rosterViolations[0];
  if (firstRosterViolation !== undefined) {
    throw new Error(firstRosterViolation.message);
  }

  // Apply on the real state: players, future assets, then live slots.
  for (const [side, other] of [
    [initiatorSide, partnerSide],
    [partnerSide, initiatorSide],
  ] as const) {
    for (const playerId of side.playerIds) {
      const player = state.players.find((entry) => entry.playerId === playerId);
      if (player !== undefined) player.teamId = other.teamId;
    }
    for (const assetId of side.assetIds) {
      const slot = draft.order.find((entry) => entry.pickId === assetId);
      if (slot !== undefined && slot.pickNumber > draft.picks.length) {
        slot.teamId = other.teamId;
      }
      const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset !== undefined) asset.ownerTeamId = other.teamId;
    }
  }
  const partnerName = state.teams.find((team) => team.teamId === partnerTeamId)?.displayName ?? partnerTeamId;
  const labelFor = (assetId: string): string => {
    const slot = draft.order.find((entry) => entry.pickId === assetId);
    if (slot !== undefined) return `Pick #${String(slot.pickNumber)} (${String(slot.originalTeamId)})`;
    const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
    return asset === undefined ? assetId : `${String(asset.draftYear)} ${asset.round === 1 ? '1st' : '2nd'}-round pick`;
  };
  const note = [
    `Sent: ${[...initiatorSide.playerIds.map((id) => state.players.find((p) => p.playerId === id)?.displayName ?? id), ...initiatorSide.assetIds.map(labelFor)].join(', ') || 'nothing'}`,
    `Got: ${[...partnerSide.playerIds.map((id) => state.players.find((p) => p.playerId === id)?.displayName ?? id), ...partnerSide.assetIds.map(labelFor)].join(', ') || 'nothing'}`,
  ].join(' · ');
  const initiatorName = state.teams.find((team) => team.teamId === initiatorSide.teamId)?.displayName ?? initiatorSide.teamId;
  const summary =
    initiatorSide.teamId === state.userTeamId
      ? `Draft-night trade with ${partnerName}: ${note}`
      : `Draft-night trade (${initiatorName} ↔ ${partnerName}): ${note}`;
  return { summary: summary.slice(0, 320), partnerTeamId };
}

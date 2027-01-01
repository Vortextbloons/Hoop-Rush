import { teamNameOf } from './systems/util.ts';
import type { FranchiseId, UniverseDraftAsset, UniverseState, UniverseTradeMarketWindow, TradeProposal } from '@hoop-rush/data-contracts';
import { evaluateTeamTradeSide } from '../trade/gm.ts';
import type { TeamTradeEvaluation } from '../trade/gm.ts';
import { tradeDestinationIndex, tradeIncomingRefs, validateTrade } from '../trade/legality.ts';
import { universePatienceAfterTeamMove } from './patience.ts';
import { universeHardCapViolationMessage, universeTeamPayrollDollars } from './hard-cap.ts';
import {
  UNIVERSE_AI_TRADE_NEUTRAL_MAX_RATIO,
  UNIVERSE_AI_TRADE_NEUTRAL_MIN_RATIO,
  _neutralTradeRatiosForIndex,
  universeTeamTradeAcceptanceForIndex,
  universeTradeRosterBoundsForPhase,
} from './trade-tools.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { _recentlySignedLockViolations } from './trade-verdict.ts';
import { preservePlayerHealthForPool, rosterSlotOf } from './roster.ts';
import { compareIds } from './util.ts';
import { universeLedgerEntryId } from './seeds.ts';
import { recordUniverseCareerEvent } from './career-history.ts';
import { round1 } from './util.ts';

export type UniverseTradeWindow = UniverseTradeMarketWindow;

/** Market temperature for a regular-season slot relative to the deadline. */
export function universeTradeWindowForSlot(state: UniverseState, slot: number): UniverseTradeWindow {
  const deadline = state.header.tradeDeadlineSlot;
  if (slot >= deadline - 6) return 'deadline-week';
  if (slot >= deadline - 13) return 'ramp-up';
  return 'quiet-early';
}

function assetLabel(asset: UniverseDraftAsset): string {
  const round = asset.round === 1 ? '1st' : '2nd';
  if (asset.kind === 'swap') {
    return `${String(asset.draftYear)} ${round}-round swap (${asset.protection})`;
  }
  return `${String(asset.draftYear)} ${round}-round pick (${asset.protection})`;
}

function namesFor(
  state: UniverseState,
  playerIds: readonly string[],
  assetIds: readonly string[],
): { playerNames: string[]; assetLabels: string[] } {
  const playerNames = playerIds.map((playerId) => state.players.find((player) => player.playerId === playerId)?.displayName ?? playerId);
  const assetLabels = assetIds.map((assetId) => {
    const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
    return asset === undefined ? assetId : assetLabel(asset);
  });
  return { playerNames, assetLabels };
}

function moveHealth(state: UniverseState, playerId: string, fromTeamId: string, toTeamId: string): void {
  const fromHealth = state.season.health[fromTeamId];
  const entry = fromHealth?.players[playerId];
  if (fromHealth !== undefined) {
    fromHealth.players = Object.fromEntries(Object.entries(fromHealth.players).filter(([id]) => id !== playerId));
  }
  let toHealth = state.season.health[toTeamId];
  if (toHealth === undefined) {
    toHealth = { teamId: toTeamId as FranchiseId, players: {}, trainingLoad: 20 };
    state.season.health[toTeamId] = toHealth;
  }
  if (entry !== undefined && toHealth.players[playerId] === undefined) {
    toHealth.players[playerId] = entry;
  }
}

function applyAiTradeMutation(state: UniverseState, proposal: TradeProposal): void {
  proposal.sides.forEach((side, sideIndex) => {
    const destination = proposal.sides[tradeDestinationIndex(proposal.sides.length, sideIndex)];
    if (destination === undefined) return;
    for (const playerId of side.playerIds) {
      const player = state.players.find((entry) => entry.playerId === playerId);
      if (player === undefined) continue;
      moveHealth(state, playerId, side.teamId, destination.teamId);
      if (side.teamId !== destination.teamId) {
        recordUniverseCareerEvent(
          state,
          player,
          'traded',
          destination.teamId,
          `Traded from ${teamNameOf(state, side.teamId)} to ${teamNameOf(state, destination.teamId)}`,
        );
      }
      player.teamId = destination.teamId;
      player.starPatience = universePatienceAfterTeamMove(player.starPatience);
    }
    for (const assetId of side.assetIds) {
      const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset === undefined) continue;
      asset.ownerTeamId = destination.teamId;
    }
  });
}

export function _rosterCountsAfter(state: UniverseState, proposal: TradeProposal): Map<string, number> {
  const slotByPlayer = new Map(state.players.map((player) => [player.playerId as string, player.rosterSlot ?? 'standard']));
  const standardDelta = (playerIds: readonly string[]): number =>
    playerIds.filter((playerId) => slotByPlayer.get(playerId) !== 'two-way').length;
  const counts = new Map<string, number>();
  for (const team of state.teams) {
    counts.set(
      team.teamId,
      state.players.filter((player) => player.teamId === team.teamId && (player.rosterSlot ?? 'standard') !== 'two-way').length,
    );
  }
  proposal.sides.forEach((side, sideIndex) => {
    const incoming = tradeIncomingRefs(proposal, sideIndex);
    counts.set(side.teamId, (counts.get(side.teamId) ?? 0) - standardDelta(side.playerIds) + standardDelta(incoming.playerIds));
  });
  return counts;
}

export function _baselineStandardCounts(state: UniverseState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const team of state.teams) {
    counts.set(
      team.teamId,
      state.players.filter((player) => player.teamId === team.teamId && (player.rosterSlot ?? 'standard') !== 'two-way').length,
    );
  }
  return counts;
}

export function _proposalKey(proposal: TradeProposal): string {
  return JSON.stringify(
    proposal.sides.map((side) => ({ teamId: side.teamId, players: [...side.playerIds].sort(), assets: [...side.assetIds].sort() })),
  );
}

/**
 * Executes an AI-versus-AI deal (two or three teams) only when generic
 * legality, Hot Seat roster bounds, every side's GM acceptance, and the
 * anti-fleecing/young-core safeguards all pass on the live state.
 */
export function _proposalTotalPlayers(proposal: TradeProposal): number {
  return proposal.sides.reduce((sum, side) => sum + side.playerIds.length, 0);
}

interface TradePolicyPostureCache {
  readonly key: string;
  readonly rebuilding: ReadonlySet<string>;
}

const tradePolicyPostureCache = new WeakMap<UniverseState, TradePolicyPostureCache>();

function rebuildingTeamsForTradePolicy(state: UniverseState): ReadonlySet<string> {
  const key = [
    state.phase,
    state.season.completedRegularSlots,
    state.season.games.length,
    state.leagueTransactions.length,
    state.players.length,
  ].join(':');
  const cached = tradePolicyPostureCache.get(state);
  if (cached !== undefined && cached.key === key) return cached.rebuilding;
  const strengths = state.teams.map((team) => {
    const overalls = state.players
      .filter((player) => player.teamId === team.teamId)
      .map((player) => player.summaryRatings.overallRating)
      .sort((left, right) => right - left);
    const top5 = overalls.slice(0, 5);
    const top5Avg = top5.reduce((sum, value) => sum + value, 0) / Math.max(1, top5.length);
    const depth = overalls.slice(5, 9);
    const depthAvg = depth.reduce((sum, value) => sum + value, 0) / Math.max(1, depth.length);
    return { teamId: team.teamId, gm: team.gmPersonality, score: top5Avg * 0.8 + depthAvg * 0.2 };
  });
  strengths.sort((left, right) => right.score - left.score);
  const records = new Map<string, { wins: number; losses: number }>();
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    const home = records.get(game.homeTeamId) ?? { wins: 0, losses: 0 };
    const away = records.get(game.awayTeamId) ?? { wins: 0, losses: 0 };
    if (game.homePoints > game.awayPoints) {
      home.wins += 1;
      away.losses += 1;
    } else {
      away.wins += 1;
      home.losses += 1;
    }
    records.set(game.homeTeamId, home);
    records.set(game.awayTeamId, away);
  }
  const rebuilding = new Set<string>();
  const count = strengths.length;
  strengths.forEach((entry, index) => {
    const badness = count <= 1 ? 0 : index / (count - 1);
    const record = records.get(entry.teamId);
    const games = record === undefined ? 0 : record.wins + record.losses;
    const winPct = games === 0 ? 0.5 : (record?.wins ?? 0) / games;
    if (entry.gm === 'tank-commander' || badness >= 0.66 || (games >= 10 && winPct <= 0.4)) {
      rebuilding.add(entry.teamId);
    }
  });
  tradePolicyPostureCache.set(state, { key, rebuilding });
  return rebuilding;
}

/**
 * Clean AI-market guardrail: rebuilding teams should never spend draft capital
 * (or take back win-now salary) on aging veterans while they are selling the
 * future. Returns a reason string when the deal is a timeline mismatch.
 */
export function _aiTradePolicyViolation(state: UniverseState, proposal: TradeProposal): string | null {
  const rebuilding = rebuildingTeamsForTradePolicy(state);
  const playerById = new Map(state.players.map((player) => [player.playerId, player]));
  const assetById = new Map(state.draftAssets.map((asset) => [asset.pickId, asset]));
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    if (side === undefined || !rebuilding.has(side.teamId)) continue;
    const incomingPlayers = proposal.sides
      .filter((_, index) => index !== sideIndex)
      .flatMap((other) => other.playerIds)
      .map((playerId) => playerById.get(playerId))
      .filter((player): player is NonNullable<typeof player> => player !== undefined);
    if (incomingPlayers.length === 0) continue;
    const outgoingAssets = side.assetIds
      .map((assetId) => assetById.get(assetId))
      .filter((asset): asset is NonNullable<typeof asset> => asset !== undefined);
    const hasAnyDraftCapital = outgoingAssets.some((asset) => asset.kind === 'pick' || asset.kind === 'swap');
    const hasFirstRoundCapital = outgoingAssets.some((asset) => asset.round === 1);
    const oldestIncoming = Math.max(...incomingPlayers.map((player) => player.age));
    if (oldestIncoming >= 30) {
      return `${side.teamId} is rebuilding and cannot take back ${String(oldestIncoming)}-year-old salary`;
    }
    if (hasAnyDraftCapital && oldestIncoming >= 29) {
      return `${side.teamId} is rebuilding and cannot spend draft capital on a ${String(oldestIncoming)}-year-old`;
    }
    if (hasFirstRoundCapital && oldestIncoming >= 27) {
      return `${side.teamId} is rebuilding and cannot spend a first-round pick on a ${String(oldestIncoming)}-year-old`;
    }
  }
  return null;
}

export function _proposalHardCapLegal(state: UniverseState, proposal: TradeProposal): boolean {
  const salaryOf = (playerId: string): number => state.players.find((player) => player.playerId === playerId)?.contract.salaryDollars ?? 0;
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    if (side === undefined) return false;
    const incoming = tradeIncomingRefs(proposal, sideIndex);
    const outSalary = side.playerIds.reduce((sum, id) => sum + salaryOf(id), 0);
    const inSalary = incoming.playerIds.reduce((sum, id) => sum + salaryOf(id), 0);
    const projected = universeTeamPayrollDollars(state, side.teamId) - outSalary + inSalary;
    if (universeHardCapViolationMessage(state, side.teamId, projected) !== null) return false;
  }
  return true;
}

/**
 * Check whether an AI trade moves at least one player and passes every
 * legality/roster/hard-cap gate plus the neutral fairness band. When
 * `demandDriven` is true (a star has formally requested a trade), the
 * seller accepts a realistic multi-pick + player haul without the strict
 * diminishing-returns deadlock, but still at a fair raw return.
 */
export function _executeAiTrade(
  state: UniverseState,
  proposal: TradeProposal,
  slot: number | null,
  summary: string,
  options: { readonly demandDriven?: boolean } = {},
): boolean {
  if (_proposalTotalPlayers(proposal) === 0) return false;
  if (_aiTradePolicyViolation(state, proposal) !== null) return false;
  // December-15 rule: AI deals respect the same recently-signed lock as
  // user trades (no-op outside the early regular-season window).
  if (slot !== null && _recentlySignedLockViolations(state, proposal, slot).length > 0) return false;
  const index = toTradeLeagueIndex(state);
  const legality = validateTrade(index.snapshot, proposal);
  if (!legality.legal) return false;
  if (!_proposalHardCapLegal(state, proposal)) return false;
  const rosterBounds = universeTradeRosterBoundsForPhase(state.phase);
  const baseline = _baselineStandardCounts(state);
  // Roster-space relief: a legal 2-for-1 into a full 15-man roster would
  // land at 16 and auto-reject — the exact shape of real deadline deals.
  // AI teams waive their worst end-of-bench standard player (lowest OVR,
  // then cheapest, never NTC, never anyone in this proposal) to clear the
  // spot, mirroring real deadline waivers instead of freezing the market.
  const proposalPlayerIds = new Set(proposal.sides.flatMap((side) => side.playerIds.map((id) => String(id))));
  const waiveForRosterSpace = (teamId: string, excess: number): boolean => {
    // Rebuild Rush challenge states opt out (authored scenario balance).
    if (state.challenge !== undefined) return false;
    const candidates = state.players
      .filter(
        (player) =>
          (player.teamId as string) === teamId &&
          rosterSlotOf(player) === 'standard' &&
          !proposalPlayerIds.has(player.playerId as string) &&
          player.contract.noTradeClause !== true,
      )
      .sort(
        (a, b) =>
          a.summaryRatings.overallRating - b.summaryRatings.overallRating ||
          a.contract.salaryDollars - b.contract.salaryDollars ||
          compareIds(a.playerId, b.playerId),
      )
      .slice(0, excess);
    if (candidates.length < excess) return false;
    for (const player of candidates) {
      preservePlayerHealthForPool(state, teamId as never, player.playerId);
      state.players = state.players.filter((entry) => entry.playerId !== player.playerId);
      state.freeAgentPlayers = [...state.freeAgentPlayers, player];
    }
    return true;
  };
  for (const [teamId, count] of _rosterCountsAfter(state, proposal)) {
    const effectiveMin = Math.min(rosterBounds.min, baseline.get(teamId) ?? rosterBounds.min);
    if (count < effectiveMin) return false;
    if (count > rosterBounds.max && !waiveForRosterSpace(teamId, count - rosterBounds.max)) return false;
  }
  const evaluations: TeamTradeEvaluation[] = [];
  const demandDriven = options.demandDriven === true;
  const neutralRatios = _neutralTradeRatiosForIndex(index, proposal);
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    if (side === undefined) return false;
    const acceptance = universeTeamTradeAcceptanceForIndex(index, proposal, side.teamId);
    if (acceptance === null) return false;
    const neutralRatio = neutralRatios[sideIndex] ?? null;
    if (demandDriven) {
      // For a formal trade demand, the seller (side 0) accepts a realistic
      // haul (raw return >= 0.75x of outgoing) and buyers must still pass
      // normal acceptance (never fleeced, never neutral-fleeced).
      const isSeller = sideIndex === 0;
      if (isSeller) {
        if (acceptance.gainRatio !== null && acceptance.gainRatio < 0.75) return false;
      } else if (
        !acceptance.accepted ||
        acceptance.fleeced ||
        acceptance.youngCoreBlocked ||
        (neutralRatio !== null && neutralRatio < 0.75)
      ) {
        return false;
      }
    } else if (
      !acceptance.accepted ||
      acceptance.fleecing ||
      acceptance.fleeced ||
      acceptance.youngCoreBlocked ||
      (neutralRatio !== null &&
        (neutralRatio < (index.tradeStandards?.neutralMinRatio ?? UNIVERSE_AI_TRADE_NEUTRAL_MIN_RATIO) ||
          neutralRatio > (index.tradeStandards?.neutralMaxRatio ?? UNIVERSE_AI_TRADE_NEUTRAL_MAX_RATIO)))
    ) {
      return false;
    }
    evaluations.push(
      evaluateTeamTradeSide(index, side.teamId, tradeIncomingRefs(proposal, sideIndex), {
        playerIds: side.playerIds,
        assetIds: side.assetIds,
      }),
    );
  }
  const outgoing = proposal.sides.map((side) => namesFor(state, side.playerIds, side.assetIds));
  applyAiTradeMutation(state, proposal);
  const transactionId = universeLedgerEntryId(
    state.runSeed,
    'ai-trade',
    state.seasonYear,
    `${slot === null ? 'offseason' : String(slot)}:${_proposalKey(proposal)}`,
  );
  const [first, second, third] = proposal.sides;
  if (first === undefined || second === undefined) return false;
  const transaction = {
    transactionId,
    seasonKey: state.seasonKey,
    slot,
    kind: 'ai-trade' as const,
    teamAId: first.teamId,
    teamAName: teamNameOf(state, first.teamId),
    teamBId: second.teamId,
    teamBName: teamNameOf(state, second.teamId),
    teamAOutgoingPlayerNames: outgoing[0]?.playerNames.slice(0, 10) ?? [],
    teamAOutgoingAssetLabels: outgoing[0]?.assetLabels.slice(0, 10) ?? [],
    teamBOutgoingPlayerNames: outgoing[1]?.playerNames.slice(0, 10) ?? [],
    teamBOutgoingAssetLabels: outgoing[1]?.assetLabels.slice(0, 10) ?? [],
    teamANetGain: round1(evaluations[0]?.netGain ?? 0),
    teamBNetGain: round1(evaluations[1]?.netGain ?? 0),
    teamCId: third?.teamId ?? null,
    teamCName: third === undefined ? null : teamNameOf(state, third.teamId),
    teamCOutgoingPlayerNames: outgoing[2]?.playerNames.slice(0, 10) ?? [],
    teamAOutgoingPlayerIds: (first.playerIds ?? []).slice(0, 10),
    teamBOutgoingPlayerIds: (second.playerIds ?? []).slice(0, 10),
    teamCOutgoingPlayerIds: (third?.playerIds ?? []).slice(0, 10),
    teamCOutgoingAssetLabels: outgoing[2]?.assetLabels.slice(0, 10) ?? [],
    teamCNetGain: third === undefined ? null : round1(evaluations[2]?.netGain ?? 0),
    summary: summary.slice(0, 320),
  };
  if (!state.leagueTransactions.some((entry) => entry.transactionId === transaction.transactionId)) {
    state.leagueTransactions = [...state.leagueTransactions, transaction].slice(-200);
  }
  return true;
}

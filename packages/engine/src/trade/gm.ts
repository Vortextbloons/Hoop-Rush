import type {
  Seed,
  TradeGmAssignment,
  TradeGmPersonality,
  TradeLeagueSnapshot,
  TradePlayer,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import { createRng, shuffle } from '../sim/rng.ts';
import { formatTradeDollars, tradeIncomingRefs, validateTrade, type TradeLegalityResult } from './legality.ts';
import {
  TRADE_GM_PERSONALITIES,
  isAgingStar,
  isImmediateStarter,
  packageTradeValueForTeam,
  playerContractSurplusDollars,
  tradeGmWeightsFor,
  type TradeAssetRefs,
  type TradeLeagueIndex,
} from './valuation.ts';

export interface TeamTradeEvaluation {
  readonly teamId: string;
  readonly personality: TradeGmPersonality;
  readonly incoming: TradeAssetRefs;
  readonly outgoing: TradeAssetRefs;
  readonly incomingValue: number;
  readonly outgoingValue: number;
  readonly netGain: number;
  readonly requiredNetGain: number;
  readonly threshold: number;
  readonly accepted: boolean;
  readonly vetoes: readonly string[];
}

export interface TradeProposalEvaluation {
  readonly legal: boolean;
  readonly legality: TradeLegalityResult;
  readonly teams: readonly TeamTradeEvaluation[];
  readonly acceptedByAll: boolean;
}

const PERSONALITY_WEIGHTS: Readonly<Record<TradeGmPersonality, number>> = {
  'tank-commander': 0.2,
  'win-now-desperate': 0.2,
  'analytics-lab': 7 / 30,
  'chaos-gm': 5 / 30,
  balanced: 0.2,
};

function quotasFor(teamCount: number): Map<TradeGmPersonality, number> {
  const quotas = new Map<TradeGmPersonality, number>();
  if (teamCount === 30) {
    quotas.set('tank-commander', 6);
    quotas.set('win-now-desperate', 6);
    quotas.set('analytics-lab', 7);
    quotas.set('chaos-gm', 5);
    quotas.set('balanced', 6);
    return quotas;
  }
  for (const personality of TRADE_GM_PERSONALITIES) {
    quotas.set(personality, Math.floor(teamCount * PERSONALITY_WEIGHTS[personality]));
  }
  if (teamCount >= TRADE_GM_PERSONALITIES.length) {
    for (const personality of TRADE_GM_PERSONALITIES) {
      if ((quotas.get(personality) ?? 0) < 1) quotas.set(personality, 1);
    }
  }
  let total = 0;
  for (const count of quotas.values()) total += count;
  while (total > teamCount) {
    let largest: TradeGmPersonality | null = null;
    let largestCount = 0;
    for (const personality of TRADE_GM_PERSONALITIES) {
      const count = quotas.get(personality) ?? 0;
      if (count > largestCount && count > 1) {
        largest = personality;
        largestCount = count;
      }
    }
    if (largest === null) break;
    quotas.set(largest, largestCount - 1);
    total -= 1;
  }
  let cursor = 0;
  const remainderOrder: readonly TradeGmPersonality[] = ['analytics-lab', 'tank-commander', 'win-now-desperate', 'chaos-gm', 'balanced'];
  while (total < teamCount) {
    const personality = remainderOrder[cursor % remainderOrder.length] ?? 'balanced';
    quotas.set(personality, (quotas.get(personality) ?? 0) + 1);
    cursor += 1;
    total += 1;
  }
  return quotas;
}

function teamAffinity(team: TradeLeagueSnapshot['teams'][number], roster: readonly TradePlayer[], personality: TradeGmPersonality): number {
  const winPct = team.wins / 82;
  const averageAge = roster.length === 0 ? 27 : roster.reduce((total, player) => total + player.age, 0) / roster.length;
  if (personality === 'tank-commander') {
    const rebuildRoom = Math.max(0, 0.5 - winPct);
    const youthRoom = Math.max(0, 28 - averageAge) / 10;
    return 0.15 + 6 * rebuildRoom * rebuildRoom + 0.4 * youthRoom;
  }
  if (personality === 'win-now-desperate') {
    const contenderRoom = Math.max(0, winPct - 0.5);
    return 0.15 + 6 * contenderRoom * contenderRoom;
  }
  if (personality === 'analytics-lab') return 0.9;
  if (personality === 'chaos-gm') return 0.55;
  return 1.1;
}

export function assignTradeGmPersonalities(snapshot: TradeLeagueSnapshot, seed: Seed): TradeGmAssignment[] {
  const rng = createRng(`${seed}:trade-gm-assign:${String(snapshot.seasonYear)}`);
  const quotas = quotasFor(snapshot.teams.length);
  const orderedTeams = shuffle(snapshot.teams, rng);
  const assigned = new Map<string, TradeGmPersonality>();

  for (const team of orderedTeams) {
    const available = TRADE_GM_PERSONALITIES.filter((personality) => (quotas.get(personality) ?? 0) > 0);
    const roster = snapshot.players.filter((player) => player.teamId === team.teamId);
    const weights = available.map((personality) => teamAffinity(team, roster, personality));
    const personality = available.length === 1 ? available[0] : rng.weightedPick(available, weights);
    if (personality === undefined) throw new Error('trade GM assignment has no personalities');
    quotas.set(personality, (quotas.get(personality) ?? 0) - 1);
    assigned.set(team.teamId, personality);
  }

  return snapshot.teams
    .map((team) => ({ teamId: team.teamId, personality: assigned.get(team.teamId) ?? 'balanced' }))
    .sort((left, right) => {
      if (left.teamId < right.teamId) return -1;
      if (left.teamId > right.teamId) return 1;
      return 0;
    });
}

function refsKey(refs: TradeAssetRefs): string {
  return `${[...refs.playerIds].sort().join(',')}|${[...refs.assetIds].sort().join(',')}`;
}

function proposalThresholdKey(teamId: string, incoming: TradeAssetRefs, outgoing: TradeAssetRefs): string {
  return `${teamId}:${refsKey(incoming)}>${refsKey(outgoing)}`;
}

function lookupPlayers(index: TradeLeagueIndex, playerIds: readonly string[]): TradePlayer[] {
  const players: TradePlayer[] = [];
  for (const playerId of playerIds) {
    const player = index.playerById.get(playerId);
    if (player === undefined) throw new Error(`unknown player ${playerId}`);
    players.push(player);
  }
  return players;
}

function tradeVetoes(
  index: TradeLeagueIndex,
  personality: TradeGmPersonality,
  incoming: TradeAssetRefs,
  incomingPlayers: readonly TradePlayer[],
  outgoingPlayers: readonly TradePlayer[],
): string[] {
  const vetoes: string[] = [];
  for (const player of incomingPlayers) {
    if (personality === 'tank-commander' && isAgingStar(player)) {
      vetoes.push(`Tank Commander refuses aging star ${player.displayName} (age ${String(player.age)}, ${String(player.overall)} OVR).`);
    }
    if (personality === 'analytics-lab') {
      const surplus = playerContractSurplusDollars(player, index.snapshot.seasonYear);
      if (player.age >= 31 && player.contract.yearsRemaining >= 3 && surplus < -10_000_000) {
        vetoes.push(
          `Analytics Lab refuses ${player.displayName}'s long-term bloated contract (${formatTradeDollars(-surplus)} over market).`,
        );
      }
    }
  }

  const outgoingStar = outgoingPlayers.some((player) => player.overall >= 90);
  if (outgoingStar) {
    const incomingBlueChipPlayer = incomingPlayers.some((player) => player.overall >= 82);
    const incomingUnprotectedFirst = incoming.assetIds.some((assetId) => {
      const asset = index.assetById.get(assetId);
      return asset !== undefined && asset.kind === 'pick' && asset.round === 1 && asset.protection === 'unprotected';
    });
    if (!incomingBlueChipPlayer && !incomingUnprotectedFirst) {
      vetoes.push('No blue-chip headliner for a franchise star (requires an 82+ OVR player or an unprotected 1st-round pick).');
    }
  }
  return vetoes;
}

function acceptanceThreshold(
  index: TradeLeagueIndex,
  teamId: string,
  personality: TradeGmPersonality,
  incoming: TradeAssetRefs,
  outgoing: TradeAssetRefs,
  incomingPlayers: readonly TradePlayer[],
): number {
  const weights = tradeGmWeightsFor(personality);
  let threshold = weights.acceptanceThreshold;
  if (personality === 'win-now-desperate' && weights.starterAcceptanceThreshold !== null && incomingPlayers.some(isImmediateStarter)) {
    threshold = weights.starterAcceptanceThreshold;
  }
  if (personality === 'chaos-gm') {
    const rng = createRng(`${index.seed}:trade-chaos-threshold:${proposalThresholdKey(teamId, incoming, outgoing)}`);
    threshold = 0.9 + rng.next() * 0.22;
  }
  return Math.round(threshold * 10_000) / 10_000;
}

/**
 * Decision-only trade-side evaluation for the hot finder loop: same accept
 * logic as `evaluateTeamTradeSide` without constructing the result object,
 * player arrays, or veto messages for rejected candidates.
 */
export function isTeamTradeSideAccepted(
  index: TradeLeagueIndex,
  teamId: string,
  incoming: TradeAssetRefs,
  outgoing: TradeAssetRefs,
  precomputed: { readonly incomingValue: number; readonly outgoingValue: number },
): boolean {
  const personality = index.gmByTeam.get(teamId) ?? 'balanced';
  let hasIncomingStar = false;
  let incomingStarter = false;
  for (let i = 0; i < incoming.playerIds.length; i += 1) {
    const player = index.playerById.get(incoming.playerIds[i]!);
    if (player === undefined) throw new Error(`unknown player ${incoming.playerIds[i]!}`);
    if (personality === 'tank-commander' && isAgingStar(player)) return false;
    if (
      personality === 'analytics-lab' &&
      player.age >= 31 &&
      player.contract.yearsRemaining >= 3 &&
      playerContractSurplusDollars(player, index.snapshot.seasonYear) < -10_000_000
    ) {
      return false;
    }
    if (player.overall >= 78) incomingStarter = true;
    if (player.overall >= 82) hasIncomingStar = true;
  }
  let outgoingStar = false;
  for (let i = 0; i < outgoing.playerIds.length; i += 1) {
    const player = index.playerById.get(outgoing.playerIds[i]!);
    if (player === undefined) throw new Error(`unknown player ${outgoing.playerIds[i]!}`);
    if (player.overall >= 90) {
      outgoingStar = true;
      break;
    }
  }
  if (outgoingStar) {
    if (!hasIncomingStar) {
      let hasUnprotectedFirst = false;
      for (let i = 0; i < incoming.assetIds.length; i += 1) {
        const asset = index.assetById.get(incoming.assetIds[i]!);
        if (asset !== undefined && asset.kind === 'pick' && asset.round === 1 && asset.protection === 'unprotected') {
          hasUnprotectedFirst = true;
          break;
        }
      }
      if (!hasUnprotectedFirst) return false;
    }
  }
  const weights = tradeGmWeightsFor(personality);
  let threshold = weights.acceptanceThreshold;
  if (personality === 'win-now-desperate' && weights.starterAcceptanceThreshold !== null && incomingStarter) {
    threshold = weights.starterAcceptanceThreshold;
  }
  if (personality === 'chaos-gm') {
    const rng = createRng(`${index.seed}:trade-chaos-threshold:${proposalThresholdKey(teamId, incoming, outgoing)}`);
    threshold = 0.9 + rng.next() * 0.22;
  }
  const roundedThreshold = Math.round(threshold * 10_000) / 10_000;
  const requiredNetGain = precomputed.outgoingValue > 0 ? Math.round(precomputed.outgoingValue * (roundedThreshold - 1) * 100) / 100 : 0;
  return precomputed.incomingValue - precomputed.outgoingValue + 1e-6 >= requiredNetGain;
}

export function evaluateTeamTradeSide(
  index: TradeLeagueIndex,
  teamId: string,
  incoming: TradeAssetRefs,
  outgoing: TradeAssetRefs,
  precomputed?: { readonly incomingValue?: number; readonly outgoingValue?: number },
): TeamTradeEvaluation {
  const personality = index.gmByTeam.get(teamId) ?? 'balanced';
  const incomingPlayers = lookupPlayers(index, incoming.playerIds);
  const outgoingPlayers = lookupPlayers(index, outgoing.playerIds);
  const incomingValue = precomputed?.incomingValue ?? packageTradeValueForTeam(index, teamId, incoming);
  const outgoingValue = precomputed?.outgoingValue ?? packageTradeValueForTeam(index, teamId, outgoing);
  const threshold = acceptanceThreshold(index, teamId, personality, incoming, outgoing, incomingPlayers);
  const requiredNetGain = outgoingValue > 0 ? Math.round(outgoingValue * (threshold - 1) * 100) / 100 : 0;
  const rawNetGain = incomingValue - outgoingValue;
  const netGain = Math.round(rawNetGain * 100) / 100;
  const vetoes = tradeVetoes(index, personality, incoming, incomingPlayers, outgoingPlayers);
  const accepted = vetoes.length === 0 && rawNetGain + 1e-6 >= requiredNetGain;
  return {
    teamId,
    personality,
    incoming: { playerIds: [...incoming.playerIds], assetIds: [...incoming.assetIds] },
    outgoing: { playerIds: [...outgoing.playerIds], assetIds: [...outgoing.assetIds] },
    incomingValue,
    outgoingValue,
    netGain,
    requiredNetGain,
    threshold,
    accepted,
    vetoes,
  };
}

function refsExist(index: TradeLeagueIndex, refs: TradeAssetRefs): boolean {
  for (const playerId of refs.playerIds) {
    if (!index.playerById.has(playerId)) return false;
  }
  for (const assetId of refs.assetIds) {
    if (!index.assetById.has(assetId)) return false;
  }
  return true;
}

export function evaluateTradeProposal(index: TradeLeagueIndex, proposal: TradeProposal): TradeProposalEvaluation {
  const legality = validateTrade(index.snapshot, proposal);
  const teams: TeamTradeEvaluation[] = [];
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    if (side === undefined) continue;
    const incoming = tradeIncomingRefs(proposal, sideIndex);
    const outgoing: TradeAssetRefs = { playerIds: side.playerIds, assetIds: side.assetIds };
    if (!index.teamById.has(side.teamId)) continue;
    if (!refsExist(index, incoming) || !refsExist(index, outgoing)) continue;
    teams.push(evaluateTeamTradeSide(index, side.teamId, incoming, outgoing));
  }
  return {
    legal: legality.legal,
    legality,
    teams,
    acceptedByAll: legality.legal && teams.length === proposal.sides.length && teams.every((team) => team.accepted),
  };
}

import type {
  FranchiseId,
  HotSeatDraftAsset,
  HotSeatIncomingTradeOffer,
  HotSeatState,
  HotSeatTradeMarketWindow,
  HotSeatTradeRumor,
  HotSeatTradeRumorKind,
  PlayerId,
  TradeOffer,
  TradeProposal,
  TradeSide,
} from '@hoop-rush/data-contracts';
import { createRng, type Rng } from '../../sim/rng.ts';
import { shopTradeDraftAsset, shopTradePlayer } from '../../trade/finder.ts';
import { evaluateTeamTradeSide, type TeamTradeEvaluation } from '../../trade/gm.ts';
import { tradeDestinationIndex, tradeIncomingRefs, validateTrade } from '../../trade/legality.ts';
import {
  draftAssetTradeValue,
  playerTradeValue,
  type TradeLeagueIndex,
} from '../../trade/valuation.ts';
import { patienceBandFor } from '../../offseason/patience.ts';
import { evaluateHotSeatMorale } from './morale.ts';
import { buildHotSeatPatienceBoard, hotSeatPatienceAfterTeamMove } from './patience.ts';
import { hotSeatHardCapViolationMessage, hotSeatTeamPayrollDollars } from './hard-cap.ts';
import {
  expireHotSeatIncomingOffers,
  hotSeatPendingIncomingOffers,
  hotSeatShopTradeAsset,
  hotSeatShopTradePlayer,
  hotSeatTeamTradeAcceptance,
  hotSeatTeamTradeAcceptanceForIndex,
  hotSeatTradeRosterBoundsForPhase,
} from './trade-tools.ts';
import { toTradeLeagueIndex } from './projections.ts';
import {
  hotSeatLedgerEntryId,
  hotSeatOffseasonTradeSeed,
  hotSeatTradeMarketSeed,
} from './seeds.ts';
import { compareIds, round1 } from './util.ts';

export type HotSeatTradeWindow = HotSeatTradeMarketWindow;

/** Market temperature for a regular-season slot relative to the deadline. */
export function hotSeatTradeWindowForSlot(state: HotSeatState, slot: number): HotSeatTradeWindow {
  const deadline = state.header.tradeDeadlineSlot;
  if (slot >= deadline - 6) return 'deadline-week';
  if (slot >= deadline - 13) return 'ramp-up';
  return 'quiet-early';
}

function assetLabel(asset: HotSeatDraftAsset): string {
  const round = asset.round === 1 ? '1st' : '2nd';
  if (asset.kind === 'swap') {
    return `${String(asset.draftYear)} ${round}-round swap (${asset.protection})`;
  }
  return `${String(asset.draftYear)} ${round}-round pick (${asset.protection})`;
}

function namesFor(
  state: HotSeatState,
  playerIds: readonly string[],
  assetIds: readonly string[],
): { playerNames: string[]; assetLabels: string[] } {
  const playerNames = playerIds.map(
    (playerId) =>
      state.players.find((player) => player.playerId === playerId)?.displayName ?? playerId,
  );
  const assetLabels = assetIds.map((assetId) => {
    const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
    return asset === undefined ? assetId : assetLabel(asset);
  });
  return { playerNames, assetLabels };
}

function moveHealth(
  state: HotSeatState,
  playerId: string,
  fromTeamId: string,
  toTeamId: string,
): void {
  const fromHealth = state.season.health[fromTeamId];
  const entry = fromHealth?.players[playerId];
  if (fromHealth !== undefined) {
    fromHealth.players = Object.fromEntries(
      Object.entries(fromHealth.players).filter(([id]) => id !== playerId),
    );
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

function applyAiTradeMutation(state: HotSeatState, proposal: TradeProposal): void {
  proposal.sides.forEach((side, sideIndex) => {
    const destination = proposal.sides[tradeDestinationIndex(proposal.sides.length, sideIndex)];
    if (destination === undefined) return;
    for (const playerId of side.playerIds) {
      const player = state.players.find((entry) => entry.playerId === playerId);
      if (player === undefined) continue;
      moveHealth(state, playerId, side.teamId, destination.teamId);
      player.teamId = destination.teamId;
      player.starPatience = hotSeatPatienceAfterTeamMove(player.starPatience);
    }
    for (const assetId of side.assetIds) {
      const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset === undefined) continue;
      asset.ownerTeamId = destination.teamId;
    }
  });
}

function rosterCountsAfter(state: HotSeatState, proposal: TradeProposal): Map<string, number> {
  const slotByPlayer = new Map(
    state.players.map((player) => [player.playerId as string, player.rosterSlot ?? 'standard']),
  );
  const standardDelta = (playerIds: readonly string[]): number =>
    playerIds.filter((playerId) => slotByPlayer.get(playerId) !== 'two-way').length;
  const counts = new Map<string, number>();
  for (const team of state.teams) {
    counts.set(
      team.teamId,
      state.players.filter(
        (player) =>
          player.teamId === team.teamId && (player.rosterSlot ?? 'standard') !== 'two-way',
      ).length,
    );
  }
  proposal.sides.forEach((side, sideIndex) => {
    const incoming = tradeIncomingRefs(proposal, sideIndex);
    counts.set(
      side.teamId,
      (counts.get(side.teamId) ?? 0) -
        standardDelta(side.playerIds) +
        standardDelta(incoming.playerIds),
    );
  });
  return counts;
}

function baselineStandardCounts(state: HotSeatState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const team of state.teams) {
    counts.set(
      team.teamId,
      state.players.filter(
        (player) =>
          player.teamId === team.teamId && (player.rosterSlot ?? 'standard') !== 'two-way',
      ).length,
    );
  }
  return counts;
}

function proposalKey(proposal: TradeProposal): string {
  return JSON.stringify(
    proposal.sides.map((side) => ({
      teamId: side.teamId,
      players: [...side.playerIds].sort(),
      assets: [...side.assetIds].sort(),
    })),
  );
}

function teamNameOf(state: HotSeatState, teamId: string): string {
  return state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
}

/**
 * Executes an AI-versus-AI deal (two or three teams) only when generic
 * legality, Hot Seat roster bounds, every side's GM acceptance, and the
 * anti-fleecing/young-core safeguards all pass on the live state.
 */
function proposalTotalPlayers(proposal: TradeProposal): number {
  return proposal.sides.reduce((sum, side) => sum + side.playerIds.length, 0);
}

function proposalHardCapLegal(state: HotSeatState, proposal: TradeProposal): boolean {
  const salaryOf = (playerId: string): number =>
    state.players.find((player) => player.playerId === playerId)?.contract.salaryDollars ?? 0;
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    if (side === undefined) return false;
    const incoming = tradeIncomingRefs(proposal, sideIndex);
    const outSalary = side.playerIds.reduce((sum, id) => sum + salaryOf(id), 0);
    const inSalary = incoming.playerIds.reduce((sum, id) => sum + salaryOf(id), 0);
    const projected = hotSeatTeamPayrollDollars(state, side.teamId) - outSalary + inSalary;
    if (hotSeatHardCapViolationMessage(state, side.teamId, projected) !== null) return false;
  }
  return true;
}

/**
 * Check whether an AI trade moves at least one player and passes every
 * legality/roster/hard-cap gate. When `demandDriven` is true (a star has
 * formally requested a trade), the seller accepts a realistic multi-pick
 * + player haul without the strict diminishing-returns deadlock.
 */
function executeAiTrade(
  state: HotSeatState,
  proposal: TradeProposal,
  slot: number | null,
  summary: string,
  options: { readonly demandDriven?: boolean } = {},
): boolean {
  if (proposalTotalPlayers(proposal) === 0) return false;
  const index = toTradeLeagueIndex(state);
  const legality = validateTrade(index.snapshot, proposal);
  if (!legality.legal) return false;
  if (!proposalHardCapLegal(state, proposal)) return false;
  const rosterBounds = hotSeatTradeRosterBoundsForPhase(state.phase);
  const baseline = baselineStandardCounts(state);
  for (const [teamId, count] of rosterCountsAfter(state, proposal)) {
    const effectiveMin = Math.min(rosterBounds.min, baseline.get(teamId) ?? rosterBounds.min);
    if (count < effectiveMin || count > rosterBounds.max) return false;
  }
  const evaluations: TeamTradeEvaluation[] = [];
  const demandDriven = options.demandDriven === true;
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    if (side === undefined) return false;
    const acceptance = hotSeatTeamTradeAcceptance(state, proposal, side.teamId);
    if (acceptance === null) return false;
    if (demandDriven) {
      // For a formal trade demand, the seller (side 0) accepts a realistic
      // haul (raw return >= 0.58x of outgoing) and buyers must still pass
      // normal acceptance (never fleeced).
      const isSeller = sideIndex === 0;
      if (isSeller) {
        if (acceptance.gainRatio !== null && acceptance.gainRatio < 0.58) return false;
      } else if (!acceptance.accepted || acceptance.fleeced || acceptance.youngCoreBlocked) {
        return false;
      }
    } else if (
      !acceptance.accepted ||
      acceptance.fleecing ||
      acceptance.fleeced ||
      acceptance.youngCoreBlocked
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
  const transactionId = hotSeatLedgerEntryId(
    state.runSeed,
    'ai-trade',
    state.seasonYear,
    `${slot === null ? 'offseason' : String(slot)}:${proposalKey(proposal)}`,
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
    teamCOutgoingAssetLabels: outgoing[2]?.assetLabels.slice(0, 10) ?? [],
    teamCNetGain: third === undefined ? null : round1(evaluations[2]?.netGain ?? 0),
    summary: summary.slice(0, 320),
  };
  if (
    !state.leagueTransactions.some((entry) => entry.transactionId === transaction.transactionId)
  ) {
    state.leagueTransactions = [...state.leagueTransactions, transaction].slice(-200);
  }
  return true;
}

interface MarketCandidate {
  readonly sellerTeamId: FranchiseId;
  readonly playerId: PlayerId | null;
  readonly assetId: string | null;
  readonly kind: HotSeatTradeRumorKind;
}

function marketCandidates(state: HotSeatState, rng: Rng): MarketCandidate[] {
  const candidates: MarketCandidate[] = [];
  const seen = new Set<string>();
  const add = (candidate: MarketCandidate): void => {
    const key = `${candidate.sellerTeamId}:${candidate.playerId ?? ''}:${candidate.assetId ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(candidate);
  };
  const aiPlayers = [...state.players]
    .filter((player) => player.teamId !== state.userTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));

  const demandIds = new Set(
    buildHotSeatPatienceBoard(state)
      .players.filter(
        (player) =>
          player.teamId !== state.userTeamId &&
          player.band === 'trade-demand' &&
          patienceBandFor(player.patience) === 'trade-demand',
      )
      .map((player) => player.playerId as string),
  );
  // Also fold locker-room public demands (e.g. broken promises / benching)
  // so unhappy players actually spark rumors and trades.
  for (const team of state.teams) {
    if (team.teamId === state.userTeamId) continue;
    for (const assessment of evaluateHotSeatMorale(state, team.teamId).publicDemands) {
      if (assessment.overall >= 78) demandIds.add(assessment.playerId);
    }
  }
  for (const player of aiPlayers) {
    if (demandIds.has(player.playerId) && player.summaryRatings.overallRating >= 78) {
      add({
        sellerTeamId: player.teamId,
        playerId: player.playerId,
        assetId: null,
        kind: 'star-demand',
      });
    }
  }
  for (const team of [...state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    if (team.teamId === state.userTeamId) continue;
    const roster = aiPlayers.filter((player) => player.teamId === team.teamId);
    if (team.gmPersonality === 'tank-commander') {
      const vets = roster
        .filter((player) => player.age >= 27 || player.summaryRatings.overallRating >= 78)
        .sort(
          (left, right) =>
            right.age - left.age ||
            right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
            compareIds(left.playerId, right.playerId),
        )
        .slice(0, 2);
      for (const player of vets) {
        add({
          sellerTeamId: team.teamId,
          playerId: player.playerId,
          assetId: null,
          kind: 'seller-window',
        });
      }
    }
    const expiring = roster
      .filter(
        (player) =>
          player.contract.yearsRemaining <= 2 &&
          player.age >= 28 &&
          player.summaryRatings.overallRating >= 74,
      )
      .sort((left, right) => compareIds(left.playerId, right.playerId));
    for (const player of expiring.slice(0, 1)) {
      add({
        sellerTeamId: team.teamId,
        playerId: player.playerId,
        assetId: null,
        kind: 'salary-dump',
      });
    }
    if (team.gmPersonality === 'chaos-gm' && roster.length > 0 && rng.chance(0.55)) {
      const starters = roster.filter((player) => player.summaryRatings.overallRating >= 76);
      const pick = (starters.length > 0 ? rng.pick(starters) : undefined) ?? roster[0];
      if (pick !== undefined) {
        add({
          sellerTeamId: team.teamId,
          playerId: pick.playerId,
          assetId: null,
          kind: 'quiet-feeler',
        });
      }
    }
    // Only win-now / chaos front offices actively dangle future firsts
    // mid-season, cutting down on empty pick-for-pick churn.
    if (team.gmPersonality === 'win-now-desperate' || team.gmPersonality === 'chaos-gm') {
      const picks = state.draftAssets
        .filter(
          (asset) =>
            asset.ownerTeamId === team.teamId &&
            asset.kind === 'pick' &&
            asset.round === 1 &&
            asset.draftYear > state.seasonYear &&
            asset.protection !== 'lottery',
        )
        .sort((left, right) => compareIds(left.pickId, right.pickId));
      const pick = picks[0];
      if (pick !== undefined) {
        add({
          sellerTeamId: team.teamId,
          playerId: null,
          assetId: pick.pickId,
          kind: 'pick-shopping',
        });
      }
    }
  }
  return candidates.sort((left, right) => {
    const leftKey = `${left.sellerTeamId}:${left.playerId ?? left.assetId ?? ''}`;
    const rightKey = `${right.sellerTeamId}:${right.playerId ?? right.assetId ?? ''}`;
    return compareIds(leftKey, rightKey);
  });
}

function proposalPassesSafeguards(index: TradeLeagueIndex, proposal: TradeProposal): boolean {
  if (proposalTotalPlayers(proposal) === 0) return false;
  if (!validateTrade(index.snapshot, proposal).legal) return false;
  for (const side of proposal.sides) {
    const acceptance = hotSeatTeamTradeAcceptanceForIndex(index, proposal, side.teamId);
    if (
      acceptance === null ||
      !acceptance.accepted ||
      acceptance.fleecing ||
      acceptance.fleeced ||
      acceptance.youngCoreBlocked
    ) {
      return false;
    }
  }
  return true;
}

interface FoundProposal {
  readonly proposal: TradeProposal;
  readonly reason: string;
  readonly partnerTeamId: FranchiseId;
  readonly demandDriven?: boolean;
}

/**
 * Dedicated blockbuster package builder for players formally demanding a
 * trade. Unlike the standard 3-item `shopTradePlayer` search (which stalls
 * under package diminishing returns), this builds realistic NBA star-demand
 * hauls: 1-2 salary-matching players (young pieces or starters) plus up to
 * 3-4 first-round picks, checking salary legality, roster bounds, hard caps,
 * and buyer willingness.
 */
function findStarDemandBlockbuster(
  state: HotSeatState,
  sellerTeamId: FranchiseId,
  playerId: PlayerId,
  rng: Rng,
): FoundProposal | null {
  const index = toTradeLeagueIndex(state);
  const star = index.playerById.get(playerId);
  if (star === undefined || star.teamId !== sellerTeamId) return null;
  const starValue = playerTradeValue(index, playerId, sellerTeamId);
  const bounds = hotSeatTradeRosterBoundsForPhase(state.phase);
  const baseline = baselineStandardCounts(state);
  const starSalary = star.contract.salaryDollars;
  const contenders = [...state.teams]
    .filter((team) => team.teamId !== sellerTeamId && team.teamId !== state.userTeamId)
    .filter((team) => !(team.gmPersonality === 'tank-commander' && star.age >= 26))
    .map((team) => {
      const teamPlayers = index.playersByTeam.get(team.teamId) ?? [];
      const avgOvr =
        teamPlayers.length === 0
          ? 65
          : [...teamPlayers]
              .sort((a, b) => b.overall - a.overall)
              .slice(0, 5)
              .reduce((sum, p) => sum + p.overall, 0) / Math.min(5, teamPlayers.length);
      const personalityBoost =
        team.gmPersonality === 'win-now-desperate'
          ? 8
          : team.gmPersonality === 'chaos-gm'
            ? 6
            : team.gmPersonality === 'balanced'
              ? 2
              : 0;
      return { team, score: avgOvr + personalityBoost + rng.next() * 4 };
    })
    .sort(
      (left, right) => right.score - left.score || compareIds(left.team.teamId, right.team.teamId),
    );

  for (const { team: buyer } of contenders.slice(0, 12)) {
    const buyerPlayers = [...(index.playersByTeam.get(buyer.teamId) ?? [])].sort(
      (left, right) =>
        Math.abs(left.contract.salaryDollars - starSalary) -
          Math.abs(right.contract.salaryDollars - starSalary) ||
        right.overall - left.overall ||
        compareIds(left.playerId, right.playerId),
    );
    const matchingPlayers = buyerPlayers.filter((player) => player.overall >= 72);
    const firstRoundPicks = [...(index.assetsByTeam.get(buyer.teamId) ?? [])]
      .filter(
        (asset) => asset.kind === 'pick' && asset.round === 1 && asset.year > state.seasonYear,
      )
      .sort((left, right) => left.year - right.year || compareIds(left.assetId, right.assetId));

    const playerBundles: PlayerId[][] = [];
    for (const headliner of matchingPlayers.slice(0, 4)) {
      playerBundles.push([headliner.playerId as PlayerId]);
    }
    for (let i = 0; i < Math.min(3, matchingPlayers.length); i += 1) {
      for (let j = i + 1; j < Math.min(5, matchingPlayers.length); j += 1) {
        const first = matchingPlayers[i];
        const second = matchingPlayers[j];
        if (first === undefined || second === undefined) continue;
        playerBundles.push([first.playerId as PlayerId, second.playerId as PlayerId]);
      }
    }

    for (const outgoingPlayers of playerBundles) {
      const playerRawValue = outgoingPlayers.reduce(
        (sum, id) => sum + playerTradeValue(index, id, sellerTeamId),
        0,
      );
      const maxPicksToTry = Math.min(4, firstRoundPicks.length);
      for (let pickCount = 0; pickCount <= maxPicksToTry; pickCount += 1) {
        const assetIds = firstRoundPicks.slice(0, pickCount).map((asset) => asset.assetId);
        const pickRawValue = assetIds.reduce(
          (sum, id) => sum + draftAssetTradeValue(index, id, sellerTeamId),
          0,
        );
        const totalSellerRaw = playerRawValue + pickRawValue;
        // Seller accepts a realistic star-demand haul (at least 0.58x raw).
        if (starValue > 0 && totalSellerRaw < starValue * 0.58) continue;
        if (starValue > 0 && totalSellerRaw > starValue * 1.45) continue;
        const proposal: TradeProposal = {
          sides: [
            { teamId: sellerTeamId, playerIds: [playerId], assetIds: [] },
            { teamId: buyer.teamId, playerIds: outgoingPlayers, assetIds },
          ],
        };
        if (!validateTrade(index.snapshot, proposal).legal) continue;
        if (!proposalHardCapLegal(state, proposal)) continue;
        let withinBounds = true;
        for (const [teamId, count] of rosterCountsAfter(state, proposal)) {
          const effectiveMin = Math.min(bounds.min, baseline.get(teamId) ?? bounds.min);
          if (count < effectiveMin || count > bounds.max) withinBounds = false;
        }
        if (!withinBounds) continue;
        const buyerAcceptance = hotSeatTeamTradeAcceptanceForIndex(index, proposal, buyer.teamId);
        if (
          buyerAcceptance === null ||
          buyerAcceptance.fleeced ||
          buyerAcceptance.youngCoreBlocked
        ) {
          continue;
        }
        // Buyer jumps at acquiring a demanding star if raw value is fair
        // (even if diminishing weights penalize outgoing pick stacks).
        const buyerStarValue = playerTradeValue(index, playerId, buyer.teamId);
        const buyerOutgoingRaw = buyerAcceptance.outgoingRawValue;
        if (buyerOutgoingRaw > 0 && buyerStarValue / buyerOutgoingRaw < 0.85) continue;
        const pickNote =
          assetIds.length === 0
            ? ''
            : ` + ${String(assetIds.length)} future 1st${assetIds.length === 1 ? '' : 's'}`;
        return {
          proposal,
          partnerTeamId: buyer.teamId,
          demandDriven: true,
          reason: `Blockbuster demand deal: ${teamNameOf(state, sellerTeamId)} grants ${star.displayName}'s trade request to ${buyer.displayName} for ${String(outgoingPlayers.length)} player${outgoingPlayers.length === 1 ? '' : 's'}${pickNote}.`,
        };
      }
    }
  }
  return null;
}

function findProposalForCandidate(
  state: HotSeatState,
  candidate: MarketCandidate,
  rng: Rng,
  options: { readonly allowThreeTeam: boolean },
): FoundProposal | null {
  if (candidate.kind === 'star-demand' && candidate.playerId !== null) {
    const blockbuster = findStarDemandBlockbuster(
      state,
      candidate.sellerTeamId,
      candidate.playerId,
      rng,
    );
    if (blockbuster !== null) return blockbuster;
  }
  const index = toTradeLeagueIndex(state);
  let offers: TradeOffer[];
  try {
    offers =
      candidate.playerId !== null
        ? shopTradePlayer(index, candidate.sellerTeamId, candidate.playerId, { maxOffers: 3 })
        : shopTradeDraftAsset(index, candidate.sellerTeamId, candidate.assetId ?? '', {
            maxOffers: 3,
          });
  } catch {
    offers = [];
  }
  const viable = offers.filter(
    (offer) =>
      offer.partnerTeamId !== candidate.sellerTeamId &&
      offer.partnerTeamId !== state.userTeamId &&
      proposalPassesSafeguards(index, offer.proposal),
  );
  if (viable.length > 0) {
    const offer = viable[rng.nextInt(0, Math.min(viable.length, 3) - 1)] ?? viable[0];
    if (offer !== undefined) {
      return { proposal: offer.proposal, reason: offer.reason, partnerTeamId: offer.partnerTeamId };
    }
  }
  if (options.allowThreeTeam && candidate.playerId !== null) {
    const threeTeam = findHotSeatThreeTeamProposal(
      state,
      candidate.sellerTeamId,
      candidate.playerId,
    );
    if (threeTeam !== null) {
      const partner = threeTeam.sides[1];
      if (partner !== undefined) {
        return {
          proposal: threeTeam,
          reason: `${teamNameOf(state, candidate.sellerTeamId)} needed a third team brokering the salary math.`,
          partnerTeamId: partner.teamId,
        };
      }
    }
  }
  return null;
}

/**
 * Bounded deterministic search for a three-team cycle around one shopped
 * player: seller A sends the target to B, B sends a single piece to C, and
 * C sends a single piece back to A. First passing cycle in sorted order wins.
 */
export function findHotSeatThreeTeamProposal(
  state: HotSeatState,
  sellerTeamId: FranchiseId,
  playerId: PlayerId,
): TradeProposal | null {
  const index = toTradeLeagueIndex(state);
  const target = index.playerById.get(playerId);
  if (target === undefined || target.teamId !== sellerTeamId) return null;
  type Item = {
    readonly playerIds: readonly PlayerId[];
    readonly assetIds: readonly TradeSide['assetIds'][number][];
  };
  const itemsFor = (teamId: string, minOverall: number, take: number): Item[] => {
    const players = [...(index.playersByTeam.get(teamId) ?? [])]
      .filter((player) => player.overall >= minOverall && player.playerId !== playerId)
      .sort(
        (left, right) => right.overall - left.overall || compareIds(left.playerId, right.playerId),
      )
      .slice(0, take)
      .map((player) => ({ playerIds: [player.playerId], assetIds: [] }));
    const picks = [...(index.assetsByTeam.get(teamId) ?? [])]
      .filter((asset) => asset.kind === 'pick' && asset.round === 1)
      .sort((left, right) => compareIds(left.assetId, right.assetId))
      .slice(0, 2);
    const pickItems = picks.map((asset) => ({ playerIds: [], assetIds: [asset.assetId] }));
    const comboItems: Item[] = [];
    const leadPlayer = players[0];
    const leadPick = picks[0];
    if (leadPlayer !== undefined && leadPick !== undefined) {
      comboItems.push({
        playerIds: [...leadPlayer.playerIds],
        assetIds: [leadPick.assetId],
      });
    }
    return [...players, ...comboItems, ...pickItems];
  };
  const partnerTeams = [...state.teams]
    .filter((team) => team.teamId !== sellerTeamId && team.teamId !== state.userTeamId)
    .sort((left, right) => compareIds(left.teamId, right.teamId));
  let attempts = 0;
  for (const partner of partnerTeams) {
    const partnerItems = itemsFor(partner.teamId, 72, 6);
    if (partnerItems.length === 0) continue;
    const thirdTeams = partnerTeams.filter((team) => team.teamId !== partner.teamId);
    for (const third of thirdTeams) {
      const thirdItems = itemsFor(third.teamId, 68, 4);
      for (const partnerItem of partnerItems) {
        for (const thirdItem of thirdItems) {
          attempts += 1;
          if (attempts > 1200) return null;
          const proposal: TradeProposal = {
            sides: [
              { teamId: sellerTeamId, playerIds: [playerId], assetIds: [] },
              {
                teamId: partner.teamId,
                playerIds: [...partnerItem.playerIds],
                assetIds: [...partnerItem.assetIds],
              },
              {
                teamId: third.teamId,
                playerIds: [...thirdItem.playerIds],
                assetIds: [...thirdItem.assetIds],
              },
            ],
          };
          if (!proposalPassesSafeguards(index, proposal)) continue;
          const bounds = hotSeatTradeRosterBoundsForPhase(state.phase);
          const baseline = baselineStandardCounts(state);
          const counts = rosterCountsAfter(state, proposal);
          let withinBounds = true;
          for (const [teamId, count] of counts) {
            const effectiveMin = Math.min(bounds.min, baseline.get(teamId) ?? bounds.min);
            if (count < effectiveMin || count > bounds.max) withinBounds = false;
          }
          if (!withinBounds) continue;
          return proposal;
        }
      }
    }
  }
  return null;
}

function dealSummary(state: HotSeatState, proposal: TradeProposal, reason: string): string {
  const names = proposal.sides.map((side) => teamNameOf(state, side.teamId));
  const joined = names.join(' + ');
  return `${joined} agreed: ${reason}`.slice(0, 320);
}

function rumorHeadline(
  kind: HotSeatTradeRumorKind,
  state: HotSeatState,
  candidate: MarketCandidate,
  partnerTeamId: string | null,
): string {
  const teamName = teamNameOf(state, candidate.sellerTeamId);
  const playerName =
    candidate.playerId === null
      ? null
      : (state.players.find((player) => player.playerId === candidate.playerId)?.displayName ??
        null);
  const partnerName = partnerTeamId === null ? null : teamNameOf(state, partnerTeamId);
  switch (kind) {
    case 'star-demand':
      return `${playerName ?? 'Star'} camp pushing for a fresh start`;
    case 'seller-window':
      return `${teamName} open for business around ${playerName ?? 'their veterans'}`;
    case 'salary-dump':
      return `${teamName} shopping ${playerName ?? 'an expiring contract'} hard`;
    case 'pick-shopping':
      return `${teamName} listening on future first-round picks`;
    case 'three-team':
      return `Three-team talks heating up around ${playerName ?? 'the block'}`;
    case 'buyer-window':
      return `${partnerName ?? 'A rival'} circling ${playerName ?? 'the market'}`;
    default:
      return `Quiet phones buzzing around ${playerName ?? teamName}`;
  }
}

function pushRumor(state: HotSeatState, rumor: HotSeatTradeRumor): void {
  state.tradeRumors = [...state.tradeRumors, rumor].slice(-60);
}

function trimIncomingOffers(state: HotSeatState): void {
  if (state.incomingTradeOffers.length <= 24) return;
  const pending = state.incomingTradeOffers.filter((offer) => offer.status === 'pending');
  const resolved = state.incomingTradeOffers.filter((offer) => offer.status !== 'pending');
  state.incomingTradeOffers = [...resolved.slice(-(24 - pending.length)), ...pending].slice(-24);
}

function maybeCreateIncomingOffer(
  state: HotSeatState,
  slot: number | null,
  window: HotSeatTradeWindow,
  rng: Rng,
): boolean {
  const pendingCap = window === 'deadline-week' ? 3 : 2;
  if (hotSeatPendingIncomingOffers(state).length >= pendingCap) return false;
  // An offer pitched at the deadline slot itself would already be dead
  // (in-season trades lock once the deadline slot completes).
  if (slot !== null && slot >= state.header.tradeDeadlineSlot) return false;
  if (slot !== null) {
    const createdSlots = state.incomingTradeOffers
      .filter((offer) => offer.seasonKey === state.seasonKey)
      .map((offer) => offer.createdSlot)
      .filter((value): value is number => value !== null);
    const lastCreated = createdSlots.length > 0 ? Math.max(...createdSlots) : null;
    if (lastCreated !== null && slot - lastCreated < 5) return false;
  }
  const collected: ReturnType<typeof hotSeatShopTradePlayer> = [];
  const userPlayers = [...state.players]
    .filter((player) => player.teamId === state.userTeamId)
    .filter(
      (player) => !(player.age <= 23 && Math.round(player.summaryRatings.overallRating) >= 85),
    )
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )
    .slice(0, 4);
  for (const player of userPlayers) {
    try {
      collected.push(...hotSeatShopTradePlayer(state, player.playerId, { maxOffers: 2 }));
    } catch {
      // Player may have moved since the snapshot; skip quietly.
    }
  }
  const userPicks = state.draftAssets
    .filter(
      (asset) =>
        asset.ownerTeamId === state.userTeamId &&
        asset.kind === 'pick' &&
        asset.round === 1 &&
        asset.draftYear > state.seasonYear,
    )
    .sort((left, right) => compareIds(left.pickId, right.pickId))
    .slice(0, 2);
  for (const asset of userPicks) {
    try {
      collected.push(...hotSeatShopTradeAsset(state, asset.pickId, { maxOffers: 2 }));
    } catch {
      continue;
    }
  }
  if (collected.length === 0) return false;
  collected.sort(
    (left, right) =>
      right.returnValueToShopTeam -
        right.outgoingValueFromShopTeam -
        (left.returnValueToShopTeam - left.outgoingValueFromShopTeam) ||
      compareIds(left.offerId, right.offerId),
  );
  const offer = collected[rng.nextInt(0, Math.min(collected.length, 3) - 1)] ?? collected[0];
  if (offer === undefined) return false;
  const partnerName = teamNameOf(state, offer.partnerTeamId);
  const userAcceptance = hotSeatTeamTradeAcceptance(state, offer.proposal, state.userTeamId);
  const partnerAcceptance = hotSeatTeamTradeAcceptance(state, offer.proposal, offer.partnerTeamId);
  const offerId = hotSeatLedgerEntryId(
    state.runSeed,
    'incoming-offer',
    state.seasonYear,
    `${slot === null ? 'offseason' : String(slot)}:${proposalKey(offer.proposal)}`,
  );
  if (state.incomingTradeOffers.some((entry) => entry.offerId === offerId)) return false;
  const deadline = state.header.tradeDeadlineSlot;
  const expiresSlot =
    slot === null
      ? null
      : Math.min(
          deadline,
          slot + (window === 'deadline-week' ? rng.nextInt(2, 4) : rng.nextInt(7, 12)),
        );
  const incoming: HotSeatIncomingTradeOffer = {
    offerId,
    seasonKey: state.seasonKey,
    partnerTeamId: offer.partnerTeamId,
    partnerTeamName: partnerName,
    proposal: offer.proposal,
    reason: `${offer.reason} Timeline fit checked against your direction before the call.`.slice(
      0,
      320,
    ),
    status: 'pending',
    marketWindow: window,
    createdSlot: slot,
    expiresSlot,
    resolvedSlot: null,
    edited: false,
    userNetGain: round1(userAcceptance?.netGain ?? 0),
    partnerNetGain: round1(partnerAcceptance?.netGain ?? 0),
  };
  state.incomingTradeOffers = [...state.incomingTradeOffers, incoming];
  trimIncomingOffers(state);
  return true;
}

function createRumor(
  state: HotSeatState,
  slot: number | null,
  window: HotSeatTradeWindow,
  candidate: MarketCandidate,
  found: FoundProposal | null,
  rng: Rng,
): HotSeatTradeRumor {
  const deadline = state.header.tradeDeadlineSlot;
  const gap =
    window === 'deadline-week'
      ? rng.nextInt(1, 3)
      : window === 'ramp-up'
        ? rng.nextInt(3, 7)
        : rng.nextInt(6, 13);
  const resolveSlot = slot === null ? null : Math.min(deadline, slot + gap);
  const kind: HotSeatTradeRumorKind =
    found !== null && found.proposal.sides.length === 3 ? 'three-team' : candidate.kind;
  const baseConfidence: Record<HotSeatTradeRumorKind, number> = {
    'quiet-feeler': 45,
    'buyer-window': 60,
    'seller-window': 62,
    'star-demand': 78,
    'pick-shopping': 66,
    'salary-dump': 58,
    'three-team': 54,
  };
  const windowBonus =
    window === 'deadline-week' ? 14 : window === 'ramp-up' ? 8 : window === 'offseason' ? 6 : 0;
  const confidence = Math.max(
    25,
    Math.min(
      94,
      (found === null ? baseConfidence[kind] - 18 : baseConfidence[kind]) +
        windowBonus +
        rng.nextInt(-6, 8),
    ),
  );
  const player =
    candidate.playerId === null
      ? undefined
      : state.players.find((entry) => entry.playerId === candidate.playerId);
  const proposal = found?.proposal ?? null;
  const partnerTeamId = found?.partnerTeamId ?? null;
  const third = proposal?.sides[2] ?? null;
  const headline = rumorHeadline(kind, state, candidate, partnerTeamId);
  const detail =
    found === null
      ? `${teamNameOf(state, candidate.sellerTeamId)} is gauging the market${player === undefined ? '' : ` on ${player.displayName}`}; no framework is real yet.`
      : `${teamNameOf(state, candidate.sellerTeamId)} and ${teamNameOf(state, found.partnerTeamId)} built a real framework${third === null ? '' : ` with ${teamNameOf(state, third.teamId)} brokering the math`}. ${found.reason}`;
  let rumorId = hotSeatLedgerEntryId(
    state.runSeed,
    'trade-rumor',
    state.seasonYear,
    `${slot === null ? 'offseason' : String(slot)}:${proposal === null ? `${candidate.sellerTeamId}:${candidate.playerId ?? candidate.assetId ?? ''}` : proposalKey(proposal)}`,
  );
  let suffix = 0;
  while (state.tradeRumors.some((entry) => entry.rumorId === rumorId)) {
    suffix += 1;
    rumorId = `${rumorId}-${String(suffix)}`;
  }
  const rumor: HotSeatTradeRumor = {
    rumorId,
    seasonKey: state.seasonKey,
    marketWindow: window,
    kind,
    status: 'open',
    slot,
    resolveSlot,
    playerId: candidate.playerId,
    playerName: player?.displayName ?? null,
    teamId: candidate.sellerTeamId,
    teamName: teamNameOf(state, candidate.sellerTeamId),
    partnerTeamId,
    partnerTeamName: partnerTeamId === null ? null : teamNameOf(state, partnerTeamId),
    thirdTeamId: third?.teamId ?? null,
    thirdTeamName: third === null ? null : teamNameOf(state, third.teamId),
    headline: headline.slice(0, 160),
    detail: detail.slice(0, 320),
    confidence,
    proposal,
  };
  pushRumor(state, rumor);
  return rumor;
}

/**
 * Daily seeded trade-market tick for the regular season. Quiet early
 * weeks mostly whisper (rumors build, rarely close); ramp-up converts
 * some; deadline week is active every day. Due rumors close through the
 * same legality/acceptance gates as direct deals, and rival offers land
 * in the user's persistent inbox with a real clock on them.
 */
export function runProactiveAiTrades(
  state: HotSeatState,
  slot: number,
): { tradesExecuted: number; rumorsCreated: number; offersCreated: number } {
  const zero = { tradesExecuted: 0, rumorsCreated: 0, offersCreated: 0 };
  if (state.status !== 'active' && state.status !== 'continued') return zero;
  if (state.phase !== 'regular-season') return zero;
  const deadline = state.header.tradeDeadlineSlot;
  // Offers lapse on the deadline even though no new market activity runs
  // past it, so expiry sweeps before the slot guard below — as of the
  // tick slot, so ticks after the deadline still sweep lapsed offers
  // even when completedRegularSlots has not caught up (direct tick
  // callers).
  expireHotSeatIncomingOffers(state, slot);
  if (slot < 1 || slot > deadline) return zero;
  const window = hotSeatTradeWindowForSlot(state, slot);
  const baseSeed = hotSeatTradeMarketSeed(state.runSeed, state.seasonYear, slot);
  const rumorRng = createRng(`${baseSeed}:rumors`);
  const dealRng = createRng(`${baseSeed}:deals`);
  const offerRng = createRng(`${baseSeed}:offers`);
  const execRng = createRng(`${baseSeed}:execute`);
  const dailyCap = window === 'deadline-week' ? 3 : window === 'ramp-up' ? 2 : 1;
  let tradesExecuted = 0;
  let rumorsCreated = 0;
  let offersCreated = 0;

  const openCap = window === 'deadline-week' ? 4 : window === 'ramp-up' ? 3 : 2;
  const openCount = state.tradeRumors.filter(
    (rumor) => rumor.status === 'open' && rumor.seasonKey === state.seasonKey,
  ).length;
  const rumorChance = window === 'deadline-week' ? 0.55 : window === 'ramp-up' ? 0.38 : 0.2;
  if ((slot === deadline || rumorRng.chance(rumorChance)) && openCount < openCap) {
    const candidates = marketCandidates(state, rumorRng);
    if (candidates.length > 0) {
      const demandCandidates = candidates.filter((entry) => entry.kind === 'star-demand');
      const useDemand = demandCandidates.length > 0 && rumorRng.chance(0.55);
      const pool = useDemand ? demandCandidates : candidates;
      const candidate = pool[rumorRng.nextInt(0, pool.length - 1)];
      if (candidate !== undefined) {
        const allowThree =
          window !== 'quiet-early' && (window === 'deadline-week' || rumorRng.chance(0.5));
        const found = findProposalForCandidate(state, candidate, rumorRng, {
          allowThreeTeam: allowThree,
        });
        if (found === null || proposalTotalPlayers(found.proposal) > 0) {
          createRumor(state, slot, window, candidate, found, rumorRng);
          rumorsCreated += 1;
        }
      }
    }
  }

  const dueRumors = state.tradeRumors
    .filter(
      (rumor) =>
        rumor.status === 'open' &&
        rumor.seasonKey === state.seasonKey &&
        rumor.resolveSlot !== null &&
        rumor.resolveSlot <= slot,
    )
    .sort(
      (left, right) =>
        (left.resolveSlot ?? 0) - (right.resolveSlot ?? 0) ||
        compareIds(left.rumorId, right.rumorId),
    );
  for (const rumor of dueRumors) {
    if (tradesExecuted < dailyCap) {
      const closes = rumor.proposal !== null && execRng.chance(rumor.confidence / 100);
      if (closes && rumor.proposal !== null) {
        const applied = executeAiTrade(
          state,
          rumor.proposal,
          slot,
          dealSummary(state, rumor.proposal, rumor.detail),
          { demandDriven: rumor.kind === 'star-demand' },
        );
        rumor.status = applied ? 'executed' : 'fizzled';
        if (applied) tradesExecuted += 1;
        continue;
      }
      if (slot < deadline) continue;
    }
    if (slot >= deadline) {
      rumor.status = 'fizzled';
    }
  }

  const seasonDeals = state.leagueTransactions.filter(
    (entry) => entry.seasonKey === state.seasonKey && entry.slot !== null,
  ).length;
  const directChance = window === 'deadline-week' ? 0.45 : window === 'ramp-up' ? 0.24 : 0.06;
  const shouldTryDirect =
    (slot === deadline && tradesExecuted === 0) ||
    (directChance > 0 && dealRng.chance(directChance));
  if (shouldTryDirect && tradesExecuted < dailyCap && seasonDeals < 14) {
    const candidates = marketCandidates(state, dealRng);
    const demandCandidates = candidates.filter((entry) => entry.kind === 'star-demand');
    const playerCandidates = candidates.filter((entry) => entry.playerId !== null);
    const maxAttempts =
      slot === deadline && tradesExecuted === 0
        ? Math.min(10, Math.max(playerCandidates.length, candidates.length))
        : Math.min(3, candidates.length);
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (tradesExecuted >= dailyCap) break;
      const pool =
        attempt === 0 && demandCandidates.length > 0 && dealRng.chance(0.65)
          ? demandCandidates
          : playerCandidates.length > 0
            ? playerCandidates
            : candidates;
      const candidate =
        slot === deadline && tradesExecuted === 0 && attempt < pool.length
          ? pool[attempt]
          : pool[dealRng.nextInt(0, pool.length - 1)];
      if (candidate === undefined) break;
      const found = findProposalForCandidate(state, candidate, dealRng, {
        allowThreeTeam: window === 'deadline-week' || candidate.kind === 'star-demand',
      });
      if (found === null) continue;
      const applied = executeAiTrade(
        state,
        found.proposal,
        slot,
        dealSummary(state, found.proposal, found.reason),
        { demandDriven: found.demandDriven === true },
      );
      if (applied) {
        tradesExecuted += 1;
        break;
      }
    }
  }
  // If deadline day ends with zero completed deals, let AI front offices
  // explore broader rotation swaps (still strictly player-for-player and
  // gated by every legality, salary, roster, and acceptance check).
  if (slot === deadline && tradesExecuted === 0 && seasonDeals < 14) {
    const fallbackPlayers = [...state.players]
      .filter((player) => player.teamId !== state.userTeamId)
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      )
      .slice(0, 12);
    for (const player of fallbackPlayers) {
      const candidate: MarketCandidate = {
        sellerTeamId: player.teamId,
        playerId: player.playerId,
        assetId: null,
        kind: 'quiet-feeler',
      };
      const found = findProposalForCandidate(state, candidate, dealRng, {
        allowThreeTeam: true,
      });
      if (found === null) continue;
      const applied = executeAiTrade(
        state,
        found.proposal,
        slot,
        dealSummary(state, found.proposal, found.reason),
      );
      if (applied) {
        tradesExecuted += 1;
        break;
      }
    }
  }

  const offerChance = window === 'deadline-week' ? 0.2 : window === 'ramp-up' ? 0.09 : 0.05;
  if (offerRng.chance(offerChance)) {
    if (maybeCreateIncomingOffer(state, slot, window, offerRng)) offersCreated += 1;
  }
  return { tradesExecuted, rumorsCreated, offersCreated };
}

/**
 * Offseason market after free agency settles: a seeded handful of AI deals
 * (closes are announced by same-day rumors so the wire saw them coming),
 * occasional fizzles, and room for one rival offer in the user's inbox.
 * Idempotent per season cycle.
 */
export function runHotSeatOffseasonAiTrades(state: HotSeatState): {
  tradesExecuted: number;
  rumorsCreated: number;
  offersCreated: number;
} {
  const zero = { tradesExecuted: 0, rumorsCreated: 0, offersCreated: 0 };
  if (state.phase !== 'options-extensions-fa') return zero;
  if (state.offseason?.completed !== true) return zero;
  if (
    state.tradeRumors.some(
      (rumor) => rumor.seasonKey === state.seasonKey && rumor.marketWindow === 'offseason',
    )
  ) {
    return zero;
  }
  expireHotSeatIncomingOffers(state);
  const baseSeed = hotSeatOffseasonTradeSeed(state.runSeed, state.seasonYear);
  const rng = createRng(`${baseSeed}:offseason-market`);
  let tradesExecuted = 0;
  let rumorsCreated = 0;
  let offersCreated = 0;
  const attempts = rng.nextInt(3, 5);
  const triedKeys = new Set<string>();
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const candidates = marketCandidates(state, rng);
    if (candidates.length === 0) break;
    const demandCandidates = candidates.filter(
      (entry) =>
        entry.kind === 'star-demand' &&
        !triedKeys.has(`${entry.sellerTeamId}:${entry.playerId ?? ''}`),
    );
    const pool = demandCandidates.length > 0 ? demandCandidates : candidates;
    const candidate = pool[rng.nextInt(0, pool.length - 1)];
    if (candidate === undefined) break;
    triedKeys.add(`${candidate.sellerTeamId}:${candidate.playerId ?? ''}`);
    const found = findProposalForCandidate(state, candidate, rng, {
      allowThreeTeam: rng.chance(0.45),
    });
    // Rumor-only passes (no real framework) never reach the wire: a
    // rumor created and fizzled in the same tick is just noise. Real
    // frameworks either close now or stay open for the offseason window
    // and fizzle when it closes.
    if (found === null) continue;
    const rumor = createRumor(state, null, 'offseason', candidate, found, rng);
    rumorsCreated += 1;
    if (rng.chance(rumor.confidence / 100)) {
      const applied = executeAiTrade(
        state,
        found.proposal,
        null,
        dealSummary(state, found.proposal, found.reason),
        { demandDriven: found.demandDriven === true },
      );
      rumor.status = applied ? 'executed' : 'fizzled';
      if (applied) tradesExecuted += 1;
    }
  }
  if (rng.chance(0.55)) {
    if (maybeCreateIncomingOffer(state, null, 'offseason', rng)) offersCreated += 1;
  }
  return { tradesExecuted, rumorsCreated, offersCreated };
}

import type {
  FranchiseId,
  HotSeatDraftAsset,
  HotSeatState,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import { createRng } from '../../sim/rng.ts';
import { shopTradePlayer } from '../../trade/finder.ts';
import { evaluateTeamTradeSide } from '../../trade/gm.ts';
import { validateTrade } from '../../trade/legality.ts';
import { playerContractSurplusDollars } from '../../trade/valuation.ts';
import { patienceBandFor } from '../../offseason/patience.ts';
import { buildHotSeatPatienceBoard, hotSeatPatienceAfterTeamMove } from './patience.ts';
import { hotSeatTeamTradeAcceptance, hotSeatTradeRosterBoundsForPhase } from './trade-tools.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { hotSeatAiTradeSeed, hotSeatLedgerEntryId } from './seeds.ts';
import { compareIds, round1 } from './util.ts';

function checkpointSlotsFor(deadlineSlot: number): readonly number[] {
  return [Math.max(1, deadlineSlot - 34), Math.max(2, deadlineSlot - 18), deadlineSlot];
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
  const [first, second] = proposal.sides;
  for (const [side, other] of [
    [first, second],
    [second, first],
  ] as const) {
    for (const playerId of side.playerIds) {
      const player = state.players.find((entry) => entry.playerId === playerId);
      if (player === undefined) continue;
      moveHealth(state, playerId, side.teamId, other.teamId);
      player.teamId = other.teamId;
      player.starPatience = hotSeatPatienceAfterTeamMove(player.starPatience);
    }
    for (const assetId of side.assetIds) {
      const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset === undefined) continue;
      asset.ownerTeamId = other.teamId;
    }
  }
}

function rosterCountsAfter(state: HotSeatState, proposal: TradeProposal): Map<string, number> {
  const counts = new Map<string, number>();
  for (const team of state.teams) {
    counts.set(team.teamId, state.players.filter((player) => player.teamId === team.teamId).length);
  }
  for (const [side, other] of [
    [proposal.sides[0], proposal.sides[1]],
    [proposal.sides[1], proposal.sides[0]],
  ] as const) {
    counts.set(
      side.teamId,
      (counts.get(side.teamId) ?? 0) - side.playerIds.length + other.playerIds.length,
    );
  }
  return counts;
}

function executeAiTrade(
  state: HotSeatState,
  proposal: TradeProposal,
  slot: number,
  shopTeamId: string,
  partnerTeamId: string,
  partnerName: string,
  reason: string,
): boolean {
  const index = toTradeLeagueIndex(state);
  const legality = validateTrade(index.snapshot, proposal);
  if (!legality.legal) return false;
  const rosterBounds = hotSeatTradeRosterBoundsForPhase(state.phase);
  for (const count of rosterCountsAfter(state, proposal).values()) {
    if (count < rosterBounds.min || count > rosterBounds.max) return false;
  }
  const [firstSide, secondSide] = proposal.sides;
  const firstTeam = state.teams.find((team) => team.teamId === firstSide.teamId);
  const secondTeam = state.teams.find((team) => team.teamId === secondSide.teamId);
  if (firstTeam === undefined || secondTeam === undefined) return false;
  const firstEval = evaluateTeamTradeSide(
    index,
    firstSide.teamId,
    { playerIds: secondSide.playerIds, assetIds: secondSide.assetIds },
    { playerIds: firstSide.playerIds, assetIds: firstSide.assetIds },
  );
  const secondEval = evaluateTeamTradeSide(
    index,
    secondSide.teamId,
    { playerIds: firstSide.playerIds, assetIds: firstSide.assetIds },
    { playerIds: secondSide.playerIds, assetIds: secondSide.assetIds },
  );
  const firstAcceptance = hotSeatTeamTradeAcceptance(state, proposal, firstSide.teamId);
  const secondAcceptance = hotSeatTeamTradeAcceptance(state, proposal, secondSide.teamId);
  if (
    firstAcceptance === null ||
    secondAcceptance === null ||
    !firstAcceptance.accepted ||
    !secondAcceptance.accepted ||
    firstAcceptance.fleecing ||
    secondAcceptance.fleecing ||
    firstAcceptance.youngCoreBlocked ||
    secondAcceptance.youngCoreBlocked
  ) {
    return false;
  }
  const firstOutgoing = namesFor(state, firstSide.playerIds, firstSide.assetIds);
  const secondOutgoing = namesFor(state, secondSide.playerIds, secondSide.assetIds);
  applyAiTradeMutation(state, proposal);
  const shopName =
    state.teams.find((team) => team.teamId === shopTeamId)?.displayName ?? shopTeamId;
  const transactionId = hotSeatLedgerEntryId(
    state.runSeed,
    'ai-trade',
    state.seasonYear,
    `${String(slot)}:${proposalKey(proposal)}`,
  );
  const transaction = {
    transactionId,
    seasonKey: state.seasonKey,
    slot,
    kind: 'ai-trade' as const,
    teamAId: firstSide.teamId,
    teamAName: firstTeam.displayName,
    teamBId: secondSide.teamId,
    teamBName: secondTeam.displayName,
    teamAOutgoingPlayerNames: firstOutgoing.playerNames.slice(0, 10),
    teamAOutgoingAssetLabels: firstOutgoing.assetLabels.slice(0, 10),
    teamBOutgoingPlayerNames: secondOutgoing.playerNames.slice(0, 10),
    teamBOutgoingAssetLabels: secondOutgoing.assetLabels.slice(0, 10),
    teamANetGain: round1(firstEval.netGain),
    teamBNetGain: round1(secondEval.netGain),
    summary: `${shopName} and ${partnerName} agreed: ${reason}`.slice(0, 320),
  };
  if (
    !state.leagueTransactions.some((entry) => entry.transactionId === transaction.transactionId)
  ) {
    state.leagueTransactions = [...state.leagueTransactions, transaction].slice(-200);
  }
  return true;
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

function candidateTargetPlayerIds(
  state: HotSeatState,
  teamId: string,
  rng: ReturnType<typeof createRng>,
): string[] {
  const team = state.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) return [];
  const roster = state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  const personality = team.gmPersonality;
  if (personality === 'tank-commander') {
    return roster
      .filter((player) => player.age >= 27 || player.summaryRatings.overallRating >= 78)
      .sort(
        (left, right) =>
          right.age - left.age ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      )
      .map((player) => player.playerId)
      .slice(0, 2);
  }
  if (personality === 'analytics-lab') {
    return roster
      .filter(
        (player) =>
          player.age >= 29 ||
          playerContractSurplusDollars(
            {
              playerId: player.playerId,
              displayName: player.displayName,
              teamId: player.teamId,
              age: player.age,
              overall: Math.round(player.summaryRatings.overallRating),
              positions: player.positions.playable,
              contract: {
                salaryDollars: player.contract.salaryDollars,
                yearsRemaining: player.contract.yearsRemaining,
                rookieScale: player.contract.rookieScale,
                option: player.contract.optionType !== 'none',
                birdRights: player.contract.birdRights,
              },
            },
            state.seasonYear,
          ) < 0,
      )
      .map((player) => player.playerId)
      .slice(0, 2);
  }
  if (personality === 'chaos-gm') {
    if (roster.length === 0 || !rng.chance(0.55)) return [];
    const pick = rng.pick(roster);
    return [pick.playerId];
  }
  if (personality === 'balanced') {
    return roster
      .filter(
        (player) =>
          player.summaryRatings.overallRating >= 72 &&
          player.age >= 28 &&
          player.contract.yearsRemaining <= 2,
      )
      .map((player) => player.playerId)
      .slice(0, 1);
  }
  return [];
}

export function runProactiveAiTrades(
  state: HotSeatState,
  slot: number,
): { tradesExecuted: number } {
  if (state.status !== 'active' && state.status !== 'continued') {
    return { tradesExecuted: 0 };
  }
  if (state.phase !== 'regular-season') return { tradesExecuted: 0 };
  const checkpoints = checkpointSlotsFor(state.header.tradeDeadlineSlot);
  if (!checkpoints.includes(slot)) return { tradesExecuted: 0 };
  if (state.season.completedRegularSlots > state.header.tradeDeadlineSlot) {
    return { tradesExecuted: 0 };
  }
  const rng = createRng(hotSeatAiTradeSeed(state.runSeed, state.seasonYear, slot));
  const maxTrades = slot >= state.header.tradeDeadlineSlot ? 2 : 1;
  let tradesExecuted = 0;
  const aiTeams = state.teams
    .filter((team) => team.teamId !== state.userTeamId)
    .sort((left, right) => compareIds(left.teamId, right.teamId));
  const attemptedPairs = new Set<string>();

  const patienceAlerts = buildHotSeatPatienceBoard(state).players.filter(
    (player) =>
      player.teamId !== state.userTeamId &&
      player.band === 'trade-demand' &&
      patienceBandFor(player.patience) === 'trade-demand',
  );
  for (const unhappy of patienceAlerts) {
    if (tradesExecuted >= maxTrades) break;
    const player = state.players.find((entry) => entry.playerId === unhappy.playerId);
    if (player === undefined || player.teamId === state.userTeamId) continue;
    const team = state.teams.find((entry) => entry.teamId === player.teamId);
    if (team === undefined) continue;
    const index = toTradeLeagueIndex(state);
    const offers = shopTradePlayer(index, team.teamId, player.playerId, { maxOffers: 3 });
    for (const offer of offers) {
      if (offer.partnerTeamId === state.userTeamId) continue;
      if (attemptedPairs.has(offer.offerId)) continue;
      attemptedPairs.add(offer.offerId);
      const partner = state.teams.find((entry) => entry.teamId === offer.partnerTeamId);
      if (partner === undefined) continue;
      const applied = executeAiTrade(
        state,
        offer.proposal,
        slot,
        team.teamId,
        partner.teamId,
        partner.displayName,
        `${team.displayName} moved disgruntled star ${player.displayName} after a trade demand.`,
      );
      if (applied) {
        tradesExecuted += 1;
        break;
      }
    }
  }

  const personalityPriority = (personality: string): number => {
    if (personality === 'tank-commander') return 0;
    if (personality === 'chaos-gm') return 1;
    if (personality === 'analytics-lab') return 2;
    if (personality === 'balanced') return 3;
    return 4;
  };
  const orderedTeams = [...aiTeams]
    .sort((left, right) => {
      const leftUnhappy = patienceAlerts.some((entry) => entry.teamId === left.teamId);
      const rightUnhappy = patienceAlerts.some((entry) => entry.teamId === right.teamId);
      return (
        Number(rightUnhappy) - Number(leftUnhappy) ||
        personalityPriority(left.gmPersonality) - personalityPriority(right.gmPersonality) ||
        compareIds(left.teamId, right.teamId)
      );
    })
    .slice(0, 6);
  let sellerAttempts = 0;
  for (const seller of orderedTeams) {
    if (tradesExecuted >= maxTrades || sellerAttempts >= 6) break;
    sellerAttempts += 1;
    const targetIds = candidateTargetPlayerIds(state, seller.teamId, rng).slice(0, 1);
    for (const playerId of targetIds) {
      if (tradesExecuted >= maxTrades) break;
      const player = state.players.find((entry) => entry.playerId === playerId);
      if (player === undefined || player.teamId !== seller.teamId) continue;
      let offers;
      try {
        offers = shopTradePlayer(toTradeLeagueIndex(state), seller.teamId, playerId, {
          maxOffers: 4,
        });
      } catch {
        continue;
      }
      for (const offer of offers) {
        if (offer.partnerTeamId === state.userTeamId) continue;
        if (offer.partnerTeamId === seller.teamId) continue;
        const partner = state.teams.find((entry) => entry.teamId === offer.partnerTeamId);
        if (partner === undefined) continue;
        if (attemptedPairs.has(offer.offerId)) continue;
        attemptedPairs.add(offer.offerId);
        const applied = executeAiTrade(
          state,
          offer.proposal,
          slot,
          seller.teamId,
          partner.teamId,
          partner.displayName,
          offer.reason,
        );
        if (applied) {
          tradesExecuted += 1;
          break;
        }
      }
    }
  }
  return { tradesExecuted };
}

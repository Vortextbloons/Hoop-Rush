import type {
  FranchiseId,
  UniverseCapSummary,
  UniverseIncomingTradeOffer,
  UniverseState,
  UniverseTradeBlock,
  UniverseTradeEvaluationView,
  PlayerId,
  TradeOffer,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import {
  capTierFor,
  draftAssetTradeValue,
  universeAutomationSettingsOf,
  playerTradeValue,
  toTradeLeagueIndex,
} from '@hoop-rush/engine';
import {
  capPresentationForState,
  deadlineStatusOf,
  formatMoneyForScenario,
  frozenAssetIdsOf,
  teamColorsOf,
  userRosterOf,
  userTeamOf,
} from './universe-presentation.js';
import { ownerAbbrOf } from './universe-presentation-teams.ts';
import { flavorMapOf } from './universe-flavor.js';
import {
  incomingOfferExpiryLabel,
  liveUniverseIncomingOffers,
  sortOffersByValue,
  sumTradeSalaries,
  teamRecordsMapOf,
  tradeMarketPulseOf,
  tradeCapLinesOf,
  tradeEvaluationBlockersOf,
  tradeMarketWindowOf,
  tradePartnerClosenessOf,
  tradeProposalLines,
  tradeSalaryImpact,
  tradeVerdictOf,
  type TradeCapLineDisplay,
} from './universe-trade.js';

export interface UniverseTradeRoomModelInput {
  readonly run: UniverseState;
  readonly capSummary: UniverseCapSummary | null;
  readonly tradeBlock: UniverseTradeBlock | null;
  readonly queryLoading: Readonly<Record<string, boolean>>;
  readonly queryErrors: Readonly<Record<string, string | null>>;
  readonly busy: boolean;
  readonly partnerId: string;
  readonly sendPlayerIds: readonly string[];
  readonly sendAssetIds: readonly string[];
  readonly recvPlayerIds: readonly string[];
  readonly recvAssetIds: readonly string[];
  readonly thirdId: string;
  readonly thirdEnabled: boolean;
  readonly thirdPlayerIds: readonly string[];
  readonly thirdAssetIds: readonly string[];
  readonly shopKind: 'player' | 'draft-asset';
  readonly shopTargetId: string;
  readonly shopOffers: readonly TradeOffer[] | null;
  readonly shopOffersRevision: number;
  readonly shoppedLabel: string;
  readonly evaluation: UniverseTradeEvaluationView | null;
  readonly evalKey: string;
  readonly evalBusy: boolean;
  readonly evalError: string | null;
}

interface TradeValueMaps {
  readonly playerValues: Map<string, number>;
  readonly assetValues: Map<string, number>;
}

const tradeValueCache = new WeakMap<UniverseState, TradeValueMaps>();

function tradeValuesFor(run: UniverseState, tradeBlock: UniverseTradeBlock | null): TradeValueMaps {
  const cached = tradeValueCache.get(run);
  if (cached !== undefined) return cached;
  try {
    const index = toTradeLeagueIndex(run);
    const playerValues = new Map<string, number>();
    const assetValues = new Map<string, number>();
    for (const player of run.players) {
      playerValues.set(
        player.playerId,
        Math.round(playerTradeValue(index, player.playerId, run.userTeamId)),
      );
    }
    for (const asset of run.draftAssets) {
      assetValues.set(
        asset.pickId,
        Math.round(draftAssetTradeValue(index, asset.pickId, run.userTeamId)),
      );
    }
    const values = { playerValues, assetValues };
    tradeValueCache.set(run, values);
    return values;
  } catch {
    const playerValues = new Map<string, number>();
    const assetValues = new Map<string, number>();
    for (const p of tradeBlock?.players ?? []) {
      playerValues.set(p.playerId, Math.round(p.tradeValue));
    }
    for (const a of tradeBlock?.assets ?? []) {
      assetValues.set(a.assetId, Math.round(a.tradeValue));
    }
    return { playerValues, assetValues };
  }
}

export function buildUniverseTradeRoomModel(input: UniverseTradeRoomModelInput) {
  const {
    run,
    capSummary,
    tradeBlock,
    queryLoading,
    queryErrors,
    busy,
    partnerId,
    sendPlayerIds,
    sendAssetIds,
    recvPlayerIds,
    recvAssetIds,
    thirdId,
    thirdEnabled,
    thirdPlayerIds,
    thirdAssetIds,
    shopKind,
    shopTargetId,
    shopOffers,
    shopOffersRevision,
    shoppedLabel,
    evaluation,
    evalKey,
    evalBusy,
    evalError,
  } = input;

  const scenarioId = run.header.scenarioId;
  const flavorByPlayerId = flavorMapOf(run);
  const deadline = deadlineStatusOf(run);
  const capPresentation = capPresentationForState(run, capSummary);
  const frozenAssetIds = frozenAssetIdsOf(run);
  const thresholds = {
    capLineDisplay: capPresentation.lines.capLineDisplay,
    firstApronDisplay: capPresentation.lines.firstApronDisplay,
    secondApronDisplay: capPresentation.lines.secondApronDisplay,
  };
  const teamById = new Map(run.teams.map((team) => [team.teamId, team]));
  const playerById = new Map(run.players.map((p) => [p.playerId, p]));
  const assetById = new Map(run.draftAssets.map((a) => [a.pickId, a]));
  const abbrOf = (id: string): string => ownerAbbrOf(id, teamById.get(id as FranchiseId));
  const userTeam = userTeamOf(run);
  const userTeamColors = teamColorsOf(userTeam.teamId);
  const userRoster = userRosterOf(run);
  const userAssets = run.draftAssets
    .filter((asset) => asset.ownerTeamId === run.userTeamId)
    .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round);
  const firstRoundCount = userAssets.filter((a) => a.round === 1).length;
  const secondRoundCount = userAssets.filter((a) => a.round === 2).length;
  const partnerTeams = [...run.teams]
    .filter((team) => team.teamId !== run.userTeamId)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  const blockLoading = queryLoading['tradeBlock'] === true;
  const blockError = queryErrors['tradeBlock'] ?? null;
  const marketWindow = tradeMarketWindowOf({
    phase: run.phase,
    completedRegularSlots: run.season.completedRegularSlots,
    tradeDeadlineSlot: run.header.tradeDeadlineSlot,
  });
  const direction = tradeBlock?.direction ?? null;
  const pendingOffers: readonly UniverseIncomingTradeOffer[] = liveUniverseIncomingOffers(run);
  const incomingOfferCount = pendingOffers.length;
  const offerPolicy = universeAutomationSettingsOf(run).incomingOffers;
  const staffDeclinedLog = [...(run.incomingTradeOffers ?? [])]
    .filter((offer) => offer.status === 'declined' && offer.resolvedBy === 'staff')
    .reverse()
    .map((offer) => {
      const lines = tradeProposalLines(
        offer.proposal,
        run.userTeamId,
        playerById,
        assetById,
        abbrOf,
        scenarioId,
      );
      return {
        offer,
        sent: lines.sent.map((line) => line.label).join(', ') || 'nothing',
        received: lines.received.map((line) => line.label).join(', ') || 'nothing',
      };
    });
  const openRumors = [...(run.tradeRumors ?? [])]
    .filter((rumor) => rumor.status === 'open' && rumor.seasonKey === run.seasonKey)
    .slice(-8)
    .reverse();
  const teamRecords = teamRecordsMapOf(run);
  const payrollByTeamId = new Map<string, number>();
  for (const team of run.teams) payrollByTeamId.set(team.teamId, 0);
  for (const player of run.players) {
    payrollByTeamId.set(
      player.teamId,
      (payrollByTeamId.get(player.teamId) ?? 0) + player.contract.salaryDollars,
    );
  }
  for (const buyout of run.buyouts ?? []) {
    if (buyout.seasonKey !== run.seasonKey) continue;
    payrollByTeamId.set(
      buyout.teamId,
      (payrollByTeamId.get(buyout.teamId) ?? 0) + buyout.dueThisSeasonDollars,
    );
  }
  const tierForTeamPayroll = (payrollDollars: number): string => {
    try {
      return capTierFor(payrollDollars, run.seasonYear, run.header.startedSeasonYear);
    } catch {
      const lines = capPresentation.lines;
      if (payrollDollars <= lines.capLineDollars) return 'under-cap';
      if (payrollDollars <= lines.firstApronDollars) return 'over-cap-below-first-apron';
      if (payrollDollars <= lines.secondApronDollars) return 'between-aprons';
      return 'above-second-apron';
    }
  };
  const capTierByTeamId = new Map<string, string>();
  capTierByTeamId.set(run.userTeamId, capPresentation.tier);
  for (const team of run.teams) {
    if (team.teamId === run.userTeamId) continue;
    capTierByTeamId.set(team.teamId, tierForTeamPayroll(payrollByTeamId.get(team.teamId) ?? 0));
  }
  const hotTeamIds = new Set<string>();
  for (const offer of pendingOffers) hotTeamIds.add(offer.partnerTeamId);
  for (const rumor of openRumors) {
    if (rumor.proposal?.sides.some((side) => side.teamId === run.userTeamId)) {
      for (const side of rumor.proposal.sides) {
        if (side.teamId !== run.userTeamId) hotTeamIds.add(side.teamId);
      }
    }
  }
  const statLineByPlayerId = new Map<string, string>();
  const statsByPlayerId = new Map(
    run.season.playerStats.map((row) => [row.playerId, row] as const),
  );
  for (const player of run.players) {
    const line = statsByPlayerId.get(player.playerId);
    if (line === undefined || line.gamesPlayed === 0) continue;
    const games = line.gamesPlayed;
    statLineByPlayerId.set(
      player.playerId,
      `${(line.points / games).toFixed(1)} PTS · ${(line.rebounds / games).toFixed(1)} REB · ${(line.assists / games).toFixed(1)} AST`,
    );
  }
  const tradeValues = tradeValuesFor(run, tradeBlock);
  const playerValueById = tradeValues.playerValues;
  const assetValueById = tradeValues.assetValues;
  const userPlayerTagsById = new Map(
    (tradeBlock?.players ?? []).map((player) => [player.playerId as string, player.tags]),
  );
  const userAssetTagsById = new Map(
    (tradeBlock?.assets ?? []).map((asset) => [asset.assetId, asset.tags]),
  );
  const marketPulse = tradeMarketPulseOf({
    run,
    pendingOffers,
    openRumors,
    records: teamRecords,
  });
  const lockReason = deadline.open
    ? null
    : run.phase === 'regular-season'
      ? 'Trade deadline passed'
      : 'Trades locked during this phase';
  const tabOptions = [
    { value: 'builder' as const, label: 'Builder', badge: null },
    { value: 'shop' as const, label: 'Shop', badge: null },
  ];

  const effectivePartnerId =
    partnerId !== '' && partnerId !== run.userTeamId ? partnerId : (partnerTeams[0]?.teamId ?? '');
  const partnerTeam = teamById.get(effectivePartnerId as FranchiseId) ?? null;
  const partnerRoster = [...run.players]
    .filter((p) => p.teamId === effectivePartnerId)
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating);
  const partnerAssets = run.draftAssets
    .filter((a) => a.ownerTeamId === effectivePartnerId)
    .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round);
  const effectiveThirdId =
    thirdEnabled && thirdId !== '' && thirdId !== run.userTeamId && thirdId !== effectivePartnerId
      ? thirdId
      : '';
  const thirdTeam =
    effectiveThirdId === '' ? null : (teamById.get(effectiveThirdId as FranchiseId) ?? null);
  const thirdRoster =
    effectiveThirdId === ''
      ? []
      : [...run.players]
          .filter((p) => p.teamId === effectiveThirdId)
          .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating);
  const thirdAssets =
    effectiveThirdId === ''
      ? []
      : run.draftAssets
          .filter((a) => a.ownerTeamId === effectiveThirdId)
          .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round);
  const thirdTeamOptions = partnerTeams.filter((team) => team.teamId !== effectivePartnerId);

  const effectiveShopTargetId = (() => {
    if (shopKind === 'player') {
      if (shopTargetId !== '' && userRoster.some((p) => p.playerId === shopTargetId)) {
        return shopTargetId;
      }
      return userRoster[0]?.playerId ?? '';
    }
    if (shopTargetId !== '' && userAssets.some((a) => a.pickId === shopTargetId)) {
      return shopTargetId;
    }
    return userAssets[0]?.pickId ?? '';
  })();

  const currentPayrollSim = capPresentation.payrollDollars;
  const capSpaceOrApronLabel = (() => {
    const capRoom = capPresentation.lines.capLineDollars - currentPayrollSim;
    if (capRoom > 0) {
      return { label: 'Cap space', value: formatMoneyForScenario(capRoom, scenarioId) };
    }
    const apronRoom = capPresentation.lines.firstApronDollars - currentPayrollSim;
    if (apronRoom >= 0) {
      return { label: 'To 1st apron', value: formatMoneyForScenario(apronRoom, scenarioId) };
    }
    const secondRoom = capPresentation.lines.secondApronDollars - currentPayrollSim;
    return {
      label: secondRoom >= 0 ? 'To 2nd apron' : 'Over 2nd apron',
      value: formatMoneyForScenario(Math.abs(secondRoom), scenarioId),
    };
  })();
  const partnerPayrollSim = payrollByTeamId.get(effectivePartnerId) ?? 0;
  const salaryOfPlayer = (id: string): number | undefined =>
    playerById.get(id as PlayerId)?.contract.salaryDollars;
  const outgoingSalarySim = sumTradeSalaries(sendPlayerIds, salaryOfPlayer);
  const incomingSalarySim = sumTradeSalaries(recvPlayerIds, salaryOfPlayer);
  const thirdPayrollSim = payrollByTeamId.get(effectiveThirdId) ?? 0;
  const thirdOutgoingSalarySim = sumTradeSalaries(thirdPlayerIds, salaryOfPlayer);
  const userIncomingSalarySim =
    effectiveThirdId !== '' ? thirdOutgoingSalarySim : incomingSalarySim;
  const userSalaryImpact = tradeSalaryImpact(
    currentPayrollSim,
    outgoingSalarySim,
    userIncomingSalarySim,
  );
  const partnerSalaryImpact = tradeSalaryImpact(
    partnerPayrollSim,
    incomingSalarySim,
    outgoingSalarySim,
  );
  const thirdSalaryImpact = tradeSalaryImpact(
    thirdPayrollSim,
    thirdOutgoingSalarySim,
    incomingSalarySim,
  );

  const hasAnySelection =
    sendPlayerIds.length +
      sendAssetIds.length +
      recvPlayerIds.length +
      recvAssetIds.length +
      thirdPlayerIds.length +
      thirdAssetIds.length >
    0;
  const hasUserSide = sendPlayerIds.length + sendAssetIds.length > 0;
  const hasPartnerSide = (() => {
    const partnerHasPieces = recvPlayerIds.length + recvAssetIds.length > 0;
    if (!partnerHasPieces) return false;
    if (effectiveThirdId === '') return true;
    return thirdPlayerIds.length + thirdAssetIds.length > 0;
  })();
  const hasCompleteSides = hasUserSide && hasPartnerSide;

  const activeProposal = ((): TradeProposal | null => {
    if (effectivePartnerId === '' || !hasAnySelection) return null;
    const sides: TradeProposal['sides'] = [
      {
        teamId: run.userTeamId,
        playerIds: sendPlayerIds as PlayerId[],
        assetIds: sendAssetIds as string[],
      },
      {
        teamId: effectivePartnerId as FranchiseId,
        playerIds: recvPlayerIds as PlayerId[],
        assetIds: recvAssetIds as string[],
      },
    ];
    if (effectiveThirdId !== '') {
      sides.push({
        teamId: effectiveThirdId as FranchiseId,
        playerIds: thirdPlayerIds as PlayerId[],
        assetIds: thirdAssetIds as string[],
      });
    }
    return { sides };
  })();

  const proposalFingerprint =
    activeProposal === null ? '' : `${run.revision}:${JSON.stringify(activeProposal)}`;
  const currentEval = evaluation !== null && evalKey === proposalFingerprint ? evaluation : null;
  const currentShopOffers =
    shopOffers !== null && shopOffersRevision === run.revision ? shopOffers : null;
  const sortedShopOffers = currentShopOffers === null ? null : sortOffersByValue(currentShopOffers);
  const capLinesOfProposal = (proposal: TradeProposal): TradeCapLineDisplay[] =>
    tradeCapLinesOf(proposal, (teamId) => payrollByTeamId.get(teamId) ?? 0, salaryOfPlayer).map(
      (line) => ({ label: abbrOf(line.teamId), ...line }),
    );
  const lineExtras = {
    valueByPlayerId: playerValueById,
    valueByAssetId: assetValueById,
    statLineByPlayerId,
  };
  const shopOfferViews =
    sortedShopOffers === null
      ? []
      : sortedShopOffers.map((offer, index) => {
          const lines = tradeProposalLines(
            offer.proposal,
            run.userTeamId,
            playerById,
            assetById,
            abbrOf,
            scenarioId,
            lineExtras,
          );
          return {
            offer,
            partner: teamById.get(offer.partnerTeamId) ?? null,
            sent: lines.sent,
            received: lines.received,
            partnerPersonality: offer.partnerPersonality,
            capLines: capLinesOfProposal(offer.proposal),
            best: index === 0 && sortedShopOffers.length > 1,
          };
        });
  const shopDeckKey =
    sortedShopOffers === null || sortedShopOffers.length === 0
      ? ''
      : `${shoppedLabel}:${sortedShopOffers[0]?.offerId ?? ''}:${sortedShopOffers.length}`;
  const sortedIncomingOffers = sortOffersByValue(tradeBlock?.incomingOffers ?? []);
  const incomingOfferViews = (() => {
    const liveViews = pendingOffers.map((offer) => {
      const lines = tradeProposalLines(
        offer.proposal,
        run.userTeamId,
        playerById,
        assetById,
        abbrOf,
        scenarioId,
        lineExtras,
      );
      const partnerTeamRow = teamById.get(offer.partnerTeamId) ?? null;
      return {
        offerId: offer.offerId,
        source: 'live' as const,
        partner: partnerTeamRow,
        sent: lines.sent,
        received: lines.received,
        partnerPersonality: partnerTeamRow?.gmPersonality ?? 'balanced',
        capLines: capLinesOfProposal(offer.proposal),
        best: false,
        expiryLabel: incomingOfferExpiryLabel(offer),
        liveOffer: offer,
        marketOffer: null,
      };
    });
    const marketViews = sortedIncomingOffers.map((offer, index) => {
      const lines = tradeProposalLines(
        offer.proposal,
        run.userTeamId,
        playerById,
        assetById,
        abbrOf,
        scenarioId,
        lineExtras,
      );
      return {
        offerId: offer.offerId,
        source: 'market' as const,
        partner: teamById.get(offer.partnerTeamId) ?? null,
        sent: lines.sent,
        received: lines.received,
        partnerPersonality: offer.partnerPersonality,
        capLines: capLinesOfProposal(offer.proposal),
        best: index === 0 && sortedIncomingOffers.length > 1,
        expiryLabel: null,
        liveOffer: null,
        marketOffer: offer,
      };
    });
    return [...liveViews, ...marketViews];
  })();
  const incomingOfferTotal = incomingOfferViews.length;
  const shopDisabledReason =
    lockReason ??
    (busy ? 'Save in progress' : effectiveShopTargetId === '' ? 'Pick a piece to shop' : null);
  const verdict = tradeVerdictOf({
    hasUserSide,
    hasPartnerSide,
    deadlineOpen: deadline.open,
    evalBusy,
    evalError,
    evaluation: currentEval,
    busy,
  });
  const deadlinePct =
    run.phase === 'regular-season'
      ? Math.min(100, (run.season.completedRegularSlots / run.header.tradeDeadlineSlot) * 100)
      : 100;
  const partnerCloseness = tradePartnerClosenessOf(currentEval?.partner ?? null);
  const otherPartnerCloseness = (currentEval?.others ?? []).flatMap((team) => {
    const closeness = tradePartnerClosenessOf(team);
    return closeness === null ? [] : [closeness];
  });
  const evalBlockers = tradeEvaluationBlockersOf(currentEval);

  return {
    scenarioId,
    flavorByPlayerId,
    deadline,
    capPresentation,
    frozenAssetIds,
    thresholds,
    teamById,
    playerById,
    assetById,
    userTeam,
    userTeamColors,
    userRoster,
    userAssets,
    firstRoundCount,
    secondRoundCount,
    partnerTeams,
    tradeBlock,
    blockLoading,
    blockError,
    marketWindow,
    direction,
    pendingOffers,
    incomingOfferCount,
    offerPolicy,
    staffDeclinedLog,
    openRumors,
    teamRecords,
    capTierByTeamId,
    payrollByTeamId,
    hotTeamIds,
    statLineByPlayerId,
    tradeValues,
    playerValueById,
    assetValueById,
    userPlayerTagsById,
    userAssetTagsById,
    marketPulse,
    lockReason,
    tabOptions,
    effectivePartnerId,
    partnerTeam,
    partnerRoster,
    partnerAssets,
    effectiveThirdId,
    thirdTeam,
    thirdRoster,
    thirdAssets,
    thirdTeamOptions,
    effectiveShopTargetId,
    currentPayrollSim,
    capSpaceOrApronLabel,
    partnerPayrollSim,
    outgoingSalarySim,
    incomingSalarySim,
    thirdPayrollSim,
    thirdOutgoingSalarySim,
    userIncomingSalarySim,
    userSalaryImpact,
    partnerSalaryImpact,
    thirdSalaryImpact,
    hasAnySelection,
    hasUserSide,
    hasPartnerSide,
    hasCompleteSides,
    activeProposal,
    proposalFingerprint,
    currentEval,
    currentShopOffers,
    sortedShopOffers,
    shopOfferViews,
    shopDeckKey,
    sortedIncomingOffers,
    incomingOfferViews,
    incomingOfferTotal,
    shopDisabledReason,
    verdict,
    deadlinePct,
    partnerCloseness,
    otherPartnerCloseness,
    evalBlockers,
  };
}

export type UniverseTradeRoomModel = ReturnType<typeof buildUniverseTradeRoomModel>;

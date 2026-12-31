<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import type {
    FranchiseId,
    HotSeatIncomingTradeOffer,
    HotSeatPlayer,
    HotSeatState,
    HotSeatTradeCounter,
    HotSeatTradeEvaluationView,
    HotSeatTradeShopTarget,
    PlayerId,
    TradeOffer,
    TradeProposal,
  } from '@hoop-rush/data-contracts';
  import {
    ArrowLeftRight,
    CheckCircle2,
    CircleAlert,
    Flame,
    Lock,
    RefreshCw,
    Scale,
    Sparkles,
    Users,
    X,
    XCircle,
  } from '@lucide/svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import PickIcon from '#lib/components/basketball/trade/PickIcon.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatTradeAssetPicker from './HotSeatTradeAssetPicker.svelte';
  import HotSeatTradeBoard from './HotSeatTradeBoard.svelte';
  import HotSeatTradeOfferCard from './HotSeatTradeOfferCard.svelte';
  import HotSeatTradePackage from './HotSeatTradePackage.svelte';
  import HotSeatTradePartnerPicker from './HotSeatTradePartnerPicker.svelte';
  import HotSeatTradeReview, { type TradeTeamLedgerRow } from './HotSeatTradeReview.svelte';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import { draftAssetTradeValue, playerTradeValue, toTradeLeagueIndex } from '@hoop-rush/engine';
  import {
    assetShortLabel,
    capPresentationForState,
    capTierLabel,
    capTierTone,
    deadlineStatusOf,
    formatMoneyForScenario,
    formatPlayerStatsShort,
    frozenAssetIdsOf,
    teamCapPresentationOf,
    teamColorsOf,
    teamIdentityOf,
    teamPayrollDollarsOf,
    userRosterOf,
    userTeamOf,
  } from './hot-seat-presentation.js';
  import { flavorMapOf } from './hot-seat-flavor.js';
  import {
    formatSignedTradeMoney,
    formatSignedValue,
    incomingOfferExpiryLabel,
    liveHotSeatIncomingOffers,
    offerValueDelta,
    sortOffersByValue,
    sumTradeSalaries,
    teamRecordsMapOf,
    toggleTradePieceId,
    tradeBlockTagLabel,
    tradeMarketPulseOf,
    tradeMarketWindowOf,
    tradeProposalLines,
    tradeSalaryImpact,
    tradeVerdictOf,
    type HotSeatTradeRoomView,
  } from './hot-seat-trade.js';

  let {
    run,
    view: viewProp = null,
    showHeader = true,
    onViewChange = null,
    onPartnerChange = null,
  }: {
    run: HotSeatState;
    view?: HotSeatTradeRoomView | null;
    showHeader?: boolean;
    onViewChange?: ((view: HotSeatTradeRoomView) => void) | null;
    onPartnerChange?: ((teamId: string) => void) | null;
  } = $props();

  const controller = useHotSeatController();

  function takeTradeViewRequest(): boolean {
    if (typeof controller.consumeTradeViewRequest === 'function') {
      return controller.consumeTradeViewRequest();
    }
    const request = controller.tradeViewRequest ?? 0;
    if (request > consumedTradeViewRequest) {
      consumedTradeViewRequest = request;
      return true;
    }
    return false;
  }
  let consumedTradeViewRequest = 0;
  let internalView = $state<HotSeatTradeRoomView>(
    takeTradeViewRequest() ? 'incoming' : (viewProp ?? 'builder'),
  );
  const view = $derived(viewProp ?? internalView);

  function setView(next: HotSeatTradeRoomView): void {
    internalView = next;
    onViewChange?.(next);
  }

  $effect(() => {
    void controller.tradeViewRequest;
    if (takeTradeViewRequest()) setView('incoming');
  });

  $effect(() => {
    void controller.tradePartnerRequest;
    if (typeof controller.consumeTradePartnerRequest !== 'function') return;
    const teamId = controller.consumeTradePartnerRequest();
    if (teamId !== null && teamId !== run.userTeamId) {
      partnerId = teamId;
      onPartnerChange?.(teamId);
      setView('builder');
    }
  });

  const scenarioId = $derived(run.header.scenarioId);
  const flavorByPlayerId = $derived(flavorMapOf(run));
  const deadline = $derived(deadlineStatusOf(run));
  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));
  const frozenAssetIds = $derived(frozenAssetIdsOf(run));
  const thresholds = $derived({
    capLineDisplay: capPresentation.lines.capLineDisplay,
    firstApronDisplay: capPresentation.lines.firstApronDisplay,
    secondApronDisplay: capPresentation.lines.secondApronDisplay,
  });
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const playerById = $derived(new Map(run.players.map((p) => [p.playerId, p])));
  const assetById = $derived(new Map(run.draftAssets.map((a) => [a.pickId, a])));
  const userTeam = $derived(userTeamOf(run));
  const userTeamColors = $derived(teamColorsOf(userTeam.teamId));
  const userRoster = $derived(userRosterOf(run));
  const userAssets = $derived(
    run.draftAssets
      .filter((asset) => asset.ownerTeamId === run.userTeamId)
      .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const firstRoundCount = $derived(userAssets.filter((a) => a.round === 1).length);
  const secondRoundCount = $derived(userAssets.filter((a) => a.round === 2).length);
  const partnerTeams = $derived(
    [...run.teams]
      .filter((team) => team.teamId !== run.userTeamId)
      .sort((a, b) => a.displayName.localeCompare(b.displayName)),
  );
  const tradeBlock = $derived(controller.tradeBlock);
  const blockLoading = $derived(controller.queryLoading['tradeBlock'] === true);
  const blockError = $derived(controller.queryErrors['tradeBlock'] ?? null);
  const marketWindow = $derived(
    tradeMarketWindowOf({
      phase: run.phase,
      completedRegularSlots: run.season.completedRegularSlots,
      tradeDeadlineSlot: run.header.tradeDeadlineSlot,
    }),
  );
  const direction = $derived(tradeBlock?.direction ?? null);
  const pendingOffers = $derived<readonly HotSeatIncomingTradeOffer[]>(
    liveHotSeatIncomingOffers(run),
  );
  const incomingOfferCount = $derived(pendingOffers.length);
  const openRumors = $derived(
    [...(run.tradeRumors ?? [])]
      .filter((rumor) => rumor.status === 'open' && rumor.seasonKey === run.seasonKey)
      .slice(-8)
      .reverse(),
  );
  const teamRecords = $derived(teamRecordsMapOf(run));
  const capTierByTeamId = $derived.by(() => {
    const map = new Map<string, string>();
    map.set(run.userTeamId, capPresentation.tier);
    for (const team of run.teams) {
      if (team.teamId === run.userTeamId) continue;
      map.set(team.teamId, teamCapPresentationOf(run, team.teamId).tier);
    }
    return map;
  });
  const hotTeamIds = $derived.by(() => {
    const ids = new Set<string>();
    for (const offer of pendingOffers) ids.add(offer.partnerTeamId);
    for (const rumor of openRumors) {
      if (rumor.proposal?.sides.some((side) => side.teamId === run.userTeamId)) {
        for (const side of rumor.proposal.sides) {
          if (side.teamId !== run.userTeamId) ids.add(side.teamId);
        }
      }
    }
    return ids;
  });
  const statLineByPlayerId = $derived.by(() => {
    const map = new Map<string, string>();
    for (const player of run.players) {
      const text = formatPlayerStatsShort(run, player.playerId);
      if (text !== '0 GP') {
        const parts = text.split(' / ');
        if (parts.length === 3) {
          map.set(player.playerId, `${parts[0]} PTS · ${parts[1]} REB · ${parts[2]} AST`);
        } else {
          map.set(player.playerId, text);
        }
      }
    }
    return map;
  });
  const tradeValues = $derived.by(() => {
    const playerValues = new Map<string, number>();
    const assetValues = new Map<string, number>();
    try {
      const index = toTradeLeagueIndex(run);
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
    } catch {
      for (const p of tradeBlock?.players ?? []) {
        playerValues.set(p.playerId, Math.round(p.tradeValue));
      }
      for (const a of tradeBlock?.assets ?? []) {
        assetValues.set(a.assetId, Math.round(a.tradeValue));
      }
    }
    return { playerValues, assetValues };
  });
  const playerValueById = $derived(tradeValues.playerValues);
  const assetValueById = $derived(tradeValues.assetValues);
  const userPlayerTagsById = $derived(
    new Map((tradeBlock?.players ?? []).map((player) => [player.playerId as string, player.tags])),
  );
  const userAssetTagsById = $derived(
    new Map((tradeBlock?.assets ?? []).map((asset) => [asset.assetId, asset.tags])),
  );
  const marketPulse = $derived(
    tradeMarketPulseOf({
      run,
      pendingOffers,
      openRumors,
      records: teamRecords,
    }),
  );
  const topAssets = $derived(
    [...userRoster]
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)
      .slice(0, 5),
  );
  const lockReason = $derived(
    deadline.open
      ? null
      : run.phase === 'regular-season'
        ? 'Trade deadline passed'
        : 'Trades locked during this phase',
  );
  const tabOptions = $derived([
    { value: 'builder' as const, label: 'Builder', badge: null },
    { value: 'shop' as const, label: 'Shop', badge: null },
    {
      value: 'incoming' as const,
      label: 'Offers',
      badge: incomingOfferCount > 0 ? String(Math.min(incomingOfferCount, 99)) : null,
    },
    {
      value: 'rumors' as const,
      label: 'Rumors',
      badge: openRumors.length > 0 ? String(Math.min(openRumors.length, 99)) : null,
    },
  ]);

  // Shop state
  let shopKind = $state<'player' | 'draft-asset'>('player');
  let shopTargetId = $state('');
  let shopOffers = $state.raw<readonly TradeOffer[] | null>(null);
  let shopOffersRevision = $state(-1);
  let shopBusy = $state(false);
  let shopError = $state<string | null>(null);
  let shoppedLabel = $state('');
  let shopResultsEl = $state<HTMLDivElement | null>(null);

  // Builder state
  let partnerId = $state<string>('');
  let sendPlayerIds = $state<string[]>([]);
  let sendAssetIds = $state<string[]>([]);
  let recvPlayerIds = $state<string[]>([]);
  let recvAssetIds = $state<string[]>([]);
  let thirdId = $state<string>('');
  let thirdEnabled = $state(false);
  let thirdPlayerIds = $state<string[]>([]);
  let thirdAssetIds = $state<string[]>([]);
  let editingOfferId = $state<string | null>(null);
  let evaluation = $state.raw<HotSeatTradeEvaluationView | null>(null);
  let evalKey = $state('');
  let evalBusy = $state(false);
  let evalError = $state<string | null>(null);
  let counters = $state.raw<readonly HotSeatTradeCounter[] | null>(null);
  let countersBusy = $state(false);
  let countersError = $state<string | null>(null);
  let profilePlayer = $state<HotSeatPlayer | null>(null);

  let pendingProposal = $state<{
    readonly proposal: TradeProposal;
    readonly partnerName: string;
    readonly summary: string;
    readonly confirmLabel?: string;
    readonly offerId?: string;
    readonly action?: 'accept' | 'decline' | 'edit';
  } | null>(null);

  const effectivePartnerId = $derived(
    partnerId !== '' && partnerId !== run.userTeamId ? partnerId : (partnerTeams[0]?.teamId ?? ''),
  );
  const partnerTeam = $derived(teamById.get(effectivePartnerId as FranchiseId) ?? null);
  const partnerRoster = $derived(
    [...run.players]
      .filter((p) => p.teamId === effectivePartnerId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating),
  );
  const partnerAssets = $derived(
    run.draftAssets
      .filter((a) => a.ownerTeamId === effectivePartnerId)
      .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const effectiveThirdId = $derived(
    thirdEnabled && thirdId !== '' && thirdId !== run.userTeamId && thirdId !== effectivePartnerId
      ? thirdId
      : '',
  );
  const thirdTeam = $derived(
    effectiveThirdId === '' ? null : (teamById.get(effectiveThirdId as FranchiseId) ?? null),
  );
  const thirdRoster = $derived(
    effectiveThirdId === ''
      ? []
      : [...run.players]
          .filter((p) => p.teamId === effectiveThirdId)
          .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating),
  );
  const thirdAssets = $derived(
    effectiveThirdId === ''
      ? []
      : run.draftAssets
          .filter((a) => a.ownerTeamId === effectiveThirdId)
          .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const thirdTeamOptions = $derived(
    partnerTeams.filter((team) => team.teamId !== effectivePartnerId),
  );

  const effectiveShopTargetId = $derived.by(() => {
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
  });

  const currentPayrollSim = $derived(capPresentation.payrollDollars);
  const capSpaceOrApronLabel = $derived.by(() => {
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
  });
  const partnerPayrollSim = $derived(teamPayrollDollarsOf(run, effectivePartnerId));
  const salaryOfPlayer = (id: string): number | undefined =>
    playerById.get(id as PlayerId)?.contract.salaryDollars;
  const outgoingSalarySim = $derived(sumTradeSalaries(sendPlayerIds, salaryOfPlayer));
  const incomingSalarySim = $derived(sumTradeSalaries(recvPlayerIds, salaryOfPlayer));
  const thirdPayrollSim = $derived(teamPayrollDollarsOf(run, effectiveThirdId));
  const thirdOutgoingSalarySim = $derived(sumTradeSalaries(thirdPlayerIds, salaryOfPlayer));
  const userIncomingSalarySim = $derived(
    effectiveThirdId !== '' ? thirdOutgoingSalarySim : incomingSalarySim,
  );
  const userSalaryImpact = $derived(
    tradeSalaryImpact(currentPayrollSim, outgoingSalarySim, userIncomingSalarySim),
  );
  const partnerSalaryImpact = $derived(
    tradeSalaryImpact(partnerPayrollSim, incomingSalarySim, outgoingSalarySim),
  );
  const thirdSalaryImpact = $derived(
    tradeSalaryImpact(thirdPayrollSim, thirdOutgoingSalarySim, incomingSalarySim),
  );

  const teamLedgers = $derived.by((): TradeTeamLedgerRow[] => {
    const rows: TradeTeamLedgerRow[] = [
      {
        teamId: run.userTeamId,
        label: `${userTeam.abbreviation} (You)`,
        payrollSim: currentPayrollSim,
        projectedPayrollSim: userSalaryImpact.projectedSim,
        deltaSim: userSalaryImpact.deltaSim,
      },
    ];
    if (partnerTeam !== null) {
      rows.push({
        teamId: partnerTeam.teamId,
        label: `${partnerTeam.abbreviation} (Partner)`,
        payrollSim: partnerPayrollSim,
        projectedPayrollSim: partnerSalaryImpact.projectedSim,
        deltaSim: partnerSalaryImpact.deltaSim,
      });
    }
    if (thirdTeam !== null) {
      rows.push({
        teamId: thirdTeam.teamId,
        label: `${thirdTeam.abbreviation} (3rd team)`,
        payrollSim: thirdPayrollSim,
        projectedPayrollSim: thirdSalaryImpact.projectedSim,
        deltaSim: thirdSalaryImpact.deltaSim,
      });
    }
    return rows;
  });

  let evalTimer: ReturnType<typeof setTimeout> | null = null;
  let evalRequestToken = 0;
  let shopRequestToken = 0;
  let countersRequestToken = 0;
  let lastAutoEvalKey = '';

  onDestroy(() => {
    if (evalTimer !== null) {
      clearTimeout(evalTimer);
      evalTimer = null;
    }
  });

  const hasAnySelection = $derived(
    sendPlayerIds.length +
      sendAssetIds.length +
      recvPlayerIds.length +
      recvAssetIds.length +
      thirdPlayerIds.length +
      thirdAssetIds.length >
      0,
  );
  const hasUserSide = $derived(sendPlayerIds.length + sendAssetIds.length > 0);
  const hasPartnerSide = $derived.by(() => {
    const partnerHasPieces = recvPlayerIds.length + recvAssetIds.length > 0;
    if (!partnerHasPieces) return false;
    if (effectiveThirdId === '') return true;
    return thirdPlayerIds.length + thirdAssetIds.length > 0;
  });
  const hasCompleteSides = $derived(hasUserSide && hasPartnerSide);

  const activeProposal = $derived.by((): TradeProposal | null => {
    if (effectivePartnerId === '' || !hasAnySelection) return null;
    const sides: TradeProposal['sides'] = [
      {
        teamId: run.userTeamId,
        playerIds: sendPlayerIds as PlayerId[],
        assetIds: sendAssetIds,
      },
      {
        teamId: effectivePartnerId as FranchiseId,
        playerIds: recvPlayerIds as PlayerId[],
        assetIds: recvAssetIds,
      },
    ];
    if (effectiveThirdId !== '') {
      sides.push({
        teamId: effectiveThirdId as FranchiseId,
        playerIds: thirdPlayerIds as PlayerId[],
        assetIds: thirdAssetIds,
      });
    }
    return { sides };
  });

  const proposalFingerprint = $derived(
    activeProposal === null ? '' : `${run.revision}:${JSON.stringify(activeProposal)}`,
  );
  const currentEval = $derived(
    evaluation !== null && evalKey === proposalFingerprint ? evaluation : null,
  );
  const currentShopOffers = $derived(
    shopOffers !== null && shopOffersRevision === run.revision ? shopOffers : null,
  );
  const sortedShopOffers = $derived(
    currentShopOffers === null ? null : sortOffersByValue(currentShopOffers),
  );
  const sortedIncomingOffers = $derived(sortOffersByValue(tradeBlock?.incomingOffers ?? []));
  const shopDisabledReason = $derived(
    lockReason ??
      (controller.busy
        ? 'Save in progress'
        : effectiveShopTargetId === ''
          ? 'Pick a piece to shop'
          : null),
  );
  const verdict = $derived(
    tradeVerdictOf({
      hasUserSide,
      hasPartnerSide,
      deadlineOpen: deadline.open,
      evalBusy,
      evalError,
      evaluation: currentEval,
      busy: controller.busy,
    }),
  );

  function abbrOf(id: string): string {
    return teamById.get(id as FranchiseId)?.abbreviation ?? id.toUpperCase();
  }

  function nameOfPlayer(id: string): string {
    return playerById.get(id as PlayerId)?.displayName ?? id;
  }

  function labelOfAsset(id: string): string {
    const asset = assetById.get(id);
    if (asset === undefined) return id;
    return assetShortLabel(asset, abbrOf);
  }

  function quickShopPlayer(playerId: string): void {
    setView('shop');
    shopKind = 'player';
    shopTargetId = playerId;
    resetShopResults();
  }

  function openPulseAction(): void {
    if (marketPulse === null) return;
    if (marketPulse.kind === 'live-offer') {
      setView('incoming');
    } else if (marketPulse.kind === 'rumor') {
      if (marketPulse.involvesUser && marketPulse.rumor.proposal !== null) {
        loadProposalIntoBuilder(marketPulse.rumor.proposal);
      } else {
        setView('rumors');
      }
    } else {
      partnerId = marketPulse.team.teamId;
      onPartnerChange?.(marketPulse.team.teamId);
      setView('builder');
    }
  }

  function changeShopKind(next: 'player' | 'draft-asset'): void {
    shopKind = next;
    shopTargetId = '';
    resetShopResults();
  }

  function selectShopTarget(nextId: string): void {
    shopTargetId = nextId;
    resetShopResults();
  }

  function cancelAutoEvaluate(): void {
    if (evalTimer !== null) {
      clearTimeout(evalTimer);
      evalTimer = null;
    }
  }

  function scheduleAutoEvaluate(delayMs = 250): void {
    cancelAutoEvaluate();
    if (!hasCompleteSides) {
      lastAutoEvalKey = '';
      evalRequestToken += 1;
      evalBusy = false;
      return;
    }
    evalTimer = setTimeout(() => {
      evalTimer = null;
      if (!hasCompleteSides || activeProposal === null) return;
      if (proposalFingerprint === lastAutoEvalKey) return;
      void runEvaluate(false);
    }, delayMs);
  }

  function resetReviewState(): void {
    cancelAutoEvaluate();
    lastAutoEvalKey = '';
    evalRequestToken += 1;
    evaluation = null;
    evalKey = '';
    evalError = null;
    evalBusy = false;
    countersRequestToken += 1;
    counters = null;
    countersError = null;
    countersBusy = false;
  }

  function clearBuilder(): void {
    resetReviewState();
    sendPlayerIds = [];
    sendAssetIds = [];
    recvPlayerIds = [];
    recvAssetIds = [];
    thirdPlayerIds = [];
    thirdAssetIds = [];
    editingOfferId = null;
  }

  function toggleBuilderPlayer(side: 'user' | 'partner' | 'third', playerId: string): void {
    if (side === 'user') {
      sendPlayerIds = toggleTradePieceId(sendPlayerIds, playerId);
    } else if (side === 'third') {
      thirdPlayerIds = toggleTradePieceId(thirdPlayerIds, playerId);
    } else {
      recvPlayerIds = toggleTradePieceId(recvPlayerIds, playerId);
    }
    resetReviewState();
    scheduleAutoEvaluate();
  }

  function toggleBuilderAsset(side: 'user' | 'partner' | 'third', assetId: string): void {
    if (side === 'user') {
      sendAssetIds = toggleTradePieceId(sendAssetIds, assetId);
    } else if (side === 'third') {
      thirdAssetIds = toggleTradePieceId(thirdAssetIds, assetId);
    } else {
      recvAssetIds = toggleTradePieceId(recvAssetIds, assetId);
    }
    resetReviewState();
    scheduleAutoEvaluate();
  }

  function changePartner(nextPartnerId: string): void {
    partnerId = nextPartnerId;
    onPartnerChange?.(nextPartnerId);
    recvPlayerIds = [];
    recvAssetIds = [];
    if (thirdId === nextPartnerId) {
      thirdId = '';
      thirdPlayerIds = [];
      thirdAssetIds = [];
    }
    resetReviewState();
  }

  function toggleThirdTeam(): void {
    if (thirdEnabled) {
      thirdEnabled = false;
      thirdPlayerIds = [];
      thirdAssetIds = [];
    } else {
      thirdEnabled = true;
      if (thirdId === '' || thirdId === effectivePartnerId || thirdId === run.userTeamId) {
        thirdId = thirdTeamOptions[0]?.teamId ?? '';
      }
    }
    resetReviewState();
    scheduleAutoEvaluate();
  }

  function changeThirdPartner(nextThirdId: string): void {
    thirdId = nextThirdId;
    thirdPlayerIds = [];
    thirdAssetIds = [];
    resetReviewState();
  }

  function loadProposalIntoBuilder(
    proposal: TradeProposal,
    sourceOfferId: string | null = null,
  ): void {
    const userSide = proposal.sides.find((side) => side.teamId === run.userTeamId);
    const otherSides = proposal.sides.filter((side) => side.teamId !== run.userTeamId);
    const otherSide = otherSides[0];
    const thirdSide = otherSides[1];
    if (userSide === undefined || otherSide === undefined) return;
    resetReviewState();
    partnerId = otherSide.teamId;
    sendPlayerIds = [...userSide.playerIds];
    sendAssetIds = [...userSide.assetIds];
    recvPlayerIds = [...otherSide.playerIds];
    recvAssetIds = [...otherSide.assetIds];
    if (thirdSide !== undefined) {
      thirdEnabled = true;
      thirdId = thirdSide.teamId;
      thirdPlayerIds = [...thirdSide.playerIds];
      thirdAssetIds = [...thirdSide.assetIds];
    } else {
      thirdEnabled = false;
      thirdPlayerIds = [];
      thirdAssetIds = [];
    }
    editingOfferId = sourceOfferId;
    setView('builder');
    scheduleAutoEvaluate(120);
  }

  function resetShopResults(): void {
    shopRequestToken += 1;
    shopBusy = false;
    shopOffers = null;
    shopError = null;
  }

  async function runShopForTarget(target: HotSeatTradeShopTarget): Promise<void> {
    if (!deadline.open) return;
    const token = ++shopRequestToken;
    shopBusy = true;
    shopError = null;
    shoppedLabel =
      target.kind === 'player' ? nameOfPlayer(target.playerId) : labelOfAsset(target.assetId);
    try {
      const offers = await controller.shopTrade(target, 5);
      if (token !== shopRequestToken) return;
      if (offers !== null) {
        shopOffers = offers;
        shopOffersRevision = run.revision;
      }
    } catch (cause) {
      if (token !== shopRequestToken) return;
      shopError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (token === shopRequestToken) {
        shopBusy = false;
      }
    }
  }

  function revealShopResults(): void {
    const el = shopResultsEl;
    if (el === null || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.72) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  async function runShop(): Promise<void> {
    if (!deadline.open || effectiveShopTargetId === '') return;
    const target: HotSeatTradeShopTarget =
      shopKind === 'player'
        ? { kind: 'player', playerId: effectiveShopTargetId as PlayerId }
        : { kind: 'draft-asset', assetId: effectiveShopTargetId };
    revealShopResults();
    await runShopForTarget(target);
  }

  onMount(() => {
    const target = controller.consumePendingShopTarget();
    if (target === null) return;
    setView('shop');
    shopKind = target.kind;
    shopTargetId = target.kind === 'player' ? target.playerId : target.assetId;
    shopOffers = null;
    shopError = null;
    shoppedLabel =
      target.kind === 'player' ? nameOfPlayer(target.playerId) : labelOfAsset(target.assetId);
    if (deadline.open) {
      void (async () => {
        await tick();
        revealShopResults();
        await runShopForTarget(target);
      })();
    }
  });

  async function runEvaluate(force = false): Promise<void> {
    if (!hasCompleteSides || activeProposal === null) return;
    const fp = proposalFingerprint;
    if (!force && fp === lastAutoEvalKey && (evalBusy || currentEval !== null)) return;
    lastAutoEvalKey = fp;
    const token = ++evalRequestToken;
    evalBusy = true;
    evalError = null;
    countersRequestToken += 1;
    countersBusy = false;
    counters = null;
    countersError = null;
    try {
      const result = await controller.evaluateTrade(activeProposal);
      if (token !== evalRequestToken) return;
      if (result !== null) {
        evaluation = result;
        evalKey = fp;
      }
    } catch (cause) {
      if (token !== evalRequestToken) return;
      evalError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (token === evalRequestToken) {
        evalBusy = false;
      }
    }
  }

  async function runCounters(): Promise<void> {
    if (!hasCompleteSides || activeProposal === null || !deadline.open) return;
    const fp = proposalFingerprint;
    const token = ++countersRequestToken;
    countersBusy = true;
    countersError = null;
    try {
      const result = await controller.tradeCounters(activeProposal, 5);
      if (token !== countersRequestToken || fp !== proposalFingerprint) return;
      if (result !== null) counters = result;
    } catch (cause) {
      if (token !== countersRequestToken) return;
      countersError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (token === countersRequestToken) {
        countersBusy = false;
      }
    }
  }

  function requestExecuteOffer(offer: TradeOffer): void {
    const partner = teamById.get(offer.partnerTeamId);
    const userSide = offer.proposal.sides.find((s) => s.teamId === run.userTeamId);
    const otherSide = offer.proposal.sides.find((s) => s.teamId !== run.userTeamId);
    const sendList = [
      ...(userSide?.playerIds.map(nameOfPlayer) ?? []),
      ...(userSide?.assetIds.map(labelOfAsset) ?? []),
    ].join(', ');
    const recvList = [
      ...(otherSide?.playerIds.map(nameOfPlayer) ?? []),
      ...(otherSide?.assetIds.map(labelOfAsset) ?? []),
    ].join(', ');
    pendingProposal = {
      proposal: offer.proposal,
      partnerName: partner?.displayName ?? offer.partnerTeamId,
      summary: `You send: ${sendList || 'nothing'} · You receive: ${recvList || 'nothing'}`,
    };
  }

  function requestExecuteBuilder(): void {
    if (activeProposal === null || partnerTeam === null || !verdict.canExecute) return;
    const legSummaries = activeProposal.sides.map((side) => {
      const items = [...side.playerIds.map(nameOfPlayer), ...side.assetIds.map(labelOfAsset)];
      return `${abbrOf(side.teamId)} sends: ${items.join(', ') || 'nothing'}`;
    });
    const partnerName =
      thirdTeam !== null
        ? `${partnerTeam.abbreviation} + ${thirdTeam.abbreviation}`
        : partnerTeam.displayName;
    const editing = editingOfferId !== null;
    pendingProposal = {
      proposal: activeProposal,
      partnerName,
      summary: legSummaries.join(' · '),
      ...(editing
        ? {
            confirmLabel: 'Send counter',
            offerId: editingOfferId ?? undefined,
            action: 'edit' as const,
          }
        : {}),
    };
  }

  function requestRespondOffer(
    offer: HotSeatIncomingTradeOffer,
    action: 'accept' | 'decline',
  ): void {
    const lines = tradeProposalLines(
      offer.proposal,
      run.userTeamId,
      playerById,
      assetById,
      abbrOf,
      scenarioId,
    );
    const sendList = lines.sent.map((line) => line.label).join(', ');
    const recvList = lines.received.map((line) => line.label).join(', ');
    pendingProposal = {
      proposal: offer.proposal,
      partnerName: offer.partnerTeamName,
      summary:
        action === 'accept'
          ? `You send: ${sendList || 'nothing'} · You receive: ${recvList || 'nothing'}`
          : `Decline the package from ${offer.partnerTeamName}? They may call again when the market moves.`,
      confirmLabel: action === 'accept' ? 'Accept offer' : 'Decline offer',
      offerId: offer.offerId,
      action,
    };
  }

  async function confirmExecute(): Promise<void> {
    const pending = pendingProposal;
    pendingProposal = null;
    if (pending === null) return;
    let ok: boolean;
    if (pending.action === 'decline' && pending.offerId !== undefined) {
      ok = await controller.dispatch(
        { type: 'respond-hot-seat-incoming-offer', offerId: pending.offerId, action: 'decline' },
        { busyLabel: `Declining ${pending.partnerName}'s offer…` },
      );
    } else if (pending.action === 'accept' && pending.offerId !== undefined) {
      ok = await controller.dispatch(
        { type: 'respond-hot-seat-incoming-offer', offerId: pending.offerId, action: 'accept' },
        { busyLabel: `Accepting ${pending.partnerName}'s offer…` },
      );
    } else if (pending.action === 'edit' && pending.offerId !== undefined) {
      ok = await controller.dispatch(
        {
          type: 'edit-hot-seat-incoming-offer',
          offerId: pending.offerId,
          proposal: pending.proposal,
        },
        { busyLabel: `Sending counter to ${pending.partnerName}…` },
      );
    } else {
      ok = await controller.dispatch(
        { type: 'execute-hot-seat-trade', proposal: pending.proposal },
        { busyLabel: `Completing trade with ${pending.partnerName}…` },
      );
    }
    if (ok) {
      clearBuilder();
      shopOffers = null;
    }
  }

  const deadlinePct = $derived(
    run.phase === 'regular-season'
      ? Math.min(100, (run.season.completedRegularSlots / run.header.tradeDeadlineSlot) * 100)
      : 100,
  );
</script>

<div class="hs-trade-room hs-grid-safe grid w-full min-w-0 gap-4">
  {#if showHeader}
    <section
      class="warroom-head hs-glass hs-glass-rim grid min-w-0 gap-4"
      aria-label="Trade war room overview"
    >
      <div class="warroom-title-row">
        <div class="min-w-0">
          <p class="hs-kicker">Front office · {userTeam.abbreviation}</p>
          <h2 class="warroom-title">Trade war room</h2>
          <p class="warroom-sub">{marketWindow.detail}</p>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <Badge tone={deadline.open ? (deadline.urgent ? 'negative' : 'positive') : 'neutral'}>
            {#if !deadline.open}<Lock size={11} class="mr-1" aria-hidden="true" />{/if}
            {deadline.label}: {deadline.value}
          </Badge>
          <Badge tone={marketWindow.key === 'deadline-week' ? 'accent' : 'neutral'}>
            {marketWindow.label}
          </Badge>
          {#if direction !== null}
            <Badge tone="neutral" title={direction.summary}>{direction.label}</Badge>
          {/if}
          <Badge tone={capTierTone(capPresentation.tier)}>
            {capTierLabel(capPresentation.tier)}
          </Badge>
        </div>
      </div>

      {#if run.phase === 'regular-season'}
        <Meter
          value={deadlinePct}
          min={0}
          max={100}
          size="sm"
          tone={deadline.urgent ? 'negative' : deadline.open ? 'primary' : 'muted'}
          ariaLabel="Trade deadline progress"
        />
      {/if}

      <div class="warroom-pulse-grid">
        <div class="warroom-metrics">
          <div class="warroom-metric">
            <span>Payroll</span>
            <strong>{formatMoneyForScenario(currentPayrollSim, scenarioId)}</strong>
          </div>
          <div class="warroom-metric">
            <span>{capSpaceOrApronLabel.label}</span>
            <strong>{capSpaceOrApronLabel.value}</strong>
          </div>
          <div class="warroom-metric">
            <span>Draft picks</span>
            <strong>{firstRoundCount} 1st · {secondRoundCount} 2nd</strong>
          </div>
          <div class="warroom-metric">
            <span>Market</span>
            <strong>{incomingOfferCount} offers · {openRumors.length} buzz</strong>
          </div>
        </div>

        {#if marketPulse !== null}
          {@const pulseTeam = marketPulse.team}
          {@const pulseColors =
            pulseTeam !== null ? teamColorsOf(pulseTeam.teamId) : userTeamColors}
          <button
            type="button"
            class="warroom-pulse-card"
            style={`--pulse-primary:${pulseColors.primary};`}
            onclick={openPulseAction}
          >
            <span class="warroom-pulse-media" aria-hidden="true">
              {#if marketPulse.kind === 'partner'}
                <PlayerPortrait
                  playerId={marketPulse.star.playerId}
                  displayName={marketPulse.star.displayName}
                  descriptor={marketPulse.star.portrait}
                  variant="circle"
                />
              {:else if pulseTeam !== null}
                <TeamLogo team={teamIdentityOf(pulseTeam)} seasonKey={run.seasonKey} size="sm" />
              {:else}
                <Flame size={18} />
              {/if}
            </span>
            <span class="warroom-pulse-copy">
              <span class="warroom-pulse-kicker">{marketPulse.kicker}</span>
              <strong>{marketPulse.headline}</strong>
              <span class="warroom-pulse-detail">{marketPulse.detail}</span>
            </span>
            <span class="warroom-pulse-cta">{marketPulse.cta} →</span>
          </button>
        {/if}
      </div>

      <div class="warroom-tabs">
        <Tabs
          label="Trade war room views"
          value={view}
          options={tabOptions}
          onchange={(next) => setView(next)}
          variant="underline"
          idPrefix="hs-trade-inline"
        />
      </div>
    </section>
  {/if}

  {#if !deadline.open}
    <Alert tone="warning" title="Trade window locked">
      {#if run.phase === 'regular-season'}
        The trade deadline passed at slot {run.header.tradeDeadlineSlot}. Trades reopen during the
        offseason — you can still inspect rosters, values, and plan future moves.
      {:else}
        Trades are locked during this phase. You can still browse values and mock up packages for
        when the window opens.
      {/if}
    </Alert>
  {/if}

  {#key view}
    <div class="hs-enter min-w-0">
      {#if view === 'builder'}
        <div class="hs-grid-safe grid min-w-0 gap-4">
          <!-- Always-visible Deal Tray -->
          <section
            class="deal-tray hs-glass"
            data-tone={verdict.tone}
            aria-label="Current trade package"
          >
            <div class="deal-tray-legs">
              <div class="deal-leg">
                <div class="deal-leg-head">
                  <span class="hs-kicker">{userTeam.abbreviation} sends</span>
                  <span class="deal-leg-money">
                    {formatMoneyForScenario(outgoingSalarySim, scenarioId)}
                  </span>
                </div>
                {#if sendPlayerIds.length === 0 && sendAssetIds.length === 0}
                  <span class="deal-leg-empty">Select your pieces below</span>
                {:else}
                  <div class="deal-chip-list">
                    {#each sendPlayerIds as pid (pid)}
                      <button
                        type="button"
                        class="deal-chip"
                        onclick={() => toggleBuilderPlayer('user', pid)}
                        aria-label={`Remove ${nameOfPlayer(pid)} from deal`}
                      >
                        <span>{nameOfPlayer(pid)}</span>
                        <X size={12} aria-hidden="true" />
                      </button>
                    {/each}
                    {#each sendAssetIds as aid (aid)}
                      {@const asset = assetById.get(aid)}
                      <button
                        type="button"
                        class="deal-chip deal-chip-pick"
                        onclick={() => toggleBuilderAsset('user', aid)}
                        aria-label={`Remove ${labelOfAsset(aid)} from deal`}
                      >
                        <PickIcon
                          kind={asset?.kind === 'swap' ? 'swap' : 'pick'}
                          round={asset?.round ?? 1}
                          draftYear={asset?.draftYear ?? null}
                          size="xs"
                        />
                        <span>{labelOfAsset(aid)}</span>
                        <X size={12} aria-hidden="true" />
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>

              <div class="deal-tray-center" aria-hidden="true">
                <ArrowLeftRight size={16} />
                <span
                  class="deal-tray-delta"
                  data-tone={userSalaryImpact.deltaSim > 0
                    ? 'in'
                    : userSalaryImpact.deltaSim < 0
                      ? 'out'
                      : 'flat'}
                >
                  {formatSignedTradeMoney(userSalaryImpact.deltaSim, scenarioId)}
                </span>
              </div>

              <div class="deal-leg deal-leg-receive">
                <div class="deal-leg-head">
                  <span class="hs-kicker">
                    {thirdTeam !== null
                      ? `${thirdTeam.abbreviation} → ${userTeam.abbreviation}`
                      : `${partnerTeam?.abbreviation ?? 'Partner'} sends`}
                  </span>
                  <span class="deal-leg-money">
                    {formatMoneyForScenario(userIncomingSalarySim, scenarioId)}
                  </span>
                </div>
                {#if recvPlayerIds.length === 0 && recvAssetIds.length === 0 && thirdPlayerIds.length === 0 && thirdAssetIds.length === 0}
                  <span class="deal-leg-empty">Select return pieces below</span>
                {:else}
                  <div class="deal-chip-list">
                    {#each recvPlayerIds as pid (pid)}
                      <button
                        type="button"
                        class="deal-chip deal-chip-receive"
                        onclick={() => toggleBuilderPlayer('partner', pid)}
                        aria-label={`Remove ${nameOfPlayer(pid)} from deal`}
                      >
                        <span>{nameOfPlayer(pid)}</span>
                        <X size={12} aria-hidden="true" />
                      </button>
                    {/each}
                    {#each recvAssetIds as aid (aid)}
                      {@const asset = assetById.get(aid)}
                      <button
                        type="button"
                        class="deal-chip deal-chip-pick"
                        onclick={() => toggleBuilderAsset('partner', aid)}
                        aria-label={`Remove ${labelOfAsset(aid)} from deal`}
                      >
                        <PickIcon
                          kind={asset?.kind === 'swap' ? 'swap' : 'pick'}
                          round={asset?.round ?? 1}
                          draftYear={asset?.draftYear ?? null}
                          size="xs"
                        />
                        <span>{labelOfAsset(aid)}</span>
                        <X size={12} aria-hidden="true" />
                      </button>
                    {/each}
                    {#each thirdPlayerIds as pid (pid)}
                      <button
                        type="button"
                        class="deal-chip deal-chip-third"
                        onclick={() => toggleBuilderPlayer('third', pid)}
                        aria-label={`Remove ${nameOfPlayer(pid)} from deal`}
                      >
                        <span>{abbrOf(effectiveThirdId)}: {nameOfPlayer(pid)}</span>
                        <X size={12} aria-hidden="true" />
                      </button>
                    {/each}
                    {#each thirdAssetIds as aid (aid)}
                      {@const asset = assetById.get(aid)}
                      <button
                        type="button"
                        class="deal-chip deal-chip-pick"
                        onclick={() => toggleBuilderAsset('third', aid)}
                        aria-label={`Remove ${labelOfAsset(aid)} from deal`}
                      >
                        <PickIcon
                          kind={asset?.kind === 'swap' ? 'swap' : 'pick'}
                          round={asset?.round ?? 1}
                          draftYear={asset?.draftYear ?? null}
                          size="xs"
                        />
                        <span>{abbrOf(effectiveThirdId)}: {labelOfAsset(aid)}</span>
                        <X size={12} aria-hidden="true" />
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>

            <div class="deal-tray-footer">
              <div class="deal-tray-verdict" role="status" aria-live="polite">
                {#if verdict.tone === 'approved'}
                  <CheckCircle2 size={16} aria-hidden="true" />
                {:else if verdict.tone === 'declined'}
                  <XCircle size={16} aria-hidden="true" />
                {:else if verdict.tone === 'illegal' || verdict.tone === 'error'}
                  <CircleAlert size={16} aria-hidden="true" />
                {:else if verdict.tone === 'locked'}
                  <Lock size={15} aria-hidden="true" />
                {:else if verdict.tone === 'pending'}
                  <RefreshCw size={15} class="animate-spin" aria-hidden="true" />
                {:else}
                  <Scale size={15} aria-hidden="true" />
                {/if}
                <div class="min-w-0">
                  <strong>{verdict.label}</strong>
                  <span>{verdict.detail}</span>
                </div>
              </div>

              <div class="deal-tray-actions">
                {#if hasAnySelection}
                  <Button size="sm" tone="ghost" onclick={clearBuilder}>Clear</Button>
                {/if}
                <Button
                  size="sm"
                  tone="secondary"
                  loading={countersBusy}
                  disabled={!hasCompleteSides || !deadline.open || controller.busy}
                  onclick={() => void runCounters()}
                >
                  <Sparkles size={14} aria-hidden="true" /> Ask counters
                </Button>
                <Button
                  size="sm"
                  tone="primary"
                  disabled={!verdict.canExecute || controller.busy}
                  loading={controller.busy}
                  onclick={requestExecuteBuilder}
                >
                  {editingOfferId !== null ? 'Send counter' : 'Execute trade'}
                </Button>
              </div>
            </div>
          </section>

          <!-- Quick top-assets strip when starting fresh -->
          {#if !hasAnySelection && topAssets.length > 0}
            <section class="quick-assets" aria-label="Your top trade pieces">
              <span class="hs-kicker">Quick start · Click to add to deal or shop</span>
              <div class="quick-assets-row">
                {#each topAssets as player (player.playerId)}
                  {@const tags = userPlayerTagsById.get(player.playerId) ?? []}
                  {@const locked = player.contract.noTradeClause === true}
                  <div class="quick-asset-card">
                    <div class="quick-asset-top">
                      <span class="quick-asset-face">
                        <PlayerPortrait
                          playerId={player.playerId}
                          displayName={player.displayName}
                          descriptor={player.portrait}
                          variant="circle"
                        />
                      </span>
                      <div class="min-w-0 flex-1">
                        <strong>{player.displayName}</strong>
                        <span class="quick-asset-meta">
                          {player.positions.primary} · Age {player.age} ·
                          {formatMoneyForScenario(player.contract.salaryDollars, scenarioId)}
                          ({player.contract.yearsRemaining}y)
                        </span>
                      </div>
                      <RatingRing
                        overall={Math.round(player.summaryRatings.overallRating)}
                        size="sm"
                      />
                    </div>
                    <div class="quick-asset-foot">
                      <span class="quick-asset-badge-slot">
                        {#if locked}
                          <Badge tone="accent" class="quick-asset-badge">No-trade</Badge>
                        {:else if tags[0] !== undefined}
                          {@const tagLabel = tradeBlockTagLabel(tags[0])}
                          <Badge tone="neutral" class="quick-asset-badge" title={tagLabel}>
                            {tagLabel}
                          </Badge>
                        {:else if player.contract.yearsRemaining === 1}
                          <Badge tone="accent" class="quick-asset-badge">Expiring</Badge>
                        {/if}
                      </span>
                      <div class="quick-asset-btns">
                        <button
                          type="button"
                          class="quick-mini-btn"
                          disabled={locked}
                          aria-label={`Add ${player.displayName} to deal`}
                          onclick={() => toggleBuilderPlayer('user', player.playerId)}
                        >
                          + Deal
                        </button>
                        <button
                          type="button"
                          class="quick-mini-btn"
                          aria-label={`Shop ${player.displayName} in Trade Room`}
                          onclick={() => quickShopPlayer(player.playerId)}
                        >
                          Shop
                        </button>
                      </div>
                    </div>
                  </div>
                {/each}
              </div>
            </section>
          {/if}

          <!-- Partner selector + 3-team toggle -->
          <div class="partner-bar grid min-w-0 gap-3">
            <div class="partner-bar-grid">
              <HotSeatTradePartnerPicker
                teams={partnerTeams}
                selectedTeamId={effectivePartnerId}
                seasonKey={run.seasonKey}
                {teamRecords}
                {capTierByTeamId}
                {hotTeamIds}
                onSelect={changePartner}
              />
              <div class="partner-bar-side">
                <Button
                  size="sm"
                  tone={thirdEnabled ? 'primary' : 'secondary'}
                  onclick={toggleThirdTeam}
                >
                  <Users size={14} aria-hidden="true" />
                  {thirdEnabled ? 'Remove 3rd team' : 'Add 3rd team'}
                </Button>
                <Button
                  size="sm"
                  tone="ghost"
                  loading={evalBusy}
                  disabled={!hasCompleteSides || controller.busy}
                  onclick={() => void runEvaluate(true)}
                >
                  <RefreshCw size={13} aria-hidden="true" /> Re-check
                </Button>
              </div>
            </div>

            {#if thirdEnabled}
              <HotSeatTradePartnerPicker
                teams={thirdTeamOptions}
                selectedTeamId={effectiveThirdId}
                seasonKey={run.seasonKey}
                {teamRecords}
                {capTierByTeamId}
                {hotTeamIds}
                onSelect={changeThirdPartner}
                title="Third team"
                note="Cycle routing: you → partner → third team → you. Every front office must approve."
              />
            {/if}

            {#if editingOfferId !== null}
              <Alert tone="warning" title="Counter in progress">
                Editing a live rival offer — executing sends your counter instead of a fresh
                proposal.
                {#snippet actions()}
                  <Button size="sm" tone="secondary" onclick={() => (editingOfferId = null)}>
                    Cancel edit
                  </Button>
                {/snippet}
              </Alert>
            {/if}
          </div>

          <HotSeatTradeBoard
            {userTeam}
            {partnerTeam}
            seasonKey={run.seasonKey}
            {scenarioId}
            {userRoster}
            {partnerRoster}
            {userAssets}
            {partnerAssets}
            userPlayerIds={sendPlayerIds}
            userAssetIds={sendAssetIds}
            partnerPlayerIds={recvPlayerIds}
            partnerAssetIds={recvAssetIds}
            userPayrollSim={currentPayrollSim}
            {partnerPayrollSim}
            userProjectedPayrollSim={userSalaryImpact.projectedSim}
            partnerProjectedPayrollSim={partnerSalaryImpact.projectedSim}
            userDeltaSim={userSalaryImpact.deltaSim}
            partnerDeltaSim={partnerSalaryImpact.deltaSim}
            {abbrOf}
            {teamRecords}
            {capTierByTeamId}
            {thresholds}
            {statLineByPlayerId}
            {playerValueById}
            {assetValueById}
            {thirdTeam}
            {thirdRoster}
            {thirdAssets}
            {thirdPlayerIds}
            {thirdAssetIds}
            {thirdPayrollSim}
            thirdProjectedPayrollSim={thirdSalaryImpact.projectedSim}
            thirdDeltaSim={thirdSalaryImpact.deltaSim}
            {userPlayerTagsById}
            {flavorByPlayerId}
            {userAssetTagsById}
            {frozenAssetIds}
            onTogglePlayer={toggleBuilderPlayer}
            onToggleAsset={toggleBuilderAsset}
            onViewPlayer={(player) => (profilePlayer = player)}
          />

          <HotSeatTradeReview
            evaluation={currentEval}
            {verdict}
            {evalBusy}
            {evalError}
            busy={controller.busy}
            {scenarioId}
            payrollSim={currentPayrollSim}
            projectedPayrollSim={userSalaryImpact.projectedSim}
            payrollDeltaSim={userSalaryImpact.deltaSim}
            {thresholds}
            {teamLedgers}
            onRetry={() => void runEvaluate(true)}
            onExecute={requestExecuteBuilder}
          />

          {#if countersError !== null}
            <Alert tone="danger" title="Counter search failed">
              {countersError}
              {#snippet actions()}
                <Button
                  size="sm"
                  tone="secondary"
                  loading={countersBusy}
                  disabled={!hasCompleteSides || !deadline.open || controller.busy}
                  onclick={() => void runCounters()}
                >
                  Retry
                </Button>
              {/snippet}
            </Alert>
          {/if}

          {#if counters !== null}
            <Panel
              as="section"
              padding="md"
              class="hs-glass hs-enter-fast trade-counters grid min-w-0 gap-2.5"
            >
              <div class="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p class="hs-kicker">Counter-offers ({counters.length})</p>
                  <h3 class="trade-section-title trade-section-title-sm">
                    Rival GMs counter the package
                  </h3>
                </div>
                {#if counters.length > 0}
                  <Badge tone="accent">Load one to keep negotiating</Badge>
                {/if}
              </div>
              {#if counters.length === 0}
                <p class="m-0 text-sm text-[var(--hs-muted)]">
                  No automatic legal counter-offers found for this package. Adjust the pieces or ask
                  again after changing the return.
                </p>
              {:else}
                {#each counters as c (c.counterId)}
                  {@const counterLines = tradeProposalLines(
                    c.proposal,
                    run.userTeamId,
                    playerById,
                    assetById,
                    abbrOf,
                    scenarioId,
                  )}
                  <article class="trade-counter">
                    <div class="trade-counter-head">
                      <div class="trade-counter-title">
                        <Badge tone={c.kind === 'add-sweetener' ? 'accent' : 'neutral'}>
                          {c.kind === 'add-sweetener' ? 'Add sweetener' : 'Partner package'}
                        </Badge>
                        <span
                          class="trade-counter-net"
                          data-tone={c.userNetGain >= 0 ? 'good' : 'bad'}
                        >
                          You {formatSignedValue(c.userNetGain)}
                        </span>
                        <span
                          class="trade-counter-net"
                          data-tone={c.partnerNetGain >= 0 ? 'good' : 'bad'}
                        >
                          Them {formatSignedValue(c.partnerNetGain)}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        tone="secondary"
                        onclick={() => loadProposalIntoBuilder(c.proposal)}
                      >
                        Load into builder
                      </Button>
                    </div>
                    <strong class="trade-counter-summary">{c.summary}</strong>
                    <HotSeatTradePackage
                      sent={counterLines.sent}
                      received={counterLines.received}
                      compact
                    />
                  </article>
                {/each}
              {/if}
            </Panel>
          {/if}
        </div>
      {:else if view === 'shop'}
        <div class="hs-grid-safe grid min-w-0 gap-4">
          <Panel
            as="section"
            padding="md"
            class="hs-glass hs-glass-rim trade-shop-panel grid min-w-0 gap-4"
          >
            <div class="trade-shop-head">
              <div class="min-w-0">
                <p class="hs-kicker">Shop the market</p>
                <h3 class="trade-section-title">Put a piece on the block</h3>
                <p class="trade-section-copy">
                  Pick one player or draft asset and let rival front offices build their best legal
                  offers.
                </p>
              </div>
              <div class="trade-shop-summary" aria-label="Shop pool summary">
                <span><strong>{userRoster.length}</strong> players</span>
                <span><strong>{userAssets.length}</strong> picks</span>
                <span>
                  <strong>{formatMoneyForScenario(currentPayrollSim, scenarioId)}</strong> payroll
                </span>
              </div>
            </div>

            <HotSeatTradeAssetPicker
              kind={shopKind}
              {flavorByPlayerId}
              players={userRoster}
              assets={userAssets}
              selectedPlayerId={shopKind === 'player' ? effectiveShopTargetId : ''}
              selectedAssetId={shopKind === 'draft-asset' ? effectiveShopTargetId : ''}
              {scenarioId}
              team={userTeam}
              teamColors={userTeamColors}
              {abbrOf}
              busy={shopBusy}
              disabled={!deadline.open || controller.busy || effectiveShopTargetId === ''}
              disabledReason={shopDisabledReason}
              onChangeKind={changeShopKind}
              onSelectPlayer={selectShopTarget}
              onSelectAsset={selectShopTarget}
              onShop={() => void runShop()}
            />
          </Panel>

          <div bind:this={shopResultsEl} class="trade-results-anchor min-w-0">
            <Panel
              as="section"
              padding="md"
              class="hs-glass trade-results-panel grid min-w-0 gap-3"
              aria-label="Shop offers"
            >
              <div class="flex min-w-0 flex-wrap items-end justify-between gap-2">
                <div class="min-w-0">
                  <p class="hs-kicker">Market response</p>
                  <h3 class="trade-section-title trade-section-title-sm">
                    {#if shopError !== null}
                      Shop search failed
                    {:else if shopBusy}
                      Calling rival front offices…
                    {:else if sortedShopOffers === null}
                      Offers land here
                    {:else if sortedShopOffers.length === 0}
                      No takers for {shoppedLabel}
                    {:else}
                      {sortedShopOffers.length} offer{sortedShopOffers.length === 1 ? '' : 's'} for
                      {shoppedLabel}
                    {/if}
                  </h3>
                </div>
                {#if sortedShopOffers !== null && sortedShopOffers.length > 0}
                  <span class="trade-results-note">
                    {#if sortedShopOffers.length > 1}Best value first ·{/if}
                    Open in Builder to tweak any package
                  </span>
                {/if}
              </div>

              {#if shopError !== null}
                <Alert tone="danger" title="Shop search failed">{shopError}</Alert>
              {:else if shopBusy}
                <LoadingState variant="skeleton" lines={4} title="Calling rival front offices…" />
              {:else if sortedShopOffers === null}
                <EmptyState
                  surface="none"
                  title="Pick a piece, then shop the market"
                  message="Rival GMs answer with legal offers shaped by their timeline, personality, and cap sheet."
                />
              {:else if sortedShopOffers.length === 0}
                <EmptyState
                  surface="none"
                  title={`No takers for ${shoppedLabel}`}
                  message="Rivals wouldn't meet legality and value rules for this solo piece. Try pairing it with a pick or player in the Builder."
                />
              {:else}
                {#key sortedShopOffers[0]?.offerId ?? 'shop-offers'}
                  <div class="trade-offer-grid hs-enter-fast">
                    {#each sortedShopOffers as offer, index (offer.offerId)}
                      {@const lines = tradeProposalLines(
                        offer.proposal,
                        run.userTeamId,
                        playerById,
                        assetById,
                        abbrOf,
                        scenarioId,
                      )}
                      <HotSeatTradeOfferCard
                        partner={teamById.get(offer.partnerTeamId) ?? null}
                        seasonKey={run.seasonKey}
                        sent={lines.sent}
                        received={lines.received}
                        partnerPersonality={offer.partnerPersonality}
                        valueDelta={offerValueDelta(offer)}
                        variant="shop"
                        best={index === 0 && sortedShopOffers.length > 1}
                        acceptDisabled={!deadline.open || controller.busy}
                        acceptTitle={lockReason}
                        onEdit={() => loadProposalIntoBuilder(offer.proposal)}
                        onAccept={() => requestExecuteOffer(offer)}
                      />
                    {/each}
                  </div>
                {/key}
              {/if}
            </Panel>
          </div>
        </div>
      {:else if view === 'incoming'}
        <Panel as="section" padding="md" class="hs-glass trade-inbox grid min-w-0 gap-4">
          <div class="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p class="hs-kicker">Incoming rival offers</p>
              <h3 class="trade-section-title">The other line</h3>
              <p class="trade-section-copy">
                Live offers expire on the slot clock. Market pitches below come from your trade
                block and can be opened in the Builder to negotiate.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                tone="ghost"
                loading={blockLoading}
                onclick={() => void controller.ensureTradeBlock(true)}
              >
                <RefreshCw size={13} aria-hidden="true" /> Refresh
              </Button>
            </div>
          </div>

          {#if blockLoading && tradeBlock === null}
            <LoadingState variant="skeleton" lines={4} title="Checking inbox…" />
          {:else if blockError !== null}
            <Alert tone="danger" title="Trade block failed">
              {blockError}
              {#snippet actions()}
                <Button
                  size="sm"
                  tone="secondary"
                  loading={blockLoading}
                  onclick={() => void controller.ensureTradeBlock(true)}
                >
                  Retry
                </Button>
              {/snippet}
            </Alert>
          {:else if pendingOffers.length === 0 && (tradeBlock === null || sortedIncomingOffers.length === 0)}
            <EmptyState
              surface="none"
              title="Quiet inbox"
              message="No rival GMs are pitching right now. Simming games heats the market — offers land here with a clock on them. Use Shop or Builder to initiate talks."
            />
          {:else}
            {#if pendingOffers.length > 0}
              <div class="grid min-w-0 gap-3">
                <div class="flex flex-wrap items-center gap-2">
                  <Badge tone="accent">Live offers ({pendingOffers.length})</Badge>
                  <span class="trade-results-note">
                    Accept, decline, or edit into a counter before the clock runs out.
                  </span>
                </div>
                <div class="trade-offer-grid hs-enter-fast">
                  {#each pendingOffers as offer (offer.offerId)}
                    {@const lines = tradeProposalLines(
                      offer.proposal,
                      run.userTeamId,
                      playerById,
                      assetById,
                      abbrOf,
                      scenarioId,
                    )}
                    {@const partnerTeamRow = teamById.get(offer.partnerTeamId) ?? null}
                    <HotSeatTradeOfferCard
                      partner={partnerTeamRow}
                      seasonKey={run.seasonKey}
                      sent={lines.sent}
                      received={lines.received}
                      partnerPersonality={partnerTeamRow?.gmPersonality ?? 'balanced'}
                      valueDelta={offer.userNetGain}
                      variant="incoming"
                      acceptDisabled={!deadline.open || controller.busy}
                      acceptTitle={lockReason}
                      expiryLabel={incomingOfferExpiryLabel(offer)}
                      onEdit={() => loadProposalIntoBuilder(offer.proposal, offer.offerId)}
                      onAccept={() => requestRespondOffer(offer, 'accept')}
                      onDecline={() => requestRespondOffer(offer, 'decline')}
                    />
                  {/each}
                </div>
              </div>
            {/if}
            {#if sortedIncomingOffers.length > 0}
              <div class="grid min-w-0 gap-3 border-t border-[var(--hs-line)] pt-4">
                {#key `${sortedIncomingOffers[0]?.offerId ?? 'incoming'}:${sortedIncomingOffers.length}`}
                  <div class="trade-offer-grid hs-enter-fast">
                    {#each sortedIncomingOffers as offer, index (offer.offerId)}
                      {@const lines = tradeProposalLines(
                        offer.proposal,
                        run.userTeamId,
                        playerById,
                        assetById,
                        abbrOf,
                        scenarioId,
                      )}
                      <HotSeatTradeOfferCard
                        partner={teamById.get(offer.partnerTeamId) ?? null}
                        seasonKey={run.seasonKey}
                        sent={lines.sent}
                        received={lines.received}
                        partnerPersonality={offer.partnerPersonality}
                        valueDelta={offerValueDelta(offer)}
                        variant="incoming"
                        best={index === 0 && sortedIncomingOffers.length > 1}
                        acceptDisabled={!deadline.open || controller.busy}
                        acceptTitle={lockReason}
                        onEdit={() => loadProposalIntoBuilder(offer.proposal)}
                        onAccept={() => requestExecuteOffer(offer)}
                      />
                    {/each}
                  </div>
                {/key}
              </div>
            {/if}
          {/if}
        </Panel>
      {:else}
        <Panel
          as="section"
          padding="md"
          class="hs-glass trade-rumors grid min-w-0 gap-4"
          aria-label="Trade rumors"
        >
          <div class="flex min-w-0 flex-wrap items-end justify-between gap-2">
            <div class="min-w-0">
              <p class="hs-kicker">On the wire · pre-deal buzz</p>
              <h3 class="trade-section-title">League trade rumors</h3>
              <p class="trade-section-copy">
                Real frameworks front offices are floating. Open any deal involving {userTeam.abbreviation}
                straight into the Builder.
              </p>
            </div>
            <Badge tone="neutral">{openRumors.length} open</Badge>
          </div>

          {#if openRumors.length === 0}
            <EmptyState
              surface="none"
              title="Quiet wire"
              message="No active trade rumors are circulating right now. Advance the season to heat up front-office chatter."
            />
          {:else}
            <div class="trade-rumor-row">
              {#each openRumors as rumor (rumor.rumorId)}
                {@const rumorColors = teamColorsOf(rumor.teamId)}
                {@const rumorProposal = rumor.proposal}
                {@const involvesUser =
                  rumorProposal?.sides.some((side) => side.teamId === run.userTeamId) ?? false}
                <article
                  class="trade-rumor-card"
                  style={`--rumor-primary:${rumorColors.primary};--rumor-secondary:${rumorColors.secondary};`}
                >
                  <div class="trade-rumor-head">
                    <span class="trade-rumor-abbr" aria-hidden="true">{abbrOf(rumor.teamId)}</span>
                    <Badge tone={rumor.kind === 'three-team' ? 'accent' : 'neutral'}>
                      {rumor.kind.replaceAll('-', ' ')}
                    </Badge>
                    <span class="trade-rumor-heat">{rumor.confidence}% heat</span>
                  </div>
                  <strong class="trade-rumor-title">{rumor.headline}</strong>
                  <p class="trade-rumor-detail">{rumor.detail}</p>
                  <div class="trade-rumor-foot">
                    <span class="trade-rumor-teams">
                      {abbrOf(rumor.teamId)}{#if rumor.partnerTeamId !== null}
                        → {abbrOf(rumor.partnerTeamId)}{/if}{#if rumor.thirdTeamId !== null}
                        → {abbrOf(rumor.thirdTeamId)}{/if}
                    </span>
                    <span class="trade-rumor-when">
                      {rumor.resolveSlot === null
                        ? 'Offseason wire'
                        : `Closes around G${String(rumor.resolveSlot)}`}
                    </span>
                  </div>
                  <Meter
                    value={rumor.confidence}
                    min={0}
                    max={100}
                    size="sm"
                    tone={rumor.confidence >= 70
                      ? 'negative'
                      : rumor.confidence >= 50
                        ? 'primary'
                        : 'muted'}
                    ariaLabel={`Rumor heat ${String(rumor.confidence)} percent`}
                  />
                  {#if involvesUser && rumorProposal !== null}
                    <Button
                      size="sm"
                      tone="secondary"
                      onclick={() => loadProposalIntoBuilder(rumorProposal)}
                    >
                      Open in builder
                    </Button>
                  {/if}
                </article>
              {/each}
            </div>
          {/if}
        </Panel>
      {/if}
    </div>
  {/key}
</div>

<HotSeatPlayerProfileDialog
  {run}
  player={profilePlayer}
  zLayer="top"
  onClose={() => (profilePlayer = null)}
/>

<ConfirmDialog
  open={pendingProposal !== null}
  onOpenChange={(open) => {
    if (!open) pendingProposal = null;
  }}
  title={pendingProposal ? `Confirm trade with ${pendingProposal.partnerName}` : 'Confirm trade'}
  description={pendingProposal?.summary ?? ''}
  confirmLabel={pendingProposal?.confirmLabel ?? 'Execute trade'}
  cancelLabel="Cancel"
  tone="primary"
  zLayer="top"
  busy={controller.busy}
  onConfirm={() => void confirmExecute()}
/>

<style>
  .hs-trade-room {
    --trade-gold: var(--hs-select, #ffda46);
    --trade-gold-ink: var(--hs-select-ink, #090b0f);
  }

  .warroom-head {
    padding: 1.1rem 1.25rem 0;
    background:
      radial-gradient(
        52% 130% at 0% 0%,
        color-mix(in oklab, var(--hs-rim, #007ac1) 20%, transparent),
        transparent 70%
      ),
      linear-gradient(180deg, rgb(18 22 30 / 0.94), rgb(10 13 18 / 0.94));
  }

  .warroom-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem 1rem;
  }

  .warroom-title {
    margin: 0.08rem 0 0;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.75rem, 3vw, 2.35rem);
    font-weight: 800;
    line-height: 0.94;
    text-transform: uppercase;
  }

  .warroom-sub {
    margin: 0.3rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.82rem;
    line-height: 1.4;
  }

  .warroom-pulse-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
    align-items: stretch;
  }

  @media (min-width: 960px) {
    .warroom-pulse-grid {
      grid-template-columns: minmax(0, 1.35fr) minmax(18rem, 1fr);
    }
  }

  .warroom-metrics {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (min-width: 640px) {
    .warroom-metrics {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .warroom-metric {
    display: grid;
    align-content: center;
    gap: 0.14rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    border-radius: 0.4rem;
    background: rgb(6 9 13 / 0.62);
  }

  .warroom-metric span {
    color: var(--hs-dim, #8b95a7);
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .warroom-metric strong {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.15rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1.05;
  }

  .warroom-pulse-card {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    width: 100%;
    min-width: 0;
    padding: 0.6rem 0.8rem;
    border: 1px solid color-mix(in oklab, var(--pulse-primary, var(--hs-rim)) 52%, transparent);
    border-radius: 0.45rem;
    background:
      radial-gradient(
        80% 130% at 0% 0%,
        color-mix(in oklab, var(--pulse-primary, var(--hs-rim)) 24%, transparent),
        transparent 72%
      ),
      rgb(7 10 15 / 0.75);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 140ms ease,
      transform 140ms ease;
  }

  .warroom-pulse-card:hover {
    border-color: var(--trade-gold, #ffda46);
    transform: translateY(-1px);
  }

  .warroom-pulse-media {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.8rem;
    height: 2.8rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--pulse-primary, var(--hs-rim)) 58%, transparent);
    border-radius: 999px;
    background: rgb(14 18 26 / 0.9);
    color: var(--trade-gold, #ffda46);
  }

  .warroom-pulse-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.08rem;
    min-width: 0;
  }

  .warroom-pulse-kicker {
    color: color-mix(in oklab, var(--pulse-primary, var(--hs-rim)) 70%, #f3f1eb);
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .warroom-pulse-copy strong {
    overflow: hidden;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.05rem;
    font-weight: 800;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .warroom-pulse-detail {
    overflow: hidden;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .warroom-pulse-cta {
    flex: none;
    color: var(--trade-gold, #ffda46);
    font-size: 0.74rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .warroom-tabs {
    border-top: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    margin-inline: -1.25rem;
    padding-inline: 1.25rem;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .warroom-tabs :global(.ui-tabs) {
    border-bottom: 0;
    min-width: max-content;
  }

  .warroom-tabs :global(.ui-tab[aria-selected='true']::after) {
    background: var(--trade-gold, #ffda46);
    height: 3px;
  }

  /* Sticky Deal Tray — Hot Seat hides the global app header, so pin flush at top: 0
     with an opaque surface so scrolled rows never bleed through above it. */
  .deal-tray {
    position: sticky;
    top: 0;
    z-index: 25;
    display: grid;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.8rem 0.95rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-top-color: color-mix(in oklab, var(--trade-gold, #ffda46) 35%, var(--hs-line));
    border-radius: 0.5rem;
    background: #0b0f16;
    box-shadow: 0 18px 36px -18px rgb(0 0 0 / 0.96);
  }

  .deal-tray[data-tone='approved'] {
    border-color: rgb(46 201 113 / 0.55);
  }

  .deal-tray[data-tone='illegal'],
  .deal-tray[data-tone='declined'],
  .deal-tray[data-tone='error'] {
    border-color: rgb(239 77 77 / 0.48);
  }

  .deal-tray-legs {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.5rem;
    align-items: center;
  }

  @media (min-width: 820px) {
    .deal-tray-legs {
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      gap: 0.75rem;
    }
  }

  .deal-leg {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    border-radius: 0.38rem;
    background: rgb(6 8 12 / 0.65);
  }

  .deal-leg-receive {
    border-color: rgb(255 218 70 / 0.24);
  }

  .deal-leg-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .deal-leg-money {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.72rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .deal-leg-empty {
    color: var(--hs-dim, #8b95a7);
    font-size: 0.74rem;
    font-style: italic;
  }

  .deal-chip-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .deal-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.2rem 0.5rem;
    border: 1px solid rgb(243 241 235 / 0.18);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.08);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    font-size: 0.72rem;
    font-weight: 600;
    cursor: pointer;
  }

  .deal-chip:hover {
    border-color: rgb(239 77 77 / 0.65);
    background: rgb(239 77 77 / 0.16);
  }

  .deal-chip-receive {
    border-color: rgb(255 218 70 / 0.42);
    background: rgb(255 218 70 / 0.14);
    color: #ffec9e;
  }

  .deal-chip-pick {
    border-style: dashed;
    border-color: rgb(255 218 70 / 0.45);
    color: #ffec9e;
  }

  .deal-chip-third {
    border-color: rgb(120 192 240 / 0.45);
    background: rgb(120 192 240 / 0.14);
    color: #bfe3fb;
  }

  .deal-tray-center {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    color: var(--trade-gold, #ffda46);
  }

  @media (min-width: 820px) {
    .deal-tray-center {
      flex-direction: column;
    }
  }

  .deal-tray-delta {
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.68rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    background: rgb(243 241 235 / 0.08);
    color: var(--hs-muted, #a8b0be);
    white-space: nowrap;
  }

  .deal-tray-delta[data-tone='in'] {
    background: rgb(239 77 77 / 0.16);
    color: #fca5a5;
  }

  .deal-tray-delta[data-tone='out'] {
    background: rgb(46 201 113 / 0.16);
    color: #86efac;
  }

  .deal-tray-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem 1rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
  }

  .deal-tray-verdict {
    display: flex;
    flex: 1 1 16rem;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
    color: var(--hs-muted, #a8b0be);
  }

  .deal-tray[data-tone='approved'] .deal-tray-verdict {
    color: #86efac;
  }

  .deal-tray[data-tone='illegal'] .deal-tray-verdict,
  .deal-tray[data-tone='declined'] .deal-tray-verdict,
  .deal-tray[data-tone='error'] .deal-tray-verdict {
    color: #fca5a5;
  }

  .deal-tray-verdict strong {
    display: block;
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.82rem;
    line-height: 1.2;
  }

  .deal-tray-verdict span {
    display: block;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.3;
  }

  .deal-tray-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  /* Quick assets row */
  .quick-assets {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
  }

  .quick-assets-row {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
    /* Every row takes the tallest card's height so all rows match, not just
       the cards sharing a row. */
    grid-auto-rows: 1fr;
    gap: 0.55rem;
  }

  .quick-asset-card {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    /* Grid items default to min-content sizing; without this a wide badge can
       stretch its card past the track and break the even columns. */
    min-width: 0;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.1));
    border-radius: 0.42rem;
    background: linear-gradient(180deg, rgb(18 22 30 / 0.88), rgb(10 13 18 / 0.84));
  }

  .quick-asset-top {
    display: flex;
    flex: none;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }

  .quick-asset-face {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.35rem;
    height: 2.35rem;
    overflow: hidden;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: #141922;
  }

  .quick-asset-top strong {
    display: block;
    overflow: hidden;
    font-size: 0.82rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .quick-asset-meta {
    display: block;
    overflow: hidden;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Fixed-height footer pinned to the card bottom: the badge slot keeps its
     height when empty, so cards with a tag and cards without line up. */
  .quick-asset-foot {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex: none;
    height: 1.8rem;
    margin-top: auto;
  }

  .quick-asset-badge-slot {
    display: flex;
    align-items: center;
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
  }

  /* Slightly smaller than the shared badge so the longest tags (e.g.
     "Franchise core") fit beside the buttons instead of squeezing them. */
  .quick-asset-badge-slot :global(.ui-badge.quick-asset-badge) {
    max-width: 100%;
    overflow: hidden;
    padding: 0.2rem 0.5rem;
    font-size: 0.58rem;
    letter-spacing: 0.05em;
    text-overflow: ellipsis;
  }

  .quick-asset-btns {
    display: flex;
    flex: none;
    gap: 0.3rem;
    height: 100%;
  }

  /* Both buttons share one fixed width and never wrap: "+ Deal" previously
     broke onto two lines whenever a badge took the left side of the footer. */
  .quick-mini-btn {
    display: inline-flex;
    flex: 0 0 2.8rem;
    align-items: center;
    justify-content: center;
    height: 100%;
    padding: 0.2rem 0.3rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.16));
    border-radius: 0.28rem;
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    font-size: 0.68rem;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
  }

  .quick-mini-btn:hover:not(:disabled),
  .quick-mini-btn:focus-visible:not(:disabled) {
    border-color: var(--trade-gold, #ffda46);
    color: #ffec9e;
  }

  .quick-mini-btn:focus-visible {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 1px;
  }

  .quick-mini-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  /* Partner bar */
  .partner-bar-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.6rem;
    align-items: start;
  }

  @media (min-width: 820px) {
    .partner-bar-grid {
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
    }
  }

  .partner-bar-side {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .trade-section-title {
    margin: 0.1rem 0 0;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.5rem, 2.4vw, 1.95rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .trade-section-title-sm {
    font-size: clamp(1.25rem, 2vw, 1.55rem);
  }

  .trade-section-copy {
    max-width: 62ch;
    margin: 0.35rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.84rem;
    line-height: 1.45;
  }

  .trade-results-anchor {
    scroll-margin-top: 1rem;
  }

  .trade-shop-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem 1rem;
    min-width: 0;
  }

  .trade-shop-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .trade-shop-summary span {
    display: inline-flex;
    align-items: baseline;
    gap: 0.32rem;
    padding: 0.36rem 0.65rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.32rem;
    background: rgb(10 13 18 / 0.5);
    color: var(--hs-muted, #a8b0be);
    font-size: 0.76rem;
    font-weight: 600;
  }

  .trade-shop-summary strong {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.1rem;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
  }

  .trade-results-note {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.76rem;
    line-height: 1.35;
  }

  .trade-offer-grid {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
    align-items: start;
  }

  @media (min-width: 1280px) {
    .trade-offer-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .trade-counter {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    padding: 0.85rem 0.95rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    border-left: 3px solid var(--trade-gold);
    border-radius: 0.4rem;
    background: linear-gradient(180deg, rgb(14 17 23 / 0.78), rgb(9 11 15 / 0.65));
  }

  .trade-counter-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
    min-width: 0;
  }

  .trade-counter-title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .trade-counter-net {
    padding: 0.16rem 0.45rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    border-radius: 0.22rem;
    background: rgb(8 11 15 / 0.5);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
  }

  .trade-counter-net[data-tone='good'] {
    border-color: color-mix(in oklab, var(--hs-good) 36%, transparent);
    color: #8ee6b2;
  }

  .trade-counter-net[data-tone='bad'] {
    border-color: color-mix(in oklab, var(--hs-bad) 36%, transparent);
    color: #fca5a5;
  }

  .trade-counter-summary {
    display: block;
    font-size: 0.92rem;
    font-weight: 700;
    line-height: 1.35;
  }

  .trade-rumor-row {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }

  @media (min-width: 900px) {
    .trade-rumor-row {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1400px) {
    .trade-rumor-row {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .trade-rumor-card {
    --rumor-primary: var(--trade-gold, #ffda46);
    --rumor-secondary: var(--hs-rim-2, #ef3b24);
    display: grid;
    align-content: start;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.85rem 0.95rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    border-left: 3px solid var(--rumor-primary);
    border-radius: 0.42rem;
    background:
      radial-gradient(
        110% 90% at 0% 0%,
        color-mix(in oklab, var(--rumor-primary) 20%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(180deg, rgb(16 20 27 / 0.92), rgb(9 12 16 / 0.88));
  }

  .trade-rumor-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .trade-rumor-abbr {
    display: grid;
    place-items: center;
    min-width: 2.1rem;
    padding: 0.18rem 0.4rem;
    border-radius: 0.25rem;
    background: var(--rumor-primary);
    color: #090b0f;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 0.76rem;
    font-weight: 800;
    letter-spacing: 0.05em;
  }

  .trade-rumor-heat {
    margin-left: auto;
    color: #ffec9e;
    font-size: 0.74rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .trade-rumor-title {
    font-size: 0.96rem;
    font-weight: 800;
    line-height: 1.25;
  }

  .trade-rumor-detail {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .trade-rumor-foot {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.35rem 0.6rem;
    font-size: 0.74rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .trade-rumor-teams {
    color: var(--hs-ink, #f3f1eb);
    letter-spacing: 0.03em;
  }

  .trade-rumor-when {
    color: var(--hs-muted, #a8b0be);
  }
</style>

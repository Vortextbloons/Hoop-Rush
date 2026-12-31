<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type {
    FranchiseId,
    HotSeatIncomingTradeOffer,
    HotSeatPlayer,
    HotSeatState,
    HotSeatTradeCounter,
    HotSeatTeamTradeEvaluationView,
    HotSeatTradeEvaluationView,
    HotSeatTradeShopTarget,
    PlayerId,
    TradeOffer,
    TradeProposal,
  } from '@hoop-rush/data-contracts';
  import {
    ArrowRight,
    CheckCircle2,
    CircleAlert,
    Flame,
    Lock,
    RefreshCw,
    Scale,
    SlidersHorizontal,
    Sparkles,
    Users,
    XCircle,
  } from '@lucide/svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatTradeAssetPicker from './HotSeatTradeAssetPicker.svelte';
  import HotSeatTradeBoard from './HotSeatTradeBoard.svelte';
  import HotSeatTradePartnerPicker from './HotSeatTradePartnerPicker.svelte';
  import HotSeatShopOffersDialog from './HotSeatShopOffersDialog.svelte';
  import HotSeatIncomingOffersDialog from './HotSeatIncomingOffersDialog.svelte';
  import HotSeatTradeConfirmDialog from './HotSeatTradeConfirmDialog.svelte';
  import HotSeatTradeCountersDialog from './HotSeatTradeCountersDialog.svelte';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import { buildHotSeatTradeRoomModel } from './hot-seat-trade-room-model.js';
  import {
    assetShortLabel,
    capTierLabel,
    capTierTone,
    formatMoneyForScenario,
    teamColorsOf,
    teamIdentityOf,
  } from './hot-seat-presentation.js';
  import { ownerAbbrOf } from './hot-seat-presentation-teams.ts';
  import {
    toggleTradePieceId,
    tradeBlockTagLabel,
    tradeProposalLines,
    type HotSeatTradeRoomView,
    type TradeBlockerView,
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
  const pendingTradeViewRequest = takeTradeViewRequest();
  let internalView = $state<HotSeatTradeRoomView>(viewProp ?? 'builder');
  const view = $derived(viewProp ?? internalView);
  let incomingDialogOpen = $state(pendingTradeViewRequest);

  function setView(next: HotSeatTradeRoomView): void {
    internalView = next;
    onViewChange?.(next);
  }

  $effect(() => {
    void controller.tradeViewRequest;
    if (takeTradeViewRequest()) incomingDialogOpen = true;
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

  // Shop state
  let shopKind = $state<'player' | 'draft-asset'>('player');
  let shopTargetId = $state('');
  let shopOffers = $state.raw<readonly TradeOffer[] | null>(null);
  let shopOffersRevision = $state(-1);
  let shopBusy = $state(false);
  let shopError = $state<string | null>(null);
  let shoppedLabel = $state('');
  let shopDialogOpen = $state(false);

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
  let countersKey = $state('');
  let countersDialogOpen = $state(false);
  let partnerPickerOpen = $state(false);
  let thirdPickerOpen = $state(false);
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
    readonly partnerEvaluation?: HotSeatTeamTradeEvaluationView | null;
    readonly blockers?: readonly TradeBlockerView[];
    readonly canExecute?: boolean;
    readonly canAskCounters?: boolean;
  } | null>(null);

  const {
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
    evalBlockers,
  } = $derived(
    buildHotSeatTradeRoomModel({
      run,
      capSummary: controller.capSummary,
      tradeBlock: controller.tradeBlock,
      queryLoading: controller.queryLoading,
      queryErrors: controller.queryErrors,
      busy: controller.busy,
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
    }),
  );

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

  function abbrOf(id: string): string {
    return ownerAbbrOf(id, teamById.get(id as FranchiseId));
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
    shopKind = 'player';
    shopTargetId = playerId;
    resetShopResults();
    if (!deadline.open) {
      setView('shop');
      return;
    }
    openShopDialog({ kind: 'player', playerId: playerId as PlayerId });
  }

  function openShopDialog(target: HotSeatTradeShopTarget): void {
    if (!deadline.open) return;
    shopDialogOpen = true;
    void runShopForTarget(target);
  }

  function openPulseAction(): void {
    if (marketPulse === null) return;
    if (marketPulse.kind === 'live-offer') {
      incomingDialogOpen = true;
    } else if (marketPulse.kind === 'rumor') {
      if (marketPulse.involvesUser && marketPulse.rumor.proposal !== null) {
        loadProposalIntoBuilder(marketPulse.rumor.proposal);
      } else {
        const rumorTeamId =
          marketPulse.rumor.teamId !== run.userTeamId
            ? marketPulse.rumor.teamId
            : marketPulse.rumor.partnerTeamId;
        if (rumorTeamId !== null && rumorTeamId !== run.userTeamId) {
          partnerId = rumorTeamId;
          onPartnerChange?.(rumorTeamId);
        }
        setView('builder');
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
    countersKey = '';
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
    shopDialogOpen = false;
    incomingDialogOpen = false;
    countersDialogOpen = false;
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

  async function runShop(): Promise<void> {
    if (!deadline.open || effectiveShopTargetId === '') return;
    const target: HotSeatTradeShopTarget =
      shopKind === 'player'
        ? { kind: 'player', playerId: effectiveShopTargetId as PlayerId }
        : { kind: 'draft-asset', assetId: effectiveShopTargetId };
    openShopDialog(target);
  }

  function handlePendingShopTarget(): void {
    const target = controller.consumePendingShopTarget();
    if (target === null) return;
    setView('shop');
    shopKind = target.kind;
    shopTargetId = target.kind === 'player' ? target.playerId : target.assetId;
    resetShopResults();
    if (deadline.open) openShopDialog(target);
  }

  onMount(handlePendingShopTarget);

  $effect(() => {
    void controller.shopTargetRequest;
    handlePendingShopTarget();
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
    countersKey = '';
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
      if (result !== null) {
        counters = result;
        countersKey = fp;
      }
    } catch (cause) {
      if (token !== countersRequestToken) return;
      countersError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (token === countersRequestToken) {
        countersBusy = false;
      }
    }
  }

  function openCountersDialog(): void {
    countersDialogOpen = true;
    if (countersKey !== proposalFingerprint) void runCounters();
  }

  function openCountersFromConfirm(): void {
    pendingProposal = null;
    openCountersDialog();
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

  function openBuilderDeal(): void {
    if (activeProposal === null || partnerTeam === null || !hasAnySelection) return;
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
      partnerEvaluation: currentEval?.partner ?? null,
      blockers: evalBlockers,
      canExecute: verdict.canExecute,
      canAskCounters: deadline.open && hasCompleteSides,
      confirmLabel: 'Execute trade',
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

  type IncomingOfferActionView = {
    readonly source: 'live' | 'market';
    readonly liveOffer: HotSeatIncomingTradeOffer | null;
    readonly marketOffer: TradeOffer | null;
  };

  function acceptIncomingOffer(view: IncomingOfferActionView): void {
    if (view.liveOffer !== null) {
      requestRespondOffer(view.liveOffer, 'accept');
    } else if (view.marketOffer !== null) {
      requestExecuteOffer(view.marketOffer);
    }
  }

  function declineIncomingOffer(view: IncomingOfferActionView): void {
    if (view.liveOffer !== null) requestRespondOffer(view.liveOffer, 'decline');
  }

  function editIncomingOffer(view: IncomingOfferActionView): void {
    if (view.liveOffer !== null) {
      loadProposalIntoBuilder(view.liveOffer.proposal, view.liveOffer.offerId);
    } else if (view.marketOffer !== null) {
      loadProposalIntoBuilder(view.marketOffer.proposal);
    }
  }

  async function confirmExecute(): Promise<void> {
    const pending = pendingProposal;
    if (pending === null || pending.canExecute === false) return;
    pendingProposal = null;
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
      shopDialogOpen = false;
      if (pending.action !== 'decline') incomingDialogOpen = false;
    }
  }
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
          <Button
            size="sm"
            tone="ghost"
            aria-label="Offer rules and game settings"
            title="Offer rules and game settings"
            onclick={() => controller.setSettingsOpen(true)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            Offer rules
          </Button>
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
        <StatGrid columns={4} mobile={2} gap="sm" class="warroom-metrics">
          <StatTile
            label="Payroll"
            value={formatMoneyForScenario(currentPayrollSim, scenarioId)}
            size="sm"
          />
          <StatTile
            label={capSpaceOrApronLabel.label}
            value={capSpaceOrApronLabel.value}
            size="sm"
          />
          <StatTile
            label="Draft picks"
            value={`${firstRoundCount} 1st · ${secondRoundCount} 2nd`}
            size="sm"
          />
          <StatTile
            label="Market"
            value={`${incomingOfferCount} offers · ${openRumors.length} buzz`}
            size="sm"
          />
        </StatGrid>

        {#if marketPulse !== null}
          {@const pulseTeam = marketPulse.team}
          {@const pulseColors =
            pulseTeam !== null ? teamColorsOf(pulseTeam.teamId) : userTeamColors}
          <Button
            variant="surface"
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
                <Flame size={26} />
              {/if}
            </span>
            <span class="warroom-pulse-copy">
              <span class="warroom-pulse-kicker hs-type-micro font-bold uppercase"
                >{marketPulse.kicker}</span
              >
              <strong>{marketPulse.headline}</strong>
              <span class="warroom-pulse-detail hs-type-label truncate">{marketPulse.detail}</span>
            </span>
            <span class="warroom-pulse-cta flex-none hs-type-label font-bold whitespace-nowrap"
              >{marketPulse.cta} →</span
            >
          </Button>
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

  {#if incomingOfferTotal > 0 || view === 'builder'}
    <section class="trade-toolbar" aria-label="Trade desk tools">
      {#if incomingOfferTotal > 0}
        <div class="incoming-pill">
          <span class="incoming-offers-dot" aria-hidden="true"></span>
          <span class="incoming-pill-copy">
            <strong>
              {incomingOfferTotal} incoming offer{incomingOfferTotal === 1 ? '' : 's'}
            </strong>
            <span class="incoming-offers-note">
              {#if pendingOffers.length > 0}
                Live — expire on the slot clock.
              {:else}
                Market pitches from rival offices.
              {/if}
            </span>
          </span>
          <Button
            size="sm"
            tone="primary"
            class="incoming-pill-btn"
            aria-label={`Review ${incomingOfferTotal} incoming offer${incomingOfferTotal === 1 ? '' : 's'}`}
            onclick={() => (incomingDialogOpen = true)}
          >
            Review offers <ArrowRight size={13} aria-hidden="true" />
          </Button>
        </div>
      {/if}

      {#if view === 'builder'}
        <div class="builder-tools">
          <div class="third-team-control">
            <span class="third-team-copy">
              <strong>
                <Users size={13} aria-hidden="true" class="third-team-icon" />
                3rd team
              </strong>
              <span>
                {#if thirdEnabled && thirdTeam !== null}
                  {thirdTeam.abbreviation} joins the deal
                {:else}
                  Add a third office
                {/if}
              </span>
            </span>
            <Button
              variant="surface"
              role="switch"
              class="third-team-switch"
              aria-checked={thirdEnabled}
              aria-label={`3rd team: ${thirdEnabled ? 'on' : 'off'}`}
              title={thirdEnabled ? 'Remove the third team' : 'Add a third team'}
              onclick={toggleThirdTeam}
            >
              <span class="third-team-switch-knob" aria-hidden="true"></span>
            </Button>
          </div>
          <span class="builder-tools-divider" aria-hidden="true"></span>
          <Button
            size="sm"
            tone="secondary"
            loading={evalBusy}
            disabled={!hasCompleteSides || controller.busy}
            title={hasCompleteSides
              ? 'Re-run the legality and value check'
              : 'Pick pieces on both sides to re-check the deal'}
            onclick={() => void runEvaluate(true)}
          >
            <RefreshCw size={13} aria-hidden="true" class={evalBusy ? 'animate-spin' : undefined} />
            Re-check
          </Button>
        </div>
      {/if}
    </section>
  {/if}

  {#if staffDeclinedLog.length > 0}
    <section class="staff-declined-log hs-glass" aria-label="Offers declined by staff">
      <div class="staff-declined-head">
        <div class="min-w-0">
          <span class="hs-kicker">Staff decline log</span>
          <strong>
            {staffDeclinedLog.length} offer{staffDeclinedLog.length === 1 ? '' : 's'} filtered
            {#if offerPolicy === 'decline-all'}by decline-all policy{:else}as not filling a need{/if}
          </strong>
        </div>
        <Button size="sm" tone="ghost" onclick={() => controller.setSettingsOpen(true)}>
          Offer rules
        </Button>
      </div>
      <ul class="staff-declined-list">
        {#each staffDeclinedLog as entry (entry.offer.offerId)}
          <li>
            <div class="staff-declined-line">
              <strong>{entry.offer.partnerTeamName}</strong>
              <span>You'd get {entry.received} · send {entry.sent}</span>
            </div>
            <p>{entry.offer.resolutionNote ?? 'Declined by staff policy.'}</p>
          </li>
        {/each}
      </ul>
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
          <!-- Deal status bar — verdict and primary actions at the top of
               the builder, above the board it describes. -->
          <section
            class="deal-tray hs-glass"
            data-tone={verdict.tone}
            aria-label="Current trade package"
          >
            <div class="deal-tray-row">
              <div class="deal-tray-verdict" role="status" aria-live="polite">
                <span class="deal-tray-verdict-icon" aria-hidden="true">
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
                </span>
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
                  title={!deadline.open
                    ? 'Trade window locked'
                    : hasCompleteSides
                      ? 'Ask rival offices for counter-packages'
                      : 'Pick pieces on both sides first'}
                  onclick={openCountersDialog}
                >
                  <Sparkles size={14} aria-hidden="true" /> Ask counters
                  {#if counters !== null && countersKey === proposalFingerprint}
                    <span
                      class="counters-count inline-grid place-items-center rounded-full hs-type-micro font-extrabold tabular-nums"
                      >{counters.length}</span
                    >
                  {/if}
                </Button>
                <Button
                  size="sm"
                  tone="primary"
                  disabled={!hasAnySelection || partnerTeam === null || controller.busy}
                  loading={controller.busy}
                  title={verdict.canExecute ? undefined : 'Review blockers before executing'}
                  onclick={openBuilderDeal}
                >
                  {#if verdict.canExecute}
                    {editingOfferId !== null ? 'Send counter' : 'Execute trade'}
                  {:else}
                    Review deal
                  {/if}
                  <ArrowRight size={13} aria-hidden="true" />
                </Button>
              </div>
            </div>
          </section>

          {#if editingOfferId !== null}
            <Alert tone="warning" title="Counter in progress">
              Editing a live rival offer — executing sends your counter instead of a fresh proposal.
              {#snippet actions()}
                <Button size="sm" tone="secondary" onclick={() => (editingOfferId = null)}>
                  Cancel edit
                </Button>
              {/snippet}
            </Alert>
          {/if}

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
            onSwitchPartner={() => (partnerPickerOpen = true)}
            onSwitchThird={() => (thirdPickerOpen = true)}
          />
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
                <h3 class="trade-section-title font-extrabold uppercase">
                  Put a piece on the block
                </h3>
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

          {#if sortedShopOffers !== null && sortedShopOffers.length === 0}
            <Panel
              as="section"
              padding="md"
              class="hs-glass trade-results-panel grid min-w-0 gap-3"
              aria-label="Shop offers"
            >
              <EmptyState
                surface="none"
                title={`No takers for ${shoppedLabel}`}
                message="Rivals wouldn't meet legality and value rules for this solo piece. Try pairing it with a pick or player in the Builder."
              />
            </Panel>
          {/if}
        </div>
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

<HotSeatShopOffersDialog
  {run}
  open={shopDialogOpen}
  onOpenChange={(open) => (shopDialogOpen = open)}
  targetLabel={shoppedLabel}
  deckKey={shopDeckKey}
  busy={shopBusy}
  error={shopError}
  offers={shopOfferViews}
  acceptDisabled={!deadline.open || controller.busy}
  acceptTitle={lockReason}
  cycleLocked={pendingProposal !== null}
  onAccept={requestExecuteOffer}
  onEdit={(offer) => loadProposalIntoBuilder(offer.proposal)}
  onRetry={() => void runShop()}
/>

<HotSeatIncomingOffersDialog
  {run}
  open={incomingDialogOpen}
  onOpenChange={(open) => (incomingDialogOpen = open)}
  offers={incomingOfferViews}
  busy={blockLoading}
  error={blockError}
  acceptDisabled={!deadline.open || controller.busy}
  acceptTitle={lockReason}
  cycleLocked={pendingProposal !== null}
  onAccept={acceptIncomingOffer}
  onDecline={declineIncomingOffer}
  onEdit={editIncomingOffer}
  onRefresh={() => void controller.ensureTradeBlock(true)}
/>

<HotSeatTradePartnerPicker
  teams={partnerTeams}
  selectedTeamId={effectivePartnerId}
  seasonKey={run.seasonKey}
  {teamRecords}
  {capTierByTeamId}
  {payrollByTeamId}
  {scenarioId}
  {hotTeamIds}
  trigger="none"
  open={partnerPickerOpen}
  onOpenChange={(open) => (partnerPickerOpen = open)}
  onSelect={changePartner}
/>

<HotSeatTradePartnerPicker
  teams={thirdTeamOptions}
  selectedTeamId={effectiveThirdId}
  seasonKey={run.seasonKey}
  {teamRecords}
  {capTierByTeamId}
  {payrollByTeamId}
  {scenarioId}
  {hotTeamIds}
  trigger="none"
  open={thirdPickerOpen}
  onOpenChange={(open) => (thirdPickerOpen = open)}
  onSelect={changeThirdPartner}
  title="Third team"
  note="Cycle routing: you → partner → third team → you. Every front office must approve."
/>

<HotSeatTradeCountersDialog
  {run}
  open={countersDialogOpen}
  onOpenChange={(open) => (countersDialogOpen = open)}
  busy={countersBusy}
  error={countersError}
  counters={countersKey === proposalFingerprint ? (counters ?? []) : []}
  {playerValueById}
  {assetValueById}
  {statLineByPlayerId}
  onLoad={(counter) => loadProposalIntoBuilder(counter.proposal)}
  onRetry={() => void runCounters()}
/>

<HotSeatTradeConfirmDialog
  {run}
  open={pendingProposal !== null}
  onOpenChange={(open) => {
    if (!open) pendingProposal = null;
  }}
  title={pendingProposal
    ? `${pendingProposal.canExecute === false ? 'Review deal' : 'Confirm trade'} with ${pendingProposal.partnerName}`
    : 'Confirm trade'}
  description={pendingProposal?.summary ?? ''}
  confirmLabel={pendingProposal?.confirmLabel ?? 'Execute trade'}
  cancelLabel="Cancel"
  busy={controller.busy}
  proposal={pendingProposal?.proposal ?? null}
  partnerEvaluation={pendingProposal?.partnerEvaluation ?? null}
  blockers={pendingProposal?.blockers ?? []}
  canExecute={pendingProposal?.canExecute ?? true}
  {playerValueById}
  {assetValueById}
  {statLineByPlayerId}
  onAskCounters={pendingProposal?.canAskCounters === true ? openCountersFromConfirm : undefined}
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

  .staff-declined-log {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-radius: 0.5rem;
    background: rgb(10 13 18 / 0.72);
  }

  .staff-declined-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.75rem;
  }

  .staff-declined-head > div {
    display: grid;
    gap: 0.12rem;
  }

  .staff-declined-head strong {
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.3;
  }

  .staff-declined-list {
    display: grid;
    gap: 0.4rem;
    max-height: 14rem;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }

  .staff-declined-list li {
    display: grid;
    gap: 0.12rem;
    padding-top: 0.4rem;
    border-top: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
  }

  .staff-declined-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem 0.5rem;
  }

  .staff-declined-line strong {
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.75rem;
    font-weight: 700;
  }

  .staff-declined-line span {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.7rem;
    line-height: 1.35;
  }

  .staff-declined-list p {
    margin: 0;
    color: color-mix(in oklab, var(--hs-muted, #a8b0be) 88%, #ffffff);
    font-size: 0.7rem;
    line-height: 1.4;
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

  :global(.warroom-pulse-card) {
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

  :global(.warroom-pulse-card:hover) {
    border-color: var(--trade-gold, #ffda46);
    transform: translateY(-1px);
  }

  .warroom-pulse-media {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.8rem;
    height: 2.8rem;
    color: var(--trade-gold, #ffda46);
  }

  .warroom-pulse-media :global(.team-logo) {
    width: 100%;
    height: 100%;
  }

  .warroom-pulse-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.08rem;
    min-width: 0;
  }

  .warroom-pulse-kicker {
    color: color-mix(in oklab, var(--pulse-primary, var(--hs-rim)) 70%, #f3f1eb);
    letter-spacing: 0.06em;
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
    color: var(--hs-muted, #a8b0be);
  }

  .warroom-pulse-cta {
    color: var(--trade-gold, #ffda46);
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

  /* Deal status bar at the top of the builder — in flow above the board
     it describes, so it scrolls away with the page instead of sticking
     to the viewport bottom and staying always visible. */
  .deal-tray {
    min-width: 0;
    padding: 0.65rem 0.8rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-left: 3px solid color-mix(in oklab, var(--trade-gold, #ffda46) 55%, var(--hs-line));
    border-radius: 0.5rem;
    background:
      radial-gradient(70% 140% at 0% 0%, rgb(255 218 70 / 0.06), transparent 60%),
      linear-gradient(180deg, rgb(18 22 30 / 0.92), rgb(10 13 18 / 0.92));
  }

  .deal-tray[data-tone='approved'] {
    border-color: rgb(46 201 113 / 0.45);
    border-left-color: rgb(46 201 113 / 0.85);
  }

  .deal-tray[data-tone='illegal'],
  .deal-tray[data-tone='declined'],
  .deal-tray[data-tone='error'] {
    border-color: rgb(239 77 77 / 0.42);
    border-left-color: rgb(239 77 77 / 0.8);
  }

  .deal-tray[data-tone='locked'] {
    border-left-color: var(--hs-line-strong, rgb(243 241 235 / 0.24));
  }

  .deal-tray-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem 1rem;
  }

  .deal-tray-verdict-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-radius: 0.45rem;
    background: rgb(243 241 235 / 0.06);
  }

  .deal-tray[data-tone='approved'] .deal-tray-verdict-icon {
    border-color: rgb(46 201 113 / 0.4);
    background: rgb(46 201 113 / 0.12);
  }

  .deal-tray[data-tone='illegal'] .deal-tray-verdict-icon,
  .deal-tray[data-tone='declined'] .deal-tray-verdict-icon,
  .deal-tray[data-tone='error'] .deal-tray-verdict-icon {
    border-color: rgb(239 77 77 / 0.38);
    background: rgb(239 77 77 / 0.12);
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

  .deal-tray-verdict > div > span {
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

  /* Trade toolbar — incoming offers and the builder tools share one
     compact row above the board, sized to their content instead of two
     full-width bars stretched edge to edge. */
  .trade-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem 0.7rem;
    min-width: 0;
  }

  .builder-tools {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    margin-left: auto;
    padding: 0.35rem 0.45rem 0.35rem 0.75rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-radius: 0.55rem;
    background: rgb(10 13 18 / 0.72);
  }

  .third-team-control {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .third-team-copy {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }

  .third-team-copy strong {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.8rem;
    line-height: 1.2;
    white-space: nowrap;
  }

  :global(.third-team-icon) {
    color: var(--hs-muted, #a8b0be);
    transition: color 140ms ease;
  }

  :global(.third-team-control:has(.third-team-switch[aria-checked='true']) .third-team-icon) {
    color: var(--trade-gold, #ffda46);
  }

  .third-team-copy > span {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.68rem;
    line-height: 1.25;
    white-space: nowrap;
  }

  /* Same switch language as the automation settings switches. */
  :global(.third-team-switch) {
    position: relative;
    flex: none;
    width: 2.6rem;
    height: 1.5rem;
    padding: 0;
    border: 1px solid var(--hs-line-strong, rgb(243 241 235 / 0.24));
    border-radius: 999px;
    background: var(--hs-surface-2, rgb(255 255 255 / 0.08));
    cursor: pointer;
    transition:
      background-color 140ms ease,
      border-color 140ms ease;
  }

  :global(.third-team-switch[aria-checked='true']) {
    border-color: color-mix(in oklab, var(--hs-select, #ffda46) 70%, transparent);
    background: color-mix(in oklab, var(--hs-select, #ffda46) 42%, #12161f);
  }

  :global(.third-team-switch:focus-visible) {
    outline: 2px solid var(--hs-select, #ffda46);
    outline-offset: 2px;
  }

  .third-team-switch-knob {
    position: absolute;
    top: 50%;
    left: 0.16rem;
    width: 1rem;
    height: 1rem;
    border-radius: 999px;
    background: var(--hs-ink, #f3f1eb);
    transform: translateY(-50%);
    transition: transform 140ms ease;
  }

  :global(.third-team-switch[aria-checked='true'] .third-team-switch-knob) {
    transform: translate(1.08rem, -50%);
    background: var(--hs-select-ink, #090b0f);
  }

  .builder-tools-divider {
    align-self: stretch;
    width: 1px;
    margin-block: 0.15rem;
    background: var(--hs-line-soft, rgb(243 241 235 / 0.08));
  }

  @media (max-width: 680px) {
    .builder-tools {
      margin-left: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.third-team-switch),
    .third-team-switch-knob,
    :global(.third-team-icon) {
      transition: none;
    }
  }

  .trade-section-title {
    margin: 0.1rem 0 0;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.5rem, 2.4vw, 1.95rem);
    letter-spacing: 0.01em;
    line-height: 0.95;
  }

  .trade-section-copy {
    max-width: 62ch;
    margin: 0.35rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.84rem;
    line-height: 1.45;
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

  .incoming-pill {
    display: inline-flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 0.55rem;
    max-width: 100%;
    min-width: 0;
    padding: 0.4rem 0.45rem 0.4rem 0.8rem;
    border: 1px solid rgb(255 218 70 / 0.35);
    border-radius: 0.55rem;
    background:
      radial-gradient(80% 140% at 0% 0%, rgb(255 218 70 / 0.12), transparent 65%),
      linear-gradient(180deg, rgb(22 27 35 / 0.9), rgb(11 14 19 / 0.84));
  }

  .incoming-pill-copy {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.15rem 0.55rem;
    min-width: 0;
  }

  :global(.incoming-pill-btn) {
    flex: none;
    white-space: nowrap;
  }

  .incoming-offers-dot {
    flex: none;
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 999px;
    background: var(--trade-gold, #ffda46);
    box-shadow: 0 0 10px -1px rgb(255 218 70 / 0.9);
    animation: hs-incoming-pulse 1.8s ease-in-out infinite;
  }

  @keyframes hs-incoming-pulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.45;
    }
  }

  .incoming-pill-copy strong {
    font-size: 0.88rem;
    line-height: 1.25;
    white-space: nowrap;
  }

  .incoming-offers-note {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.78rem;
    line-height: 1.25;
    white-space: nowrap;
  }

  @media (max-width: 680px) {
    .incoming-offers-note {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .incoming-offers-dot {
      animation: none;
    }
  }

  .counters-count {
    min-width: 1.15rem;
    height: 1.15rem;
    padding: 0 0.3rem;
    background: var(--trade-gold, #ffda46);
    color: var(--trade-gold-ink, #090b0f);
  }
</style>

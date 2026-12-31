<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type {
    FranchiseId,
    UniverseIncomingTradeOffer,
    UniversePlayer,
    UniverseState,
    UniverseTradeCounter,
    UniverseTeamTradeEvaluationView,
    UniverseTradeEvaluationView,
    UniverseTradeShopTarget,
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
  import FranchiseUniverseTradeAssetPicker from './FranchiseUniverseTradeAssetPicker.svelte';
  import FranchiseUniverseTradeBoard from './FranchiseUniverseTradeBoard.svelte';
  import FranchiseUniverseTradePartnerPicker from './FranchiseUniverseTradePartnerPicker.svelte';
  import FranchiseUniverseTradeConfirmDialog from './FranchiseUniverseTradeConfirmDialog.svelte';
  import FranchiseUniverseTradeCountersDialog from './FranchiseUniverseTradeCountersDialog.svelte';
  import FranchiseUniversePlayerProfileDialog from './FranchiseUniversePlayerProfileDialog.svelte';
  import { useUniverseController } from './universe-context.js';
  import { buildUniverseTradeRoomModel } from './universe-trade-room-model.js';
  import {
    assetShortLabel,
    capTierLabel,
    capTierTone,
    formatMoneyForScenario,
    teamColorsOf,
    teamIdentityOf,
  } from './universe-presentation.js';
  import { ownerAbbrOf } from './universe-presentation-teams.ts';
  import { rivalIntelByTeamId } from './universe-rival-intel.ts';
  import { toggleTradePieceId, tradeBlockTagLabel, type UniverseTradeRoomView, type TradeBlockerView } from './universe-trade.js';
  import { confirmPendingTrade, type PendingTradeConfirmation } from './universe-trade-confirm.js';

  let {
    run,
    view: viewProp = null,
    showHeader = true,
    onViewChange = null,
    onPartnerChange = null,
  }: {
    run: UniverseState;
    view?: UniverseTradeRoomView | null;
    showHeader?: boolean;
    onViewChange?: ((view: UniverseTradeRoomView) => void) | null;
    onPartnerChange?: ((teamId: string) => void) | null;
  } = $props();

  const controller = useUniverseController();

  let internalView = $state<UniverseTradeRoomView>(viewProp ?? 'builder');
  const view = $derived(viewProp ?? internalView);

  function setView(next: UniverseTradeRoomView): void {
    internalView = next;
    onViewChange?.(next);
  }

  // "Edit in builder" from a hub-level offer popup: the one trade action
  // that navigates here, loading the accepted-for-editing proposal.
  function handlePendingTradeProposal(): void {
    if (typeof controller.consumePendingTradeProposal !== 'function') return;
    const pending = controller.consumePendingTradeProposal();
    if (pending !== null) loadProposalIntoBuilder(pending.proposal, pending.offerId);
  }

  onMount(handlePendingTradeProposal);

  $effect(() => {
    void controller.tradeProposalRequest;
    handlePendingTradeProposal();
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

  // Shop picker state (offers/busy/error live on the controller so the
  // hub-level popups and this tab share one fetch).
  let shopKind = $state<'player' | 'draft-asset'>('player');
  let shopTargetId = $state('');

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
  let evaluation = $state.raw<UniverseTradeEvaluationView | null>(null);
  let evalKey = $state('');
  let evalBusy = $state(false);
  let evalError = $state<string | null>(null);
  let counters = $state.raw<readonly UniverseTradeCounter[] | null>(null);
  let countersKey = $state('');
  let countersDialogOpen = $state(false);
  let partnerPickerOpen = $state(false);
  let thirdPickerOpen = $state(false);
  let countersBusy = $state(false);
  let countersError = $state<string | null>(null);
  let profilePlayer = $state<UniversePlayer | null>(null);

  let pendingProposal = $state<
    | (PendingTradeConfirmation & {
        readonly proposal: TradeProposal;
        readonly partnerEvaluation?: UniverseTeamTradeEvaluationView | null;
        readonly blockers?: readonly TradeBlockerView[];
        readonly canExecute?: boolean;
        readonly canAskCounters?: boolean;
      })
    | null
  >(null);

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
    incomingOfferTotal,
    shopDisabledReason,
    verdict,
    deadlinePct,
    evalBlockers,
  } = $derived(
    buildUniverseTradeRoomModel({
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
      shopOffers: controller.shopOffers,
      shopOffersRevision: controller.shopOffersRevision,
      shoppedLabel: controller.shoppedLabel,
      evaluation,
      evalKey,
      evalBusy,
      evalError,
    }),
  );

  const rivalIntelMap = $derived(rivalIntelByTeamId(run));
  const partnerIntel = $derived(rivalIntelMap.get(effectivePartnerId) ?? null);

  let evalTimer: ReturnType<typeof setTimeout> | null = null;
  let evalRequestToken = 0;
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

  function openShopDialog(target: UniverseTradeShopTarget): void {
    void controller.openShopOffersFor(target);
  }

  function openPulseAction(): void {
    if (marketPulse === null) return;
    if (marketPulse.kind === 'live-offer') {
      controller.openIncomingOffers();
    } else if (marketPulse.kind === 'rumor') {
      if (marketPulse.involvesUser && marketPulse.rumor.proposal !== null) {
        loadProposalIntoBuilder(marketPulse.rumor.proposal);
      } else {
        const rumorTeamId = marketPulse.rumor.teamId !== run.userTeamId ? marketPulse.rumor.teamId : marketPulse.rumor.partnerTeamId;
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

  function loadProposalIntoBuilder(proposal: TradeProposal, sourceOfferId: string | null = null): void {
    const userSide = proposal.sides.find((side) => side.teamId === run.userTeamId);
    const otherSides = proposal.sides.filter((side) => side.teamId !== run.userTeamId);
    const otherSide = otherSides[0];
    const thirdSide = otherSides[1];
    if (userSide === undefined || otherSide === undefined) return;
    controller.setShopDialogOpen(false);
    controller.setIncomingOffersOpen(false);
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
    controller.resetShopResults();
  }

  async function runShop(): Promise<void> {
    if (!deadline.open || effectiveShopTargetId === '') return;
    const target: UniverseTradeShopTarget =
      shopKind === 'player'
        ? { kind: 'player', playerId: effectiveShopTargetId as PlayerId }
        : { kind: 'draft-asset', assetId: effectiveShopTargetId };
    openShopDialog(target);
  }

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

  function openBuilderDeal(): void {
    if (activeProposal === null || partnerTeam === null || !hasAnySelection) return;
    const legSummaries = activeProposal.sides.map((side) => {
      const items = [...side.playerIds.map(nameOfPlayer), ...side.assetIds.map(labelOfAsset)];
      return `${abbrOf(side.teamId)} sends: ${items.join(', ') || 'nothing'}`;
    });
    const partnerName = thirdTeam !== null ? `${partnerTeam.abbreviation} + ${thirdTeam.abbreviation}` : partnerTeam.displayName;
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
      ...(editing ? { confirmLabel: 'Send counter', offerId: editingOfferId ?? undefined, action: 'edit' as const } : {}),
    };
  }

  async function confirmExecute(): Promise<void> {
    const pending = pendingProposal;
    if (pending === null || pending.canExecute === false) return;
    pendingProposal = null;
    if (await confirmPendingTrade(controller, pending)) clearBuilder();
  }
</script>

<div class="hs-trade-room hs-grid-safe grid w-full min-w-0 gap-4">
  {#if showHeader}
    <section class="warroom-head hs-glass hs-glass-rim grid min-w-0 gap-4" aria-label="Trade war room overview">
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
          <StatTile label="Payroll" value={formatMoneyForScenario(currentPayrollSim, scenarioId)} size="sm" />
          <StatTile label={capSpaceOrApronLabel.label} value={capSpaceOrApronLabel.value} size="sm" />
          <StatTile label="Draft picks" value={`${firstRoundCount} 1st · ${secondRoundCount} 2nd`} size="sm" />
          <StatTile label="Market" value={`${incomingOfferCount} offers · ${openRumors.length} buzz`} size="sm" />
        </StatGrid>

        {#if marketPulse !== null}
          {@const pulseTeam = marketPulse.team}
          {@const pulseColors = pulseTeam !== null ? teamColorsOf(pulseTeam.teamId) : userTeamColors}
          <Button variant="surface" class="warroom-pulse-card" style={`--pulse-primary:${pulseColors.primary};`} onclick={openPulseAction}>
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
              <span class="warroom-pulse-kicker hs-type-micro font-bold uppercase">{marketPulse.kicker}</span>
              <strong>{marketPulse.headline}</strong>
              <span class="warroom-pulse-detail hs-type-label truncate">{marketPulse.detail}</span>
            </span>
            <span class="warroom-pulse-cta flex-none hs-type-label font-bold whitespace-nowrap">{marketPulse.cta} →</span>
          </Button>
        {/if}
      </div>

      <div class="warroom-tabs">
        <div class="warroom-tabs-scroll">
          <Tabs
            label="Trade war room views"
            value={view}
            options={tabOptions}
            onchange={(next) => setView(next)}
            variant="underline"
            idPrefix="hs-trade-inline"
          />
        </div>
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
              title={hasCompleteSides ? 'Re-run the legality and value check' : 'Pick pieces on both sides to re-check the deal'}
              onclick={() => void runEvaluate(true)}
            >
              <RefreshCw size={13} aria-hidden="true" class={evalBusy ? 'animate-spin' : undefined} />
              Re-check
            </Button>
          </div>
        {/if}
      </div>
    </section>
  {/if}

  {#if incomingOfferTotal > 0}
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
            onclick={() => controller.openIncomingOffers()}
          >
            Review offers <ArrowRight size={13} aria-hidden="true" />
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
        <Button size="sm" tone="ghost" onclick={() => controller.setSettingsOpen(true)}>Offer rules</Button>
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
        The trade deadline passed at slot {run.header.tradeDeadlineSlot}. Trades reopen during the offseason — you can still inspect rosters
        and plan future moves.
      {:else}
        Trades are locked during this phase. You can still browse rosters and mock up packages for when the window opens.
      {/if}
    </Alert>
  {/if}

  {#key view}
    <div class="hs-enter min-w-0">
      {#if view === 'builder'}
        <div class="hs-grid-safe trade-builder-wrap flex min-w-0 flex-col gap-4">
          <!-- Deal status bar — verdict and primary actions at the top of
               the builder, above the board it describes. -->
          <section class="deal-tray hs-glass" data-tone={verdict.tone} aria-label="Current trade package">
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
                    <span class="counters-count inline-grid place-items-center rounded-full hs-type-micro font-extrabold tabular-nums"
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
                <Button size="sm" tone="secondary" onclick={() => (editingOfferId = null)}>Cancel edit</Button>
              {/snippet}
            </Alert>
          {/if}

          {#if partnerTeam !== null && partnerIntel !== null}
            <aside class="trade-intel-band" aria-label={`Front-office briefing for ${partnerTeam.displayName}`}>
              <p class="trade-intel-head">
                <span>{partnerTeam.abbreviation} — {partnerIntel.headline}</span>
                {#if partnerIntel.urgency !== 'neutral'}
                  <span class="trade-intel-chip" data-urgency={partnerIntel.urgency}>
                    {partnerIntel.urgency === 'seller' ? 'Likely listening' : 'Likely buying'}
                  </span>
                {/if}
              </p>
              {#if partnerIntel.lines.length > 0}
                <p class="trade-intel-lines">{partnerIntel.lines.join(' ')}</p>
              {/if}
            </aside>
          {/if}

          <FranchiseUniverseTradeBoard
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

          <!-- Phone deal bar: the board stacks ~800px per team column, so
               the tray's actions (hidden on phones below) mirror here as
               a sticky bottom bar that follows the thumb. The tray above
               keeps the full verdict detail. -->
          <div class="deal-tray deal-bar-mobile" data-tone={verdict.tone} role="region" aria-label="Current trade package actions">
            <div class="deal-tray-verdict deal-bar-mobile-verdict">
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
              <strong>{verdict.label}</strong>
            </div>
            <div class="deal-bar-mobile-actions">
              {#if hasAnySelection}
                <Button size="sm" tone="ghost" onclick={clearBuilder}>Clear</Button>
              {/if}
              <Button
                size="sm"
                tone="secondary"
                loading={countersBusy}
                disabled={!hasCompleteSides || !deadline.open || controller.busy}
                onclick={openCountersDialog}
              >
                <Sparkles size={14} aria-hidden="true" /> Ask counters
                {#if counters !== null && countersKey === proposalFingerprint}
                  <span class="counters-count inline-grid place-items-center rounded-full hs-type-micro font-extrabold tabular-nums"
                    >{counters.length}</span
                  >
                {/if}
              </Button>
              <Button
                size="sm"
                tone="primary"
                disabled={!hasAnySelection || partnerTeam === null || controller.busy}
                loading={controller.busy}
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
        </div>
      {:else if view === 'shop'}
        <div class="hs-grid-safe grid min-w-0 gap-4">
          <Panel as="section" padding="md" class="hs-glass hs-glass-rim trade-shop-panel grid min-w-0 gap-4">
            <div class="trade-shop-head">
              <div class="min-w-0">
                <p class="hs-kicker">Shop the market</p>
                <h3 class="trade-section-title font-extrabold uppercase">Put a piece on the block</h3>
                <p class="trade-section-copy">Pick one player or draft asset and let rival front offices build their best legal offers.</p>
              </div>
              <div class="trade-shop-summary" aria-label="Shop pool summary">
                <span><strong>{userRoster.length}</strong> players</span>
                <span><strong>{userAssets.length}</strong> picks</span>
                <span>
                  <strong>{formatMoneyForScenario(currentPayrollSim, scenarioId)}</strong> payroll
                </span>
              </div>
            </div>

            <FranchiseUniverseTradeAssetPicker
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
              busy={controller.shopBusy}
              disabled={!deadline.open || controller.busy || effectiveShopTargetId === ''}
              disabledReason={shopDisabledReason}
              onChangeKind={changeShopKind}
              onSelectPlayer={selectShopTarget}
              onSelectAsset={selectShopTarget}
              onShop={() => void runShop()}
            />
          </Panel>

          {#if sortedShopOffers !== null && sortedShopOffers.length === 0}
            <Panel as="section" padding="md" class="hs-glass trade-results-panel grid min-w-0 gap-3" aria-label="Shop offers">
              <EmptyState
                surface="none"
                title={`No takers for ${controller.shoppedLabel}`}
                message="Rivals wouldn't meet legality and value rules for this solo piece. Try pairing it with a pick or player in the Builder."
              />
            </Panel>
          {/if}
        </div>
      {/if}
    </div>
  {/key}
</div>

<FranchiseUniversePlayerProfileDialog {run} player={profilePlayer} zLayer="top" onClose={() => (profilePlayer = null)} />

<!-- Shop/incoming offer decks live at hub level (FranchiseUniverseTradePopups) so
     they open in place from anywhere; only "edit in builder" lands here. -->

<FranchiseUniverseTradePartnerPicker
  teams={partnerTeams}
  selectedTeamId={effectivePartnerId}
  seasonKey={run.seasonKey}
  {teamRecords}
  {capTierByTeamId}
  {payrollByTeamId}
  {scenarioId}
  {hotTeamIds}
  intelByTeamId={rivalIntelMap}
  trigger="none"
  open={partnerPickerOpen}
  onOpenChange={(open) => (partnerPickerOpen = open)}
  onSelect={changePartner}
/>

<FranchiseUniverseTradePartnerPicker
  teams={thirdTeamOptions}
  selectedTeamId={effectiveThirdId}
  seasonKey={run.seasonKey}
  {teamRecords}
  {capTierByTeamId}
  {payrollByTeamId}
  {scenarioId}
  {hotTeamIds}
  intelByTeamId={rivalIntelMap}
  trigger="none"
  open={thirdPickerOpen}
  onOpenChange={(open) => (thirdPickerOpen = open)}
  onSelect={changeThirdPartner}
  title="Third team"
  note="Cycle routing: you → partner → third team → you. Every front office must approve."
/>

<FranchiseUniverseTradeCountersDialog
  {run}
  open={countersDialogOpen}
  onOpenChange={(open) => (countersDialogOpen = open)}
  busy={countersBusy}
  error={countersError}
  counters={countersKey === proposalFingerprint ? (counters ?? []) : []}
  {statLineByPlayerId}
  onLoad={(counter) => loadProposalIntoBuilder(counter.proposal)}
  onRetry={() => void runCounters()}
/>

<FranchiseUniverseTradeConfirmDialog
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
      radial-gradient(52% 130% at 0% 0%, color-mix(in oklab, var(--hs-rim, #007ac1) 20%, transparent), transparent 70%),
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
      radial-gradient(80% 130% at 0% 0%, color-mix(in oklab, var(--pulse-primary, var(--hs-rim)) 24%, transparent), transparent 72%),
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
    display: flex;
    align-items: center;
    gap: 0.7rem;
    border-top: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    margin-inline: -1.25rem;
    padding-inline: 1.25rem;
  }
  .warroom-tabs-scroll {
    flex: 1 1 auto;
    min-width: 0;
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

  /* Phone deal bar (see markup): hidden on desktop, where the tray at
     the top of the builder is always within reach of the side-by-side
     board. */
  .deal-bar-mobile {
    display: none;
  }

  @media (max-width: 639px) {
    /* The sticky mirror bar owns the actions on phones; the tray keeps
       only the verdict + detail so the two never duplicate visibly. */
    .deal-tray-actions {
      display: none;
    }
    .trade-builder-wrap {
      padding-bottom: 5.25rem;
    }
    .deal-bar-mobile {
      display: flex;
      position: sticky;
      bottom: calc(env(safe-area-inset-bottom, 0px) + 0.5rem);
      z-index: 25;
      align-items: center;
      gap: 0.5rem;
      padding: 0.5rem 0.6rem;
      box-shadow: 0 18px 34px -18px rgb(0 0 0 / 0.85);
    }
    .deal-bar-mobile-verdict {
      flex: 1 1 auto;
      overflow: hidden;
    }
    /* Icon only on phones: the label squeezed to "B…" next to two
       buttons. The tray above announces the verdict (role=status);
       this bar is a controls mirror, tone carried by the icon color. */
    .deal-bar-mobile-verdict strong {
      display: none;
    }
    .deal-bar-mobile-verdict {
      flex: none;
    }
    .deal-bar-mobile-actions {
      display: flex;
      flex: none;
      align-items: center;
      gap: 0.4rem;
    }
    .deal-bar-mobile-actions :global(.ui-btn) {
      min-height: 2.75rem;
    }
    .deal-bar-mobile-actions :global(.ui-btn:last-child) {
      flex: 1 1 auto;
    }
  }

  /* Trade toolbar — only rendered while incoming offers exist; the
     builder tools ride the war-room tabs row instead of taking a row. */
  .trade-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem 0.7rem;
    min-width: 0;
  }

  .builder-tools {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.55rem;
    margin-left: auto;
    padding: 0.15rem 0;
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
    .warroom-tabs {
      flex-wrap: wrap;
    }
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

  .trade-intel-band {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.5rem;
    background: rgb(10 13 18 / 0.72);
  }

  .trade-intel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .trade-intel-chip {
    padding: 0.08rem 0.45rem;
    border-radius: 999px;
    font-family: var(--hs-font-ui, system-ui, sans-serif);
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    background: rgb(255 218 70 / 0.16);
    color: var(--trade-gold, #ffda46);
  }

  .trade-intel-chip[data-urgency='buyer'] {
    background: rgb(125 211 252 / 0.16);
    color: #7dd3fc;
  }

  .trade-intel-lines {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.76rem;
    line-height: 1.45;
  }
</style>

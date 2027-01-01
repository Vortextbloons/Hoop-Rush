<script lang="ts">
  import { appearanceWithTeamJersey } from './universe-presentation.js';
  import { onDestroy, onMount } from 'svelte';
  import './styles/trade-room.css';
  import type {
    FranchiseId,
    UniversePlayer,
    UniverseState,
    UniverseTradeCounter,
    UniverseTeamTradeEvaluationView,
    UniverseTradeEvaluationView,
    UniverseTradeShopTarget,
    PlayerId,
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
    Search,
    SlidersHorizontal,
    Sparkles,
    Undo2,
    Users,
    XCircle,
  } from '@lucide/svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { trackStickyControlHeight } from '#lib/actions/bottom-chrome.js';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import TogglePill from '#lib/components/ui/TogglePill.svelte';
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
  import { toggleTradePieceId, type UniverseTradeRoomView } from './universe-trade-pieces.ts';
  import { type TradeBlockerView } from './universe-trade-verdict.ts';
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
  // hub-level popups and this tab share one fetch). The shop package
  // accumulates picks across the Players/Picks tabs into one bundle.
  let shopKind = $state<'player' | 'draft-asset'>('player');
  let shopPlayerIds = $state<string[]>([]);
  let shopAssetIds = $state<string[]>([]);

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
    marketWindow,
    direction,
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
    effectiveShopPlayerIds,
    effectiveShopAssetIds,
    currentPayrollSim,
    capSpaceOrApronLabel,
    partnerPayrollSim,
    thirdPayrollSim,
    userSalaryImpact,
    partnerSalaryImpact,
    thirdSalaryImpact,
    hasAnySelection,
    hasCompleteSides,
    activeProposal,
    proposalFingerprint,
    currentEval,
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
      shopPlayerIds,
      shopAssetIds,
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

  function openShopDialog(target: UniverseTradeShopTarget): void {
    void controller.openShopOffersFor(target);
  }

  /**
   * One piece keeps the classic single-piece shop; several pieces shop as
   * one exact package so the Trade Finder bids on the whole bundle.
   */
  function shopTargetForPieces(playerIds: readonly string[], assetIds: readonly string[]): UniverseTradeShopTarget | null {
    if (playerIds.length + assetIds.length === 0) return null;
    if (playerIds.length === 1 && assetIds.length === 0) {
      return { kind: 'player', playerId: playerIds[0] as PlayerId };
    }
    if (assetIds.length === 1 && playerIds.length === 0) {
      return { kind: 'draft-asset', assetId: assetIds[0] as string };
    }
    return { kind: 'package', playerIds: [...playerIds] as PlayerId[], assetIds: [...assetIds] };
  }

  /** Trade Finder from the Builder: rival offers for the pieces you're sending. */
  function findPartnersForMyPackage(): void {
    const target = shopTargetForPieces(sendPlayerIds, sendAssetIds);
    if (target !== null) openShopDialog(target);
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
    // Selections carry across tabs: players picked here stay in the
    // package while browsing picks, and vice versa.
    shopKind = next;
  }

  function toggleShopPlayer(playerId: string): void {
    shopPlayerIds = toggleTradePieceId(shopPlayerIds, playerId);
    resetShopResults();
  }

  function toggleShopAsset(assetId: string): void {
    shopAssetIds = toggleTradePieceId(shopAssetIds, assetId);
    resetShopResults();
  }

  function clearShopSelection(): void {
    shopPlayerIds = [];
    shopAssetIds = [];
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
    lastToggle = null;
  }

  type TradeToggle = { side: 'user' | 'partner' | 'third'; kind: 'player' | 'asset'; id: string };
  let lastToggle = $state<TradeToggle | null>(null);

  function clearSide(side: 'user' | 'partner' | 'third'): void {
    if (side === 'user') {
      sendPlayerIds = [];
      sendAssetIds = [];
    } else if (side === 'third') {
      thirdPlayerIds = [];
      thirdAssetIds = [];
    } else {
      recvPlayerIds = [];
      recvAssetIds = [];
    }
    lastToggle = null;
    resetReviewState();
    scheduleAutoEvaluate();
  }

  function undoLastToggle(): void {
    const toggle = lastToggle;
    if (toggle === null) return;
    lastToggle = null;
    if (toggle.kind === 'player') toggleBuilderPlayer(toggle.side, toggle.id);
    else toggleBuilderAsset(toggle.side, toggle.id);
    lastToggle = null;
  }

  function toggleBuilderPlayer(side: 'user' | 'partner' | 'third', playerId: string): void {
    if (side === 'user') {
      sendPlayerIds = toggleTradePieceId(sendPlayerIds, playerId);
    } else if (side === 'third') {
      thirdPlayerIds = toggleTradePieceId(thirdPlayerIds, playerId);
    } else {
      recvPlayerIds = toggleTradePieceId(recvPlayerIds, playerId);
    }
    lastToggle = { side, kind: 'player', id: playerId };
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
    lastToggle = { side, kind: 'asset', id: assetId };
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
    if (!deadline.open) return;
    const target = shopTargetForPieces(effectiveShopPlayerIds, effectiveShopAssetIds);
    if (target !== null) openShopDialog(target);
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
          <h2 class="warroom-title">Trades</h2>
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
          <StatTile label="Live offers" value={`${incomingOfferCount} live · ${openRumors.length} rumors`} size="sm" />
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
                  appearance={appearanceWithTeamJersey(marketPulse.star)}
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
              <TogglePill
                class="third-team-toggle"
                active={thirdEnabled}
                aria-label={`3rd team: ${thirdEnabled ? 'on' : 'off'}`}
                title={thirdEnabled ? 'Remove the third team' : 'Add a third team'}
                onclick={toggleThirdTeam}
              >
                {thirdEnabled ? 'On' : 'Off'}
              </TogglePill>
            </div>
            {#if hasCompleteSides}
              <span class="builder-tools-divider" aria-hidden="true"></span>
              <Button
                size="sm"
                tone="secondary"
                loading={evalBusy}
                disabled={controller.busy}
                title="Re-run the legality and value check"
                onclick={() => void runEvaluate(true)}
              >
                <RefreshCw size={13} aria-hidden="true" class={evalBusy ? 'animate-spin' : undefined} />
                Re-check
              </Button>
            {/if}
          </div>
        {/if}
      </div>
    </section>
  {/if}

  {#if incomingOfferTotal > 0}
    {@const marketProposalCount = incomingOfferTotal - incomingOfferCount}
    <section class="trade-toolbar" aria-label="Trade desk tools">
      <div class="incoming-pill">
        <span class="incoming-offers-dot" aria-hidden="true"></span>
        <span class="incoming-pill-copy">
          {#if incomingOfferCount > 0}
            <strong>
              {incomingOfferCount} live offer{incomingOfferCount === 1 ? '' : 's'}
            </strong>
            <span class="incoming-offers-note">
              Expire on the slot clock{#if marketProposalCount > 0}
                · {marketProposalCount} market proposal{marketProposalCount === 1 ? '' : 's'} (no clock)
              {/if}
            </span>
          {:else}
            <strong>
              {marketProposalCount} market proposal{marketProposalCount === 1 ? '' : 's'}
            </strong>
            <span class="incoming-offers-note">Suggestions from rival offices — nothing is waiting on a reply.</span>
          {/if}
        </span>
        <Button
          size="sm"
          tone="primary"
          class="incoming-pill-btn"
          aria-label={incomingOfferCount > 0
            ? `Review ${incomingOfferCount} live offer${incomingOfferCount === 1 ? '' : 's'}`
            : `Browse ${marketProposalCount} market proposal${marketProposalCount === 1 ? '' : 's'}`}
          onclick={() => controller.openIncomingOffers()}
        >
          {incomingOfferCount > 0 ? 'Review offers' : 'Browse proposals'}
          <ArrowRight size={13} aria-hidden="true" />
        </Button>
      </div>
    </section>
  {/if}

  {#if staffDeclinedLog.length > 0}
    <section class="staff-declined-log hs-glass" aria-label="Offers declined by staff">
      <div class="staff-declined-head">
        <div class="min-w-0">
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
    <div class="hs-enter min-w-0" role="tabpanel" id={`hs-trade-inline-panel-${view}`} aria-labelledby={`hs-trade-inline-tab-${view}`}>
      {#if view === 'builder'}
        <div class="hs-grid-safe trade-builder-wrap flex min-w-0 flex-col gap-4">
          <!-- Deal status bar — verdict and primary actions at the top of
               the builder, above the board it describes. Hidden while the
               package is empty: the board's Add buttons say enough. -->
          {#if verdict.tone !== 'empty'}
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
                    <Button
                      size="sm"
                      tone="ghost"
                      disabled={lastToggle === null}
                      title={lastToggle === null ? 'Nothing to undo' : 'Undo the last player or pick you added or removed'}
                      onclick={undoLastToggle}
                    >
                      <Undo2 size={13} aria-hidden="true" /> Undo
                    </Button>
                    {#if sendPlayerIds.length + sendAssetIds.length > 0}
                      <Button size="sm" tone="ghost" title="Clear only the pieces you are sending" onclick={() => clearSide('user')}>
                        Clear my side
                      </Button>
                    {/if}
                    {#if recvPlayerIds.length + recvAssetIds.length > 0}
                      <Button size="sm" tone="ghost" title="Clear only the pieces you are receiving" onclick={() => clearSide('partner')}>
                        Clear their side
                      </Button>
                    {/if}
                    <Button size="sm" tone="ghost" onclick={clearBuilder}>Clear all</Button>
                  {/if}
                  {#if sendPlayerIds.length + sendAssetIds.length > 0}
                    <Button
                      size="sm"
                      tone="secondary"
                      loading={controller.shopBusy}
                      disabled={!deadline.open || controller.busy}
                      title={!deadline.open
                        ? 'Trade window locked'
                        : 'Ask rival GMs for offers on exactly the pieces you are sending — players and picks together'}
                      onclick={findPartnersForMyPackage}
                    >
                      <Search size={14} aria-hidden="true" /> Find partners
                    </Button>
                  {/if}
                  {#if hasCompleteSides}
                    <Button
                      size="sm"
                      tone="secondary"
                      loading={countersBusy}
                      disabled={!deadline.open || controller.busy}
                      title={!deadline.open ? 'Trade window locked' : 'Ask rival offices for counter-packages'}
                      onclick={openCountersDialog}
                    >
                      <Sparkles size={14} aria-hidden="true" /> Ask counters
                      {#if counters !== null && countersKey === proposalFingerprint}
                        <span class="counters-count inline-grid place-items-center rounded-full hs-type-micro font-extrabold tabular-nums"
                          >{counters.length}</span
                        >
                      {/if}
                    </Button>
                  {/if}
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
          {/if}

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
               keeps the full verdict detail. Hidden until the first piece
               is picked — an empty deal needs no bar. -->
          {#if verdict.tone !== 'empty'}
            <div
              class="deal-tray deal-bar-mobile"
              data-tone={verdict.tone}
              role="region"
              aria-label="Current trade package actions"
              use:trackStickyControlHeight
            >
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
                  <Button
                    size="sm"
                    tone="ghost"
                    disabled={lastToggle === null}
                    aria-label="Undo last trade piece change"
                    onclick={undoLastToggle}
                  >
                    <Undo2 size={13} aria-hidden="true" />
                  </Button>
                  <Button size="sm" tone="ghost" onclick={clearBuilder}>Clear</Button>
                {/if}
                {#if sendPlayerIds.length + sendAssetIds.length > 0}
                  <Button
                    size="sm"
                    tone="secondary"
                    loading={controller.shopBusy}
                    disabled={!deadline.open || controller.busy}
                    onclick={findPartnersForMyPackage}
                  >
                    <Search size={14} aria-hidden="true" /> Find partners
                  </Button>
                {/if}
                {#if hasCompleteSides}
                  <Button
                    size="sm"
                    tone="secondary"
                    loading={countersBusy}
                    disabled={!deadline.open || controller.busy}
                    onclick={openCountersDialog}
                  >
                    <Sparkles size={14} aria-hidden="true" /> Ask counters
                    {#if counters !== null && countersKey === proposalFingerprint}
                      <span class="counters-count inline-grid place-items-center rounded-full hs-type-micro font-extrabold tabular-nums"
                        >{counters.length}</span
                      >
                    {/if}
                  </Button>
                {/if}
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
          {/if}
        </div>
      {:else if view === 'shop'}
        <div class="hs-grid-safe grid min-w-0 gap-4">
          <Panel as="section" padding="md" class="hs-glass hs-glass-rim trade-shop-panel grid min-w-0 gap-4">
            <div class="trade-shop-head">
              <div class="min-w-0">
                <h3 class="trade-section-title font-extrabold uppercase">Shop a package</h3>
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
              selectedPlayerIds={effectiveShopPlayerIds}
              selectedAssetIds={effectiveShopAssetIds}
              {scenarioId}
              team={userTeam}
              teamColors={userTeamColors}
              {abbrOf}
              busy={controller.shopBusy}
              disabled={!deadline.open || controller.busy || effectiveShopPlayerIds.length + effectiveShopAssetIds.length === 0}
              disabledReason={shopDisabledReason}
              onChangeKind={changeShopKind}
              onTogglePlayer={toggleShopPlayer}
              onToggleAsset={toggleShopAsset}
              onClearSelection={clearShopSelection}
              onViewPlayer={(player) => (profilePlayer = player)}
              onShop={() => void runShop()}
            />
          </Panel>

          {#if sortedShopOffers !== null && sortedShopOffers.length === 0}
            <Panel as="section" padding="md" class="hs-glass trade-results-panel grid min-w-0 gap-3" aria-label="Shop offers">
              <EmptyState
                surface="none"
                title={`No takers for ${controller.shoppedLabel}`}
                message="Rivals wouldn't meet legality and value rules for this package. Try adding or dropping a piece — or build a hand-made deal in the Builder."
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

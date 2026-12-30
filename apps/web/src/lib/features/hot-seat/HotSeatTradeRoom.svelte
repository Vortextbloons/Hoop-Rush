<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import type {
    FranchiseId,
    HotSeatState,
    HotSeatTradeCounter,
    HotSeatTradeEvaluationView,
    HotSeatTradeShopTarget,
    PlayerId,
    TradeOffer,
    TradeProposal,
  } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, Lock, RefreshCw, Sparkles } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import HotSeatTradeAssetPicker from './HotSeatTradeAssetPicker.svelte';
  import HotSeatTradeBoard from './HotSeatTradeBoard.svelte';
  import HotSeatTradeOfferCard from './HotSeatTradeOfferCard.svelte';
  import HotSeatTradePackage from './HotSeatTradePackage.svelte';
  import HotSeatTradePartnerPicker from './HotSeatTradePartnerPicker.svelte';
  import HotSeatTradeReview from './HotSeatTradeReview.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    assetShortLabel,
    capThresholdsForScenario,
    deadlineStatusOf,
    formatMoneyForScenario,
    teamColorsOf,
    userRosterOf,
    userTeamOf,
  } from './hot-seat-presentation.js';
  import {
    offerValueDelta,
    sortOffersByValue,
    tradeProposalLines,
    tradeSalaryImpact,
    tradeVerdictOf,
  } from './hot-seat-trade.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  type RoomView = 'shop' | 'builder' | 'incoming';
  let view = $state<RoomView>('builder');

  const scenarioId = $derived(run.header.scenarioId ?? 'okc-2012');
  const deadline = $derived(deadlineStatusOf(run));
  const thresholds = $derived(capThresholdsForScenario(scenarioId));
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
  const partnerTeams = $derived(
    [...run.teams]
      .filter((team) => team.teamId !== run.userTeamId)
      .sort((a, b) => a.displayName.localeCompare(b.displayName)),
  );
  const tradeBlock = $derived(controller.tradeBlock);
  const blockLoading = $derived(controller.queryLoading['tradeBlock'] === true);
  const blockError = $derived(controller.queryErrors['tradeBlock'] ?? null);
  const incomingOfferCount = $derived(tradeBlock?.incomingOffers.length ?? 0);
  const lockReason = $derived(
    deadline.open
      ? null
      : run.phase === 'regular-season'
        ? 'Trade deadline passed'
        : 'Trades locked during this phase',
  );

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
  let evaluation = $state.raw<HotSeatTradeEvaluationView | null>(null);
  let evalKey = $state('');
  let evalBusy = $state(false);
  let evalError = $state<string | null>(null);
  let counters = $state.raw<readonly HotSeatTradeCounter[] | null>(null);
  let countersBusy = $state(false);
  let countersError = $state<string | null>(null);

  // Confirm execution
  let pendingProposal = $state<{
    readonly proposal: TradeProposal;
    readonly partnerName: string;
    readonly summary: string;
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
  const currentPayrollSim = $derived(
    userRoster.reduce((sum, p) => sum + p.contract.salaryDollars, 0),
  );
  const partnerPayrollSim = $derived(
    partnerRoster.reduce((sum, p) => sum + p.contract.salaryDollars, 0),
  );
  const outgoingSalarySim = $derived(
    sendPlayerIds.reduce(
      (sum, id) => sum + (playerById.get(id as PlayerId)?.contract.salaryDollars ?? 0),
      0,
    ),
  );
  const incomingSalarySim = $derived(
    recvPlayerIds.reduce(
      (sum, id) => sum + (playerById.get(id as PlayerId)?.contract.salaryDollars ?? 0),
      0,
    ),
  );
  const userSalaryImpact = $derived(
    tradeSalaryImpact(currentPayrollSim, outgoingSalarySim, incomingSalarySim),
  );
  const partnerSalaryImpact = $derived(
    tradeSalaryImpact(partnerPayrollSim, incomingSalarySim, outgoingSalarySim),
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

  const hasUserSide = $derived(sendPlayerIds.length + sendAssetIds.length > 0);
  const hasPartnerSide = $derived(recvPlayerIds.length + recvAssetIds.length > 0);
  const hasCompleteSides = $derived(hasUserSide && hasPartnerSide);

  const activeProposal = $derived.by((): TradeProposal | null => {
    if (effectivePartnerId === '') return null;
    if (
      sendPlayerIds.length === 0 &&
      sendAssetIds.length === 0 &&
      recvPlayerIds.length === 0 &&
      recvAssetIds.length === 0
    ) {
      return null;
    }
    return {
      sides: [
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
      ],
    };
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

  function toggleId(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id];
  }

  function signedValue(value: number): string {
    return `${value >= 0 ? '+' : ''}${value.toFixed(1)}`;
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
  }

  function toggleBuilderPlayer(side: 'user' | 'partner', playerId: string): void {
    if (side === 'user') {
      sendPlayerIds = toggleId(sendPlayerIds, playerId);
    } else {
      recvPlayerIds = toggleId(recvPlayerIds, playerId);
    }
    resetReviewState();
    scheduleAutoEvaluate();
  }

  function toggleBuilderAsset(side: 'user' | 'partner', assetId: string): void {
    if (side === 'user') {
      sendAssetIds = toggleId(sendAssetIds, assetId);
    } else {
      recvAssetIds = toggleId(recvAssetIds, assetId);
    }
    resetReviewState();
    scheduleAutoEvaluate();
  }

  function changePartner(nextPartnerId: string): void {
    partnerId = nextPartnerId;
    recvPlayerIds = [];
    recvAssetIds = [];
    resetReviewState();
  }

  function loadProposalIntoBuilder(proposal: TradeProposal): void {
    const userSide = proposal.sides.find((side) => side.teamId === run.userTeamId);
    const otherSide = proposal.sides.find((side) => side.teamId !== run.userTeamId);
    if (userSide === undefined || otherSide === undefined) return;
    resetReviewState();
    partnerId = otherSide.teamId;
    sendPlayerIds = [...userSide.playerIds];
    sendAssetIds = [...userSide.assetIds];
    recvPlayerIds = [...otherSide.playerIds];
    recvAssetIds = [...otherSide.assetIds];
    view = 'builder';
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
    view = 'shop';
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
    const sendList = [...sendPlayerIds.map(nameOfPlayer), ...sendAssetIds.map(labelOfAsset)].join(
      ', ',
    );
    const recvList = [...recvPlayerIds.map(nameOfPlayer), ...recvAssetIds.map(labelOfAsset)].join(
      ', ',
    );
    pendingProposal = {
      proposal: activeProposal,
      partnerName: partnerTeam.displayName,
      summary: `You send: ${sendList || 'nothing'} · You receive: ${recvList || 'nothing'}`,
    };
  }

  async function confirmExecute(): Promise<void> {
    const pending = pendingProposal;
    pendingProposal = null;
    if (pending === null) return;
    const ok = await controller.dispatch(
      { type: 'execute-hot-seat-trade', proposal: pending.proposal },
      { busyLabel: `Completing trade with ${pending.partnerName}…` },
    );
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
  <Panel as="section" padding="md" class="hs-glass hs-glass-rim trade-header grid min-w-0 gap-3">
    <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">
          Front office · {userTeam.abbreviation} · Slot {run.season.completedRegularSlots} / {run
            .header.tradeDeadlineSlot}
        </p>
        <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase sm:text-3xl">
          Trade war room
        </h2>
        <p class="m-0 mt-1.5 max-w-2xl text-xs leading-relaxed text-[var(--hs-muted)]">
          Build both sides of the deal, pressure the rival GM, and close it before the clock runs
          out.
        </p>
      </div>
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <Badge tone={deadline.open ? (deadline.urgent ? 'negative' : 'positive') : 'neutral'}>
          {#if !deadline.open}<Lock size={11} class="mr-1" aria-hidden="true" />{/if}
          {deadline.label}: {deadline.value}
        </Badge>
        <SegmentedControl
          label="Trade room view"
          value={view}
          onchange={(next) => (view = next)}
          class="trade-view-switch"
          options={[
            { value: 'builder', label: 'Builder' },
            { value: 'shop', label: 'Shop' },
            { value: 'incoming', label: `Offers (${incomingOfferCount})` },
          ]}
        />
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

    {#if !deadline.open}
      <Alert tone="warning" title="Trade window locked">
        {#if run.phase === 'regular-season'}
          The trade deadline passed at slot {run.header.tradeDeadlineSlot}. Trades reopen during the
          offseason.
        {:else}
          Trades are locked during this phase. You can still browse values and plan deals for when
          the window opens.
        {/if}
      </Alert>
    {/if}
  </Panel>

  {#key view}
    <div class="hs-enter min-w-0">
      {#if view === 'shop'}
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
                        reason={offer.reason}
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
      {:else if view === 'builder'}
        <div class="hs-grid-safe grid min-w-0 gap-4">
          <Panel as="section" padding="md" class="hs-glass trade-builder-bar grid min-w-0 gap-3">
            <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div class="min-w-0 flex-1 basis-64">
                <p class="hs-kicker">Two-sided builder</p>
                <h3 class="trade-section-title">Build the blockbuster</h3>
                <p class="trade-section-copy">
                  Select slots on both boards. Legality and rival value update automatically as soon
                  as each side has a piece.
                </p>
              </div>
              <div class="flex flex-wrap gap-2">
                <Button size="sm" tone="ghost" onclick={clearBuilder}>
                  <ArrowLeftRight size={13} aria-hidden="true" /> Clear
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
                <Button
                  size="sm"
                  tone="secondary"
                  loading={countersBusy}
                  disabled={!hasCompleteSides || !deadline.open || controller.busy}
                  onclick={() => void runCounters()}
                >
                  <Sparkles size={14} aria-hidden="true" /> Ask counters
                </Button>
              </div>
            </div>

            <div class="trade-builder-controls grid min-w-0 gap-3">
              <HotSeatTradePartnerPicker
                teams={partnerTeams}
                selectedTeamId={effectivePartnerId}
                seasonKey={run.seasonKey}
                onSelect={changePartner}
              />
              <div class="trade-builder-hint">
                <span class="trade-builder-hint-dot" aria-hidden="true"></span>
                <span>Gold slots are in the deal · both sides must clear review</span>
              </div>
            </div>
          </Panel>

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
            onTogglePlayer={toggleBuilderPlayer}
            onToggleAsset={toggleBuilderAsset}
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
                <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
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
                          You {signedValue(c.userNetGain)}
                        </span>
                        <span
                          class="trade-counter-net"
                          data-tone={c.partnerNetGain >= 0 ? 'good' : 'bad'}
                        >
                          Them {signedValue(c.partnerNetGain)}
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
                    <p class="trade-counter-reason">“{c.reason}”</p>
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
      {:else}
        <Panel as="section" padding="md" class="hs-glass trade-inbox grid min-w-0 gap-4">
          <div class="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p class="hs-kicker">Incoming rival offers</p>
              <h3 class="trade-section-title">The other line</h3>
              <p class="trade-section-copy">
                Rival front offices pitch packages for your top players. Open one in the builder or
                accept it as-is.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              {#if sortedIncomingOffers.length > 1}
                <span class="trade-results-note">Best value first</span>
              {/if}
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
          {:else if tradeBlock === null || sortedIncomingOffers.length === 0}
            <EmptyState
              surface="none"
              title="Quiet inbox"
              message="No rival GMs are pitching right now. Use Shop or Builder to initiate talks."
            />
          {:else}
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
                    reason={offer.reason}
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
          {/if}
        </Panel>
      {/if}
    </div>
  {/key}
</div>

<ConfirmDialog
  open={pendingProposal !== null}
  onOpenChange={(open) => {
    if (!open) pendingProposal = null;
  }}
  title={pendingProposal ? `Confirm trade with ${pendingProposal.partnerName}` : 'Confirm trade'}
  description={pendingProposal?.summary ?? ''}
  confirmLabel="Execute trade"
  cancelLabel="Cancel"
  tone="primary"
  busy={controller.busy}
  onConfirm={() => void confirmExecute()}
/>

<style>
  .hs-trade-room {
    --trade-gold: var(--hs-select, #ffda46);
    --trade-gold-ink: var(--hs-select-ink, #090b0f);
  }

  :global(.hs-root .hs-trade-room .ui-segmented button[aria-pressed='true']) {
    border-color: var(--trade-gold);
    background: var(--trade-gold);
    color: var(--trade-gold-ink);
    box-shadow: 0 4px 14px -8px rgb(255 218 70 / 0.7);
  }

  :global(.hs-root .hs-trade-room .ui-segmented button:focus-visible) {
    outline-color: var(--trade-gold);
  }

  :global(.trade-view-switch) {
    flex-wrap: wrap;
    max-width: 100%;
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
    font-size: 0.78rem;
    line-height: 1.45;
  }

  .trade-results-anchor {
    scroll-margin-top: calc(var(--ui-header-height, 3.5rem) + 0.75rem);
  }

  @media (min-width: 1080px) {
    .trade-results-anchor {
      scroll-margin-top: calc(var(--ui-header-height-desktop, 4rem) + 7.25rem);
    }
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
    padding: 0.34rem 0.6rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.32rem;
    background: rgb(10 13 18 / 0.5);
    color: var(--hs-muted, #a8b0be);
    font-size: 0.66rem;
    font-weight: 600;
    line-height: 1.2;
  }

  .trade-shop-summary strong {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1rem;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    letter-spacing: 0.01em;
  }

  .trade-results-note {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.68rem;
    line-height: 1.35;
  }

  .trade-offer-grid {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    align-items: start;
  }

  @media (min-width: 1280px) {
    .trade-offer-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .trade-builder-hint {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.7rem;
    line-height: 1.35;
  }

  .trade-builder-hint-dot {
    display: inline-block;
    flex: none;
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 0.12rem;
    background: var(--trade-gold);
    box-shadow: 0 0 12px rgb(255 218 70 / 0.4);
  }

  .trade-counter {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    padding: 0.8rem 0.85rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-left: 2px solid var(--trade-gold);
    border-radius: 0.4rem;
    background: linear-gradient(180deg, rgb(14 17 23 / 0.72), rgb(9 11 15 / 0.55));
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
    padding: 0.16rem 0.42rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.22rem;
    background: rgb(8 11 15 / 0.5);
    font-size: 0.64rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    line-height: 1.2;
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
    font-size: 0.84rem;
    font-weight: 700;
    line-height: 1.35;
  }

  .trade-counter-reason {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.73rem;
    font-style: italic;
    line-height: 1.4;
  }

  @media (max-width: 639px) {
    :global(.trade-view-switch) {
      width: 100%;
    }

    :global(.trade-view-switch button) {
      flex: 1 1 auto;
    }
  }
</style>

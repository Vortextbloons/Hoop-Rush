<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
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
  import { ArrowLeftRight, Lock, RefreshCw, Search, Sparkles, Ticket } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import HotSeatTradeBoard from './HotSeatTradeBoard.svelte';
  import HotSeatTradeOfferCard from './HotSeatTradeOfferCard.svelte';
  import HotSeatTradeReview from './HotSeatTradeReview.svelte';
  import HotSeatTradeValueRing from './HotSeatTradeValueRing.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    assetShortLabel,
    capThresholdsForScenario,
    deadlineStatusOf,
    formatMoneyForScenario,
    gmPersonalityLabel,
    teamColorsOf,
    userRosterOf,
    userTeamOf,
  } from './hot-seat-presentation.js';
  import {
    offerValueDelta,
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
  const shopTargetPlayer = $derived(
    shopKind === 'player'
      ? (userRoster.find((player) => player.playerId === effectiveShopTargetId) ?? null)
      : null,
  );
  const shopTargetAsset = $derived(
    shopKind === 'draft-asset'
      ? (userAssets.find((asset) => asset.pickId === effectiveShopTargetId) ?? null)
      : null,
  );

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

  async function runShop(): Promise<void> {
    if (!deadline.open || effectiveShopTargetId === '') return;
    const target: HotSeatTradeShopTarget =
      shopKind === 'player'
        ? { kind: 'player', playerId: effectiveShopTargetId as PlayerId }
        : { kind: 'draft-asset', assetId: effectiveShopTargetId };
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
      void runShopForTarget(target);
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

  {#if view === 'shop'}
    <Panel as="section" padding="md" class="hs-glass trade-shop-panel grid min-w-0 gap-4">
      <div
        class="trade-shop-grid grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(15rem,0.8fr)] lg:items-stretch"
      >
        <div class="trade-shop-controls grid min-w-0 content-start gap-3">
          <div>
            <p class="hs-kicker">Shop the market</p>
            <h3 class="trade-section-title">Put a piece on the block</h3>
            <p class="trade-section-copy">
              Pick one player or draft asset and let rival front offices build their best legal
              offers.
            </p>
          </div>

          <div
            class="trade-shop-form grid min-w-0 gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-end"
          >
            <SegmentedControl
              label="Target type"
              value={shopKind}
              onchange={(next) => {
                shopKind = next;
                shopTargetId = '';
                resetShopResults();
              }}
              options={[
                { value: 'player', label: 'Player' },
                { value: 'draft-asset', label: 'Pick' },
              ]}
            />

            {#if shopKind === 'player'}
              <Select
                label="Shop player"
                size="sm"
                value={effectiveShopTargetId}
                disabled={userRoster.length === 0}
                onchange={(event) => {
                  shopTargetId = (event.currentTarget as HTMLSelectElement).value;
                  resetShopResults();
                }}
              >
                {#each userRoster as player (player.playerId)}
                  <option value={player.playerId}>
                    {player.displayName} ({Math.round(player.summaryRatings.overallRating)} OVR · {formatMoneyForScenario(
                      player.contract.salaryDollars,
                      scenarioId,
                    )})
                  </option>
                {/each}
              </Select>
            {:else}
              <Select
                label="Shop draft pick or swap"
                size="sm"
                value={effectiveShopTargetId}
                disabled={userAssets.length === 0}
                onchange={(event) => {
                  shopTargetId = (event.currentTarget as HTMLSelectElement).value;
                  resetShopResults();
                }}
              >
                {#each userAssets as asset (asset.pickId)}
                  <option value={asset.pickId}>
                    {assetShortLabel(asset, abbrOf)} · {asset.protection}
                  </option>
                {/each}
              </Select>
            {/if}

            <Button
              tone="primary"
              size="sm"
              class="trade-shop-submit"
              loading={shopBusy}
              disabled={!deadline.open || effectiveShopTargetId === '' || controller.busy}
              onclick={() => void runShop()}
            >
              <Search size={14} aria-hidden="true" /> Shop target
            </Button>
          </div>

          {#if shopKind === 'player' && userRoster.length === 0}
            <p class="trade-inline-note">No players on your roster are available to shop.</p>
          {:else if shopKind === 'draft-asset' && userAssets.length === 0}
            <p class="trade-inline-note">No owned picks or swaps are available to shop yet.</p>
          {/if}
        </div>

        <div class="trade-target-card" aria-label="Shop target preview">
          {#if shopTargetPlayer !== null}
            <span class="trade-target-avatar" aria-hidden="true">
              <HotSeatPortrait
                playerId={shopTargetPlayer.playerId}
                displayName={shopTargetPlayer.displayName}
                variant="circle"
              />
            </span>
            <div class="trade-target-copy">
              <span class="hs-kicker">Selected target</span>
              <strong>{shopTargetPlayer.displayName}</strong>
              <span>
                {shopTargetPlayer.positions.primary} · {shopTargetPlayer.contract.yearsRemaining}y ·
                {formatMoneyForScenario(shopTargetPlayer.contract.salaryDollars, scenarioId)}
              </span>
            </div>
            <HotSeatTradeValueRing
              overall={Math.round(shopTargetPlayer.summaryRatings.overallRating)}
              size="md"
              accent={userTeamColors.primary}
              selected
            />
          {:else if shopTargetAsset !== null}
            <span class="trade-target-avatar trade-target-avatar-pick" aria-hidden="true">
              <Ticket size={24} />
            </span>
            <div class="trade-target-copy">
              <span class="hs-kicker">Selected target</span>
              <strong>{assetShortLabel(shopTargetAsset, abbrOf)}</strong>
              <span>
                {shopTargetAsset.draftYear} · {shopTargetAsset.round === 1 ? '1st' : '2nd'} round ·
                {shopTargetAsset.kind === 'swap' ? 'swap' : 'pick'} · {shopTargetAsset.protection}
              </span>
            </div>
          {:else}
            <span class="trade-target-avatar trade-target-avatar-empty" aria-hidden="true">
              <ArrowLeftRight size={22} />
            </span>
            <div class="trade-target-copy">
              <span class="hs-kicker">Selected target</span>
              <strong>Pick a piece to shop</strong>
              <span>Rival GMs will return legal offers that fit their timeline and cap sheet.</span>
            </div>
          {/if}
        </div>
      </div>

      {#if shopError !== null}
        <Alert tone="danger" title="Shop search failed">{shopError}</Alert>
      {:else if shopBusy}
        <LoadingState variant="skeleton" lines={4} title="Calling rival front offices…" />
      {:else if currentShopOffers === null}
        <EmptyState
          surface="none"
          title="Pick a player or pick to shop"
          message="The worker scans rival GMs against their personalities and cap rules to return viable offers."
        />
      {:else if currentShopOffers.length === 0}
        <EmptyState
          surface="none"
          title={`No takers for ${shoppedLabel}`}
          message="Rivals wouldn't meet legality and value rules for this solo piece. Try pairing it with a pick or player in the Builder."
        />
      {:else}
        <div class="grid min-w-0 gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="hs-kicker">
              {currentShopOffers.length} offer{currentShopOffers.length === 1 ? '' : 's'} for
              {shoppedLabel}
            </p>
            <span class="text-[0.68rem] text-[var(--hs-muted)]">
              Open in Builder to tweak the package before accepting
            </span>
          </div>
          {#each currentShopOffers as offer (offer.offerId)}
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
              acceptDisabled={!deadline.open || controller.busy}
              acceptTitle={lockReason}
              onEdit={() => loadProposalIntoBuilder(offer.proposal)}
              onAccept={() => requestExecuteOffer(offer)}
            />
          {/each}
        </div>
      {/if}
    </Panel>
  {:else if view === 'builder'}
    <div class="hs-grid-safe grid min-w-0 gap-4">
      <Panel as="section" padding="md" class="hs-glass trade-builder-bar grid min-w-0 gap-3">
        <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div class="min-w-0 flex-1 basis-64">
            <p class="hs-kicker">Two-sided builder</p>
            <h3 class="trade-section-title">Build the blockbuster</h3>
            <p class="trade-section-copy">
              Select slots on both boards. Legality and rival value update automatically as soon as
              each side has a piece.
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

        <div
          class="trade-builder-controls grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end"
        >
          <Select
            label="Trade partner"
            size="sm"
            value={effectivePartnerId}
            disabled={partnerTeams.length === 0}
            onchange={(event) => {
              changePartner((event.currentTarget as HTMLSelectElement).value);
            }}
            hint="Switching teams clears the incoming package."
          >
            {#each partnerTeams as team (team.teamId)}
              <option value={team.teamId}>
                {team.displayName} ({gmPersonalityLabel(team.gmPersonality)})
              </option>
            {/each}
          </Select>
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
        <Panel as="section" padding="md" class="hs-glass trade-counters grid min-w-0 gap-2.5">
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
              <article class="trade-counter">
                <div class="min-w-0 flex-1">
                  <strong class="trade-counter-summary">{c.summary}</strong>
                  <p class="trade-counter-reason">“{c.reason}”</p>
                  <div class="trade-counter-meta">
                    <span>{c.kind === 'add-sweetener' ? 'Add sweetener' : 'Partner package'}</span>
                    <span>
                      You {c.userNetGain >= 0 ? '+' : ''}{c.userNetGain.toFixed(1)} · Them
                      {c.partnerNetGain >= 0 ? '+' : ''}{c.partnerNetGain.toFixed(1)}
                    </span>
                  </div>
                </div>
                <Button
                  size="sm"
                  tone="secondary"
                  onclick={() => loadProposalIntoBuilder(c.proposal)}
                >
                  Load
                </Button>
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
        <Button
          size="sm"
          tone="ghost"
          loading={blockLoading}
          onclick={() => void controller.ensureTradeBlock(true)}
        >
          <RefreshCw size={13} aria-hidden="true" /> Refresh
        </Button>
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
      {:else if tradeBlock === null || tradeBlock.incomingOffers.length === 0}
        <EmptyState
          surface="none"
          title="Quiet inbox"
          message="No rival GMs are pitching right now. Use Shop or Builder to initiate talks."
        />
      {:else}
        <div class="grid min-w-0 gap-3">
          {#each tradeBlock.incomingOffers as offer (offer.offerId)}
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
              acceptDisabled={!deadline.open || controller.busy}
              acceptTitle={lockReason}
              onEdit={() => loadProposalIntoBuilder(offer.proposal)}
              onAccept={() => requestExecuteOffer(offer)}
            />
          {/each}
        </div>
      {/if}
    </Panel>
  {/if}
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

  .trade-inline-note {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.73rem;
    line-height: 1.4;
  }

  .trade-shop-controls {
    padding: 0.85rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.45rem;
    background: linear-gradient(180deg, rgb(19 23 30 / 0.82), rgb(9 12 16 / 0.68));
  }

  :global(.trade-shop-submit) {
    width: 100%;
  }

  .trade-target-card {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    min-width: 0;
    padding: 0.9rem;
    border: 1px solid color-mix(in oklab, var(--trade-gold) 26%, var(--hs-line, #fff));
    border-radius: 0.45rem;
    background:
      radial-gradient(100% 100% at 0% 0%, rgb(255 218 70 / 0.11), transparent 58%),
      linear-gradient(180deg, rgb(26 29 32 / 0.9), rgb(11 13 16 / 0.8));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.06);
  }

  .trade-target-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 3.6rem;
    height: 3.6rem;
    overflow: hidden;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: #161b24;
    color: var(--trade-gold);
  }

  .trade-target-avatar-pick {
    border-radius: 0.4rem;
    border-style: dashed;
    border-color: rgb(255 218 70 / 0.45);
    background: rgb(255 218 70 / 0.08);
  }

  .trade-target-avatar-empty {
    border-style: dashed;
    color: var(--hs-muted, #a8b0be);
  }

  .trade-target-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.12rem;
    min-width: 0;
  }

  .trade-target-copy strong {
    overflow: hidden;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.45rem;
    font-weight: 800;
    line-height: 0.98;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .trade-target-copy > span:last-child {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.35;
  }

  .trade-builder-hint {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    padding-bottom: 0.55rem;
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
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.72rem 0.78rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-left: 2px solid var(--trade-gold);
    border-radius: 0.35rem;
    background: rgb(10 13 18 / 0.5);
  }

  .trade-counter-summary {
    display: block;
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1.35;
  }

  .trade-counter-reason {
    margin: 0.18rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.73rem;
    font-style: italic;
    line-height: 1.4;
  }

  .trade-counter-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.75rem;
    margin-top: 0.32rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.65rem;
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 639px) {
    :global(.trade-view-switch) {
      width: 100%;
    }

    :global(.trade-view-switch button) {
      flex: 1 1 auto;
    }

    :global(.trade-shop-submit) {
      width: 100%;
    }
  }
</style>

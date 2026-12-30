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
  import {
    ArrowLeftRight,
    CheckCircle2,
    Lock,
    RefreshCw,
    Search,
    Sparkles,
    XCircle,
  } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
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
  import { formatMillions } from '#lib/format.js';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    assetShortLabel,
    capThresholdsForScenario,
    deadlineStatusOf,
    displayDollarsOf,
    formatMoneyForScenario,
    formatSignedMoneyForScenario,
    gmPersonalityLabel,
    gmPersonalityTone,
    teamIdentityOf,
    userRosterOf,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  type RoomView = 'shop' | 'builder' | 'incoming';
  let view = $state<RoomView>('shop');

  const scenarioId = $derived(run.header.scenarioId ?? 'okc-2012');
  const deadline = $derived(deadlineStatusOf(run));
  const thresholds = $derived(capThresholdsForScenario(scenarioId));
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const playerById = $derived(new Map(run.players.map((p) => [p.playerId, p])));
  const assetById = $derived(new Map(run.draftAssets.map((a) => [a.pickId, a])));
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

  const currentPayrollSim = $derived(
    userRoster.reduce((sum, p) => sum + p.contract.salaryDollars, 0),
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
  const projectedPayrollSim = $derived(
    Math.max(0, currentPayrollSim - outgoingSalarySim + incomingSalarySim),
  );
  const payrollDeltaSim = $derived(incomingSalarySim - outgoingSalarySim);

  let evalTimer: ReturnType<typeof setTimeout> | null = null;
  let evalRequestToken = 0;
  let shopRequestToken = 0;
  let lastAutoEvalKey = '';

  onDestroy(() => {
    if (evalTimer !== null) {
      clearTimeout(evalTimer);
      evalTimer = null;
    }
  });

  const hasCompleteSides = $derived(
    sendPlayerIds.length + sendAssetIds.length > 0 &&
      recvPlayerIds.length + recvAssetIds.length > 0,
  );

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

  function clearBuilder(): void {
    cancelAutoEvaluate();
    lastAutoEvalKey = '';
    evalRequestToken += 1;
    sendPlayerIds = [];
    sendAssetIds = [];
    recvPlayerIds = [];
    recvAssetIds = [];
    evaluation = null;
    evalKey = '';
    counters = null;
    evalError = null;
    evalBusy = false;
    countersError = null;
  }

  function loadProposalIntoBuilder(proposal: TradeProposal): void {
    const userSide = proposal.sides.find((side) => side.teamId === run.userTeamId);
    const otherSide = proposal.sides.find((side) => side.teamId !== run.userTeamId);
    if (userSide === undefined || otherSide === undefined) return;
    cancelAutoEvaluate();
    lastAutoEvalKey = '';
    partnerId = otherSide.teamId;
    sendPlayerIds = [...userSide.playerIds];
    sendAssetIds = [...userSide.assetIds];
    recvPlayerIds = [...otherSide.playerIds];
    recvAssetIds = [...otherSide.assetIds];
    evaluation = null;
    evalKey = '';
    counters = null;
    evalError = null;
    view = 'builder';
    scheduleAutoEvaluate(120);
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
    counters = null;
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
    if (activeProposal === null) return;
    countersBusy = true;
    countersError = null;
    try {
      const result = await controller.tradeCounters(activeProposal, 5);
      if (result !== null) counters = result;
    } catch (cause) {
      countersError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      countersBusy = false;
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
      summary: `Send: ${sendList || 'nothing'} · Receive: ${recvList || 'nothing'}`,
    };
  }

  function requestExecuteBuilder(): void {
    if (activeProposal === null || partnerTeam === null) return;
    const sendList = [...sendPlayerIds.map(nameOfPlayer), ...sendAssetIds.map(labelOfAsset)].join(
      ', ',
    );
    const recvList = [...recvPlayerIds.map(nameOfPlayer), ...recvAssetIds.map(labelOfAsset)].join(
      ', ',
    );
    pendingProposal = {
      proposal: activeProposal,
      partnerName: partnerTeam.displayName,
      summary: `Send: ${sendList || 'nothing'} · Receive: ${recvList || 'nothing'}`,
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

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid min-w-0 gap-3">
    <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">
          Trade War Room · Slot {run.season.completedRegularSlots} / {run.header.tradeDeadlineSlot}
        </p>
        <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase sm:text-3xl">
          Deal desk
        </h2>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Badge tone={deadline.open ? (deadline.urgent ? 'negative' : 'positive') : 'neutral'}>
          {#if !deadline.open}<Lock size={11} class="mr-1" aria-hidden="true" />{/if}
          {deadline.label}: {deadline.value}
        </Badge>
        <SegmentedControl
          label="Trade room view"
          value={view}
          onchange={(next) => (view = next)}
          options={[
            { value: 'shop', label: 'Shop' },
            { value: 'builder', label: 'Builder' },
            { value: 'incoming', label: `Offers (${tradeBlock?.incomingOffers.length ?? 0})` },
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
    <Panel as="section" padding="md" class="hs-glass grid min-w-0 gap-4">
      <div class="grid min-w-0 gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-end">
        <SegmentedControl
          label="Target type"
          value={shopKind}
          onchange={(next) => {
            shopKind = next;
            shopTargetId = '';
            shopOffers = null;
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
            onchange={(event) => {
              shopTargetId = (event.currentTarget as HTMLSelectElement).value;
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
            onchange={(event) => {
              shopTargetId = (event.currentTarget as HTMLSelectElement).value;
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
          loading={shopBusy}
          disabled={!deadline.open || effectiveShopTargetId === '' || controller.busy}
          onclick={() => void runShop()}
        >
          <Search size={14} aria-hidden="true" /> Shop target
        </Button>
      </div>

      {#if shopError !== null}
        <Alert tone="danger" title="Shop search failed">{shopError}</Alert>
      {/if}

      {#if shopBusy}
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
          <p class="hs-kicker">
            {currentShopOffers.length} offer{currentShopOffers.length === 1 ? '' : 's'} for {shoppedLabel}
          </p>
          {#each currentShopOffers as offer (offer.offerId)}
            {@const partner = teamById.get(offer.partnerTeamId)}
            {@const userSide = offer.proposal.sides.find((s) => s.teamId === run.userTeamId)}
            {@const otherSide = offer.proposal.sides.find((s) => s.teamId !== run.userTeamId)}
            {@const delta = offer.returnValueToShopTeam - offer.outgoingValueFromShopTeam}
            <article class="hs-glass grid min-w-0 gap-3 p-3.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-2.5">
                  {#if partner}
                    <TeamLogo team={teamIdentityOf(partner)} seasonKey={run.seasonKey} size="sm" />
                  {/if}
                  <div class="min-w-0">
                    <strong
                      class="block truncate font-display text-xl leading-none font-extrabold uppercase"
                    >
                      {partner?.displayName ?? offer.partnerTeamId}
                    </strong>
                    <div class="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone={gmPersonalityTone(offer.partnerPersonality)}>
                        {gmPersonalityLabel(offer.partnerPersonality)}
                      </Badge>
                      <Badge tone={delta >= 0 ? 'positive' : 'neutral'}>
                        Value {delta >= 0 ? '+' : ''}{delta.toFixed(1)}
                      </Badge>
                    </div>
                  </div>
                </div>
                <div class="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    tone="secondary"
                    onclick={() => loadProposalIntoBuilder(offer.proposal)}
                  >
                    Edit in builder
                  </Button>
                  <Button
                    size="sm"
                    tone="primary"
                    disabled={!deadline.open || controller.busy}
                    onclick={() => requestExecuteOffer(offer)}
                  >
                    Accept deal
                  </Button>
                </div>
              </div>

              <div class="grid gap-2 text-xs sm:grid-cols-2">
                <div
                  class="rounded border border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.55)] p-2.5"
                >
                  <span class="hs-kicker block">You send</span>
                  <ul class="m-0 mt-1 list-none space-y-0.5 p-0">
                    {#each userSide?.playerIds ?? [] as pid (pid)}
                      <li class="font-semibold">{nameOfPlayer(pid)}</li>
                    {/each}
                    {#each userSide?.assetIds ?? [] as aid (aid)}
                      <li class="text-[var(--hs-muted)]">{labelOfAsset(aid)}</li>
                    {/each}
                  </ul>
                </div>
                <div
                  class="rounded border border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.55)] p-2.5"
                >
                  <span class="hs-kicker block">You receive</span>
                  <ul class="m-0 mt-1 list-none space-y-0.5 p-0">
                    {#each otherSide?.playerIds ?? [] as pid (pid)}
                      <li class="font-semibold text-[var(--hs-ink)]">{nameOfPlayer(pid)}</li>
                    {/each}
                    {#each otherSide?.assetIds ?? [] as aid (aid)}
                      <li class="text-[var(--hs-muted)]">{labelOfAsset(aid)}</li>
                    {/each}
                  </ul>
                </div>
              </div>

              <p
                class="m-0 border-l-2 border-[var(--hs-line-strong)] pl-2.5 text-xs italic text-[var(--hs-muted)]"
              >
                “{offer.reason}”
              </p>
            </article>
          {/each}
        </div>
      {/if}
    </Panel>
  {:else if view === 'builder'}
    <div class="hs-grid-safe grid min-w-0 gap-4">
      <Panel as="section" padding="md" class="hs-glass grid min-w-0 gap-3">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div class="min-w-0 flex-1 basis-56">
            <Select
              label="Trade partner"
              size="sm"
              value={effectivePartnerId}
              onchange={(event) => {
                partnerId = (event.currentTarget as HTMLSelectElement).value;
                recvPlayerIds = [];
                recvAssetIds = [];
                evaluation = null;
                evalKey = '';
                evalError = null;
                counters = null;
                lastAutoEvalKey = '';
                cancelAutoEvaluate();
              }}
            >
              {#each partnerTeams as team (team.teamId)}
                <option value={team.teamId}>
                  {team.displayName} ({gmPersonalityLabel(team.gmPersonality)})
                </option>
              {/each}
            </Select>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button size="sm" tone="ghost" onclick={clearBuilder}>Clear</Button>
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
          class="grid gap-1.5 rounded-[0.35rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.55)] p-3"
        >
          <div class="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span class="hs-kicker">Projected payroll thermometer</span>
            <span class="hs-mono-num font-bold">
              {formatMoneyForScenario(currentPayrollSim, scenarioId)} →
              {formatMoneyForScenario(projectedPayrollSim, scenarioId)}
              <span
                class={payrollDeltaSim > 0
                  ? 'text-[var(--hs-bad)]'
                  : payrollDeltaSim < 0
                    ? 'text-[var(--hs-good)]'
                    : 'text-[var(--hs-muted)]'}
              >
                ({payrollDeltaSim >= 0 ? '+' : ''}{formatSignedMoneyForScenario(
                  payrollDeltaSim,
                  scenarioId,
                )})
              </span>
            </span>
          </div>
          <CapBar
            payrollDollars={displayDollarsOf(projectedPayrollSim, scenarioId)}
            hardLimitDollars={thresholds.secondApronDisplay}
            capLineDollars={thresholds.capLineDisplay}
            firstApronDollars={thresholds.firstApronDisplay}
            ariaLabel="Projected post-trade payroll"
            size="md"
          />
          <div class="flex justify-between font-mono text-[0.625rem] text-[var(--hs-muted)]">
            <span>Cap {formatMillions(thresholds.capLineDisplay)}</span>
            <span>1st {formatMillions(thresholds.firstApronDisplay)}</span>
            <span>2nd {formatMillions(thresholds.secondApronDisplay)}</span>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-[0.6875rem]">
            {#if !hasCompleteSides}
              <span class="text-[var(--hs-muted)]">
                Add at least one piece on both sides to auto-check legality.
              </span>
            {:else if evalBusy}
              <span class="inline-flex items-center gap-1.5 text-[var(--hs-muted)]">
                <ArrowLeftRight size={12} class="animate-pulse" aria-hidden="true" />
                Checking legality &amp; rival fit…
              </span>
            {:else if currentEval !== null}
              <span class="flex flex-wrap items-center gap-1.5">
                <Badge tone={currentEval.legal ? 'positive' : 'negative'}>
                  {currentEval.legal ? 'Legal' : 'Illegal'}
                </Badge>
                <Badge tone={currentEval.partnerAccepted ? 'positive' : 'negative'}>
                  {currentEval.partnerAccepted ? 'Partner accepts' : 'Partner rejects'}
                </Badge>
              </span>
            {/if}
          </div>
        </div>
      </Panel>

      <div class="hs-grid-safe grid min-w-0 gap-4 lg:grid-cols-2">
        <Panel as="section" padding="md" class="hs-glass grid min-w-0 content-start gap-2.5">
          <p class="hs-kicker">You send ({sendPlayerIds.length}P · {sendAssetIds.length}A)</p>
          <div class="grid max-h-72 gap-1.5 overflow-y-auto pr-1">
            {#each userRoster as player (player.playerId)}
              {@const checked = sendPlayerIds.includes(player.playerId)}
              <button
                type="button"
                aria-pressed={checked}
                onclick={() => {
                  sendPlayerIds = toggleId(sendPlayerIds, player.playerId);
                  evaluation = null;
                  evalError = null;
                  scheduleAutoEvaluate();
                }}
                class={[
                  'flex cursor-pointer items-center justify-between gap-2 rounded-[0.3rem] border px-2.5 py-2 text-left text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--hs-rim)]',
                  checked
                    ? 'border-[#f4f5f8] bg-[rgb(244_245_248/0.12)]'
                    : 'border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.5)] hover:border-[var(--hs-line-strong)]',
                ]}
              >
                <span class="flex min-w-0 items-center gap-2">
                  <span
                    class="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]"
                  >
                    <HotSeatPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      variant="circle"
                    />
                  </span>
                  <span class="min-w-0 truncate font-semibold">{player.displayName}</span>
                </span>
                <span class="hs-mono-num shrink-0 text-[var(--hs-muted)]">
                  {Math.round(player.summaryRatings.overallRating)} · {formatMoneyForScenario(
                    player.contract.salaryDollars,
                    scenarioId,
                  )}
                </span>
              </button>
            {/each}
          </div>
          <p class="hs-kicker mt-1">Your picks &amp; swaps</p>
          <div class="flex flex-wrap gap-1.5">
            {#each userAssets as asset (asset.pickId)}
              {@const checked = sendAssetIds.includes(asset.pickId)}
              <button
                type="button"
                aria-pressed={checked}
                onclick={() => {
                  sendAssetIds = toggleId(sendAssetIds, asset.pickId);
                  evaluation = null;
                  evalError = null;
                  scheduleAutoEvaluate();
                }}
                class={[
                  'cursor-pointer rounded border px-2 py-1 font-mono text-[0.6875rem]',
                  checked
                    ? 'border-[#f4f5f8] bg-[#f4f5f8] font-bold text-[#0b0c10]'
                    : 'border-[var(--hs-line)] bg-[rgb(10_12_16/0.5)] text-[var(--hs-muted)]',
                ]}
              >
                {assetShortLabel(asset, abbrOf)}
              </button>
            {/each}
          </div>
        </Panel>

        <Panel as="section" padding="md" class="hs-glass grid min-w-0 content-start gap-2.5">
          <div class="flex items-center justify-between gap-2">
            <p class="hs-kicker">
              {partnerTeam?.abbreviation ?? 'Partner'} sends ({recvPlayerIds.length}P · {recvAssetIds.length}A)
            </p>
            {#if partnerTeam}
              <Badge tone={gmPersonalityTone(partnerTeam.gmPersonality)}>
                {gmPersonalityLabel(partnerTeam.gmPersonality)}
              </Badge>
            {/if}
          </div>
          <div class="grid max-h-72 gap-1.5 overflow-y-auto pr-1">
            {#each partnerRoster as player (player.playerId)}
              {@const checked = recvPlayerIds.includes(player.playerId)}
              <button
                type="button"
                aria-pressed={checked}
                onclick={() => {
                  recvPlayerIds = toggleId(recvPlayerIds, player.playerId);
                  evaluation = null;
                  evalError = null;
                  scheduleAutoEvaluate();
                }}
                class={[
                  'flex cursor-pointer items-center justify-between gap-2 rounded-[0.3rem] border px-2.5 py-2 text-left text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--hs-rim)]',
                  checked
                    ? 'border-[#f4f5f8] bg-[rgb(244_245_248/0.12)]'
                    : 'border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.5)] hover:border-[var(--hs-line-strong)]',
                ]}
              >
                <span class="flex min-w-0 items-center gap-2">
                  <span
                    class="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]"
                  >
                    <HotSeatPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      variant="circle"
                    />
                  </span>
                  <span class="min-w-0 truncate font-semibold">{player.displayName}</span>
                </span>
                <span class="hs-mono-num shrink-0 text-[var(--hs-muted)]">
                  {Math.round(player.summaryRatings.overallRating)} · {formatMoneyForScenario(
                    player.contract.salaryDollars,
                    scenarioId,
                  )}
                </span>
              </button>
            {/each}
          </div>
          <p class="hs-kicker mt-1">Partner picks &amp; swaps</p>
          <div class="flex flex-wrap gap-1.5">
            {#each partnerAssets as asset (asset.pickId)}
              {@const checked = recvAssetIds.includes(asset.pickId)}
              <button
                type="button"
                aria-pressed={checked}
                onclick={() => {
                  recvAssetIds = toggleId(recvAssetIds, asset.pickId);
                  evaluation = null;
                  evalError = null;
                  scheduleAutoEvaluate();
                }}
                class={[
                  'cursor-pointer rounded border px-2 py-1 font-mono text-[0.6875rem]',
                  checked
                    ? 'border-[#f4f5f8] bg-[#f4f5f8] font-bold text-[#0b0c10]'
                    : 'border-[var(--hs-line)] bg-[rgb(10_12_16/0.5)] text-[var(--hs-muted)]',
                ]}
              >
                {assetShortLabel(asset, abbrOf)}
              </button>
            {/each}
          </div>
        </Panel>
      </div>

      {#if evalError !== null}
        <Alert tone="danger" title="Evaluation failed">
          {evalError}
          {#snippet actions()}
            <Button
              size="sm"
              tone="secondary"
              disabled={!hasCompleteSides || controller.busy}
              onclick={() => void runEvaluate(true)}
            >
              Retry
            </Button>
          {/snippet}
        </Alert>
      {/if}

      {#if currentEval !== null}
        <Panel as="section" padding="md" class="hs-glass grid min-w-0 gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <Badge tone={currentEval.legal ? 'positive' : 'negative'}>
                {#if currentEval.legal}
                  <CheckCircle2 size={12} class="mr-1" aria-hidden="true" /> Legal
                {:else}
                  <XCircle size={12} class="mr-1" aria-hidden="true" /> Illegal
                {/if}
              </Badge>
              <Badge tone={currentEval.partnerAccepted ? 'positive' : 'negative'}>
                {currentEval.partnerAccepted ? 'Partner accepts' : 'Partner rejects'}
              </Badge>
            </div>
            <Button
              tone="primary"
              size="sm"
              disabled={!deadline.open ||
                !currentEval.legal ||
                !currentEval.partnerAccepted ||
                !currentEval.acceptedByAll ||
                controller.busy}
              onclick={requestExecuteBuilder}
            >
              Execute trade
            </Button>
          </div>

          {#if currentEval.violations.length > 0}
            <ul class="m-0 list-disc space-y-1 pl-4 text-xs text-[var(--hs-bad)]">
              {#each currentEval.violations as v, i (`${v.code}-${v.teamId ?? ''}-${String(i)}`)}
                <li>{v.message}</li>
              {/each}
            </ul>
          {/if}

          <div class="grid gap-2 text-xs sm:grid-cols-2">
            {#if currentEval.user !== null}
              <div
                class="rounded border border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.55)] p-2.5"
              >
                <span class="hs-kicker block">Your side</span>
                <p class="hs-mono-num m-0 mt-1">
                  Net gain: <strong
                    >{currentEval.user.netGain >= 0 ? '+' : ''}{currentEval.user.netGain.toFixed(
                      1,
                    )}</strong
                  >
                </p>
              </div>
            {/if}
            {#if currentEval.partner !== null}
              <div
                class="rounded border border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.55)] p-2.5"
              >
                <span class="hs-kicker block"
                  >Partner ({gmPersonalityLabel(currentEval.partner.personality)})</span
                >
                <p class="hs-mono-num m-0 mt-1">
                  Net gain: <strong
                    >{currentEval.partner.netGain >= 0
                      ? '+'
                      : ''}{currentEval.partner.netGain.toFixed(1)}</strong
                  >
                  · Needs {currentEval.partner.requiredNetGain.toFixed(1)}
                </p>
                {#each currentEval.partner.vetoes as veto (veto)}
                  <p class="m-0 mt-1 text-[var(--hs-bad)]">{veto}</p>
                {/each}
              </div>
            {/if}
          </div>
        </Panel>
      {/if}

      {#if countersError !== null}
        <Alert tone="danger" title="Counter search failed">{countersError}</Alert>
      {/if}

      {#if counters !== null}
        <Panel as="section" padding="md" class="hs-glass grid min-w-0 gap-2.5">
          <p class="hs-kicker">Counter-offers ({counters.length})</p>
          {#if counters.length === 0}
            <p class="m-0 text-xs text-[var(--hs-muted)]">
              No automatic legal counter-offers found for this package.
            </p>
          {:else}
            {#each counters as c (c.counterId)}
              <div
                class="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.55)] p-3 text-xs"
              >
                <div class="min-w-0 flex-1">
                  <strong class="block">{c.summary}</strong>
                  <p class="m-0 mt-0.5 text-[var(--hs-muted)]">“{c.reason}”</p>
                </div>
                <Button
                  size="sm"
                  tone="secondary"
                  onclick={() => loadProposalIntoBuilder(c.proposal)}
                >
                  Load
                </Button>
              </div>
            {/each}
          {/if}
        </Panel>
      {/if}
    </div>
  {:else}
    <Panel as="section" padding="md" class="hs-glass grid min-w-0 gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="hs-kicker">Incoming rival offers</p>
        <Button size="sm" tone="ghost" onclick={() => void controller.ensureTradeBlock(true)}>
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
        <div class="grid gap-3">
          {#each tradeBlock.incomingOffers as offer (offer.offerId)}
            {@const partner = teamById.get(offer.partnerTeamId)}
            <article
              class="rounded-[0.35rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.55)] p-3.5 text-xs"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  {#if partner}
                    <TeamLogo team={teamIdentityOf(partner)} seasonKey={run.seasonKey} size="xs" />
                  {/if}
                  <strong class="font-display text-lg uppercase">
                    {partner?.displayName ?? offer.partnerTeamId}
                  </strong>
                  <Badge tone={gmPersonalityTone(offer.partnerPersonality)}>
                    {gmPersonalityLabel(offer.partnerPersonality)}
                  </Badge>
                </div>
                <div class="flex gap-2">
                  <Button
                    size="sm"
                    tone="secondary"
                    onclick={() => loadProposalIntoBuilder(offer.proposal)}
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    tone="primary"
                    disabled={!deadline.open || controller.busy}
                    onclick={() => requestExecuteOffer(offer)}
                  >
                    Accept
                  </Button>
                </div>
              </div>
              <p class="m-0 mt-2 italic text-[var(--hs-muted)]">“{offer.reason}”</p>
            </article>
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

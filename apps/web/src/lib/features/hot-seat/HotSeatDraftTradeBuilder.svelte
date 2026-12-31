<script lang="ts">
  import type {
    FranchiseId,
    HotSeatDraftBoardView,
    HotSeatDraftTradePreviewView,
    HotSeatState,
    PlayerId,
    Position,
    TradeProposal,
  } from '@hoop-rush/data-contracts';
  import { Check, Crosshair, Repeat } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TradePieceOptionRow from '#lib/components/basketball/trade/TradePieceOptionRow.svelte';
  import TradeSalaryTotals from '#lib/components/basketball/trade/TradeSalaryTotals.svelte';
  import TradeVerdictBar from '#lib/components/basketball/trade/TradeVerdictBar.svelte';
  import HotSeatTradePackage from './HotSeatTradePackage.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    formatMoneyForScenario,
    frozenAssetIdsOf,
    teamColorsOf,
    teamIdentityOf,
    teamPayrollDollarsOf,
  } from './hot-seat-presentation.js';
  import { flavorMapOf } from './hot-seat-flavor.js';
  import {
    availableTradeSelection,
    draftNightPiecesForTeam,
    draftPickMarketOf,
    draftProspectTargetsAtPosition,
    draftTradeVerdictOf,
    filterDraftTradePieces,
    filterTradePieces,
    formatSignedTradeMoney,
    salaryDeltaToneOf,
    sumTradeSalaries,
    toggleTradePieceId,
    tradeSalaryImpact,
    tradeSelectionLines,
    type DraftPickMarketEntry,
    type DraftTradeQuickFilter,
    type TradePieceOption,
  } from './hot-seat-trade.js';

  type MarketTab = 'live' | 'future';
  type RoundFilter = 'all' | 'first' | 'second';
  type NeedPosition = 'ALL' | Position;

  const QUICK_FILTERS: readonly {
    readonly value: DraftTradeQuickFilter;
    readonly label: string;
  }[] = [
    { value: 'all', label: 'All' },
    { value: 'picks', label: 'Picks' },
    { value: 'PG', label: 'PG' },
    { value: 'SG', label: 'SG' },
    { value: 'SF', label: 'SF' },
    { value: 'PF', label: 'PF' },
    { value: 'C', label: 'C' },
  ];

  const NEED_OPTIONS: readonly { readonly value: NeedPosition; readonly label: string }[] = [
    { value: 'ALL', label: 'Any' },
    { value: 'PG', label: 'PG' },
    { value: 'SG', label: 'SG' },
    { value: 'SF', label: 'SF' },
    { value: 'PF', label: 'PF' },
    { value: 'C', label: 'C' },
  ];

  const ROUND_OPTIONS: readonly { readonly value: RoundFilter; readonly label: string }[] = [
    { value: 'all', label: 'All rounds' },
    { value: 'first', label: '1st round' },
    { value: 'second', label: '2nd round' },
  ];

  let {
    run,
    draftBoard,
  }: {
    run: HotSeatState;
    draftBoard: HotSeatDraftBoardView;
  } = $props();

  const controller = useHotSeatController();

  const scenarioId = $derived(run.header.scenarioId);
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const abbrOf = (teamId: string): string =>
    teamById.get(teamId as FranchiseId)?.abbreviation ?? teamId.slice(0, 3).toUpperCase();
  const playerById = $derived(new Map(run.players.map((p) => [p.playerId, p])));

  const remainingSlots = $derived(draftBoard.order.slice(draftBoard.picks.length));
  const frozenAssetIds = $derived(frozenAssetIdsOf(run));
  const pickMarket = $derived(
    draftPickMarketOf({
      userId: run.userTeamId,
      draftYear: draftBoard.draftYear,
      remainingSlots,
      draftAssets: run.draftAssets,
      frozenAssetIds,
    }),
  );
  const allMarketPicks = $derived([...pickMarket.live, ...pickMarket.future]);
  const marketPickById = $derived(new Map(allMarketPicks.map((pick) => [pick.id, pick])));

  const partnerOptions = $derived(
    run.teams
      .filter((team) => team.teamId !== run.userTeamId)
      .map((team) => ({ teamId: team.teamId as string, label: team.displayName }))
      .sort((left, right) => left.label.localeCompare(right.label)),
  );

  const defaultPartnerId = $derived.by((): string | null => {
    const next = remainingSlots.find((slot) => slot.teamId !== run.userTeamId);
    if (next !== undefined) return next.teamId;
    return partnerOptions[0]?.teamId ?? null;
  });

  let partnerTeamId = $state<string | null>(null);
  const partnerId = $derived(partnerTeamId ?? defaultPartnerId);
  const partnerTeam = $derived(
    partnerId === null ? null : (teamById.get(partnerId as FranchiseId) ?? null),
  );

  let marketTab = $state<MarketTab>('live');
  let marketYear = $state<'all' | number>('all');
  let marketRound = $state<RoundFilter>('all');
  let needPosition = $state<NeedPosition>('ALL');
  let searchQuery = $state('');
  let sendFilter = $state<DraftTradeQuickFilter>('all');
  let recvFilter = $state<DraftTradeQuickFilter>('all');
  let sendPlayerIds = $state<string[]>([]);
  let sendAssetIds = $state<string[]>([]);
  let recvPlayerIds = $state<string[]>([]);
  let recvAssetIds = $state<string[]>([]);

  const flavorByPlayerId = $derived(flavorMapOf(run));
  const piecesFor = (teamId: string): TradePieceOption[] =>
    draftNightPiecesForTeam({
      teamId,
      draftYear: draftBoard.draftYear,
      remainingSlots,
      draftAssets: run.draftAssets,
      players: run.players,
      abbrOf,
      scenarioId,
      flavorByPlayerId,
    });

  const allUserPieces = $derived(piecesFor(run.userTeamId));
  const allPartnerPieces = $derived(partnerId === null ? [] : piecesFor(partnerId));
  const userPieces = $derived(
    filterDraftTradePieces(filterTradePieces(allUserPieces, searchQuery), sendFilter),
  );
  const partnerPieces = $derived(
    filterDraftTradePieces(filterTradePieces(allPartnerPieces, searchQuery), recvFilter),
  );

  const futureYears = $derived(
    [...new Set(pickMarket.future.map((pick) => pick.draftYear))].sort(
      (left, right) => left - right,
    ),
  );
  const marketSource = $derived(
    marketTab === 'live'
      ? pickMarket.live
      : pickMarket.future.filter((pick) => marketYear === 'all' || pick.draftYear === marketYear),
  );
  const marketPicks = $derived(
    marketSource.filter((pick) => {
      if (marketRound === 'all') return true;
      return marketRound === 'first' ? pick.round === 1 : pick.round === 2;
    }),
  );
  const roundCounts = $derived({
    first: marketSource.filter((pick) => pick.round === 1).length,
    second: marketSource.filter((pick) => pick.round === 2).length,
  });
  const needTargets = $derived(
    draftProspectTargetsAtPosition(
      draftBoard.entries,
      needPosition === 'ALL' ? 'all' : needPosition,
      3,
    ),
  );

  const targetedPick = $derived.by((): DraftPickMarketEntry | null => {
    if (recvAssetIds.length !== 1) return null;
    const id = recvAssetIds[0];
    return id === undefined ? null : (marketPickById.get(id) ?? null);
  });

  const proposal = $derived.by((): TradeProposal | null => {
    if (partnerId === null) return null;
    const sent = availableTradeSelection(allUserPieces, sendPlayerIds, sendAssetIds);
    const received = availableTradeSelection(allPartnerPieces, recvPlayerIds, recvAssetIds);
    return {
      sides: [
        { teamId: run.userTeamId, playerIds: sent.playerIds, assetIds: sent.assetIds },
        {
          teamId: partnerId as FranchiseId,
          playerIds: received.playerIds,
          assetIds: received.assetIds,
        },
      ],
    };
  });

  const hasPieces = $derived(
    (proposal?.sides[0]?.playerIds.length ?? 0) + (proposal?.sides[0]?.assetIds.length ?? 0) > 0,
  );
  const hasIncoming = $derived(
    (proposal?.sides[1]?.playerIds.length ?? 0) + (proposal?.sides[1]?.assetIds.length ?? 0) > 0,
  );
  const readyToOffer = $derived(hasPieces && hasIncoming && partnerId !== null);
  const proposalKey = $derived(proposal === null ? '' : JSON.stringify(proposal));

  const sentLines = $derived(
    tradeSelectionLines(allUserPieces, [
      ...(proposal?.sides[0]?.playerIds ?? []),
      ...(proposal?.sides[0]?.assetIds ?? []),
    ]),
  );
  const receivedLines = $derived(
    tradeSelectionLines(allPartnerPieces, [
      ...(proposal?.sides[1]?.playerIds ?? []),
      ...(proposal?.sides[1]?.assetIds ?? []),
    ]),
  );

  const salaryOf = (id: string): number | undefined =>
    playerById.get(id as PlayerId)?.contract.salaryDollars;
  const userPayrollSim = $derived(teamPayrollDollarsOf(run, run.userTeamId));
  const outgoingSalarySim = $derived(
    sumTradeSalaries(proposal?.sides[0]?.playerIds ?? [], salaryOf),
  );
  const incomingSalarySim = $derived(
    sumTradeSalaries(proposal?.sides[1]?.playerIds ?? [], salaryOf),
  );
  const salaryImpact = $derived(
    tradeSalaryImpact(userPayrollSim, outgoingSalarySim, incomingSalarySim),
  );

  // --- debounced preview (mirrors the trade room evaluation pattern) ---
  let preview = $state<HotSeatDraftTradePreviewView | null>(null);
  let previewForKey = $state('');
  let previewBusy = $state(false);
  let previewTimer: ReturnType<typeof setTimeout> | null = null;
  let previewToken = 0;

  function cancelPreview(): void {
    if (previewTimer !== null) {
      clearTimeout(previewTimer);
      previewTimer = null;
    }
    previewToken += 1;
  }

  function schedulePreview(): void {
    cancelPreview();
    if (!readyToOffer || proposal === null) {
      preview = null;
      previewForKey = '';
      previewBusy = false;
      return;
    }
    const key = proposalKey;
    const snapshot = proposal;
    const token = previewToken;
    previewBusy = true;
    previewTimer = setTimeout(() => {
      previewTimer = null;
      void controller
        .evaluateDraftTrade(snapshot)
        .then((result) => {
          if (token !== previewToken) return;
          preview = result;
          previewForKey = result === null ? '' : key;
          previewBusy = false;
        })
        .catch(() => {
          if (token !== previewToken) return;
          preview = null;
          previewForKey = '';
          previewBusy = false;
        });
    }, 220);
  }

  $effect(() => {
    void proposalKey;
    void run.revision;
    schedulePreview();
    return () => cancelPreview();
  });

  const previewCurrent = $derived(preview !== null && previewForKey === proposalKey);
  const verdict = $derived(
    draftTradeVerdictOf({
      hasUserSide: hasPieces,
      hasPartnerSide: hasIncoming,
      busy: controller.busy,
      previewBusy,
      previewCurrent,
      preview,
    }),
  );
  const verdictReasons = $derived(
    previewCurrent && preview !== null && !preview.executable ? preview.reasons.slice(1, 4) : [],
  );
  // Preserve the old gating: only a current, non-executable preview blocks
  // the offer; the engine prices the package on dispatch otherwise.
  const offerBlocked = $derived(
    !readyToOffer || controller.busy || (previewCurrent && preview !== null && !preview.executable),
  );

  function teamNameOf(teamId: string): string {
    return teamById.get(teamId as FranchiseId)?.displayName ?? abbrOf(teamId);
  }

  function teamIdentityFor(teamId: string) {
    const team = teamById.get(teamId as FranchiseId);
    if (team !== undefined) return teamIdentityOf(team);
    const cleaned = teamId
      .replace(/[^A-Za-z]/g, '')
      .slice(0, 3)
      .toUpperCase();
    return {
      teamId: teamId as FranchiseId,
      abbreviation: cleaned || teamId.slice(0, 3).toUpperCase(),
      colors: teamColorsOf(teamId),
    };
  }

  function marketPickStyle(pick: DraftPickMarketEntry): string {
    const colors = teamColorsOf(pick.teamId as FranchiseId);
    return `--pick-primary:${colors.primary};--pick-secondary:${colors.secondary};`;
  }

  function marketPickBadge(pick: DraftPickMarketEntry): string {
    if (pick.source === 'live') return `#${String(pick.pickNumber)}`;
    return `${String(pick.draftYear)} ${pick.round === 1 ? '1st' : '2nd'}`;
  }

  function marketPickMeta(pick: DraftPickMarketEntry): string {
    if (pick.source === 'live') {
      const conveyed =
        pick.originalTeamId !== pick.teamId ? ` · via ${abbrOf(pick.originalTeamId)}` : '';
      return `Round ${String(pick.round)}${conveyed}`;
    }
    return `${pick.round === 1 ? '1st' : '2nd'} round · ${pick.protection}`;
  }

  function marketPickAria(pick: DraftPickMarketEntry): string {
    const title =
      pick.source === 'live'
        ? `Pick #${String(pick.pickNumber)}`
        : `${String(pick.draftYear)} ${pick.round === 1 ? 'first' : 'second'}-round pick`;
    return `${recvAssetIds.includes(pick.id) ? 'Targeting' : 'Target'} ${title}, owned by ${teamNameOf(pick.teamId)}`;
  }

  function pickIdIsSelected(id: string): boolean {
    return recvAssetIds.includes(id);
  }

  function setMarketTab(next: MarketTab): void {
    marketTab = next;
    marketYear = 'all';
    marketRound = 'all';
  }

  function setMarketYear(year: 'all' | number): void {
    marketYear = year;
    marketRound = 'all';
  }

  function roundLabel(value: RoundFilter): string {
    const base = ROUND_OPTIONS.find((option) => option.value === value)?.label ?? 'All rounds';
    if (value === 'all') return `${base} (${String(marketSource.length)})`;
    if (value === 'first') return `1st (${String(roundCounts.first)})`;
    return `2nd (${String(roundCounts.second)})`;
  }

  function targetPick(pick: DraftPickMarketEntry): void {
    if (controller.busy) return;
    partnerTeamId = pick.teamId;
    recvPlayerIds = [];
    recvAssetIds = [pick.id];
    recvFilter = 'all';
    searchQuery = '';
    if (sendPlayerIds.length === 0 && sendAssetIds.length === 0) {
      const openingPick = allUserPieces.find((piece) => piece.kind === 'live-pick');
      if (openingPick !== undefined) {
        if (openingPick.kind === 'player') sendPlayerIds = [openingPick.id];
        else sendAssetIds = [openingPick.id];
      }
    }
  }

  function clearTarget(): void {
    if (targetedPick === null) return;
    recvAssetIds = recvAssetIds.filter((id) => id !== targetedPick.id);
  }

  function resetColumnFilters(): void {
    searchQuery = '';
    sendFilter = 'all';
    recvFilter = 'all';
  }

  function toggleUserPiece(piece: TradePieceOption): void {
    if (piece.locked) return;
    if (piece.kind === 'player') sendPlayerIds = toggleTradePieceId(sendPlayerIds, piece.id);
    else sendAssetIds = toggleTradePieceId(sendAssetIds, piece.id);
  }

  function togglePartnerPiece(piece: TradePieceOption): void {
    if (piece.locked) return;
    if (piece.kind === 'player') recvPlayerIds = toggleTradePieceId(recvPlayerIds, piece.id);
    else recvAssetIds = toggleTradePieceId(recvAssetIds, piece.id);
  }

  function isUserSelected(piece: TradePieceOption): boolean {
    return piece.kind === 'player'
      ? sendPlayerIds.includes(piece.id)
      : sendAssetIds.includes(piece.id);
  }

  function isPartnerSelected(piece: TradePieceOption): boolean {
    return piece.kind === 'player'
      ? recvPlayerIds.includes(piece.id)
      : recvAssetIds.includes(piece.id);
  }

  function changePartner(next: string): void {
    partnerTeamId = next;
    recvPlayerIds = [];
    recvAssetIds = [];
  }

  function clearBuilder(): void {
    sendPlayerIds = [];
    sendAssetIds = [];
    recvPlayerIds = [];
    recvAssetIds = [];
  }

  async function offerPackage(): Promise<void> {
    if (proposal === null || !readyToOffer) return;
    const ok = await controller.dispatch(
      { type: 'execute-hot-seat-draft-trade', proposal },
      { busyLabel: `Offering package to ${partnerTeam?.displayName ?? 'partner'}…` },
    );
    if (ok) clearBuilder();
  }

  const rosterAfterText = $derived.by((): string | null => {
    if (!previewCurrent || preview === null || preview.rosterCountsAfter.length === 0) return null;
    return preview.rosterCountsAfter
      .map(
        (row) =>
          `${row.teamId === run.userTeamId ? 'You' : abbrOf(row.teamId)} ${String(row.standard)} std${row.twoWay > 0 ? ` · ${String(row.twoWay)} two-way` : ''}`,
      )
      .join(' — ');
  });
</script>

<section class="hs-trade-desk" aria-label="Draft-night pick market and trade builder">
  <header class="hs-trade-desk-head">
    <div class="min-w-0">
      <p class="hs-trade-desk-kicker">Draft night · Pick market</p>
      <h3 class="hs-trade-desk-title">Trade for a pick</h3>
      <p class="hs-trade-desk-copy">
        Target a pick from the board, name the position you're after, and see the package priced
        live. Live picks, future firsts, and players can all be moved.
      </p>
    </div>
    <div class="hs-trade-desk-pulse" aria-label="Pick market summary">
      <span><strong>{pickMarket.live.length}</strong> live picks</span>
      <span><strong>{pickMarket.future.length}</strong> future picks</span>
    </div>
  </header>

  <div class="hs-pick-market">
    <div class="hs-market-bar">
      <div class="hs-market-tabs" role="group" aria-label="Pick market window">
        <button
          type="button"
          class="hs-market-tab"
          aria-pressed={marketTab === 'live'}
          onclick={() => setMarketTab('live')}
        >
          This draft
          <span>{pickMarket.live.length}</span>
        </button>
        <button
          type="button"
          class="hs-market-tab"
          aria-pressed={marketTab === 'future'}
          onclick={() => setMarketTab('future')}
        >
          Future picks
          <span>{pickMarket.future.length}</span>
        </button>
      </div>
      <div class="hs-market-rounds" role="group" aria-label="Filter pick round">
        {#each ROUND_OPTIONS as option (option.value)}
          <button
            type="button"
            class="hs-market-round"
            aria-pressed={marketRound === option.value}
            onclick={() => (marketRound = option.value)}
          >
            {roundLabel(option.value)}
          </button>
        {/each}
      </div>
    </div>

    {#if marketTab === 'future' && futureYears.length > 0}
      <div class="hs-market-years" role="group" aria-label="Filter draft year">
        <span class="hs-market-year-label">Year</span>
        <button
          type="button"
          class="hs-market-round"
          aria-pressed={marketYear === 'all'}
          onclick={() => setMarketYear('all')}
        >
          All years
        </button>
        {#each futureYears as year (year)}
          <button
            type="button"
            class="hs-market-round"
            aria-pressed={marketYear === year}
            onclick={() => setMarketYear(year)}
          >
            {year}
          </button>
        {/each}
      </div>
    {/if}

    <div class="hs-market-need">
      <span class="hs-market-need-label">Draft a…</span>
      <div class="hs-market-need-pills" role="group" aria-label="Position of need">
        {#each NEED_OPTIONS as option (option.value)}
          <button
            type="button"
            class="hs-market-need-pill"
            aria-pressed={needPosition === option.value}
            onclick={() => (needPosition = option.value)}
          >
            {option.label}
          </button>
        {/each}
      </div>
      {#if needPosition !== 'ALL' && needTargets.length > 0}
        <div class="hs-market-radar" aria-label={`Top available ${needPosition} prospects`}>
          <span class="hs-market-radar-label">Top available {needPosition}</span>
          {#each needTargets as target, index (target.scouted.prospectId)}
            <span class="hs-market-radar-chip">
              <em>{index + 1}</em>
              <strong>{target.scouted.displayName}</strong>
              <span>{target.scouted.scoutedOverall} OVR</span>
            </span>
          {/each}
        </div>
      {:else if needPosition !== 'ALL'}
        <span class="hs-market-need-hint">No available {needPosition} prospects on the board.</span>
      {:else}
        <span class="hs-market-need-hint">
          Pick a position and the market surfaces the top available prospects there.
        </span>
      {/if}
    </div>

    {#if marketPicks.length === 0}
      <p class="hs-market-empty">
        {marketTab === 'live'
          ? 'No rival picks match this round filter.'
          : 'No tradeable future picks match these filters.'}
      </p>
    {:else}
      <div class="hs-market-grid">
        {#each marketPicks as pick (pick.id)}
          {@const targeted = pickIdIsSelected(pick.id)}
          <button
            type="button"
            class="hs-market-pick"
            data-targeted={targeted ? 'true' : undefined}
            style={marketPickStyle(pick)}
            aria-pressed={targeted}
            aria-label={marketPickAria(pick)}
            disabled={controller.busy}
            onclick={() => targetPick(pick)}
          >
            <span class="hs-market-pick-top">
              <span class="hs-market-pick-badge">{marketPickBadge(pick)}</span>
              <span class="hs-market-pick-logo" aria-hidden="true">
                <TeamLogo team={teamIdentityFor(pick.teamId)} seasonKey={run.seasonKey} size="xs" />
              </span>
              <span class="hs-market-pick-action">
                {#if targeted}
                  <Check size={12} strokeWidth={3} aria-hidden="true" />
                  Targeted
                {:else}
                  <Crosshair size={12} aria-hidden="true" />
                  Target
                {/if}
              </span>
            </span>
            <span class="hs-market-pick-body">
              <strong>{teamNameOf(pick.teamId)}</strong>
              <span>{marketPickMeta(pick)}</span>
            </span>
          </button>
        {/each}
      </div>
    {/if}
  </div>

  {#if targetedPick !== null}
    <div class="hs-trade-targetbar">
      <span class="hs-trade-targetbar-icon" aria-hidden="true">
        <Crosshair size={14} />
      </span>
      <span class="hs-trade-targetbar-copy" role="status">
        <strong>
          Targeting {marketPickBadge(targetedPick)} · {teamNameOf(targetedPick.teamId)}
        </strong>
        <span>
          {#if !hasPieces}
            Add what you're sending to price the package.
          {:else}
            Package updates live below — tweak it until the partner accepts.
          {/if}
        </span>
      </span>
      <Button size="sm" tone="ghost" disabled={controller.busy} onclick={clearTarget}>
        Remove target
      </Button>
    </div>
  {/if}

  <div class="hs-trade-builder-head">
    <Select
      label="Trade partner"
      size="sm"
      class="hs-trade-partner-select"
      value={partnerId ?? ''}
      disabled={controller.busy}
      onchange={(event) => changePartner((event.currentTarget as HTMLSelectElement).value)}
    >
      {#each partnerOptions as option (option.teamId)}
        <option value={option.teamId}>{option.label}</option>
      {/each}
    </Select>
    <FilterBar
      bind:search={searchQuery}
      searchLabel="Filter trade pieces"
      searchPlaceholder="Filter picks and players…"
      countLabel={`${userPieces.length + partnerPieces.length} of ${allUserPieces.length + allPartnerPieces.length} pieces`}
    />
  </div>

  <div class="hs-trade-columns">
    <section class="hs-trade-column" data-side="send" aria-label="Pieces you send">
      <div class="hs-trade-column-head">
        <p class="hs-trade-column-title">
          You send <span>{abbrOf(run.userTeamId)}</span>
        </p>
        <div class="hs-trade-quick" role="group" aria-label="Filter your pieces">
          {#each QUICK_FILTERS as option (option.value)}
            <button
              type="button"
              class="hs-trade-quick-pill"
              aria-pressed={sendFilter === option.value}
              onclick={() => (sendFilter = option.value)}
            >
              {option.label}
            </button>
          {/each}
        </div>
      </div>
      <div class="hs-trade-piece-list">
        {#each userPieces as piece (piece.id)}
          <TradePieceOptionRow
            {piece}
            selected={isUserSelected(piece)}
            disabled={controller.busy}
            onToggle={() => toggleUserPiece(piece)}
          />
        {:else}
          <div class="hs-trade-empty">
            <span>
              {allUserPieces.length === 0
                ? 'No pieces available to send.'
                : 'No pieces on your side match this filter.'}
            </span>
            {#if allUserPieces.length > 0}
              <button type="button" class="hs-trade-empty-reset" onclick={resetColumnFilters}>
                Reset filters
              </button>
            {/if}
          </div>
        {/each}
      </div>
    </section>

    <section class="hs-trade-column" data-side="get" aria-label="Pieces you get">
      <div class="hs-trade-column-head">
        <p class="hs-trade-column-title">
          You get <span>{partnerTeam?.abbreviation ?? '—'}</span>
        </p>
        <div class="hs-trade-quick" role="group" aria-label="Filter partner pieces">
          {#each QUICK_FILTERS as option (option.value)}
            <button
              type="button"
              class="hs-trade-quick-pill"
              aria-pressed={recvFilter === option.value}
              onclick={() => (recvFilter = option.value)}
            >
              {option.label}
            </button>
          {/each}
        </div>
      </div>
      <div class="hs-trade-piece-list">
        {#each partnerPieces as piece (piece.id)}
          <TradePieceOptionRow
            {piece}
            selected={isPartnerSelected(piece)}
            disabled={controller.busy}
            onToggle={() => togglePartnerPiece(piece)}
          />
        {:else}
          <div class="hs-trade-empty">
            <span>
              {allPartnerPieces.length === 0
                ? 'No pieces available from this partner.'
                : 'No partner pieces match this filter.'}
            </span>
            {#if allPartnerPieces.length > 0}
              <button type="button" class="hs-trade-empty-reset" onclick={resetColumnFilters}>
                Reset filters
              </button>
            {/if}
          </div>
        {/each}
      </div>
    </section>
  </div>

  <div class="hs-trade-outcome">
    <div class="hs-trade-package-wrap">
      <HotSeatTradePackage sent={sentLines} received={receivedLines} compact />
    </div>

    <div class="hs-trade-outcome-meta">
      <div class="hs-trade-totals">
        <TradeSalaryTotals
          heading="Salary impact"
          currentLabel={formatMoneyForScenario(salaryImpact.currentSim, scenarioId)}
          projectedLabel={formatMoneyForScenario(salaryImpact.projectedSim, scenarioId)}
          deltaLabel={formatSignedTradeMoney(salaryImpact.deltaSim, scenarioId)}
          deltaTone={salaryDeltaToneOf(salaryImpact.deltaSim)}
        />
      </div>

      <TradeVerdictBar {verdict} reasons={verdictReasons} pending={previewBusy}>
        {#if rosterAfterText !== null}
          <p class="hs-trade-verdict-roster">Rosters after: {rosterAfterText}</p>
        {/if}
      </TradeVerdictBar>

      <div class="hs-trade-actions">
        <Button
          size="sm"
          tone="ghost"
          disabled={controller.busy || (!hasPieces && !hasIncoming)}
          onclick={clearBuilder}
        >
          Clear package
        </Button>
        <Button
          size="sm"
          tone="primary"
          disabled={offerBlocked}
          title={previewCurrent && preview !== null && !preview.executable
            ? (preview.reasons[0] ?? 'Package will not clear')
            : undefined}
          onclick={() => void offerPackage()}
        >
          <Repeat size={13} aria-hidden="true" />
          {targetedPick !== null ? 'Offer for pick' : 'Offer package'}
        </Button>
      </div>
    </div>
  </div>
</section>

<style>
  .hs-trade-desk {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.9rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.55rem;
    background:
      radial-gradient(
        72% 90% at 8% 0%,
        color-mix(in oklab, var(--hs-rim) 14%, transparent),
        transparent 60%
      ),
      linear-gradient(180deg, rgb(19 23 31 / 0.9), rgb(10 12 17 / 0.92));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.045);
  }

  .hs-trade-desk-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.55rem 1rem;
  }

  .hs-trade-desk-kicker {
    margin: 0;
    color: var(--hs-gold-bright);
    font-size: 0.67rem;
    font-weight: 700;
    letter-spacing: 0.065em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hs-trade-desk-title {
    margin: 0.16rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.5rem, 2.2vw, 1.95rem);
    font-weight: 800;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .hs-trade-desk-copy {
    margin: 0.28rem 0 0;
    max-width: 56ch;
    color: var(--hs-muted);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .hs-trade-desk-pulse {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .hs-trade-desk-pulse span {
    display: inline-flex;
    align-items: baseline;
    gap: 0.25rem;
    padding: 0.24rem 0.55rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.5);
    color: var(--hs-muted);
    font-size: 0.65rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .hs-trade-desk-pulse strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 0.9;
  }

  /* --------------------------------------------------------------------------
   * Pick market.
   * ------------------------------------------------------------------------ */
  .hs-pick-market {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    padding: 0.7rem;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 24%, var(--hs-line));
    border-radius: 0.48rem;
    background:
      radial-gradient(
        64% 120% at 100% 0%,
        color-mix(in oklab, var(--hs-gold) 9%, transparent),
        transparent 66%
      ),
      rgb(7 10 14 / 0.62);
  }

  .hs-market-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem 0.75rem;
  }

  .hs-market-tabs,
  .hs-market-rounds,
  .hs-market-years,
  .hs-market-need-pills {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
  }

  .hs-market-year-label {
    margin-right: 0.1rem;
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hs-market-tabs {
    padding: 0.16rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.34rem;
    background: rgb(5 7 11 / 0.6);
  }

  .hs-market-tab {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.3rem 0.62rem;
    border: 0;
    border-radius: 0.24rem;
    background: transparent;
    color: var(--hs-muted);
    font: inherit;
    font-size: 0.73rem;
    font-weight: 700;
    cursor: pointer;
  }

  .hs-market-tab span {
    padding: 0.02rem 0.32rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
    font-weight: 700;
  }

  .hs-market-tab[aria-pressed='true'] {
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  .hs-market-tab[aria-pressed='true'] span {
    background: rgb(9 11 15 / 0.16);
    color: var(--hs-select-ink);
  }

  .hs-market-round,
  .hs-market-need-pill,
  .hs-trade-quick-pill {
    padding: 0.26rem 0.52rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.035);
    color: var(--hs-muted);
    font: inherit;
    font-size: 0.64rem;
    font-weight: 700;
    line-height: 1.2;
    cursor: pointer;
    transition:
      border-color 130ms ease,
      background-color 130ms ease,
      color 130ms ease;
  }

  .hs-market-round:hover,
  .hs-market-need-pill:hover,
  .hs-trade-quick-pill:hover {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }

  .hs-market-round[aria-pressed='true'],
  .hs-market-need-pill[aria-pressed='true'],
  .hs-trade-quick-pill[aria-pressed='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 62%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 17%, transparent);
    color: var(--hs-gold-bright);
  }

  .hs-market-tab:focus-visible,
  .hs-market-round:focus-visible,
  .hs-market-need-pill:focus-visible,
  .hs-trade-quick-pill:focus-visible,
  .hs-market-pick:focus-visible,
  .hs-trade-empty-reset:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-market-need {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.38rem 0.55rem;
    min-width: 0;
  }

  .hs-market-need-label {
    color: var(--hs-muted);
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hs-market-need-hint {
    color: var(--hs-dim);
    font-size: 0.66rem;
    line-height: 1.35;
  }

  .hs-market-radar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
    min-width: 0;
  }

  .hs-market-radar-label {
    color: var(--hs-gold-bright);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-market-radar-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.28rem;
    padding: 0.15rem 0.45rem;
    border: 1px solid rgb(255 255 255 / 0.11);
    border-radius: 0.24rem;
    background: rgb(17 21 28 / 0.8);
    line-height: 1.2;
  }

  .hs-market-radar-chip em {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.55rem;
    font-style: normal;
    font-weight: 700;
  }

  .hs-market-radar-chip strong {
    color: var(--hs-ink);
    font-size: 0.67rem;
    font-weight: 700;
  }

  .hs-market-radar-chip span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
    font-weight: 600;
  }

  .hs-market-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(11.6rem, 100%), 1fr));
    gap: 0.38rem;
    max-height: 12.8rem;
    padding-right: 0.15rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }

  .hs-market-pick {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
    padding: 0.46rem 0.52rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.38rem;
    background: linear-gradient(
      150deg,
      color-mix(in oklab, var(--pick-primary, var(--hs-rim)) 16%, rgb(15 19 26 / 0.94)),
      rgb(8 11 16 / 0.94) 72%
    );
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 130ms ease,
      transform 130ms ease,
      box-shadow 130ms ease;
  }

  .hs-market-pick:hover:not(:disabled) {
    border-color: color-mix(
      in oklab,
      var(--pick-primary, var(--hs-rim)) 62%,
      var(--hs-line-strong)
    );
    transform: translateY(-1px);
  }

  .hs-market-pick[data-targeted='true'] {
    border-color: var(--hs-select);
    background: linear-gradient(
      150deg,
      color-mix(in oklab, var(--hs-select) 22%, rgb(18 18 14 / 0.95)),
      rgb(9 11 14 / 0.95) 76%
    );
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--hs-select) 32%, transparent),
      0 10px 22px -16px color-mix(in oklab, var(--hs-select) 70%, transparent);
  }

  .hs-market-pick:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .hs-market-pick-top {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .hs-market-pick-badge {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    white-space: nowrap;
  }

  .hs-market-pick-logo {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 1.55rem;
    height: 1.55rem;
    border-radius: 999px;
    background: rgb(8 10 14 / 0.55);
  }

  .hs-market-pick-logo :global(.team-logo) {
    width: 1.3rem;
    height: 1.3rem;
  }

  .hs-market-pick-action {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.22rem;
    margin-left: auto;
    padding: 0.14rem 0.38rem;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 999px;
    background: rgb(6 9 13 / 0.52);
    color: var(--hs-muted);
    font-size: 0.58rem;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
  }

  .hs-market-pick:hover:not(:disabled) .hs-market-pick-action {
    border-color: color-mix(in oklab, var(--hs-select) 54%, transparent);
    color: var(--hs-select);
  }

  .hs-market-pick[data-targeted='true'] .hs-market-pick-action {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  .hs-market-pick-body {
    display: grid;
    gap: 0.04rem;
    min-width: 0;
  }

  .hs-market-pick-body strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.72rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-market-pick-body span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.61rem;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-market-empty {
    margin: 0;
    padding: 0.7rem;
    border: 1px dashed var(--hs-line-soft);
    border-radius: 0.38rem;
    color: var(--hs-muted);
    font-size: 0.72rem;
    text-align: center;
  }

  /* Selected target banner. */
  .hs-trade-targetbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.65rem;
    padding: 0.5rem 0.65rem;
    border: 1px solid color-mix(in oklab, var(--hs-select) 48%, var(--hs-line));
    border-radius: 0.4rem;
    background:
      radial-gradient(
        70% 150% at 0% 0%,
        color-mix(in oklab, var(--hs-select) 14%, transparent),
        transparent 70%
      ),
      rgb(9 12 16 / 0.82);
  }

  .hs-trade-targetbar-icon {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 1.8rem;
    height: 1.8rem;
    border-radius: 999px;
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  .hs-trade-targetbar-copy {
    display: grid;
    flex: 1 1 14rem;
    gap: 0.05rem;
    min-width: 0;
  }

  .hs-trade-targetbar-copy strong {
    color: var(--hs-ink);
    font-size: 0.76rem;
    font-weight: 700;
    line-height: 1.25;
  }

  .hs-trade-targetbar-copy span {
    color: var(--hs-muted);
    font-size: 0.66rem;
    line-height: 1.3;
  }

  /* --------------------------------------------------------------------------
   * Builder.
   * ------------------------------------------------------------------------ */
  .hs-trade-builder-head {
    display: grid;
    grid-template-columns: minmax(11rem, 13rem) minmax(0, 1fr);
    align-items: end;
    gap: 0.5rem 0.7rem;
    min-width: 0;
  }

  :global(.hs-trade-partner-select) {
    min-width: 0;
  }

  .hs-trade-builder-head :global(.ui-filter-bar) {
    align-self: end;
    padding-bottom: 0.05rem;
  }

  .hs-trade-columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 0.65rem;
    min-width: 0;
  }

  .hs-trade-column {
    display: grid;
    align-content: start;
    gap: 0.42rem;
    min-width: 0;
    padding: 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.42rem;
    background: rgb(7 10 14 / 0.48);
  }

  .hs-trade-column[data-side='get'] {
    border-color: color-mix(in oklab, var(--hs-select) 24%, var(--hs-line-soft));
    background:
      radial-gradient(
        80% 120% at 100% 0%,
        color-mix(in oklab, var(--hs-select) 7%, transparent),
        transparent 64%
      ),
      rgb(7 10 14 / 0.48);
  }

  .hs-trade-column-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem 0.55rem;
    min-width: 0;
  }

  .hs-trade-column-title {
    margin: 0;
    color: var(--hs-ink);
    font-size: 0.7rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    line-height: 1.2;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-trade-column-title span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-weight: 700;
  }

  .hs-trade-quick {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem;
  }

  .hs-trade-quick-pill {
    padding: 0.2rem 0.42rem;
    font-size: 0.6rem;
  }

  .hs-trade-piece-list {
    display: grid;
    gap: 0.28rem;
    max-height: 18rem;
    padding-right: 0.12rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }

  .hs-trade-empty {
    display: grid;
    justify-items: center;
    gap: 0.35rem;
    padding: 0.85rem 0.7rem;
    border: 1px dashed var(--hs-line-soft);
    border-radius: 0.36rem;
    color: var(--hs-muted);
    font-size: 0.7rem;
    line-height: 1.4;
    text-align: center;
  }

  .hs-trade-empty-reset {
    padding: 0.18rem 0.5rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.64rem;
    font-weight: 700;
    cursor: pointer;
  }

  /* Outcome tray. */
  .hs-trade-outcome {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 0.65rem;
    align-items: start;
    min-width: 0;
  }

  .hs-trade-package-wrap {
    min-width: 0;
    container-type: inline-size;
  }

  .hs-trade-outcome-meta {
    display: grid;
    gap: 0.45rem;
    min-width: 0;
  }

  .hs-trade-totals {
    padding: 0.52rem 0.62rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.42rem;
    background: rgb(8 10 15 / 0.55);
  }

  .hs-trade-verdict-roster {
    margin: 0.3rem 0 0;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-trade-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.45rem;
  }

  @media (max-width: 960px) {
    .hs-trade-outcome {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 700px) {
    .hs-trade-builder-head {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-trade-columns {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-trade-piece-list {
      max-height: 12.5rem;
    }
    .hs-market-grid {
      max-height: 15rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-market-pick {
      transition: none;
    }
  }
</style>

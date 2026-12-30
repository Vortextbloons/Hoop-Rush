<script lang="ts">
  import type {
    FranchiseId,
    HotSeatDraftBoardView,
    HotSeatDraftTradePreviewView,
    HotSeatState,
    PlayerId,
    TradeProposal,
  } from '@hoop-rush/data-contracts';
  import { Repeat } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TradePieceOptionRow from '#lib/components/basketball/trade/TradePieceOptionRow.svelte';
  import TradeSalaryTotals from '#lib/components/basketball/trade/TradeSalaryTotals.svelte';
  import TradeVerdictBar from '#lib/components/basketball/trade/TradeVerdictBar.svelte';
  import HotSeatTradePackage from './HotSeatTradePackage.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import { formatMoneyForScenario, teamPayrollDollarsOf } from './hot-seat-presentation.js';
  import { flavorMapOf } from './hot-seat-flavor.js';
  import {
    availableTradeSelection,
    draftNightPiecesForTeam,
    draftTradeVerdictOf,
    filterTradePieces,
    formatSignedTradeMoney,
    salaryDeltaToneOf,
    sumTradeSalaries,
    toggleTradePieceId,
    tradeSalaryImpact,
    tradeSelectionLines,
    type TradePieceOption,
  } from './hot-seat-trade.js';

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

  let searchQuery = $state('');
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
  const userPieces = $derived(filterTradePieces(allUserPieces, searchQuery));
  const partnerPieces = $derived(filterTradePieces(allPartnerPieces, searchQuery));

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

<section class="hs-trade-desk" aria-label="Draft-night trade builder">
  <div class="hs-trade-desk-head">
    <div class="min-w-0">
      <p class="hs-trade-desk-kicker">Trade desk · draft night</p>
      <h3 class="hs-trade-desk-title">Build a package</h3>
      <p class="hs-trade-desk-copy">
        Live picks, future picks, and players — priced like any other deal. Swap rights and
        no-trade-clause players can't move.
      </p>
    </div>
    <Select
      label="Partner"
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
  </div>

  <FilterBar
    bind:search={searchQuery}
    searchLabel="Filter trade pieces"
    searchPlaceholder="Filter picks and players…"
    countLabel={`${userPieces.length + partnerPieces.length} pieces match`}
  />

  <div class="hs-trade-columns">
    <div class="hs-trade-column" data-side="send">
      <p class="hs-trade-column-title">You send <span>{abbrOf(run.userTeamId)}</span></p>
      <div class="hs-trade-piece-list">
        {#each userPieces as piece (piece.id)}
          <TradePieceOptionRow
            {piece}
            selected={isUserSelected(piece)}
            disabled={controller.busy}
            onToggle={() => toggleUserPiece(piece)}
          />
        {:else}
          <p class="hs-trade-empty">No pieces match.</p>
        {/each}
      </div>
    </div>

    <div class="hs-trade-column" data-side="get">
      <p class="hs-trade-column-title">
        You get <span>{partnerTeam?.abbreviation ?? '—'}</span>
      </p>
      <div class="hs-trade-piece-list">
        {#each partnerPieces as piece (piece.id)}
          <TradePieceOptionRow
            {piece}
            selected={isPartnerSelected(piece)}
            disabled={controller.busy}
            onToggle={() => togglePartnerPiece(piece)}
          />
        {:else}
          <p class="hs-trade-empty">No pieces match.</p>
        {/each}
      </div>
    </div>
  </div>

  <HotSeatTradePackage sent={sentLines} received={receivedLines} compact />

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
      Clear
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
      Offer package
    </Button>
  </div>
</section>

<style>
  .hs-trade-desk {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.8rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.55rem;
    background:
      radial-gradient(
        80% 90% at 8% 0%,
        color-mix(in oklab, var(--hs-rim) 13%, transparent),
        transparent 60%
      ),
      linear-gradient(180deg, rgb(19 23 31 / 0.9), rgb(10 12 17 / 0.92));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.045);
  }

  .hs-trade-desk-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem 0.8rem;
  }

  .hs-trade-desk-kicker {
    margin: 0;
    color: var(--hs-rim-text);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hs-trade-desk-title {
    margin: 0.16rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-trade-desk-copy {
    margin: 0.3rem 0 0;
    max-width: 26rem;
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  :global(.hs-trade-partner-select) {
    min-width: 11rem;
    max-width: 13rem;
  }

  .hs-trade-columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 0.6rem;
    min-width: 0;
  }

  .hs-trade-column {
    display: grid;
    align-content: start;
    gap: 0.4rem;
    min-width: 0;
  }

  .hs-trade-column-title {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hs-trade-column-title span {
    color: var(--hs-ink);
  }

  .hs-trade-piece-list {
    display: grid;
    gap: 0.3rem;
    max-height: 15rem;
    padding-right: 0.15rem;
    overflow-y: auto;
    scrollbar-gutter: stable;
  }

  .hs-trade-empty {
    margin: 0;
    padding: 0.7rem;
    border: 1px dashed var(--hs-line-soft);
    border-radius: 0.4rem;
    color: var(--hs-muted);
    font-size: 0.7rem;
    text-align: center;
  }

  .hs-trade-totals {
    padding: 0.55rem 0.65rem;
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

  @media (max-width: 640px) {
    .hs-trade-columns {
      grid-template-columns: minmax(0, 1fr);
    }

    .hs-trade-piece-list {
      max-height: 12rem;
    }

    :global(.hs-trade-partner-select) {
      max-width: 11rem;
    }
  }
</style>

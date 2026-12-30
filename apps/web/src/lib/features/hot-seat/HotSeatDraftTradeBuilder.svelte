<script lang="ts">
  import type {
    FranchiseId,
    HotSeatDraftBoardView,
    HotSeatDraftTradePreviewView,
    HotSeatPlayer,
    HotSeatState,
    PlayerId,
    TradeProposal,
  } from '@hoop-rush/data-contracts';
  import { Check, Lock, Repeat, Search, Ticket, TriangleAlert, X } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import { assetShortLabel, formatMoneyForScenario } from './hot-seat-presentation.js';

  let {
    run,
    draftBoard,
  }: {
    run: HotSeatState;
    draftBoard: HotSeatDraftBoardView;
  } = $props();

  const controller = useHotSeatController();

  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const abbrOf = (teamId: string): string =>
    teamById.get(teamId as FranchiseId)?.abbreviation ?? teamId.slice(0, 3).toUpperCase();

  interface Piece {
    readonly id: string;
    readonly label: string;
    readonly sub: string;
    readonly group: 'live' | 'future' | 'player' | 'swap';
    readonly playerId?: HotSeatPlayer['playerId'];
    readonly noTrade?: boolean;
    readonly salary?: string;
  }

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

  function matches(piece: Piece): boolean {
    const query = searchQuery.trim().toLowerCase();
    if (query === '') return true;
    return piece.label.toLowerCase().includes(query) || piece.sub.toLowerCase().includes(query);
  }

  function piecesFor(teamId: string): Piece[] {
    const live: Piece[] = remainingSlots
      .filter((slot) => slot.teamId === teamId)
      .map((slot) => ({
        id: slot.pickId,
        label: `#${String(slot.pickNumber)} live pick`,
        sub: `Round ${String(slot.round)}${slot.originalTeamId !== slot.teamId ? ` · ${abbrOf(slot.originalTeamId)} pick` : ''}`,
        group: 'live' as const,
      }));
    const future: Piece[] = run.draftAssets
      .filter(
        (asset) =>
          asset.ownerTeamId === teamId &&
          asset.kind === 'pick' &&
          asset.draftYear > draftBoard.draftYear,
      )
      .sort((left, right) => left.draftYear - right.draftYear || left.round - right.round)
      .map((asset) => ({
        id: asset.pickId,
        label: assetShortLabel(asset, abbrOf),
        sub: `${asset.protection} · ${String(asset.draftYear)}`,
        group: 'future' as const,
      }));
    const swaps: Piece[] = run.draftAssets
      .filter(
        (asset) =>
          asset.ownerTeamId === teamId &&
          asset.kind === 'swap' &&
          asset.draftYear > draftBoard.draftYear,
      )
      .sort((left, right) => left.draftYear - right.draftYear)
      .map((asset) => ({
        id: asset.pickId,
        label: assetShortLabel(asset, abbrOf),
        sub: 'Swap rights stay put on draft night',
        group: 'swap' as const,
      }));
    const players: Piece[] = run.players
      .filter((player) => player.teamId === teamId)
      .sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating)
      .map((player) => ({
        id: player.playerId,
        label: player.displayName,
        sub: `${player.positions.primary} · ${String(Math.round(player.summaryRatings.overallRating))} OVR · ${formatMoneyForScenario(player.contract.salaryDollars, run.header.scenarioId)}`,
        group: 'player' as const,
        playerId: player.playerId,
        noTrade: player.contract.noTradeClause === true,
      }));
    return [...live, ...future, ...swaps, ...players];
  }

  const allUserPieces = $derived(piecesFor(run.userTeamId));
  const allPartnerPieces = $derived(partnerId === null ? [] : piecesFor(partnerId));
  const userPieces = $derived(allUserPieces.filter(matches));
  const partnerPieces = $derived(allPartnerPieces.filter(matches));

  const availableUserIds = $derived(new Set(allUserPieces.map((piece) => piece.id)));
  const availablePartnerIds = $derived(new Set(allPartnerPieces.map((piece) => piece.id)));

  const proposal = $derived.by((): TradeProposal | null => {
    if (partnerId === null) return null;
    return {
      sides: [
        {
          teamId: run.userTeamId,
          playerIds: sendPlayerIds.filter((id): id is PlayerId => availableUserIds.has(id)),
          assetIds: sendAssetIds.filter((id) => availableUserIds.has(id)),
        },
        {
          teamId: partnerId as FranchiseId,
          playerIds: recvPlayerIds.filter((id): id is PlayerId => availablePartnerIds.has(id)),
          assetIds: recvAssetIds.filter((id) => availablePartnerIds.has(id)),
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
  const offerBlocked = $derived(
    !readyToOffer || controller.busy || (previewCurrent && preview !== null && !preview.executable),
  );

  function toggle(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id];
  }

  function toggleUserPiece(piece: Piece): void {
    if (piece.noTrade === true || piece.group === 'swap') return;
    if (piece.group === 'player') sendPlayerIds = toggle(sendPlayerIds, piece.id);
    else sendAssetIds = toggle(sendAssetIds, piece.id);
  }

  function togglePartnerPiece(piece: Piece): void {
    if (piece.noTrade === true || piece.group === 'swap') return;
    if (piece.group === 'player') recvPlayerIds = toggle(recvPlayerIds, piece.id);
    else recvAssetIds = toggle(recvAssetIds, piece.id);
  }

  function isUserSelected(piece: Piece): boolean {
    return piece.group === 'player'
      ? sendPlayerIds.includes(piece.id)
      : sendAssetIds.includes(piece.id);
  }

  function isPartnerSelected(piece: Piece): boolean {
    return piece.group === 'player'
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

  function labelPieces(ids: readonly string[], pieces: readonly Piece[]): string {
    if (ids.length === 0) return 'nothing';
    return ids.map((id) => pieces.find((piece) => piece.id === id)?.label ?? id).join(', ');
  }

  const sendSummary = $derived(
    labelPieces(
      [...(proposal?.sides[0]?.playerIds ?? []), ...(proposal?.sides[0]?.assetIds ?? [])],
      allUserPieces,
    ),
  );
  const getSummary = $derived(
    labelPieces(
      [...(proposal?.sides[1]?.playerIds ?? []), ...(proposal?.sides[1]?.assetIds ?? [])],
      allPartnerPieces,
    ),
  );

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
    <label class="hs-trade-partner">
      <span>Partner</span>
      <select
        aria-label="Trade partner team"
        value={partnerId ?? ''}
        disabled={controller.busy}
        onchange={(event) => changePartner((event.currentTarget as HTMLSelectElement).value)}
      >
        {#each partnerOptions as option (option.teamId)}
          <option value={option.teamId}>{option.label}</option>
        {/each}
      </select>
    </label>
  </div>

  <div class="hs-trade-search">
    <Search size={14} aria-hidden="true" />
    <input
      type="search"
      placeholder="Filter picks and players…"
      aria-label="Filter trade pieces"
      bind:value={searchQuery}
    />
    {#if searchQuery !== ''}
      <button
        type="button"
        class="hs-trade-search-clear"
        onclick={() => (searchQuery = '')}
        aria-label="Clear filter"
      >
        <X size={13} aria-hidden="true" />
      </button>
    {/if}
  </div>

  <div class="hs-trade-columns">
    <div class="hs-trade-column" data-side="send">
      <p class="hs-trade-column-title">You send <span>{abbrOf(run.userTeamId)}</span></p>
      <div class="hs-trade-piece-list">
        {#each userPieces as piece (piece.id)}
          {@const selected = isUserSelected(piece)}
          {@const locked = piece.noTrade === true || piece.group === 'swap'}
          <button
            type="button"
            class="hs-trade-piece"
            data-selected={selected ? 'true' : undefined}
            data-locked={locked ? 'true' : undefined}
            disabled={locked || controller.busy}
            aria-pressed={selected}
            title={piece.noTrade === true
              ? 'No-trade clause — cannot be traded without consent'
              : piece.group === 'swap'
                ? 'Swap rights cannot be traded on draft night'
                : undefined}
            onclick={() => toggleUserPiece(piece)}
          >
            {#if piece.group === 'player' && piece.playerId !== undefined}
              <span class="hs-trade-piece-avatar">
                <PlayerPortrait
                  playerId={piece.playerId}
                  displayName={piece.label}
                  variant="circle"
                />
              </span>
            {:else}
              <span class="hs-trade-piece-avatar" data-pick="true" aria-hidden="true">
                <Ticket size={15} />
              </span>
            {/if}
            <span class="hs-trade-piece-body">
              <strong>{piece.label}</strong>
              <span>{piece.sub}</span>
            </span>
            {#if piece.noTrade === true}
              <span class="hs-trade-lock"><Lock size={12} aria-hidden="true" /> No-trade</span>
            {:else if selected}
              <span class="hs-trade-check"
                ><Check size={12} strokeWidth={3} aria-hidden="true" /></span
              >
            {/if}
          </button>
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
          {@const selected = isPartnerSelected(piece)}
          {@const locked = piece.noTrade === true || piece.group === 'swap'}
          <button
            type="button"
            class="hs-trade-piece"
            data-selected={selected ? 'true' : undefined}
            data-locked={locked ? 'true' : undefined}
            disabled={locked || controller.busy}
            aria-pressed={selected}
            title={piece.noTrade === true
              ? 'No-trade clause — cannot be traded without consent'
              : piece.group === 'swap'
                ? 'Swap rights cannot be traded on draft night'
                : undefined}
            onclick={() => togglePartnerPiece(piece)}
          >
            {#if piece.group === 'player' && piece.playerId !== undefined}
              <span class="hs-trade-piece-avatar">
                <PlayerPortrait
                  playerId={piece.playerId}
                  displayName={piece.label}
                  variant="circle"
                />
              </span>
            {:else}
              <span class="hs-trade-piece-avatar" data-pick="true" aria-hidden="true">
                <Ticket size={15} />
              </span>
            {/if}
            <span class="hs-trade-piece-body">
              <strong>{piece.label}</strong>
              <span>{piece.sub}</span>
            </span>
            {#if piece.noTrade === true}
              <span class="hs-trade-lock"><Lock size={12} aria-hidden="true" /> No-trade</span>
            {:else if selected}
              <span class="hs-trade-check"
                ><Check size={12} strokeWidth={3} aria-hidden="true" /></span
              >
            {/if}
          </button>
        {:else}
          <p class="hs-trade-empty">No pieces match.</p>
        {/each}
      </div>
    </div>
  </div>

  <div class="hs-trade-summary" aria-live="polite">
    <p><span>Send</span> {sendSummary}</p>
    <p><span>Get</span> {getSummary}</p>
  </div>

  <div
    class="hs-trade-verdict"
    data-kind={!readyToOffer
      ? 'idle'
      : previewCurrent && preview !== null && preview.executable
        ? 'accept'
        : previewCurrent && preview !== null
          ? 'reject'
          : 'pricing'}
  >
    {#if !readyToOffer}
      <p>Add at least one piece to each side to price the package.</p>
    {:else if previewBusy && !previewCurrent}
      <p class="hs-trade-verdict-pricing">Pricing the package…</p>
    {:else if previewCurrent && preview !== null && preview.executable}
      <p class="hs-trade-verdict-ok">
        <Check size={14} strokeWidth={3} aria-hidden="true" />
        {partnerTeam?.displayName ?? 'Partner'} accepts — legal package.
      </p>
      {#if rosterAfterText !== null}
        <p class="hs-trade-verdict-roster">Rosters after: {rosterAfterText}</p>
      {/if}
    {:else if previewCurrent && preview !== null}
      <p class="hs-trade-verdict-bad">
        <TriangleAlert size={14} aria-hidden="true" />
        {preview.reasons[0] ?? 'This package will not clear.'}
      </p>
      {#if preview.reasons.length > 1}
        <ul>
          {#each preview.reasons.slice(1, 4) as reason (reason)}
            <li>{reason}</li>
          {/each}
        </ul>
      {/if}
      {#if rosterAfterText !== null}
        <p class="hs-trade-verdict-roster">Rosters after: {rosterAfterText}</p>
      {/if}
    {:else}
      <p>Preview unavailable — the front office will still price it on the offer.</p>
    {/if}
  </div>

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

  .hs-trade-partner {
    display: grid;
    gap: 0.2rem;
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hs-trade-partner select {
    min-height: 2.5rem;
    max-width: 13rem;
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.4rem;
    background: rgb(8 10 15 / 0.8);
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    text-transform: none;
    letter-spacing: normal;
  }

  .hs-trade-partner select:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }

  .hs-trade-search {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-height: 2.5rem;
    padding: 0.3rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.42rem;
    background: rgb(8 10 15 / 0.6);
    color: var(--hs-muted);
  }

  .hs-trade-search input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.8rem;
    outline: none;
  }

  .hs-trade-search-clear {
    display: inline-grid;
    place-items: center;
    width: 1.8rem;
    height: 1.8rem;
    flex: none;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted);
    cursor: pointer;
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

  .hs-trade-piece {
    display: grid;
    grid-template-columns: 2rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    min-height: 2.9rem;
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.4rem;
    background: rgb(8 10 15 / 0.52);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .hs-trade-piece:hover:not(:disabled) {
    border-color: var(--hs-line-strong);
    background: rgb(243 241 235 / 0.055);
  }

  .hs-trade-piece:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }

  .hs-trade-piece[data-selected='true'] {
    border-color: var(--hs-rim);
    background: color-mix(in oklab, var(--hs-rim) 15%, rgb(8 10 15 / 0.7));
  }

  .hs-trade-piece[data-locked='true'] {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .hs-trade-piece-avatar {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: radial-gradient(circle at 38% 26%, #303a4c, #10141c 86%);
    color: var(--hs-gold, #ffda46);
    overflow: hidden;
  }

  .hs-trade-piece-avatar[data-pick='true'] {
    border-radius: 0.35rem;
    border-style: dashed;
  }

  .hs-trade-piece-body {
    display: grid;
    min-width: 0;
    line-height: 1.25;
  }

  .hs-trade-piece-body strong {
    overflow: hidden;
    font-size: 0.76rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-trade-piece-body span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.64rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-trade-check {
    display: inline-grid;
    place-items: center;
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 999px;
    background: var(--hs-rim);
    color: #0b0d12;
  }

  .hs-trade-lock {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--hs-gold-bright, #ffec9e);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    white-space: nowrap;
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

  .hs-trade-summary {
    display: grid;
    gap: 0.15rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.42rem;
    background: rgb(8 10 15 / 0.55);
  }

  .hs-trade-summary p {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--hs-ink);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .hs-trade-summary span {
    color: var(--hs-rim-text);
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-trade-verdict {
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-left-width: 3px;
    border-radius: 0.42rem;
    background: rgb(8 10 15 / 0.45);
    color: var(--hs-muted);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .hs-trade-verdict[data-kind='accept'] {
    border-left-color: var(--hs-good);
    color: #c9f5da;
  }

  .hs-trade-verdict[data-kind='reject'] {
    border-left-color: rgb(239 77 77 / 0.7);
    color: #fecaca;
  }

  .hs-trade-verdict p {
    margin: 0;
  }

  .hs-trade-verdict ul {
    margin: 0.3rem 0 0;
    padding-left: 1.1rem;
  }

  .hs-trade-verdict-ok,
  .hs-trade-verdict-bad {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    font-weight: 600;
  }

  .hs-trade-verdict-ok :global(svg),
  .hs-trade-verdict-bad :global(svg) {
    flex: none;
    margin-top: 0.1rem;
  }

  .hs-trade-verdict-roster {
    margin-top: 0.3rem !important;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-trade-verdict-pricing {
    color: var(--hs-muted);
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

    .hs-trade-partner select {
      max-width: 11rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-trade-piece {
      transition: none;
    }
  }
</style>

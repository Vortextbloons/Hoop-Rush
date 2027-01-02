<script lang="ts">
  import { UNIVERSE_EDITION_FRANCHISES, type HoopRushManifest, type Position, type SeasonDraftCatalog } from '@hoop-rush/data-contracts';
  import Button from '../../components/ui/Button.svelte';
  import Panel from '../../components/ui/Panel.svelte';
  import Alert from '../../components/ui/Alert.svelte';
  import PlayerPortrait from '../../components/basketball/PlayerPortrait.svelte';
  import type { ArcadeController } from '../arcade/arcade-controller.svelte.ts';
  import LineupBoard from '../arcade/LineupBoard.svelte';
  import SlotPickerDialog from '../arcade/SlotPickerDialog.svelte';
  import PrecomputeBanner from '../arcade/PrecomputeBanner.svelte';
  import {
    buildCandidateRows,
    candidatesByVersion,
    filterCandidates,
    occupiedSlots,
    paginate,
    sandboxLineupSlots,
    type CandidateRow,
    type SlotIndex,
  } from '../arcade/arcade-view-models.ts';

  let {
    controller,
    catalog,
    manifest = null,
  }: { controller: ArcadeController; catalog: SeasonDraftCatalog; manifest?: HoopRushManifest | null } = $props();

  const placements = $derived(controller.state?.draft.kind === 'sandbox' ? controller.state.draft.draft.placements : []);
  const byVersion = $derived(candidatesByVersion(catalog));
  const slots = $derived(sandboxLineupSlots(placements, byVersion));
  const occupied = $derived(occupiedSlots(slots));
  const draftedVersions = $derived(new Set(placements.map((p) => p.playerVersionId)));
  const complete = $derived(placements.length === 5);

  let query = $state('');
  let position = $state('');
  let franchiseId = $state('');
  let eraId = $state('');
  let page = $state(0);
  const PAGE_SIZE = 50;
  let pickerOpen = $state(false);
  let picked = $state<CandidateRow | null>(null);

  const eras = $derived(manifest?.eras ?? []);
  const allRows = $derived(buildCandidateRows(catalog));
  const filtered = $derived(
    filterCandidates(
      allRows.filter((r) => !draftedVersions.has(r.playerVersionId)),
      { query, position: (position || null) as Position | null, franchiseId: franchiseId || null, eraId: eraId || null },
    ),
  );
  const paged = $derived(paginate(filtered, page, PAGE_SIZE));

  function resetPage(): void {
    page = 0;
  }
  function openPicker(row: CandidateRow): void {
    picked = row;
    pickerOpen = true;
  }
  function add(slotIndex: SlotIndex): void {
    if (!picked) return;
    const pv = picked.playerVersionId;
    pickerOpen = false;
    void controller.attempt(() => controller.dispatch({ kind: 'sandbox-add', playerVersionId: pv as never, slotIndex }));
  }
</script>

<PrecomputeBanner {controller} />

<Panel as="section" padding="md" aria-label="Sandbox lineup builder">
  <h2 class="font-display text-2xl font-bold uppercase">Build your five</h2>
  <p class="muted">Any peak season, any franchise, any era. Fill PG, SG, SF, PF, and C — players only fit slots they can actually play.</p>

  {#if controller.actionError}
    <Alert tone="danger" title="That move was rejected">{controller.actionError}</Alert>
  {/if}

  <div class="board-wrap">
    <LineupBoard
      {slots}
      busy={controller.busy}
      moveLabel="Move"
      onMove={(slot, target) => {
        if (!slot.playerVersionId) return;
        const pv = slot.playerVersionId;
        const occupiedTarget = placements.some((p) => p.slotIndex === target);
        void controller.attempt(() =>
          controller.dispatch(
            occupiedTarget
              ? { kind: 'sandbox-reorder', playerVersionId: pv as never, slotIndex: target as SlotIndex }
              : { kind: 'sandbox-set-slot', playerVersionId: pv as never, slotIndex: target as SlotIndex },
          ),
        );
      }}
      onRemove={(slot) => {
        if (slot.playerVersionId)
          void controller.attempt(() => controller.dispatch({ kind: 'sandbox-remove', playerVersionId: slot.playerVersionId as never }));
      }}
    />
  </div>

  <div class="lock-row">
    <p>{complete ? 'Lineup complete. Lock it to open the season.' : `${placements.length} of 5 picked — keep going.`}</p>
    <Button
      tone="primary"
      disabled={!complete || controller.busy}
      loading={controller.busy}
      onclick={() => controller.attempt(() => controller.dispatch({ kind: 'sandbox-lock' }))}
    >
      Lock lineup &amp; start season
    </Button>
  </div>

  <h3 class="font-display subhead">Browse all peak seasons</h3>
  <div class="filters">
    <label
      ><span>Search</span><input
        type="search"
        bind:value={query}
        oninput={resetPage}
        placeholder="Player name or season"
        autocomplete="off"
      /></label
    >
    <label>
      <span>Position</span>
      <select bind:value={position} onchange={resetPage}>
        <option value="">All positions</option>
        <option value="PG">PG</option><option value="SG">SG</option><option value="SF">SF</option><option value="PF">PF</option><option
          value="C">C</option
        >
      </select>
    </label>
    <label>
      <span>Franchise</span>
      <select bind:value={franchiseId} onchange={resetPage}>
        <option value="">All franchises</option>
        {#each UNIVERSE_EDITION_FRANCHISES as f (f.franchiseId)}<option value={f.franchiseId}>{f.displayName}</option>{/each}
      </select>
    </label>
    <label>
      <span>Era</span>
      <select bind:value={eraId} onchange={resetPage}>
        <option value="">All eras</option>
        {#each eras as era (era.eraId)}<option value={era.eraId}>{era.label}</option>{/each}
      </select>
    </label>
  </div>
  <p class="muted count">
    {paged.total.toLocaleString()} players{query || position || franchiseId || eraId ? ' match' : ' available'} · page {paged.page + 1} of {paged.pageCount}
  </p>

  {#if paged.pageRows.length === 0}
    <p class="muted">No players match those filters. Clear the search and try again.</p>
  {:else}
    <ul class="pool">
      {#each paged.pageRows as row (row.playerVersionId)}
        {@const legalEmpty = row.legalSlots.filter((s) => !occupied.has(s))}
        <li>
          <button
            type="button"
            class="candidate"
            disabled={legalEmpty.length === 0 || controller.busy}
            onclick={() => openPicker(row)}
            aria-label={`Add ${row.displayName}, ${row.positionsLabel}, overall ${row.overall}, ${row.seasonKey}`}
          >
            <PlayerPortrait
              displayName={row.displayName}
              playerId={row.playerId}
              playerVersionId={row.playerVersionId}
              size="lg"
              decorative
            />
            <span class="cand-main">
              <span class="cand-name">{row.displayName}</span>
              <span class="cand-meta">{row.positionsLabel} · {row.seasonKey} · OVR {row.overall}</span>
              <span class="cand-legal"
                >{legalEmpty.length
                  ? `Fits: ${legalEmpty.map((s) => ['PG', 'SG', 'SF', 'PF', 'C'][s]).join(', ')}`
                  : 'No open legal slot'}</span
              >
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="pager">
    <Button tone="secondary" size="sm" disabled={paged.page === 0} onclick={() => (page = paged.page - 1)}>Previous</Button>
    <span>Page {paged.page + 1} of {paged.pageCount}</span>
    <Button tone="secondary" size="sm" disabled={paged.page >= paged.pageCount - 1} onclick={() => (page = paged.page + 1)}>Next</Button>
  </div>
</Panel>

<SlotPickerDialog bind:open={pickerOpen} candidate={picked} {occupied} busy={controller.busy} onPick={add} />

<style>
  .muted {
    color: var(--color-muted-foreground);
  }
  .board-wrap {
    margin-top: 1rem;
  }
  .subhead {
    margin: 1.5rem 0 0.625rem;
    font-size: 1.0625rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
  }
  .filters label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-weight: 600;
    font-size: 0.875rem;
  }
  .filters input,
  .filters select {
    min-height: var(--ui-control-height-sm);
    min-width: 11rem;
    padding: 0.3125rem 0.625rem;
    border: 1px solid var(--color-line-strong);
    border-radius: var(--ui-control-radius);
    background: var(--color-surface-2);
    color: var(--color-foreground);
  }
  .count {
    font-size: 0.875rem;
  }
  .pool {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
  }
  .candidate {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    text-align: left;
    padding: 0.625rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    background: var(--color-surface-1);
    color: inherit;
    cursor: pointer;
    min-width: 0;
  }
  .candidate:hover:not(:disabled) {
    border-color: var(--mode-accent, var(--color-primary));
  }
  .candidate:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .cand-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .cand-name {
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .cand-meta,
  .cand-legal {
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
  }
  .lock-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.25rem;
    margin-top: 1.25rem;
  }
  .lock-row p {
    flex: 1 1 14rem;
    margin: 0;
    font-weight: 600;
  }
  .pager {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-top: 1rem;
  }
</style>

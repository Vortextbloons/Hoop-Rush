<script lang="ts">
  import type { HoopRushManifest, Position, SeasonDraftCatalog } from '@hoop-rush/data-contracts';
  import Badge from '../../components/ui/Badge.svelte';
  import Button from '../../components/ui/Button.svelte';
  import Panel from '../../components/ui/Panel.svelte';
  import Alert from '../../components/ui/Alert.svelte';
  import PlayerPortrait from '../../components/basketball/PlayerPortrait.svelte';
  import { TeamBadge } from '../../components/basketball/index.ts';
  import type { ArcadeController } from '../arcade/arcade-controller.svelte.ts';
  import LineupBoard from '../arcade/LineupBoard.svelte';
  import SlotPickerDialog from '../arcade/SlotPickerDialog.svelte';
  import PrecomputeBanner from '../arcade/PrecomputeBanner.svelte';
  import {
    classicCandidatesForRoll,
    classicLineupSlots,
    filterCandidates,
    occupiedSlots,
    rollPresentation,
    type CandidateRow,
    type SlotIndex,
  } from '../arcade/arcade-view-models.ts';

  let {
    controller,
    catalog,
    manifest = null,
  }: { controller: ArcadeController; catalog: SeasonDraftCatalog; manifest?: HoopRushManifest | null } = $props();

  const draft = $derived(controller.state?.draft.kind === 'classic' ? controller.state.draft.draft : null);
  const roll = $derived(draft ? rollPresentation(draft, manifest?.eras ?? null) : null);
  const slots = $derived(draft ? classicLineupSlots(draft, catalog) : []);
  const occupied = $derived(occupiedSlots(slots));

  let query = $state('');
  let position = $state('');
  let sort = $state<'overall' | 'name' | 'season'>('overall');
  let pickerOpen = $state(false);
  let picked = $state<CandidateRow | null>(null);

  const pool = $derived.by(() => {
    if (!draft?.roll) return [];
    const rows = classicCandidatesForRoll(catalog, draft.roll.franchiseId, draft.roll.eraId);
    const drafted = new Set<string>(draft.picks.map((p) => p.playerId as string));
    return filterCandidates(
      rows.filter((r) => !drafted.has(r.playerId)),
      { query, position: (position || null) as Position | null, sort },
    );
  });

  function openPicker(row: CandidateRow): void {
    picked = row;
    pickerOpen = true;
  }
  function pick(slotIndex: SlotIndex): void {
    if (!picked) return;
    const playerId = picked.playerId;
    pickerOpen = false;
    void controller.attempt(() => controller.dispatch({ kind: 'classic-pick', playerId: playerId as never, slotIndex }));
  }
</script>

{#if draft && roll}
  <PrecomputeBanner {controller} />

  <Panel as="section" padding="md" aria-label="Classic draft">
    <div class="draft-head">
      <div>
        <p class="round-label">Round {roll.round} of 5 · {roll.pickCount} picked</p>
        <h2 class="font-display text-2xl font-bold uppercase">{roll.headline}</h2>
        {#if roll.franchise}
          <p class="roll-sub">
            <TeamBadge
              franchiseId={roll.franchise.franchiseId}
              abbreviation={roll.franchise.abbreviation}
              displayName={roll.franchise.displayName}
              size="sm"
            />
            {roll.franchise.displayName} ({roll.franchise.abbreviation}){#if roll.franchise.conference}
              · {roll.franchise.conference === 'east' ? 'Eastern' : 'Western'} Conference{/if}
            {#if roll.eraLabel}
              · {roll.eraLabel} era{/if}
          </p>
        {/if}
      </div>
      <div class="rerolls">
        <Badge tone={roll.canRerollFranchise ? 'positive' : 'neutral'}
          >{roll.franchiseRerollSpent ? 'Franchise reroll spent' : 'Franchise reroll ready'}</Badge
        >
        <Badge tone={roll.canRerollEra ? 'positive' : 'neutral'}>{roll.eraRerollSpent ? 'Era reroll spent' : 'Era reroll ready'}</Badge>
      </div>
    </div>

    {#if controller.actionError}
      <Alert tone="danger" title="That move was rejected">{controller.actionError}</Alert>
    {/if}

    {#if !roll.complete}
      <div class="reroll-actions">
        <Button
          tone="secondary"
          size="sm"
          disabled={!roll.canRerollFranchise || controller.busy}
          loading={controller.busy}
          onclick={() => controller.attempt(() => controller.dispatch({ kind: 'classic-reroll', axis: 'franchise' }))}
        >
          Reroll franchise
        </Button>
        <Button
          tone="secondary"
          size="sm"
          disabled={!roll.canRerollEra || controller.busy}
          onclick={() => controller.attempt(() => controller.dispatch({ kind: 'classic-reroll', axis: 'era' }))}
        >
          Reroll era
        </Button>
      </div>
    {/if}

    <h3 class="font-display subhead">Your five so far</h3>
    <LineupBoard
      {slots}
      busy={controller.busy}
      onMove={(slot, target) => {
        if (slot.playerId)
          void controller.attempt(() =>
            controller.dispatch({ kind: 'classic-reposition', playerId: slot.playerId as never, slotIndex: target as SlotIndex }),
          );
      }}
    />

    {#if roll.complete}
      <div class="lock-row">
        <p>Five picked. Lock the lineup to open the season — the CPU games are already precomputed behind the scenes.</p>
        <Button
          tone="primary"
          loading={controller.busy}
          disabled={controller.busy}
          onclick={() => controller.attempt(() => controller.dispatch({ kind: 'classic-lock' }))}
        >
          Lock lineup &amp; start season
        </Button>
      </div>
    {:else}
      <h3 class="font-display subhead">Pick from {roll.headline}</h3>
      <div class="filters">
        <label><span>Search</span><input type="search" bind:value={query} placeholder="Player name" autocomplete="off" /></label>
        <label>
          <span>Position</span>
          <select bind:value={position}>
            <option value="">All positions</option>
            <option value="PG">PG</option><option value="SG">SG</option><option value="SF">SF</option><option value="PF">PF</option><option
              value="C">C</option
            >
          </select>
        </label>
        <label>
          <span>Sort</span>
          <select bind:value={sort}>
            <option value="overall">Best overall</option><option value="name">Name</option><option value="season">Earliest season</option>
          </select>
        </label>
      </div>
      {#if pool.length === 0}
        <p class="muted">No players match. Clear the search or try a reroll.</p>
      {:else}
        <ul class="pool">
          {#each pool as row (row.playerVersionId)}
            {@const legalEmpty = row.legalSlots.filter((s) => !occupied.has(s))}
            <li>
              <button
                type="button"
                class="candidate"
                disabled={legalEmpty.length === 0 || controller.busy}
                onclick={() => openPicker(row)}
                aria-label={`Pick ${row.displayName}, ${row.positionsLabel}, overall ${row.overall}`}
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
                      : 'No open legal slot — reposition first'}</span
                  >
                </span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </Panel>

  <SlotPickerDialog bind:open={pickerOpen} candidate={picked} {occupied} busy={controller.busy} onPick={pick} />
{/if}

<style>
  .draft-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .round-label {
    margin: 0;
    color: var(--color-muted-foreground);
    font-weight: 600;
  }
  .roll-sub {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    margin: 0.375rem 0 0;
    color: var(--color-muted-foreground);
  }
  .rerolls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    align-items: start;
  }
  .reroll-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0.875rem 0;
  }
  .subhead {
    margin: 1.25rem 0 0.625rem;
    font-size: 1.0625rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin-bottom: 0.875rem;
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
  .pool {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
    max-height: 32rem;
    overflow-y: auto;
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
    flex: 1 1 16rem;
    margin: 0;
  }
  .muted {
    color: var(--color-muted-foreground);
  }
</style>

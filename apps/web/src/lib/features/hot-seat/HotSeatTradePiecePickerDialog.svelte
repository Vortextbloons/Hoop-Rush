<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { Check, Plus, Search, Ticket } from '@lucide/svelte';
  import type {
    HotSeatDraftAsset,
    HotSeatPlayer,
    HotSeatState,
    HotSeatTeam,
  } from '@hoop-rush/data-contracts';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import {
    assetShortLabel,
    formatMoneyForScenario,
    teamColorsOf,
    teamIdentityOf,
    themeVarsForRun,
  } from './hot-seat-presentation.js';
  import type { HotSeatPlayerFlavor } from './hot-seat-flavor.js';
  import { tradeBlockTagLabel } from './hot-seat-trade.js';

  let {
    run,
    team,
    roster,
    assets,
    selectedPlayerIds,
    selectedAssetIds,
    playerTagsById = undefined,
    assetTagsById = undefined,
    flavorByPlayerId = undefined,
    frozenAssetIds = undefined,
    abbrOf,
    open,
    initialTab = 'players',
    onOpenChange,
    onTogglePlayer,
    onToggleAsset,
  }: {
    run: HotSeatState;
    team: HotSeatTeam;
    roster: readonly HotSeatPlayer[];
    assets: readonly HotSeatDraftAsset[];
    selectedPlayerIds: readonly string[];
    selectedAssetIds: readonly string[];
    playerTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    assetTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    flavorByPlayerId?: ReadonlyMap<string, HotSeatPlayerFlavor>;
    frozenAssetIds?: ReadonlySet<string> | undefined;
    abbrOf: (id: string) => string;
    open: boolean;
    initialTab?: 'players' | 'assets';
    onOpenChange: (open: boolean) => void;
    onTogglePlayer: (playerId: string) => void;
    onToggleAsset: (assetId: string) => void;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const teamColors = $derived(teamColorsOf(team.teamId));

  let tab = $state<'players' | 'assets'>('players');
  let query = $state('');
  let positionFilter = $state<'all' | 'G' | 'F' | 'C'>('all');
  // A–Z by default: no starters-first wall to scroll past. Overall/salary
  // ordering stays one click away in Sort for value hunting.
  let playerSort = $state<'name' | 'overall' | 'salary' | 'age'>('name');
  let wasOpen = open;
  $effect(() => {
    if (open && !wasOpen) {
      tab = initialTab;
      query = '';
      positionFilter = 'all';
      playerSort = 'name';
    }
    wasOpen = open;
  });

  function positionGroup(primary: string): 'G' | 'F' | 'C' {
    if (primary === 'C') return 'C';
    return primary.includes('G') ? 'G' : 'F';
  }

  function tagsLineOf(player: HotSeatPlayer): string {
    const flavor = flavorByPlayerId?.get(player.playerId) ?? null;
    const parts = [
      flavor?.archetype ?? null,
      flavor?.topTrait ?? null,
      ...(playerTagsById?.get(player.playerId) ?? []).map(tradeBlockTagLabel),
    ].filter((part): part is string => part !== null && part !== '');
    return parts.join(' · ');
  }

  function matchesQuery(text: string): boolean {
    const needle = query.trim().toLowerCase();
    return needle === '' || text.toLowerCase().includes(needle);
  }

  const visiblePlayers = $derived.by(() => {
    const rows = roster.filter((player) => {
      if (positionFilter !== 'all' && positionGroup(player.positions.primary) !== positionFilter) {
        return false;
      }
      const flavor = flavorByPlayerId?.get(player.playerId) ?? null;
      return matchesQuery(
        `${player.displayName} ${player.positions.primary} ${flavor?.archetype ?? ''} ${flavor?.topTrait ?? ''}`,
      );
    });
    return [...rows].sort((a, b) => {
      if (playerSort === 'overall') {
        return b.summaryRatings.overallRating - a.summaryRatings.overallRating;
      }
      if (playerSort === 'salary') {
        return b.contract.salaryDollars - a.contract.salaryDollars;
      }
      if (playerSort === 'age') return a.age - b.age;
      return a.displayName.localeCompare(b.displayName);
    });
  });

  function assetMetaOf(asset: HotSeatDraftAsset): string {
    return `${asset.round === 1 ? '1st' : '2nd'} round · ${asset.draftYear} · ${
      asset.kind === 'swap' ? `Swap vs ${abbrOf(asset.counterpartyTeamId)}` : 'Draft pick'
    } · ${asset.protection}`;
  }

  const visibleAssets = $derived(
    assets
      .filter((asset) => matchesQuery(`${assetShortLabel(asset, abbrOf)} ${assetMetaOf(asset)}`))
      .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );

  const selectedCount = $derived(selectedPlayerIds.length + selectedAssetIds.length);
  const visibleCount = $derived(tab === 'players' ? visiblePlayers.length : visibleAssets.length);
</script>

<DialogShell
  {open}
  {onOpenChange}
  size="xl"
  layout="center"
  zLayer="top"
  closeLabel={`Close ${team.displayName} piece picker`}
  contentClass="hs-root hs-theme hs-piece-picker-dialog"
  overlayClass="hs-dialog-overlay"
>
  {#snippet header()}
    <div
      class="flex min-w-0 items-center gap-3 pr-8"
      data-scenario={run.header.scenarioId}
      style={themeVarsForRun(run)}
    >
      <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="md" />
      <div class="min-w-0">
        <Dialog.Title class="hs-heading m-0">{team.displayName} — pick pieces</Dialog.Title>
        <Dialog.Description class="m-0 mt-0.5 text-xs text-[var(--hs-muted)]">
          Tap a row to add it to the deal. Gold rows are already in.
        </Dialog.Description>
      </div>
    </div>
  {/snippet}

  <div class="grid min-w-0 gap-3" style={themeVarsForRun(run)}>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <SegmentedControl
        label="Piece kind"
        value={tab}
        onchange={(next) => (tab = next)}
        options={[
          { value: 'players', label: `Players (${roster.length})` },
          { value: 'assets', label: `Picks & swaps (${assets.length})` },
        ]}
      />
      {#if tab === 'players'}
        <label class="picker-sort">
          <span>Sort</span>
          <Select
            label="Sort players"
            hideLabel
            size="sm"
            value={playerSort}
            onchange={(event) =>
              (playerSort = event.currentTarget.value as 'name' | 'overall' | 'salary' | 'age')}
          >
            <option value="name">Name A–Z</option>
            <option value="overall">Overall</option>
            <option value="salary">Salary</option>
            <option value="age">Youngest</option>
          </Select>
        </label>
      {/if}
    </div>

    <TextField
      bind:value={query}
      type="search"
      label={tab === 'players' ? 'Search players' : 'Search picks'}
      hideLabel
      placeholder={tab === 'players' ? 'Search players…' : 'Search picks (year, round)…'}
    >
      {#snippet leading()}
        <Search size={15} />
      {/snippet}
    </TextField>

    <div class="flex flex-wrap items-center justify-between gap-2">
      {#if tab === 'players'}
        <SegmentedControl
          label="Position"
          size="sm"
          value={positionFilter}
          onchange={(next) => (positionFilter = next)}
          options={[
            { value: 'all', label: 'All' },
            { value: 'G', label: 'Guards' },
            { value: 'F', label: 'Forwards' },
            { value: 'C', label: 'Centers' },
          ]}
        />
      {:else}
        <span></span>
      {/if}
      <span class="picker-count">
        {visibleCount} shown · {selectedCount} in deal
      </span>
    </div>

    <div
      class="picker-list"
      style={`--team-primary:${teamColors.primary};--team-secondary:${teamColors.secondary};`}
    >
      {#if tab === 'players'}
        {#if visiblePlayers.length === 0}
          <p class="picker-empty">No players match. Clear the search or try another position.</p>
        {:else}
          {#each visiblePlayers as player (player.playerId)}
            {@const selected = selectedPlayerIds.includes(player.playerId)}
            {@const overall = Math.round(player.summaryRatings.overallRating)}
            {@const tagsLine = tagsLineOf(player)}
            <button
              type="button"
              class="picker-row"
              data-selected={selected || undefined}
              aria-pressed={selected}
              aria-label={`${selected ? 'Remove' : 'Add'} ${player.displayName}, ${player.positions.primary}, ${overall} overall, ${formatMoneyForScenario(player.contract.salaryDollars, scenarioId)} salary`}
              onclick={() => onTogglePlayer(player.playerId)}
            >
              <span class="picker-facewrap">
                <span class="picker-face">
                  <PlayerPortrait
                    playerId={player.playerId}
                    displayName={player.displayName}
                    descriptor={player.portrait}
                    variant="cutout"
                    frame="card"
                    eager
                  />
                </span>
                <span class="picker-ring">
                  <RatingRing {overall} size="xs" />
                </span>
              </span>
              <span class="picker-body">
                <strong>{player.displayName}</strong>
                <span class="picker-meta">
                  {player.positions.primary} · Age {player.age} · {formatMoneyForScenario(
                    player.contract.salaryDollars,
                    scenarioId,
                  )} · {player.contract.yearsRemaining}y
                </span>
                {#if tagsLine !== ''}
                  <span class="picker-tags">{tagsLine}</span>
                {/if}
              </span>
              <span class="picker-action" aria-hidden="true">
                {#if selected}
                  <Check size={13} strokeWidth={3} /> In deal
                {:else}
                  <Plus size={13} strokeWidth={2.6} /> Add
                {/if}
              </span>
            </button>
          {/each}
        {/if}
      {:else if visibleAssets.length === 0}
        <p class="picker-empty">
          No picks or swaps match. {assets.length === 0
            ? 'This front office owns no picks.'
            : 'Try another search.'}
        </p>
      {:else}
        {#each visibleAssets as asset (asset.pickId)}
          {@const selected = selectedAssetIds.includes(asset.pickId)}
          {@const frozen = frozenAssetIds?.has(asset.pickId) ?? false}
          {@const assetTags = (assetTagsById?.get(asset.pickId) ?? []).map(tradeBlockTagLabel)}
          <button
            type="button"
            class="picker-row"
            data-selected={selected || undefined}
            aria-pressed={selected}
            aria-label={`${selected ? 'Remove' : 'Add'} ${assetShortLabel(asset, abbrOf)}, ${assetMetaOf(asset)}`}
            onclick={() => onToggleAsset(asset.pickId)}
          >
            <span class="picker-facewrap">
              <span class="picker-face picker-face-pick">
                <Ticket size={22} strokeWidth={2} aria-hidden="true" />
              </span>
            </span>
            <span class="picker-body">
              <strong>{assetShortLabel(asset, abbrOf)}</strong>
              <span class="picker-meta">{assetMetaOf(asset)}</span>
              {#if frozen}
                <span class="picker-tags">Frozen · 2nd apron penalty</span>
              {:else if assetTags.length > 0}
                <span class="picker-tags">{assetTags.join(' · ')}</span>
              {/if}
            </span>
            <span class="picker-action" aria-hidden="true">
              {#if selected}
                <Check size={13} strokeWidth={3} /> In deal
              {:else}
                <Plus size={13} strokeWidth={2.6} /> Add
              {/if}
            </span>
          </button>
        {/each}
      {/if}
    </div>

    <div
      class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hs-line-soft)] pt-3"
    >
      <span class="text-xs font-semibold text-[var(--hs-muted)]">
        {#if selectedCount === 0}
          Nothing in the deal from {team.abbreviation} yet.
        {:else}
          In the deal: {selectedPlayerIds.length} player{selectedPlayerIds.length === 1 ? '' : 's'} ·
          {selectedAssetIds.length} pick{selectedAssetIds.length === 1 ? '' : 's'}
        {/if}
      </span>
      <Button size="sm" tone="primary" onclick={() => onOpenChange(false)}>Done</Button>
    </div>
  </div>
</DialogShell>

<style>
  :global(.ui-dialog-center.hs-piece-picker-dialog) {
    width: min(58rem, calc(100vw - 1.5rem)) !important;
    max-height: 92dvh;
    overflow-y: auto;
  }

  .picker-sort {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .picker-count {
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .picker-list {
    display: grid;
    max-height: 54dvh;
    gap: 0.5rem;
    overflow-y: auto;
    padding-right: 0.2rem;
  }

  .picker-row {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    width: 100%;
    min-height: 4.4rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid color-mix(in oklab, var(--team-primary, var(--hs-rim)) 35%, var(--hs-line));
    border-radius: 0.45rem;
    background: linear-gradient(180deg, rgb(17 21 28 / 0.92), rgb(9 12 16 / 0.8));
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 140ms ease,
      background-color 140ms ease;
  }

  .picker-row:hover {
    border-color: color-mix(in oklab, var(--hs-select) 65%, var(--hs-line));
  }

  .picker-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .picker-row[data-selected='true'] {
    border-color: var(--hs-select);
    background: linear-gradient(180deg, #ffe36e, var(--hs-select));
    color: #171204;
  }

  .picker-facewrap {
    position: relative;
    flex: none;
  }

  .picker-face {
    display: grid;
    place-items: center;
    width: 3.4rem;
    height: 4rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--team-primary, var(--hs-rim)) 48%, transparent);
    border-radius: 0.4rem;
    background: radial-gradient(
      80% 75% at 50% 95%,
      color-mix(in oklab, var(--team-primary, var(--hs-rim)) 30%, transparent),
      rgb(8 10 14 / 0.55) 72%
    );
    color: var(--hs-muted);
  }

  .picker-face :global(.player-portrait) {
    display: block;
    width: 100%;
    height: 100%;
  }

  .picker-face-pick {
    border-style: dashed;
  }

  .picker-ring {
    position: absolute;
    top: -0.3rem;
    right: -0.45rem;
  }

  .picker-body {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 0.14rem;
  }

  .picker-body strong {
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: 0.01em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .picker-meta {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .picker-row[data-selected='true'] .picker-meta {
    color: rgb(21 18 4 / 0.78);
  }

  .picker-tags {
    overflow: hidden;
    color: #ffec9e;
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .picker-row[data-selected='true'] .picker-tags {
    color: rgb(21 18 4 / 0.85);
  }

  .picker-action {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.3rem;
    padding: 0.35rem 0.6rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .picker-row[data-selected='true'] .picker-action {
    border-color: #171204;
    background: #171204;
    color: var(--hs-select);
  }

  .picker-empty {
    margin: 0;
    padding: 1.6rem 0.8rem;
    border: 1px dashed var(--hs-line);
    border-radius: 0.4rem;
    color: var(--hs-muted);
    font-size: 0.78rem;
    font-weight: 600;
    text-align: center;
  }

  @media (max-width: 639px) {
    .picker-row {
      gap: 0.65rem;
      padding: 0.5rem 0.6rem;
    }

    .picker-face {
      width: 2.9rem;
      height: 3.5rem;
    }

    .picker-body strong {
      font-size: 0.95rem;
    }

    .picker-action {
      padding: 0.3rem 0.5rem;
      font-size: 0.62rem;
    }
  }
</style>

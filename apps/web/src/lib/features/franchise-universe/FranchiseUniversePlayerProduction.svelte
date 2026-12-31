<script lang="ts">
  import type {
    UniversePlayer,
    UniversePlayerHealth,
    UniverseState,
  } from '@hoop-rush/data-contracts';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import PlayerStatsSection from '#lib/components/basketball/PlayerStatsSection.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import {
    nextPlayerStatsSort,
    sortPlayerStatRows,
    type PlayerStatsSort,
  } from '#lib/components/player-stats-table.js';
  import { oneDecimal, percentOneDecimal } from '#lib/format.js';
  import type { UniversePlayerFlavor } from './universe-flavor.js';
  import { formatMoneyForScenario } from './universe-presentation.js';
  import {
    buildUniversePlayerProduction,
    universeProductionDefaultSort,
    universeProductionSortModeOf,
    universeProductionSortPresets,
    type UniversePlayerProductionRow,
  } from './universe-team-stats.ts';

  let {
    run,
    players,
    healthPlayers = {},
    flavorByPlayerId = undefined,
    onOpenProfile = undefined,
    note = null,
    ariaLabel = 'Player production',
  }: {
    run: UniverseState;
    players: readonly UniversePlayer[];
    healthPlayers?: Readonly<Record<string, UniversePlayerHealth | undefined>>;
    flavorByPlayerId?: ReadonlyMap<string, UniversePlayerFlavor> | undefined;
    onOpenProfile?: ((playerId: string) => void) | undefined;
    note?: string | null;
    ariaLabel?: string;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const productionRows = $derived(buildUniversePlayerProduction(players, run.season.playerStats));

  // Sort presets own the default (scoring-first); column headers sort any
  // column and toggle direction on repeat clicks.
  let activeSort = $state<PlayerStatsSort>({ ...universeProductionDefaultSort });
  const sortMode = $derived(universeProductionSortModeOf(activeSort));
  const sortOptions = universeProductionSortPresets.map((preset) => ({
    value: preset.mode,
    label: preset.label,
  }));

  function applySortPreset(mode: string): void {
    const preset = universeProductionSortPresets.find((candidate) => candidate.mode === mode);
    if (preset !== undefined) activeSort = { key: preset.key, dir: 'desc' };
  }

  function salaryOf(row: UniversePlayerProductionRow): string {
    return formatMoneyForScenario(row.player.contract.salaryDollars, scenarioId);
  }
  function tsText(row: UniversePlayerProductionRow): string {
    return row.tsPct === null ? '—' : percentOneDecimal(row.tsPct);
  }
  function injuredOf(row: UniversePlayerProductionRow) {
    const health = healthPlayers[row.player.playerId];
    return health !== undefined && health.injuryGamesRemaining > 0 ? health : undefined;
  }

  const columns = $derived([
    {
      key: 'gp',
      label: 'GP',
      value: (row: UniversePlayerProductionRow) => row.line?.gamesPlayed ?? 0,
      sortValue: (row: UniversePlayerProductionRow) => row.line?.gamesPlayed ?? 0,
      align: 'end' as const,
    },
    {
      key: 'min',
      label: 'MIN',
      value: (row: UniversePlayerProductionRow) =>
        row.line === null ? '—' : oneDecimal(row.line.minutesPerGame),
      sortValue: (row: UniversePlayerProductionRow) => row.line?.minutesPerGame ?? -1,
      align: 'end' as const,
      hideBelow: 'sm' as const,
    },
    {
      key: 'pts',
      label: 'PPG',
      value: (row: UniversePlayerProductionRow) =>
        row.line === null ? '—' : oneDecimal(row.line.pointsPerGame),
      sortValue: (row: UniversePlayerProductionRow) => row.line?.pointsPerGame ?? -1,
      align: 'end' as const,
      cellClass: 'ui-stats-value-strong hs-prod-pts-cell',
    },
    {
      key: 'reb',
      label: 'RPG',
      value: (row: UniversePlayerProductionRow) =>
        row.line === null ? '—' : oneDecimal(row.line.reboundsPerGame),
      sortValue: (row: UniversePlayerProductionRow) => row.line?.reboundsPerGame ?? -1,
      align: 'end' as const,
    },
    {
      key: 'ast',
      label: 'APG',
      value: (row: UniversePlayerProductionRow) =>
        row.line === null ? '—' : oneDecimal(row.line.assistsPerGame),
      sortValue: (row: UniversePlayerProductionRow) => row.line?.assistsPerGame ?? -1,
      align: 'end' as const,
    },
    {
      key: 'stl',
      label: 'STL',
      value: (row: UniversePlayerProductionRow) =>
        row.line === null ? '—' : oneDecimal(row.line.stealsPerGame),
      sortValue: (row: UniversePlayerProductionRow) => row.line?.stealsPerGame ?? -1,
      align: 'end' as const,
      hideBelow: 'md' as const,
    },
    {
      key: 'blk',
      label: 'BLK',
      value: (row: UniversePlayerProductionRow) =>
        row.line === null ? '—' : oneDecimal(row.line.blocksPerGame),
      sortValue: (row: UniversePlayerProductionRow) => row.line?.blocksPerGame ?? -1,
      align: 'end' as const,
      hideBelow: 'md' as const,
    },
    {
      key: 'ts',
      label: 'TS%',
      value: (row: UniversePlayerProductionRow) => tsText(row),
      sortValue: (row: UniversePlayerProductionRow) => row.tsPct ?? -1,
      align: 'end' as const,
      cellClass: 'hs-prod-ts-cell',
      hideBelow: 'sm' as const,
    },
    {
      key: 'salary',
      label: 'Salary',
      value: (row: UniversePlayerProductionRow) => salaryOf(row),
      sortValue: (row: UniversePlayerProductionRow) => row.player.contract.salaryDollars,
      align: 'end' as const,
      cellClass: 'hs-prod-salary-cell',
      hideBelow: 'md' as const,
    },
    {
      key: 'ovr',
      label: 'OVR',
      value: (row: UniversePlayerProductionRow) =>
        Math.round(row.player.summaryRatings.overallRating),
      sortValue: (row: UniversePlayerProductionRow) => row.player.summaryRatings.overallRating,
      align: 'center' as const,
    },
  ]);

  const sortedRows = $derived(
    sortPlayerStatRows(
      productionRows,
      columns,
      activeSort,
      (left, right) =>
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        left.player.displayName.localeCompare(right.player.displayName) ||
        left.player.playerId.localeCompare(right.player.playerId),
    ),
  );

  function handleSortChange(column: { key: string }): void {
    activeSort = nextPlayerStatsSort(columns, activeSort, column.key);
  }
</script>

{#snippet injuryBadge(row: UniversePlayerProductionRow)}
  {@const health = injuredOf(row)}
  {#if health !== undefined}
    <span
      class="hs-prod-injury flex-none rounded-full hs-type-micro font-extrabold whitespace-nowrap"
    >
      {health.injurySeverity === 'season-ending'
        ? 'SEASON-ENDING'
        : `OUT ${health.injuryGamesRemaining}G`}
    </span>
  {/if}
{/snippet}

{#if players.length === 0}
  <EmptyState
    surface="none"
    title="No players on this roster"
    message="This team has no rostered players in the current save."
  />
{:else}
  <div
    class="hs-prod"
    style="--ui-stats-line:var(--hs-line);--ui-stats-row-line:var(--hs-line-soft);--ui-stats-muted:var(--hs-muted);--ui-stats-player-width:20rem;"
  >
    <div class="hs-prod-sortbar">
      <span class="hs-prod-sortlabel" aria-hidden="true">Sort by</span>
      <SegmentedControl
        label="Sort players"
        value={sortMode}
        onchange={applySortPreset}
        options={sortOptions}
      />
    </div>
    <PlayerStatsSection
      {ariaLabel}
      surface="none"
      caption="Season player production"
      playerLabel="Player"
      rows={sortedRows}
      {columns}
      rowKey={(row) => row.player.playerId}
      stickyIdentity
      sort={activeSort}
      onSortChange={handleSortChange}
      onrowselected={onOpenProfile !== undefined
        ? (row) => onOpenProfile(row.player.playerId)
        : null}
      {note}
    >
      {#snippet identity(row)}
        {@const player = row.player}
        {@const flavor = flavorByPlayerId?.get(player.playerId) ?? null}
        <span class="ui-stats-player">
          <span class="hs-prod-face">
            <PlayerPortrait
              playerId={player.playerId}
              displayName={player.displayName}
              variant="circle"
            />
          </span>
          <span class="ui-stats-player-text">
            <span class="ui-stats-player-name">
              {player.displayName}
              {@render injuryBadge(row)}
            </span>
            <span
              class="ui-stats-player-meta"
              title={`${player.positions.primary}${flavor !== null ? ` · ${flavor.archetype}` : ''} · Age ${player.age}${flavor?.developmentTell != null ? ` · ${flavor.developmentTell}` : ''} · ${salaryOf(row)}`}
            >
              {player.positions.primary}{#if flavor !== null}
                · {flavor.archetype}{/if} · Age {player.age}{#if flavor?.developmentTellShort != null}
                · {flavor.developmentTellShort}{/if}<span class="hs-prod-salary">
                · {salaryOf(row)}
              </span>
            </span>
          </span>
        </span>
      {/snippet}
      {#snippet cell(row, column)}
        {#if column.key === 'ovr'}
          <RatingRing
            overall={Math.round(row.player.summaryRatings.overallRating)}
            size="sm"
            label={false}
            class="hs-prod-ring"
          />
        {:else}
          {column.value(row)}
        {/if}
      {/snippet}
      {#snippet cards()}
        <ul class="hs-prod-cards" aria-label="Player stats cards">
          {#each sortedRows as row (row.player.playerId)}
            {@const player = row.player}
            {@const line = row.line}
            {@const injured = injuredOf(row) !== undefined}
            <li>
              <Button
                variant="surface"
                class="hs-prod-card"
                disabled={onOpenProfile === undefined}
                aria-label={`Open profile for ${player.displayName}, ${player.positions.primary}, ${Math.round(player.summaryRatings.overallRating)} overall${injured ? ', injured' : ''}`}
                onclick={() => onOpenProfile?.(player.playerId)}
              >
                <span class="hs-prod-card-head">
                  <span class="hs-prod-face">
                    <PlayerPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      variant="circle"
                    />
                  </span>
                  <span class="hs-prod-card-id">
                    <strong>
                      {player.displayName}
                      {@render injuryBadge(row)}
                    </strong>
                    <span>
                      {player.positions.primary} · Age {player.age} · {line?.gamesPlayed ?? 0} GP · {salaryOf(
                        row,
                      )}
                    </span>
                  </span>
                  <span class="hs-prod-card-pts">
                    <span>PTS</span>
                    <strong>{line === null ? '—' : oneDecimal(line.pointsPerGame)}</strong>
                  </span>
                  <RatingRing
                    overall={Math.round(player.summaryRatings.overallRating)}
                    size="sm"
                    label={false}
                    class="hs-prod-ring"
                  />
                </span>
                <span class="hs-prod-card-grid">
                  <span
                    ><em>MIN</em><strong
                      >{line === null ? '—' : oneDecimal(line.minutesPerGame)}</strong
                    ></span
                  >
                  <span
                    ><em>REB</em><strong
                      >{line === null ? '—' : oneDecimal(line.reboundsPerGame)}</strong
                    ></span
                  >
                  <span
                    ><em>AST</em><strong
                      >{line === null ? '—' : oneDecimal(line.assistsPerGame)}</strong
                    ></span
                  >
                  <span
                    ><em>STL</em><strong
                      >{line === null ? '—' : oneDecimal(line.stealsPerGame)}</strong
                    ></span
                  >
                  <span
                    ><em>BLK</em><strong
                      >{line === null ? '—' : oneDecimal(line.blocksPerGame)}</strong
                    ></span
                  >
                  <span><em>TS%</em><strong>{tsText(row)}</strong></span>
                </span>
              </Button>
            </li>
          {/each}
        </ul>
      {/snippet}
    </PlayerStatsSection>
  </div>
{/if}

<style>
  .hs-prod-sortbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.4rem 0.55rem;
    margin-bottom: 0.6rem;
  }
  .hs-prod-sortlabel {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  /* Generous scale: the shared stats table is intentionally compact, so the
     production board (the stats home + team sheets) overrides it larger. */
  .hs-prod :global(.ui-stats-table) {
    min-width: 60rem;
    font-size: 1.02rem;
  }
  .hs-prod :global(.ui-stats-table th),
  .hs-prod :global(.ui-stats-table td) {
    padding: 0.68rem 0.58rem;
  }
  .hs-prod :global(.ui-stats-table thead th) {
    font-size: 0.82rem;
    letter-spacing: 0.09em;
  }
  .hs-prod :global(.ui-stats-sort) {
    min-height: 2.25rem;
    padding: 0.2rem 0.3rem;
    font-size: inherit;
  }
  .hs-prod :global(.ui-stats-player-name) {
    font-size: 1.18rem;
  }
  .hs-prod :global(.ui-stats-player-meta) {
    font-size: 0.78rem;
    letter-spacing: 0.04em;
  }
  .hs-prod :global(td.hs-prod-pts-cell) {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.4rem;
    font-weight: 800;
    line-height: 1;
  }
  .hs-prod :global(td.hs-prod-ts-cell) {
    color: var(--hs-rim-text);
    font-family: var(--hs-font-display);
    font-size: 1.22rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-prod :global(td.hs-prod-salary-cell) {
    color: var(--hs-ink);
    font-weight: 700;
  }
  .hs-prod-face {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-prod-injury {
    padding: 0.1rem 0.35rem;
    background: rgb(239 77 77 / 0.18);
    color: #fca5a5;
    letter-spacing: 0.03em;
    vertical-align: middle;
  }
  /* Salary lives in its own column on wide tables; in the identity meta it
     only appears once that column folds away (<=767px). */
  .hs-prod-salary {
    display: none;
  }
  @media (max-width: 767px) {
    .hs-prod-salary {
      display: inline;
    }
  }
  :global(.hs-prod-ring.ui-rating-ring) {
    width: 2.7rem;
    height: 2.7rem;
    flex: none;
  }
  :global(.hs-prod-ring.ui-rating-ring strong) {
    font-size: 0.95rem;
  }

  /* Mobile cards (shown instead of the table at <=639px). */
  .hs-prod-cards {
    display: grid;
    gap: 0.6rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  :global(.hs-prod-card) {
    display: grid;
    gap: 0.65rem;
    width: 100%;
    padding: 0.8rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 4px solid var(--hs-rim-border);
    border-radius: var(--hs-radius);
    background: var(--hs-surface-well);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;
  }
  :global(.hs-prod-card:active) {
    transform: translateY(1px);
  }
  :global(.hs-prod-card:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  :global(.hs-prod-card:disabled) {
    cursor: default;
  }
  .hs-prod-card-head {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-prod-card-id {
    display: grid;
    flex: 1 1 auto;
    min-width: 0;
    gap: 0.1rem;
  }
  .hs-prod-card-id strong {
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1.1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-prod-card-id > span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
  }
  .hs-prod-card-pts {
    display: grid;
    flex: none;
    justify-items: end;
    text-align: right;
  }
  .hs-prod-card-pts > span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.06em;
  }
  .hs-prod-card-pts strong {
    font-family: var(--hs-font-display);
    font-size: 1.7rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-prod-card-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.4rem;
  }
  .hs-prod-card-grid > span {
    display: grid;
    gap: 0.08rem;
    justify-items: center;
    padding: 0.4rem 0.1rem;
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.04);
  }
  .hs-prod-card-grid em {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.05em;
  }
  .hs-prod-card-grid strong {
    font-size: 0.98rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  /* The larger scale waits for 1280px so the table still fits its panel
     (and the team-sheet dialog) at 1024px laptop widths. */
  @media (min-width: 1280px) {
    .hs-prod :global(.ui-stats-table) {
      font-size: 1.12rem;
    }
    .hs-prod :global(.ui-stats-player-name) {
      font-size: 1.32rem;
    }
    .hs-prod :global(td.hs-prod-pts-cell) {
      font-size: 1.6rem;
    }
    .hs-prod :global(td.hs-prod-ts-cell) {
      font-size: 1.4rem;
    }
    :global(.hs-prod-ring.ui-rating-ring) {
      width: 3rem;
      height: 3rem;
    }
  }
</style>

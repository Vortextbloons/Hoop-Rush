<script lang="ts">
  import type { UniverseLeagueLeaderCategory, UniverseLeaguePlayerStats } from '@hoop-rush/data-contracts';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import SegmentedControl from '../ui/SegmentedControl.svelte';
  import { formatPerGame, formatShootingPct, formatStatValue, sortPlayerStats } from '../../format.ts';
  import type { StatViewMode } from '../../format.ts';

  const CATEGORIES: readonly { value: UniverseLeagueLeaderCategory; label: string }[] = [
    { value: 'points', label: 'Points' },
    { value: 'rebounds', label: 'Rebounds' },
    { value: 'assists', label: 'Assists' },
    { value: 'steals', label: 'Steals' },
    { value: 'blocks', label: 'Blocks' },
    { value: 'threes', label: 'Threes' },
  ];

  let {
    stats,
    category = $bindable<UniverseLeagueLeaderCategory>('points'),
    mode = $bindable<StatViewMode>('perGame'),
    query = $bindable(''),
    teamId = null,
    userTeamId = null,
    limit = null,
    loading = false,
    error = null,
    onselect = undefined,
    class: className = '',
  }: {
    stats: readonly UniverseLeaguePlayerStats[];
    category?: UniverseLeagueLeaderCategory;
    mode?: StatViewMode;
    query?: string;
    teamId?: string | null;
    userTeamId?: string | null;
    limit?: number | null;
    loading?: boolean;
    error?: string | null;
    onselect?: ((participantId: string) => void) | undefined;
    class?: string;
  } = $props();

  const sorted = $derived.by(() => {
    const rows = sortPlayerStats(stats, { category, mode, query, teamId });
    return limit !== null ? rows.slice(0, Math.max(0, limit)) : rows;
  });

  function stat(total: number, games: number): string {
    return formatStatValue(total, games, mode);
  }
</script>

<section aria-label="Player statistics" class={className}>
  <div class="controls">
    <SegmentedControl
      label="Statistic view"
      value={mode}
      options={[
        { value: 'perGame', label: 'Per game' },
        { value: 'totals', label: 'Totals' },
      ]}
      onchange={(value) => (mode = value as StatViewMode)}
    />
    <SegmentedControl
      label="Sort category"
      value={category}
      options={CATEGORIES.map((entry) => ({ value: entry.value, label: entry.label }))}
      onchange={(value) => (category = value as UniverseLeagueLeaderCategory)}
    />
    <label class="search">
      <span class="search-label">Search players</span>
      <input type="search" bind:value={query} placeholder="Player or team" autocomplete="off" />
    </label>
  </div>

  {#if loading}
    <LoadingState title="Loading player stats" message="Aggregating the season so far." variant="text" />
  {:else if error !== null}
    <EmptyState title="Player stats unavailable" message={error} kind="error" focusOnError={false} />
  {:else if sorted.length === 0}
    <EmptyState
      title="No players match"
      message={query.trim() !== ''
        ? `No players match “${query.trim()}”. Try another search.`
        : 'Player stats appear once games have been played.'}
    />
  {:else}
    <div class="table-scroll stats-scroll">
      <table class="stats-table">
        <caption class="sr-only">Player statistics, sorted by {category}, shown {mode === 'perGame' ? 'per game' : 'as totals'}</caption>
        <thead>
          <tr>
            <th scope="col" class="num">#</th>
            <th scope="col" class="sticky-col">Player</th>
            <th scope="col">Team</th>
            <th scope="col" class="num">GP</th>
            <th scope="col" class="num">MIN</th>
            <th scope="col" class="num" data-sort={category === 'points'}>PTS</th>
            <th scope="col" class="num" data-sort={category === 'rebounds'}>REB</th>
            <th scope="col" class="num" data-sort={category === 'assists'}>AST</th>
            <th scope="col" class="num" data-sort={category === 'steals'}>STL</th>
            <th scope="col" class="num" data-sort={category === 'blocks'}>BLK</th>
            <th scope="col" class="num" data-sort={category === 'threes'}>3PM</th>
            <th scope="col" class="num">FG%</th>
          </tr>
        </thead>
        <tbody>
          {#each sorted as row, index (row.participantId)}
            <tr data-user={row.teamId === userTeamId || undefined}>
              <td class="num rank">{index + 1}</td>
              <td class="sticky-col player-cell">
                {#if onselect !== undefined}
                  <button
                    type="button"
                    class="player-button"
                    onclick={() => onselect?.(row.participantId)}
                    aria-label={`View ${row.displayName}`}
                  >
                    {row.displayName}
                  </button>
                {:else}
                  <span class="player-name">{row.displayName}</span>
                {/if}
              </td>
              <td class="team-cell">{row.teamDisplayName}</td>
              <td class="num">{row.gamesPlayed}</td>
              <td class="num">{mode === 'perGame' ? formatPerGame(row.minutes, row.gamesPlayed) : row.minutes}</td>
              <td class="num strong">{stat(row.points, row.gamesPlayed)}</td>
              <td class="num strong">{stat(row.rebounds.total, row.gamesPlayed)}</td>
              <td class="num strong">{stat(row.assists, row.gamesPlayed)}</td>
              <td class="num">{stat(row.steals, row.gamesPlayed)}</td>
              <td class="num">{stat(row.blocks, row.gamesPlayed)}</td>
              <td class="num">{stat(row.threes.made, row.gamesPlayed)}</td>
              <td class="num">{formatShootingPct(row.fieldGoals)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.75rem;
    margin-bottom: 0.875rem;
  }
  .search {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .search-label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--color-muted-foreground);
  }
  .search input {
    min-height: var(--ui-control-height-sm);
    padding: 0.3125rem 0.75rem;
    border: 1px solid var(--color-line-strong);
    border-radius: var(--ui-control-radius);
    background: var(--color-surface-1);
    color: var(--color-foreground);
    font-size: 0.9375rem;
  }
  .stats-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
  }
  .stats-table th {
    padding: 0.5rem 0.625rem;
    border-bottom: 1px solid var(--color-line-strong);
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-align: left;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .stats-table th[data-sort='true'] {
    color: var(--color-foreground);
  }
  .stats-table td {
    padding: 0.5rem 0.625rem;
    border-bottom: 1px solid var(--color-line-soft);
    white-space: nowrap;
  }
  .stats-table .num {
    text-align: right;
  }
  .stats-table tbody tr[data-user] td {
    background: color-mix(in oklab, var(--color-primary) 10%, transparent);
  }
  .rank {
    color: var(--color-muted-foreground);
    font-family: var(--font-display);
    font-weight: 700;
  }
  .sticky-col {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--color-surface-1);
  }
  thead .sticky-col {
    z-index: 2;
  }
  .player-button {
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    text-align: left;
  }
  .player-button:hover {
    text-decoration: underline;
  }
  .player-name {
    font-weight: 600;
  }
  .team-cell {
    color: var(--color-muted-foreground);
  }
  .strong {
    font-weight: 700;
  }
</style>

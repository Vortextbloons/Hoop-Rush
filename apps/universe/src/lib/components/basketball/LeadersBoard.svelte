<script lang="ts">
  import type { UniverseLeagueLeaderCategory, UniverseLeagueLeaderboard, UniverseLeaguePlayerStats } from '@hoop-rush/data-contracts';
  import Badge from '../ui/Badge.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import Panel from '../ui/Panel.svelte';
  import SegmentedControl from '../ui/SegmentedControl.svelte';
  import TeamBadge from './TeamBadge.svelte';
  import { buildLeaders, formatPerGame, leaderCategoryLabel } from '../../format.ts';
  import type { StatViewMode } from '../../format.ts';

  const CATEGORIES: readonly UniverseLeagueLeaderCategory[] = ['points', 'rebounds', 'assists', 'steals', 'blocks', 'threes'];

  let {
    playerStats = undefined,
    leaderboards = undefined,
    category = $bindable<UniverseLeagueLeaderCategory>('points'),
    mode = $bindable<StatViewMode>('perGame'),
    limit = 10,
    userTeamId = null,
    loading = false,
    error = null,
    class: className = '',
  }: {
    /** Raw season stats to derive leaders from, when no projection leaderboards exist. */
    playerStats?: readonly UniverseLeaguePlayerStats[] | undefined;
    leaderboards?: readonly UniverseLeagueLeaderboard[] | undefined;
    category?: UniverseLeagueLeaderCategory;
    mode?: StatViewMode;
    limit?: number;
    userTeamId?: string | null;
    loading?: boolean;
    error?: string | null;
    class?: string;
  } = $props();

  const fromProjection = $derived(leaderboards?.find((entry) => entry.category === category) ?? null);
  const rows = $derived.by(() => {
    if (fromProjection !== null) {
      return fromProjection.entries
        .slice(0, limit)
        .map((entry) => ({
          rank: entry.rank,
          participantId: entry.participantId,
          displayName: entry.displayName,
          teamId: entry.teamId,
          teamDisplayName: entry.teamDisplayName,
          valueLabel: mode === 'perGame' ? formatPerGame(entry.perGame * entry.gamesPlayed, entry.gamesPlayed) : `${entry.total}`,
          gamesPlayed: entry.gamesPlayed,
        }));
    }
    if (playerStats !== undefined) {
      return buildLeaders(playerStats, category, mode, limit).map((entry) => ({
        rank: entry.rank,
        participantId: entry.participantId,
        displayName: entry.displayName,
        teamId: entry.teamId,
        teamDisplayName: entry.teamDisplayName,
        valueLabel: mode === 'perGame' ? formatPerGame(entry.total, entry.gamesPlayed) : `${entry.total}`,
        gamesPlayed: entry.gamesPlayed,
      }));
    }
    return [];
  });
</script>

<Panel as="section" padding="md" class={className} aria-label="League leaders">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <h3 class="font-display text-xl font-bold tracking-tight uppercase">
      {leaderCategoryLabel(category)} leaders
    </h3>
    <SegmentedControl
      label="Leader category"
      value={category}
      options={CATEGORIES.map((entry) => ({ value: entry, label: leaderCategoryLabel(entry) }))}
      onchange={(value) => (category = value as UniverseLeagueLeaderCategory)}
    />
  </div>
  <div class="mt-2">
    <SegmentedControl
      label="Leader view"
      value={mode}
      options={[
        { value: 'perGame', label: 'Per game' },
        { value: 'totals', label: 'Totals' },
      ]}
      onchange={(value) => (mode = value as StatViewMode)}
    />
  </div>

  {#if loading}
    <LoadingState title="Loading leaders" variant="text" />
  {:else if error !== null}
    <EmptyState title="Leaders unavailable" message={error} kind="error" focusOnError={false} surface="none" />
  {:else if rows.length === 0}
    <EmptyState title="No leaders yet" message="The leaderboard fills in as games are played." surface="none" />
  {:else}
    <ol class="leader-list">
      {#each rows as row (row.participantId)}
        <li class="leader-row" data-user={row.teamId === userTeamId || undefined}>
          <span class="rank text-stat" aria-label={`Rank ${row.rank}`}>{row.rank}</span>
          <TeamBadge franchiseId={row.teamId} displayName={row.teamDisplayName} size="sm" />
          <span class="leader-id">
            <span class="leader-name">{row.displayName}</span>
            <span class="leader-team">{row.teamDisplayName}</span>
          </span>
          {#if row.teamId === userTeamId}<Badge tone="primary">You</Badge>{/if}
          <span class="leader-value text-stat">
            {row.valueLabel}
            <span class="leader-per">{mode === 'perGame' ? 'per game' : 'total'}</span>
          </span>
        </li>
      {/each}
    </ol>
  {/if}
</Panel>

<style>
  .leader-list {
    list-style: none;
    margin: 0.875rem 0 0;
    padding: 0;
  }
  .leader-row {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 0.5rem 0.25rem;
    border-bottom: 1px solid var(--color-line-soft);
  }
  .leader-row:last-child {
    border-bottom: 0;
  }
  .leader-row[data-user] {
    background: color-mix(in oklab, var(--color-primary) 8%, transparent);
  }
  .rank {
    min-width: 1.5rem;
    color: var(--color-muted-foreground);
    font-size: 1.125rem;
    font-weight: 800;
    text-align: center;
  }
  .leader-id {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }
  .leader-name {
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .leader-team {
    overflow: hidden;
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .leader-value {
    display: flex;
    align-items: baseline;
    gap: 0.375rem;
    font-size: 1.25rem;
    font-weight: 800;
    white-space: nowrap;
  }
  .leader-per {
    color: var(--color-muted-foreground);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    font-weight: 600;
  }
</style>

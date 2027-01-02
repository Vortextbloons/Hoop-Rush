<script lang="ts">
  import type { UniverseLeagueTeamStats } from '@hoop-rush/data-contracts';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import SegmentedControl from '../ui/SegmentedControl.svelte';
  import TeamBadge from './TeamBadge.svelte';
  import { formatPerGame, formatRecord, formatSigned, formatShootingPct, formatStatValue } from '../../format.ts';
  import type { StatViewMode } from '../../format.ts';

  let {
    stats,
    mode = $bindable<StatViewMode>('perGame'),
    userTeamId = null,
    loading = false,
    error = null,
    class: className = '',
  }: {
    stats: readonly UniverseLeagueTeamStats[];
    mode?: StatViewMode;
    userTeamId?: string | null;
    loading?: boolean;
    error?: string | null;
    class?: string;
  } = $props();

  const sorted = $derived(
    stats
      .slice()
      .sort((a, b) => b.pointDifferential - a.pointDifferential || b.wins - a.wins || a.displayName.localeCompare(b.displayName)),
  );

  function stat(total: number, games: number): string {
    return formatStatValue(total, games, mode);
  }
</script>

<section aria-label="Team statistics" class={className}>
  <div class="mb-3">
    <SegmentedControl
      label="Team statistic view"
      value={mode}
      options={[
        { value: 'perGame', label: 'Per game' },
        { value: 'totals', label: 'Totals' },
      ]}
      onchange={(value) => (mode = value as StatViewMode)}
    />
  </div>

  {#if loading}
    <LoadingState title="Loading team stats" variant="text" />
  {:else if error !== null}
    <EmptyState title="Team stats unavailable" message={error} kind="error" focusOnError={false} />
  {:else if sorted.length === 0}
    <EmptyState title="No team stats yet" message="Team totals appear once games have been played." />
  {:else}
    <div class="table-scroll">
      <table class="team-stats-table">
        <caption class="sr-only">Team statistics shown {mode === 'perGame' ? 'per game' : 'as totals'}</caption>
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col" class="num">W-L</th>
            <th scope="col" class="num">PTS</th>
            <th scope="col" class="num">REB</th>
            <th scope="col" class="num">AST</th>
            <th scope="col" class="num">STL</th>
            <th scope="col" class="num">BLK</th>
            <th scope="col" class="num">FG%</th>
            <th scope="col" class="num">3P%</th>
            <th scope="col" class="num">FT%</th>
            <th scope="col" class="num">Diff</th>
          </tr>
        </thead>
        <tbody>
          {#each sorted as row (row.teamId)}
            <tr data-user={row.teamId === userTeamId || row.isUserTeam || undefined}>
              <td>
                <span class="team-cell">
                  <TeamBadge franchiseId={row.teamId} abbreviation={row.abbreviation} displayName={row.displayName} size="sm" />
                  <span>{row.displayName}</span>
                </span>
              </td>
              <td class="num">{formatRecord(row.wins, row.losses)}</td>
              <td class="num strong">{stat(row.pointsFor, row.gamesPlayed)}</td>
              <td class="num">{stat(row.rebounds.total, row.gamesPlayed)}</td>
              <td class="num">{stat(row.assists, row.gamesPlayed)}</td>
              <td class="num">{stat(row.steals, row.gamesPlayed)}</td>
              <td class="num">{stat(row.blocks, row.gamesPlayed)}</td>
              <td class="num">{formatShootingPct(row.fieldGoals)}</td>
              <td class="num">{formatShootingPct(row.threes)}</td>
              <td class="num">{formatShootingPct(row.freeThrows)}</td>
              <td class="num strong"
                >{mode === 'perGame'
                  ? row.gamesPlayed > 0
                    ? formatPerGame(row.pointDifferential, row.gamesPlayed).replace(/^-?0\.0$/, '0.0')
                    : '—'
                  : formatSigned(row.pointDifferential)}</td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  .team-stats-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
  }
  .team-stats-table th {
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
  .team-stats-table td {
    padding: 0.5rem 0.625rem;
    border-bottom: 1px solid var(--color-line-soft);
    white-space: nowrap;
  }
  .team-stats-table .num {
    text-align: right;
  }
  .team-stats-table tbody tr[data-user] td {
    background: color-mix(in oklab, var(--color-primary) 10%, transparent);
    font-weight: 600;
  }
  .team-cell {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }
  .strong {
    font-weight: 700;
  }
</style>

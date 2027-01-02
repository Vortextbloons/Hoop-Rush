<script lang="ts">
  import type { UniverseLeagueStandingRow } from '@hoop-rush/data-contracts';
  import Badge from '../ui/Badge.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import TeamBadge from './TeamBadge.svelte';
  import { conferenceLeaders, formatGamesBehind, formatRecord, formatSigned, formatWinPct, gamesBehind } from '../../format.ts';

  let {
    east = undefined,
    west = undefined,
    rows = undefined,
    userTeamId = null,
    selectedTeamId = null,
    playoffCutoff = 8,
    loading = false,
    error = null,
    title = 'Standings',
    onselect = undefined,
    class: className = '',
  }: {
    east?: readonly UniverseLeagueStandingRow[] | undefined;
    west?: readonly UniverseLeagueStandingRow[] | undefined;
    /** Single-table alternative to east/west. */
    rows?: readonly UniverseLeagueStandingRow[] | undefined;
    userTeamId?: string | null;
    selectedTeamId?: string | null;
    playoffCutoff?: number;
    loading?: boolean;
    error?: string | null;
    title?: string;
    onselect?: ((teamId: string) => void) | undefined;
    class?: string;
  } = $props();

  interface TableGroup {
    key: string;
    label: string;
    rows: UniverseLeagueStandingRow[];
  }

  const groups = $derived.by<TableGroup[]>(() => {
    if (east !== undefined || west !== undefined) {
      const out: TableGroup[] = [];
      if (east !== undefined) out.push({ key: 'east', label: 'Eastern Conference', rows: sortRows(east) });
      if (west !== undefined) out.push({ key: 'west', label: 'Western Conference', rows: sortRows(west) });
      return out;
    }
    if (rows !== undefined) return [{ key: 'all', label: title, rows: sortRows(rows) }];
    return [];
  });

  const allRows = $derived(groups.flatMap((group) => group.rows));
  const leaders = $derived(conferenceLeaders(allRows));
  const isEmpty = $derived(!loading && error === null && allRows.length === 0);

  function sortRows(input: readonly UniverseLeagueStandingRow[]): UniverseLeagueStandingRow[] {
    return input.slice().sort((a, b) => a.seed - b.seed || a.teamId.localeCompare(b.teamId));
  }

  function rowLabel(row: UniverseLeagueStandingRow): string {
    const parts = [`${row.displayName}`, `${formatRecord(row.wins, row.losses)}`];
    if (row.isUserTeam || row.teamId === userTeamId) parts.push('your team');
    return parts.join(', ');
  }
</script>

<section class={className} aria-label={title}>
  {#if loading}
    <LoadingState title="Loading standings" message="Fetching the latest table." variant="text" />
  {:else if error !== null}
    <EmptyState title="Standings unavailable" message={error} kind="error" focusOnError={false} />
  {:else if isEmpty}
    <EmptyState title="No standings yet" message="Standings appear once games have been played." />
  {:else}
    {#each groups as group (group.key)}
      <div class="standings-group">
        {#if groups.length > 1}
          <h3 class="font-display mb-2 text-lg font-bold tracking-tight uppercase">{group.label}</h3>
        {/if}
        <div class="table-scroll standings-scroll">
          <table class="standings-table">
            <caption class="sr-only">{group.label} standings</caption>
            <thead>
              <tr>
                <th scope="col" class="num">#</th>
                <th scope="col">Team</th>
                <th scope="col" class="num">W-L</th>
                <th scope="col" class="num">PCT</th>
                <th scope="col" class="num">GB</th>
                <th scope="col" class="num">Conf</th>
                <th scope="col" class="num">Diff</th>
              </tr>
            </thead>
            <tbody>
              {#each group.rows as row (row.teamId)}
                {@const leader = leaders.get(row.conference)}
                {@const isUser = row.isUserTeam || row.teamId === userTeamId}
                {@const isSelected = selectedTeamId === row.teamId}
                {@const confRecord = formatRecord(row.conferenceWins, row.conferenceLosses)}
                <tr
                  data-user={isUser || undefined}
                  data-selected={isSelected || undefined}
                  data-cutoff={row.seed === playoffCutoff + 1 || undefined}
                >
                  <td class="num seed">{row.seed}</td>
                  <td>
                    <span class="team-cell">
                      <TeamBadge franchiseId={row.teamId} abbreviation={row.abbreviation} displayName={row.displayName} size="sm" />
                      {#if onselect !== undefined}
                        <button
                          type="button"
                          class="team-button"
                          aria-pressed={isSelected}
                          aria-label={`View ${rowLabel(row)}`}
                          onclick={() => onselect?.(row.teamId)}
                        >
                          {row.displayName}
                        </button>
                      {:else}
                        <span class="team-name">{row.displayName}</span>
                      {/if}
                      {#if isUser}<Badge tone="primary">You</Badge>{/if}
                      {#if row.qualified}<span class="sr-only">(playoff position)</span>{/if}
                    </span>
                  </td>
                  <td class="num">{formatRecord(row.wins, row.losses)}</td>
                  <td class="num">{formatWinPct(row.winPct, row.gamesPlayed)}</td>
                  <td class="num">{leader ? formatGamesBehind(gamesBehind(row, leader)) : '—'}</td>
                  <td class="num">{confRecord}</td>
                  <td class="num">{formatSigned(row.pointDifferential)}</td>
                </tr>
                {#if row.seed === playoffCutoff && playoffCutoff > 0 && group.rows.length > playoffCutoff}
                  <tr class="cutoff-row" aria-hidden="true">
                    <td colspan="7"><span class="cutoff-label">Playoff cutoff</span></td>
                  </tr>
                {/if}
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    {/each}
    <p class="mt-2 text-xs text-muted-foreground">
      GB is games behind the conference leader. The line marks the playoff cutoff at seed {playoffCutoff}.
    </p>
  {/if}
</section>

<style>
  .standings-group + .standings-group {
    margin-top: 1.5rem;
  }
  .standings-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
  }
  .standings-table th {
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--color-line-strong);
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-align: left;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .standings-table td {
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--color-line-soft);
    white-space: nowrap;
  }
  .standings-table .num {
    text-align: right;
  }
  .standings-table th.num {
    text-align: right;
  }
  .standings-table tbody tr[data-user] td {
    background: color-mix(in oklab, var(--color-primary) 10%, transparent);
    font-weight: 600;
  }
  .standings-table tbody tr[data-selected] td {
    background: color-mix(in oklab, var(--mode-accent, var(--color-primary)) 14%, transparent);
  }
  .seed {
    color: var(--color-muted-foreground);
    font-family: var(--font-display);
    font-weight: 700;
  }
  .team-cell {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }
  .team-name,
  .team-button {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .team-button {
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    text-align: left;
  }
  .team-button:hover {
    text-decoration: underline;
  }
  .cutoff-row td {
    padding: 0.25rem 0.75rem;
    border-bottom: 2px solid var(--color-line-strong);
    background: var(--color-surface-2);
  }
  .cutoff-label {
    color: var(--color-muted-foreground);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
</style>

<script lang="ts">
  import type { UniverseLeaguePlayerStats, UniverseLeagueTeam, UniverseParticipant } from '@hoop-rush/data-contracts';
  import Badge from '../ui/Badge.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import { formatPerGame } from '../../format.ts';

  let {
    team = null,
    participants = undefined,
    stats = undefined,
    starterIds = undefined,
    isUserTeam = undefined,
    loading = false,
    error = null,
    class: className = '',
  }: {
    team?: UniverseLeagueTeam | null;
    /** Standalone participant list when no full team lock is available. */
    participants?: readonly UniverseParticipant[] | undefined;
    stats?: readonly UniverseLeaguePlayerStats[] | undefined;
    starterIds?: ReadonlySet<string> | readonly string[] | undefined;
    isUserTeam?: boolean | undefined;
    loading?: boolean;
    error?: string | null;
    class?: string;
  } = $props();

  const roster = $derived(participants ?? team?.participants ?? []);
  const starters = $derived.by<ReadonlySet<string>>(() => {
    if (starterIds !== undefined) return new Set(starterIds);
    if (team !== null) return new Set(team.lineup.assignments.map((assignment) => assignment.playerId));
    return new Set<string>();
  });
  const statsByParticipant = $derived(new Map((stats ?? []).map((row) => [row.participantId, row])));
  const userTeam = $derived(isUserTeam ?? team?.isUserTeam ?? false);
  const ordered = $derived(
    roster.slice().sort((a, b) => {
      const aStart = starters.has(a.participantId) ? 0 : 1;
      const bStart = starters.has(b.participantId) ? 0 : 1;
      if (aStart !== bStart) return aStart - bStart;
      const aSlot = team?.lineup.assignments.find((assignment) => assignment.playerId === a.participantId)?.slotIndex ?? 99;
      const bSlot = team?.lineup.assignments.find((assignment) => assignment.playerId === b.participantId)?.slotIndex ?? 99;
      if (aSlot !== bSlot) return aSlot - bSlot;
      return a.displayName.localeCompare(b.displayName);
    }),
  );

  function positionLabel(participant: UniverseParticipant): string {
    return participant.player.positions.join('/');
  }
</script>

<section aria-label="Roster" class={className}>
  {#if loading}
    <LoadingState title="Loading roster" variant="text" />
  {:else if error !== null}
    <EmptyState title="Roster unavailable" message={error} kind="error" focusOnError={false} />
  {:else if ordered.length === 0}
    <EmptyState title="No roster yet" message="Players appear here once the roster is locked." />
  {:else}
    <div class="table-scroll">
      <table class="roster-table">
        <caption class="sr-only">
          {team?.displayName ?? 'Team'} roster{userTeam ? ', your team' : ''}
        </caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Pos</th>
            {#if stats !== undefined}
              <th scope="col" class="num">GP</th>
              <th scope="col" class="num">PTS/G</th>
              <th scope="col" class="num">REB/G</th>
              <th scope="col" class="num">AST/G</th>
            {:else}
              <th scope="col" class="num">OVR</th>
            {/if}
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {#each ordered as participant (participant.participantId)}
            {@const isStarter = starters.has(participant.participantId)}
            {@const line = statsByParticipant.get(participant.participantId)}
            <tr data-starter={isStarter || undefined} data-user-team={userTeam || undefined}>
              <td class="player-name">{participant.displayName}</td>
              <td>{positionLabel(participant)}</td>
              {#if stats !== undefined}
                <td class="num">{line?.gamesPlayed ?? 0}</td>
                <td class="num">{line ? formatPerGame(line.points, line.gamesPlayed) : '—'}</td>
                <td class="num">{line ? formatPerGame(line.rebounds.total, line.gamesPlayed) : '—'}</td>
                <td class="num">{line ? formatPerGame(line.assists, line.gamesPlayed) : '—'}</td>
              {:else}
                <td class="num">{participant.player.overall ?? '—'}</td>
              {/if}
              <td>
                {#if isStarter}<Badge tone="primary">Starter</Badge>{:else}<span class="bench">Bench</span>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  .roster-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
  }
  .roster-table th {
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--color-line-strong);
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-align: left;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .roster-table td {
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--color-line-soft);
    white-space: nowrap;
  }
  .roster-table .num {
    text-align: right;
  }
  .roster-table tbody tr[data-starter] td {
    background: color-mix(in oklab, var(--mode-accent, var(--color-primary)) 9%, transparent);
  }
  .player-name {
    font-weight: 600;
  }
  .bench {
    color: var(--color-muted-foreground);
    font-size: 0.875rem;
  }
</style>

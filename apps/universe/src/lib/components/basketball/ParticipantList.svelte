<script lang="ts">
  import type { UniverseLeaguePlayerStats, UniverseParticipant } from '@hoop-rush/data-contracts';
  import RosterTable from './RosterTable.svelte';

  let {
    participants,
    stats = undefined,
    starterIds = undefined,
    isUserTeam = undefined,
    loading = false,
    error = null,
    class: className = '',
  }: {
    participants: readonly UniverseParticipant[];
    stats?: readonly UniverseLeaguePlayerStats[] | undefined;
    starterIds?: ReadonlySet<string> | readonly string[] | undefined;
    isUserTeam?: boolean | undefined;
    loading?: boolean;
    error?: string | null;
    class?: string;
  } = $props();
</script>

<RosterTable {participants} {stats} {starterIds} {isUserTeam} {loading} {error} class={className} />

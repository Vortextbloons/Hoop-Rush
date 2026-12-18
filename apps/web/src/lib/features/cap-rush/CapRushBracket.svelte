<script lang="ts">
  import {
    capRushConferenceStandingsEntries,
    type CapRushPlayoffSeries,
    type CapRushConferenceStandings,
    type HoopRushManifest,
  } from '@hoop-rush/data-contracts';
  import LeagueBracket from '#lib/components/basketball/LeagueBracket.svelte';

  let {
    series,
    standings,
    manifest = null,
    userTeamId = null,
    onTeamSelect,
    onSeriesSelect,
    selectedSeriesId = null,
  }: {
    series: readonly CapRushPlayoffSeries[];
    standings: CapRushConferenceStandings;
    manifest?: HoopRushManifest | null;
    userTeamId?: string | null;
    onTeamSelect?: (teamId: string) => void;
    onSeriesSelect?: (series: CapRushPlayoffSeries) => void;
    selectedSeriesId?: string | null;
  } = $props();

  const entries = $derived(capRushConferenceStandingsEntries(standings));
</script>

<LeagueBracket
  {series}
  {entries}
  {manifest}
  {userTeamId}
  ariaLabel="Playoff bracket"
  onTeamSelect={onTeamSelect ?? null}
  onSeriesSelect={onSeriesSelect === undefined
    ? null
    : (entry) => onSeriesSelect(entry as CapRushPlayoffSeries)}
  {selectedSeriesId}
/>

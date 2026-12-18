<script lang="ts">
  import {
    CAP_RUSH_CONFERENCE_NAMES,
    capRushConferenceStandingsEntries,
    type CapRushConferenceStandings,
    type HoopRushManifest,
  } from '@hoop-rush/data-contracts';
  import LeagueStandings from '#lib/components/basketball/LeagueStandings.svelte';

  let {
    standings,
    manifest = null,
    userTeamId = null,
    onTeamSelect,
  }: {
    standings: CapRushConferenceStandings;
    manifest?: HoopRushManifest | null;
    userTeamId?: string | null;
    onTeamSelect?: (teamId: string) => void;
  } = $props();

  const entries = $derived(capRushConferenceStandingsEntries(standings));
  const userEntry = $derived(
    userTeamId === null ? null : (entries.find((entry) => entry.teamId === userTeamId) ?? null),
  );
  const seedLabel = $derived(
    userEntry === null
      ? null
      : userEntry.conference === null
        ? `Your seed · ${userEntry.seed}`
        : `${CAP_RUSH_CONFERENCE_NAMES[userEntry.conference]} · Seed ${userEntry.seed}`,
  );
  const tables = $derived([
    {
      key: 'west',
      label: CAP_RUSH_CONFERENCE_NAMES.west,
      caption: `${CAP_RUSH_CONFERENCE_NAMES.west} standings`,
      rows: standings.west.entries,
    },
    {
      key: 'east',
      label: CAP_RUSH_CONFERENCE_NAMES.east,
      caption: `${CAP_RUSH_CONFERENCE_NAMES.east} standings`,
      rows: standings.east.entries,
    },
  ]);
</script>

<LeagueStandings
  {tables}
  eyebrow="Conference standings"
  title="Final standings"
  ariaLabel="Final league standings"
  {seedLabel}
  {userTeamId}
  {manifest}
  {onTeamSelect}
/>

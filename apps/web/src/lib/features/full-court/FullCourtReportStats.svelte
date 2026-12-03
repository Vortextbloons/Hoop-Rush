<script lang="ts">
  import {
    CAP_RUSH_CONFERENCE_NAMES,
    CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS,
    type HoopRushManifest,
  } from '@hoop-rush/data-contracts';
  import type { FullCourtAwardsBoard, FullCourtStandings } from '@hoop-rush/engine';
  import { onMount } from 'svelte';
  import ConferenceStandingsTable from '#lib/components/basketball/ConferenceStandingsTable.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { getManifest } from '#lib/data.js';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtAwardsPanel from './FullCourtAwardsPanel.svelte';

  let {
    awards,
    userTeamId,
    standings,
    art = null,
  }: {
    awards: FullCourtAwardsBoard;
    userTeamId: string;
    standings: FullCourtStandings;
    art?: FullCourtArt | null;
  } = $props();

  let manifest = $state.raw<HoopRushManifest | null>(null);
  onMount(() => {
    let mounted = true;
    void getManifest()
      .then((loaded) => {
        if (mounted) manifest = loaded;
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  });
</script>

<FullCourtAwardsPanel {awards} {userTeamId} {art} />

<Panel as="section" padding="md" aria-label="Final standings">
  <SectionHeading
    eyebrow="League"
    title="Final standings"
    level={2}
    size="md"
    description={`Top ${String(CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS)} in each conference reached the bracket.`}
  >
    {#snippet actions()}
      <Badge>30 franchises</Badge>
    {/snippet}
  </SectionHeading>
  <div class="mt-3 grid gap-4 lg:grid-cols-2">
    <ConferenceStandingsTable
      conferenceLabel={CAP_RUSH_CONFERENCE_NAMES.west}
      caption="West final standings"
      rows={standings.west}
      {userTeamId}
      {manifest}
    />
    <ConferenceStandingsTable
      conferenceLabel={CAP_RUSH_CONFERENCE_NAMES.east}
      caption="East final standings"
      rows={standings.east}
      {userTeamId}
      {manifest}
    />
  </div>
</Panel>

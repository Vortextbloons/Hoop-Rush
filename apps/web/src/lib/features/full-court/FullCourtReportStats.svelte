<script lang="ts">
  import {
    CAP_RUSH_CONFERENCE_NAMES,
    CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS,
  } from '@hoop-rush/data-contracts';
  import type { FullCourtAwardsBoard, FullCourtStandings } from '@hoop-rush/engine';
  import ConferenceStandingsTable from '#lib/components/basketball/ConferenceStandingsTable.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import { useFullCourtManifest } from './full-court-manifest.svelte.ts';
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

  const manifestState = useFullCourtManifest();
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
      manifest={manifestState.manifest}
    />
    <ConferenceStandingsTable
      conferenceLabel={CAP_RUSH_CONFERENCE_NAMES.east}
      caption="East final standings"
      rows={standings.east}
      {userTeamId}
      manifest={manifestState.manifest}
    />
  </div>
</Panel>

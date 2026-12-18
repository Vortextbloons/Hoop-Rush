<script lang="ts">
  import {
    CAP_RUSH_CONFERENCE_NAMES,
    CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS,
  } from '@hoop-rush/data-contracts';
  import type { FullCourtAwardsBoard, FullCourtStandings } from '@hoop-rush/engine';
  import LeagueStandings from '#lib/components/basketball/LeagueStandings.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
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

<LeagueStandings
  tables={[
    {
      key: 'west',
      label: CAP_RUSH_CONFERENCE_NAMES.west,
      caption: 'West final standings',
      rows: standings.west,
    },
    {
      key: 'east',
      label: CAP_RUSH_CONFERENCE_NAMES.east,
      caption: 'East final standings',
      rows: standings.east,
    },
  ]}
  eyebrow="League"
  title="Final standings"
  description={`Top ${String(CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS)} in each conference reached the bracket.`}
  {userTeamId}
  manifest={manifestState.manifest}
>
  {#snippet actions()}
    <Badge>30 franchises</Badge>
  {/snippet}
</LeagueStandings>

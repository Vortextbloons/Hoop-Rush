<script lang="ts">
  import { buildFullCourtImpact, buildFullCourtSeasonStats } from '@hoop-rush/engine';
  import Badge from '#lib/components/ui/Badge.svelte';
  import LeagueScoringPanel from '#lib/components/basketball/LeagueScoringPanel.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtLineupLab from './FullCourtLineupLab.svelte';
  import type { FullCourtReportData } from './full-court-report-data.ts';
  import FullCourtRosterStatsPanel from './FullCourtRosterStatsPanel.svelte';

  let {
    data,
    art = null,
  }: {
    data: FullCourtReportData;
    art?: FullCourtArt | null;
  } = $props();

  const userRows = $derived(data.playerRows.filter((row) => row.teamId === data.userTeamId));

  const seasonStats = $derived(
    buildFullCourtSeasonStats({
      userTeamId: data.userTeamId,
      regularScores: data.regularScores,
      series: data.bracket.series,
    }),
  );
  let impactView = $state<'players' | 'fives'>('players');
  let impactOrder = $state<'rate' | 'seasonValue'>('rate');
  let impactPlayerId = $state<string | null>(null);
  let showAllLineups = $state(false);
  const impact = $derived(
    buildFullCourtImpact({
      userTeamId: data.userTeamId,
      regularScores: data.regularScores,
      playerRows: data.playerRows,
    }),
  );
</script>

<LeagueScoringPanel
  pointsFor={seasonStats.regular.pointsFor}
  pointsAgainst={seasonStats.regular.pointsAgainst}
  games={seasonStats.regular.playedGames}
  ariaLabel="Full Court season scoring"
>
  {#snippet actions()}
    <Badge tone="neutral">{seasonStats.regular.playedGames} games recorded</Badge>
  {/snippet}
</LeagueScoringPanel>

<FullCourtRosterStatsPanel
  awards={data.awards}
  rosterStats={userRows}
  userTeamId={data.userTeamId}
  {art}
/>

<FullCourtLineupLab
  {impact}
  lineups={seasonStats.lineups}
  {art}
  bind:impactView
  bind:impactOrder
  bind:showAllLineups
  bind:impactPlayerId
/>

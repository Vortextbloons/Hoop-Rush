<script lang="ts">
  import {
    buildFullCourtImpact,
    buildFullCourtSeasonStats,
    type FullCourtNotableMomentsSummary,
  } from '@hoop-rush/engine';
  import Badge from '#lib/components/ui/Badge.svelte';
  import LeagueScoringPanel from '#lib/components/basketball/LeagueScoringPanel.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtLineupLab from './FullCourtLineupLab.svelte';
  import type { FullCourtReportData } from './full-court-report-data.ts';
  import FullCourtMomentsPanel from './FullCourtMomentsPanel.svelte';
  import FullCourtRosterStatsPanel from './FullCourtRosterStatsPanel.svelte';

  let {
    data,
    moments = null,
    art = null,
  }: {
    data: FullCourtReportData;
    moments?: FullCourtNotableMomentsSummary | null;
    art?: FullCourtArt | null;
  } = $props();

  const userRows = $derived(data.playerRows.filter((row) => row.teamId === data.userTeamId));

  const scoring = $derived.by(() => {
    let pointsFor = 0;
    let pointsAgainst = 0;
    let games = 0;
    for (const score of data.regularScores) {
      if (score.homeTeamId !== data.userTeamId && score.awayTeamId !== data.userTeamId) continue;
      if (score.outcome.kind !== 'played') continue;
      const userHome = score.homeTeamId === data.userTeamId;
      pointsFor += userHome ? score.outcome.homePoints : score.outcome.awayPoints;
      pointsAgainst += userHome ? score.outcome.awayPoints : score.outcome.homePoints;
      games += 1;
    }
    return { pointsFor, pointsAgainst, games, net: pointsFor - pointsAgainst };
  });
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
  const seasonStats = $derived(
    buildFullCourtSeasonStats({
      userTeamId: data.userTeamId,
      regularScores: data.regularScores,
      series: data.bracket.series,
    }),
  );
</script>

<LeagueScoringPanel
  pointsFor={scoring.pointsFor}
  pointsAgainst={scoring.pointsAgainst}
  games={scoring.games}
  ariaLabel="Full Court season scoring"
>
  {#snippet actions()}
    <Badge tone="neutral">{scoring.games} games recorded</Badge>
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
  regularSeasonPlayedGames={seasonStats.regular.playedGames}
  {art}
  bind:impactView
  bind:impactOrder
  bind:showAllLineups
  bind:impactPlayerId
/>

{#if moments !== null}
  <FullCourtMomentsPanel
    userMoments={moments.userMoments}
    leagueMoments={moments.leagueMoments}
    {art}
  />
{/if}

<script lang="ts">
  import {
    buildFullCourtImpact,
    buildFullCourtSeasonStats,
    type FullCourtNotableMomentsSummary,
  } from '@hoop-rush/engine';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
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
  const perGame = (total: number): string =>
    scoring.games === 0 ? '—' : (total / scoring.games).toFixed(1);
  const signedPerGame = (total: number): string =>
    scoring.games === 0 ? '—' : signed(total / scoring.games);
  const signed = (value: number): string => (value > 0 ? `+${value.toFixed(1)}` : value.toFixed(1));
  const diffTone = $derived(scoring.net > 0 ? 'primary' : scoring.net < 0 ? 'negative' : 'muted');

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

<Panel as="section" padding="md" aria-label="Full Court season scoring">
  <SectionHeading eyebrow="Team" title="Your season so far" level={2} size="md">
    {#snippet actions()}
      <Badge tone="neutral">{scoring.games} games recorded</Badge>
    {/snippet}
  </SectionHeading>
  <StatGrid class="mt-4" columns={4} mobile={2}>
    <StatTile label="Points / game" size="md" surface="tile" value={perGame(scoring.pointsFor)} />
    <StatTile
      label="Opponent points / game"
      size="md"
      surface="tile"
      value={perGame(scoring.pointsAgainst)}
    />
    <StatTile
      label="Average diff"
      size="md"
      surface="tile"
      tone={diffTone}
      value={signedPerGame(scoring.net)}
    />
    <StatTile
      label="Net points"
      size="md"
      surface="tile"
      tone={diffTone}
      value={signed(scoring.net)}
    />
  </StatGrid>
</Panel>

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

{#if moments !== null}
  <FullCourtMomentsPanel
    userMoments={moments.userMoments}
    leagueMoments={moments.leagueMoments}
    {art}
  />
{/if}

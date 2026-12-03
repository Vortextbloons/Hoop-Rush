<script lang="ts">
  import {
    buildFullCourtImpact,
    buildFullCourtSeasonStats,
    FULL_COURT_IMPACT_MIN_POSSESSIONS,
    type FullCourtNotableMomentsSummary,
  } from '@hoop-rush/engine';
  import { ArrowUpRight } from '@lucide/svelte';
  import PlayerStatsTable from '#lib/components/PlayerStatsTable.svelte';
  import type { PlayerStatColumn } from '#lib/components/player-stats-table.js';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import type { FullCourtReportData } from './full-court-report-data.ts';
  import FullCourtImpactDialog from './FullCourtImpactDialog.svelte';
  import FullCourtMomentsPanel from './FullCourtMomentsPanel.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import FullCourtRosterStatsPanel from './FullCourtRosterStatsPanel.svelte';
  import { formatImpact } from './full-court-impact-view.ts';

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
  const selectedImpact = $derived(
    impact.rows.find((row) => row.player.playerId === impactPlayerId),
  );
  const impactColumns = [
    { key: 'index', label: 'IMPACT', value: (row) => formatImpact(row.index) },
    { key: 'offense', label: 'OFF', value: (row) => formatImpact(row.offense) },
    { key: 'defense', label: 'DEF', value: (row) => formatImpact(row.defense) },
    {
      key: 'seasonValue',
      label: 'VALUE (PTS)',
      value: (row) => formatImpact(row.seasonValue, 0),
    },
  ] satisfies PlayerStatColumn<(typeof impact.rows)[number]>[];
  const lineupColumns = [
    { key: 'games', label: 'GP', value: (lineup) => lineup.games },
    { key: 'minutes', label: 'MIN', value: (lineup) => lineup.minutes.toFixed(1) },
    { key: 'pointsFor', label: 'PF', value: (lineup) => lineup.pointsFor },
    { key: 'pointsAgainst', label: 'PA', value: (lineup) => lineup.pointsAgainst },
    {
      key: 'poss',
      label: 'POSS',
      value: (lineup) => possessionLabel(lineup.pacePossessions),
    },
    {
      key: 'netRating',
      label: 'NET RTG',
      value: (lineup) => `${rateLabel(lineup.netRatingPer100)}${lineup.sampleMet ? '' : ' *'}`,
    },
    { key: 'rank', label: 'RK', value: (lineup) => lineup.rank ?? '—' },
  ] satisfies PlayerStatColumn<(typeof seasonStats.lineups.rows)[number]>[];

  function rateLabel(value: number | null): string {
    return value === null ? '—' : value.toFixed(1);
  }
  function possessionLabel(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }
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

<Panel as="section" padding="md" aria-label="Full Court lineup lab">
  <SectionHeading
    title={impactView === 'players' ? 'Player impact' : 'Actual fives'}
    level={2}
    size="md"
  >
    {#snippet actions()}
      <div class="flex flex-wrap gap-1" role="group" aria-label="Lineup analysis">
        <Button
          size="sm"
          tone={impactView === 'players' ? 'secondary' : 'ghost'}
          aria-pressed={impactView === 'players'}
          onclick={() => (impactView = 'players')}>Player impact</Button
        >
        <Button
          size="sm"
          tone={impactView === 'fives' ? 'secondary' : 'ghost'}
          aria-pressed={impactView === 'fives'}
          onclick={() => (impactView = 'fives')}>Actual fives</Button
        >
      </div>
    {/snippet}
  </SectionHeading>
  {#if impactView === 'players'}
    {#if impact.rows.length > 0}
      <div class="mt-2 flex flex-wrap items-end justify-between gap-2">
        <p class="max-w-prose text-xs text-muted-foreground">
          {impact.gamesRecorded} of {seasonStats.lineups.gamesExpected} played games recorded. Impact
          estimates points per 100 possessions using box scores and lineup results, adjusted for team
          performance. * Provisional with fewer than {FULL_COURT_IMPACT_MIN_POSSESSIONS}
          possessions on or off the court, or too few possessions apart from a teammate.
        </p>
        <SegmentedControl
          label="Rank players by"
          value={impactOrder}
          onchange={(order) => (impactOrder = order)}
          options={[
            { value: 'rate', label: 'Impact rate' },
            { value: 'seasonValue', label: 'Season value' },
          ]}
        />
      </div>
      <div class="ui-stats-scroll mt-3">
        <PlayerStatsTable
          columns={impactColumns}
          rows={impactOrder === 'rate'
            ? impact.rows
            : impact.rows.toSorted((a, b) => b.seasonValue - a.seasonValue)}
          rowKey={(row) => row.player.playerId}
          caption="Full Court player impact index"
          stickyIdentity
          playerCellClass="ui-stats-player-cell"
          playerHeadCellClass="ui-stats-player-cell"
        >
          {#snippet identity(row)}
            <button
              type="button"
              class="flex min-h-10 items-center gap-2 text-left font-semibold hover:text-accent focus-visible:outline-2 focus-visible:outline-ring"
              aria-haspopup="dialog"
              aria-label={`View impact for ${row.player.displayName}`}
              onclick={() => (impactPlayerId = row.player.playerId)}
            >
              <FullCourtPortrait player={row.player} {art} size="sm" />
              {row.player.displayName}
              <ArrowUpRight size={14} aria-hidden="true" class="text-muted-foreground" />
            </button>
          {/snippet}
          {#snippet cell(row, column)}
            {@const value =
              column.key === 'index'
                ? row.index
                : column.key === 'seasonValue'
                  ? row.seasonValue
                  : 0}
            <span
              class={{
                'font-bold': column.key === (impactOrder === 'rate' ? 'index' : 'seasonValue'),
                'text-positive': value > 0,
                'text-negative': value < 0,
              }}
            >
              {column.value(row)}{column.key === 'index' && !row.sampleMet ? ' *' : ''}
            </span>
          {/snippet}
        </PlayerStatsTable>
      </div>
      {#if selectedImpact !== undefined}
        <FullCourtImpactDialog
          open={true}
          onOpenChange={(open) => {
            if (!open) impactPlayerId = null;
          }}
          view={selectedImpact}
          {art}
        />
      {/if}
    {:else}
      <p class="mt-3 text-sm text-muted-foreground">
        Player impact needs played games with paired lineup facts.
      </p>
    {/if}
  {:else if seasonStats.lineups.rows.length > 0}
    {@const visibleLineups = showAllLineups
      ? seasonStats.lineups.rows
      : seasonStats.lineups.rows.slice(0, 8)}
    <p class="mt-2 text-xs text-muted-foreground">
      * below {seasonStats.lineups.sampleThreshold} possessions.
    </p>
    <div class="ui-stats-scroll mt-3">
      <PlayerStatsTable
        columns={lineupColumns}
        rows={visibleLineups}
        rowKey={(lineup) => lineup.key}
        caption="Full Court season lineups"
        playerLabel="Lineup"
        stickyIdentity
        playerCellClass="ui-stats-player-cell"
        playerHeadCellClass="ui-stats-player-cell"
      >
        {#snippet identity(lineup)}
          <div class="flex items-center gap-2">
            <div class="flex shrink-0 -space-x-2">
              {#each lineup.players as player (player.playerId)}
                <div class="rounded-full ring-2 ring-surface-1">
                  <FullCourtPortrait {player} {art} size="sm" />
                </div>
              {/each}
            </div>
            <span class="min-w-0 text-xs font-semibold">
              {lineup.players.map((player) => player.displayName).join(' · ')}
            </span>
          </div>
        {/snippet}
        {#snippet cell(lineup, column)}
          {#if column.key === 'netRating'}
            <span
              class="font-bold {lineup.netRatingPer100 === null
                ? ''
                : lineup.netRatingPer100 > 0
                  ? 'text-positive'
                  : lineup.netRatingPer100 < 0
                    ? 'text-negative'
                    : ''}"
            >
              {column.value(lineup)}
            </span>
          {:else if column.key === 'rank'}
            <span title={lineup.sampleMet ? 'Net-rating rank' : 'Below the sample floor'}>
              {column.value(lineup)}
            </span>
          {:else}
            {column.value(lineup)}
          {/if}
        {/snippet}
      </PlayerStatsTable>
    </div>
    {#if seasonStats.lineups.rows.length > 8}
      <div class="mt-3">
        <Button size="sm" tone="secondary" onclick={() => (showAllLineups = !showAllLineups)}>
          {showAllLineups
            ? 'Show top 8 lineups'
            : `Show all ${String(seasonStats.lineups.rows.length)} lineups`}
        </Button>
      </div>
    {/if}
  {:else}
    <p class="mt-2 text-xs text-muted-foreground">No lineup facts were saved for this run.</p>
  {/if}
</Panel>

{#if moments !== null}
  <FullCourtMomentsPanel
    userMoments={moments.userMoments}
    leagueMoments={moments.leagueMoments}
    {art}
  />
{/if}

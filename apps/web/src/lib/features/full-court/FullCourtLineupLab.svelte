<script lang="ts">
  import {
    FULL_COURT_IMPACT_MIN_POSSESSIONS,
    type buildFullCourtImpact,
    type buildFullCourtSeasonStats,
  } from '@hoop-rush/engine';
  import { ArrowUpRight } from '@lucide/svelte';
  import PlayerStatsTable from '#lib/components/PlayerStatsTable.svelte';
  import type { PlayerStatColumn } from '#lib/components/player-stats-table.js';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtImpactDialog from './FullCourtImpactDialog.svelte';
  import { formatImpact } from './full-court-impact-view.ts';
  import FullCourtPortrait from './FullCourtPortrait.svelte';

  let {
    impact,
    lineups,
    regularSeasonPlayedGames,
    art = null,
    variant = 'report',
    impactView = $bindable<'players' | 'fives'>('players'),
    impactOrder = $bindable<'rate' | 'seasonValue'>('rate'),
    showAllLineups = $bindable(false),
    impactPlayerId = $bindable<string | null>(null),
  }: {
    impact: ReturnType<typeof buildFullCourtImpact>;
    lineups: ReturnType<typeof buildFullCourtSeasonStats>['lineups'];
    /** Played regular-season user games; the denominator for player-impact coverage. */
    regularSeasonPlayedGames: number;
    art?: FullCourtArt | null;
    /** The live season hub capitalizes its toggle labels and prompts for a first game. */
    variant?: 'live' | 'report';
    impactView?: 'players' | 'fives';
    impactOrder?: 'rate' | 'seasonValue';
    showAllLineups?: boolean;
    impactPlayerId?: string | null;
  } = $props();

  const playersLabel = $derived(variant === 'live' ? 'Player Impact' : 'Player impact');
  const fivesLabel = $derived(variant === 'live' ? 'Actual Fives' : 'Actual fives');
  const fivesTitle = 'Actual fives';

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
  ] satisfies PlayerStatColumn<(typeof lineups.rows)[number]>[];

  function rateLabel(value: number | null): string {
    return value === null ? '—' : value.toFixed(1);
  }

  function possessionLabel(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }
</script>

<Panel as="section" padding="md" aria-label="Full Court lineup lab">
  <SectionHeading title={impactView === 'players' ? playersLabel : fivesTitle} level={2} size="md">
    {#snippet actions()}
      <div class="flex flex-wrap gap-1" role="group" aria-label="Lineup analysis">
        <Button
          size="sm"
          tone={impactView === 'players' ? 'secondary' : 'ghost'}
          aria-pressed={impactView === 'players'}
          onclick={() => (impactView = 'players')}>{playersLabel}</Button
        >
        <Button
          size="sm"
          tone={impactView === 'fives' ? 'secondary' : 'ghost'}
          aria-pressed={impactView === 'fives'}
          onclick={() => (impactView = 'fives')}>{fivesLabel}</Button
        >
      </div>
    {/snippet}
  </SectionHeading>
  {#if impactView === 'players'}
    {#if impact.rows.length > 0}
      <div class="mt-2 flex flex-wrap items-end justify-between gap-2">
        <p class="max-w-prose text-xs text-muted-foreground">
          {impact.gamesRecorded} of {regularSeasonPlayedGames} regular-season played games recorded. Impact
          estimates points per 100 possessions using box scores and lineup results, adjusted for team
          performance. Season value is cumulative (rate × recorded possessions), not a team total: players
          overlap on the floor and values are not reconciled to team point differential. * Provisional
          with fewer than {FULL_COURT_IMPACT_MIN_POSSESSIONS} independent possessions on or off the court,
          or apart from a teammate. Inseparable rotations lean on the box-score prior.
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
              class="flex min-h-10 w-full items-center gap-2 text-left font-semibold hover:text-accent focus-visible:outline-2 focus-visible:outline-ring"
              aria-haspopup="dialog"
              aria-label={`View impact for ${row.player.displayName}`}
              onclick={() => (impactPlayerId = row.player.playerId)}
            >
              <FullCourtPortrait player={row.player} {art} size="sm" />
              <span class="min-w-0 whitespace-normal break-words leading-tight">
                {row.player.displayName}
              </span>
              <ArrowUpRight size={14} aria-hidden="true" class="shrink-0 text-muted-foreground" />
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
  {:else if lineups.rows.length > 0}
    {@const visibleLineups = showAllLineups ? lineups.rows : lineups.rows.slice(0, 8)}
    <p class="mt-2 text-xs text-muted-foreground">
      {lineups.gamesRecorded} of {lineups.gamesExpected} regular-season and postseason played games with
      lineup facts. * below {lineups.sampleThreshold} possessions.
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
          {@const names = lineup.players.map((player) => player.displayName).join(' · ')}
          <div class="flex w-full flex-wrap items-center gap-x-2 gap-y-1">
            <div class="flex shrink-0 -space-x-2">
              {#each lineup.players as player (player.playerId)}
                <div class="rounded-full ring-2 ring-surface-1">
                  <FullCourtPortrait {player} {art} size="sm" />
                </div>
              {/each}
            </div>
            <span
              class="min-w-28 flex-1 whitespace-normal break-words text-xs leading-tight font-semibold"
              title={names}
            >
              {names}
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
    {#if lineups.rows.length > 8}
      <div class="mt-3">
        <Button size="sm" tone="secondary" onclick={() => (showAllLineups = !showAllLineups)}>
          {showAllLineups
            ? 'Show top 8 lineups'
            : `Show all ${String(lineups.rows.length)} lineups`}
        </Button>
      </div>
    {/if}
  {:else if variant === 'live' && lineups.gamesExpected > 0}
    <Alert class="mt-3" tone="info" title="No lineup facts in this save"></Alert>
  {:else if variant === 'live'}
    <p class="mt-2 text-xs text-muted-foreground">Play a game to record the first actual five.</p>
  {:else}
    <p class="mt-2 text-xs text-muted-foreground">No lineup facts were saved for this run.</p>
  {/if}
</Panel>

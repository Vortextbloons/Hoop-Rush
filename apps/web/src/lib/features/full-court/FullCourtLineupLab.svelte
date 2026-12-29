<script lang="ts">
  import { type buildFullCourtImpact, type buildFullCourtSeasonStats } from '@hoop-rush/engine';
  import { ArrowUpRight } from '@lucide/svelte';
  import PlayerStatsTable from '#lib/components/PlayerStatsTable.svelte';
  import type { PlayerStatColumn } from '#lib/components/player-stats-table.js';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtImpactDialog from './FullCourtImpactDialog.svelte';
  import {
    formatImpact,
    formatMinutes,
    formatPossessions,
    formatRate,
  } from './full-court-impact-view.ts';
  import FullCourtPortrait from './FullCourtPortrait.svelte';

  let {
    impact,
    lineups,
    art = null,
    variant = 'report',
    impactView = $bindable<'players' | 'fives'>('players'),
    showAllLineups = $bindable(false),
    impactPlayerId = $bindable<string | null>(null),
  }: {
    impact: ReturnType<typeof buildFullCourtImpact>;
    lineups: ReturnType<typeof buildFullCourtSeasonStats>['lineups'];
    art?: FullCourtArt | null;
    /** The live season hub capitalizes its toggle labels and prompts for a first game. */
    variant?: 'live' | 'report';
    impactView?: 'players' | 'fives';
    showAllLineups?: boolean;
    impactPlayerId?: string | null;
  } = $props();

  const playersLabel = $derived(variant === 'live' ? 'Player Impact' : 'Player impact');
  const fivesLabel = $derived(variant === 'live' ? 'Actual Fives' : 'Actual fives');
  const fivesTitle = 'Actual fives';

  const selectedImpact = $derived(
    impact.rows.find((row) => row.player.playerId === impactPlayerId),
  );

  const playerColumns = [
    { key: 'games', label: 'GP', value: (row) => row.games },
    { key: 'minutes', label: 'MIN', value: (row) => formatMinutes(row.on.minutes) },
    { key: 'possessions', label: 'POSS', value: (row) => formatPossessions(row.on.possessions) },
    { key: 'plusMinus', label: '+/-', value: (row) => formatImpact(row.on.plusMinus, 0) },
    { key: 'offense', label: 'ORTG', value: (row) => formatRate(row.on.offense) },
    { key: 'defense', label: 'DRTG', value: (row) => formatRate(row.on.defense) },
    {
      key: 'net',
      label: 'NET',
      value: (row) => `${formatRate(row.on.net)}${row.on.sampleMet ? '' : ' *'}`,
    },
    {
      key: 'onOff',
      label: 'ON/OFF',
      value: (row) => (row.onOff === null ? '—' : formatImpact(row.onOff)),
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
      value: (lineup) => formatPossessions(lineup.pacePossessions),
    },
    {
      key: 'netRating',
      label: 'NET RTG',
      value: (lineup) => `${formatRate(lineup.netRatingPer100)}${lineup.sampleMet ? '' : ' *'}`,
    },
    { key: 'rank', label: 'RK', value: (lineup) => lineup.rank ?? '—' },
  ] satisfies PlayerStatColumn<(typeof lineups.rows)[number]>[];
</script>

<Panel as="section" padding="md" aria-label="Full Court lineup lab">
  <SectionHeading title={impactView === 'players' ? playersLabel : fivesTitle} level={2} size="md">
    {#snippet actions()}
      <div class="flex flex-wrap gap-1" role="group" aria-label="Lineup analysis">
        <Button
          size="sm"
          tone={impactView === 'players' ? 'secondary' : 'ghost'}
          aria-pressed={impactView === 'players'}
          onclick={() => (impactView = 'players')}
        >
          {playersLabel}
        </Button>
        <Button
          size="sm"
          tone={impactView === 'fives' ? 'secondary' : 'ghost'}
          aria-pressed={impactView === 'fives'}
          onclick={() => (impactView = 'fives')}
        >
          {fivesLabel}
        </Button>
      </div>
    {/snippet}
  </SectionHeading>
  {#if impactView === 'players'}
    {#if impact.rows.length > 0}
      <p class="mt-2 text-xs text-muted-foreground">
        {impact.gamesRecorded} of {impact.gamesExpected} played regular-season games with complete lineup
        facts. On-court minutes, possessions, +/−, and ratings; on/off compares only the other recordable
        lineups from those same games. * below {impact.sampleThreshold} on-court possessions.
      </p>
      <div class="ui-stats-scroll mt-3">
        <PlayerStatsTable
          columns={playerColumns}
          rows={impact.rows}
          rowKey={(row) => row.player.playerId}
          caption="Full Court player on-court stats"
          stickyIdentity
          playerCellClass="ui-stats-player-cell"
          playerHeadCellClass="ui-stats-player-cell"
        >
          {#snippet identity(row)}
            <button
              type="button"
              class="flex min-h-10 w-full items-center gap-2 text-left font-semibold hover:text-accent focus-visible:outline-2 focus-visible:outline-ring"
              aria-haspopup="dialog"
              aria-label={`View on-court splits for ${row.player.displayName}`}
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
            <span
              class={{
                'font-bold': column.key === 'net',
                'text-positive':
                  (column.key === 'net' && (row.on.net ?? 0) > 0) ||
                  (column.key === 'plusMinus' && row.on.plusMinus > 0) ||
                  (column.key === 'onOff' && (row.onOff ?? 0) > 0),
                'text-negative':
                  (column.key === 'net' && (row.on.net ?? 0) < 0) ||
                  (column.key === 'plusMinus' && row.on.plusMinus < 0) ||
                  (column.key === 'onOff' && (row.onOff ?? 0) < 0),
              }}
            >
              {column.value(row)}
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
        Player on-court stats need played games with complete recorded lineup facts.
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

<script lang="ts">
  import { franchiseAbbreviation, type FullCourtDraftState } from '@hoop-rush/data-contracts';
  import type {
    FullCourtAwardsBoard,
    FullCourtCatalogIndex,
    FullCourtPlayerSeasonRow,
  } from '@hoop-rush/engine';
  import { ArrowUpRight } from '@lucide/svelte';
  import PlayerStatsSection from '#lib/components/basketball/PlayerStatsSection.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import FullCourtPlayerScoutSheet from './FullCourtPlayerScoutSheet.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import { fullCourtSeasonProfileStats } from './full-court-scout-profile.ts';
  import {
    fullCourtSeasonStatColumns,
    fullCourtSeasonTotalsRow,
  } from './full-court-season-stats.ts';

  let {
    awards,
    rosterStats,
    userTeamId,
    art = null,
    draft = null,
    index = null,
  }: {
    awards: FullCourtAwardsBoard;
    rosterStats: readonly FullCourtPlayerSeasonRow[];
    userTeamId: string;
    art?: FullCourtArt | null;
    draft?: FullCourtDraftState | null;
    index?: FullCourtCatalogIndex | null;
  } = $props();

  let statScope = $state<'team' | 'leaders'>('team');
  let statValues = $state<'game' | 'totals'>('game');
  let leaderCategory = $state<
    'scoring' | 'rebounding' | 'assists' | 'steals' | 'blocks' | 'threes'
  >('scoring');
  let scoutPlayerId = $state<string | null>(null);
  let scoutPlayerVersionId = $state<string | null>(null);
  let scoutTeamId = $state<string | null>(null);

  const canOpenProfile = $derived(index !== null);
  const statsByPlayerId = $derived(
    new Map(awards.playerRows.map((row) => [row.playerId, fullCourtSeasonProfileStats(row)])),
  );
  const scoutStats = $derived(
    scoutPlayerId === null ? null : (statsByPlayerId.get(scoutPlayerId) ?? null),
  );

  function openScout(row: FullCourtPlayerSeasonRow): void {
    scoutPlayerId = row.playerId;
    scoutPlayerVersionId = row.playerVersionId ?? null;
    scoutTeamId = row.teamId;
  }

  const activeLeaders = $derived(awards.leaders[leaderCategory]);
  const tableRows = $derived(statScope === 'team' ? rosterStats : activeLeaders);

  const leaderCategoryOptions = [
    { value: 'scoring', label: 'PPG' },
    { value: 'rebounding', label: 'RPG' },
    { value: 'assists', label: 'APG' },
    { value: 'steals', label: 'SPG' },
    { value: 'blocks', label: 'BPG' },
    { value: 'threes', label: '3PM/G' },
  ] as const;

  const statColumns = $derived(
    fullCourtSeasonStatColumns(rosterStats, {
      values: statValues,
      includeUsage: statScope === 'team',
      includeTeamColumn: statScope === 'leaders',
    }),
  );

  const teamTotalsRow = $derived(
    statScope === 'team' ? fullCourtSeasonTotalsRow(rosterStats, { values: statValues }) : null,
  );
</script>

{#if awards.hasPlayerStats}
  <PlayerStatsSection
    ariaLabel="Full Court player season stats"
    title={statScope === 'team' ? 'Your roster averages' : 'League leaders'}
    description={statScope === 'team'
      ? statValues === 'totals'
        ? 'Season totals for every player on your roster.'
        : 'Season averages for every player on your roster.'
      : 'The top five qualified players in each category across all 30 franchises.'}
    surface="panel"
    sideLabel="Stats scope"
    sideOptions={[
      { value: 'team', label: 'Your Team' },
      { value: 'leaders', label: 'League Leaders' },
    ]}
    side={statScope}
    onsidechange={(value) => (statScope = value)}
    values={statValues}
    onvalueschange={(value) => (statValues = value)}
    rows={tableRows.length > 0 ? tableRows : null}
    columns={statColumns}
    totalsRow={teamTotalsRow}
    tableClass="min-w-[1080px] text-sm"
    statCellClass="font-mono"
    rowKey={(row) => row.teamId + row.playerId}
    caption={`${statValues === 'totals' ? 'Season totals' : 'Per-game season averages'} for ${
      statScope === 'team' ? 'your roster' : 'league leaders'
    }`}
    note={`${statValues === 'totals' ? 'Season totals' : 'Per-game averages'} · ${tableRows.length} players · PCT columns ignore volume`}
    onrowselected={canOpenProfile ? (row) => openScout(row) : null}
    stickyIdentity
  >
    {#snippet actions()}
      {#if statScope === 'leaders'}
        <SegmentedControl
          label="Stat category"
          size="sm"
          value={leaderCategory}
          onchange={(value) => (leaderCategory = value)}
          options={leaderCategoryOptions}
        />
      {/if}
    {/snippet}
    {#snippet identity(row)}
      {#if canOpenProfile}
        <button
          type="button"
          class="ui-stats-player min-h-10 border-0 bg-transparent p-0 text-left outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-ring"
          aria-haspopup="dialog"
          aria-label={`View ${row.displayName} player profile`}
          onclick={(event) => {
            event.stopPropagation();
            openScout(row);
          }}
        >
          <FullCourtPortrait player={row} {art} size="sm" />
          <span class="ui-stats-player-text">
            <span class="ui-stats-player-name">
              {row.displayName}
            </span>
            <span class="ui-stats-player-meta">
              {franchiseAbbreviation(row.teamId)} · {row.positions.slice(0, 2).join('/')}
            </span>
          </span>
          <ArrowUpRight size={12} aria-hidden="true" class="text-muted-foreground" />
        </button>
      {:else}
        <span class="ui-stats-player">
          <FullCourtPortrait player={row} {art} size="sm" />
          <span class="ui-stats-player-text">
            <span class="ui-stats-player-name">
              {row.displayName}
            </span>
            <span class="ui-stats-player-meta">
              {franchiseAbbreviation(row.teamId)} · {row.positions.slice(0, 2).join('/')}
            </span>
          </span>
        </span>
      {/if}
    {/snippet}
    {#snippet empty()}
      <p class="ui-stats-empty">Simulate a regular-season game to record player averages.</p>
    {/snippet}
    {#snippet cards()}
      {#each tableRows as row (row.teamId + row.playerId)}
        <article class="stat-card">
          <div class="flex min-w-0 items-start gap-2.5">
            {#if canOpenProfile}
              <button
                type="button"
                class="flex min-w-0 flex-1 items-start gap-2.5 border-0 bg-transparent p-0 text-left outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-ring"
                aria-haspopup="dialog"
                aria-label={`View ${row.displayName} player profile`}
                onclick={() => openScout(row)}
              >
                <FullCourtPortrait player={row} {art} size="sm" />
                <div class="min-w-0 flex-1">
                  <p
                    class="stat-card-name flex items-center gap-1"
                    class:is-user={row.teamId === userTeamId}
                  >
                    <span class="truncate">{row.displayName}</span>
                    <ArrowUpRight
                      size={12}
                      aria-hidden="true"
                      class="shrink-0 text-muted-foreground"
                    />
                  </p>
                  <p class="stat-card-meta">
                    {franchiseAbbreviation(row.teamId)} · {row.games} GP
                  </p>
                </div>
              </button>
            {:else}
              <FullCourtPortrait player={row} {art} size="sm" />
              <div class="min-w-0 flex-1">
                <p class="stat-card-name" class:is-user={row.teamId === userTeamId}>
                  {row.displayName}
                </p>
                <p class="stat-card-meta">
                  {franchiseAbbreviation(row.teamId)} · {row.games} GP
                </p>
              </div>
            {/if}
            <p class="stat-card-lead">
              {statValues === 'totals' ? Math.round(row.points) : row.ppg.toFixed(1)}<span>
                PPG
              </span>
            </p>
          </div>
          <dl class="stat-card-grid">
            {#each statColumns.filter((column) => column.key !== 'games' && column.key !== 'points' && column.key !== 'team') as column (column.key)}
              <div>
                <dt>{column.label}</dt>
                <dd>{column.value(row)}</dd>
              </div>
            {/each}
          </dl>
        </article>
      {/each}
    {/snippet}
  </PlayerStatsSection>
{/if}

{#if canOpenProfile && index !== null}
  <FullCourtPlayerScoutSheet
    ownRosterPlayer={scoutTeamId === userTeamId}
    {draft}
    {index}
    {art}
    playerId={scoutPlayerId}
    playerVersionId={scoutPlayerVersionId}
    stats={scoutStats}
    onOpenChange={(open) => {
      if (!open) {
        scoutPlayerId = null;
        scoutPlayerVersionId = null;
        scoutTeamId = null;
      }
    }}
  />
{/if}

<style>
  /* Narrow screens swap the wide table for one card per player, as the other modes do. */
  .stat-card {
    min-width: 0;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--color-line-soft);
    border-radius: 0.75rem;
    background: var(--color-surface-1);
  }

  .stat-card-name {
    margin: 0;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 800;
    line-height: 1.05;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .stat-card-name.is-user {
    color: var(--color-primary);
  }

  .stat-card-meta {
    margin: 0.15rem 0 0;
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .stat-card-lead {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.45rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .stat-card-lead span {
    margin-left: 0.2rem;
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .stat-card-grid {
    display: grid;
    margin: 0.65rem 0 0;
    padding-top: 0.55rem;
    border-top: 1px solid var(--color-line-soft);
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.5rem 0.4rem;
  }

  .stat-card-grid dt {
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .stat-card-grid dd {
    margin: 0.1rem 0 0;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
</style>

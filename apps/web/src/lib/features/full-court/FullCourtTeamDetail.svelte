<script lang="ts">
  import {
    CAP_RUSH_CONFERENCE_NAMES,
    type FullCourtDraftState,
    type FullCourtSeasonScore,
    type HoopRushManifest,
  } from '@hoop-rush/data-contracts';
  import {
    buildFullCourtPlayerSeasonStats,
    type FullCourtCatalogIndex,
    type FullCourtSeasonLock,
    type FullCourtStandingsRow,
  } from '@hoop-rush/engine';
  import { franchiseIdentityOf } from '#lib/branding.js';
  import { ArrowUpRight } from '@lucide/svelte';
  import PlayerStatsSection from '#lib/components/basketball/PlayerStatsSection.svelte';
  import LeagueTeamHeader from '#lib/components/basketball/LeagueTeamHeader.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { perGameText } from '#lib/format.js';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtPlayerScoutSheet from './FullCourtPlayerScoutSheet.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import { fullCourtSeasonProfileStats } from './full-court-scout-profile.ts';
  import {
    fullCourtSeasonStatColumns,
    fullCourtSeasonTotalsRow,
  } from './full-court-season-stats.ts';

  type LeagueTeam = FullCourtSeasonLock['season']['teams'][number];

  let {
    team,
    standing,
    scores,
    isUserTeam = false,
    manifest = null,
    art = null,
    draft = null,
    index = null,
    onScoutOpenChange,
  }: {
    team: LeagueTeam;
    standing: FullCourtStandingsRow | null;
    scores: readonly FullCourtSeasonScore[];
    isUserTeam?: boolean;
    manifest?: HoopRushManifest | null;
    art?: FullCourtArt | null;
    draft?: FullCourtDraftState | null;
    index?: FullCourtCatalogIndex | null;
    /** Lets an enclosing dialog stay open while the scout sheet is up. */
    onScoutOpenChange?: (open: boolean) => void;
  } = $props();

  let statValues = $state<'game' | 'totals'>('game');
  let scoutPlayerId = $state<string | null>(null);
  let scoutPlayerVersionId = $state<string | null>(null);

  const canOpenProfile = $derived(index !== null);

  // The sheet portals to the body, so the dialog that owns this panel treats
  // that as an outside click and closes itself. Tell the parent while it is up.
  $effect(() => {
    onScoutOpenChange?.(scoutPlayerId !== null);
  });

  const identity = $derived(manifest === null ? null : franchiseIdentityOf(manifest, team.teamId));
  const gamesPlayed = $derived(standing === null ? 0 : standing.wins + standing.losses);
  const playerRows = $derived(
    buildFullCourtPlayerSeasonStats({
      teams: [team],
      scores,
    }),
  );
  const statsByPlayerId = $derived(
    new Map(playerRows.map((row) => [row.playerId, fullCourtSeasonProfileStats(row)])),
  );
  const versionByPlayerId = $derived(
    new Map<string, string>(
      team.roster.map((player) => [player.playerId as string, player.playerVersionId as string]),
    ),
  );
  const scoutStats = $derived(
    scoutPlayerId === null ? null : (statsByPlayerId.get(scoutPlayerId) ?? null),
  );

  function openScout(playerId: string, playerVersionId?: string | null): void {
    scoutPlayerId = playerId;
    scoutPlayerVersionId = playerVersionId ?? versionByPlayerId.get(playerId) ?? null;
  }

  function signed(value: number): string {
    return value > 0 ? `+${String(value)}` : String(value);
  }

  const statColumns = $derived(fullCourtSeasonStatColumns(playerRows, { values: statValues }));

  const teamTotalsRow = $derived(fullCourtSeasonTotalsRow(playerRows, { values: statValues }));
</script>

<div class="space-y-4">
  <LeagueTeamHeader
    displayName={team.displayName}
    metaLabel={standing === null
      ? null
      : `${CAP_RUSH_CONFERENCE_NAMES[standing.conference]} · Seed #${standing.seed}${standing.qualified ? ' · Playoff spot' : ''}`}
    {manifest}
    {identity}
    {isUserTeam}
    recordLabel={standing === null ? null : `${standing.wins}–${standing.losses}`}
    recordTone={standing?.qualified === true ? 'primary' : 'neutral'}
  />

  {#if standing !== null}
    <StatGrid>
      <StatTile
        label="Record"
        size="md"
        surface="tile"
        value={`${standing.wins}–${standing.losses}`}
      />
      <StatTile
        label="Conf"
        size="md"
        surface="tile"
        value={`${standing.conferenceWins}–${standing.conferenceLosses}`}
      />
      <StatTile
        label="PPG"
        size="md"
        surface="tile"
        value={gamesPlayed === 0 ? '—' : perGameText(standing.pointsFor, gamesPlayed)}
      />
      <StatTile
        label="OPP PPG"
        size="md"
        surface="tile"
        value={gamesPlayed === 0 ? '—' : perGameText(standing.pointsAgainst, gamesPlayed)}
      />
      <StatTile
        label="Diff"
        size="md"
        surface="tile"
        tone={standing.pointDifferential > 0
          ? 'primary'
          : standing.pointDifferential < 0
            ? 'negative'
            : 'muted'}
        value={signed(standing.pointDifferential)}
      />
    </StatGrid>
  {/if}

  <PlayerStatsSection
    surface="none"
    ariaLabel={`${team.displayName} roster and season stats`}
    title="Roster & season stats"
    description={`${playerRows.length} players on the roster.`}
    values={statValues}
    onvalueschange={(value) => (statValues = value)}
    rows={playerRows.length > 0 ? playerRows : null}
    columns={statColumns}
    totalsRow={teamTotalsRow}
    tableClass="min-w-[1080px] text-sm"
    statCellClass="font-mono"
    rowKey={(row) => row.playerId}
    caption={`${team.displayName} player season stats`}
    onrowselected={canOpenProfile ? (row) => openScout(row.playerId, row.playerVersionId) : null}
    stickyIdentity
  >
    {#snippet identity(row)}
      {#if canOpenProfile}
        <button
          type="button"
          class="ui-stats-player min-h-11 border-0 bg-transparent p-0 text-left outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-ring"
          aria-haspopup="dialog"
          aria-label={`View ${row.displayName} player profile`}
          onclick={(event) => {
            event.stopPropagation();
            openScout(row.playerId, row.playerVersionId);
          }}
        >
          <FullCourtPortrait player={row} {art} size="sm" />
          <span class="ui-stats-player-text">
            <span class="ui-stats-player-name">{row.displayName}</span>
            <span class="ui-stats-player-meta">{row.positions.slice(0, 2).join('/')}</span>
          </span>
          <ArrowUpRight size={12} aria-hidden="true" class="text-muted-foreground" />
        </button>
      {:else}
        <span class="ui-stats-player">
          <FullCourtPortrait player={row} {art} size="sm" />
          <span class="ui-stats-player-text">
            <span class="ui-stats-player-name">{row.displayName}</span>
            <span class="ui-stats-player-meta">{row.positions.slice(0, 2).join('/')}</span>
          </span>
        </span>
      {/if}
    {/snippet}
    {#snippet cards()}
      {#each playerRows as row (row.playerId)}
        <article class="rounded-lg border border-line-soft bg-surface-1 p-3">
          <div class="flex min-w-0 items-center gap-2.5">
            <FullCourtPortrait player={row} {art} size="sm" />
            <div class="min-w-0 flex-1">
              {#if canOpenProfile}
                <button
                  type="button"
                  class="flex min-h-11 w-full items-center gap-1 border-0 bg-transparent p-0 text-left outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-ring"
                  aria-haspopup="dialog"
                  aria-label={`View ${row.displayName} player profile`}
                  onclick={() => openScout(row.playerId, row.playerVersionId)}
                >
                  <span class="truncate font-display text-sm font-extrabold">{row.displayName}</span
                  >
                  <ArrowUpRight
                    size={12}
                    aria-hidden="true"
                    class="shrink-0 text-muted-foreground"
                  />
                </button>
              {:else}
                <p class="truncate font-display text-sm font-extrabold">{row.displayName}</p>
              {/if}
              <p class="ui-stats-player-meta">
                {row.positions.slice(0, 2).join('/')} · {row.games} GP
              </p>
            </div>
            <div class="shrink-0 text-right">
              <p class="font-display text-xl font-extrabold tabular-nums">
                {statValues === 'totals' ? Math.round(row.points) : row.ppg.toFixed(1)}
              </p>
              <p class="ui-micro">PPG</p>
            </div>
          </div>
          <dl class="mt-2.5 grid grid-cols-3 gap-x-2 gap-y-1.5 border-t border-line-soft pt-2.5">
            {#each statColumns.filter((column) => !['games', 'points', 'fgAttempts', 'threeAttempts', 'ftAttempts', 'threeMade'].includes(column.key)) as column (column.key)}
              <div class="min-w-0">
                <dt class="ui-micro truncate">{column.label}</dt>
                <dd class="truncate font-mono text-xs font-semibold tabular-nums">
                  {column.value(row)}
                </dd>
              </div>
            {/each}
          </dl>
        </article>
      {/each}
    {/snippet}
  </PlayerStatsSection>
</div>

{#if canOpenProfile && index !== null}
  <FullCourtPlayerScoutSheet
    ownRosterPlayer={isUserTeam}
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
      }
    }}
  />
{/if}

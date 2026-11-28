<script lang="ts">
  import {
    CAP_RUSH_CONFERENCE_NAMES,
    CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS,
    type HoopRushManifest,
  } from '@hoop-rush/data-contracts';
  import type {
    FullCourtAwardsBoard,
    FullCourtNotableMomentsSummary,
    FullCourtPlayerSeasonRow,
    FullCourtStandings,
  } from '@hoop-rush/engine';
  import { onMount } from 'svelte';
  import ConferenceStandingsTable from '#lib/components/basketball/ConferenceStandingsTable.svelte';
  import PlayerStatsSection from '#lib/components/basketball/PlayerStatsSection.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { getManifest } from '#lib/data.js';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtAwardsPanel from './FullCourtAwardsPanel.svelte';
  import FullCourtMomentsPanel from './FullCourtMomentsPanel.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import { fullCourtSeasonStatColumns } from './full-court-season-stats.ts';

  let {
    awards,
    rosterStats,
    userTeamId,
    standings,
    art = null,
    moments = null,
  }: {
    awards: FullCourtAwardsBoard;
    rosterStats: readonly FullCourtPlayerSeasonRow[];
    userTeamId: string;
    standings: FullCourtStandings;
    art?: FullCourtArt | null;
    moments?: FullCourtNotableMomentsSummary | null;
  } = $props();

  let manifest = $state.raw<HoopRushManifest | null>(null);
  onMount(() => {
    let mounted = true;
    void getManifest()
      .then((loaded) => {
        if (mounted) manifest = loaded;
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  });

  const teamRows = $derived([...rosterStats].sort((left, right) => right.mpg - left.mpg));
  const statColumns = $derived(fullCourtSeasonStatColumns(teamRows, { includeDetailed: false }));
</script>

<FullCourtAwardsPanel {awards} rosterStats={teamRows} {userTeamId} {art} />

{#if moments !== null}
  <FullCourtMomentsPanel
    userMoments={moments.userMoments}
    leagueMoments={moments.leagueMoments}
    {art}
  />
{/if}

<Panel as="section" padding="md" aria-label="Team statistics">
  <SectionHeading
    eyebrow="The box score"
    title="Season averages"
    level={2}
    size="sm"
    description="Regular-season per-game averages for your roster, taken from the saved game results."
  />
  {#if teamRows.length === 0}
    <p class="mt-3 text-xs text-muted-foreground">No player statistics were saved for this run.</p>
  {:else}
    <PlayerStatsSection
      class="mt-3"
      surface="none"
      rows={teamRows}
      columns={statColumns}
      rowKey={(row) => row.playerId}
      caption="Your roster's regular-season averages"
      tableClass="min-w-[720px] text-xs"
      statCellClass="font-mono"
    >
      {#snippet identity(row)}
        <div class="flex min-w-40 items-center gap-2">
          <FullCourtPortrait player={row} {art} size="xs" />
          <span class="min-w-0">
            <span class="block truncate">{row.displayName}</span>
            <span class="font-mono text-[9px] text-muted-foreground">
              {row.positions.join('/')} · {row.starts} starts
            </span>
          </span>
        </div>
      {/snippet}
    </PlayerStatsSection>
  {/if}
</Panel>

<Panel as="section" padding="md" aria-label="Final standings">
  <SectionHeading
    eyebrow="League"
    title="Final standings"
    level={2}
    size="sm"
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
      {manifest}
    />
    <ConferenceStandingsTable
      conferenceLabel={CAP_RUSH_CONFERENCE_NAMES.east}
      caption="East final standings"
      rows={standings.east}
      {userTeamId}
      {manifest}
    />
  </div>
</Panel>

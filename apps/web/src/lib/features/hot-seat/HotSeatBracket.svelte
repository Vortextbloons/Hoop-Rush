<script lang="ts">
  import type { HotSeatPlayoffState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import PlayoffBracket from '#lib/components/basketball/PlayoffBracket.svelte';
  import type {
    BracketPlacement,
    BracketSeries,
    BracketTeamIdentity,
  } from '#lib/components/basketball/playoff-bracket.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { teamIdentityOf } from './hot-seat-presentation.js';

  let {
    teams,
    seasonKey,
    userTeamId,
    playoffs,
  }: {
    teams: readonly HotSeatTeam[];
    seasonKey: string;
    userTeamId: string;
    playoffs: HotSeatPlayoffState;
  } = $props();

  const teamById = $derived(new Map<string, HotSeatTeam>(teams.map((team) => [team.teamId, team])));
  const seedById = $derived.by(() => {
    const seeds = new Map<string, number>();
    for (const entry of playoffs.series) {
      seeds.set(entry.highTeamId, entry.highSeed);
      seeds.set(entry.lowTeamId, entry.lowSeed);
    }
    return seeds;
  });

  function teamNameOf(teamId: string): string {
    return teamById.get(teamId)?.displayName ?? teamId;
  }

  function teamSeedOf(teamId: string): number {
    return seedById.get(teamId) ?? 0;
  }

  function identityOf(teamId: string): BracketTeamIdentity | null {
    const team = teamById.get(teamId);
    if (team === undefined) return null;
    return {
      franchiseId: team.teamId,
      teamExternalId: '',
      abbreviation: team.abbreviation,
    };
  }

  function placementOf(entry: BracketSeries): BracketPlacement | null {
    if (entry.round === playoffs.totalRounds) return { conference: 'finals', order: 0 };
    const conference = teamById.get(entry.highTeamId)?.conference;
    return conference === undefined ? null : { conference, order: entry.seriesSlot };
  }
</script>

<PlayoffBracket
  series={playoffs.series}
  {teamNameOf}
  {teamSeedOf}
  teamIdentityOf={identityOf}
  {userTeamId}
  ariaLabel="Playoff bracket"
  hideHeading
  {placementOf}
  neededWinsOf={() => 4}
  championTeamId={playoffs.championTeamId}
>
  {#snippet teamLogo({ teamId })}
    {@const team = teamById.get(teamId)}
    {#if team !== undefined}
      <TeamLogo team={teamIdentityOf(team)} {seasonKey} className="h-full w-full" />
    {/if}
  {/snippet}
</PlayoffBracket>

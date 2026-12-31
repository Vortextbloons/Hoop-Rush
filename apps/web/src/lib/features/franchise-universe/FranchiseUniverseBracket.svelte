<script lang="ts">
  import type { UniversePlayoffState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
  import PlayoffBracket from '#lib/components/basketball/PlayoffBracket.svelte';
  import type {
    BracketPlacement,
    BracketSeries,
    BracketTeamIdentity,
  } from '#lib/components/basketball/playoff-bracket.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { teamColorsOf, teamIdentityOf } from './universe-presentation.js';

  let {
    teams,
    seasonKey,
    userTeamId,
    playoffs,
    selectedSeriesId = null,
    onSeriesSelect = undefined,
    ariaLabel = 'Playoff bracket',
  }: {
    teams: readonly FranchiseUniverseTeam[];
    seasonKey: string;
    userTeamId: string;
    playoffs: UniversePlayoffState;
    selectedSeriesId?: string | null;
    onSeriesSelect?: ((series: BracketSeries) => void) | undefined;
    ariaLabel?: string;
  } = $props();

  const teamById = $derived(
    new Map<string, FranchiseUniverseTeam>(teams.map((team) => [team.teamId, team])),
  );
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

  function conferenceFromSeriesId(seriesId: string): 'east' | 'west' | 'finals' | null {
    const match = /^r\d+-([ewf])\d+$/i.exec(seriesId);
    if (match === null) return null;
    const code = match[1]?.toLowerCase();
    if (code === 'e') return 'east';
    if (code === 'w') return 'west';
    if (code === 'f') return 'finals';
    return null;
  }

  function placementOf(entry: BracketSeries): BracketPlacement | null {
    if (entry.round === playoffs.totalRounds) return { conference: 'finals', order: 0 };
    const idConference = conferenceFromSeriesId(entry.seriesId);
    if (idConference === 'finals') return { conference: 'finals', order: 0 };
    const conference = idConference ?? teamById.get(entry.highTeamId)?.conference;
    return conference === undefined ? null : { conference, order: entry.seriesSlot };
  }

  function teamStyleOf(teamId: string): string | null {
    const team = teamById.get(teamId);
    if (team === undefined) return null;
    const colors = teamColorsOf(team.teamId);
    return `--bracket-team-primary:${colors.primary};--bracket-team-secondary:${colors.secondary}`;
  }
</script>

<PlayoffBracket
  series={playoffs.series}
  {teamNameOf}
  {teamSeedOf}
  teamIdentityOf={identityOf}
  {userTeamId}
  {ariaLabel}
  hideHeading
  {placementOf}
  neededWinsOf={() => 4}
  championTeamId={playoffs.championTeamId}
  {teamStyleOf}
  {selectedSeriesId}
  {onSeriesSelect}
>
  {#snippet teamLogo({ teamId })}
    {@const team = teamById.get(teamId)}
    {#if team !== undefined}
      <TeamLogo team={teamIdentityOf(team)} {seasonKey} className="h-full w-full" />
    {/if}
  {/snippet}
</PlayoffBracket>

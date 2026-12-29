<script lang="ts">
  import type { RewritePlayoffSeries, RewriteScenario } from '@hoop-rush/data-contracts';
  import { rewriteSeriesNeededWins } from '@hoop-rush/engine';
  import PlayoffBracket from '#lib/components/basketball/PlayoffBracket.svelte';
  import type {
    BracketPlacement,
    BracketSeries,
    BracketTeamIdentity,
  } from '#lib/components/basketball/playoff-bracket.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';

  let {
    scenario,
    series,
    championTeamId = null,
  }: {
    scenario: RewriteScenario;
    series: readonly RewritePlayoffSeries[];
    championTeamId?: string | null;
  } = $props();

  const teamById = $derived(
    new Map<string, RewriteScenario['teams'][number]>(
      scenario.teams.map((team) => [team.teamId, team]),
    ),
  );
  const seedById = $derived.by(() => {
    const seeds = new Map<string, number>();
    for (const entry of series) {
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

  function teamIdentityOf(teamId: string): BracketTeamIdentity | null {
    const team = teamById.get(teamId);
    return team === undefined
      ? null
      : { franchiseId: team.teamId, teamExternalId: '', abbreviation: team.abbreviation };
  }

  /** Rewrite slots are per-conference (0..3, 0..1, 0), unlike the shared Cap Rush scheme. */
  function placementOf(entry: BracketSeries): BracketPlacement | null {
    if (entry.round === 4) return { conference: 'finals', order: 0 };
    const conference = teamById.get(entry.highTeamId)?.conference;
    return conference === undefined ? null : { conference, order: entry.seriesSlot };
  }

  function teamStyleOf(teamId: string): string | null {
    const team = teamById.get(teamId);
    return team === undefined
      ? null
      : `--bracket-team-primary:${team.colors.primary};--bracket-team-secondary:${team.colors.secondary}`;
  }
</script>

<div style={`--rw-accent:${scenario.colors.primary};--rw-accent-2:${scenario.colors.secondary}`}>
  <PlayoffBracket
    {series}
    {teamNameOf}
    {teamSeedOf}
    {teamIdentityOf}
    userTeamId={scenario.teamId}
    ariaLabel="Playoff bracket"
    variant="broadcast"
    hideHeading
    {placementOf}
    neededWinsOf={(entry) => rewriteSeriesNeededWins(scenario, entry.round)}
    {championTeamId}
    {teamStyleOf}
  >
    {#snippet teamLogo({ teamId, size })}
      {@const team = teamById.get(teamId)}
      {#if team !== undefined}
        <TeamLogo
          {team}
          seasonKey={scenario.seasonKey}
          size={size === 'champion' ? 'md' : 'xs'}
          className="rw-logo"
        />
      {/if}
    {/snippet}
  </PlayoffBracket>
</div>

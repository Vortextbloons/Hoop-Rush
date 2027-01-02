<script lang="ts">
  import type { UniverseGameSummary, UniverseState } from '@hoop-rush/data-contracts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import TeamBadge from '#lib/components/basketball/TeamBadge.svelte';
  import { teamNameOf } from './view-models.ts';

  let { game, run }: { game: UniverseGameSummary; run: UniverseState } = $props();

  const homeLines = $derived((game.boxScore ?? []).filter((line) => line.teamId === game.homeTeamId));
  const awayLines = $derived((game.boxScore ?? []).filter((line) => line.teamId === game.awayTeamId));

  function minutes(seconds: number): string {
    return `${Math.round(seconds / 60)}`;
  }
</script>

{#snippet teamBox(teamId: string, lines: typeof homeLines, points: number)}
  <div>
    <h4 class="font-display flex flex-wrap items-center gap-2 text-lg font-bold tracking-tight uppercase">
      <TeamBadge franchiseId={teamId} displayName={teamNameOf(run, teamId)} size="sm" />
      <span>{teamNameOf(run, teamId)}</span>
      {#if teamId === run.userTeamId}<Badge tone="primary">You</Badge>{/if}
      <Badge tone="neutral">{points} pts</Badge>
    </h4>
    <div class="table-scroll mt-2">
      <table>
        <caption class="sr-only">{teamNameOf(run, teamId)} box score</caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Min</th>
            <th scope="col">Pts</th>
            <th scope="col">Reb</th>
            <th scope="col">Ast</th>
            <th scope="col">Stl</th>
            <th scope="col">Blk</th>
            <th scope="col">TO</th>
            <th scope="col">FG</th>
            <th scope="col">3PT</th>
            <th scope="col">FT</th>
          </tr>
        </thead>
        <tbody>
          {#each lines as line (line.playerId)}
            <tr>
              <td
                >{line.displayName}{#if line.injuredInGame}
                  <span class="text-negative">(injured)</span>{/if}</td
              >
              <td>{minutes(line.seconds)}</td>
              <td>{line.points}</td>
              <td>{line.rebounds}</td>
              <td>{line.assists}</td>
              <td>{line.steals}</td>
              <td>{line.blocks}</td>
              <td>{line.turnovers}</td>
              <td>{line.fgm}-{line.fga}</td>
              <td>{line.tpm}-{line.tpa}</td>
              <td>{line.ftm}-{line.fta}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
{/snippet}

<Panel as="section" padding="md" aria-label="Game box score">
  <div class="flex flex-wrap items-center gap-2">
    <h3 class="font-display text-xl font-bold tracking-tight uppercase">
      {teamNameOf(run, game.awayTeamId)}
      {game.awayPoints} — {game.homePoints}
      {teamNameOf(run, game.homeTeamId)}
    </h3>
    {#if game.overtimePeriods > 0}<Badge tone="accent">{game.overtimePeriods} OT</Badge>{/if}
    <Badge tone="neutral">{game.phase === 'playoff' ? 'Playoffs' : 'Regular season'}</Badge>
  </div>

  {#if game.boxScore === undefined || game.boxScore.length === 0}
    <EmptyState
      title="No player box score kept for this game"
      message="This result was recorded before per-player lines were kept."
      surface="none"
    />
  {:else}
    <div class="mt-4 grid gap-6">
      {@render teamBox(game.awayTeamId, awayLines, game.awayPoints)}
      {@render teamBox(game.homeTeamId, homeLines, game.homePoints)}
    </div>
  {/if}
</Panel>

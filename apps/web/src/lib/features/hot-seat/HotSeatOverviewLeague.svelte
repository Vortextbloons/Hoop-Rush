<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { ArrowRight, Newspaper } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import { teamIdentityOf } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  const teamById = $derived(
    new Map<string, HotSeatTeam>(run.teams.map((team) => [team.teamId, team])),
  );
  const recentGames = $derived.by(() =>
    [...run.season.games]
      .sort(
        (left, right) =>
          left.slot - right.slot ||
          left.dayOffset - right.dayOffset ||
          left.gameId.localeCompare(right.gameId),
      )
      .slice(-30)
      .reverse()
      .slice(0, 5),
  );

  function teamOf(teamId: string): HotSeatTeam {
    return (
      teamById.get(teamId) ?? {
        teamId: teamId as HotSeatTeam['teamId'],
        displayName: teamId,
        abbreviation: teamId.slice(0, 3).toUpperCase(),
        conference: 'west',
        gmPersonality: 'balanced',
      }
    );
  }
</script>

<Panel
  as="section"
  padding="md"
  class="hs-glass hs-glass-rim grid min-w-0 gap-3"
  aria-label="Around the league"
>
  <div class="flex flex-wrap items-start justify-between gap-3">
    <div>
      <p class="hs-kicker">Around the league · {run.seasonKey}</p>
      <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">Latest scores</h2>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" tone="ghost" onclick={() => controller.setWireOpen(true)}>
        <Newspaper size={14} aria-hidden="true" /> Open Wire
      </Button>
      <Button size="sm" tone="ghost" onclick={() => controller.setTab('league')}>
        League center <ArrowRight size={13} aria-hidden="true" />
      </Button>
    </div>
  </div>

  {#if recentGames.length === 0}
    <p class="m-0 text-xs text-[var(--hs-muted)]">
      No games in the books yet. Tip off the season to populate the scoreboard.
    </p>
  {:else}
    <div class="hs-latest-scores">
      {#each recentGames as game (game.gameId)}
        {@const away = teamOf(game.awayTeamId)}
        {@const home = teamOf(game.homeTeamId)}
        {@const awayWon = game.awayPoints > game.homePoints}
        <article
          class="hs-league-score grid gap-1 rounded-[0.32rem] border border-[var(--hs-line-soft)] bg-[rgb(8_10_14/0.5)] px-2.5 py-2"
          data-user={game.homeTeamId === run.userTeamId || game.awayTeamId === run.userTeamId
            ? 'true'
            : undefined}
        >
          <div class="flex items-center justify-between gap-2">
            <span class="flex min-w-0 items-center gap-1.5">
              <TeamLogo team={teamIdentityOf(away)} seasonKey={run.seasonKey} size="xs" />
              <span class="truncate text-xs font-semibold">{away.abbreviation}</span>
            </span>
            <span
              class={[
                'hs-mono-num text-sm font-extrabold tabular-nums',
                awayWon ? 'text-[var(--hs-ink)]' : 'text-[var(--hs-muted)]',
              ]}
            >
              {game.awayPoints}
            </span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="flex min-w-0 items-center gap-1.5">
              <TeamLogo team={teamIdentityOf(home)} seasonKey={run.seasonKey} size="xs" />
              <span class="truncate text-xs font-semibold">{home.abbreviation}</span>
            </span>
            <span
              class={[
                'hs-mono-num text-sm font-extrabold tabular-nums',
                !awayWon ? 'text-[var(--hs-ink)]' : 'text-[var(--hs-muted)]',
              ]}
            >
              {game.homePoints}
            </span>
          </div>
          {#if (game.overtimePeriods ?? 0) > 0 || game.phase === 'playoff'}
            <div class="flex items-center gap-1">
              {#if game.phase === 'playoff'}
                <Badge tone="accent">Playoff</Badge>
              {/if}
              {#if (game.overtimePeriods ?? 0) > 0}
                <Badge tone="neutral">
                  {game.overtimePeriods === 1 ? 'OT' : `${game.overtimePeriods}OT`}
                </Badge>
              {/if}
            </div>
          {/if}
        </article>
      {/each}
    </div>
  {/if}
</Panel>

<style>
  .hs-latest-scores {
    display: grid;
    gap: 0.55rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 11.5rem), 1fr));
  }

  .hs-league-score[data-user='true'] {
    border-color: color-mix(in oklab, var(--hs-rim) 55%, var(--hs-line));
    background: color-mix(in oklab, var(--hs-rim) 8%, rgb(8 10 14 / 0.55));
  }
</style>

<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { ArrowRight, Newspaper } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import { cleanWireText, teamIdentityOf, wirePersonaMeta } from './hot-seat-presentation.js';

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
  const feed = $derived(controller.wireFeed);
  const wireLoading = $derived(controller.queryLoading['wire'] === true);
  const wireError = $derived(controller.queryErrors['wire'] ?? null);
  const wirePosts = $derived(feed?.posts.slice(0, 3) ?? []);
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
  const recentMoves = $derived([...run.leagueTransactions].reverse().slice(0, 5));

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
      <p class="hs-kicker">League pulse · {run.seasonKey}</p>
      <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
        Around the league
      </h2>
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

  <div class="grid min-w-0 gap-3 lg:grid-cols-3">
    <section class="grid min-w-0 content-start gap-2" aria-label="Hoop Wire headlines">
      <p class="hs-kicker">Hoop Wire</p>
      {#if wireLoading && feed === null}
        <p class="m-0 text-xs text-[var(--hs-muted)]">Loading headlines…</p>
      {:else if wireError !== null}
        <p class="m-0 text-xs text-[var(--hs-muted)]">Wire unavailable right now.</p>
      {:else if wirePosts.length === 0}
        <p class="m-0 text-xs text-[var(--hs-muted)]">
          Quiet timeline. Sim a game or make a move to light up the Wire.
        </p>
      {:else}
        <div class="grid gap-2">
          {#each wirePosts as post, index (`${post.sparkId ?? 'post'}-${index}`)}
            {@const persona = wirePersonaMeta(post.persona)}
            <article
              class="rounded-[0.32rem] border border-[var(--hs-line-soft)] bg-[rgb(8_10_14/0.5)] p-2.5"
            >
              <div class="flex items-center gap-2">
                <span
                  class="grid h-6 w-6 shrink-0 place-items-center rounded-full font-display text-[0.6rem] font-extrabold text-[#0b0c10]"
                  style:background={persona.color}
                  aria-hidden="true"
                >
                  {persona.initials}
                </span>
                <span
                  class="truncate font-mono text-[0.625rem] font-semibold text-[var(--hs-muted)]"
                >
                  {persona.label} · {persona.handle}
                </span>
                {#if post.teamName}
                  <span class="ml-auto truncate font-mono text-[0.6rem] text-[var(--hs-dim)]">
                    {post.teamName}
                  </span>
                {/if}
              </div>
              <h3 class="mt-1.5 mb-0 font-display text-base leading-tight font-extrabold uppercase">
                {cleanWireText(post.headline)}
              </h3>
              <p class="mt-1 mb-0 line-clamp-2 text-[0.72rem] leading-snug text-[var(--hs-muted)]">
                {cleanWireText(post.body)}
              </p>
            </article>
          {/each}
        </div>
      {/if}
    </section>

    <section class="grid min-w-0 content-start gap-2" aria-label="Recent league scores">
      <p class="hs-kicker">Latest scores</p>
      {#if recentGames.length === 0}
        <p class="m-0 text-xs text-[var(--hs-muted)]">
          No games in the books yet. Tip off the season to populate the scoreboard.
        </p>
      {:else}
        <div class="grid gap-1.5">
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
    </section>

    <section class="grid min-w-0 content-start gap-2" aria-label="League transactions">
      <p class="hs-kicker">League moves</p>
      {#if recentMoves.length === 0}
        <p class="m-0 text-xs text-[var(--hs-muted)]">
          No rival trades on the board yet. The league will start moving as the season unfolds.
        </p>
      {:else}
        <div class="grid gap-1.5">
          {#each recentMoves as move (move.transactionId)}
            <article
              class="grid gap-1 rounded-[0.32rem] border border-[var(--hs-line-soft)] bg-[rgb(8_10_14/0.5)] px-2.5 py-2"
            >
              <div class="flex items-center justify-between gap-2">
                <Badge tone="neutral">Trade</Badge>
                <span class="font-mono text-[0.625rem] text-[var(--hs-muted)]">
                  {move.seasonKey}
                </span>
              </div>
              <p class="m-0 text-[0.72rem] leading-snug text-[var(--hs-ink)]/85">
                {move.summary}
              </p>
            </article>
          {/each}
        </div>
      {/if}
    </section>
  </div>
</Panel>

<style>
  .hs-league-score[data-user='true'] {
    border-color: color-mix(in oklab, var(--hs-rim) 55%, var(--hs-line));
    background: color-mix(in oklab, var(--hs-rim) 8%, rgb(8 10 14 / 0.55));
  }
</style>

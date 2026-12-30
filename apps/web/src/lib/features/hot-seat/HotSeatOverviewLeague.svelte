<script lang="ts">
  import type {
    HotSeatState,
    HotSeatTeam,
    WireFeedPost,
    WirePersona,
  } from '@hoop-rush/data-contracts';
  import {
    ArrowLeftRight,
    ArrowRight,
    Flame,
    Newspaper,
    RefreshCw,
    Send,
    TrendingUp,
  } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HotSeatWirePost from './HotSeatWirePost.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import { teamIdentityOf, wirePersonaMeta } from './hot-seat-presentation.js';
  import { findWireTeam, personasInFeed, wireTrendingTopics } from './hot-seat-wire-social.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  type WireFilter = 'all' | WirePersona;

  const teamById = $derived(
    new Map<string, HotSeatTeam>(run.teams.map((team) => [team.teamId, team])),
  );
  const userTeam = $derived(teamOf(run.userTeamId));
  const feed = $derived(controller.wireFeed);
  const wireLoading = $derived(controller.queryLoading['wire'] === true);
  const wireError = $derived(controller.queryErrors['wire'] ?? null);
  const allPosts = $derived(feed?.posts ?? []);
  const feedPersonas = $derived(personasInFeed(allPosts));
  const personaCounts = $derived.by(() => {
    const counts = new Map<WirePersona, number>();
    for (const post of allPosts) counts.set(post.persona, (counts.get(post.persona) ?? 0) + 1);
    return counts;
  });
  const trending = $derived(wireTrendingTopics(allPosts, 5));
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
  const recentMoves = $derived([...run.leagueTransactions].reverse().slice(0, 4));

  let filter = $state<WireFilter>('all');
  let following = $state<ReadonlySet<WirePersona>>(new Set());
  let draft = $state('');
  let localPosts = $state<WireFeedPost[]>([]);
  let localCounter = $state(0);

  const visibleLocalPosts = $derived(filter === 'all' || filter === 'petty-fan' ? localPosts : []);
  const visibleFeedPosts = $derived.by(() =>
    (filter === 'all' ? allPosts : allPosts.filter((post) => post.persona === filter)).slice(0, 5),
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

  function toggleFollow(persona: WirePersona): void {
    const next = new Set(following);
    if (next.has(persona)) next.delete(persona);
    else next.add(persona);
    following = next;
  }

  function postToWire(): void {
    const text = draft.trim();
    if (!text) return;
    localCounter += 1;
    localPosts = [
      {
        persona: 'petty-fan',
        era: feed?.era ?? 'modern',
        sparkId: `local-${localCounter}`,
        playerName: null,
        teamName: userTeam.displayName,
        headline: '',
        body: text.slice(0, 280),
      },
      ...localPosts,
    ];
    draft = '';
  }
</script>

<Panel
  as="section"
  padding="md"
  class="hs-glass hs-glass-rim grid min-w-0 gap-4"
  aria-label="Around the league"
>
  <div class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0">
      <p class="hs-wire-live-line">
        <span class="hs-wire-live-dot" aria-hidden="true"></span>
        League pulse · {run.seasonKey}
        {#if allPosts.length > 0}
          · {allPosts.length} on the Wire
        {/if}
      </p>
      <h2 class="hs-wire-title">Around the league</h2>
      <p class="m-0 mt-1 max-w-[34rem] text-[0.82rem] leading-snug text-[var(--hs-muted)]">
        Scores, moves, and the loudest timeline in the league — all in one place.
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      {#if feedPersonas.length > 0}
        <div class="hs-wire-avatar-stack" aria-hidden="true">
          {#each feedPersonas.slice(0, 4) as persona (persona)}
            {@const meta = wirePersonaMeta(persona)}
            <span class="hs-wire-avatar-stack-item" style:background={meta.color}>
              {meta.initials}
            </span>
          {/each}
        </div>
      {/if}
      <Button size="sm" onclick={() => controller.setWireOpen(true)}>
        <Newspaper size={14} aria-hidden="true" /> Open Wire
      </Button>
      <Button size="sm" tone="ghost" onclick={() => controller.setTab('league')}>
        League center <ArrowRight size={13} aria-hidden="true" />
      </Button>
    </div>
  </div>

  <div class="grid min-w-0 items-start gap-4 lg:grid-cols-12">
    <!-- Hoop Wire timeline -->
    <section
      class="grid min-w-0 content-start gap-3 lg:col-span-7 xl:col-span-8"
      aria-label="Hoop Wire timeline"
    >
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="hs-wire-section-title">
          <Newspaper size={16} aria-hidden="true" /> Hoop Wire
        </h3>
        <span class="hs-wire-section-note">For you</span>
        <span class="ml-auto">
          <Button
            size="sm"
            tone="ghost"
            disabled={wireLoading}
            onclick={() => void controller.ensureWire(true)}
          >
            <RefreshCw size={13} aria-hidden="true" /> Refresh
          </Button>
        </span>
      </div>

      <!-- Composer -->
      <form
        class="hs-wire-composer"
        onsubmit={(event) => {
          event.preventDefault();
          postToWire();
        }}
      >
        <span class="hs-wire-composer-avatar" aria-hidden="true">
          {userTeam.abbreviation.slice(0, 3)}
        </span>
        <div class="min-w-0 flex-1">
          <label class="hs-wire-composer-label" for="hs-wire-composer-input">
            Say it for the timeline…
          </label>
          <textarea
            id="hs-wire-composer-input"
            class="hs-wire-composer-input"
            rows="2"
            maxlength="280"
            placeholder="Hot take, trade rumour, or victory lap — the Wire is listening."
            bind:value={draft}></textarea>
          <div class="flex flex-wrap items-center gap-2">
            <span class="hs-wire-composer-note">Session only — your take stays in this tab.</span>
            <span class="ml-auto flex items-center gap-2">
              <span
                class="hs-wire-composer-count"
                data-over={draft.trim().length > 260 ? 'true' : undefined}
              >
                {280 - draft.trim().length}
              </span>
              <Button size="sm" type="submit" disabled={draft.trim().length === 0}>
                <Send size={13} aria-hidden="true" /> Post
              </Button>
            </span>
          </div>
        </div>
      </form>

      <!-- Persona filters -->
      {#if feedPersonas.length > 1}
        <div class="hs-wire-filters" role="group" aria-label="Filter Wire by voice">
          <button
            type="button"
            class="hs-wire-filter"
            data-active={filter === 'all' ? 'true' : undefined}
            aria-pressed={filter === 'all'}
            onclick={() => (filter = 'all')}
          >
            For you <span>{allPosts.length}</span>
          </button>
          {#each feedPersonas as persona (persona)}
            {@const meta = wirePersonaMeta(persona)}
            <button
              type="button"
              class="hs-wire-filter"
              data-active={filter === persona ? 'true' : undefined}
              aria-pressed={filter === persona}
              onclick={() => (filter = persona)}
            >
              <span class="hs-wire-filter-dot" style:background={meta.color} aria-hidden="true"
              ></span>
              {meta.label} <span>{personaCounts.get(persona) ?? 0}</span>
            </button>
          {/each}
        </div>
      {/if}

      {#if wireLoading && feed === null && localPosts.length === 0}
        <div class="grid gap-3" aria-busy="true" aria-label="Loading headlines">
          {#each [0, 1, 2] as slot (slot)}
            <div class="hs-wire-skeleton">
              <span class="hs-wire-skeleton-avatar"></span>
              <div class="grid flex-1 gap-2">
                <span class="hs-wire-skeleton-line" style="width: 42%"></span>
                <span class="hs-wire-skeleton-line" style="width: 78%"></span>
                <span class="hs-wire-skeleton-line" style="width: 64%"></span>
              </div>
            </div>
          {/each}
        </div>
      {:else if wireError !== null && allPosts.length === 0}
        <div class="hs-wire-empty">
          <strong>Wire unavailable right now.</strong>
          <span>{wireError}</span>
          <Button size="sm" tone="secondary" onclick={() => void controller.ensureWire(true)}>
            <RefreshCw size={13} aria-hidden="true" /> Try again
          </Button>
        </div>
      {:else if visibleFeedPosts.length === 0 && visibleLocalPosts.length === 0}
        <div class="hs-wire-empty">
          <strong>
            {filter === 'all'
              ? 'Quiet timeline.'
              : `Nothing from ${wirePersonaMeta(filter).label} yet.`}
          </strong>
          <span>
            {filter === 'all'
              ? 'Sim a game or make a move to light up the Wire.'
              : 'Try another voice, or sim the next slate to get them talking.'}
          </span>
          {#if filter !== 'all'}
            <Button size="sm" tone="secondary" onclick={() => (filter = 'all')}>
              Show everything
            </Button>
          {/if}
        </div>
      {:else}
        <div class="grid gap-3">
          {#each visibleLocalPosts as post, index (`${post.sparkId ?? 'local'}-${index}`)}
            <HotSeatWirePost
              {post}
              team={findWireTeam(run.teams, post.teamName)}
              seasonKey={run.seasonKey}
              author={{
                name: 'You',
                handle: '@YourFrontOffice',
                initials: userTeam.abbreviation.slice(0, 2),
                color: '#f3f1eb',
                verified: false,
                label: 'Your take',
              }}
              threaded={visibleFeedPosts.length > 0 || visibleLocalPosts.length > 1}
            />
          {/each}
          {#each visibleFeedPosts as post, index (`${post.sparkId ?? 'post'}-${index}`)}
            <HotSeatWirePost
              {post}
              team={findWireTeam(run.teams, post.teamName)}
              seasonKey={run.seasonKey}
              threaded={index < visibleFeedPosts.length - 1 ||
                visibleLocalPosts.length > 0 ||
                visibleFeedPosts.length > 1}
            />
          {/each}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Button size="sm" tone="secondary" onclick={() => controller.setWireOpen(true)}>
            <Newspaper size={14} aria-hidden="true" />
            Show full timeline
            {#if feed !== null}
              ({feed.posts.length})
            {/if}
          </Button>
          <span class="text-[0.72rem] text-[var(--hs-dim)]">
            Ledger receipts, patience heat, and every league deal live in the Wire drawer.
          </span>
        </div>
      {/if}
    </section>

    <!-- Right rail: scores, moves, trending, voices -->
    <div class="grid min-w-0 content-start gap-3 lg:col-span-5 xl:col-span-4">
      <section class="hs-league-card" aria-label="Latest scores">
        <div class="hs-league-card-head">
          <h3 class="hs-wire-section-title">Latest scores</h3>
          <span class="hs-wire-section-note">Finals only</span>
        </div>
        {#if recentGames.length === 0}
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            No games in the books yet. Tip off the season to populate the scoreboard.
          </p>
        {:else}
          <div class="grid gap-1.5">
            {#each recentGames as game (game.gameId)}
              {@const away = teamOf(game.awayTeamId)}
              {@const home = teamOf(game.homeTeamId)}
              {@const awayWon = game.awayPoints > game.homePoints}
              {@const margin = Math.abs(game.awayPoints - game.homePoints)}
              {@const involvesUser =
                game.homeTeamId === run.userTeamId || game.awayTeamId === run.userTeamId}
              <article class="hs-league-score" data-user={involvesUser ? 'true' : undefined}>
                <div class="flex items-center gap-1.5">
                  <span class="hs-league-score-final">Final</span>
                  {#if game.phase === 'playoff'}
                    <Badge tone="accent">Playoff</Badge>
                  {/if}
                  {#if (game.overtimePeriods ?? 0) > 0}
                    <Badge tone="neutral">
                      {game.overtimePeriods === 1 ? 'OT' : `${game.overtimePeriods}OT`}
                    </Badge>
                  {/if}
                  {#if involvesUser}
                    <Badge tone="primary">You</Badge>
                  {/if}
                  <span class="ml-auto hs-mono-num text-[0.68rem] text-[var(--hs-dim)]">
                    +{margin}
                  </span>
                </div>
                <div class="mt-1 flex items-center justify-between gap-2">
                  <span class="flex min-w-0 items-center gap-1.5">
                    <TeamLogo team={teamIdentityOf(away)} seasonKey={run.seasonKey} size="xs" />
                    <span class="truncate text-xs font-semibold">{away.displayName}</span>
                    {#if awayWon}
                      <span class="hs-league-score-win-dot" aria-label="winner"></span>
                    {/if}
                  </span>
                  <span
                    class={[
                      'hs-mono-num text-base font-extrabold tabular-nums',
                      awayWon ? 'text-[var(--hs-ink)]' : 'text-[var(--hs-muted)]',
                    ]}
                  >
                    {game.awayPoints}
                  </span>
                </div>
                <div class="flex items-center justify-between gap-2">
                  <span class="flex min-w-0 items-center gap-1.5">
                    <TeamLogo team={teamIdentityOf(home)} seasonKey={run.seasonKey} size="xs" />
                    <span class="truncate text-xs font-semibold">{home.displayName}</span>
                    {#if !awayWon}
                      <span class="hs-league-score-win-dot" aria-label="winner"></span>
                    {/if}
                  </span>
                  <span
                    class={[
                      'hs-mono-num text-base font-extrabold tabular-nums',
                      !awayWon ? 'text-[var(--hs-ink)]' : 'text-[var(--hs-muted)]',
                    ]}
                  >
                    {game.homePoints}
                  </span>
                </div>
              </article>
            {/each}
          </div>
        {/if}
      </section>

      <section class="hs-league-card" aria-label="League transactions">
        <div class="hs-league-card-head">
          <h3 class="hs-wire-section-title">
            <ArrowLeftRight size={15} aria-hidden="true" /> League moves
          </h3>
          <Button size="sm" tone="ghost" onclick={() => controller.setTab('league')}>
            All moves <ArrowRight size={12} aria-hidden="true" />
          </Button>
        </div>
        {#if recentMoves.length === 0}
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            No rival trades on the board yet. The league will start moving as the season unfolds.
          </p>
        {:else}
          <div class="grid gap-1.5">
            {#each recentMoves as move (move.transactionId)}
              <article class="hs-league-move">
                <div class="flex items-center justify-between gap-2">
                  <Badge tone="neutral">Trade</Badge>
                  <span class="font-mono text-[0.625rem] text-[var(--hs-muted)]">
                    {move.seasonKey}
                  </span>
                </div>
                <p
                  class="m-0 mt-1 line-clamp-3 text-[0.75rem] leading-snug text-[var(--hs-ink)]/85"
                >
                  {move.summary}
                </p>
              </article>
            {/each}
          </div>
        {/if}
      </section>

      {#if trending.length > 0}
        <section class="hs-league-card" aria-label="Trending in the league">
          <div class="hs-league-card-head">
            <h3 class="hs-wire-section-title">
              <Flame size={15} aria-hidden="true" /> Trending now
            </h3>
            <span class="hs-wire-section-note">On the Wire</span>
          </div>
          <div class="grid gap-1">
            {#each trending as topic (topic.label)}
              {@const topicTeam =
                topic.kind === 'team' ? findWireTeam(run.teams, topic.label) : null}
              <button
                type="button"
                class="hs-wire-topic"
                onclick={() => controller.setWireOpen(true)}
                aria-label={`Open the Wire — trending: ${topic.label}`}
              >
                {#if topicTeam !== null}
                  <TeamLogo team={teamIdentityOf(topicTeam)} seasonKey={run.seasonKey} size="xs" />
                {:else}
                  <TrendingUp size={14} class="hs-wire-topic-icon" aria-hidden="true" />
                {/if}
                <span class="min-w-0 flex-1 text-left">
                  <span class="block truncate text-[0.82rem] font-bold text-[var(--hs-ink)]">
                    {topic.label}
                  </span>
                  <span class="block text-[0.68rem] text-[var(--hs-dim)]">
                    {topic.kind === 'hashtag'
                      ? 'Hashtag'
                      : topic.kind === 'player'
                        ? 'Player'
                        : 'Team'}
                    · {topic.mentions} mention{topic.mentions === 1 ? '' : 's'}
                  </span>
                </span>
              </button>
            {/each}
          </div>
        </section>
      {/if}

      {#if feedPersonas.length > 0}
        <section class="hs-league-card" aria-label="Voices on the Wire">
          <div class="hs-league-card-head">
            <h3 class="hs-wire-section-title">Voices to follow</h3>
            <span class="hs-wire-section-note">This feed</span>
          </div>
          <div class="grid gap-1">
            {#each feedPersonas as persona (persona)}
              {@const meta = wirePersonaMeta(persona)}
              {@const isFollowing = following.has(persona)}
              <div class="hs-wire-voice">
                <span class="hs-wire-voice-avatar" style:background={meta.color} aria-hidden="true">
                  {meta.initials}
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-[0.82rem] font-bold text-[var(--hs-ink)]">
                    {meta.name}
                  </span>
                  <span class="block truncate text-[0.68rem] text-[var(--hs-dim)]">
                    {meta.handle} · {meta.tagline}
                  </span>
                </span>
                <button
                  type="button"
                  class="hs-wire-follow"
                  data-active={isFollowing ? 'true' : undefined}
                  aria-pressed={isFollowing}
                  onclick={() => toggleFollow(persona)}
                >
                  {isFollowing ? 'Following' : 'Follow'}
                </button>
              </div>
            {/each}
          </div>
        </section>
      {/if}
    </div>
  </div>
</Panel>

<style>
  .hs-wire-live-line {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
  }

  .hs-wire-live-dot {
    width: 0.5rem;
    height: 0.5rem;
    flex: none;
    border-radius: 999px;
    background: #ef4444;
    box-shadow: 0 0 0 0 rgb(239 68 68 / 0.55);
    animation: hs-wire-pulse 2s ease-out infinite;
  }

  @keyframes hs-wire-pulse {
    0% {
      box-shadow: 0 0 0 0 rgb(239 68 68 / 0.5);
    }
    70% {
      box-shadow: 0 0 0 7px rgb(239 68 68 / 0);
    }
    100% {
      box-shadow: 0 0 0 0 rgb(239 68 68 / 0);
    }
  }

  .hs-wire-title {
    margin: 0.15rem 0 0;
    font-family: var(--hs-font-display);
    font-size: clamp(1.9rem, 3vw, 2.6rem);
    font-weight: 800;
    line-height: 0.95;
    letter-spacing: -0.01em;
    text-transform: uppercase;
    text-wrap: balance;
  }

  .hs-wire-avatar-stack {
    display: flex;
    flex: none;
  }

  .hs-wire-avatar-stack-item {
    display: grid;
    width: 1.85rem;
    height: 1.85rem;
    place-items: center;
    margin-left: -0.45rem;
    border: 2px solid var(--hs-bg-elev);
    border-radius: 999px;
    color: #0b0c10;
    font-family: var(--hs-font-display);
    font-size: 0.62rem;
    font-weight: 800;
  }

  .hs-wire-avatar-stack-item:first-child {
    margin-left: 0;
  }

  .hs-wire-section-title {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .hs-wire-section-note {
    color: var(--hs-dim);
    font-size: 0.72rem;
    font-weight: 600;
  }

  .hs-wire-composer {
    display: flex;
    gap: 0.7rem;
    padding: 0.85rem 0.95rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.85rem;
    background: rgb(8 10 14 / 0.5);
  }

  .hs-wire-composer-avatar {
    display: grid;
    width: 2.5rem;
    height: 2.5rem;
    flex: none;
    place-items: center;
    border-radius: 999px;
    background: var(--hs-rim);
    color: var(--hs-rim-ink);
    font-family: var(--hs-font-display);
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.02em;
  }

  .hs-wire-composer-label {
    display: block;
    margin-bottom: 0.35rem;
    color: var(--hs-ink);
    font-size: 0.82rem;
    font-weight: 700;
  }

  .hs-wire-composer-input {
    width: 100%;
    resize: vertical;
    border: 0;
    border-radius: 0.5rem;
    padding: 0.2rem 0.1rem;
    background: transparent;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.9rem;
    line-height: 1.5;
    outline: none;
  }

  .hs-wire-composer-input::placeholder {
    color: var(--hs-dim);
  }

  .hs-wire-composer-input:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-wire-composer-note {
    color: var(--hs-dim);
    font-size: 0.7rem;
  }

  .hs-wire-composer-count {
    color: var(--hs-dim);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-wire-composer-count[data-over='true'] {
    color: var(--hs-warn);
    font-weight: 700;
  }

  .hs-wire-filters {
    display: flex;
    gap: 0.4rem;
    overflow-x: auto;
    padding-bottom: 0.15rem;
    scrollbar-width: none;
  }

  .hs-wire-filters::-webkit-scrollbar {
    display: none;
  }

  .hs-wire-filter {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.4rem;
    min-height: 2rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    padding: 0.3rem 0.75rem;
    background: rgb(8 10 14 / 0.5);
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;
    transition:
      color var(--hs-dur-fast) ease,
      border-color var(--hs-dur-fast) ease,
      background-color var(--hs-dur-fast) ease;
  }

  .hs-wire-filter span {
    color: var(--hs-dim);
    font-variant-numeric: tabular-nums;
  }

  .hs-wire-filter:hover {
    color: var(--hs-ink);
    border-color: var(--hs-line-strong);
  }

  .hs-wire-filter[data-active='true'] {
    border-color: var(--hs-rim-border);
    background: var(--hs-rim-soft);
    color: var(--hs-ink);
  }

  .hs-wire-filter[data-active='true'] span {
    color: var(--hs-rim-text);
  }

  .hs-wire-filter:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-wire-filter-dot {
    width: 0.55rem;
    height: 0.55rem;
    flex: none;
    border-radius: 999px;
  }

  .hs-wire-empty {
    display: grid;
    justify-items: start;
    gap: 0.45rem;
    padding: 1rem 0.95rem;
    border: 1px dashed var(--hs-line-strong);
    border-radius: 0.85rem;
    color: var(--hs-muted);
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .hs-wire-empty strong {
    color: var(--hs-ink);
    font-size: 0.9rem;
  }

  .hs-wire-skeleton {
    display: flex;
    gap: 0.7rem;
    padding: 0.9rem 0.95rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.85rem;
    background: rgb(8 10 14 / 0.5);
  }

  .hs-wire-skeleton-avatar {
    width: 2.75rem;
    height: 2.75rem;
    flex: none;
    border-radius: 999px;
    background: var(--hs-line-strong);
    animation: hs-wire-skeleton-pulse 1.3s ease-in-out infinite;
  }

  .hs-wire-skeleton-line {
    display: block;
    height: 0.7rem;
    border-radius: 999px;
    background: var(--hs-line-strong);
    animation: hs-wire-skeleton-pulse 1.3s ease-in-out infinite;
  }

  @keyframes hs-wire-skeleton-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 0.9;
    }
  }

  .hs-league-card {
    min-width: 0;
    padding: 0.85rem 0.9rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.85rem;
    background: rgb(8 10 14 / 0.45);
  }

  .hs-league-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.65rem;
  }

  .hs-league-score {
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.55rem;
    background: rgb(8 10 14 / 0.5);
  }

  .hs-league-score[data-user='true'] {
    border-color: color-mix(in oklab, var(--hs-rim) 55%, var(--hs-line));
    background: color-mix(in oklab, var(--hs-rim) 8%, rgb(8 10 14 / 0.55));
  }

  .hs-league-score-final {
    color: var(--hs-dim);
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hs-league-score-win-dot {
    width: 0.4rem;
    height: 0.4rem;
    flex: none;
    border-radius: 999px;
    background: var(--hs-gold);
  }

  .hs-league-move {
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.55rem;
    background: rgb(8 10 14 / 0.5);
  }

  .hs-wire-topic {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.6rem;
    border: 0;
    border-radius: 0.55rem;
    padding: 0.5rem 0.55rem;
    background: transparent;
    color: inherit;
    font-family: var(--hs-font-body);
    cursor: pointer;
    transition: background-color var(--hs-dur-fast) ease;
  }

  .hs-wire-topic:hover {
    background: rgb(243 241 235 / 0.06);
  }

  .hs-wire-topic:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }

  .hs-wire-topic-icon {
    flex: none;
    color: var(--hs-warn);
  }

  .hs-wire-voice {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.45rem 0.35rem;
  }

  .hs-wire-voice-avatar {
    display: grid;
    width: 2.25rem;
    height: 2.25rem;
    flex: none;
    place-items: center;
    border-radius: 999px;
    color: #0b0c10;
    font-family: var(--hs-font-display);
    font-size: 0.72rem;
    font-weight: 800;
  }

  .hs-wire-follow {
    flex: none;
    min-height: 2rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    padding: 0.3rem 0.8rem;
    background: var(--hs-ink);
    color: #0b0c10;
    font-family: var(--hs-font-body);
    font-size: 0.75rem;
    font-weight: 700;
    cursor: pointer;
    transition:
      background-color var(--hs-dur-fast) ease,
      color var(--hs-dur-fast) ease,
      border-color var(--hs-dur-fast) ease;
  }

  .hs-wire-follow:hover {
    filter: brightness(0.92);
  }

  .hs-wire-follow[data-active='true'] {
    border-color: var(--hs-line-strong);
    background: transparent;
    color: var(--hs-ink);
  }

  .hs-wire-follow:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-wire-live-dot,
    .hs-wire-skeleton-avatar,
    .hs-wire-skeleton-line {
      animation: none;
    }
  }
</style>

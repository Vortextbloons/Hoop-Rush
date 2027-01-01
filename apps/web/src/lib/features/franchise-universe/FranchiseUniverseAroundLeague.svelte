<script lang="ts">
  import type { UniverseState, WireFeedPost, WirePersona } from '@hoop-rush/data-contracts';
  import { WIRE_PERSONAS } from '@hoop-rush/data-contracts';
  import {
    Activity,
    BadgeCheck,
    BookOpen,
    ChevronDown,
    ChevronUp,
    Flame,
    Hash,
    Megaphone,
    Newspaper,
    RefreshCw,
    Send,
    UserRound,
    Users,
    X,
  } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import FranchiseUniverseWireAvatar from './FranchiseUniverseWireAvatar.svelte';
  import FranchiseUniverseWirePost from './FranchiseUniverseWirePost.svelte';
  import { useUniverseController } from './universe-context.js';
  import { teamIdentityOf, wirePersonaMeta } from './universe-presentation.js';
  import { teamMapOf, teamOf } from './universe-presentation-teams.js';
  import { leaguePulseForRun } from './universe-league-pulse.js';
  import { wireLeagueRumors } from './universe-wire-rumors.js';
  import { loadLocalWirePosts, saveLocalWirePosts } from './universe-wire-interactions.ts';
  import { findWireTeam, personasInFeed, wirePostAgeLabelFor, wireTrendingTopics } from './universe-wire-social.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  type WireFilter = 'all' | 'following' | 'my-team' | WirePersona;

  function openPlayerByName(playerName: string): void {
    controller.openPlayerByName(playerName);
  }

  const FOLLOW_KEY = 'hoop-rush.franchise-universe.wire-follows';

  function loadFollowing(): ReadonlySet<WirePersona> {
    try {
      if (typeof localStorage === 'undefined') return new Set();
      const raw = localStorage.getItem(FOLLOW_KEY);
      if (raw === null) return new Set();
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return new Set();
      const valid = new Set<string>(WIRE_PERSONAS);
      return new Set(parsed.filter((value): value is WirePersona => typeof value === 'string' && valid.has(value)));
    } catch {
      return new Set();
    }
  }

  function saveFollowing(next: ReadonlySet<WirePersona>): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(FOLLOW_KEY, JSON.stringify([...next]));
      }
    } catch {
      // Follow state persistence is best-effort.
    }
  }

  function matchesTopic(post: WireFeedPost, topicLabel: string): boolean {
    const needle = topicLabel.toLowerCase();
    return [post.headline, post.body, post.teamName ?? '', post.playerName ?? ''].some((value) => value.toLowerCase().includes(needle));
  }

  let filter = $state<WireFilter>('all');
  let topic = $state<string | null>(null);
  let expanded = $state(false);
  let rumorsExpanded = $state(false);
  let following = $state<ReadonlySet<WirePersona>>(loadFollowing());
  let draft = $state('');
  let composerOpen = $state(false);
  let localPosts = $state<WireFeedPost[]>([...loadLocalWirePosts(run.runId)]);
  let localCounter = $state(0);

  const teamById = $derived(teamMapOf(run.teams));
  const userTeam = $derived(teamOf(teamById, run.userTeamId));
  const rosterNames = $derived(new Set(run.players.filter((p) => p.teamId === run.userTeamId).map((p) => p.displayName)));
  const feed = $derived(controller.wireFeed);
  const wireLoading = $derived(controller.queryLoading['wireFeed'] === true);
  const wireError = $derived(controller.queryErrors['wireFeed'] ?? null);
  const allPosts = $derived(feed?.posts ?? []);
  const feedPersonas = $derived(personasInFeed(allPosts));
  const personaCounts = $derived.by(() => {
    const counts = new Map<WirePersona, number>();
    for (const post of allPosts) counts.set(post.persona, (counts.get(post.persona) ?? 0) + 1);
    return counts;
  });
  const trending = $derived(wireTrendingTopics(allPosts, 5));
  const rumors = $derived(wireLeagueRumors(run, 7));
  const pulse = $derived(leaguePulseForRun(run));
  const visibleRumors = $derived(rumorsExpanded ? rumors : rumors.slice(0, 4));
  const recentGames = $derived.by(() =>
    [...run.season.games]
      .sort((left, right) => left.slot - right.slot || left.dayOffset - right.dayOffset || left.gameId.localeCompare(right.gameId))
      .slice(-30)
      .reverse()
      .slice(0, 5),
  );

  const filteredFeedPosts = $derived.by(() => {
    let posts = allPosts;
    if (filter === 'following') posts = posts.filter((post) => following.has(post.persona));
    else if (filter === 'my-team')
      posts = posts.filter(
        (post) => post.teamName === userTeam.displayName || (post.playerName !== null && rosterNames.has(post.playerName)),
      );
    else if (filter !== 'all') posts = posts.filter((post) => post.persona === filter);
    const activeTopic = topic;
    if (activeTopic !== null) {
      posts = posts.filter((post) => matchesTopic(post, activeTopic));
    }
    return posts;
  });
  const visibleFeedPosts = $derived(expanded ? filteredFeedPosts : filteredFeedPosts.slice(0, 5));
  const visibleLocalPosts = $derived.by(() => {
    if (filter !== 'all' && filter !== 'petty-fan' && filter !== 'following' && filter !== 'my-team') return [];
    const activeTopic = topic;
    if (activeTopic !== null) {
      return localPosts.filter((post) => matchesTopic(post, activeTopic));
    }
    return localPosts;
  });
  const canExpand = $derived(filteredFeedPosts.length > 5);
  const showEmpty = $derived(
    !(wireLoading && feed === null && localPosts.length === 0) &&
      wireError === null &&
      visibleFeedPosts.length === 0 &&
      visibleLocalPosts.length === 0,
  );

  function toggleFollow(persona: WirePersona): void {
    const next = new Set(following);
    if (next.has(persona)) next.delete(persona);
    else next.add(persona);
    following = next;
    saveFollowing(next);
  }

  function toggleTopic(label: string): void {
    topic = topic === label ? null : label;
    expanded = false;
  }

  function clearFilters(): void {
    filter = 'all';
    topic = null;
  }

  function postToWire(): void {
    const text = draft.trim();
    if (!text) return;
    localCounter += 1;
    localPosts = [
      {
        persona: 'petty-fan',
        era: feed?.era ?? 'modern',
        sparkId: `local-${run.runId}-${localCounter}`,
        playerName: null,
        teamName: userTeam.displayName,
        headline: '',
        body: text.slice(0, 280),
      },
      ...localPosts,
    ];
    saveLocalWirePosts(run.runId, localPosts);
    draft = '';
    composerOpen = false;
    filter = 'all';
    topic = null;
  }
</script>

<div class="hs-around grid min-w-0 gap-4" aria-label="Around the League">
  <div class="hs-around-grid">
    <!-- Hoop Wire timeline -->
    <section class="hs-around-feed" aria-label="Hoop Wire timeline">
      <div class="hs-around-feed-head">
        <div class="hs-around-feed-title">
          <h3
            class="hs-around-section-title inline-flex items-center m-0 text-[var(--hs-ink)] font-display hs-type-subhead font-extrabold uppercase"
          >
            <Newspaper size={16} aria-hidden="true" /> Hoop Wire
          </h3>
          <span class="text-[var(--hs-dim)] font-mono hs-type-micro font-semibold">For you</span>
          {#if topic !== null}
            <Button variant="chip" onclick={() => (topic = null)} aria-label={`Clear topic filter ${topic}`}>
              {topic}
              <X size={12} aria-hidden="true" />
            </Button>
          {/if}
        </div>
        <Button size="sm" tone="ghost" disabled={wireLoading} onclick={() => void controller.ensureWire(true)}>
          <RefreshCw size={13} class={wireLoading ? 'animate-spin' : undefined} aria-hidden="true" />
          Refresh
        </Button>
      </div>

      <!-- Composer: collapsed to a single Post action until used, so the
           first headline is visible on arrival. -->
      {#if !composerOpen}
        <div class="hs-wire-composer hs-wire-composer-collapsed">
          <FranchiseUniverseWireAvatar team={userTeam} seasonKey={run.seasonKey} initials={userTeam.abbreviation.slice(0, 2)} size="lg" />
          <Button size="sm" tone="secondary" class="flex-1" onclick={() => (composerOpen = true)}>
            <Send size={13} aria-hidden="true" /> Post to the Wire
          </Button>
        </div>
      {:else}
        <form
          class="hs-wire-composer"
          onsubmit={(event) => {
            event.preventDefault();
            postToWire();
          }}
        >
          <FranchiseUniverseWireAvatar team={userTeam} seasonKey={run.seasonKey} initials={userTeam.abbreviation.slice(0, 2)} size="lg" />
          <div class="min-w-0 flex-1">
            <label class="hs-wire-composer-label text-[var(--hs-muted)] hs-type-label font-bold" for="hs-wire-composer-input">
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
              <span class="text-[var(--hs-dim)] hs-type-micro">Saved with this franchise.</span>
              <span class="ml-auto flex items-center gap-2">
                <Button size="sm" tone="ghost" type="button" onclick={() => (composerOpen = false)}>Cancel</Button>
                <span
                  class="hs-wire-composer-count text-[var(--hs-muted)] font-mono hs-type-micro tabular-nums"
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
      {/if}

      <!-- Persona filters -->
      {#if feedPersonas.length > 1}
        <div class="hs-wire-filters" role="group" aria-label="Filter Wire by voice">
          <Button
            variant="chip"
            data-active={filter === 'all' ? 'true' : undefined}
            aria-pressed={filter === 'all'}
            onclick={() => (filter = 'all')}
          >
            For you <span>{allPosts.length}</span>
          </Button>
          <Button
            variant="chip"
            data-active={filter === 'my-team' ? 'true' : undefined}
            aria-pressed={filter === 'my-team'}
            onclick={() => (filter = 'my-team')}
          >
            My team
            <span>{allPosts.filter((post) => post.teamName === userTeam.displayName).length + localPosts.length}</span>
          </Button>
          {#if following.size > 0}
            <Button
              variant="chip"
              data-active={filter === 'following' ? 'true' : undefined}
              aria-pressed={filter === 'following'}
              onclick={() => (filter = 'following')}
            >
              Following <span>{allPosts.filter((post) => following.has(post.persona)).length}</span>
            </Button>
          {/if}
          {#each feedPersonas as persona (persona)}
            {@const meta = wirePersonaMeta(persona)}
            <Button
              variant="chip"
              data-active={filter === persona ? 'true' : undefined}
              aria-pressed={filter === persona}
              onclick={() => (filter = persona)}
            >
              <span class="hs-wire-filter-dot" style:background={meta.color} aria-hidden="true"></span>
              {meta.label} <span>{personaCounts.get(persona) ?? 0}</span>
            </Button>
          {/each}
        </div>
      {/if}

      {#if wireLoading && feed === null && localPosts.length === 0}
        <LoadingState variant="skeleton" title="Loading headlines" lines={9} />
      {:else if wireError !== null && allPosts.length === 0 && localPosts.length === 0}
        <EmptyState
          kind="error"
          focusOnError={false}
          class="hs-wire-empty"
          title="Wire unavailable right now."
          message={wireError}
          retry={() => void controller.ensureWire(true)}
          retryLabel="Try again"
        />
      {:else if showEmpty}
        {#snippet clearWireFilters()}
          <Button size="sm" tone="secondary" onclick={clearFilters}>Show everything</Button>
        {/snippet}
        <EmptyState
          surface="none"
          class="hs-wire-empty"
          title={topic !== null
            ? `No posts about ${topic} yet.`
            : filter === 'all'
              ? 'Quiet timeline.'
              : filter === 'following'
                ? 'Nothing from your follows yet.'
                : filter === 'my-team'
                  ? 'Nothing from your team yet.'
                  : `Nothing from ${wirePersonaMeta(filter).label} yet.`}
          message={topic !== null
            ? 'Try another trending topic, or clear the filter to see the full timeline.'
            : filter === 'all'
              ? 'Sim a game or make a move to light up the Wire.'
              : filter === 'following'
                ? 'Follow more voices below, or sim the next slate to get them talking.'
                : 'Try another voice, or sim the next slate to get them talking.'}
          actions={topic !== null || filter !== 'all' ? clearWireFilters : null}
        />
      {:else}
        <div class="grid gap-3">
          {#each visibleLocalPosts as post, index (`${post.sparkId ?? 'local'}-${index}`)}
            <FranchiseUniverseWirePost
              {post}
              team={findWireTeam(run.teams, post.teamName)}
              seasonKey={run.seasonKey}
              timestamp="Now"
              author={{
                name: 'You',
                handle: '@YourFrontOffice',
                initials: userTeam.abbreviation.slice(0, 2),
                color: 'var(--hs-rim)',
                verified: false,
                label: 'Your take',
                team: userTeam,
              }}
              threaded={index < visibleLocalPosts.length - 1 || visibleFeedPosts.length > 0}
              interactionRunId={run.runId}
              onPlayerSelect={openPlayerByName}
            />
          {/each}
          {#each visibleFeedPosts as post, index (`${post.sparkId ?? 'post'}-${index}`)}
            <FranchiseUniverseWirePost
              {post}
              team={findWireTeam(run.teams, post.teamName)}
              seasonKey={run.seasonKey}
              timestamp={wirePostAgeLabelFor(post, run)}
              threaded={index < visibleFeedPosts.length - 1}
              interactionRunId={run.runId}
              onPlayerSelect={openPlayerByName}
            />
          {/each}
        </div>
        <div class="hs-wire-feed-footer">
          {#if canExpand}
            <Button size="sm" tone="secondary" onclick={() => (expanded = !expanded)}>
              {#if expanded}
                <ChevronUp size={14} aria-hidden="true" /> Show fewer posts
              {:else}
                <ChevronDown size={14} aria-hidden="true" /> Show full timeline ({filteredFeedPosts.length})
              {/if}
            </Button>
          {/if}
          <Button
            size="sm"
            tone="ghost"
            onclick={() => document.getElementById('hs-wire-ledger-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <BookOpen size={14} aria-hidden="true" /> GM ledger &amp; heat below
          </Button>
          <span class="hs-wire-feed-hint text-[var(--hs-dim)] hs-type-micro">
            Ledger receipts, patience heat, and every league deal are collected below the feed.
          </span>
        </div>
      {/if}
    </section>

    <!-- Right rail: scores, rumors, trending, voices -->
    <aside class="hs-around-rail" aria-label="League pulse">
      {#if pulse.length > 0}
        <section class="hs-around-card" aria-label="League pulse digest">
          <h3
            class="hs-around-section-title inline-flex items-center m-0 text-[var(--hs-ink)] font-display hs-type-subhead font-extrabold uppercase"
          >
            <Activity size={15} aria-hidden="true" /> League pulse
          </h3>
          <div class="hs-around-pulse">
            {#each pulse as item (item.id)}
              <div class="hs-around-pulse-item" data-tone={item.tone}>
                <span class="hs-around-pulse-label text-[var(--hs-muted)] font-mono font-bold uppercase">{item.label}</span>
                <span class="hs-around-pulse-detail">{item.detail}</span>
              </div>
            {/each}
          </div>
        </section>
      {/if}

      <section class="hs-around-card" aria-label="Latest scores">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3
            class="hs-around-section-title inline-flex items-center m-0 text-[var(--hs-ink)] font-display hs-type-subhead font-extrabold uppercase"
          >
            Latest scores
          </h3>
          <span class="text-[var(--hs-dim)] font-mono hs-type-micro font-semibold">Finals only</span>
        </div>
        {#if recentGames.length === 0}
          <p class="hs-around-empty-copy m-0 text-[var(--hs-muted)] hs-type-label">
            No games in the books yet. Tip off the season to populate the scoreboard.
          </p>
        {:else}
          <div class="grid gap-1.5">
            {#each recentGames as game (game.gameId)}
              {@const away = teamOf(teamById, game.awayTeamId)}
              {@const home = teamOf(teamById, game.homeTeamId)}
              {@const awayWon = game.awayPoints > game.homePoints}
              {@const margin = Math.abs(game.awayPoints - game.homePoints)}
              {@const involvesUser = game.homeTeamId === run.userTeamId || game.awayTeamId === run.userTeamId}
              <article class="hs-around-score" data-user={involvesUser ? 'true' : undefined}>
                <div class="flex items-center gap-1.5">
                  <span class="hs-mono-num hs-type-micro font-bold tracking-[0.08em] text-[var(--hs-dim)] uppercase"> Final </span>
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
                  <span class="ml-auto hs-mono-num hs-type-label text-[var(--hs-dim)]">
                    +{margin}
                  </span>
                </div>
                <div class="mt-1 flex items-center justify-between gap-2">
                  <span class="flex min-w-0 items-center gap-1.5">
                    <TeamLogo team={teamIdentityOf(away)} seasonKey={run.seasonKey} size="xs" />
                    <span class="truncate text-xs font-semibold">{away.displayName}</span>
                    {#if awayWon}
                      <span class="hs-around-score-win" aria-label="Winner"></span>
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
                      <span class="hs-around-score-win" aria-label="Winner"></span>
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

      <section class="hs-around-card" aria-label="League rumors">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3
            class="hs-around-section-title inline-flex items-center m-0 text-[var(--hs-ink)] font-display hs-type-subhead font-extrabold uppercase"
          >
            <Megaphone size={15} aria-hidden="true" /> League rumors
          </h3>
          {#if rumors.length > 4}
            <Button tone="ghost" size="sm" aria-expanded={rumorsExpanded} onclick={() => (rumorsExpanded = !rumorsExpanded)}>
              {rumorsExpanded ? 'Fewer rumors' : 'All rumors'}
              {#if rumorsExpanded}
                <ChevronUp size={13} aria-hidden="true" />
              {:else}
                <ChevronDown size={13} aria-hidden="true" />
              {/if}
            </Button>
          {:else}
            <span class="text-[var(--hs-dim)] font-mono hs-type-micro font-semibold">Rumor mill</span>
          {/if}
        </div>
        {#if visibleRumors.length === 0}
          <p class="hs-around-empty-copy m-0 text-[var(--hs-muted)] hs-type-label">
            Quiet phones around the league. Sim games to get the rumor mill spinning.
          </p>
        {:else}
          <div class="hs-around-rumors">
            {#each visibleRumors as rumor (rumor.id)}
              {@const rumorTeam = rumor.teamId !== null ? (teamById.get(rumor.teamId) ?? null) : null}
              <article class="hs-around-rumor" data-tag={rumor.tag}>
                <div class="hs-around-rumor-meta">
                  <span class="hs-around-rumor-tag text-[var(--hs-muted)] font-mono font-bold uppercase">{rumor.tag}</span>
                  {#if rumorTeam !== null}
                    <span class="inline-flex items-center gap-1 text-[var(--hs-ink)] hs-type-micro font-bold">
                      <TeamLogo team={teamIdentityOf(rumorTeam)} seasonKey={run.seasonKey} size="xs" />
                      {rumorTeam.abbreviation}
                    </span>
                  {/if}
                  <span class="hs-around-rumor-age">{rumor.ageLabel}</span>
                </div>
                <p class="hs-around-rumor-text m-0 text-[var(--hs-muted)] hs-type-label">
                  {rumor.text}
                </p>
              </article>
            {/each}
          </div>
        {/if}
      </section>

      {#if trending.length > 0}
        <section class="hs-around-card" aria-label="Trending in the league">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3
              class="hs-around-section-title inline-flex items-center m-0 text-[var(--hs-ink)] font-display hs-type-subhead font-extrabold uppercase"
            >
              <Flame size={15} aria-hidden="true" /> Trending now
            </h3>
            <span class="text-[var(--hs-dim)] font-mono hs-type-micro font-semibold">On the Wire</span>
          </div>
          <div class="hs-around-topics">
            {#each trending as trendingTopic (trendingTopic.label)}
              {@const topicTeam = trendingTopic.kind === 'team' ? findWireTeam(run.teams, trendingTopic.label) : null}
              <Button
                variant="surface"
                class="hs-around-topic"
                data-active={topic === trendingTopic.label ? 'true' : undefined}
                aria-pressed={topic === trendingTopic.label}
                aria-label={`Filter Hoop Wire by trending topic ${trendingTopic.label}`}
                onclick={() => toggleTopic(trendingTopic.label)}
              >
                {#if topicTeam !== null}
                  <span class="hs-around-topic-icon inline-grid flex-none place-items-center text-[var(--hs-muted)]">
                    <TeamLogo team={teamIdentityOf(topicTeam)} seasonKey={run.seasonKey} size="xs" />
                  </span>
                {:else if trendingTopic.kind === 'hashtag'}
                  <span class="hs-around-topic-icon inline-grid flex-none place-items-center text-[var(--hs-muted)]"
                    ><Hash size={14} aria-hidden="true" /></span
                  >
                {:else}
                  <span class="hs-around-topic-icon inline-grid flex-none place-items-center text-[var(--hs-muted)]">
                    <UserRound size={14} aria-hidden="true" />
                  </span>
                {/if}
                <span class="min-w-0 flex-1 text-left">
                  <span class="hs-around-topic-label hs-type-label font-bold truncate">{trendingTopic.label}</span>
                  <span class="hs-around-topic-meta">
                    {trendingTopic.kind === 'hashtag' ? 'Hashtag' : trendingTopic.kind === 'player' ? 'Player' : 'Team'}
                    · {trendingTopic.mentions} mention{trendingTopic.mentions === 1 ? '' : 's'}
                  </span>
                </span>
                {#if topic === trendingTopic.label}
                  <span class="hs-around-topic-active font-mono font-bold uppercase">Filtering</span>
                {/if}
              </Button>
            {/each}
          </div>
        </section>
      {/if}

      <section class="hs-around-card" aria-label="Who to follow">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3
            class="hs-around-section-title inline-flex items-center m-0 text-[var(--hs-ink)] font-display hs-type-subhead font-extrabold uppercase"
          >
            <Users size={15} aria-hidden="true" /> Who to follow
          </h3>
          <span class="text-[var(--hs-dim)] font-mono hs-type-micro font-semibold">Wire voices</span>
        </div>
        <div class="grid gap-2">
          {#each WIRE_PERSONAS as voice (voice)}
            {@const meta = wirePersonaMeta(voice)}
            {@const isFollowing = following.has(voice)}
            <div class="hs-around-voice">
              <FranchiseUniverseWireAvatar persona={voice} size="md" />
              <span class="min-w-0 flex-1">
                <span class="hs-around-voice-name flex items-center text-[var(--hs-ink)] hs-type-label font-bold truncate">
                  {meta.name}
                  {#if meta.verified}
                    <span class="hs-around-voice-verified">
                      <BadgeCheck size={13} aria-label="Verified account" />
                    </span>
                  {/if}
                </span>
                <span class="hs-around-voice-meta text-[var(--hs-dim)] hs-type-micro truncate" title={`${meta.handle} · ${meta.tagline}`}>
                  {meta.handle} · {meta.tagline}
                </span>
              </span>
              <Button
                variant="chip"
                data-active={isFollowing ? 'true' : undefined}
                aria-pressed={isFollowing}
                onclick={() => toggleFollow(voice)}
              >
                {isFollowing ? 'Following' : 'Follow'}
              </Button>
            </div>
          {/each}
        </div>
      </section>
    </aside>
  </div>
</div>

<style>
  .hs-around {
    min-width: 0;
  }
  .hs-around-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(17rem, 0.75fr);
    gap: 0.9rem;
    align-items: start;
    min-width: 0;
  }
  .hs-around-feed,
  .hs-around-card {
    display: grid;
    align-content: start;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.85rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: var(--hs-surface-1);
    box-shadow: inset 0 1px 0 rgb(243 241 235 / 0.05);
  }
  .hs-around-feed-head,
  .hs-around-feed-title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }
  .hs-around-section-title {
    gap: 0.38rem;
    letter-spacing: 0.01em;
  }
  .hs-wire-composer {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    padding: 0.15rem 0.1rem;
  }
  .hs-wire-composer-collapsed {
    align-items: center;
  }
  .hs-wire-composer-label {
    display: block;
    margin-bottom: 0.25rem;
  }
  .hs-wire-composer-input {
    width: 100%;
    resize: vertical;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.45);
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.76rem;
    line-height: 1.4;
    padding: 0.45rem 0.55rem;
  }
  .hs-wire-composer-input:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .hs-wire-composer-count[data-over='true'] {
    color: var(--hs-bad);
  }
  .hs-wire-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.32rem;
  }
  .hs-wire-filter-dot {
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 999px;
  }
  .hs-wire-empty {
    justify-items: start;
    gap: 0.3rem;
    padding: 1rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
  }
  .hs-wire-empty strong {
    color: var(--hs-ink);
    font-size: 0.78rem;
  }
  /* Wire loading/empty/error states are shared LoadingState/EmptyState. */
  .hs-wire-feed-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    padding-top: 0.2rem;
  }
  .hs-wire-feed-hint {
    flex-basis: 100%;
    line-height: 1.4;
  }
  .hs-around-rail {
    display: grid;
    align-content: start;
    gap: 0.75rem;
    min-width: 0;
  }
  .hs-around-card {
    gap: 0.55rem;
    padding: 0.75rem;
  }
  .hs-around-empty-copy {
    line-height: 1.45;
  }
  .hs-around-score {
    display: grid;
    gap: 0.25rem;
    padding: 0.45rem 0.5rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-around-score[data-user='true'] {
    border-color: color-mix(in oklab, var(--hs-select) 44%, var(--hs-line));
  }
  .hs-around-score-win {
    display: inline-block;
    width: 0.34rem;
    height: 0.34rem;
    border-radius: 999px;
    background: var(--hs-good);
  }
  .hs-around-rumors {
    display: grid;
    gap: 0.45rem;
  }
  .hs-around-rumor {
    display: grid;
    gap: 0.22rem;
    padding-bottom: 0.45rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-around-rumor:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }
  .hs-around-pulse {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem 0.8rem;
  }
  .hs-around-pulse-item {
    display: grid;
    align-content: start;
    gap: 0.15rem;
    min-width: 0;
    padding: 0.35rem 0.5rem;
    border-left: 3px solid var(--hs-line);
    background: rgb(8 10 14 / 0.35);
  }
  .hs-around-pulse-item[data-tone='danger'] {
    border-left-color: rgb(239 77 77 / 0.6);
  }
  .hs-around-pulse-item[data-tone='warning'] {
    border-left-color: var(--hs-warn);
  }
  .hs-around-pulse-item[data-tone='positive'] {
    border-left-color: var(--hs-good);
  }
  .hs-around-pulse-label {
    font-size: 0.62rem;
    letter-spacing: 0.04em;
  }
  .hs-around-pulse-detail {
    color: var(--hs-muted);
    font-size: 0.74rem;
    line-height: 1.4;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  @media (max-width: 639px) {
    .hs-around-pulse {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .hs-around-rumor-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }
  .hs-around-rumor-tag {
    padding: 0.08rem 0.34rem;
    border-radius: 0.18rem;
    background: rgb(243 241 235 / 0.07);
    font-size: 0.62rem;
    letter-spacing: 0.04em;
  }
  .hs-around-rumor-age {
    margin-left: auto;
    color: var(--hs-dim);
    font-size: 0.62rem;
  }
  .hs-around-rumor-text {
    line-height: 1.4;
  }
  .hs-around-topics {
    display: grid;
    gap: 0.32rem;
  }
  :global(.hs-around-topic) {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    width: 100%;
    padding: 0.38rem 0.42rem;
    border: 1px solid transparent;
    border-radius: var(--hs-radius-sm);
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  :global(.hs-around-topic:hover) {
    background: rgb(243 241 235 / 0.04);
  }
  :global(.hs-around-topic[data-active='true']) {
    border-color: var(--hs-line);
    background: rgb(243 241 235 / 0.05);
  }
  .hs-around-topic-icon {
    width: 1.7rem;
    height: 1.7rem;
    border-radius: 0.28rem;
    background: rgb(243 241 235 / 0.06);
  }
  .hs-around-topic-icon :global(.team-logo) {
    width: 100%;
    height: 100%;
  }
  .hs-around-topic-label {
    display: block;
  }
  .hs-around-topic-meta {
    display: block;
    margin-top: 0.08rem;
    color: var(--hs-dim);
    font-size: 0.62rem;
  }
  .hs-around-topic-active {
    color: var(--hs-select);
    font-size: 0.62rem;
  }
  .hs-around-voice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }
  .hs-around-voice-name {
    gap: 0.22rem;
  }
  .hs-around-voice-verified {
    display: inline-flex;
    color: var(--hs-rim-text);
  }
  .hs-around-voice-meta {
    display: block;
  }
  @media (max-width: 1023px) {
    .hs-around-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 560px) {
    .hs-wire-composer {
      padding: 0.5rem;
    }
    .hs-around-feed,
    .hs-around-card {
      padding: 0.65rem;
    }
  }
</style>

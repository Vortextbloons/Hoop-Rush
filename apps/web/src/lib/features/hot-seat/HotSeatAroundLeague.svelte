<script lang="ts">
  import type {
    HotSeatState,
    HotSeatTeam,
    WireFeedPost,
    WirePersona,
  } from '@hoop-rush/data-contracts';
  import { WIRE_PERSONAS } from '@hoop-rush/data-contracts';
  import {
    ArrowRight,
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
  import HotSeatWireAvatar from './HotSeatWireAvatar.svelte';
  import HotSeatWirePost from './HotSeatWirePost.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import { teamIdentityOf, wirePersonaMeta } from './hot-seat-presentation.js';
  import { wireLeagueRumors } from './hot-seat-wire-rumors.js';
  import { recordBookLinesOf } from './hot-seat-flavor.js';
  import { findWireTeam, personasInFeed, wireTrendingTopics } from './hot-seat-wire-social.js';

  let {
    run,
    embedded = false,
  }: {
    run: HotSeatState;
    /** Rendered inside the League tab's News section: skip the page header. */
    embedded?: boolean;
  } = $props();

  const controller = useHotSeatController();

  type WireFilter = 'all' | WirePersona;

  const FOLLOW_KEY = 'hoop-rush.hot-seat.wire-follows';

  function loadFollowing(): ReadonlySet<WirePersona> {
    try {
      if (typeof localStorage === 'undefined') return new Set();
      const raw = localStorage.getItem(FOLLOW_KEY);
      if (raw === null) return new Set();
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return new Set();
      const valid = new Set<string>(WIRE_PERSONAS);
      return new Set(
        parsed.filter(
          (value): value is WirePersona => typeof value === 'string' && valid.has(value),
        ),
      );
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
    return [post.headline, post.body, post.teamName ?? '', post.playerName ?? ''].some((value) =>
      value.toLowerCase().includes(needle),
    );
  }

  let filter = $state<WireFilter>('all');
  let topic = $state<string | null>(null);
  let expanded = $state(false);
  let rumorsExpanded = $state(false);
  let following = $state<ReadonlySet<WirePersona>>(loadFollowing());
  let draft = $state('');
  let localPosts = $state<WireFeedPost[]>([]);
  let localCounter = $state(0);

  const teamById = $derived(
    new Map<string, HotSeatTeam>(run.teams.map((team) => [team.teamId, team])),
  );
  const userTeam = $derived(teamOf(run.userTeamId));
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
  const recordLines = $derived(recordBookLinesOf(run));
  const visibleRumors = $derived(rumorsExpanded ? rumors : rumors.slice(0, 4));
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

  const filteredFeedPosts = $derived.by(() => {
    let posts = allPosts;
    if (filter !== 'all') posts = posts.filter((post) => post.persona === filter);
    const activeTopic = topic;
    if (activeTopic !== null) {
      posts = posts.filter((post) => matchesTopic(post, activeTopic));
    }
    return posts;
  });
  const visibleFeedPosts = $derived(expanded ? filteredFeedPosts : filteredFeedPosts.slice(0, 5));
  const visibleLocalPosts = $derived.by(() => {
    if (filter !== 'all' && filter !== 'petty-fan') return [];
    const activeTopic = topic;
    if (activeTopic !== null) {
      return localPosts.filter((post) => matchesTopic(post, activeTopic));
    }
    return localPosts;
  });
  const canExpand = $derived(filteredFeedPosts.length > 5);
  const showEmpty =
    !(wireLoading && feed === null && localPosts.length === 0) &&
    wireError === null &&
    visibleFeedPosts.length === 0 &&
    visibleLocalPosts.length === 0;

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
        sparkId: `local-${localCounter}`,
        playerName: null,
        teamName: userTeam.displayName,
        headline: '',
        body: text.slice(0, 280),
      },
      ...localPosts,
    ];
    draft = '';
    filter = 'all';
    topic = null;
  }
</script>

<div class="hs-around grid min-w-0 gap-4" aria-label="Around the League">
  {#if !embedded}
    <header class="hs-around-head">
      <div class="min-w-0">
        <p class="hs-wire-live-line">
          <span class="hs-wire-live-dot" aria-hidden="true"></span>
          League pulse · {run.seasonKey}
          {#if allPosts.length > 0}
            · {allPosts.length} on the Wire
          {/if}
        </p>
        <h2 class="hs-wire-title">Around the League</h2>
        <p class="hs-wire-subtitle">
          Scores, moves, and the loudest timeline in the league — all in one place.
        </p>
      </div>
      <div class="hs-around-head-actions">
        {#if feedPersonas.length > 0}
          <div class="hs-wire-avatar-stack" aria-hidden="true">
            {#each feedPersonas.slice(0, 4) as persona (persona)}
              <span class="hs-wire-avatar-stack-item">
                <HotSeatWireAvatar {persona} size="sm" />
              </span>
            {/each}
          </div>
        {/if}
        <Button size="sm" tone="secondary" onclick={() => controller.setWireOpen(true)}>
          <Newspaper size={14} aria-hidden="true" /> Open Wire
        </Button>
        <Button size="sm" tone="ghost" onclick={() => controller.setTab('league')}>
          League center <ArrowRight size={13} aria-hidden="true" />
        </Button>
      </div>
    </header>
  {/if}

  {#if recordLines.length > 0}
    <section aria-label="Season record-book lines" class="grid gap-1.5">
      <p class="hs-kicker m-0 flex items-center gap-1.5">
        <BookOpen size={12} aria-hidden="true" /> Season record book
      </p>
      <div class="flex flex-wrap gap-x-5 gap-y-1">
        {#each recordLines as line (line.label)}
          <p class="m-0 text-xs text-[var(--hs-muted)]">
            <strong class="text-[var(--hs-ink)]">{line.label}:</strong>
            {line.text}
          </p>
        {/each}
      </div>
    </section>
  {/if}

  <div class="hs-around-grid">
    <!-- Hoop Wire timeline -->
    <section class="hs-around-feed" aria-label="Hoop Wire timeline">
      <div class="hs-around-feed-head">
        <div class="hs-around-feed-title">
          <h3 class="hs-around-section-title">
            <Newspaper size={16} aria-hidden="true" /> Hoop Wire
          </h3>
          <span class="hs-around-note">For you</span>
          {#if topic !== null}
            <button
              type="button"
              class="hs-around-topic-chip"
              onclick={() => (topic = null)}
              aria-label={`Clear topic filter ${topic}`}
            >
              {topic}
              <X size={12} aria-hidden="true" />
            </button>
          {/if}
        </div>
        <Button
          size="sm"
          tone="ghost"
          disabled={wireLoading}
          onclick={() => void controller.ensureWire(true)}
        >
          <RefreshCw
            size={13}
            class={wireLoading ? 'animate-spin' : undefined}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      <!-- Composer -->
      <form
        class="hs-wire-composer"
        onsubmit={(event) => {
          event.preventDefault();
          postToWire();
        }}
      >
        <HotSeatWireAvatar
          team={userTeam}
          seasonKey={run.seasonKey}
          initials={userTeam.abbreviation.slice(0, 2)}
          size="lg"
        />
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
      {:else if wireError !== null && allPosts.length === 0 && localPosts.length === 0}
        <div class="hs-wire-empty">
          <strong>Wire unavailable right now.</strong>
          <span>{wireError}</span>
          <Button size="sm" tone="secondary" onclick={() => void controller.ensureWire(true)}>
            <RefreshCw size={13} aria-hidden="true" /> Try again
          </Button>
        </div>
      {:else if showEmpty}
        <div class="hs-wire-empty">
          <strong>
            {#if topic !== null}
              No posts about {topic} yet.
            {:else if filter === 'all'}
              Quiet timeline.
            {:else}
              Nothing from {wirePersonaMeta(filter).label} yet.
            {/if}
          </strong>
          <span>
            {#if topic !== null}
              Try another trending topic, or clear the filter to see the full timeline.
            {:else if filter === 'all'}
              Sim a game or make a move to light up the Wire.
            {:else}
              Try another voice, or sim the next slate to get them talking.
            {/if}
          </span>
          {#if topic !== null || filter !== 'all'}
            <Button size="sm" tone="secondary" onclick={clearFilters}>Show everything</Button>
          {/if}
        </div>
      {:else}
        <div class="grid gap-3">
          {#each visibleLocalPosts as post, index (`${post.sparkId ?? 'local'}-${index}`)}
            <HotSeatWirePost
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
            />
          {/each}
          {#each visibleFeedPosts as post, index (`${post.sparkId ?? 'post'}-${index}`)}
            <HotSeatWirePost
              {post}
              team={findWireTeam(run.teams, post.teamName)}
              seasonKey={run.seasonKey}
              threaded={index < visibleFeedPosts.length - 1}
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
          <Button size="sm" tone="ghost" onclick={() => controller.setWireOpen(true)}>
            <BookOpen size={14} aria-hidden="true" /> Wire ledger &amp; heat
          </Button>
          <span class="hs-wire-feed-hint">
            Ledger receipts, patience heat, and every league deal live in the Wire drawer.
          </span>
        </div>
      {/if}
    </section>

    <!-- Right rail: scores, rumors, trending, voices -->
    <aside class="hs-around-rail" aria-label="League pulse">
      <section class="hs-around-card" aria-label="Latest scores">
        <div class="hs-around-card-head">
          <h3 class="hs-around-section-title">Latest scores</h3>
          <span class="hs-around-note">Finals only</span>
        </div>
        {#if recentGames.length === 0}
          <p class="hs-around-empty-copy">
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
              <article class="hs-around-score" data-user={involvesUser ? 'true' : undefined}>
                <div class="flex items-center gap-1.5">
                  <span
                    class="hs-mono-num text-[0.64rem] font-bold tracking-[0.08em] text-[var(--hs-dim)] uppercase"
                  >
                    Final
                  </span>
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
        <div class="hs-around-card-head">
          <h3 class="hs-around-section-title">
            <Megaphone size={15} aria-hidden="true" /> League rumors
          </h3>
          {#if rumors.length > 4}
            <button
              type="button"
              class="hs-around-link"
              aria-expanded={rumorsExpanded}
              onclick={() => (rumorsExpanded = !rumorsExpanded)}
            >
              {rumorsExpanded ? 'Fewer rumors' : 'All rumors'}
              {#if rumorsExpanded}
                <ChevronUp size={13} aria-hidden="true" />
              {:else}
                <ChevronDown size={13} aria-hidden="true" />
              {/if}
            </button>
          {:else}
            <span class="hs-around-note">Rumor mill</span>
          {/if}
        </div>
        {#if visibleRumors.length === 0}
          <p class="hs-around-empty-copy">
            Quiet phones around the league. Sim games to get the rumor mill spinning.
          </p>
        {:else}
          <div class="hs-around-rumors">
            {#each visibleRumors as rumor (rumor.id)}
              {@const rumorTeam =
                rumor.teamId !== null ? (teamById.get(rumor.teamId) ?? null) : null}
              <article class="hs-around-rumor" data-tag={rumor.tag}>
                <div class="hs-around-rumor-meta">
                  <span class="hs-around-rumor-tag">{rumor.tag}</span>
                  {#if rumorTeam !== null}
                    <span class="hs-around-rumor-team">
                      <TeamLogo
                        team={teamIdentityOf(rumorTeam)}
                        seasonKey={run.seasonKey}
                        size="xs"
                      />
                      {rumorTeam.abbreviation}
                    </span>
                  {/if}
                  <span class="hs-around-rumor-age">{rumor.ageLabel}</span>
                </div>
                <p class="hs-around-rumor-text">{rumor.text}</p>
              </article>
            {/each}
          </div>
        {/if}
      </section>

      {#if trending.length > 0}
        <section class="hs-around-card" aria-label="Trending in the league">
          <div class="hs-around-card-head">
            <h3 class="hs-around-section-title">
              <Flame size={15} aria-hidden="true" /> Trending now
            </h3>
            <span class="hs-around-note">On the Wire</span>
          </div>
          <div class="hs-around-topics">
            {#each trending as trendingTopic (trendingTopic.label)}
              {@const topicTeam =
                trendingTopic.kind === 'team' ? findWireTeam(run.teams, trendingTopic.label) : null}
              <button
                type="button"
                class="hs-around-topic"
                data-active={topic === trendingTopic.label ? 'true' : undefined}
                aria-pressed={topic === trendingTopic.label}
                aria-label={`Filter Hoop Wire by trending topic ${trendingTopic.label}`}
                onclick={() => toggleTopic(trendingTopic.label)}
              >
                {#if topicTeam !== null}
                  <span class="hs-around-topic-icon">
                    <TeamLogo
                      team={teamIdentityOf(topicTeam)}
                      seasonKey={run.seasonKey}
                      size="xs"
                    />
                  </span>
                {:else if trendingTopic.kind === 'hashtag'}
                  <span class="hs-around-topic-icon"><Hash size={14} aria-hidden="true" /></span>
                {:else}
                  <span class="hs-around-topic-icon">
                    <UserRound size={14} aria-hidden="true" />
                  </span>
                {/if}
                <span class="min-w-0 flex-1 text-left">
                  <span class="hs-around-topic-label">{trendingTopic.label}</span>
                  <span class="hs-around-topic-meta">
                    {trendingTopic.kind === 'hashtag'
                      ? 'Hashtag'
                      : trendingTopic.kind === 'player'
                        ? 'Player'
                        : 'Team'}
                    · {trendingTopic.mentions} mention{trendingTopic.mentions === 1 ? '' : 's'}
                  </span>
                </span>
                {#if topic === trendingTopic.label}
                  <span class="hs-around-topic-active">Filtering</span>
                {/if}
              </button>
            {/each}
          </div>
        </section>
      {/if}

      <section class="hs-around-card" aria-label="Who to follow">
        <div class="hs-around-card-head">
          <h3 class="hs-around-section-title">
            <Users size={15} aria-hidden="true" /> Who to follow
          </h3>
          <span class="hs-around-note">Wire voices</span>
        </div>
        <div class="hs-around-voices">
          {#each WIRE_PERSONAS as voice (voice)}
            {@const meta = wirePersonaMeta(voice)}
            {@const isFollowing = following.has(voice)}
            <div class="hs-around-voice">
              <HotSeatWireAvatar persona={voice} size="md" />
              <span class="min-w-0 flex-1">
                <span class="hs-around-voice-name">
                  {meta.name}
                  {#if meta.verified}
                    <BadgeCheck
                      size={13}
                      class="hs-around-voice-verified"
                      aria-label="Verified account"
                    />
                  {/if}
                </span>
                <span class="hs-around-voice-meta" title={`${meta.handle} · ${meta.tagline}`}>
                  {meta.handle} · {meta.tagline}
                </span>
              </span>
              <button
                type="button"
                class="hs-around-follow"
                data-active={isFollowing ? 'true' : undefined}
                aria-pressed={isFollowing}
                onclick={() => toggleFollow(voice)}
              >
                {isFollowing ? 'Following' : 'Follow'}
              </button>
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
  .hs-wire-live-line {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    color: var(--hs-rim-text);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hs-wire-live-dot {
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 999px;
    background: var(--hs-rim);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--hs-rim) 22%, transparent);
  }
  .hs-wire-title {
    margin: 0.18rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.9rem, 3.2vw, 2.6rem);
    font-weight: 800;
    line-height: 0.92;
    letter-spacing: -0.01em;
    text-transform: uppercase;
  }
  .hs-wire-subtitle {
    margin: 0.3rem 0 0;
    color: var(--hs-muted);
    font-size: 0.78rem;
    line-height: 1.45;
  }
  .hs-around-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .hs-around-head-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }
  .hs-wire-avatar-stack {
    display: inline-flex;
    align-items: center;
    padding-left: 0.4rem;
  }
  .hs-wire-avatar-stack-item {
    display: inline-flex;
    margin-left: -0.4rem;
    border: 2px solid var(--hs-surface-1);
    border-radius: 999px;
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
  .hs-around-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .hs-around-feed-title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }
  .hs-around-section-title {
    display: inline-flex;
    align-items: center;
    gap: 0.38rem;
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }
  .hs-around-note {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 600;
  }
  .hs-around-topic-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.16rem 0.45rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
    color: var(--hs-muted);
    font-size: 0.64rem;
    font-weight: 700;
    cursor: pointer;
  }
  .hs-wire-composer {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    padding: 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
  .hs-wire-composer-label {
    display: block;
    margin-bottom: 0.25rem;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 700;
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
  .hs-wire-composer-note {
    color: var(--hs-dim);
    font-size: 0.62rem;
  }
  .hs-wire-composer-count {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-wire-composer-count[data-over='true'] {
    color: var(--hs-bad);
  }
  .hs-wire-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.32rem;
  }
  .hs-wire-filter {
    display: inline-flex;
    align-items: center;
    gap: 0.32rem;
    padding: 0.28rem 0.55rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: transparent;
    color: var(--hs-muted);
    font-size: 0.66rem;
    font-weight: 600;
    cursor: pointer;
  }
  .hs-wire-filter span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
  }
  .hs-wire-filter[data-active='true'] {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 14%, transparent);
    color: var(--hs-select);
  }
  .hs-wire-filter-dot {
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 999px;
  }
  .hs-wire-empty {
    display: grid;
    justify-items: start;
    gap: 0.3rem;
    padding: 1rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
    color: var(--hs-muted);
    font-size: 0.72rem;
  }
  .hs-wire-empty strong {
    color: var(--hs-ink);
    font-size: 0.78rem;
  }
  .hs-wire-skeleton {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    padding: 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
  .hs-wire-skeleton-avatar {
    display: block;
    width: 2.2rem;
    height: 2.2rem;
    flex: none;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.08);
    animation: hs-wire-skeleton-pulse 1.5s ease-in-out infinite;
  }
  .hs-wire-skeleton-line {
    display: block;
    height: 0.55rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.08);
    animation: hs-wire-skeleton-pulse 1.5s ease-in-out infinite;
  }
  .hs-wire-feed-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    padding-top: 0.2rem;
  }
  .hs-wire-feed-hint {
    flex-basis: 100%;
    color: var(--hs-dim);
    font-size: 0.62rem;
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
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.7rem;
    line-height: 1.45;
  }
  .hs-around-link {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    border: 0;
    background: transparent;
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 600;
    cursor: pointer;
  }
  .hs-around-score {
    display: grid;
    gap: 0.25rem;
    padding: 0.45rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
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
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-around-rumor-team {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--hs-ink);
    font-size: 0.62rem;
    font-weight: 700;
  }
  .hs-around-rumor-age {
    margin-left: auto;
    color: var(--hs-dim);
    font-size: 0.58rem;
  }
  .hs-around-rumor-text {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.68rem;
    line-height: 1.4;
  }
  .hs-around-topics {
    display: grid;
    gap: 0.32rem;
  }
  .hs-around-topic {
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
  .hs-around-topic:hover {
    background: rgb(243 241 235 / 0.04);
  }
  .hs-around-topic[data-active='true'] {
    border-color: var(--hs-line);
    background: rgb(243 241 235 / 0.05);
  }
  .hs-around-topic-icon {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 1.7rem;
    height: 1.7rem;
    border-radius: 0.28rem;
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-muted);
  }
  .hs-around-topic-label {
    display: block;
    overflow: hidden;
    font-size: 0.7rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-around-topic-meta {
    display: block;
    margin-top: 0.08rem;
    color: var(--hs-dim);
    font-size: 0.58rem;
  }
  .hs-around-topic-active {
    color: var(--hs-select);
    font-family: var(--hs-font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .hs-around-voices {
    display: grid;
    gap: 0.5rem;
  }
  .hs-around-voice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }
  .hs-around-voice-name {
    display: flex;
    align-items: center;
    gap: 0.22rem;
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.7rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-around-voice-verified {
    color: var(--hs-rim-text);
  }
  .hs-around-voice-meta {
    display: block;
    overflow: hidden;
    color: var(--hs-dim);
    font-size: 0.6rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-around-follow {
    flex: none;
    padding: 0.22rem 0.48rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    background: transparent;
    color: var(--hs-muted);
    font-size: 0.6rem;
    font-weight: 700;
    cursor: pointer;
  }
  .hs-around-follow[data-active='true'] {
    border-color: var(--hs-line);
    color: var(--hs-dim);
  }
  @keyframes hs-wire-skeleton-pulse {
    50% {
      opacity: 0.45;
    }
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
  @media (prefers-reduced-motion: reduce) {
    .hs-wire-skeleton-avatar,
    .hs-wire-skeleton-line {
      animation: none;
    }
  }
</style>

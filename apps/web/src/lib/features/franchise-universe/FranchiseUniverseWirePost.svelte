<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { FranchiseUniverseTeam, WireFeedPost, WirePersona } from '@hoop-rush/data-contracts';
  import {
    BadgeCheck,
    Bookmark,
    Check,
    Eye,
    Flame,
    Heart,
    MessageCircle,
    Repeat2,
    Share2,
  } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import FranchiseUniverseWireAvatar from './FranchiseUniverseWireAvatar.svelte';
  import { cleanWireText, teamIdentityOf, wirePersonaMeta } from './universe-presentation.js';
  import {
    formatSocialCount,
    wireEngagementForPost,
    wireHeatLabel,
    wirePostAgeLabel,
    wireRepliesForPost,
  } from './universe-wire-social.js';

  export interface WirePostAuthor {
    readonly name: string;
    readonly handle: string;
    readonly initials: string;
    readonly color: string;
    readonly verified?: boolean;
    readonly label?: string;
    /** Wire persona illustration; omitted for custom authors such as the player. */
    readonly persona?: WirePersona | null;
    /** Team crest avatar for front-office posts. */
    readonly team?: FranchiseUniverseTeam | null;
  }

  let {
    post,
    team = null,
    seasonKey = undefined,
    author = undefined,
    threaded = false,
    timestamp = undefined,
  }: {
    post: WireFeedPost;
    team?: FranchiseUniverseTeam | null;
    seasonKey?: string;
    /** Overrides the persona account (used for the player's own composed posts). */
    author?: WirePostAuthor;
    /** Draws the timeline connector under the avatar, social-thread style. */
    threaded?: boolean;
    /** Overrides the deterministic timeline age (used for freshly composed posts). */
    timestamp?: string;
  } = $props();

  const persona = $derived(wirePersonaMeta(post.persona));
  const account = $derived<WirePostAuthor>(
    author ?? {
      name: persona.name,
      handle: persona.handle,
      initials: persona.initials,
      color: persona.color,
      verified: persona.verified,
      label: persona.label,
      persona: post.persona,
    },
  );
  const engagement = $derived(wireEngagementForPost(post));
  const heat = $derived(wireHeatLabel(engagement));
  const replies = $derived(wireRepliesForPost(post));
  const headline = $derived(cleanWireText(post.headline));
  const body = $derived(cleanWireText(post.body));
  const ageLabel = $derived(timestamp ?? wirePostAgeLabel(post));

  let liked = $state(false);
  let reposted = $state(false);
  let bookmarked = $state(false);
  let repliesOpen = $state(false);
  let shared = $state(false);
  $effect(() => {
    if (!shared) return;
    const timeout = setTimeout(() => (shared = false), 1600);
    return () => clearTimeout(timeout);
  });

  let copyFailed = $state(false);
  async function sharePost(): Promise<void> {
    copyFailed = false;
    try {
      await navigator.clipboard.writeText(headline ? `${headline} — ${body}` : body);
      shared = true;
    } catch {
      shared = false;
      copyFailed = true;
    }
  }
</script>

<article class="hs-wire-post" data-heat={heat}>
  <div class="relative flex flex-none flex-col items-center">
    <FranchiseUniverseWireAvatar
      persona={account.persona ?? null}
      team={account.team ?? null}
      {seasonKey}
      initials={account.initials}
      color={account.color}
      size="lg"
    />
    {#if threaded}
      <span class="hs-wire-post-thread" aria-hidden="true"></span>
    {/if}
  </div>

  <div class="min-w-0 flex-1">
    <header class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <strong class="hs-wire-post-name text-[var(--hs-ink)] hs-type-body font-bold truncate"
        >{account.name}</strong
      >
      {#if account.verified}
        <span class="hs-wire-post-verified">
          <BadgeCheck size={15} aria-label="Verified account" />
        </span>
      {/if}
      <span class="hs-wire-post-handle text-[var(--hs-dim)] hs-type-ui truncate"
        >{account.handle}</span
      >
      <span class="text-[var(--hs-dim)] hs-type-ui" aria-hidden="true">·</span>
      <span class="text-[var(--hs-dim)] hs-type-label tabular-nums whitespace-nowrap"
        >{ageLabel}</span
      >
      {#if account.label}
        <span
          class="hs-wire-post-persona rounded-full text-[var(--hs-muted)] hs-type-label font-semibold whitespace-nowrap"
          >{account.label}</span
        >
      {/if}
      {#if heat === 'Meltdown' || heat === 'Heating up'}
        <span
          class="hs-wire-post-heat inline-flex items-center gap-1 rounded-full hs-type-label font-bold whitespace-nowrap"
        >
          <Flame size={12} aria-hidden="true" />
          {heat}
        </span>
      {/if}
    </header>

    {#if team !== null || post.teamName || post.playerName}
      <div class="mt-1 flex flex-wrap items-center gap-1.5">
        {#if team !== null}
          <span class="hs-wire-post-team">
            <TeamLogo team={teamIdentityOf(team)} {seasonKey} size="xs" />
            {team.displayName}
          </span>
        {:else if post.teamName}
          <span class="hs-wire-post-team">{post.teamName}</span>
        {/if}
        {#if post.playerName}
          <span
            class="hs-wire-post-player inline-flex items-center rounded-full hs-type-label font-semibold whitespace-nowrap"
            >{post.playerName}</span
          >
        {/if}
      </div>
    {/if}

    {#if headline}
      <h3 class="hs-wire-post-headline text-[var(--hs-ink)] font-display font-extrabold uppercase">
        {headline}
      </h3>
    {/if}
    <p class="hs-wire-post-body text-[var(--hs-muted)] hs-type-body">{body}</p>

    <div class="hs-wire-post-actions" aria-label="Post actions">
      <Button
        variant="surface"
        class="hs-wire-action"
        data-active={repliesOpen ? 'true' : undefined}
        aria-expanded={repliesOpen}
        aria-label="Show top replies"
        onclick={() => (repliesOpen = !repliesOpen)}
      >
        <MessageCircle size={16} aria-hidden="true" />
        <span>{formatSocialCount(engagement.replies)}</span>
      </Button>
      <Button
        variant="surface"
        class="hs-wire-action"
        data-active={reposted ? 'true' : undefined}
        data-tone="repost"
        aria-pressed={reposted}
        aria-label={reposted ? 'Undo repost' : 'Repost'}
        onclick={() => (reposted = !reposted)}
      >
        <Repeat2 size={17} aria-hidden="true" />
        <span>{formatSocialCount(engagement.reposts + (reposted ? 1 : 0))}</span>
      </Button>
      <Button
        variant="surface"
        class="hs-wire-action"
        data-active={liked ? 'true' : undefined}
        data-tone="like"
        aria-pressed={liked}
        aria-label={liked ? 'Unlike' : 'Like'}
        onclick={() => (liked = !liked)}
      >
        <Heart size={16} fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
        <span>{formatSocialCount(engagement.likes + (liked ? 1 : 0))}</span>
      </Button>
      <span
        class="hs-wire-action hs-wire-action-static"
        aria-label={`${formatSocialCount(engagement.views)} views`}
      >
        <Eye size={16} aria-hidden="true" />
        <span>{formatSocialCount(engagement.views)}</span>
      </span>
      <Button
        variant="surface"
        class="hs-wire-action"
        data-active={shared ? 'true' : undefined}
        aria-label="Copy post text to share"
        onclick={() => void sharePost()}
      >
        {#if copyFailed}<span role="alert">Copy failed. Retry</span>{:else if shared}
          <Check size={16} aria-hidden="true" />
          <span>Copied</span>
        {:else}
          <Share2 size={15} aria-hidden="true" />
        {/if}
      </Button>
      <Button
        variant="surface"
        class="hs-wire-action hs-wire-action-end"
        data-active={bookmarked ? 'true' : undefined}
        aria-pressed={bookmarked}
        aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark post'}
        onclick={() => (bookmarked = !bookmarked)}
      >
        <Bookmark size={15} fill={bookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
      </Button>
    </div>

    {#if repliesOpen}
      <div class="hs-wire-replies">
        {#each replies as reply (`${reply.handle}-${reply.text.slice(0, 12)}`)}
          <div class="hs-wire-reply">
            <FranchiseUniverseWireAvatar
              persona={reply.persona}
              size="sm"
              initials={reply.initials}
              color={reply.color}
            />
            <div class="min-w-0">
              <span class="hs-wire-reply-head">
                <strong>{reply.authorName}</strong>
                <span>{reply.handle}</span>
              </span>
              <p>{reply.text}</p>
              <span
                class="hs-wire-reply-likes inline-flex items-center text-[var(--hs-dim)] hs-type-label tabular-nums"
              >
                <Heart size={12} aria-hidden="true" />
                {formatSocialCount(reply.likes)}
              </span>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </div>
</article>

<style>
  .hs-wire-post {
    display: flex;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.9rem 0.95rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.85rem;
    background: linear-gradient(
      180deg,
      color-mix(in oklab, var(--hs-surface-2) 55%, transparent) 0%,
      rgb(8 10 14 / 0.55) 100%
    );
    transition:
      border-color var(--hs-dur-fast) ease,
      background-color var(--hs-dur-fast) ease;
  }

  .hs-wire-post:hover {
    border-color: var(--hs-line-strong);
  }

  .hs-wire-post[data-heat='Meltdown'] {
    border-color: color-mix(in oklab, #ef4444 45%, var(--hs-line));
  }

  .hs-wire-post-thread {
    width: 2px;
    flex: 1;
    min-height: 0.85rem;
    margin-top: 0.3rem;
    border-radius: 2px;
    background: var(--hs-line-strong);
  }

  .hs-wire-post-name {
    line-height: 1.25;
  }

  .hs-wire-post-verified {
    display: inline-flex;
    flex: none;
    color: var(--hs-rim-text);
  }

  .hs-wire-post-persona {
    border: 1px solid var(--hs-line);
    padding: 0.08rem 0.5rem;
    line-height: 1.5;
  }

  .hs-wire-post-heat {
    padding: 0.08rem 0.5rem;
    background: rgb(239 68 68 / 0.16);
    color: #fca5a5;
    line-height: 1.5;
  }

  .hs-wire-post-team,
  .hs-wire-post-player {
    gap: 0.35rem;
    padding: 0.12rem 0.55rem;
    line-height: 1.4;
  }

  .hs-wire-post-team {
    border: 1px solid var(--hs-line);
    background: rgb(8 10 14 / 0.5);
    color: var(--hs-ink);
  }

  .hs-wire-post-player {
    background: var(--hs-rim-soft);
    color: var(--hs-rim-text);
  }

  .hs-wire-post-headline {
    margin: 0.45rem 0 0;
    font-size: 1.28rem;
    line-height: 1.08;
    letter-spacing: 0.005em;
    text-wrap: balance;
  }

  .hs-wire-post-body {
    margin: 0.35rem 0 0;
    line-height: 1.55;
    text-wrap: pretty;
  }

  .hs-wire-post-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.15rem 0.4rem;
    margin-top: 0.65rem;
    margin-inline: -0.45rem;
  }

  :global(.hs-wire-action) {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2rem;
    border: 0;
    border-radius: 999px;
    padding: 0.3rem 0.5rem;
    background: transparent;
    color: var(--hs-dim);
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition:
      color var(--hs-dur-fast) ease,
      background-color var(--hs-dur-fast) ease;
  }

  :global(.hs-wire-action:hover) {
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-ink);
  }

  :global(.hs-wire-action[data-active='true']) {
    color: var(--hs-rim-text);
  }

  :global(.hs-wire-action[data-tone='like'][data-active='true']) {
    color: #f91880;
  }

  :global(.hs-wire-action[data-tone='repost'][data-active='true']) {
    color: #22c55e;
  }

  :global(.hs-wire-action:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }

  .hs-wire-action-static {
    cursor: default;
  }

  .hs-wire-action-static:hover {
    background: transparent;
    color: var(--hs-dim);
  }

  :global(.hs-wire-action-end) {
    margin-left: auto;
  }

  .hs-wire-replies {
    display: grid;
    gap: 0.6rem;
    margin-top: 0.7rem;
    border-top: 1px solid var(--hs-line-soft);
    padding-top: 0.7rem;
  }

  .hs-wire-reply {
    display: flex;
    gap: 0.55rem;
    min-width: 0;
  }

  .hs-wire-reply-head {
    display: flex;
    flex-wrap: wrap;
    gap: 0.15rem 0.45rem;
    align-items: baseline;
    font-size: 0.78rem;
  }

  .hs-wire-reply-head strong {
    color: var(--hs-ink);
  }

  .hs-wire-reply-head span {
    color: var(--hs-dim);
  }

  .hs-wire-reply p {
    margin: 0.1rem 0 0;
    color: var(--hs-muted);
    font-size: 0.8rem;
    line-height: 1.5;
  }

  .hs-wire-reply-likes {
    gap: 0.3rem;
    margin-top: 0.25rem;
  }

  @media (max-width: 440px) {
    .hs-wire-post {
      padding: 0.8rem 0.75rem;
    }

    .hs-wire-post-headline {
      font-size: 1.12rem;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-wire-post {
      gap: 0.854rem;
      padding: 1.098rem 1.159rem;
    }
    .hs-wire-post-name {
      font-size: 1.062rem;
    }
    .hs-wire-post-handle {
      font-size: 0.976rem;
    }
    .hs-wire-post-persona {
      padding: 0.0976rem 0.61rem;
      font-size: 0.8636rem;
    }
    .hs-wire-post-heat {
      gap: 0.305rem;
      padding: 0.0976rem 0.61rem;
      font-size: 0.8636rem;
    }
    .hs-wire-post-team,
    .hs-wire-post-player {
      gap: 0.427rem;
      padding: 0.1464rem 0.671rem;
      font-size: 0.9144rem;
    }
    .hs-wire-post-headline {
      font-size: 1.4336rem;
    }
    .hs-wire-post-body {
      font-size: 1.0675rem;
    }
    .hs-wire-post-actions {
      gap: 0.183rem 0.488rem;
    }
    :global(.hs-wire-action) {
      gap: 0.427rem;
      padding: 0.366rem 0.61rem;
      font-size: 0.9516rem;
    }
    .hs-wire-replies {
      gap: 0.732rem;
      padding-top: 0.854rem;
    }
    .hs-wire-reply {
      gap: 0.671rem;
    }
    .hs-wire-reply-head {
      gap: 0.183rem 0.549rem;
      font-size: 0.9516rem;
    }
    .hs-wire-reply p {
      font-size: 0.976rem;
    }
    .hs-wire-reply-likes {
      gap: 0.366rem;
      font-size: 0.9144rem;
    }
  }
</style>

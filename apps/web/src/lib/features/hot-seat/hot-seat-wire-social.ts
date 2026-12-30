import type { WireFeedPost, WirePersona } from '@hoop-rush/data-contracts';

/**
 * Deterministic "social layer" for Hoop Wire posts.
 *
 * Engagement counts, trending topics, and top replies are derived from the
 * post itself (stable hash), so a post always shows the same numbers across
 * renders, reloads, and surfaces — no Math.random, no stored state.
 */

export interface WireEngagement {
  readonly likes: number;
  readonly reposts: number;
  readonly replies: number;
  readonly views: number;
}

export interface WireReply {
  readonly authorName: string;
  readonly handle: string;
  readonly initials: string;
  readonly color: string;
  readonly persona: WirePersona;
  readonly text: string;
  readonly likes: number;
}

export interface WireTopic {
  readonly label: string;
  readonly kind: 'team' | 'player' | 'hashtag';
  readonly mentions: number;
}

const PERSONA_RANGES: Record<
  WirePersona,
  {
    likes: [number, number];
    reposts: [number, number];
    replies: [number, number];
    views: [number, number];
  }
> = {
  insider: { likes: [220, 1900], reposts: [35, 320], replies: [24, 260], views: [9000, 64000] },
  'hot-take': {
    likes: [650, 9400],
    reposts: [130, 1450],
    replies: [190, 2200],
    views: [16000, 185000],
  },
  'stat-nerd': { likes: [90, 1500], reposts: [18, 280], replies: [12, 190], views: [6500, 51000] },
  'petty-fan': {
    likes: [160, 3300],
    reposts: [45, 540],
    replies: [95, 1050],
    views: [5500, 42000],
  },
  'player-quote': {
    likes: [320, 2700],
    reposts: [55, 440],
    replies: [65, 680],
    views: [11000, 79000],
  },
  'captain-obvious': { likes: [24, 520], reposts: [6, 95], replies: [5, 78], views: [2200, 19000] },
};

/** FNV-1a hash — tiny, stable seed for a post's social numbers. */
export function wirePostHash(post: Pick<WireFeedPost, 'persona' | 'sparkId' | 'headline'>): number {
  const seed = `${post.persona}|${post.sparkId ?? ''}|${post.headline}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function between(random: () => number, range: [number, number]): number {
  return Math.round(range[0] + random() * (range[1] - range[0]));
}

export function wireEngagementForPost(post: WireFeedPost): WireEngagement {
  const ranges = PERSONA_RANGES[post.persona];
  const random = mulberry32(wirePostHash(post));
  return {
    likes: between(random, ranges.likes),
    reposts: between(random, ranges.reposts),
    replies: between(random, ranges.replies),
    views: between(random, ranges.views),
  };
}

/** X-style compact counts: 999 → "999", 1250 → "1.3K", 185000 → "185K". */
export function formatSocialCount(value: number): string {
  const count = Math.max(0, Math.round(value));
  if (count < 1000) return String(count);
  if (count < 10000) return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  if (count < 1_000_000) return `${String(Math.round(count / 1000))}K`;
  if (count < 10_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  return `${String(Math.round(count / 1_000_000))}M`;
}

export function wireHeatLabel(engagement: WireEngagement): string {
  const heat = engagement.likes + engagement.reposts * 3 + engagement.replies * 2;
  if (heat >= 9000) return 'Meltdown';
  if (heat >= 3400) return 'Heating up';
  if (heat >= 1000) return 'Buzzing';
  return 'Quiet';
}

const POST_AGE_LABELS = ['12m', '38m', '1h', '2h', '4h', '6h', 'Yesterday'] as const;

/** Stable relative timestamp so a post reads like a real timeline entry. */
export function wirePostAgeLabel(
  post: Pick<WireFeedPost, 'persona' | 'sparkId' | 'headline'>,
): string {
  const random = mulberry32(wirePostHash(post) ^ 0x51ed270b);
  return POST_AGE_LABELS[Math.floor(random() * POST_AGE_LABELS.length)] ?? '1h';
}

const HASHTAG_PATTERN = /#[\p{L}\p{N}_]{2,}/gu;

export function hashtagsInText(text: string): string[] {
  return text.match(HASHTAG_PATTERN) ?? [];
}

/** Trending topics aggregated from the feed: hashtags weigh double. */
export function wireTrendingTopics(posts: readonly WireFeedPost[], limit = 5): WireTopic[] {
  const topics = new Map<string, WireTopic>();
  const add = (label: string, kind: WireTopic['kind'], weight: number) => {
    const key = `${kind}:${label.toLowerCase()}`;
    const existing = topics.get(key);
    topics.set(key, {
      label,
      kind,
      mentions: (existing?.mentions ?? 0) + weight,
    });
  };
  for (const post of posts) {
    if (post.teamName) add(post.teamName, 'team', 1);
    if (post.playerName) add(post.playerName, 'player', 1);
    for (const tag of [...hashtagsInText(post.headline), ...hashtagsInText(post.body)]) {
      add(tag, 'hashtag', 2);
    }
  }
  return [...topics.values()]
    .sort((left, right) => right.mentions - left.mentions || left.label.localeCompare(right.label))
    .slice(0, limit);
}

export function personasInFeed(posts: readonly WireFeedPost[]): WirePersona[] {
  const seen = new Set<WirePersona>();
  for (const post of posts) seen.add(post.persona);
  return [...seen];
}

const REPLY_AUTHORS: ReadonlyArray<Omit<WireReply, 'text' | 'likes'>> = [
  {
    authorName: 'Upper Deck Voice',
    handle: '@UpperDeckVoice',
    initials: 'FP',
    color: '#f59e0b',
    persona: 'petty-fan',
  },
  {
    authorName: 'Prime Time Takes',
    handle: '@PrimeTimeTakes',
    initials: 'DT',
    color: '#ef4444',
    persona: 'hot-take',
  },
  {
    authorName: 'Numbers Don’t Lie',
    handle: '@NumbersDontLie',
    initials: 'AN',
    color: '#a78bfa',
    persona: 'stat-nerd',
  },
  {
    authorName: 'Inside the Tunnel',
    handle: '@InsideTheTunnel',
    initials: 'LR',
    color: '#22c55e',
    persona: 'player-quote',
  },
];

function replyPool(post: WireFeedPost): string[] {
  const subject = post.playerName ?? post.teamName ?? 'this league';
  const team = post.teamName ?? 'the league';
  return [
    `The timeline is undefeated today. ${subject} discourse is officially out of control.`,
    `Front-office group chats are BOOKED after this one. ${team} better have a PR plan.`,
    `Nobody is logging off until this one settles. Absolute gold.`,
    `Saving this for the end-of-season receipts thread. Bookmarked.`,
    `This is why you never read the replies after a ${team} news day.`,
    `League Twitter in shambles and honestly? We deserve it.`,
    `Somewhere a GM just saw this notification and closed the app.`,
    `The quotes under this post are about to be a documentary.`,
  ];
}

/** Two deterministic "top replies" so the reply toggle always opens a real thread. */
export function wireRepliesForPost(post: WireFeedPost): WireReply[] {
  const random = mulberry32(wirePostHash(post) ^ 0x9e3779b9);
  const pool = replyPool(post);
  const firstIndex = Math.floor(random() * pool.length);
  let secondIndex = Math.floor(random() * pool.length);
  if (secondIndex === firstIndex) secondIndex = (secondIndex + 3) % pool.length;
  const authorOffset = Math.floor(random() * REPLY_AUTHORS.length);
  return [firstIndex, secondIndex].map((poolIndex, position) => {
    const author = REPLY_AUTHORS[(authorOffset + position) % REPLY_AUTHORS.length] ??
      REPLY_AUTHORS[0] ?? {
        authorName: 'League Desk',
        handle: '@LeagueDesk',
        initials: 'LD',
        color: '#94a3b8',
        persona: 'captain-obvious',
      };
    return {
      ...author,
      text: pool[poolIndex] ?? 'The timeline is undefeated today.',
      likes: 12 + Math.floor(random() * 420),
    };
  });
}

export interface WireTeamLike {
  readonly teamId: string;
  readonly displayName: string;
}

/** Match a post's free-text team name back to a league team for logo display. */
export function findWireTeam<T extends WireTeamLike>(
  teams: readonly T[],
  teamName: string | null,
): T | null {
  if (!teamName) return null;
  const wanted = teamName.trim().toLowerCase();
  return (
    teams.find((team) => team.displayName.trim().toLowerCase() === wanted) ??
    teams.find((team) => wanted.includes(team.displayName.trim().toLowerCase())) ??
    null
  );
}

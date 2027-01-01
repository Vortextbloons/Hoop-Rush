import type { UniverseState, WireFeedPost, WirePersona } from '@hoop-rush/data-contracts';
import { formatCompact } from '#lib/format.js';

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
  { likes: [number, number]; reposts: [number, number]; replies: [number, number]; views: [number, number] }
> = {
  insider: { likes: [220, 1900], reposts: [35, 320], replies: [24, 260], views: [9000, 64000] },
  'hot-take': { likes: [650, 9400], reposts: [130, 1450], replies: [190, 2200], views: [16000, 185000] },
  'stat-nerd': { likes: [90, 1500], reposts: [18, 280], replies: [12, 190], views: [6500, 51000] },
  'petty-fan': { likes: [160, 3300], reposts: [45, 540], replies: [95, 1050], views: [5500, 42000] },
  'player-quote': { likes: [320, 2700], reposts: [55, 440], replies: [65, 680], views: [11000, 79000] },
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
  return formatCompact(Math.max(0, Math.round(value)));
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
export function wirePostAgeLabel(post: Pick<WireFeedPost, 'persona' | 'sparkId' | 'headline'>): string {
  const random = mulberry32(wirePostHash(post) ^ 0x51ed270b);
  return POST_AGE_LABELS[Math.floor(random() * POST_AGE_LABELS.length)] ?? '1h';
}

/**
 * Simulated-calendar age for a Wire item that happened at `slot` of
 * `seasonKey`: the universe clock, not a hash. Ages advance as games are
 * simulated; offseason beats read as the phase they belong to.
 */
export function wireSimAgeLabel(run: UniverseState, slot: number | null, seasonKey?: string | null): string {
  if (seasonKey !== undefined && seasonKey !== null && seasonKey !== run.seasonKey) {
    const fromYear = Number.parseInt(seasonKey.slice(0, 4), 10);
    if (Number.isFinite(fromYear)) {
      const diff = run.seasonYear - fromYear;
      if (diff === 1) return 'Last season';
      if (diff > 1) return seasonKey;
      return 'This season';
    }
    return seasonKey;
  }
  if (run.phase === 'lottery-and-draft') return 'Draft night';
  if (run.phase === 'options-extensions-fa') return 'Free agency';
  if (run.phase === 'progression-and-retirements' || run.phase === 'next-season-setup') return 'Offseason';
  if (run.phase === 'playoffs') return 'Playoffs';
  if (slot === null) return 'Earlier this season';
  const diff = run.season.completedRegularSlots - slot;
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff <= 6) return `${String(diff)} games ago`;
  if (slot >= run.header.tradeDeadlineSlot - 6 && run.season.completedRegularSlots >= run.header.tradeDeadlineSlot) {
    return 'Deadline week';
  }
  return 'Earlier this season';
}

function seasonKeyForYearValue(year: number): string {
  return `${String(year)}-${String((year + 1) % 100).padStart(2, '0')}`;
}

/**
 * Post age resolved against the run: rumor/trade/patience sparks carry
 * their source ids, so the timestamp is the slot/season the underlying
 * fact happened. Falls back to the hash label only without a run.
 */
export function wirePostAgeLabelFor(post: WireFeedPost, run: UniverseState | null): string {
  if (run === null) return wirePostAgeLabel(post);
  const sparkId = post.sparkId ?? '';
  const rumorId = /^hot-seat:rumor:(.+)$/.exec(sparkId)?.[1];
  if (rumorId !== undefined) {
    const rumor = run.tradeRumors.find((entry) => entry.rumorId === rumorId);
    if (rumor !== undefined) return wireSimAgeLabel(run, rumor.slot, rumor.seasonKey);
  }
  const txId = /^hot-seat:league-trade:(.+)$/.exec(sparkId)?.[1];
  if (txId !== undefined) {
    const tx = run.leagueTransactions.find((entry) => entry.transactionId === txId);
    if (tx !== undefined) return wireSimAgeLabel(run, tx.slot, tx.seasonKey);
  }
  const patienceId = /^hot-seat:patience:(.+)$/.exec(sparkId)?.[1];
  if (patienceId !== undefined) {
    const event = run.patienceEvents.find((entry) => entry.eventId === patienceId);
    if (event !== undefined) return wireSimAgeLabel(run, null, seasonKeyForYearValue(event.seasonYear));
  }
  const ledgerId = /^hot-seat:(?:trade|draft):(.+)$/.exec(sparkId)?.[1];
  if (ledgerId !== undefined) {
    const entry = run.gmLedger.find((candidate) => candidate.entryId === ledgerId);
    if (entry !== undefined) {
      return entry.kind === 'draft-pick' && entry.seasonKey !== run.seasonKey
        ? wireSimAgeLabel(run, null, entry.seasonKey)
        : wireSimAgeLabel(run, null, entry.seasonKey);
    }
  }
  const seasonMatch = /^hot-seat:season:([^:]+):/.exec(sparkId)?.[1];
  if (seasonMatch !== undefined) return wireSimAgeLabel(run, run.season.completedRegularSlots, seasonMatch);
  const gameMatch = /^hot-seat:game:(.+)$/.exec(sparkId)?.[1];
  if (gameMatch !== undefined) {
    const game = run.season.games.find((entry) => entry.gameId === gameMatch);
    if (game !== undefined) return wireSimAgeLabel(run, game.slot, run.seasonKey);
  }
  return wireSimAgeLabel(run, null, run.seasonKey);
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
    topics.set(key, { label, kind, mentions: (existing?.mentions ?? 0) + weight });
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
  { authorName: 'Upper Deck Voice', handle: '@UpperDeckVoice', initials: 'FP', color: '#f59e0b', persona: 'petty-fan' },
  { authorName: 'Prime Time Takes', handle: '@PrimeTimeTakes', initials: 'DT', color: '#ef4444', persona: 'hot-take' },
  { authorName: 'Numbers Don’t Lie', handle: '@NumbersDontLie', initials: 'AN', color: '#a78bfa', persona: 'stat-nerd' },
  { authorName: 'Inside the Tunnel', handle: '@InsideTheTunnel', initials: 'LR', color: '#22c55e', persona: 'player-quote' },
  { authorName: 'The League Desk', handle: '@LeagueDesk', initials: 'LD', color: '#38bdf8', persona: 'insider' },
  { authorName: 'Captain Obvious', handle: '@CaptainObvious', initials: 'CO', color: '#94a3b8', persona: 'captain-obvious' },
];

function replyPool(post: WireFeedPost): string[] {
  const subject = post.playerName ?? post.teamName ?? 'this league';
  const team = post.teamName ?? 'the league';
  // Persona-voiced lines first: each reply should sound like the account
  // type that wrote the post, not a generic timeline reaction.
  const personaLines: Record<WirePersona, string[]> = {
    insider: [
      `Sources around the league say ${team} have been fielding calls on this for days. Watch this space.`,
      `Two execs told me the same thing this morning: ${subject} is the name everyone is pricing right now.`,
      `Hearing the ${team} camp is doing quiet damage control behind the scenes. More soon.`,
    ],
    'hot-take': [
      `${subject} discourse is officially OUT OF CONTROL and I refuse to log off until it settles.`,
      `If ${team} fumble this, the quotes are getting framed. BOOK IT.`,
      `Nobody is ready for the timeline if this goes sideways. Nobody.`,
    ],
    'stat-nerd': [
      `Cool. Now show the on/off splits for ${subject} with and without that lineup before the parade starts.`,
      `The raw number is loud, but the league-average context for ${team} makes it even louder. Denominator check: passed.`,
      `Saving this for the end-of-season receipts thread — the priors were wrong and the chart knows it.`,
    ],
    'petty-fan': [
      `${team} fans reading this post with one eye closed. We deserve this discourse, honestly.`,
      `Somewhere a rival fanbase just screenshotted this. The cope is going to be historic.`,
      `This is why you never read the replies after a ${team} news day. Speaking from experience.`,
    ],
    'player-quote': [
      `Asked about ${subject} after the game: "We hear everything. We just play." Chills.`,
      `${subject} just liked this post from the team account. The locker room has NOT forgotten.`,
      `The ${team} captain was asked directly and smiled for a full five seconds before answering.`,
    ],
    'captain-obvious': [
      `Water is wet, ${team} wanted to win the game, and ${subject} is a good basketball player.`,
      `Incredible scenes: a league transaction generated league discussion.`,
      `Noted. Filing this under things that are exactly as they appear.`,
    ],
  };
  // Contextual replies respond to what the post actually contains, and the
  // timeline argues with itself: stat voices push back on hot takes,
  // rival fans needle stat posts, insiders stay dry under fan posts.
  const postText = `${post.headline} ${post.body}`;
  const pointsMatch = /(\d{2,3})\s*(?:points|PTS|pts)\b/.exec(postText);
  const contextualLines: string[] = [];
  if (pointsMatch !== null) {
    contextualLines.push(
      `the ${pointsMatch[1]}-point game has the whole timeline acting up`,
      `nobody is talking about the defense ${subject} just cooked. suspicious`,
    );
  }
  if (/trade|waiv|sign|rumor/i.test(postText)) {
    contextualLines.push(
      `front offices saw this one and immediately picked up the phone`,
      `every GM reading this just closed the app. you know who you are`,
    );
  }
  if (/injur|out for|season-ending/i.test(postText)) {
    contextualLines.push(`next man up is doing cardio in the replies right now`);
  }
  if (post.persona === 'hot-take') {
    contextualLines.push(`cool. now show the context before anyone plans a parade`);
  }
  if (post.persona === 'stat-nerd') {
    contextualLines.push(`congratulations on beating the spreadsheet. the standings remain undefeated`);
  }
  if (post.persona === 'insider') {
    contextualLines.push(`insider says "sources" — the fans say receipts or it did not happen`);
  }
  return [
    ...contextualLines,
    ...personaLines[post.persona],
    `The timeline is undefeated today. ${subject} discourse is officially out of control.`,
    `Front-office group chats are BOOKED after this one. ${team} better have a PR plan.`,
    `Nobody is logging off until this one settles. Absolute gold.`,
    `Saving this for the end-of-season receipts thread. Bookmarked.`,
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
  // The resident voice of the post's own persona replies first when one
  // exists; the second reply rotates through the rest of the timeline.
  const matchedAuthor = REPLY_AUTHORS.find((author) => author.persona === post.persona);
  const orderedAuthors =
    matchedAuthor !== undefined
      ? [matchedAuthor, ...REPLY_AUTHORS.filter((author) => author !== matchedAuthor)]
      : REPLY_AUTHORS.map((_, index) => REPLY_AUTHORS[(authorOffset + index) % REPLY_AUTHORS.length]);
  return [firstIndex, secondIndex].map((poolIndex, position) => {
    const author = orderedAuthors[position] ??
      REPLY_AUTHORS[0] ?? {
        authorName: 'League Desk',
        handle: '@LeagueDesk',
        initials: 'LD',
        color: '#94a3b8',
        persona: 'captain-obvious',
      };
    return { ...author, text: pool[poolIndex] ?? 'The timeline is undefeated today.', likes: 12 + Math.floor(random() * 420) };
  });
}

export interface WireTeamLike {
  readonly teamId: string;
  readonly displayName: string;
}

/** Match a post's free-text team name back to a league team for logo display. */
export function findWireTeam<T extends WireTeamLike>(teams: readonly T[], teamName: string | null): T | null {
  if (!teamName) return null;
  const wanted = teamName.trim().toLowerCase();
  return (
    teams.find((team) => team.displayName.trim().toLowerCase() === wanted) ??
    teams.find((team) => wanted.includes(team.displayName.trim().toLowerCase())) ??
    null
  );
}

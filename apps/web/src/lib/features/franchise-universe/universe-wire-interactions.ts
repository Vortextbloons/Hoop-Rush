import type { WireFeedPost } from '@hoop-rush/data-contracts';

/**
 * Persisted Wire interactions, per save (view preference storage): likes,
 * reposts, bookmarks, and the player's own composed posts survive component
 * recreation and reloads instead of living in component state. Best-effort
 * localStorage — a blocked store degrades to session-only behavior.
 */

export interface WirePostInteractions {
  readonly liked: boolean;
  readonly reposted: boolean;
  readonly bookmarked: boolean;
}

const EMPTY: WirePostInteractions = { liked: false, reposted: false, bookmarked: false };
const INTERACTIONS_KEY_PREFIX = 'hoop-rush.franchise-universe.wire-interactions:';
const LOCAL_POSTS_KEY_PREFIX = 'hoop-rush.franchise-universe.wire-local-posts:';

export function wirePostKey(post: Pick<WireFeedPost, 'sparkId' | 'headline' | 'persona'>): string {
  return post.sparkId ?? `${post.persona}:${post.headline.slice(0, 48)}`;
}

function readJson(runId: string, prefix: string): unknown {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${prefix}${runId}`);
    return raw === null ? null : (JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

function writeJson(runId: string, prefix: string, value: unknown): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(`${prefix}${runId}`, JSON.stringify(value));
  } catch {
    // Persistence is best-effort.
  }
}

export function loadWirePostInteractions(runId: string, postKey: string): WirePostInteractions {
  const parsed = readJson(runId, INTERACTIONS_KEY_PREFIX);
  if (parsed === null || typeof parsed !== 'object') return EMPTY;
  const entry = (parsed as Record<string, unknown>)[postKey];
  if (entry === null || typeof entry !== 'object') return EMPTY;
  const record = entry as Record<string, unknown>;
  return { liked: record['liked'] === true, reposted: record['reposted'] === true, bookmarked: record['bookmarked'] === true };
}

export function saveWirePostInteractions(runId: string, postKey: string, interactions: WirePostInteractions): void {
  const parsed = readJson(runId, INTERACTIONS_KEY_PREFIX);
  const existing =
    parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? { ...(parsed as Record<string, unknown>) } : {};
  existing[postKey] = interactions;
  writeJson(runId, INTERACTIONS_KEY_PREFIX, existing);
}

/** The player's own composed Wire posts for a run (newest first, capped). */
export function loadLocalWirePosts(runId: string): readonly WireFeedPost[] {
  const parsed = readJson(runId, LOCAL_POSTS_KEY_PREFIX);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (entry): entry is WireFeedPost =>
        entry !== null &&
        typeof entry === 'object' &&
        typeof (entry as WireFeedPost).body === 'string' &&
        typeof (entry as WireFeedPost).persona === 'string',
    )
    .slice(0, 20);
}

export function saveLocalWirePosts(runId: string, posts: readonly WireFeedPost[]): void {
  writeJson(runId, LOCAL_POSTS_KEY_PREFIX, posts.slice(0, 20));
}

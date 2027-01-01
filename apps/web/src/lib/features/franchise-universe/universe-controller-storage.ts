import type { UniverseGamePlayback, UniverseIncomingTradeOffer, UniverseState } from '@hoop-rush/data-contracts';
import { canOpenFrozenReport } from './universe-presentation.js';

export interface _RevisionCache<T> {
  readonly revision: number;
  readonly value: T;
}

export type UniverseNoticeLevel = 'quiet' | 'action' | 'decision';

export interface UniverseNotice {
  readonly tone: 'positive' | 'negative' | 'neutral';
  readonly text: string;
  /**
   * Feedback level: `quiet` is a brief inline-style confirmation,
   * `action` is worth acknowledging and auto-expires slowly, and
   * `decision` blocks until the player acts or dismisses it. When
   * omitted, the controller derives it from the tone (negative →
   * action, otherwise quiet).
   */
  readonly level?: UniverseNoticeLevel;
}

export type SaveIndicator = 'idle' | 'saving' | 'saved' | 'error';

const SIM_PREFERENCE_KEY = 'hoop-rush.franchise-universe.sim-preference';

export function _loadSimPreference(): 'stepped' | 'quick' {
  try {
    if (typeof localStorage === 'undefined') return 'stepped';
    return localStorage.getItem(SIM_PREFERENCE_KEY) === 'quick' ? 'quick' : 'stepped';
  } catch {
    return 'stepped';
  }
}

export function _saveSimPreference(value: 'stepped' | 'quick'): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SIM_PREFERENCE_KEY, value);
  } catch {
    // Preference persistence is best-effort.
  }
}

const WIRE_SEEN_KEY_PREFIX = 'hoop-rush.franchise-universe.wire-seen:';

/** Ledger+patience total the player has already seen in the Wire drawer, per run. */
export function _loadWireSeenCount(runId: string): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(`${WIRE_SEEN_KEY_PREFIX}${runId}`);
    const parsed = raw === null ? 0 : Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function _saveWireSeenCount(runId: string, count: number): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${WIRE_SEEN_KEY_PREFIX}${runId}`, String(count));
    }
  } catch {
    // Seen-tracking is best-effort; the in-memory count still applies.
  }
}

const WIRE_SEEN_POSTS_KEY_PREFIX = 'hoop-rush.franchise-universe.wire-seen-posts:';

/**
 * Spark ids the player has already seen in a Wire surface, per run. This is
 * the single seen-post mechanism behind the header badge: a post counts as
 * unread until it has actually been displayed, whatever generated it.
 */
export function _loadWireSeenPostIds(runId: string): ReadonlySet<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(`${WIRE_SEEN_POSTS_KEY_PREFIX}${runId}`);
    if (raw === null) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '').slice(0, 300));
  } catch {
    return new Set();
  }
}

export function _saveWireSeenPostIds(runId: string, sparkIds: ReadonlySet<string>): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${WIRE_SEEN_POSTS_KEY_PREFIX}${runId}`, JSON.stringify([...sparkIds].slice(-300)));
    }
  } catch {
    // Seen-tracking is best-effort.
  }
}

const WATCHLIST_KEY_PREFIX = 'hoop-rush.franchise-universe.watchlist:';

/** League-wide player watchlist for a run, stored as view preference only. */
export function _loadWatchlist(runId: string): readonly string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(`${WATCHLIST_KEY_PREFIX}${runId}`);
    if (raw === null) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '').slice(0, 24);
  } catch {
    return [];
  }
}

export function _saveWatchlist(runId: string, playerIds: readonly string[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${WATCHLIST_KEY_PREFIX}${runId}`, JSON.stringify(playerIds.slice(0, 24)));
    }
  } catch {
    // Watchlist persistence is best-effort.
  }
}

export interface NamedRotationPreset {
  readonly name: string;
  readonly startingFive: readonly string[];
  readonly minuteTargets: Readonly<Record<string, number>>;
  readonly lockedIds: readonly string[];
}

const ROTATION_PRESETS_KEY_PREFIX = 'hoop-rush.franchise-universe.rotation-presets:';

/** User-named rotation presets for a run (view preference), capped at 12. */
export function _loadNamedRotationPresets(runId: string): readonly NamedRotationPreset[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(`${ROTATION_PRESETS_KEY_PREFIX}${runId}`);
    if (raw === null) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const presets: NamedRotationPreset[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'object' || entry === null) continue;
      const candidate = entry as { name?: unknown; startingFive?: unknown; minuteTargets?: unknown; lockedIds?: unknown };
      if (typeof candidate.name !== 'string' || candidate.name.trim() === '') continue;
      if (!Array.isArray(candidate.startingFive) || !candidate.startingFive.every((id) => typeof id === 'string')) continue;
      if (!Array.isArray(candidate.lockedIds) || !candidate.lockedIds.every((id) => typeof id === 'string')) continue;
      if (typeof candidate.minuteTargets !== 'object' || candidate.minuteTargets === null) continue;
      const minuteTargets: Record<string, number> = {};
      let valid = true;
      for (const [playerId, minutes] of Object.entries(candidate.minuteTargets)) {
        if (typeof minutes !== 'number' || !Number.isFinite(minutes)) {
          valid = false;
          break;
        }
        minuteTargets[playerId] = minutes;
      }
      if (!valid) continue;
      presets.push({
        name: candidate.name.slice(0, 40),
        startingFive: candidate.startingFive,
        minuteTargets,
        lockedIds: candidate.lockedIds,
      });
      if (presets.length >= 12) break;
    }
    return presets;
  } catch {
    return [];
  }
}

export function _saveNamedRotationPresets(runId: string, presets: readonly NamedRotationPreset[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${ROTATION_PRESETS_KEY_PREFIX}${runId}`, JSON.stringify(presets.slice(0, 12)));
    }
  } catch {
    // Seen-tracking is best-effort.
  }
}

/**
 * Landing view for a freshly loaded/selected/started run: completed/fired
 * runs land on their frozen report (which carries Continue ungraded and the
 * way back), while continued runs and live runs land in the hub.
 */
export function _initialViewModeFor(state: UniverseState): 'report' | 'hub' {
  return canOpenFrozenReport(state) && state.status !== 'continued' ? 'report' : 'hub';
}

export function _pendingOfferIdsOf(state: UniverseState): ReadonlySet<string> {
  return new Set(state.incomingTradeOffers.filter((offer) => offer.status === 'pending').map((offer) => offer.offerId));
}

export function _newPendingOffers(beforeIds: ReadonlySet<string>, state: UniverseState): readonly UniverseIncomingTradeOffer[] {
  return state.incomingTradeOffers.filter((offer) => offer.status === 'pending' && !beforeIds.has(offer.offerId));
}

export function _newOfferPauseText(offers: readonly UniverseIncomingTradeOffer[]): string {
  const first = offers[0];
  const partner = first?.partnerTeamName ?? 'A rival GM';
  const clock =
    first !== undefined && first.expiresSlot !== null ? ` before it expires after G${String(first.expiresSlot)}` : ' before it lapses';
  return offers.length > 1
    ? `${String(offers.length)} new live offers from rival front offices — simulation paused. Answer in the Trade Room${clock}.`
    : `New live offer from ${partner} — simulation paused. Answer in the Trade Room${clock}.`;
}

/** A just-simmed user game recorded for read-only GameCast replay. */
export interface UniversePlaybackRequest {
  readonly game: UniverseGamePlayback;
  readonly label: string;
}

import type {
  HotSeatGamePlayback,
  HotSeatIncomingTradeOffer,
  HotSeatState,
} from '@hoop-rush/data-contracts';
import { canOpenFrozenReport } from './hot-seat-presentation.js';

export interface _RevisionCache<T> {
  readonly revision: number;
  readonly value: T;
}

export interface HotSeatNotice {
  readonly tone: 'positive' | 'negative' | 'neutral';
  readonly text: string;
}

export type SaveIndicator = 'idle' | 'saving' | 'saved' | 'error';

const SIM_PREFERENCE_KEY = 'hoop-rush.hot-seat.sim-preference';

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

const WIRE_SEEN_KEY_PREFIX = 'hoop-rush.hot-seat.wire-seen:';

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

/**
 * Landing view for a freshly loaded/selected/started run: the frozen report
 * only once it is actually openable (next-season-setup); continued runs and
 * mid-offseason frozen outcomes land in the hub so the remaining phases
 * still read as playable.
 */
export function _initialViewModeFor(state: HotSeatState): 'report' | 'hub' {
  return canOpenFrozenReport(state) && state.status !== 'continued' ? 'report' : 'hub';
}

export function _pendingOfferIdsOf(state: HotSeatState): ReadonlySet<string> {
  return new Set(
    state.incomingTradeOffers
      .filter((offer) => offer.status === 'pending')
      .map((offer) => offer.offerId),
  );
}

export function _newPendingOffers(
  beforeIds: ReadonlySet<string>,
  state: HotSeatState,
): readonly HotSeatIncomingTradeOffer[] {
  return state.incomingTradeOffers.filter(
    (offer) => offer.status === 'pending' && !beforeIds.has(offer.offerId),
  );
}

export function _newOfferPauseText(offers: readonly HotSeatIncomingTradeOffer[]): string {
  const first = offers[0];
  const partner = first?.partnerTeamName ?? 'A rival GM';
  const clock =
    first !== undefined && first.expiresSlot !== null
      ? ` before it expires after G${String(first.expiresSlot)}`
      : ' before it lapses';
  return offers.length > 1
    ? `${String(offers.length)} new live offers from rival front offices — simulation paused. Answer in the Trade Room${clock}.`
    : `New live offer from ${partner} — simulation paused. Answer in the Trade Room${clock}.`;
}

/** A just-simmed user game recorded for read-only GameCast replay. */
export interface HotSeatPlaybackRequest {
  readonly game: HotSeatGamePlayback;
  readonly label: string;
}

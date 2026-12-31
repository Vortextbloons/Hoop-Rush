import type { UniverseState } from '@hoop-rush/data-contracts';
import { evaluateTeamCrisis } from '@hoop-rush/engine';

/**
 * The hub's "watch-outs": the few things in this run that need a decision
 * before the next advance, gathered from systems that each live on their
 * own surface (patience, injury crisis, expiring offers/deals, deadline).
 * Pure presenter logic over the run state — severity-ranked so the panel
 * can show the top entries and roll the rest into a count.
 */

export type UniverseWatchoutSeverity = 'danger' | 'warning' | 'note';

export interface UniverseWatchout {
  readonly id: string;
  readonly severity: UniverseWatchoutSeverity;
  readonly title: string;
  readonly detail: string;
}

/** How many watch-outs the hub panel lists before rolling up a count. */
export const UNIVERSE_WATCHOUT_LIMIT = 3;

const SEVERITY_RANK: Readonly<Record<UniverseWatchoutSeverity, number>> = {
  danger: 0,
  warning: 1,
  note: 2,
};

/** Below this overall a disgruntled player is a locker-room problem, not a star-demand risk. */
const STAR_OVERALL_MIN = 78;
/** Star patience at or under this line is a demand brewing. */
const PATIENCE_DANGER_MAX = 35;
/** Star patience under this line is worth a warning before it becomes a demand. */
const PATIENCE_WARNING_MAX = 45;
/** A rotation injury this long changes lineup math today, not next month. */
const LONG_INJURY_GAMES = 15;
/** Offers are "expiring" when the deadline rush can bury them. */
const OFFER_EXPIRY_WINDOW_SLOTS = 2;
/** 10-day deals inside this window need a keep-or-release decision. */
const TEN_DAY_WINDOW_GAMES = 2;
/** Deadline proximity worth a note on the hub. */
const DEADLINE_NOTE_WINDOW_SLOTS = 5;

export function watchoutsForRun(run: UniverseState): UniverseWatchout[] {
  const completed = run.season.completedRegularSlots;
  const userPlayers = run.players.filter((player) => player.teamId === run.userTeamId);
  const watchouts: UniverseWatchout[] = [];

  // Star patience: the lowest-patience star carries the demand risk.
  const moodiestStar = userPlayers
    .filter((player) => player.summaryRatings.overallRating >= STAR_OVERALL_MIN)
    .sort(
      (left, right) =>
        left.starPatience - right.starPatience ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating,
    )[0];
  if (moodiestStar !== undefined && moodiestStar.starPatience < PATIENCE_WARNING_MAX) {
    const danger = moodiestStar.starPatience < PATIENCE_DANGER_MAX;
    watchouts.push({
      id: 'star-patience',
      severity: danger ? 'danger' : 'warning',
      title: danger
        ? `${moodiestStar.displayName}'s patience is fracturing`
        : `${moodiestStar.displayName} is getting restless`,
      detail: danger
        ? `Star patience is ${String(moodiestStar.starPatience)} — a trade demand is brewing unless the season turns.`
        : `Star patience is ${String(moodiestStar.starPatience)} and drifting down.`,
    });
  }

  // Injury crisis: the crisis office's own evaluation, surfaced on the hub
  // instead of only deep in the Staff tab.
  const crisis = evaluateTeamCrisis(run, run.userTeamId);
  if (crisis.level === 'crisis' || crisis.level === 'hardship') {
    watchouts.push({
      id: 'injury-crisis',
      severity: 'danger',
      title: crisis.level === 'hardship' ? 'Hardship window open' : 'Injury crisis on the roster',
      detail: `${String(crisis.injuredCount)} players out · ${String(crisis.availableHealthy)} healthy bodies. Emergency signings may follow.`,
    });
  } else if (crisis.level === 'short-handed') {
    watchouts.push({
      id: 'injury-crisis',
      severity: 'warning',
      title: 'Short-handed right now',
      detail: `${String(crisis.rotationInjured)} rotation player${crisis.rotationInjured === 1 ? '' : 's'} out — the bench is carrying real minutes.`,
    });
  }

  // Longest remaining injury: the one absence that reshapes the rotation.
  const health = run.season.health[run.userTeamId]?.players ?? {};
  let longestOut: { name: string; games: number } | null = null;
  for (const player of userPlayers) {
    const games = health[player.playerId]?.injuryGamesRemaining ?? 0;
    if (games >= LONG_INJURY_GAMES && (longestOut === null || games > longestOut.games)) {
      longestOut = { name: player.displayName, games };
    }
  }
  if (longestOut !== null) {
    watchouts.push({
      id: 'long-injury',
      severity: longestOut.games >= 25 ? 'danger' : 'warning',
      title: `${longestOut.name} out ~${String(longestOut.games)} games`,
      detail:
        'Plan the rotation around the absence — cover minutes are coming from the deep bench.',
    });
  }

  // Expiring incoming offers: decide before the deadline rush buries them.
  const expiringOffers = run.incomingTradeOffers.filter(
    (offer) =>
      offer.status === 'pending' &&
      offer.expiresSlot !== null &&
      offer.expiresSlot - completed <= OFFER_EXPIRY_WINDOW_SLOTS,
  );
  if (expiringOffers.length > 0) {
    const soonest = Math.min(...expiringOffers.map((offer) => offer.expiresSlot ?? completed));
    const firstPartner = expiringOffers.sort(
      (left, right) => (left.expiresSlot ?? 0) - (right.expiresSlot ?? 0),
    )[0]?.partnerTeamName;
    watchouts.push({
      id: 'expiring-offers',
      severity: soonest - completed <= 1 ? 'danger' : 'warning',
      title: `${String(expiringOffers.length)} trade offer${expiringOffers.length === 1 ? '' : 's'} expiring`,
      detail: `${firstPartner ?? 'A rival GM'}'s offer lapses after G${String(soonest)} — decide before the deadline rush.`,
    });
  }

  // 10-day deals inside the window: keep-or-release decision coming.
  const soonestTenDay = userPlayers
    .filter(
      (player) =>
        player.rosterSlot === 'ten-day' &&
        player.tenDayExpiresAtSlot != null &&
        player.tenDayExpiresAtSlot - completed <= TEN_DAY_WINDOW_GAMES,
    )
    .sort((left, right) => (left.tenDayExpiresAtSlot ?? 0) - (right.tenDayExpiresAtSlot ?? 0))[0];
  if (soonestTenDay !== undefined) {
    const remaining = Math.max(0, (soonestTenDay.tenDayExpiresAtSlot ?? completed) - completed);
    watchouts.push({
      id: 'ten-day-expiry',
      severity: remaining <= 1 ? 'warning' : 'note',
      title: `${soonestTenDay.displayName}'s 10-day is nearly up`,
      detail: `Expires in ~${String(remaining)} game${remaining === 1 ? '' : 's'} — convert him or let him walk.`,
    });
  }

  // Deadline proximity: quiet seasons still need the date on the hub.
  const deadlineIn = run.header.tradeDeadlineSlot - completed;
  if (
    run.phase === 'regular-season' &&
    deadlineIn >= 1 &&
    deadlineIn <= DEADLINE_NOTE_WINDOW_SLOTS
  ) {
    watchouts.push({
      id: 'trade-deadline',
      severity: 'note',
      title: `Trade deadline in ${String(deadlineIn)} slot${deadlineIn === 1 ? '' : 's'}`,
      detail: 'Buyers and sellers around the league are about to get loud.',
    });
  }

  return watchouts.sort(
    (left, right) =>
      SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity] ||
      left.id.localeCompare(right.id),
  );
}

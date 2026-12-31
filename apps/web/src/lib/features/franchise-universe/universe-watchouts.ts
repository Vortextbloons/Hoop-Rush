import { UNIVERSE_MAX_ROSTER_SIZE, type UniverseState } from '@hoop-rush/data-contracts';
import { buildUniverseCapSummary, evaluateTeamCrisis, rosterCountsForTeam } from '@hoop-rush/engine';
import { restDecisionForRun } from './universe-health-board.js';
import { formatMoneyForScenario } from './universe-presentation.js';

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

const SEVERITY_RANK: Readonly<Record<UniverseWatchoutSeverity, number>> = { danger: 0, warning: 1, note: 2 };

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
      (left, right) => left.starPatience - right.starPatience || right.summaryRatings.overallRating - left.summaryRatings.overallRating,
    )[0];
  if (moodiestStar !== undefined && moodiestStar.starPatience < PATIENCE_WARNING_MAX) {
    const danger = moodiestStar.starPatience < PATIENCE_DANGER_MAX;
    watchouts.push({
      id: 'star-patience',
      severity: danger ? 'danger' : 'warning',
      title: danger ? `${moodiestStar.displayName}'s patience is fracturing` : `${moodiestStar.displayName} is getting restless`,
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
      detail: 'Plan the rotation around the absence — cover minutes are coming from the deep bench.',
    });
  }

  // Rest decision: a tired pillar with a dense stretch coming is a choice
  // the player should make now, in the training room, not after G3 of the
  // road trip.
  const restDecision = restDecisionForRun(run);
  if (restDecision !== null) {
    watchouts.push({
      id: 'rest-decision',
      severity: restDecision.fatigue >= 82 ? 'danger' : 'warning',
      title: restDecision.headline,
      detail: `${restDecision.detail} Manage it in the locker room.`,
    });
  }

  // Expiring incoming offers: decide before the deadline rush buries them.
  const expiringOffers = run.incomingTradeOffers.filter(
    (offer) => offer.status === 'pending' && offer.expiresSlot !== null && offer.expiresSlot - completed <= OFFER_EXPIRY_WINDOW_SLOTS,
  );
  if (expiringOffers.length > 0) {
    const soonest = Math.min(...expiringOffers.map((offer) => offer.expiresSlot ?? completed));
    const firstPartner = expiringOffers.sort((left, right) => (left.expiresSlot ?? 0) - (right.expiresSlot ?? 0))[0]?.partnerTeamName;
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

  // Apron territory: payroll position quietly removes trade and signing
  // levers (aggregation, exceptions, a frozen first) before any single
  // deal forces the conversation.
  const cap = buildUniverseCapSummary(run);
  const payrollLabel = formatMoneyForScenario(cap.payrollDollars, run.header.scenarioId);
  if (cap.tier === 'above-second-apron') {
    watchouts.push({
      id: 'apron-risk',
      severity: 'danger',
      title: 'Second-apron territory',
      detail:
        cap.apronPickPenaltyYear !== null
          ? `Payroll is ${payrollLabel} — no exceptions or aggregation, and the ${String(cap.apronPickPenaltyYear)} first is frozen to the end of round one.`
          : `Payroll is ${payrollLabel} — no exceptions, no salary aggregation, and first-round flexibility is frozen.`,
    });
  } else if (cap.tier === 'between-aprons') {
    watchouts.push({
      id: 'apron-risk',
      severity: 'warning',
      title: 'Living above the first apron',
      detail: `Payroll is ${payrollLabel} — hard-capped at the first apron, so sign-and-trades and big exceptions are off the table.`,
    });
  } else if (cap.hardCappedAt !== 'none') {
    watchouts.push({
      id: 'apron-risk',
      severity: 'warning',
      title: `Hard-capped at the ${cap.hardCappedAt}`,
      detail: 'A transaction lock caps spending until it clears — plan every move under that line.',
    });
  }

  // Expiring star money: the extend-or-trade clock is already ticking in
  // season, even before the offseason desk gets its own say.
  if (run.phase === 'regular-season') {
    const expiringStar = userPlayers
      .filter(
        (player) =>
          player.summaryRatings.overallRating >= STAR_OVERALL_MIN &&
          player.contract.yearsRemaining === 1 &&
          !player.contract.rookieScale &&
          player.contract.salaryDollars > 0,
      )
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating || left.playerId.localeCompare(right.playerId),
      )[0];
    if (expiringStar !== undefined) {
      watchouts.push({
        id: 'expiring-star',
        severity: expiringStar.summaryRatings.overallRating >= 84 ? 'warning' : 'note',
        title: `${expiringStar.displayName} is on an expiring deal`,
        detail: `${formatMoneyForScenario(expiringStar.contract.salaryDollars, run.header.scenarioId)} comes off the books this summer — extend him, trade him, or watch him walk.`,
      });
    }
  }

  // Option decisions: offseason prompts the front office has not answered
  // yet are deadlines too, just quieter ones.
  const pendingOptions = (run.offseason?.pendingOptions ?? []).filter((prompt) => prompt.teamId === run.userTeamId);
  if (pendingOptions.length > 0) {
    const first = pendingOptions[0];
    watchouts.push({
      id: 'option-decisions',
      severity: pendingOptions.length >= 3 ? 'danger' : 'warning',
      title: `${String(pendingOptions.length)} option decision${pendingOptions.length === 1 ? '' : 's'} waiting`,
      detail:
        first !== undefined
          ? `${first.displayName}'s ${first.optionType} option (${formatMoneyForScenario(first.salaryDollars, run.header.scenarioId)}) needs an answer before free agency opens.`
          : 'Decide before free agency opens.',
    });
  }

  // Protected pick owed away: the standings now carry a second stakes
  // table — where your own pick lands decides whether it conveys at all.
  const owedPick = run.draftAssets
    .filter(
      (asset) =>
        asset.kind === 'pick' &&
        asset.originalTeamId === run.userTeamId &&
        asset.ownerTeamId !== run.userTeamId &&
        asset.protection !== 'unprotected' &&
        asset.draftYear >= run.seasonYear,
    )
    .sort((left, right) => left.draftYear - right.draftYear || left.pickId.localeCompare(right.pickId))[0];
  if (owedPick !== undefined) {
    const ownerName = run.teams.find((team) => team.teamId === owedPick.ownerTeamId)?.displayName ?? 'a rival';
    watchouts.push({
      id: 'protected-pick',
      severity: 'note',
      title: `Protected ${String(owedPick.draftYear)} first owed to ${ownerName}`,
      detail:
        owedPick.protection === 'top-3'
          ? 'Top-3 protected — it stays yours only if it lands in the top three, so every late loss has a price tag.'
          : 'Lottery protected — it stays yours only if it lands inside the lottery.',
    });
  }

  // Roster crunch: at the standard-slot limit, every signing, call-up, or
  // 10-day conversion starts with naming who gets cut.
  const rosterCounts = rosterCountsForTeam(run, run.userTeamId);
  if (rosterCounts.standardSlotsUsed >= UNIVERSE_MAX_ROSTER_SIZE) {
    watchouts.push({
      id: 'roster-crunch',
      severity: 'warning',
      title: 'Roster is full',
      detail: `${String(rosterCounts.standardSlotsUsed)} standard slots used — any move starts by naming who gets cut.`,
    });
  }

  // Coach clock: the head coach's persisted staff deal runs out after this
  // season — extensions belong in the staff desk, not panic season.
  const headCoach = run.franchiseSystems?.staff?.teams.find((entry) => entry.teamId === run.userTeamId)?.staff['head-coach'] ?? null;
  if (headCoach !== null && headCoach.yearsRemaining === 1) {
    watchouts.push({
      id: 'coach-clock',
      severity: headCoach.quality >= 65 ? 'warning' : 'note',
      title: `${headCoach.displayName}'s deal expires this summer`,
      detail: `${formatMoneyForScenario(headCoach.salaryDollars, run.header.scenarioId)} comes off the books — extend him in the staff desk or shop for a replacement before he hits the market.`,
    });
  }

  // Deadline proximity: quiet seasons still need the date on the hub.
  const deadlineIn = run.header.tradeDeadlineSlot - completed;
  if (run.phase === 'regular-season' && deadlineIn >= 1 && deadlineIn <= DEADLINE_NOTE_WINDOW_SLOTS) {
    watchouts.push({
      id: 'trade-deadline',
      severity: 'note',
      title: `Trade deadline in ${String(deadlineIn)} slot${deadlineIn === 1 ? '' : 's'}`,
      detail: 'Buyers and sellers around the league are about to get loud.',
    });
  }

  return watchouts.sort((left, right) => SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity] || left.id.localeCompare(right.id));
}

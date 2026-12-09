import type {
  HoopLegacyRiseRatingKeyFacts,
  HoopLegacyUniverse,
  HoopRushManifest,
} from '@hoop-rush/data-contracts';
import { REQUIRED_RATING_KEYS } from '@hoop-rush/data-contracts';
import type { HoopLegacyUnsignedRecoverySnapshot } from '@hoop-rush/application/hoop-legacy';
import { formatMillions } from '#lib/format.js';
import { hoopLegacyRatingLabelOf } from './hoop-legacy-career-destinations.js';
import { hoopLegacyTeamViewOf } from './hoop-legacy-presenter.js';
import type { HoopLegacySetupErrorView } from './hoop-legacy-setup-view.js';
import type { HoopLegacyTeamView } from './hoop-legacy-view.js';

export interface HoopLegacyUnsignedRecoveryOpeningView {
  readonly franchiseId: string;
  readonly team: HoopLegacyTeamView;
  readonly rosterSize: number;
  readonly rosterSpots: number;
  readonly fit: number;
  readonly playersAheadAtPosition: number;
  readonly selected: boolean;
}

export interface HoopLegacyUnsignedRecoveryFocusView {
  readonly rating: HoopLegacyRiseRatingKeyFacts;
  readonly label: string;
  readonly current: number;
  readonly cap: number;
  readonly headroom: number;
  /** Only a skill below its cap can bank the tryout point. */
  readonly selectable: boolean;
  readonly selected: boolean;
}

export interface HoopLegacyUnsignedRecoveryAttemptView {
  readonly attemptId: string;
  readonly seasonLabel: string;
  readonly teamLabel: string;
  readonly focusLabel: string;
  readonly outcomeLabel: string;
  readonly earnedOffer: boolean;
  readonly changeLabel: string;
  readonly evidenceLabel: string;
  readonly reason: string;
}

export interface HoopLegacyUnsignedRecoveryView {
  readonly headline: string;
  readonly description: string;
  readonly playerLabel: string;
  readonly attemptsThisSeason: number;
  readonly maxAttemptsPerSeason: number;
  readonly remainingAttempts: number;
  readonly openings: readonly HoopLegacyUnsignedRecoveryOpeningView[];
  readonly focusRatings: readonly HoopLegacyUnsignedRecoveryFocusView[];
  readonly selectedFranchiseId: string | null;
  readonly selectedFocusRating: HoopLegacyRiseRatingKeyFacts | null;
  readonly selectedTeamLabel: string | null;
  readonly selectedFocusLabel: string | null;
  readonly canAttempt: boolean;
  readonly attemptsExhaustedNote: string | null;
  readonly lastAttempt: HoopLegacyUnsignedRecoveryAttemptView | null;
  readonly attempts: readonly HoopLegacyUnsignedRecoveryAttemptView[];
  readonly earnedOfferLabel: string | null;
  readonly canAdvanceLeague: boolean;
  readonly advanceLeagueLabel: string;
  readonly advanceLeagueNote: string;
  readonly busy: boolean;
  readonly busyLabel: string;
  readonly error: HoopLegacySetupErrorView | null;
}

export interface HoopLegacyUnsignedRecoveryViewInput {
  readonly snapshot: HoopLegacyUnsignedRecoverySnapshot;
  readonly manifest: HoopRushManifest | null;
  readonly selectedFranchiseId: string | null;
  readonly selectedFocusRating: HoopLegacyRiseRatingKeyFacts | null;
  readonly seasonStage: 'regular-season' | 'postseason' | 'complete' | null;
  readonly busy: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

function attemptViewOf(
  snapshot: HoopLegacyUnsignedRecoverySnapshot,
  manifest: HoopRushManifest | null,
  attempt: HoopLegacyUnsignedRecoverySnapshot['attempts'][number],
): HoopLegacyUnsignedRecoveryAttemptView {
  const team = hoopLegacyTeamViewOf(snapshot.universe, attempt.franchiseId, manifest);
  const focusLabel = hoopLegacyRatingLabelOf(attempt.focusRating);
  const overallChanged = attempt.overallAfter !== attempt.overallBefore;
  return {
    attemptId: attempt.attemptId,
    seasonLabel: attempt.seasonKey,
    teamLabel: team.label,
    focusLabel,
    outcomeLabel: attempt.outcome === 'offer' ? 'Offer earned' : 'Club passed',
    earnedOffer: attempt.outcome === 'offer',
    changeLabel: `${focusLabel} ${String(attempt.ratingBefore)} → ${String(attempt.ratingAfter)} of ${String(attempt.cap)}${
      overallChanged
        ? ` · ${String(attempt.overallBefore)} → ${String(attempt.overallAfter)} OVR`
        : ` · ${String(attempt.overallAfter)} OVR unchanged`
    }`,
    evidenceLabel: `Fit ${String(attempt.fit)} · evidence ${String(attempt.evidenceScore)} against a bar of ${String(attempt.bar)}`,
    reason: attempt.reason,
  };
}

/**
 * Renders only the saved unsigned snapshot: real openings, the saved market,
 * and every committed tryout. A focus rating already at its cap is shown but
 * never selectable, because the tryout point could not be banked there.
 */
export function hoopLegacyUnsignedRecoveryViewOf(
  input: HoopLegacyUnsignedRecoveryViewInput,
): HoopLegacyUnsignedRecoveryView | null {
  const snapshot = input.snapshot;
  const player = snapshot.player;
  const career = snapshot.career;
  if (player === null || career === null || career.status !== 'free-agent') return null;

  const universe: HoopLegacyUniverse = snapshot.universe;
  const league = universe.league;
  const state =
    league?.version === 2
      ? (league.freeAgents.find(
          (candidate) => candidate.player.playerId === career.controlledPlayerId,
        ) ?? null)
      : null;
  if (state === null) return null;

  const selectedFranchiseId =
    snapshot.openings.find((opening) => opening.franchiseId === input.selectedFranchiseId)
      ?.franchiseId ??
    snapshot.openings[0]?.franchiseId ??
    null;

  const focusRatings: HoopLegacyUnsignedRecoveryFocusView[] = REQUIRED_RATING_KEYS.map((rating) => {
    const key = rating as HoopLegacyRiseRatingKeyFacts;
    const current = state.player.ratings[key] ?? 0;
    const cap = state.developmentCaps?.[key] ?? 99;
    return {
      rating: key,
      label: hoopLegacyRatingLabelOf(key),
      current,
      cap,
      headroom: cap - current,
      selectable: cap - current > 0,
      selected: false,
    };
  });
  const requestedFocus = focusRatings.find((focus) => focus.rating === input.selectedFocusRating);
  const selectedFocus =
    requestedFocus !== undefined && requestedFocus.selectable
      ? requestedFocus
      : (focusRatings.find((focus) => focus.selectable) ?? null);
  const focusOptions = focusRatings.map((focus) => ({
    ...focus,
    selected: selectedFocus !== null && focus.rating === selectedFocus.rating,
  }));

  const openings = snapshot.openings.map((opening) => ({
    franchiseId: opening.franchiseId,
    team: hoopLegacyTeamViewOf(universe, opening.franchiseId, input.manifest),
    rosterSize: opening.rosterSize,
    rosterSpots: opening.rosterSpots,
    fit: opening.fit,
    playersAheadAtPosition: opening.playersAheadAtPosition,
    selected: opening.franchiseId === selectedFranchiseId,
  }));

  const attempts = snapshot.attempts.map((attempt) =>
    attemptViewOf(snapshot, input.manifest, attempt),
  );
  const lastAttempt = attempts[attempts.length - 1] ?? null;
  const earnedOffer =
    lastAttempt !== null && snapshot.lastAttempt !== null && snapshot.lastAttempt.offerId !== null
      ? (snapshot.offers.find((offer) => offer.offerId === snapshot.lastAttempt?.offerId) ?? null)
      : null;
  const earnedOfferLabel =
    earnedOffer === null
      ? null
      : `${hoopLegacyTeamViewOf(universe, earnedOffer.franchiseId, input.manifest).label} offered ${String(earnedOffer.yearsRemaining)} year${earnedOffer.yearsRemaining === 1 ? '' : 's'} at ${formatMillions(earnedOffer.annualSalary)} per year — sign it below.`;

  const remainingAttempts = Math.max(
    0,
    snapshot.maxAttemptsPerSeason - snapshot.attemptsThisSeason,
  );
  const selectedOpening = openings.find((opening) => opening.selected) ?? null;
  const canAttempt =
    !input.busy && snapshot.canAttempt && selectedFranchiseId !== null && selectedFocus !== null;
  const attemptsExhaustedNote =
    snapshot.attemptsThisSeason >= snapshot.maxAttemptsPerSeason
      ? `All ${String(snapshot.maxAttemptsPerSeason)} tryouts this season are used. Advance the league to reach a new season, where the count resets.`
      : snapshot.openings.length === 0
        ? 'No club has an open roster spot right now. Advance the league and check the market in the new season.'
        : selectedFocus === null
          ? 'Every skill is already at its cap, so a tryout cannot bank any more work this season.'
          : null;

  const complete = input.seasonStage === 'complete';
  return {
    headline: 'Earn a roster spot',
    description: `${player.displayName} is unsigned at ${String(player.age)} with ${String(player.overall)} OVR. Pick a club with a real opening and the skill to work on: the work banks a point toward its cap either way, and a convinced club leaves a signable offer in the market below.`,
    playerLabel: `${player.displayName} · Age ${String(player.age)} · ${String(player.overall)} OVR`,
    attemptsThisSeason: snapshot.attemptsThisSeason,
    maxAttemptsPerSeason: snapshot.maxAttemptsPerSeason,
    remainingAttempts,
    openings,
    focusRatings: focusOptions,
    selectedFranchiseId,
    selectedFocusRating: selectedFocus?.rating ?? null,
    selectedTeamLabel: selectedOpening?.team.label ?? null,
    selectedFocusLabel: selectedFocus?.label ?? null,
    canAttempt,
    attemptsExhaustedNote,
    lastAttempt,
    attempts,
    earnedOfferLabel,
    canAdvanceLeague: !input.busy && input.seasonStage !== null,
    advanceLeagueLabel: complete ? 'Start next season' : 'Simulate league',
    advanceLeagueNote: complete
      ? 'The season is complete. Starting the next season ages the athlete, resets the tryout count, and rebuilds the market.'
      : 'The league keeps running without a contract. Simulating moves the calendar on and resets the tryout count each new season.',
    busy: input.busy,
    busyLabel: 'Taking the tryout…',
    error: input.error,
  };
}

/**
 * Presentation contract for Hoop Legacy career presentation.
 *
 * The route composes this state from application commands and repository
 * reads. The view only renders it and raises intents back to the caller.
 * Sub-view shapes are defined by the presenter that builds them and
 * re-exported here; only the shared primitives and the career-route state
 * contract are declared in this file.
 */
import type {
  FullCourtPlayerGameStats,
  HoopLegacyApproachChoice,
  HoopLegacyArchetype,
  HoopLegacyAuditionVerdict,
  HoopLegacyCareerContractChoice,
  HoopLegacyCareerRole,
  HoopLegacyDevelopmentFocus,
  HoopLegacyOffseasonPlanId,
  HoopLegacyPlaystyleTendencyKey,
  HoopLegacyPositionResponse,
  HoopLegacyRiseRatingKeyFacts,
  HoopRushManifest,
} from '@hoop-rush/data-contracts';
import type { GamecastPlayer } from '#lib/gamecast/gamecast-types.js';
import type { HoopLegacyFixturePlayback } from './hoop-legacy-worker-protocol.js';
import type { HoopLegacySetupErrorView } from './hoop-legacy-setup-view.js';
import type { HoopLegacyUnsignedRecoveryView } from './hoop-legacy-unsigned-recovery-view.js';
import type {
  HoopLegacyAuditionView,
  HoopLegacyFixtureView,
  HoopLegacyUniverseView,
} from './hoop-legacy-presenter.js';
import type {
  HoopLegacyDecisionView,
  HoopLegacySeasonView,
  HoopLegacySplitStatsView,
} from './hoop-legacy-season-presenter.js';
import type {
  HoopLegacyPlayoffBracketRoundView,
  HoopLegacyPlayoffMatchupView,
  HoopLegacyPlayerDestinationView,
  HoopLegacySeasonDestinationView,
} from './hoop-legacy-career-destinations.js';
import type {
  HoopLegacyCareerHistoryView,
  HoopLegacyOffseasonView,
} from './hoop-legacy-career-history.js';
import type { HoopLegacyTrainingCampView } from './hoop-legacy-offseason-view.js';
import type { HoopLegacyFreeAgencyView } from './hoop-legacy-free-agency-view.js';

export type {
  HoopLegacyAuditionView,
  HoopLegacyFixtureView,
  HoopLegacyUniverseView,
  HoopLegacyDecisionView,
  HoopLegacySeasonView,
  HoopLegacySplitStatsView,
  HoopLegacyPlayoffBracketRoundView,
  HoopLegacyPlayoffMatchupView,
  HoopLegacyPlayerDestinationView,
  HoopLegacySeasonDestinationView,
  HoopLegacyCareerHistoryView,
  HoopLegacyOffseasonView,
  HoopLegacyTrainingCampView,
  HoopLegacyFreeAgencyView,
};

export type {
  HoopLegacyAuditionDecisionView,
  HoopLegacyCareerSummaryView,
  HoopLegacyOpportunityCompetitorView,
  HoopLegacyOpportunityOutlookView,
} from './hoop-legacy-presenter.js';
export type {
  HoopLegacyApproachOptionView,
  HoopLegacyAwardView,
  HoopLegacyChoiceResultView,
  HoopLegacyDevelopmentOptionView,
  HoopLegacyDevelopmentRecapView,
  HoopLegacyDevelopmentView,
  HoopLegacyLeaderGroupView,
  HoopLegacyLeaderRowView,
  HoopLegacyNewsItemView,
  HoopLegacyPlayerRecapView,
  HoopLegacyPositionAssignmentOptionView,
  HoopLegacyPositionAssignmentView,
  HoopLegacySeasonGameMarkerView,
  HoopLegacySeasonProgressView,
  HoopLegacySeasonStatLineView,
  HoopLegacySeasonSummaryView,
  HoopLegacyStandingRowView,
  HoopLegacyStandingsView,
  HoopLegacyTeamRecordView,
} from './hoop-legacy-season-presenter.js';
export type {
  HoopLegacyCapBreakerAttributeView,
  HoopLegacyCapBreakerGrantView,
  HoopLegacyCapBreakersView,
  HoopLegacyPlaystyleControlView,
  HoopLegacyPlaystyleView,
  HoopLegacyPlayerHistorySeasonView,
  HoopLegacyPlayerRatingGroupView,
  HoopLegacyPlayerRatingView,
  HoopLegacyPlayoffBracketSeriesView,
  HoopLegacyPlayoffSeriesGameView,
  HoopLegacySeasonBoxPlayerView,
  HoopLegacySeasonBoxView,
  HoopLegacySeasonCalendarEntryView,
  HoopLegacySeasonResultView,
} from './hoop-legacy-career-destinations.js';
export type {
  HoopLegacyCareerHistorySeasonView,
  HoopLegacyHistoryGameView,
  HoopLegacyHistorySeasonDetailView,
  HoopLegacyLeagueChampionView,
  HoopLegacyOffseasonContractView,
  HoopLegacyOffseasonTrainingView,
} from './hoop-legacy-career-history.js';
export type {
  HoopLegacyOffseasonCustomSkillView,
  HoopLegacyOffseasonPlanOptionView,
  HoopLegacyOffseasonPlanSkillView,
  HoopLegacyOffseasonPlansView,
  HoopLegacyTrainingCampChangeView,
  HoopLegacyTrainingCampSkillView,
} from './hoop-legacy-offseason-view.js';
export type { HoopLegacyFreeAgentOfferView } from './hoop-legacy-free-agency-view.js';
export type { HoopLegacyDevelopmentFocusOptionView } from './hoop-legacy-career-model.js';

export type HoopLegacyViewAction = () => void | Promise<void>;

export interface HoopLegacyTeamView {
  readonly id: string;
  readonly label: string;
  readonly abbreviation: string;
  readonly teamExternalId?: string;
  readonly logoCandidates?: readonly string[];
  /** A neutral league-format stand-in with no historical club identity. */
  readonly neutral?: boolean;
}

export interface HoopLegacyPortraitView {
  /** Resolved portrait identity, used by the picker and the tinted renderer. */
  readonly id?: string | null;
  readonly src?: string | null;
  readonly alt?: string | null;
  readonly initials: string;
  readonly jerseyNumber?: string | null;
}

export interface HoopLegacyHealthView {
  readonly tone: 'available' | 'fatigued' | 'unavailable';
  readonly label: string;
  readonly detail: string;
}

/**
 * The opponent's featured player for a Game Day matchup, sourced from the
 * live league read. Present only when that read carries a real overall for
 * an opponent player; the face is resolved by the view from the existing
 * gamecast player map, never invented here.
 */
export interface HoopLegacyFeaturedOpponentView {
  readonly playerId: string;
  readonly displayName: string;
  readonly overall: number;
}

export interface HoopLegacyScoreView {
  readonly home: number;
  readonly away: number;
  readonly overtimePeriods?: number;
}

export type HoopLegacyPlayoffOutcomeTone =
  'live' | 'advanced' | 'eliminated' | 'missed' | 'champion' | 'unavailable';

export interface HoopLegacyPlayoffDestinationView {
  readonly seasonLabel: string;
  readonly headline: string;
  readonly description: string;
  readonly outcomeTone: HoopLegacyPlayoffOutcomeTone;
  readonly outcomeLabel: string;
  readonly outcomeDetail: string;
  readonly matchup: HoopLegacyPlayoffMatchupView | null;
  readonly playerName: string | null;
  readonly playerRoleLabel: string | null;
  readonly playerLine: HoopLegacySplitStatsView | null;
  readonly playerLineNote: string;
  readonly bracket: readonly HoopLegacyPlayoffBracketRoundView[];
  readonly bracketNote: string;
  readonly decision: HoopLegacyDecisionView | null;
  readonly canSimulate: boolean;
  readonly canNextGame: boolean;
  readonly canOpenRecap: boolean;
  readonly busy: boolean;
  readonly busyLabel: string;
  readonly error: HoopLegacySetupErrorView | null;
}

/** The bounded saved-box projection read when the Season destination opens. */
export interface HoopLegacySeasonResultFacts {
  readonly fixtureId: string;
  readonly scheduleOrder: number;
  readonly seasonKey: string;
  readonly dayOffset: number;
  readonly homeFranchiseId: string;
  readonly awayFranchiseId: string;
  readonly winnerFranchiseId: string;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly overtimePeriods: number;
  readonly outcome: 'played' | 'forfeit';
}

/** The same standing fields the engine uses, projected for the Season read. */
export interface HoopLegacySeasonStandingFacts {
  readonly teamId: string;
  readonly wins: number;
  readonly losses: number;
  readonly seed: number;
  readonly qualified: boolean;
  readonly pointDifferential: number;
}

/** Live standings derived from committed boxes, never persisted separately. */
export interface HoopLegacySeasonStandingsFacts {
  readonly east: readonly HoopLegacySeasonStandingFacts[];
  readonly west: readonly HoopLegacySeasonStandingFacts[];
}

/** One bounded saved-box read, opened from a completed calendar game. */
export interface HoopLegacySeasonBoxFacts {
  readonly fixtureId: string;
  readonly scheduleOrder: number;
  readonly seasonKey: string;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly overtimePeriods: number;
  readonly outcome: 'played' | 'forfeit';
  readonly playerStats: {
    readonly home: readonly FullCourtPlayerGameStats[];
    readonly away: readonly FullCourtPlayerGameStats[];
  };
}

/** Destinations inside one saved career. Playoffs is shown once the league enters the postseason. */
export type HoopLegacyCareerDestination = 'home' | 'player' | 'season' | 'playoffs';

export interface HoopLegacyCareerNavItemView {
  readonly id: HoopLegacyCareerDestination;
  readonly label: string;
  readonly note: string;
}

export const HOOP_LEGACY_CAREER_NAV_ITEMS: readonly HoopLegacyCareerNavItemView[] = [
  { id: 'home', label: 'Home', note: 'Next game and actions' },
  { id: 'player', label: 'Player', note: 'Ratings, caps, and growth' },
  { id: 'season', label: 'Season', note: 'Calendar, standings, and results' },
];

export const HOOP_LEGACY_PLAYOFFS_NAV_ITEM: HoopLegacyCareerNavItemView = {
  id: 'playoffs',
  label: 'Playoffs',
  note: 'Series, bracket, and next game',
};

export function hoopLegacyCareerNavItemsOf(
  stage: HoopLegacySeasonView['stage'],
): readonly HoopLegacyCareerNavItemView[] {
  return stage === 'regular-season'
    ? HOOP_LEGACY_CAREER_NAV_ITEMS
    : [...HOOP_LEGACY_CAREER_NAV_ITEMS, HOOP_LEGACY_PLAYOFFS_NAV_ITEM];
}

export interface HoopLegacyCareerState {
  readonly phase: 'career';
  readonly universe: HoopLegacyUniverseView;
  readonly season: HoopLegacySeasonView;
  /** Defaults to Home so existing callers keep the shipped route behaviour. */
  readonly destination?: HoopLegacyCareerDestination;
  /** The saved rookie opportunity shown only on Home and only when it applies. */
  readonly audition?: HoopLegacyAuditionView | null;
  readonly playerDestination?: HoopLegacyPlayerDestinationView | null;
  readonly seasonDestination?: HoopLegacySeasonDestinationView | null;
  readonly playoffDestination?: HoopLegacyPlayoffDestinationView | null;
  readonly onSelectDestination?: (destination: HoopLegacyCareerDestination) => void;
  readonly offseason?: HoopLegacyOffseasonView | null;
  /** The most recent committed summer camp, shown after the new season opens. */
  readonly camp?: HoopLegacyTrainingCampView | null;
  /** Present while the controlled athlete must accept a veteran offer. */
  readonly freeAgency?: HoopLegacyFreeAgencyView | null;
  /** Present while an unsigned athlete can still earn an offer with tryouts. */
  readonly unsignedRecovery?: HoopLegacyUnsignedRecoveryView | null;
  readonly history?: HoopLegacyCareerHistoryView | null;
}

export type HoopLegacyViewState =
  | { readonly phase: 'loading'; readonly message?: string }
  | { readonly phase: 'setup' }
  | { readonly phase: 'builder' }
  | { readonly phase: 'draft' }
  | HoopLegacyCareerState
  | {
      readonly phase: 'error';
      readonly message: string;
      readonly recoverable: boolean;
    };

export type HoopLegacyCareerScreenState = Extract<HoopLegacyViewState, { phase: 'career' }>;

export interface HoopLegacyCareerViewProps extends HoopLegacyCareerScreenState {
  readonly manifest: HoopRushManifest | null;
  readonly playback: HoopLegacyFixturePlayback | null;
  /**
   * Era-correct team views for the watched fixture, resolved by the
   * controller from the pinned universe so Gamecast logos match the season
   * identity. Null outside playback or before the first wiring.
   */
  readonly playbackFixture?: HoopLegacyFixtureView | null;
  readonly gamecastPlayers: Readonly<Record<string, GamecastPlayer>>;
  readonly onSimulateCareer: HoopLegacyViewAction;
  readonly onNextGame: HoopLegacyViewAction;
  readonly onPause: HoopLegacyViewAction;
  readonly onSelectApproach: (approach: HoopLegacyApproachChoice) => void;
  readonly onSelectDevelopment?: (rating: HoopLegacyRiseRatingKeyFacts | null) => void;
  readonly onRespondPositionAssignment?: (response: HoopLegacyPositionResponse) => void;
  readonly onSimulateDecision: HoopLegacyViewAction;
  readonly onWatchDecision: HoopLegacyViewAction;
  readonly onDismissPlayback: HoopLegacyViewAction;
  readonly onAbandonRun?: HoopLegacyViewAction;
  readonly onReloadUniverse: HoopLegacyViewAction;
  readonly onRetry: HoopLegacyViewAction;
  readonly onAdvanceOffseason?: HoopLegacyViewAction;
  readonly onSelectPlan?: (planId: HoopLegacyOffseasonPlanId | null) => void;
  readonly onToggleCustomFocus?: (rating: HoopLegacyRiseRatingKeyFacts) => void;
  readonly onSelectDevelopmentFocus?: (focus: HoopLegacyDevelopmentFocus | null) => void;
  readonly onSelectUpgradeFocus?: (focus: HoopLegacyDevelopmentFocus | null) => void;
  readonly onChangeUpgradePoints?: (points: number) => void;
  readonly onSelectContractChoice?: (choice: HoopLegacyCareerContractChoice) => void;
  readonly onToggleRetirement?: (retire: boolean) => void;
  readonly onDismissCamp?: HoopLegacyViewAction;
  readonly onSelectFreeAgentOffer?: (offerId: string) => void;
  readonly onSignFreeAgent?: HoopLegacyViewAction;
  readonly onSelectUnsignedRecoveryTeam?: (franchiseId: string) => void;
  readonly onSelectUnsignedRecoveryFocus?: (rating: HoopLegacyRiseRatingKeyFacts) => void;
  readonly onAttemptUnsignedRecovery?: HoopLegacyViewAction;
  readonly onAdvanceLeagueWhileUnsigned?: HoopLegacyViewAction;
  readonly onClaimCapBreaker?: HoopLegacyViewAction;
  readonly onSelectCapBreakerGrant?: (grantId: string) => void;
  readonly onSelectCapBreakerRating?: (rating: HoopLegacyRiseRatingKeyFacts) => void;
  readonly onSpendCapBreaker?: HoopLegacyViewAction;
  readonly onRetryCapBreaker?: HoopLegacyViewAction;
  readonly onPlaystyleTendencyChange?: (key: HoopLegacyPlaystyleTendencyKey, value: number) => void;
  readonly onClearPlaystyleTendency?: (key: HoopLegacyPlaystyleTendencyKey) => void;
  readonly onSavePlaystyle?: HoopLegacyViewAction;
  readonly onRetryPlaystyle?: HoopLegacyViewAction;
  readonly onSelectHistorySeason?: (seasonKey: string | null) => void;
  readonly onStartAudition?: HoopLegacyViewAction;
  readonly onReviewAudition?: (decision: HoopLegacyAuditionVerdict) => void;
  readonly onOpenSeasonBox?: (fixtureId: string) => void;
  readonly onCloseSeasonBox?: HoopLegacyViewAction;
}

export type HoopLegacyWinner = 'home' | 'away' | 'tie';

export function hoopLegacyWinner(score: HoopLegacyScoreView): HoopLegacyWinner {
  if (score.home > score.away) return 'home';
  if (score.away > score.home) return 'away';
  return 'tie';
}

export function hoopLegacyFinalLabel(score: HoopLegacyScoreView): string {
  const overtime = score.overtimePeriods ?? 0;
  if (overtime <= 0) return 'Final';
  return overtime === 1 ? 'Final / OT' : `Final / ${String(overtime)}OT`;
}

export const RATING_LABELS: Readonly<Record<HoopLegacyRiseRatingKeyFacts, string>> = {
  insideScoring: 'Inside scoring',
  closeShot: 'Close shot',
  midrange: 'Midrange',
  threePoint: 'Three-point',
  freeThrow: 'Free throw',
  ballHandling: 'Ball handling',
  passing: 'Passing',
  offensiveIq: 'Offensive IQ',
  offensiveRebound: 'Offensive rebound',
  defensiveRebound: 'Defensive rebound',
  perimeterDefense: 'Perimeter defense',
  interiorDefense: 'Interior defense',
  steal: 'Steal',
  block: 'Block',
  defensiveIq: 'Defensive IQ',
  speed: 'Speed',
  strength: 'Strength',
  vertical: 'Vertical',
};

export const ROLE_LABELS: Readonly<Record<HoopLegacyCareerRole['assignment'], string>> = {
  starter: 'Starter',
  rotation: 'Rotation',
  bench: 'Bench',
  reserve: 'Reserve',
};

export const ARCHETYPE_LABELS: Readonly<Record<HoopLegacyArchetype, string>> = {
  primaryCreator: 'Primary creator',
  secondaryCreator: 'Secondary creator',
  floorSpacer: 'Floor spacer',
  rimRunner: 'Rim runner',
  postAnchor: 'Post anchor',
  glue: 'Glue',
};

export const RATING_GROUPS: readonly {
  readonly id: string;
  readonly label: string;
  readonly keys: readonly HoopLegacyRiseRatingKeyFacts[];
}[] = [
  {
    id: 'scoring',
    label: 'Scoring',
    keys: ['insideScoring', 'closeShot', 'midrange', 'threePoint', 'freeThrow'],
  },
  { id: 'playmaking', label: 'Playmaking', keys: ['ballHandling', 'passing', 'offensiveIq'] },
  {
    id: 'defense',
    label: 'Defense',
    keys: ['perimeterDefense', 'interiorDefense', 'steal', 'block', 'defensiveIq'],
  },
  {
    id: 'physical',
    label: 'Physical & glass',
    keys: ['speed', 'strength', 'vertical', 'offensiveRebound', 'defensiveRebound'],
  },
];

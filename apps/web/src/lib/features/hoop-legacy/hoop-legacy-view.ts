/**
 * Presentation contract for Hoop Legacy career presentation.
 *
 * The route composes this state from application commands and repository
 * reads. The view only renders it and raises intents back to the caller.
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
  Id,
  PlayerId,
} from '@hoop-rush/data-contracts';
import type { GamecastPlayer } from '#lib/gamecast/gamecast-types.js';
import type { HoopLegacyFixturePlayback } from './hoop-legacy-worker-protocol.js';
import type { HoopLegacySetupErrorView } from './hoop-legacy-setup-view.js';
import type { HoopLegacyUnsignedRecoveryView } from './hoop-legacy-unsigned-recovery-view.js';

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

export interface HoopLegacyCareerSummaryView {
  readonly displayName: string;
  readonly age: number;
  readonly overall: number;
  readonly positionLabel: string;
  readonly archetypeLabel: string;
  readonly team: HoopLegacyTeamView;
  readonly roleLabel: string;
  readonly minutesLabel: string;
  readonly placementLabel: string;
  readonly seasonLabel: string;
  readonly portrait: HoopLegacyPortraitView;
  readonly status?: 'active' | 'free-agent' | 'retired' | 'awaiting-signing';
  readonly statusLabel?: string;
  readonly statusDetail?: string | null;
  readonly retirementLabel?: string | null;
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

export interface HoopLegacyFixtureView {
  readonly id: string;
  /** Display-ready schedule context, for example "Game 1 of 82". */
  readonly label: string;
  readonly home: HoopLegacyTeamView;
  readonly away: HoopLegacyTeamView;
  /** Highest-overall opponent player when the live read supplies one. */
  readonly featuredOpponent?: HoopLegacyFeaturedOpponentView | null;
}

export interface HoopLegacyScoreView {
  readonly home: number;
  readonly away: number;
  readonly overtimePeriods?: number;
}

export interface HoopLegacyUniverseView {
  readonly id: string;
  readonly name: string;
  readonly leagueLabel: string;
  readonly seasonLabel: string;
  readonly teamCount: number;
  /** Display-ready local-save note; omit when the universe has not been saved. */
  readonly savedAtLabel?: string | null;
  readonly career?: HoopLegacyCareerSummaryView | null;
}

export interface HoopLegacySeasonGameMarkerView {
  readonly gameNumber: number;
  readonly played: boolean;
  readonly meaningful: boolean;
  readonly current: boolean;
}

export interface HoopLegacySeasonProgressView {
  readonly controlledGamesPlayed: number;
  readonly controlledGamesTotal: number;
  readonly leagueGamesPlayed: number;
  readonly leagueGamesTotal: number;
  readonly playoffGamesPlayed: number;
  readonly markers: readonly HoopLegacySeasonGameMarkerView[];
}

export interface HoopLegacyApproachOptionView {
  readonly id: HoopLegacyApproachChoice;
  readonly label: string;
  readonly description: string;
}

/** One offered skill, with the saved rating facts the player decides from. */
export interface HoopLegacyDevelopmentOptionView {
  readonly rating: HoopLegacyRiseRatingKeyFacts;
  readonly label: string;
  readonly current: number;
  readonly cap: number;
  readonly headroom: number;
  readonly points: number;
  /** Plain-language effect of this block, derived only from the saved offer. */
  readonly effectLabel: string;
}

/** The in-season skill session that rides this game's approach decision. */
export interface HoopLegacyDevelopmentView {
  readonly offerId: Id;
  readonly windowLabel: string;
  readonly headline: string;
  readonly detail: string;
  readonly roleContext: string;
  readonly options: readonly HoopLegacyDevelopmentOptionView[];
  readonly selectedRating: HoopLegacyRiseRatingKeyFacts | null;
  readonly skipped: boolean;
  readonly busy: boolean;
}

/** The committed skill block. Every number comes from the saved recap. */
export interface HoopLegacyDevelopmentRecapView {
  readonly skillLabel: string;
  readonly before: number;
  readonly after: number;
  readonly cap: number;
  readonly pointsLabel: string;
  readonly overallBefore: number;
  readonly overallAfter: number;
  readonly overallLabel: string;
  readonly unchangedOverall: boolean;
  readonly applied: boolean;
  readonly reasonLabel: string;
  readonly note: string;
}

/** One of the three staff replies the player can give at this pregame stop. */
export interface HoopLegacyPositionAssignmentOptionView {
  readonly response: HoopLegacyPositionResponse;
  readonly label: string;
  readonly summary: string;
  readonly tradeOff: string;
  readonly roleLabel: string;
  readonly minutesLabel: string;
  /** The effective spot for the window, or the preferred spot when kept. */
  readonly positionLabel: string;
}

/** The temporary assignment that rides the existing pregame decision. */
export interface HoopLegacyPositionAssignmentView {
  readonly status: 'none' | 'pending' | 'resolved' | 'expired';
  readonly headline: string;
  readonly needLabel: string;
  readonly reasonLabel: string;
  readonly preferredPositionLabel: string;
  readonly assignedPositionLabel: string;
  readonly tradeOffLabel: string;
  readonly ahead: readonly HoopLegacyOpportunityCompetitorView[];
  readonly options: readonly HoopLegacyPositionAssignmentOptionView[];
  readonly selectedResponse: HoopLegacyPositionResponse | null;
  /** The coach's saved answer; present once a reply has been committed. */
  readonly coachResponseLabel: string | null;
  readonly windowLabel: string;
  readonly savedNote: string;
  readonly canRespond: boolean;
  readonly busy: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

export interface HoopLegacyDecisionView {
  readonly decisionId: Id;
  readonly phaseLabel: string;
  readonly headline: string;
  readonly description: string;
  readonly fixture: HoopLegacyFixtureView;
  readonly opponent: HoopLegacyTeamView;
  readonly sideLabel: string;
  readonly roleLabel: string;
  readonly minutesLabel: string;
  readonly options: readonly HoopLegacyApproachOptionView[];
  readonly selectedApproach: HoopLegacyApproachChoice | null;
  /** Null outside an in-season development window; never an extra decision stop. */
  readonly development?: HoopLegacyDevelopmentView | null;
  /** Null when the staff has no temporary assignment to discuss at this stop. */
  readonly positionAssignment?: HoopLegacyPositionAssignmentView | null;
  readonly canSubmit: boolean;
  readonly canWatch: boolean;
  readonly busy: boolean;
  readonly health?: HoopLegacyHealthView | null;
}

export interface HoopLegacyChoiceResultView {
  readonly fixture: HoopLegacyFixtureView;
  readonly score: HoopLegacyScoreView;
  readonly finalLabel: string;
  readonly appliedLabel: string | null;
  readonly outcomeLabel: string;
  readonly won: boolean | null;
  readonly userSide: 'home' | 'away' | null;
  readonly outcome?: 'played' | 'forfeit';
  readonly injuryLabel?: string | null;
  /**
   * Fixture id of the saved regular-season box for this result, when one can
   * be opened from the Season destination. Null for forfeits and playoffs,
   * which have no Season box to link to.
   */
  readonly savedBoxFixtureId?: string | null;
  /**
   * The opponent the applied approach actually matched the athlete up with,
   * when the engine recorded one. Null when no assignment was applied.
   */
  readonly assignedOpponentPlayerId?: string | null;
}

export interface HoopLegacyStandingRowView {
  readonly team: HoopLegacyTeamView;
  readonly wins: number;
  readonly losses: number;
  readonly seedLabel: string;
  readonly qualified: boolean;
  readonly pointDifferentialLabel: string;
  readonly isUserTeam: boolean;
}

export interface HoopLegacyStandingsView {
  readonly east: readonly HoopLegacyStandingRowView[];
  readonly west: readonly HoopLegacyStandingRowView[];
  readonly userTeamId: string | null;
}

export interface HoopLegacyAwardView {
  readonly id: string;
  readonly label: string;
  readonly playerId: PlayerId;
  readonly playerName: string;
  readonly team: HoopLegacyTeamView;
  readonly summary: string;
  readonly isUser: boolean;
  readonly playerExternalId?: string;
  readonly portrait: HoopLegacyPortraitView | null;
}

export interface HoopLegacyLeaderRowView {
  readonly playerId: PlayerId;
  readonly playerExternalId: string | undefined;
  readonly playerName: string;
  readonly team: HoopLegacyTeamView;
  readonly valueLabel: string;
  readonly isUser: boolean;
}

export interface HoopLegacyLeaderGroupView {
  readonly id: string;
  readonly label: string;
  readonly rows: readonly HoopLegacyLeaderRowView[];
}

export interface HoopLegacySplitStatsView {
  readonly gamesPlayed: string;
  readonly minutesPerGame: string;
  readonly pointsPerGame: string;
  readonly reboundsPerGame: string;
  readonly assistsPerGame: string;
  readonly stealsPerGame: string;
  readonly blocksPerGame: string;
  readonly fieldGoalPct: string;
  readonly threePointPct: string;
  readonly freeThrowPct: string;
}

export interface HoopLegacySeasonStatLineView {
  /** Games played in the regular season. */
  readonly gamesPlayed: string;
  readonly minutesPerGame: string;
  readonly pointsPerGame: string;
  readonly reboundsPerGame: string;
  readonly assistsPerGame: string;
  readonly stealsPerGame: string;
  readonly blocksPerGame: string;
  /** Postseason per-game averages; hidden until the athlete plays a playoff game. */
  readonly playoffGamesPlayed: string;
  readonly playoffMinutesPerGame: string;
  readonly playoffPointsPerGame: string;
  readonly playoffReboundsPerGame: string;
  readonly playoffAssistsPerGame: string;
  readonly playoffStealsPerGame: string;
  readonly playoffBlocksPerGame: string;
  readonly hasPlayoffs: boolean;
}

export interface HoopLegacyPlayerRecapView {
  readonly displayName: string;
  readonly team: HoopLegacyTeamView;
  readonly roleLabel: string;
  readonly portrait: HoopLegacyPortraitView;
  readonly regularSeason: HoopLegacySplitStatsView;
  readonly playoffs: HoopLegacySplitStatsView;
  readonly careerTotalsLabel: string;
}

export interface HoopLegacyTeamRecordView {
  readonly team: HoopLegacyTeamView;
  readonly recordLabel: string;
  readonly seedLabel: string;
  readonly playoffRecordLabel: string;
  readonly outcomeLabel: string;
  readonly outcomeTone: 'champion' | 'finals' | 'playoffs' | 'missed';
}

export interface HoopLegacySeasonSummaryView {
  readonly headline: string;
  readonly description: string;
  readonly completedLabel: string;
  readonly champion: HoopLegacyTeamView;
  readonly runnerUp: HoopLegacyTeamView;
  readonly championIsUser: boolean;
  readonly teamRecord: HoopLegacyTeamRecordView | null;
  readonly playerRecap: HoopLegacyPlayerRecapView | null;
  readonly awards: readonly HoopLegacyAwardView[];
  readonly leaders: readonly HoopLegacyLeaderGroupView[];
  readonly standings: HoopLegacyStandingsView;
}

export interface HoopLegacyNewsItemView {
  readonly id: string;
  readonly tone: 'info' | 'accent' | 'positive';
  readonly title: string;
  readonly body: string;
}

export interface HoopLegacyDevelopmentFocusOptionView {
  readonly id: HoopLegacyDevelopmentFocus;
  readonly label: string;
  readonly description: string;
}

export interface HoopLegacyOffseasonTrainingView {
  readonly focusOptions: readonly HoopLegacyDevelopmentFocusOptionView[];
  readonly selectedFocus: HoopLegacyDevelopmentFocus | null;
  readonly bankedPoints: number;
  readonly maxUpgradePoints: number;
  readonly upgradeFocus: HoopLegacyDevelopmentFocus | null;
  readonly upgradePoints: number;
  readonly upgradeNote: string;
}

export interface HoopLegacyOffseasonContractView {
  readonly team: HoopLegacyTeamView;
  readonly yearsRemaining: number;
  readonly selected: HoopLegacyCareerContractChoice;
}

export interface HoopLegacyOffseasonPlanSkillView {
  readonly rating: HoopLegacyRiseRatingKeyFacts;
  readonly label: string;
  readonly current: number;
  readonly cap: number;
  readonly headroom: number;
}

export interface HoopLegacyOffseasonPlanOptionView {
  readonly planId: HoopLegacyOffseasonPlanId;
  readonly label: string;
  readonly summary: string;
  readonly targetedSkills: readonly HoopLegacyOffseasonPlanSkillView[];
  readonly roleRationale: string;
  readonly tradeoff: string;
  readonly recoveryDays: number;
  readonly projectedGrowth: number;
  readonly recommended: boolean;
  readonly selected: boolean;
}

export interface HoopLegacyOffseasonCustomSkillView {
  readonly rating: HoopLegacyRiseRatingKeyFacts;
  readonly label: string;
  readonly current: number | null;
  readonly cap: number | null;
  readonly headroom: number | null;
  readonly selected: boolean;
}

export interface HoopLegacyOffseasonPlansView {
  readonly seasonLabel: string;
  readonly reviewLabel: string;
  readonly reviewNote: string;
  readonly contextLabel: string;
  readonly health: HoopLegacyHealthView;
  readonly bankedPoints: number;
  readonly options: readonly HoopLegacyOffseasonPlanOptionView[];
  readonly customSkills: readonly HoopLegacyOffseasonCustomSkillView[];
  readonly selectedPlanId: HoopLegacyOffseasonPlanId | null;
  readonly customFocus: readonly HoopLegacyRiseRatingKeyFacts[];
  readonly customNote: string;
  readonly confirmNote: string;
}

export interface HoopLegacyTrainingCampSkillView {
  readonly label: string;
  readonly before: number;
  readonly after: number;
  readonly cap: number;
  readonly headroomBefore: number;
  readonly improved: boolean;
}

export interface HoopLegacyTrainingCampChangeView {
  readonly label: string;
  readonly before: number;
  readonly after: number;
}

export interface HoopLegacyTrainingCampView {
  readonly seasonLabel: string;
  readonly planLabel: string;
  readonly headline: string;
  readonly description: string;
  readonly skills: readonly HoopLegacyTrainingCampSkillView[];
  readonly ratingChanges: readonly HoopLegacyTrainingCampChangeView[];
  readonly overallBefore: number;
  readonly overallAfter: number;
  readonly ageBefore: number;
  readonly ageAfter: number;
  readonly pointsEarned: number;
  readonly pointsSpent: number;
  readonly pointsRemaining: number;
  readonly healthBefore: HoopLegacyHealthView;
  readonly healthAfter: HoopLegacyHealthView;
  readonly recoveryLabel: string;
  readonly roleBeforeLabel: string;
  readonly roleAfterLabel: string;
  readonly depthLabel: string;
  readonly rationale: string;
  readonly tradeoff: string;
}

export interface HoopLegacyOffseasonView {
  readonly seasonLabel: string;
  readonly status: 'active' | 'free-agent' | 'retired';
  readonly statusLabel: string;
  readonly statusDetail: string;
  readonly headline: string;
  readonly description: string;
  readonly training: HoopLegacyOffseasonTrainingView | null;
  readonly plans: HoopLegacyOffseasonPlansView | null;
  readonly contract: HoopLegacyOffseasonContractView | null;
  readonly canRetire: boolean;
  readonly retirementRequested: boolean;
  readonly retirementNote: string | null;
  readonly actionLabel: string;
  readonly actionNote: string;
  readonly canAdvance: boolean;
  readonly busy: boolean;
  readonly busyLabel: string;
  readonly error: HoopLegacySetupErrorView | null;
}

/** One attribute a saved breaker could raise; only caps below 99 are offered. */
export interface HoopLegacyCapBreakerAttributeView {
  readonly rating: HoopLegacyRiseRatingKeyFacts;
  readonly label: string;
  readonly current: number;
  readonly cap: number;
}

export interface HoopLegacyCapBreakerGrantView {
  readonly grantId: string;
  readonly label: string;
  readonly sourceLabel: string;
  readonly spentLabel: string | null;
}

export interface HoopLegacyCapBreakersView {
  readonly seasonLabel: string;
  readonly headline: string;
  readonly description: string;
  /** The real qualification label when a completed season earned a breaker. */
  readonly earnedLabel: string | null;
  readonly grants: readonly HoopLegacyCapBreakerGrantView[];
  readonly selectedGrantId: string | null;
  readonly attributes: readonly HoopLegacyCapBreakerAttributeView[];
  readonly selectedRating: HoopLegacyRiseRatingKeyFacts | null;
  readonly result: string | null;
  readonly canClaim: boolean;
  readonly canSpend: boolean;
  readonly busy: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

export interface HoopLegacyFreeAgentOfferView {
  readonly offerId: string;
  readonly team: HoopLegacyTeamView;
  readonly salaryLabel: string;
  readonly yearsLabel: string;
  readonly roleLabel: string;
  readonly minutesLabel: string;
  /** Present only on an offer that actually carries the rare contract perk. */
  readonly perkLabel: string | null;
  readonly selected: boolean;
}

export interface HoopLegacyFreeAgencyView {
  readonly seasonLabel: string;
  readonly displayName: string;
  readonly age: number;
  readonly overall: number;
  readonly positionLabel: string;
  readonly portrait: HoopLegacyPortraitView;
  readonly headline: string;
  readonly description: string;
  readonly offers: readonly HoopLegacyFreeAgentOfferView[];
  readonly selectedOfferId: string | null;
  readonly canSign: boolean;
  readonly busy: boolean;
  readonly busyLabel: string;
  readonly error: HoopLegacySetupErrorView | null;
}

export interface HoopLegacyCareerHistorySeasonView {
  readonly seasonKey: string;
  readonly seasonLabel: string;
  readonly team: HoopLegacyTeamView;
  readonly age: number;
  readonly overall: number;
  readonly regularSeason: HoopLegacySplitStatsView;
  readonly playoffs: HoopLegacySplitStatsView | null;
  readonly champion: HoopLegacyTeamView;
  readonly isChampion: boolean;
  readonly completedLabel: string;
}

export interface HoopLegacyLeagueChampionView {
  readonly seasonKey: string;
  readonly champion: HoopLegacyTeamView;
  readonly runnerUp: HoopLegacyTeamView;
  readonly completedLabel: string;
}

export interface HoopLegacyHistoryGameView {
  readonly id: string;
  readonly label: string;
  readonly home: HoopLegacyTeamView;
  readonly away: HoopLegacyTeamView;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly won: boolean | null;
  readonly isForfeit: boolean;
  readonly forfeitLabel: string | null;
}

export interface HoopLegacyHistorySeasonDetailView {
  readonly seasonKey: string;
  readonly headline: string;
  readonly description: string;
  readonly champion: HoopLegacyTeamView;
  readonly runnerUp: HoopLegacyTeamView;
  readonly completedLabel: string;
  readonly games: readonly HoopLegacyHistoryGameView[];
}

export interface HoopLegacyCareerHistoryView {
  readonly headline: string;
  readonly description: string;
  readonly careerTotalsLabel: string;
  readonly seasons: readonly HoopLegacyCareerHistorySeasonView[];
  readonly champions: readonly HoopLegacyLeagueChampionView[];
  readonly selectedSeasonKey: string | null;
  readonly selectedSeason: HoopLegacyHistorySeasonDetailView | null;
  readonly busy: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

export interface HoopLegacySeasonView {
  readonly stage: 'regular-season' | 'postseason' | 'complete';
  readonly stageLabel: string;
  readonly statusLabel: string;
  readonly headline: string;
  readonly description: string;
  readonly progress: HoopLegacySeasonProgressView;
  /** The controlled athlete's committed current-season stat line. */
  readonly statLine: HoopLegacySeasonStatLineView | null;
  readonly nextFixture: HoopLegacyFixtureView | null;
  readonly decision: HoopLegacyDecisionView | null;
  /** Latest committed in-season skill change, including an unchanged OVR. */
  readonly developmentRecap?: HoopLegacyDevelopmentRecapView | null;
  readonly lastResult: HoopLegacyChoiceResultView | null;
  readonly summary: HoopLegacySeasonSummaryView | null;
  readonly news: readonly HoopLegacyNewsItemView[];
  readonly busy: boolean;
  readonly busyLabel: string;
  readonly paused: boolean;
  readonly pauseRequested: boolean;
  readonly canSimulateCareer: boolean;
  readonly canNextGame: boolean;
  readonly canPause: boolean;
  readonly error: HoopLegacySetupErrorView | null;
  readonly health?: HoopLegacyHealthView | null;
  readonly simulateLabel?: string;
  readonly leagueOnly?: boolean;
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

export interface HoopLegacyPlayerRatingView {
  readonly label: string;
  readonly value: number;
  /** Null when the save has no individual caps for this athlete. */
  readonly cap: number | null;
  readonly note: string | null;
}

/**
 * One independent playstyle dial (0–100): how often the athlete chooses an
 * action, never how well. `statusLabel` names the comparison the player needs
 * (derived at creation, saved value mid-career); `canClear` offers returning
 * to that comparison instead of keeping a custom value.
 */
export interface HoopLegacyPlaystyleControlView {
  readonly key: HoopLegacyPlaystyleTendencyKey;
  readonly label: string;
  /** The real simulator effect of this dial, in plain basketball language. */
  readonly summary: string;
  readonly value: number;
  readonly statusLabel: string | null;
  readonly canClear: boolean;
  readonly clearLabel: string | null;
}

/** The live play-style panel on the Player destination. */
export interface HoopLegacyPlaystyleView {
  readonly headline: string;
  readonly description: string;
  readonly archetypeLabel: string | null;
  readonly overall: number | null;
  readonly controls: readonly HoopLegacyPlaystyleControlView[];
  readonly eligible: boolean;
  readonly ineligibleReason: string | null;
  readonly canSave: boolean;
  readonly busy: boolean;
  readonly result: string | null;
  readonly error: HoopLegacySetupErrorView | null;
}

export interface HoopLegacyPlayerRatingGroupView {
  readonly id: string;
  readonly label: string;
  readonly ratings: readonly HoopLegacyPlayerRatingView[];
}

export interface HoopLegacyPlayerHistorySeasonView {
  readonly seasonLabel: string;
  readonly teamLabel: string;
  readonly overall: number;
  readonly gamesPlayed: string;
  readonly pointsPerGame: string;
}

export interface HoopLegacyPlayerDestinationView {
  readonly displayName: string;
  readonly overall: number;
  readonly potentialLabel: string | null;
  readonly positionLabel: string;
  readonly age: number;
  readonly portrait: HoopLegacyPortraitView;
  readonly team: HoopLegacyTeamView;
  readonly bankedPoints: number | null;
  readonly planLabel: string | null;
  readonly planNote: string;
  readonly buildNote: string | null;
  readonly ratingGroups: readonly HoopLegacyPlayerRatingGroupView[];
  /** The same saved recap the career hub shows, beside the live ratings. */
  readonly developmentRecap?: HoopLegacyDevelopmentRecapView | null;
  readonly capsNote: string;
  /** Null when the save offers no breaker and holds no grant. */
  readonly capBreakers: HoopLegacyCapBreakersView | null;
  /** The athlete's live play style; null before a style snapshot loads. */
  readonly playstyle?: HoopLegacyPlaystyleView | null;
  readonly history: readonly HoopLegacyPlayerHistorySeasonView[];
  readonly historyNote: string;
}

export interface HoopLegacySeasonCalendarEntryView {
  readonly id: string;
  readonly label: string;
  readonly fixture: HoopLegacyFixtureView;
  readonly status: 'played' | 'next' | 'upcoming';
  readonly dayLabel: string | null;
}

export interface HoopLegacySeasonResultView {
  readonly id: string;
  readonly label: string;
  readonly fixture: HoopLegacyFixtureView;
  readonly score: HoopLegacyScoreView;
  readonly finalLabel: string;
  readonly won: boolean | null;
  readonly outcomeLabel: string;
  readonly canOpenBox: boolean;
}

export interface HoopLegacySeasonBoxPlayerView {
  readonly playerId: string;
  readonly displayName: string;
  readonly starter: boolean;
  readonly minutesLabel: string;
  readonly points: number;
  readonly rebounds: number;
  readonly assists: number;
  readonly steals: number;
  readonly blocks: number;
  readonly fieldGoalsLabel: string;
  readonly threesLabel: string;
  readonly freeThrowsLabel: string;
  readonly isControlled: boolean;
}

/** A saved box opened on demand from the Season calendar. No tape is stored. */
export interface HoopLegacySeasonBoxView {
  readonly fixture: HoopLegacyFixtureView;
  readonly label: string;
  readonly finalLabel: string;
  readonly score: HoopLegacyScoreView;
  readonly homeTeam: HoopLegacyTeamView;
  readonly awayTeam: HoopLegacyTeamView;
  readonly homePlayers: readonly HoopLegacySeasonBoxPlayerView[];
  readonly awayPlayers: readonly HoopLegacySeasonBoxPlayerView[];
  readonly note: string;
}

export interface HoopLegacySeasonDestinationView {
  readonly seasonLabel: string;
  readonly calendar: readonly HoopLegacySeasonCalendarEntryView[];
  readonly calendarNote: string;
  readonly standings: HoopLegacyStandingsView;
  readonly standingsNote: string;
  readonly standingsLabel: 'Live' | 'Final';
  readonly results: readonly HoopLegacySeasonResultView[];
  readonly resultsNote: string;
  readonly statLine: HoopLegacySeasonStatLineView | null;
  readonly box: HoopLegacySeasonBoxView | null;
  readonly final: boolean;
  readonly loading: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

/** One Game 1–7 slot in a saved series. Empty slots are labelled, never scored. */
export interface HoopLegacyPlayoffSeriesGameView {
  readonly id: string;
  readonly label: string;
  readonly home: HoopLegacyTeamView;
  readonly away: HoopLegacyTeamView;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly overtimePeriods: number;
  readonly finalLabel: string;
  /** Win/loss for the controlled team; null when neither side is theirs. */
  readonly won: boolean | null;
  readonly status: 'played' | 'next' | 'if-needed' | 'upcoming';
}

export interface HoopLegacyPlayoffMatchupView {
  readonly round: number;
  readonly roundLabel: string;
  readonly seriesSlot: number;
  readonly home: HoopLegacyTeamView;
  readonly away: HoopLegacyTeamView;
  readonly homeWins: number;
  readonly awayWins: number;
  readonly seriesScoreLabel: string;
  readonly nextGameLabel: string;
  readonly nextGameOrdinal: number | null;
  readonly games: readonly HoopLegacyPlayoffSeriesGameView[];
  readonly note: string;
}

export interface HoopLegacyPlayoffBracketSeriesView {
  readonly id: string;
  readonly label: string;
  readonly high: HoopLegacyTeamView;
  readonly low: HoopLegacyTeamView;
  readonly highWins: number;
  readonly lowWins: number;
  readonly scoreLabel: string;
  readonly status: 'active' | 'complete';
  readonly isUserSeries: boolean;
}

export interface HoopLegacyPlayoffBracketRoundView {
  readonly label: string;
  readonly series: readonly HoopLegacyPlayoffBracketSeriesView[];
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

/** One established player ahead of the rookie in the live depth chart. */
export interface HoopLegacyOpportunityCompetitorView {
  readonly playerId: string;
  readonly displayName: string;
  readonly overall: number;
  readonly minutesLabel: string;
  readonly available: boolean;
}

/** The saved draft outlook, rendered as an estimate and never as a promise. */
export interface HoopLegacyOpportunityOutlookView {
  readonly minutesEstimateLabel: string;
  readonly contractLabel: string;
  readonly openingLabel: string;
  readonly openingDetail: string;
  readonly evaluation: readonly { readonly label: string }[];
  readonly earnMore: string;
  readonly ahead: readonly HoopLegacyOpportunityCompetitorView[];
}

export interface HoopLegacyAuditionDecisionView {
  readonly decision: HoopLegacyAuditionVerdict;
  readonly label: string;
  readonly note: string;
}

/** The Home-slice rotation trial, built from the saved audition and its evidence. */
export interface HoopLegacyAuditionView {
  readonly status: 'none' | 'active' | 'ready' | 'completed' | 'expired';
  readonly headline: string;
  readonly detail: string;
  readonly outlook: HoopLegacyOpportunityOutlookView;
  /** Actual minutes from committed boxes; null until the trial has produced a line. */
  readonly actualMinutesLabel: string | null;
  readonly competitors: readonly HoopLegacyOpportunityCompetitorView[];
  readonly gamesObserved: number;
  readonly reviewWindowLabel: string;
  readonly evidenceLabel: string | null;
  readonly performanceLabel: string | null;
  readonly allowedDecisions: readonly HoopLegacyAuditionDecisionView[];
  readonly outcomeLabel: string | null;
  readonly savedNote: string;
  readonly canStart: boolean;
  readonly canReview: boolean;
  readonly busy: boolean;
  readonly error: HoopLegacySetupErrorView | null;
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

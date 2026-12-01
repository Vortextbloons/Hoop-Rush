/**
 * Presentation contract for Hoop Legacy career presentation.
 *
 * The route composes this state from application commands and repository
 * reads. The view only renders it and raises intents back to the caller.
 */
import type {
  HoopLegacyApproachChoice,
  HoopLegacyCareerContractChoice,
  HoopLegacyDevelopmentFocus,
  HoopRushManifest,
  Id,
  PlayerId,
} from '@hoop-rush/data-contracts';
import type { GamecastPlayer } from '#lib/gamecast/gamecast-types.js';
import type { HoopLegacyFixturePlayback } from './hoop-legacy-worker-protocol.js';
import type { HoopLegacySetupErrorView } from './hoop-legacy-setup-view.js';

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

export interface HoopLegacyFixtureView {
  readonly id: string;
  /** Display-ready schedule context, for example "Game 1 of 82". */
  readonly label: string;
  readonly home: HoopLegacyTeamView;
  readonly away: HoopLegacyTeamView;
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
  /** Postseason per-game averages; hidden until the athlete plays a playoff game. */
  readonly playoffGamesPlayed: string;
  readonly playoffMinutesPerGame: string;
  readonly playoffPointsPerGame: string;
  readonly playoffReboundsPerGame: string;
  readonly playoffAssistsPerGame: string;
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

export interface HoopLegacyOffseasonView {
  readonly seasonLabel: string;
  readonly status: 'active' | 'free-agent' | 'retired';
  readonly statusLabel: string;
  readonly statusDetail: string;
  readonly headline: string;
  readonly description: string;
  readonly training: HoopLegacyOffseasonTrainingView | null;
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

export interface HoopLegacyFreeAgentOfferView {
  readonly offerId: string;
  readonly team: HoopLegacyTeamView;
  readonly salaryLabel: string;
  readonly yearsLabel: string;
  readonly roleLabel: string;
  readonly minutesLabel: string;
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

export interface HoopLegacyCareerState {
  readonly phase: 'career';
  readonly universe: HoopLegacyUniverseView;
  readonly season: HoopLegacySeasonView;
  readonly offseason?: HoopLegacyOffseasonView | null;
  /** Present while the controlled athlete must accept a veteran offer. */
  readonly freeAgency?: HoopLegacyFreeAgencyView | null;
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
  readonly gamecastPlayers: Readonly<Record<string, GamecastPlayer>>;
  readonly onSimulateCareer: HoopLegacyViewAction;
  readonly onNextGame: HoopLegacyViewAction;
  readonly onPause: HoopLegacyViewAction;
  readonly onSelectApproach: (approach: HoopLegacyApproachChoice) => void;
  readonly onSimulateDecision: HoopLegacyViewAction;
  readonly onWatchDecision: HoopLegacyViewAction;
  readonly onDismissPlayback: HoopLegacyViewAction;
  readonly onAbandonRun?: HoopLegacyViewAction;
  readonly onReloadUniverse: HoopLegacyViewAction;
  readonly onRetry: HoopLegacyViewAction;
  readonly onAdvanceOffseason?: HoopLegacyViewAction;
  readonly onSelectDevelopmentFocus?: (focus: HoopLegacyDevelopmentFocus | null) => void;
  readonly onSelectUpgradeFocus?: (focus: HoopLegacyDevelopmentFocus | null) => void;
  readonly onChangeUpgradePoints?: (points: number) => void;
  readonly onSelectContractChoice?: (choice: HoopLegacyCareerContractChoice) => void;
  readonly onToggleRetirement?: (retire: boolean) => void;
  readonly onSelectFreeAgentOffer?: (offerId: string) => void;
  readonly onSignFreeAgent?: HoopLegacyViewAction;
  readonly onSelectHistorySeason?: (seasonKey: string | null) => void;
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

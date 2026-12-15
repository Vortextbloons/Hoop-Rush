import {
  HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES,
  advanceHoopLegacyOffseason,
  advanceHoopLegacyPlayoffs,
  advanceHoopLegacySeason,
  attemptHoopLegacyUnsignedRecovery,
  buildHoopLegacyPlayoffFixtureRequest,
  buildHoopLegacySeasonFixtureRequest,
  claimHoopLegacyEarnedCapBreaker,
  createHoopLegacyUniverse,
  declineHoopLegacyUndraftedProspect,
  hoopLegacyLeagueFieldOf,
  hoopLegacyNextFixture,
  hoopLegacyRegularHealthAtCursor,
  openHoopLegacyCareer,
  openHoopLegacyCareerRecap,
  openHoopLegacyCapBreakers,
  openHoopLegacyLeagueHistory,
  openHoopLegacyOffseasonPlans,
  openHoopLegacyPlaystyle,
  openHoopLegacyPositionAssignment,
  openHoopLegacyPostseason,
  openHoopLegacyRookieOpportunity,
  openHoopLegacySeason,
  openHoopLegacySeasonHistory,
  openHoopLegacySeasonStatLine,
  openHoopLegacySeasonSummary,
  openHoopLegacyUniverse,
  openHoopLegacyUnsignedRecovery,
  respondHoopLegacyPositionAssignment,
  reviewHoopLegacyRotationAudition,
  signHoopLegacyFreeAgent,
  signHoopLegacyUndraftedProspect,
  spendHoopLegacyCapBreaker,
  startHoopLegacyCareer,
  startHoopLegacyRotationAudition,
  submitHoopLegacyPregameChoice,
  updateHoopLegacyPlaystyle,
  type HoopLegacyCapBreakerSnapshot,
  type HoopLegacyCareerRecap,
  type HoopLegacyCareerSnapshot,
  type HoopLegacyLeagueHistory,
  type HoopLegacyPositionAssignmentSnapshot,
  type HoopLegacyRookieOpportunitySnapshot,
  type HoopLegacyOffseasonPlansSnapshot,
  type HoopLegacyPlaystyleSnapshot,
  type HoopLegacyPostseasonSnapshot,
  type HoopLegacySeasonDependencies,
  type HoopLegacySeasonHistory,
  type HoopLegacySeasonRepositoryPort,
  type HoopLegacySeasonSnapshot,
  type HoopLegacyUnsignedRecoverySnapshot,
  type HoopLegacyUniverseSnapshot,
  type SignHoopLegacyUndraftedProspectInput,
} from '@hoop-rush/application/hoop-legacy';
import {
  HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES,
  HOOP_LEGACY_RISE_BACKGROUND_RULES,
  HOOP_LEGACY_RISE_BACKGROUNDS,
  HOOP_LEGACY_RISE_PROFILE_RULES,
  generateHoopLegacyDraftClass,
  getHoopLegacyOriginStory,
  hoopLegacyProspectPlayerId,
  hoopLegacyStandings,
  previewHoopLegacyBuild,
  resolveHoopLegacySetup,
  type HoopLegacyAgentPriority,
  type HoopLegacyInterviewRole,
  type HoopLegacyProspect,
  type HoopLegacyShowcaseChoice,
  type HoopLegacyWorkoutFocus,
} from '@hoop-rush/engine';
import {
  HOOP_LEGACY_DRAFT_CLASS_SIZE,
  HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  POSITIONS,
  portraitIdSchema,
  type CommandId,
  type EraSimulationProfile,
  type FullCourtHealthProfileSet,
  type HoopLegacyAppliedApproach,
  type HoopLegacyApproachChoice,
  type HoopLegacyCareerContractChoice,
  type HoopLegacyCareerSetupSelection,
  type HoopLegacyDevelopmentFocus,
  type HoopLegacyFreeAgentOffer,
  type HoopLegacyGameFacts,
  type HoopLegacyOffseasonPlanId,
  type HoopLegacyOriginStoryId,
  type HoopLegacyPlayerSeasonSummary,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyPlaystyleTendencyKey,
  type HoopLegacyPositionResponse,
  type HoopLegacyPreDraftChoices,
  type HoopLegacyPregameChoiceReceipt,
  type HoopLegacyPregameDecision,
  type HoopLegacyRiseRatingKeyFacts,
  type HoopLegacySeasonSummary,
  type HoopLegacyTrainingCampOutcome,
  type HoopLegacyUndraftedContractKind,
  type HoopLegacyUniverse,
  type HoopRushManifest,
  type ModernRoster,
  type PortraitLibrary,
  type Seed,
} from '@hoop-rush/data-contracts';
import { SaveLoadError } from '@hoop-rush/persistence';
import type { GamecastPlayer } from '#lib/gamecast/gamecast-types.js';
import { arenaDraftPick } from '#lib/arena-sound.js';
import { errorMessageOf } from '#lib/errors.js';
import { newSeasonId, seasonRootSeed } from '#lib/ids.js';
import { getPersistence } from '#lib/persistence.js';
import {
  HOOP_LEGACY_ERA_IDS,
  loadHoopLegacyHealthProfiles,
  loadHoopLegacyManifest,
  loadHoopLegacyPortraitLibrary,
  loadHoopLegacySimulationProfile,
  loadHoopLegacyStartingRoster,
} from './hoop-legacy-assets.js';
import {
  hoopLegacyCareerHistoryViewOf,
  hoopLegacyOffseasonViewOf,
} from './hoop-legacy-career-history.js';
import {
  hoopLegacyPlayerDestinationViewOf,
  hoopLegacyPlayoffDestinationViewOf,
  hoopLegacyRatingLabelOf,
  hoopLegacySeasonDestinationViewOf,
} from './hoop-legacy-career-destinations.js';
import { hoopLegacyFreeAgencyViewOf } from './hoop-legacy-free-agency-view.js';
import { hoopLegacyUnsignedRecoveryViewOf } from './hoop-legacy-unsigned-recovery-view.js';
import {
  hoopLegacyControlledPlayerStateOf,
  hoopLegacyPlayerStateOf,
} from './hoop-legacy-career-model.js';
import {
  hoopLegacyOffseasonPlansViewOf,
  hoopLegacyTrainingCampViewOf,
} from './hoop-legacy-offseason-view.js';
import {
  hoopLegacyBuilderInput,
  hoopLegacyBuilderViewOf,
  hoopLegacyCareerEntryBuilderDraft,
  hoopLegacyInitialBuilderDraft,
  hoopLegacyRatingPricingOf,
  hoopLegacyRiseRebase,
  type HoopLegacyBuilderDraft,
} from './hoop-legacy-builder-presenter.js';
import type {
  HoopLegacyBuilderStageId,
  HoopLegacyBuilderViewProps,
  HoopLegacyIdentityPatch,
  HoopLegacyMeasurementEdit,
  HoopLegacyRatingEdit,
  HoopLegacyRatingKey,
  HoopLegacyRatingNotice,
} from './hoop-legacy-builder-view.js';
import type { HoopLegacyDraftViewProps } from './hoop-legacy-draft-view.js';
import {
  hoopLegacyAuditionViewOf,
  hoopLegacyCareerModeViews,
  hoopLegacyDraftViewOf,
  hoopLegacyEraOptionsOf,
  hoopLegacyOriginStoryViews,
  hoopLegacyPortraitViewOf,
  hoopLegacyTeamViewOf,
  hoopLegacyUniverseViewOf,
} from './hoop-legacy-presenter.js';
import {
  hoopLegacySeasonViewOf,
  type HoopLegacyChoiceOutcomeState,
  type HoopLegacySeasonViewInput,
} from './hoop-legacy-season-presenter.js';
import type {
  HoopLegacyEraOptionView,
  HoopLegacySetupErrorView,
  HoopLegacyUniverseSetupViewProps,
} from './hoop-legacy-setup-view.js';
import type {
  HoopLegacyCareerDestination,
  HoopLegacyCareerViewProps,
  HoopLegacyFixtureView,
  HoopLegacySeasonBoxFacts,
  HoopLegacySeasonView,
  HoopLegacySeasonResultFacts,
  HoopLegacySeasonStandingsFacts,
  HoopLegacyViewState,
} from './hoop-legacy-view.js';
import {
  hoopLegacyAppliedApproachForRequest,
  hoopLegacyGamecastPlayersOf,
  hoopLegacyPlayoffPlanOfDecision,
} from './hoop-legacy-watch.js';
import {
  createHoopLegacyWorkerRunner,
  type HoopLegacyWorkerRunner,
} from './hoop-legacy-worker-runner.js';
import type { HoopLegacyFixturePlayback } from './hoop-legacy-worker-protocol.js';

/** The foundation keeps one stable local universe until multiple universes arrive. */
export const HOOP_LEGACY_FOUNDATION_UNIVERSE_ID = 'hoop-legacy-foundation';

const HOOP_LEGACY_CAREER_MODES = hoopLegacyCareerModeViews();
const HOOP_LEGACY_ORIGIN_STORIES = hoopLegacyOriginStoryViews();

type HoopLegacyLocalRepository = HoopLegacySeasonRepositoryPort & {
  delete(universeId: string): Promise<void>;
};

type RetryKind =
  | 'load'
  | 'create'
  | 'career'
  | 'sign'
  | 'freeAgency'
  | 'season'
  | 'next'
  | 'decline'
  | 'unsignedRecovery'
  | 'decision'
  | 'watch'
  | 'auditionStart'
  | 'auditionReview'
  | 'position'
  | 'offseason'
  | 'capBreakers'
  | 'playstyle';

interface HoopLegacyUiError {
  readonly message: string;
  readonly recoverable: boolean;
}

type ChoiceMode = 'simulate' | 'watch';

/**
 * One committed result in the shape the season view renders. Regular-season
 * facts do not store the resolved approach, so a result rebuilt from a save
 * keeps its score and outcome and omits the approach line.
 */
function hoopLegacyChoiceOutcomeOfFacts(
  facts: HoopLegacyGameFacts | HoopLegacyPlayoffGameFacts,
  applied: HoopLegacyAppliedApproach | null,
): HoopLegacyChoiceOutcomeState {
  const result = {
    homeFranchiseId: facts.homeFranchiseId,
    awayFranchiseId: facts.awayFranchiseId,
    homePoints: facts.homePoints,
    awayPoints: facts.awayPoints,
    overtimePeriods: facts.overtimePeriods,
    applied,
    outcome: facts.outcome,
    forfeitFranchiseIds: facts.forfeitFranchiseIds,
    injuries: facts.injuries.map((injury) => ({
      playerId: injury.playerId,
      gamesMissed: injury.gamesMissed,
    })),
  };
  if ('gameId' in facts) {
    return {
      ...result,
      phase: 'postseason',
      fixtureId: facts.gameId,
      scheduleOrder: null,
      round: facts.round,
      seriesSlot: facts.seriesSlot,
      gameOrdinal: facts.gameOrdinal,
    };
  }
  return {
    ...result,
    phase: 'regular-season',
    fixtureId: facts.fixtureId,
    scheduleOrder: facts.scheduleOrder,
    round: null,
    seriesSlot: null,
    gameOrdinal: null,
  };
}

export interface HoopLegacyUniverseCreationRequest {
  readonly universeKind: 'standard' | 'custom';
  readonly seed: Seed;
  readonly roster: ModernRoster;
  readonly profile: EraSimulationProfile;
  readonly createdAtIso: string;
  readonly setup: HoopLegacyCareerSetupSelection;
}

/**
 * The library owns universe identity and its published label. A supplied
 * creator replaces the single-universe foundation write.
 */
export type HoopLegacyUniverseCreator = (
  input: HoopLegacyUniverseCreationRequest,
) => Promise<HoopLegacyUniverseSnapshot>;

export interface HoopLegacyControllerDependencies {
  readonly repository?: HoopLegacyLocalRepository;
  readonly universeId?: string;
  readonly createUniverse?: HoopLegacyUniverseCreator;
  readonly onUniverseAbandoned?: () => void | Promise<void>;
  readonly loadManifest?: () => Promise<HoopRushManifest>;
  readonly loadRoster?: (eraId: string) => Promise<ModernRoster>;
  readonly loadProfile?: (eraId: string) => Promise<EraSimulationProfile>;
  readonly loadPortraitLibrary?: () => Promise<PortraitLibrary | null>;
  readonly loadHealthProfiles?: () => Promise<FullCourtHealthProfileSet | null>;
  readonly createWorker?: () => HoopLegacyWorkerRunner;
  readonly createSeed?: () => Seed;
  readonly nowIso?: () => string;
  readonly commandIdFor?: (revision: number) => CommandId;
  readonly initialBuild?: HoopLegacyBuilderDraft;
}

interface WatchedFacts {
  readonly kind: 'regular' | 'playoff';
  readonly fixtureId: string;
  readonly facts: HoopLegacyGameFacts | HoopLegacyPlayoffGameFacts;
  readonly playback: HoopLegacyFixturePlayback;
  readonly applied: import('@hoop-rush/data-contracts').HoopLegacyAppliedApproach | null;
}

/** A transient Season read pinned to one saved season, cursor, and revision. */
interface HoopLegacySeasonRead {
  readonly universeId: string;
  readonly seasonKey: string;
  readonly cursor: number;
  readonly revision: number;
  readonly standings: HoopLegacySeasonStandingsFacts;
  readonly results: readonly HoopLegacySeasonResultFacts[];
}

/**
 * Owns the single durable Hoop Legacy journey: era setup, rookie build, draft
 * entry or undrafted signing, then the saved career season and postseason.
 * Opening reads only Dexie; packaged roster, profile, and portrait data load
 * when the journey needs them. Advancing derives every request from the pinned
 * universe and commits through the shared season command path.
 */
export class HoopLegacyController {
  #snapshot = $state.raw<Awaited<ReturnType<typeof openHoopLegacyUniverse>> | null>(null);
  #careerSnapshot = $state.raw<HoopLegacyCareerSnapshot | null>(null);
  #opportunity = $state.raw<HoopLegacyRookieOpportunitySnapshot | null>(null);
  #auditionError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #positionAssignment = $state.raw<HoopLegacyPositionAssignmentSnapshot | null>(null);
  #positionError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #seasonSnapshot = $state.raw<HoopLegacySeasonSnapshot | null>(null);
  #seasonSummary = $state.raw<HoopLegacySeasonSummary | null>(null);
  #seasonStatLine = $state.raw<HoopLegacyPlayerSeasonSummary | null>(null);
  #playback = $state.raw<HoopLegacyFixturePlayback | null>(null);
  #gamecastPlayers = $state.raw<Readonly<Record<string, GamecastPlayer>>>({});
  #manifest = $state.raw<HoopRushManifest | null>(null);
  #portraitLibrary = $state.raw<PortraitLibrary | null>(null);
  #eraOptions = $state.raw<readonly HoopLegacyEraOptionView[]>([]);
  #selectedEraId = $state<string | null>(null);
  #builderDraft = $state.raw<HoopLegacyBuilderDraft>(hoopLegacyInitialBuilderDraft());
  #builderStage = $state.raw<HoopLegacyBuilderStageId>('player');
  #careerSetup = $state.raw<HoopLegacyCareerSetupSelection>({ mode: 'rise' });
  #preDraftChoices = $state.raw<HoopLegacyPreDraftChoices>(HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES);
  #agentPriority = $state.raw<HoopLegacyAgentPriority>('early-minutes');
  #showcaseChoice = $state.raw<HoopLegacyShowcaseChoice | null>(null);
  #revealDraft = $state(false);
  #loaded = $state(false);
  #loading = $state(false);
  #loadingMessage = $state<string | null>(null);
  #busy = $state(false);
  #simulating = $state(false);
  #pauseRequested = $state(false);
  #selectedApproach = $state.raw<HoopLegacyApproachChoice | null>(null);
  #selectedDevelopment = $state.raw<HoopLegacyRiseRatingKeyFacts | null>(null);
  #developmentSkipped = $state.raw(false);
  #lastChoice = $state.raw<HoopLegacyChoiceOutcomeState | null>(null);
  #error = $state<string | null>(null);
  #recoverable = $state(true);
  #actionError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #setupError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #builderError = $state.raw<HoopLegacyUiError | null>(null);
  #ratingNotice = $state.raw<HoopLegacyRatingNotice | null>(null);
  #builderNotice = $state<string | null>(null);
  #draftError = $state.raw<HoopLegacyUiError | null>(null);
  #injuryProfiles = $state.raw<FullCourtHealthProfileSet | null>(null);
  #careerRecap = $state.raw<HoopLegacyCareerRecap | null>(null);
  #leagueHistory = $state.raw<HoopLegacyLeagueHistory | null>(null);
  #seasonHistory = $state.raw<HoopLegacySeasonHistory | null>(null);
  #selectedHistorySeasonKey = $state<string | null>(null);
  #careerDestination = $state<HoopLegacyCareerDestination>('home');
  #seasonRead = $state.raw<HoopLegacySeasonRead | null>(null);
  #seasonBox = $state.raw<HoopLegacySeasonBoxFacts | null>(null);
  #seasonReadError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #seasonLoading = $state(false);
  #seasonReadId = 0;
  #seasonLoadPromise: Promise<void> | null = null;
  #seasonLoadKey = '';
  #postseason = $state.raw<HoopLegacyPostseasonSnapshot | null>(null);
  #postseasonError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #historyBusy = $state(false);
  #historyError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #plans = $state.raw<HoopLegacyOffseasonPlansSnapshot | null>(null);
  #selectedPlanId = $state.raw<HoopLegacyOffseasonPlanId | null>(null);
  #customFocus = $state.raw<HoopLegacyRiseRatingKeyFacts[]>([]);
  #camp = $state.raw<{
    readonly seasonKey: string;
    readonly outcome: HoopLegacyTrainingCampOutcome;
  } | null>(null);
  #campDismissed = $state(false);
  #developmentFocus = $state.raw<HoopLegacyDevelopmentFocus | null>(null);
  #upgradeFocus = $state.raw<HoopLegacyDevelopmentFocus | null>(null);
  #upgradePoints = $state(0);
  #contractChoice = $state.raw<HoopLegacyCareerContractChoice | null>(null);
  #voluntaryRetirement = $state(false);
  #offseasonBusy = $state(false);
  #offseasonError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #freeAgentOfferId = $state<string | null>(null);
  #freeAgencyBusy = $state(false);
  #freeAgencyError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #unsignedRecovery = $state.raw<HoopLegacyUnsignedRecoverySnapshot | null>(null);
  #unsignedRecoveryBusy = $state(false);
  #unsignedRecoveryError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #selectedRecoveryFranchiseId = $state<string | null>(null);
  #selectedRecoveryFocus = $state.raw<HoopLegacyRiseRatingKeyFacts | null>(null);
  #capBreakers = $state.raw<HoopLegacyCapBreakerSnapshot | null>(null);
  #capBreakersBusy = $state(false);
  #capBreakersError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #capBreakersResult = $state<string | null>(null);
  #selectedCapGrantId = $state<string | null>(null);
  #selectedCapRating = $state.raw<HoopLegacyRiseRatingKeyFacts | null>(null);
  #playstyle = $state.raw<HoopLegacyPlaystyleSnapshot | null>(null);
  #playstyleDraft = $state.raw<Partial<Record<HoopLegacyPlaystyleTendencyKey, number>>>({});
  #playstyleBusy = $state(false);
  #playstyleError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #playstyleResult = $state<string | null>(null);

  #repository: HoopLegacyLocalRepository | null;
  #repositoryPort: HoopLegacyLocalRepository | null = null;
  #universeId: string;
  #createUniverse: HoopLegacyUniverseCreator | null;
  #onUniverseAbandoned: (() => void | Promise<void>) | null;
  #loadManifest: () => Promise<HoopRushManifest>;
  #loadRoster: (eraId: string) => Promise<ModernRoster>;
  #loadProfile: (eraId: string) => Promise<EraSimulationProfile>;
  #loadPortraitLibrary: () => Promise<PortraitLibrary | null>;
  #loadHealthProfiles: () => Promise<FullCourtHealthProfileSet | null>;
  #healthProfilesPromise: Promise<void> | null = null;
  #createWorker: () => HoopLegacyWorkerRunner;
  #worker: HoopLegacyWorkerRunner | null = null;
  #createSeed: () => Seed;
  #nowIso: () => string;
  #commandIdFor: (revision: number) => CommandId;

  #retryKind: RetryKind = 'load';
  #disposed = false;
  #commandIds = new Map<number, CommandId>();
  #classSeed: Seed | null = null;
  #classProspects: readonly HoopLegacyProspect[] = [];
  #initialBuild: HoopLegacyBuilderDraft;
  #pendingSigning: Pick<
    SignHoopLegacyUndraftedProspectInput,
    'franchiseId' | 'contractKind'
  > | null = null;
  #pendingFreeAgentOffer: HoopLegacyFreeAgentOffer | null = null;
  #pendingFreeAgentSignedAtIso: string | null = null;
  #pendingDecline: { readonly commandId: CommandId; readonly declinedAtIso: string } | null = null;
  #pendingRecoveryAttempt: {
    readonly commandId: CommandId;
    readonly franchiseId: string;
    readonly focusRating: HoopLegacyRiseRatingKeyFacts;
    readonly committedAtIso: string;
  } | null = null;
  #pendingAuditionDecision: import('@hoop-rush/data-contracts').HoopLegacyAuditionVerdict | null =
    null;
  #pendingPositionResponse: HoopLegacyPositionResponse | null = null;
  #freeAgentCommand: {
    readonly offerId: string;
    readonly revision: number;
    readonly commandId: CommandId;
  } | null = null;
  #capBreakerCommands = new Map<string, CommandId>();
  #pendingCapBreakerAction: 'claim' | 'spend' | null = null;
  #playstyleCommands = new Map<
    number,
    { readonly commandId: CommandId; readonly committedAtIso: string }
  >();

  constructor(dependencies: HoopLegacyControllerDependencies = {}) {
    this.#repository = dependencies.repository ?? null;
    this.#universeId = dependencies.universeId ?? HOOP_LEGACY_FOUNDATION_UNIVERSE_ID;
    this.#createUniverse = dependencies.createUniverse ?? null;
    this.#onUniverseAbandoned = dependencies.onUniverseAbandoned ?? null;
    this.#loadManifest = dependencies.loadManifest ?? loadHoopLegacyManifest;
    this.#loadRoster = dependencies.loadRoster ?? loadHoopLegacyStartingRoster;
    this.#loadProfile = dependencies.loadProfile ?? loadHoopLegacySimulationProfile;
    this.#loadPortraitLibrary = dependencies.loadPortraitLibrary ?? loadHoopLegacyPortraitLibrary;
    this.#loadHealthProfiles = dependencies.loadHealthProfiles ?? loadHoopLegacyHealthProfiles;
    this.#createWorker = dependencies.createWorker ?? createHoopLegacyWorkerRunner;
    this.#createSeed = dependencies.createSeed ?? seasonRootSeed;
    this.#nowIso = dependencies.nowIso ?? (() => new Date().toISOString());
    this.#commandIdFor =
      dependencies.commandIdFor ?? ((revision) => newSeasonId(`hoop-legacy-r${String(revision)}`));
    this.#initialBuild = dependencies.initialBuild ?? hoopLegacyInitialBuilderDraft();
    this.#builderDraft = this.#initialBuild;
  }

  get manifest(): HoopRushManifest | null {
    return this.#manifest;
  }

  get playback(): HoopLegacyFixturePlayback | null {
    return this.#playback;
  }

  get gamecastPlayers(): Readonly<Record<string, GamecastPlayer>> {
    return this.#gamecastPlayers;
  }

  get setupView(): HoopLegacyUniverseSetupViewProps {
    return {
      eras: this.#eraOptions,
      selectedEraId: this.#selectedEraId,
      manifest: this.#manifest,
      careerModes: HOOP_LEGACY_CAREER_MODES,
      selectedCareerMode: this.#careerSetup.mode,
      stories: HOOP_LEGACY_ORIGIN_STORIES,
      selectedStoryId:
        this.#careerSetup.mode === 'origin-stories' ? this.#careerSetup.storyId : null,
      selectedObjectiveIds:
        this.#careerSetup.mode === 'origin-stories' ? (this.#careerSetup.objectiveIds ?? []) : [],
      busy: this.#busy && this.#retryKind === 'create',
      busyLabel: 'Creating the league…',
      error: this.#setupError,
      onSelectEra: (eraId) => {
        this.selectEra(eraId);
      },
      onSelectCareerMode: (mode) => {
        this.selectCareerMode(mode);
      },
      onSelectStory: (storyId) => {
        this.selectOriginStory(storyId);
      },
      onToggleObjective: (objectiveId) => {
        this.toggleOriginStoryObjective(objectiveId);
      },
      onContinue: () => this.continueFromSetup(),
      onRetry: () => this.retry(),
    };
  }

  #preDraftChoicesForSetup(): HoopLegacyPreDraftChoices {
    const base = this.#preDraftChoices;
    if (this.#careerSetup.mode !== 'rise') {
      return { workoutFocus: base.workoutFocus, interviewRole: base.interviewRole };
    }
    return {
      ...base,
      priority: this.#agentPriority,
      showcase:
        this.#showcaseChoice === null ? { skipped: true } : { choiceId: this.#showcaseChoice },
    };
  }

  get builderView(): HoopLegacyBuilderViewProps | null {
    const universe = this.#snapshot?.universe ?? null;
    if (universe === null || this.#careerSnapshot?.career != null) return null;
    const portraitPlayerId = hoopLegacyProspectPlayerId(universe.seed, 0);
    const displayName =
      `${this.#builderDraft.firstName} ${this.#builderDraft.lastName}`.trim() || 'Your prospect';
    return hoopLegacyBuilderViewOf({
      stage: this.#builderStage,
      draft: this.#builderDraft,
      seed: universe.seed,
      generatedClass: this.#generatedClassFor(universe.seed),
      manifest: this.#manifest,
      leagueLabel: this.#leagueLabelOf(),
      portrait: hoopLegacyPortraitViewOf(
        this.#portraitLibrary,
        portraitPlayerId,
        displayName,
        this.#builderDraft.portraitId,
      ),
      portraitLibrary: this.#portraitLibrary,
      universe,
      setup: this.#careerSetup,
      preDraftChoices: this.#preDraftChoicesForSetup(),
      startingSeasonKey: universe.pinnedRoster.source.seasonKey,
      teamLabelOf: (franchiseId) => {
        const team = hoopLegacyTeamViewOf(universe, franchiseId, this.#manifest);
        return { label: team.label, abbreviation: team.abbreviation };
      },
      busy: this.#busy && this.#retryKind === 'career',
      error: this.#builderError,
      ratingNotice: this.#ratingNotice,
      notice: this.#builderNotice,
      handlers: {
        onStageChange: (stage) => {
          this.setStage(stage);
        },
        onIdentityChange: (patch) => {
          this.setIdentity(patch);
        },
        onPositionChange: (positionId) => {
          this.setPosition(positionId);
        },
        onSecondaryPositionChange: (positionId) => {
          this.setSecondaryPosition(positionId);
        },
        onPortraitSelect: (portraitId) => {
          this.setPortrait(portraitId);
        },
        onMeasurementChange: (edit) => {
          this.setMeasurement(edit);
        },
        onRatingChange: (edit) => {
          this.adjustRating(edit);
        },
        onPlaystyleChange: (edit) => {
          this.setPlaystyleTendency(edit.key, edit.value);
        },
        onBackgroundChange: (backgroundId) => {
          this.setBackground(backgroundId);
        },
        onStandoutToolChange: (rating) => {
          this.setStandoutTool(rating);
        },
        onCapBreakerChange: (slotIndex, rating) => {
          this.setCapBreaker(slotIndex, rating);
        },
        onStoryCapBreakerChange: (slotIndex, rating) => {
          this.setStoryCapBreaker(slotIndex, rating);
        },
        onWorkoutFocusChange: (focus) => {
          this.setWorkoutFocus(focus);
        },
        onInterviewRoleChange: (role) => {
          this.setInterviewRole(role);
        },
        onAgentPriorityChange: (priority) => {
          this.setAgentPriority(priority);
        },
        onShowcaseChange: (choice) => {
          this.setShowcaseChoice(choice);
        },
        onShowcaseSkip: () => {
          this.skipShowcase();
        },
        onResetStage: () => {
          this.resetStage();
        },
        onResetBuild: () => {
          this.resetBuild();
        },
        onComplete: () => this.startCareer(),
        onRetry: () => this.retry(),
      },
    });
  }

  get draftView(): HoopLegacyDraftViewProps | null {
    const careerSnapshot = this.#careerSnapshot;
    const universe = this.#snapshot?.universe ?? null;
    if (careerSnapshot === null || universe === null || careerSnapshot.career === null) return null;
    if (careerSnapshot.career.status !== 'awaiting-signing' && !this.#revealDraft) return null;
    return hoopLegacyDraftViewOf({
      universe,
      careerSnapshot,
      manifest: this.#manifest,
      portraitLibrary: this.#portraitLibrary,
      busy: this.#busy && this.#retryKind === 'sign',
      error: this.#draftError,
      declineBusy: this.#busy && this.#retryKind === 'decline',
      onDecline: () => this.declineUndrafted(),
      onSign: (franchiseId, contractKind) => this.signUndrafted(franchiseId, contractKind),
      onContinue: () => {
        void this.continueToCareer();
      },
      onRetry: () => this.retry(),
    });
  }

  get careerView(): HoopLegacyCareerViewProps | null {
    const snapshot = this.#snapshot;
    const careerSnapshot = this.#careerSnapshot;
    const season = this.#seasonSnapshot;
    if (snapshot === null || careerSnapshot?.career == null || season === null) return null;
    const universeView = hoopLegacyUniverseViewOf(
      snapshot.universe,
      this.#manifest,
      careerSnapshot,
      this.#portraitLibrary,
    );
    const input: HoopLegacySeasonViewInput = {
      universe: snapshot.universe,
      careerSnapshot,
      season,
      summary: this.#seasonSummary,
      statLine: this.#seasonStatLine,
      manifest: this.#manifest,
      portraitLibrary: this.#portraitLibrary,
      selectedApproach: this.#selectedApproach,
      selectedDevelopment: this.#selectedDevelopment,
      developmentSkipped: this.#developmentSkipped,
      positionAssignment: this.#positionAssignment,
      positionResponse: this.#pendingPositionResponse,
      positionError: this.#positionError,
      lastChoice: this.#lastChoice,
      busy: this.#busy,
      pauseRequested: this.#pauseRequested,
      error: this.#actionError,
    };
    const seasonView = hoopLegacySeasonViewOf(input);
    const historyView = hoopLegacyCareerHistoryViewOf({
      universe: snapshot.universe,
      careerSnapshot,
      careerRecap: this.#careerRecap,
      leagueHistory: this.#leagueHistory,
      seasonHistory: this.#seasonHistory,
      selectedSeasonKey: this.#selectedHistorySeasonKey,
      manifest: this.#manifest,
      busy: this.#historyBusy,
      error: this.#historyError,
    });
    const plansView =
      this.#plans === null
        ? null
        : hoopLegacyOffseasonPlansViewOf({
            snapshot: this.#plans,
            playerState: hoopLegacyPlayerStateOf(
              snapshot.universe,
              careerSnapshot.career.controlledPlayerId,
            ),
            overall: hoopLegacyControlledPlayerStateOf(
              snapshot.universe,
              careerSnapshot.career,
              this.#careerSnapshot?.draft ?? null,
            ).overall,
            selectedPlanId: this.#selectedPlanId,
            customFocus: this.#customFocus,
          });
    const camp = this.#campOf();
    return {
      phase: 'career',
      universe: universeView,
      season: seasonView,
      audition: hoopLegacyAuditionViewOf({
        snapshot: this.#opportunity,
        busy:
          this.#busy &&
          (this.#retryKind === 'auditionStart' || this.#retryKind === 'auditionReview'),
        error: this.#auditionError,
      }),
      offseason: hoopLegacyOffseasonViewOf({
        universe: snapshot.universe,
        careerSnapshot,
        season,
        manifest: this.#manifest,
        selectedFocus: this.#developmentFocus,
        upgradeFocus: this.#upgradeFocus,
        upgradePoints: this.#upgradePoints,
        plans: plansView,
        contractChoice: this.#contractChoice,
        voluntaryRetirement: this.#voluntaryRetirement,
        busy: this.#offseasonBusy,
        error: this.#offseasonError,
      }),
      freeAgency: hoopLegacyFreeAgencyViewOf({
        universe: snapshot.universe,
        careerSnapshot,
        manifest: this.#manifest,
        portraitLibrary: this.#portraitLibrary,
        selectedOfferId: this.#freeAgentOfferId,
        busy: this.#freeAgencyBusy,
        error: this.#freeAgencyError,
      }),
      unsignedRecovery:
        this.#unsignedRecovery === null
          ? null
          : hoopLegacyUnsignedRecoveryViewOf({
              snapshot: this.#unsignedRecovery,
              manifest: this.#manifest,
              selectedFranchiseId: this.#selectedRecoveryFranchiseId,
              selectedFocusRating: this.#selectedRecoveryFocus,
              seasonStage: season.stage,
              busy: this.#unsignedRecoveryBusy,
              error: this.#unsignedRecoveryError,
            }),
      history: historyView,
      camp:
        camp === null
          ? null
          : hoopLegacyTrainingCampViewOf({ seasonKey: camp.seasonKey, outcome: camp.outcome }),
      manifest: this.#manifest,
      playback: this.#playback,
      playbackFixture: this.#playbackFixtureOf(seasonView),
      gamecastPlayers: this.#gamecastPlayers,
      destination: this.#careerDestination,
      onSelectDestination: (destination) => {
        void this.selectCareerDestination(destination);
      },
      playerDestination:
        universeView.career == null
          ? null
          : {
              ...hoopLegacyPlayerDestinationViewOf({
                universe: snapshot.universe,
                careerSnapshot,
                summary: universeView.career,
                history: historyView,
                capBreakers: this.#capBreakers,
                selectedCapGrantId: this.#selectedCapGrantId,
                selectedCapRating: this.#selectedCapRating,
                capBreakersBusy: this.#capBreakersBusy,
                capBreakersError: this.#capBreakersError,
                capBreakersResult: this.#capBreakersResult,
                playstyle: this.#playstyle,
                playstyleDraft: this.#playstyleDraft,
                playstyleBusy: this.#playstyleBusy,
                playstyleError: this.#playstyleError,
                playstyleResult: this.#playstyleResult,
              }),
              developmentRecap: seasonView.developmentRecap ?? null,
            },
      seasonDestination: hoopLegacySeasonDestinationViewOf({
        universe: snapshot.universe,
        seasonView,
        results: this.#seasonRead?.results ?? [],
        standings: this.#seasonRead?.standings ?? null,
        box: this.#seasonBox,
        manifest: this.#manifest,
        loading: this.#seasonLoading,
        error: this.#seasonReadError,
      }),
      playoffDestination: hoopLegacyPlayoffDestinationViewOf({
        universe: snapshot.universe,
        careerSummary: universeView.career ?? null,
        seasonView,
        postseason: this.#postseason,
        pendingDecision: season.pendingDecision,
        manifest: this.#manifest,
        busy: this.#busy,
        error: this.#postseasonError,
      }),
      onSimulateCareer: () => this.simulateCareer(),
      onNextGame: () => this.nextGame(),
      onPause: () => {
        this.pauseSimulation();
      },
      onSelectApproach: (approach) => {
        this.selectApproach(approach);
      },
      onSelectDevelopment: (rating) => {
        this.selectDevelopment(rating);
      },
      onRespondPositionAssignment: (response) => {
        void this.respondPositionAssignment(response);
      },
      onSimulateDecision: () => this.simulateDecision(),
      onWatchDecision: () => this.watchDecision(),
      onDismissPlayback: () => {
        this.dismissPlayback();
      },
      onAbandonRun: () => this.abandonRun(),
      onReloadUniverse: () => this.load(),
      onRetry: () => this.retry(),
      onAdvanceOffseason: () => this.advanceOffseason(),
      onSelectPlan: (planId) => {
        this.setOffseasonPlan(planId);
      },
      onToggleCustomFocus: (rating) => {
        this.toggleCustomFocus(rating);
      },
      onDismissCamp: () => {
        this.dismissCamp();
      },
      onSelectDevelopmentFocus: (focus) => {
        this.setDevelopmentFocus(focus);
      },
      onSelectUpgradeFocus: (focus) => {
        this.setUpgradeFocus(focus);
      },
      onChangeUpgradePoints: (points) => {
        this.setUpgradePoints(points);
      },
      onSelectContractChoice: (choice) => {
        this.setContractChoice(choice);
      },
      onToggleRetirement: (retire) => {
        this.setVoluntaryRetirement(retire);
      },
      onSelectFreeAgentOffer: (offerId) => {
        this.setFreeAgentOffer(offerId);
      },
      onSignFreeAgent: () => this.signFreeAgent(),
      onSelectUnsignedRecoveryTeam: (franchiseId) => {
        this.selectUnsignedRecoveryTeam(franchiseId);
      },
      onSelectUnsignedRecoveryFocus: (rating) => {
        this.selectUnsignedRecoveryFocus(rating);
      },
      onAttemptUnsignedRecovery: () => this.attemptUnsignedRecovery(),
      onAdvanceLeagueWhileUnsigned: () => this.advanceLeagueWhileUnsigned(),
      onClaimCapBreaker: () => this.claimCapBreaker(),
      onSelectCapBreakerGrant: (grantId) => {
        this.selectCapBreakerGrant(grantId);
      },
      onSelectCapBreakerRating: (rating) => {
        this.selectCapBreakerRating(rating);
      },
      onSpendCapBreaker: () => this.spendCapBreaker(),
      onRetryCapBreaker: () => this.retry(),
      onPlaystyleTendencyChange: (key, value) => {
        this.setCareerPlaystyleTendency(key, value);
      },
      onClearPlaystyleTendency: (key) => {
        this.clearCareerPlaystyleTendency(key);
      },
      onSavePlaystyle: () => this.savePlaystyle(),
      onRetryPlaystyle: () => this.retry(),
      onSelectHistorySeason: (seasonKey) => this.selectHistorySeason(seasonKey),
      onStartAudition: () => this.startAudition(),
      onReviewAudition: (decision) => this.reviewAudition(decision),
      onOpenSeasonBox: (fixtureId) => {
        void this.openSeasonBox(fixtureId);
      },
      onCloseSeasonBox: () => {
        this.closeSeasonBox();
      },
    };
  }

  /**
   * Era-correct teams for the watched fixture. The just-committed result
   * already carries the same fixture view; the fallback resolves both marks
   * from the pinned universe so a replay never loses its identities.
   */
  #playbackFixtureOf(seasonView: HoopLegacySeasonView): HoopLegacyFixtureView | null {
    const playback = this.#playback;
    const universe = this.#snapshot?.universe ?? null;
    if (playback === null || universe === null) return null;
    const last = seasonView.lastResult;
    if (last !== null && last.fixture.id === playback.fixtureId) return last.fixture;
    return {
      id: playback.fixtureId,
      label: `Game ${String(playback.gameNumber)}`,
      home: hoopLegacyTeamViewOf(universe, playback.homeFranchiseId, this.#manifest),
      away: hoopLegacyTeamViewOf(universe, playback.awayFranchiseId, this.#manifest),
    };
  }

  /** Switches the visible career destination without reopening the saved journey. */
  selectCareerDestination(destination: HoopLegacyCareerDestination): Promise<void> {
    this.#careerDestination = destination;
    if (destination === 'season') return this.#loadSeasonDestination();
    this.#clearSeasonRead();
    if (destination === 'playoffs') return this.#loadPostseason();
    return Promise.resolve();
  }

  /** Drops transient Season facts and invalidates any read still in flight. */
  #clearSeasonRead(): void {
    this.#seasonReadId += 1;
    this.#seasonRead = null;
    this.#seasonBox = null;
    this.#seasonReadError = null;
    this.#seasonLoading = false;
    // A cleared read must never satisfy a later dedupe: its in-flight load
    // was invalidated by the read-id bump above.
    this.#seasonLoadPromise = null;
    this.#seasonLoadKey = '';
  }

  /** Whether the loaded Season read still pins the current saved season. */
  #seasonReadIsCurrent(): boolean {
    const read = this.#seasonRead;
    const universe = this.#seasonSnapshot?.universe ?? null;
    if (read === null || universe === null) return false;
    return (
      read.universeId === universe.universeId &&
      read.seasonKey === universe.seasonKey &&
      read.cursor === Math.min(universe.nextFixtureIndex, universe.fixtures.length) &&
      read.revision === universe.revision
    );
  }

  closeSeasonBox(): void {
    this.#seasonBox = null;
  }

  /**
   * Reads the pinned season on entry: paged box facts from the saved index feed
   * the same engine standings as the season recap, and only the controlled
   * team's compact results stay in memory. The full season is never persisted
   * as a second source of truth and no career history is read.
   */
  #loadSeasonDestination(): Promise<void> {
    const universe = this.#seasonSnapshot?.universe ?? null;
    const key =
      universe === null
        ? ''
        : [
            universe.universeId,
            universe.seasonKey,
            String(Math.min(universe.nextFixtureIndex, universe.fixtures.length)),
            String(universe.revision),
          ].join('|');
    if (this.#seasonLoadPromise !== null && this.#seasonLoadKey === key) {
      return this.#seasonLoadPromise;
    }
    const promise = this.#loadSeasonDestinationNow().finally(() => {
      if (this.#seasonLoadPromise === promise) {
        this.#seasonLoadPromise = null;
        this.#seasonLoadKey = '';
      }
    });
    this.#seasonLoadPromise = promise;
    this.#seasonLoadKey = key;
    return promise;
  }

  async #loadSeasonDestinationNow(): Promise<void> {
    const season = this.#seasonSnapshot;
    const universe = season?.universe ?? null;
    const franchiseId = universe?.career?.placement?.franchiseId ?? null;
    const readId = ++this.#seasonReadId;
    this.#seasonBox = null;
    this.#seasonReadError = null;
    if (universe === null || franchiseId === null) {
      this.#seasonRead = null;
      this.#seasonLoading = false;
      return;
    }
    const scope = {
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      cursor: Math.min(universe.nextFixtureIndex, universe.fixtures.length),
      revision: universe.revision,
    };
    if (scope.cursor === 0) {
      this.#seasonRead = { ...scope, standings: { east: [], west: [] }, results: [] };
      this.#seasonLoading = false;
      return;
    }
    this.#seasonLoading = true;
    const current = (): boolean =>
      !this.#isDisposed() && this.#careerDestination === 'season' && readId === this.#seasonReadId;
    try {
      const repository = this.#requireRepository();
      const facts: HoopLegacyGameFacts[] = [];
      for (let offset = 0; offset < scope.cursor; offset += 100) {
        const page = await repository.listGameFacts(
          scope.universeId,
          offset,
          Math.min(100, scope.cursor - offset),
          scope.seasonKey,
        );
        if (!current()) return;
        facts.push(...page);
      }
      // A commit in another tab can land between pages. Re-read the small
      // universe row and discard the whole read if its pinned identity moved.
      const latest = await repository.open(scope.universeId);
      if (!current()) return;
      if (
        latest === null ||
        latest.seasonKey !== scope.seasonKey ||
        latest.nextFixtureIndex !== scope.cursor ||
        latest.revision !== scope.revision
      ) {
        this.#clearSeasonRead();
        return;
      }
      const standings = hoopLegacyStandings(hoopLegacyLeagueFieldOf(universe.pinnedRoster), facts);
      const results: HoopLegacySeasonResultFacts[] = facts
        .filter(
          (fact) =>
            fact.seasonKey === scope.seasonKey &&
            (fact.homeFranchiseId === franchiseId || fact.awayFranchiseId === franchiseId),
        )
        .map((fact) => ({
          fixtureId: fact.fixtureId,
          scheduleOrder: fact.scheduleOrder,
          seasonKey: fact.seasonKey,
          dayOffset: fact.dayOffset,
          homeFranchiseId: fact.homeFranchiseId,
          awayFranchiseId: fact.awayFranchiseId,
          winnerFranchiseId: fact.winnerFranchiseId,
          homePoints: fact.homePoints,
          awayPoints: fact.awayPoints,
          overtimePeriods: fact.overtimePeriods,
          outcome: fact.outcome,
        }))
        .sort((left, right) => right.scheduleOrder - left.scheduleOrder);
      if (!current()) return;
      this.#seasonRead = { ...scope, standings, results };
      this.#seasonReadError = null;
    } catch (error) {
      if (!current()) return;
      this.#seasonRead = null;
      this.#seasonReadError = { message: errorMessageOf(error), recoverable: true };
    } finally {
      if (current()) this.#seasonLoading = false;
    }
  }

  /**
   * Opens one saved box on demand; neither a tape nor full history is read.
   * A Game Day link from Home or the watched-game final first moves to the
   * Season destination, reusing the Season read when it already pins this
   * saved season instead of paging the same facts a second time.
   */
  async openSeasonBox(fixtureId: string): Promise<void> {
    if (this.#busy || this.#isDisposed()) return;
    if (!this.#seasonVisible()) this.#careerDestination = 'season';
    if (!this.#seasonReadIsCurrent()) await this.#loadSeasonDestination();
    if (this.#isDisposed() || !this.#seasonVisible()) return;
    const read = this.#seasonRead;
    if (read === null) return;
    const result = read.results.find((entry) => entry.fixtureId === fixtureId);
    if (result === undefined || result.outcome !== 'played') return;
    const readId = this.#seasonReadId;
    this.#seasonBox = null;
    this.#seasonReadError = null;
    try {
      const facts = await this.#requireRepository().getGameFacts(read.universeId, fixtureId);
      if (this.#isDisposed() || !this.#seasonVisible() || readId !== this.#seasonReadId) {
        return;
      }
      if (
        facts === null ||
        facts.seasonKey !== read.seasonKey ||
        facts.scheduleOrder !== result.scheduleOrder ||
        facts.fixtureId !== fixtureId
      ) {
        this.#seasonReadError = {
          message: 'That saved box is no longer part of this season.',
          recoverable: true,
        };
        return;
      }
      this.#seasonBox = {
        fixtureId: facts.fixtureId,
        scheduleOrder: facts.scheduleOrder,
        seasonKey: facts.seasonKey,
        homePoints: facts.homePoints,
        awayPoints: facts.awayPoints,
        overtimePeriods: facts.overtimePeriods,
        outcome: facts.outcome,
        playerStats: facts.playerStats,
      };
    } catch (error) {
      if (this.#isDisposed() || !this.#seasonVisible()) return;
      this.#seasonReadError = { message: errorMessageOf(error), recoverable: true };
    }
  }

  #seasonVisible(): boolean {
    return this.#careerDestination === 'season';
  }

  #refreshSeasonDestinationIfShown(): Promise<void> {
    return this.#seasonVisible() ? this.#loadSeasonDestination() : Promise.resolve();
  }

  /**
   * Derives the bracket on entry, then only after a committed postseason game.
   * The season key and cursor guard keeps a stale read off the displayed season.
   */
  async #loadPostseason(): Promise<void> {
    const season = this.#seasonSnapshot;
    if (season === null || season.stage === 'regular-season') {
      this.#postseason = null;
      this.#postseasonError = null;
      return;
    }
    try {
      const postseason = await openHoopLegacyPostseason(
        { universeId: this.#universeId },
        this.#seasonDependencies(),
      );
      if (this.#isDisposed()) return;
      const current = this.#seasonSnapshot;
      if (
        postseason === null ||
        current === null ||
        postseason.universe.seasonKey !== current.universe.seasonKey ||
        postseason.checkpoint.seasonKey !== current.universe.seasonKey ||
        postseason.universe.revision !== current.universe.revision ||
        postseason.playoffGamesPlayed !== current.playoffGamesPlayed
      ) {
        this.#postseason = null;
        this.#postseasonError = null;
        return;
      }
      this.#postseason = postseason;
      this.#postseasonError = null;
    } catch (error) {
      if (this.#isDisposed()) return;
      this.#postseason = null;
      this.#postseasonError = { message: errorMessageOf(error), recoverable: true };
    }
  }

  #refreshPostseasonIfShown(): Promise<void> {
    return this.#careerDestination === 'playoffs' ? this.#loadPostseason() : Promise.resolve();
  }

  get view(): HoopLegacyViewState {
    if (this.#error !== null) {
      return { phase: 'error', message: this.#error, recoverable: this.#recoverable };
    }
    if (this.#loading || !this.#loaded) {
      return {
        phase: 'loading',
        ...(this.#loadingMessage === null ? {} : { message: this.#loadingMessage }),
      };
    }
    const snapshot = this.#snapshot;
    const careerSnapshot = this.#careerSnapshot;
    if (snapshot === null) return { phase: 'setup' };
    if (careerSnapshot?.career == null) return { phase: 'builder' };
    const career = careerSnapshot.career;
    if (career.status === 'awaiting-signing') return { phase: 'draft' };
    if (this.#revealDraft && careerSnapshot.draft !== null) return { phase: 'draft' };
    const careerView = this.careerView;
    if (careerView === null) {
      return {
        phase: 'error',
        message: 'The saved season could not be opened.',
        recoverable: true,
      };
    }
    return careerView;
  }

  load(): Promise<void> {
    return this.#runLoad('Opening your universe', async () => {
      const universe = await this.#open();
      if (universe === null) {
        const [manifest, profiles] = await Promise.all([
          this.#loadManifest(),
          Promise.all(HOOP_LEGACY_ERA_IDS.map((eraId) => this.#loadProfile(eraId))),
        ]);
        if (this.#isDisposed()) return;
        this.#manifest = manifest;
        this.#eraOptions = hoopLegacyEraOptionsOf(manifest, profiles);
        this.#selectedEraId =
          this.#eraOptions.find((option) => option.available !== false)?.id ?? null;
        this.#applyEmptyJourney();
        this.#loaded = true;
        this.#loadPortraits();
        void this.#ensureHealthProfiles();
        return;
      }
      this.#manifest = await this.#loadManifest().catch(() => null);
      const journey = await this.#readJourney(universe);
      if (this.#isDisposed()) return;
      this.#applyJourney(journey);
      await this.#restoreLastChoice();
      if (this.#isDisposed()) return;
      this.#loaded = true;
      this.#loadPortraits();
      void this.#ensureHealthProfiles();
      await this.#loadCareerHistoryIfNeeded();
    });
  }

  abandonRun(): Promise<void> {
    return this.#runLoad('Abandoning your run', async () => {
      await this.#requireRepository().delete(this.#universeId);
      await this.#onUniverseAbandoned?.();
      if (this.#isDisposed()) return;
      this.#applyEmptyJourney();
      this.#careerSetup = { mode: 'rise' };
      this.#preDraftChoices = HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES;
      this.#builderDraft = this.#initialBuild;
      this.#builderStage = 'player';
      this.#commandIds.clear();
      this.#pendingSigning = null;
      this.#clearCareerHistory();
      this.#careerDestination = 'home';
      this.#clearSeasonRead();
      this.#postseason = null;
      this.#postseasonError = null;
      this.#resetOffseasonChoices();
      if (this.#eraOptions.length === 0) {
        const [manifest, profiles] = await Promise.all([
          this.#loadManifest(),
          Promise.all(HOOP_LEGACY_ERA_IDS.map((eraId) => this.#loadProfile(eraId))),
        ]);
        if (this.#isDisposed()) return;
        this.#manifest = manifest;
        this.#eraOptions = hoopLegacyEraOptionsOf(manifest, profiles);
        this.#selectedEraId =
          this.#eraOptions.find((option) => option.available !== false)?.id ?? null;
      }
      this.#loaded = true;
    });
  }

  selectEra(eraId: string): void {
    if (this.#busy) return;
    if (!this.#eraOptions.some((option) => option.id === eraId && option.available !== false)) {
      return;
    }
    this.#selectedEraId = eraId;
    this.#setupError = null;
  }

  selectCareerMode(mode: HoopLegacyCareerSetupSelection['mode']): void {
    if (this.#busy) return;
    if (mode === 'origin-stories') {
      const storyId =
        this.#careerSetup.mode === 'origin-stories'
          ? this.#careerSetup.storyId
          : HOOP_LEGACY_ORIGIN_STORIES[0]?.id;
      if (storyId === undefined) return;
      this.selectOriginStory(storyId);
      return;
    }
    this.#careerSetup = { mode };
    this.#setupError = null;
  }

  selectOriginStory(storyId: HoopLegacyOriginStoryId): void {
    if (this.#busy) return;
    if (this.#careerSetup.mode === 'origin-stories' && this.#careerSetup.storyId === storyId) {
      return;
    }
    const story = HOOP_LEGACY_ORIGIN_STORIES.find((candidate) => candidate.id === storyId);
    if (story === undefined) return;
    this.#careerSetup = { mode: 'origin-stories', storyId, objectiveIds: [] };
    // A different story authors different starting ratings, so an in-progress
    // build cannot carry its edits or pending breaker slots across. Setup
    // normally changes the story before the builder exists; this also keeps a
    // programmatic switch from reusing another story's allocation.
    if (this.#builderDraft.story !== null) {
      this.#builderDraft = this.#builderDraftForSetup();
      this.#builderNotice = null;
      this.#ratingNotice = null;
    }
    this.#setupError = null;
  }

  toggleOriginStoryObjective(objectiveId: string): void {
    if (this.#busy || this.#careerSetup.mode !== 'origin-stories') return;
    const story = getHoopLegacyOriginStory(this.#careerSetup.storyId);
    if (!story.optionalObjectives.some((objective) => objective.id === objectiveId)) return;
    const current = this.#careerSetup.objectiveIds ?? [];
    const objectiveIds = current.includes(objectiveId)
      ? current.filter((id) => id !== objectiveId)
      : [...current, objectiveId];
    this.#careerSetup = { ...this.#careerSetup, objectiveIds };
    this.#setupError = null;
  }

  setWorkoutFocus(focus: HoopLegacyWorkoutFocus): void {
    if (this.#busy || this.#preDraftChoices.workoutFocus === focus) return;
    this.#preDraftChoices = { ...this.#preDraftChoices, workoutFocus: focus };
    this.#builderError = null;
  }

  setInterviewRole(role: HoopLegacyInterviewRole): void {
    if (this.#busy || this.#preDraftChoices.interviewRole === role) return;
    this.#preDraftChoices = { ...this.#preDraftChoices, interviewRole: role };
    this.#builderError = null;
  }

  setAgentPriority(priority: HoopLegacyAgentPriority): void {
    if (this.#busy || this.#agentPriority === priority) return;
    this.#agentPriority = priority;
    this.#builderError = null;
  }

  /** Choose a showcase decision; the agent's priority still orders team fits. */
  setShowcaseChoice(choice: HoopLegacyShowcaseChoice): void {
    if (this.#busy || this.#showcaseChoice === choice) return;
    this.#showcaseChoice = choice;
    this.#builderError = null;
  }

  /** Skip the showcase; the engine resolves the position-relevant default. */
  skipShowcase(): void {
    if (this.#busy || this.#showcaseChoice === null) return;
    this.#showcaseChoice = null;
    this.#builderError = null;
  }

  continueFromSetup(): Promise<void> {
    if (this.#busy || this.#disposed) return Promise.resolve();
    const option = this.#eraOptions.find((entry) => entry.id === this.#selectedEraId) ?? null;
    if (option === null || option.available === false) {
      this.#setupError = { message: 'Choose an available era to continue.', recoverable: true };
      return Promise.resolve();
    }
    this.#busy = true;
    this.#retryKind = 'create';
    this.#setupError = null;
    return (async () => {
      try {
        const [roster, profile] = await Promise.all([
          this.#loadRoster(option.id),
          this.#loadProfile(option.id),
        ]);
        if (this.#isDisposed()) return;
        let created: HoopLegacyUniverseSnapshot;
        const universeKind = resolveHoopLegacySetup(this.#careerSetup).universeClassification;
        const creationRequest: HoopLegacyUniverseCreationRequest = {
          universeKind,
          seed: this.#createSeed(),
          roster,
          profile,
          createdAtIso: this.#nowIso(),
          setup: this.#careerSetup,
        };
        try {
          created =
            this.#createUniverse !== null
              ? await this.#createUniverse(creationRequest)
              : await createHoopLegacyUniverse(
                  {
                    universeId: this.#universeId,
                    universeKind: creationRequest.universeKind,
                    seed: creationRequest.seed,
                    roster: creationRequest.roster,
                    profile: creationRequest.profile,
                    createdAtIso: creationRequest.createdAtIso,
                  },
                  { repository: this.#requireRepository() },
                );
          this.#universeId = created.universe.universeId;
          this.#commandIds.clear();
        } catch (error) {
          const existing = await this.#open();
          if (existing === null) throw error;
          const journey = await this.#readJourney(existing);
          created = existing;
          if (this.#isDisposed()) return;
          this.#applyJourney(journey);
          this.#loaded = true;
          this.#retryKind = 'load';
          return;
        }
        if (this.#isDisposed()) return;
        this.#snapshot = created;
        this.#careerSnapshot = null;
        this.#seasonSnapshot = null;
        this.#seasonSummary = null;
        this.#playback = null;
        this.#gamecastPlayers = {};
        this.#builderDraft = this.#builderDraftForSetup();
        this.#builderStage = 'player';
        this.#preDraftChoices = HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES;
        this.#agentPriority = 'early-minutes';
        this.#showcaseChoice = null;
        this.#revealDraft = false;
        this.#loaded = true;
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#setupError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
        this.#retryKind = 'create';
      } finally {
        if (!this.#isDisposed()) this.#busy = false;
      }
    })();
  }

  setStage(stage: HoopLegacyBuilderStageId): void {
    if (this.#busy) return;
    if (stage !== this.#builderStage) {
      this.#ratingNotice = null;
      this.#builderNotice = null;
    }
    this.#builderStage = stage;
  }

  setIdentity(patch: HoopLegacyIdentityPatch): void {
    if (this.#busy) return;
    this.#builderError = null;
    const withName: HoopLegacyBuilderDraft = {
      ...this.#builderDraft,
      ...(patch.firstName === undefined ? {} : { firstName: patch.firstName }),
      ...(patch.lastName === undefined ? {} : { lastName: patch.lastName }),
    };
    if (patch.age === undefined || patch.age === this.#builderDraft.age) {
      this.#builderDraft = withName;
      return;
    }
    this.#rebaseBuilder(withName, { age: Math.round(patch.age) });
  }

  setPosition(positionId: string): void {
    if (this.#busy) return;
    if (!POSITIONS.includes(positionId as (typeof POSITIONS)[number])) return;
    // Showcase choices are position-relevant; a new primary position resets one.
    this.#showcaseChoice = null;
    const position = positionId as (typeof POSITIONS)[number];
    // Moving the primary onto the chosen secondary clears it in the rebase,
    // so the draft never carries the same position twice.
    this.#rebaseBuilder(this.#builderDraft, {
      position,
      secondaryPosition:
        this.#builderDraft.secondaryPosition === position
          ? null
          : this.#builderDraft.secondaryPosition,
    });
  }

  /**
   * Chooses the one optional secondary spot on a Rise build. It never moves
   * the primary, the frame, the age, or a rating, so no rebase runs: the
   * primary alone prices the caps and budget, and the engine only offers a
   * coach assignment at this spot when a real opening appears there.
   */
  setSecondaryPosition(positionId: string): void {
    if (this.#busy) return;
    const draft = this.#builderDraft;
    if (draft.rise === null) return;
    // Showcase choices are position-relevant, as with a primary change.
    this.#showcaseChoice = null;
    this.#builderError = null;
    this.#ratingNotice = null;
    if (positionId === '' || positionId === 'none') {
      this.#builderDraft = { ...draft, secondaryPosition: null };
      return;
    }
    if (!POSITIONS.includes(positionId as (typeof POSITIONS)[number])) return;
    const secondary = positionId as (typeof POSITIONS)[number];
    if (secondary === draft.position) return;
    this.#builderDraft = { ...draft, secondaryPosition: secondary };
  }

  setPortrait(portraitId: string): void {
    if (this.#busy) return;
    const parsed = portraitIdSchema.safeParse(portraitId);
    if (!parsed.success) return;
    this.#builderDraft = { ...this.#builderDraft, portraitId: parsed.data };
    this.#builderError = null;
  }

  setMeasurement(edit: HoopLegacyMeasurementEdit): void {
    if (this.#busy) return;
    if (edit.id === 'heightInches') {
      const value = Math.round(edit.value);
      if (!Number.isFinite(value)) return;
      this.#rebaseBuilder(this.#builderDraft, { heightInches: value });
    } else if (edit.id === 'weightLbs') {
      const value = Math.round(edit.value);
      if (!Number.isFinite(value)) return;
      this.#rebaseBuilder(this.#builderDraft, { weightLbs: value });
    }
    this.#builderError = null;
  }

  setBackground(backgroundId: string): void {
    if (this.#busy) return;
    const draft = this.#builderDraft;
    if (draft.rise === null) return;
    const next = HOOP_LEGACY_RISE_BACKGROUNDS.find((id) => id === backgroundId);
    if (next === undefined) return;
    const rules = HOOP_LEGACY_RISE_BACKGROUND_RULES[next];
    const age = Math.min(rules.ageRange[1], Math.max(rules.ageRange[0], draft.age));
    // The showcase decisions are position- and path-specific, so a new path.
    this.#showcaseChoice = null;
    // Pass the rise change through the patch so the rebase diffs the edits
    // against the profile the player was looking at, not the new one.
    this.#rebaseBuilder(draft, { age, rise: { ...draft.rise, background: next } });
  }

  setStandoutTool(rating: HoopLegacyRatingKey | null): void {
    if (this.#busy) return;
    const draft = this.#builderDraft;
    if (draft.rise === null) return;
    this.#builderDraft = {
      ...draft,
      rise: { ...draft.rise, standoutTool: rating },
    };
    this.#builderError = null;
    this.#ratingNotice = null;
  }

  setCapBreaker(slotIndex: number, rating: HoopLegacyRatingKey | null): void {
    if (this.#busy) return;
    const draft = this.#builderDraft;
    if (draft.rise === null) return;
    if (!Number.isInteger(slotIndex) || slotIndex < 0) return;
    if (slotIndex >= HOOP_LEGACY_RISE_PROFILE_RULES.capBreakers) return;
    const capBreakers = [...draft.rise.capBreakers];
    while (capBreakers.length < HOOP_LEGACY_RISE_PROFILE_RULES.capBreakers) capBreakers.push(null);
    capBreakers[slotIndex] = rating;
    this.#builderDraft = { ...draft, rise: { ...draft.rise, capBreakers } };
    this.#builderError = null;
    this.#ratingNotice = null;
  }

  /**
   * Allocates one Origin Stories breaker. The engine preview decides whether
   * the choice is legal on this standard story; a breaker that cannot add a
   * cap point is refused instead of being stored as a wasted allocation.
   */
  setStoryCapBreaker(slotIndex: number, rating: HoopLegacyRatingKey | null): void {
    if (this.#busy) return;
    const draft = this.#builderDraft;
    if (draft.story === null) return;
    if (!Number.isInteger(slotIndex) || slotIndex < 0) return;
    if (slotIndex >= HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.capBreakers) return;
    const capBreakers = [...draft.story.capBreakers];
    while (capBreakers.length < HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.capBreakers) {
      capBreakers.push(null);
    }
    capBreakers[slotIndex] = rating;
    const next: HoopLegacyBuilderDraft = { ...draft, story: { ...draft.story, capBreakers } };
    const rules = resolveHoopLegacySetup(this.#careerSetup).buildRules;
    if (rating !== null) {
      const preview = previewHoopLegacyBuild(hoopLegacyBuilderInput(next), rules);
      if (preview.originStory === null || !preview.originStory.eligible) return;
      const refused = preview.issues.find(
        (issue) =>
          issue.code === 'origin-story-breaker-at-ceiling' ||
          issue.code === 'origin-story-breaker-attribute',
      );
      if (refused !== undefined) {
        this.#builderNotice = refused.message;
        return;
      }
    }
    this.#ratingNotice = null;
    // Removing or reassigning a breaker can lower the cap under a rating the
    // player already bought. The shared rebase rule clamps that rating and
    // returns its spend, so the build never becomes illegally over cap.
    this.#rebaseBuilder(draft, { story: next.story });
  }

  /**
   * Applies one change that moves the starting profile through the single
   * rebase rule, so deliberate edits survive and breakers cannot be wasted.
   */
  #rebaseBuilder(
    draft: HoopLegacyBuilderDraft,
    patch: Partial<
      Pick<
        HoopLegacyBuilderDraft,
        'age' | 'position' | 'secondaryPosition' | 'heightInches' | 'weightLbs' | 'rise' | 'story'
      >
    >,
  ): void {
    const rules = resolveHoopLegacySetup(this.#careerSetup).buildRules;
    const result = hoopLegacyRiseRebase(draft, patch, rules);
    this.#builderDraft = result.draft;
    this.#builderError = null;
    this.#builderNotice = result.notice;
  }

  adjustRating(edit: HoopLegacyRatingEdit): void {
    if (this.#busy) return;
    const current = this.#builderDraft.ratings[edit.key];
    const requested = edit.value ?? current + (edit.delta ?? 0);
    if (!Number.isFinite(requested)) return;
    const setupRules = resolveHoopLegacySetup(this.#careerSetup).buildRules;
    const preview = previewHoopLegacyBuild(hoopLegacyBuilderInput(this.#builderDraft), setupRules);
    const limit = preview.ratingLimits[edit.key];
    const rounded = Math.round(requested);
    let target = Math.min(limit.maximum, Math.max(limit.minimum, rounded));
    if (target > current) {
      target = Math.min(
        target,
        hoopLegacyRatingPricingOf({
          draft: this.#builderDraft,
          preview,
          rules: setupRules,
          key: edit.key,
        }).maxAffordable,
      );
    }
    const notice =
      rounded > limit.maximum && target === limit.maximum
        ? `${String(rounded)} is above the ${String(limit.maximum)} cap for this build. Kept at ${String(target)}.`
        : preview.remaining !== null && rounded > target
          ? `${String(rounded)} needs more budget than remains. Highest affordable is ${String(target)}.`
          : rounded < limit.minimum
            ? `${String(rounded)} is below the ${String(limit.minimum)} rating minimum. Kept at ${String(target)}.`
            : null;
    this.#ratingNotice = notice === null ? null : { key: edit.key, message: notice };
    if (target === current) return;
    this.#builderDraft = {
      ...this.#builderDraft,
      ratings: { ...this.#builderDraft.ratings, [edit.key]: target },
    };
    this.#builderError = null;
  }

  /**
   * Sets or clears one Rise style dial. Style is independent of the build:
   * no budget is charged, no rating or cap moves, and clearing a dial returns
   * it to the value the ratings derive. Lab and Origin Stories drafts carry
   * no overrides, so this is a no-op there.
   */
  setPlaystyleTendency(key: HoopLegacyPlaystyleTendencyKey, value: number | null): void {
    if (this.#busy) return;
    const draft = this.#builderDraft;
    if (draft.rise === null) return;
    const tendencies: Partial<Record<HoopLegacyPlaystyleTendencyKey, number>> = {};
    for (const entryKey of HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS) {
      const entryValue = draft.tendencies?.[entryKey];
      if (entryKey !== key && entryValue !== undefined) tendencies[entryKey] = entryValue;
    }
    if (value !== null) {
      if (!Number.isFinite(value)) return;
      tendencies[key] = Math.min(100, Math.max(0, Math.round(value)));
    }
    this.#builderDraft = { ...draft, tendencies };
    this.#builderError = null;
    this.#ratingNotice = null;
  }

  resetStage(): void {
    if (this.#busy) return;
    this.#ratingNotice = null;
    this.#builderNotice = null;
    const initial = this.#builderDraftForSetup();
    switch (this.#builderStage) {
      case 'player':
        this.#builderDraft = {
          ...this.#builderDraft,
          firstName: '',
          lastName: '',
          age: initial.age,
          portraitId: initial.portraitId,
          rise: initial.rise,
        };
        break;
      case 'body':
        this.#builderDraft = {
          ...this.#builderDraft,
          position: initial.position,
          secondaryPosition: initial.secondaryPosition ?? null,
          heightInches: initial.heightInches,
          weightLbs: initial.weightLbs,
        };
        break;
      case 'game':
        this.#builderDraft = {
          ...this.#builderDraft,
          ratings: { ...initial.ratings },
          tendencies: { ...(initial.tendencies ?? {}) },
          rise:
            this.#builderDraft.rise === null || initial.rise === null
              ? this.#builderDraft.rise
              : {
                  ...this.#builderDraft.rise,
                  capBreakers: initial.rise.capBreakers.map(() => null),
                },
          story:
            this.#builderDraft.story === null || initial.story === null
              ? this.#builderDraft.story
              : { capBreakers: initial.story.capBreakers.map(() => null) },
        };
        break;
      case 'future':
        break;
    }
  }

  resetBuild(): void {
    if (this.#busy) return;
    this.#ratingNotice = null;
    this.#builderNotice = null;
    this.#builderDraft = this.#builderDraftForSetup();
    this.#builderStage = 'player';
    this.#agentPriority = 'early-minutes';
    this.#showcaseChoice = null;
  }

  startCareer(): Promise<void> {
    if (this.#busy || this.#isDisposed()) return Promise.resolve();
    const universe = this.#snapshot?.universe ?? null;
    const builder = this.builderView;
    if (universe === null || builder === null || !builder.validation.valid)
      return Promise.resolve();
    const expectedRevision = universe.revision;
    this.#busy = true;
    this.#retryKind = 'career';
    this.#builderError = null;
    return (async () => {
      try {
        const outcome = await startHoopLegacyCareer(
          {
            universeId: universe.universeId,
            expectedRevision,
            commandId: this.#commandIdOf(expectedRevision),
            build: hoopLegacyBuilderInput(this.#builderDraft),
            setup: this.#careerSetup,
            preDraftChoices: this.#preDraftChoicesForSetup(),
            ...(this.#builderDraft.portraitId === null
              ? {}
              : { portraitId: this.#builderDraft.portraitId }),
            startedAtIso: this.#nowIso(),
          },
          { repository: this.#requireRepository() },
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          await this.#reloadSaved();
          return;
        }
        this.#applyCareerOutcome(outcome);
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        this.#revealDraft = true;
        if (outcome.kind === 'committed' && outcome.career?.placement?.kind === 'drafted') {
          arenaDraftPick();
        }
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#builderError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
      } finally {
        if (!this.#isDisposed()) this.#busy = false;
      }
    })();
  }

  signUndrafted(franchiseId: string, contractKind: HoopLegacyUndraftedContractKind): Promise<void> {
    if (this.#busy || this.#isDisposed()) return Promise.resolve();
    const universe = this.#snapshot?.universe ?? null;
    const careerSnapshot = this.#careerSnapshot;
    const draft = careerSnapshot?.draft ?? null;
    const career = careerSnapshot?.career ?? null;
    if (universe === null || draft === null || career === null) return Promise.resolve();
    this.#pendingSigning = { franchiseId, contractKind };
    const expectedRevision = universe.revision;
    this.#busy = true;
    this.#retryKind = 'sign';
    this.#draftError = null;
    return (async () => {
      try {
        const outcome = await signHoopLegacyUndraftedProspect(
          {
            universeId: universe.universeId,
            expectedRevision,
            commandId: this.#commandIdOf(expectedRevision),
            draftId: draft.draftId,
            franchiseId,
            contractKind,
            signedAtIso: this.#nowIso(),
          },
          { repository: this.#requireRepository() },
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          await this.#reloadSaved();
          return;
        }
        this.#applyCareerOutcome(outcome);
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        this.#pendingSigning = null;
        this.#revealDraft = false;
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#draftError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
      } finally {
        if (!this.#isDisposed()) this.#busy = false;
      }
    })();
  }

  /** Declines every undrafted offer; the career continues unsigned in free agency. */
  declineUndrafted(): Promise<void> {
    if (this.#busy || this.#isDisposed()) return Promise.resolve();
    const universe = this.#snapshot?.universe ?? null;
    const careerSnapshot = this.#careerSnapshot;
    const career = careerSnapshot?.career ?? null;
    const draft = careerSnapshot?.draft ?? null;
    if (
      universe === null ||
      draft === null ||
      career === null ||
      career.status !== 'awaiting-signing'
    ) {
      return Promise.resolve();
    }
    const expectedRevision = universe.revision;
    this.#pendingDecline ??= {
      commandId: this.#commandIdOf(expectedRevision),
      declinedAtIso: this.#nowIso(),
    };
    const pending = this.#pendingDecline;
    this.#busy = true;
    this.#retryKind = 'decline';
    this.#draftError = null;
    return (async () => {
      try {
        const outcome = await declineHoopLegacyUndraftedProspect(
          {
            universeId: universe.universeId,
            expectedRevision,
            commandId: pending.commandId,
            draftId: draft.draftId,
            declinedAtIso: pending.declinedAtIso,
          },
          { repository: this.#requireRepository() },
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          this.#pendingDecline = null;
          await this.#reloadSaved();
          if (this.#isDisposed()) return;
          this.#retryKind = 'load';
          this.#draftError = {
            message:
              'This save changed while the decline was open. The latest offers are loaded; choose again.',
            recoverable: true,
          };
          return;
        }
        this.#applyCareerOutcome(outcome);
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        this.#pendingDecline = null;
        this.#revealDraft = false;
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#draftError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
      } finally {
        if (!this.#isDisposed()) this.#busy = false;
      }
    })();
  }

  async #commitFreeAgentSigning(offer: HoopLegacyFreeAgentOffer): Promise<void> {
    const universe = this.#careerSnapshot?.universe ?? null;
    if (universe === null) return;
    const expectedRevision = universe.revision;
    const commandId = this.#freeAgentCommandIdOf(offer.offerId, expectedRevision);
    const signedAtIso = this.#pendingFreeAgentSignedAtIso ?? this.#nowIso();
    this.#pendingFreeAgentOffer = offer;
    this.#pendingFreeAgentSignedAtIso = signedAtIso;
    this.#freeAgentOfferId = offer.offerId;
    this.#freeAgencyBusy = true;
    this.#freeAgencyError = null;
    this.#retryKind = 'freeAgency';
    try {
      const outcome = await signHoopLegacyFreeAgent(
        {
          universeId: universe.universeId,
          expectedRevision,
          commandId,
          offer,
          signedAtIso,
        },
        { repository: this.#requireRepository() },
      );
      if (this.#isDisposed()) return;
      if (outcome.kind === 'stale') {
        await this.#reloadSaved();
        if (this.#isDisposed()) return;
        this.#retryKind = 'load';
        this.#freeAgencyError = {
          message:
            'This save changed while the offer was open. The latest offers are loaded; choose again.',
          recoverable: true,
        };
        return;
      }
      this.#applyCareerOutcome({
        ...outcome,
        draft: this.#careerSnapshot?.draft ?? null,
        pendingSigning: null,
      });
      await this.#refreshJourney();
      if (this.#isDisposed()) return;
      this.#pendingFreeAgentOffer = null;
      this.#pendingFreeAgentSignedAtIso = null;
      this.#freeAgentCommand = null;
      this.#revealDraft = false;
      this.#retryKind = 'load';
    } catch (error) {
      if (this.#isDisposed()) return;
      this.#freeAgencyError = {
        message: errorMessageOf(error),
        recoverable: !(error instanceof SaveLoadError),
      };
    } finally {
      if (!this.#isDisposed()) this.#freeAgencyBusy = false;
    }
  }

  #freeAgentCommandIdOf(offerId: string, revision: number): CommandId {
    const cached = this.#freeAgentCommand;
    if (cached !== null && cached.offerId === offerId && cached.revision === revision) {
      return cached.commandId;
    }
    const commandId = this.#commandIdFor(revision);
    this.#freeAgentCommand = { offerId, revision, commandId };
    return commandId;
  }

  continueToCareer(): Promise<void> {
    if (this.#careerSnapshot?.career?.status !== 'active') return Promise.resolve();
    this.#revealDraft = false;
    if (this.#seasonSnapshot === null) return this.#refreshJourney();
    return Promise.resolve();
  }

  /** Starts the saved rotation trial, or no-ops when the state does not allow it. */
  startAudition(): Promise<void> {
    const snapshot = this.#opportunity;
    if (this.#busy || this.#isDisposed() || snapshot === null) return Promise.resolve();
    const read = hoopLegacyAuditionViewOf({
      snapshot,
      busy: false,
      error: null,
    });
    if (read === null || !read.canStart) return Promise.resolve();
    const expectedRevision = snapshot.universe.revision;
    this.#busy = true;
    this.#retryKind = 'auditionStart';
    this.#auditionError = null;
    return (async () => {
      try {
        const outcome = await startHoopLegacyRotationAudition(
          {
            universeId: snapshot.universe.universeId,
            expectedRevision,
            commandId: this.#commandIdOf(expectedRevision),
            committedAtIso: this.#nowIso(),
          },
          this.#seasonDependencies(),
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          this.#auditionError = {
            message: 'This save changed while the trial opened. Reload and try again.',
            recoverable: true,
          };
          await this.#reloadSaved();
          return;
        }
        this.#opportunity = outcome;
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#auditionError = { message: errorMessageOf(error), recoverable: true };
      } finally {
        if (!this.#isDisposed()) this.#busy = false;
      }
    })();
  }

  /** Reviews the saved trial with one of the decisions the committed evidence allows. */
  reviewAudition(
    decision: import('@hoop-rush/data-contracts').HoopLegacyAuditionVerdict,
  ): Promise<void> {
    const snapshot = this.#opportunity;
    if (this.#busy || this.#isDisposed() || snapshot === null) return Promise.resolve();
    const read = hoopLegacyAuditionViewOf({ snapshot, busy: false, error: null });
    if (
      read === null ||
      !read.canReview ||
      !read.allowedDecisions.some((entry) => entry.decision === decision)
    ) {
      return Promise.resolve();
    }
    const expectedRevision = snapshot.universe.revision;
    this.#pendingAuditionDecision = decision;
    this.#busy = true;
    this.#retryKind = 'auditionReview';
    this.#auditionError = null;
    return (async () => {
      try {
        const outcome = await reviewHoopLegacyRotationAudition(
          {
            universeId: snapshot.universe.universeId,
            expectedRevision,
            commandId: this.#commandIdOf(expectedRevision),
            decision,
            committedAtIso: this.#nowIso(),
          },
          this.#seasonDependencies(),
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          this.#auditionError = {
            message: 'This save changed while the review opened. Reload and try again.',
            recoverable: true,
          };
          await this.#reloadSaved();
          return;
        }
        this.#opportunity = outcome;
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        this.#pendingAuditionDecision = null;
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#auditionError = { message: errorMessageOf(error), recoverable: true };
      } finally {
        if (!this.#isDisposed()) this.#busy = false;
      }
    })();
  }

  /**
   * Commits one reply to the staff on this pregame stop. The approach, training,
   * Watch, and Simulate choices stay live; no extra stop is introduced.
   */
  respondPositionAssignment(response: HoopLegacyPositionResponse): Promise<void> {
    const read = this.#positionAssignment;
    if (this.#busy || this.#isDisposed() || read === null) return Promise.resolve();
    const offer = read.offer;
    if (
      read.status !== 'pending' ||
      offer === null ||
      !read.canRespond ||
      !read.allowedResponses.includes(response)
    ) {
      return Promise.resolve();
    }
    const expectedRevision = read.universe.revision;
    const decisionId = this.#seasonSnapshot?.pendingDecision?.decisionId ?? null;
    const selectedApproach = this.#selectedApproach;
    const selectedDevelopment = this.#selectedDevelopment;
    const developmentSkipped = this.#developmentSkipped;
    this.#pendingPositionResponse = response;
    this.#busy = true;
    this.#retryKind = 'position';
    this.#positionError = null;
    return (async () => {
      try {
        const outcome = await respondHoopLegacyPositionAssignment(
          {
            universeId: read.universe.universeId,
            expectedRevision,
            commandId: this.#commandIdOf(expectedRevision),
            offerId: offer.offerId,
            response,
            committedAtIso: this.#nowIso(),
          },
          this.#seasonDependencies(),
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          await this.#reloadSaved();
          if (this.#isDisposed()) return;
          this.#pendingPositionResponse = response;
          this.#positionError = {
            message: 'This save changed while the reply was saved. Reload and try again.',
            recoverable: true,
          };
          return;
        }
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        if (
          decisionId !== null &&
          this.#seasonSnapshot?.pendingDecision?.decisionId === decisionId
        ) {
          this.#selectedApproach = selectedApproach;
          this.#selectedDevelopment = selectedDevelopment;
          this.#developmentSkipped = developmentSkipped;
        }
        this.#pendingPositionResponse = null;
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#positionError = { message: errorMessageOf(error), recoverable: true };
      } finally {
        if (!this.#isDisposed()) this.#busy = false;
      }
    })();
  }

  simulateCareer(): Promise<void> {
    return this.#advance('career');
  }

  nextGame(): Promise<void> {
    return this.#advance('next');
  }

  setOffseasonPlan(planId: HoopLegacyOffseasonPlanId | null): void {
    if (this.#busy || this.#offseasonBusy) return;
    this.#selectedPlanId = planId;
    this.#offseasonError = null;
  }

  toggleCustomFocus(rating: HoopLegacyRiseRatingKeyFacts): void {
    if (this.#busy || this.#offseasonBusy) return;
    if (this.#selectedPlanId !== 'custom') return;
    const existing = this.#customFocus.indexOf(rating);
    if (existing >= 0) {
      this.#customFocus = this.#customFocus.filter((candidate) => candidate !== rating);
    } else if (this.#customFocus.length < 3) {
      this.#customFocus = [...this.#customFocus, rating];
    }
    this.#offseasonError = null;
  }

  dismissCamp(): void {
    this.#campDismissed = true;
  }

  setDevelopmentFocus(focus: HoopLegacyDevelopmentFocus | null): void {
    if (this.#busy || this.#offseasonBusy) return;
    this.#developmentFocus = focus;
    this.#offseasonError = null;
  }

  setUpgradeFocus(focus: HoopLegacyDevelopmentFocus | null): void {
    if (this.#busy || this.#offseasonBusy) return;
    this.#upgradeFocus = focus;
    this.#offseasonError = null;
  }

  setUpgradePoints(points: number): void {
    if (this.#busy || this.#offseasonBusy) return;
    if (!Number.isFinite(points)) return;
    const max = this.#maxUpgradePointsOf();
    this.#upgradePoints = Math.max(0, Math.min(max, Math.round(points)));
    this.#offseasonError = null;
  }

  setContractChoice(choice: HoopLegacyCareerContractChoice): void {
    if (this.#busy || this.#offseasonBusy) return;
    this.#contractChoice = choice;
    this.#offseasonError = null;
  }

  setVoluntaryRetirement(retire: boolean): void {
    if (this.#busy || this.#offseasonBusy) return;
    this.#voluntaryRetirement = retire;
    this.#offseasonError = null;
  }

  setFreeAgentOffer(offerId: string): void {
    if (this.#busy || this.#freeAgencyBusy) return;
    const offers = this.#careerSnapshot?.pendingFreeAgency?.offers ?? [];
    if (!offers.some((offer) => offer.offerId === offerId)) return;
    this.#freeAgentOfferId = offerId;
    this.#freeAgencyError = null;
  }

  signFreeAgent(): Promise<void> {
    if (this.#busy || this.#freeAgencyBusy || this.#isDisposed()) return Promise.resolve();
    const pending = this.#careerSnapshot?.pendingFreeAgency ?? null;
    const offer =
      pending?.offers.find((candidate) => candidate.offerId === this.#freeAgentOfferId) ?? null;
    if (offer === null) {
      this.#freeAgencyError = {
        message: 'Select the offer you want to accept.',
        recoverable: true,
      };
      return Promise.resolve();
    }
    return this.#commitFreeAgentSigning(offer);
  }

  selectUnsignedRecoveryTeam(franchiseId: string): void {
    if (this.#busy || this.#unsignedRecoveryBusy) return;
    const snapshot = this.#unsignedRecovery;
    if (snapshot === null) return;
    if (!snapshot.openings.some((opening) => opening.franchiseId === franchiseId)) return;
    this.#selectedRecoveryFranchiseId = franchiseId;
    this.#unsignedRecoveryError = null;
  }

  selectUnsignedRecoveryFocus(rating: HoopLegacyRiseRatingKeyFacts): void {
    if (this.#busy || this.#unsignedRecoveryBusy) return;
    const snapshot = this.#unsignedRecovery;
    if (snapshot === null) return;
    if (!this.#recoveryFocusValidOf(snapshot, rating)) return;
    this.#selectedRecoveryFocus = rating;
    this.#unsignedRecoveryError = null;
  }

  #recoveryFocusValidOf(
    snapshot: HoopLegacyUnsignedRecoverySnapshot,
    rating: HoopLegacyRiseRatingKeyFacts,
  ): boolean {
    const league = snapshot.universe.league;
    const career = snapshot.career;
    if (league?.version !== 2 || career === null) return false;
    const state = league.freeAgents.find(
      (candidate) => candidate.player.playerId === career.controlledPlayerId,
    );
    if (state === undefined) return false;
    const cap = state.developmentCaps?.[rating] ?? 99;
    return state.player.ratings[rating] < cap;
  }

  /** Takes one saved tryout; a retry reuses the same command and timestamp. */
  attemptUnsignedRecovery(): Promise<void> {
    if (this.#busy || this.#unsignedRecoveryBusy || this.#isDisposed()) return Promise.resolve();
    const snapshot = this.#unsignedRecovery;
    if (snapshot === null || snapshot.player === null || !snapshot.canAttempt) {
      return Promise.resolve();
    }
    const view = hoopLegacyUnsignedRecoveryViewOf({
      snapshot,
      manifest: this.#manifest,
      selectedFranchiseId: this.#selectedRecoveryFranchiseId,
      selectedFocusRating: this.#selectedRecoveryFocus,
      seasonStage: this.#seasonSnapshot?.stage ?? null,
      busy: false,
      error: null,
    });
    if (view === null || view.selectedFranchiseId === null || view.selectedFocusRating === null) {
      return Promise.resolve();
    }
    const franchiseId = view.selectedFranchiseId;
    const focusRating = view.selectedFocusRating;
    const expectedRevision = snapshot.universe.revision;
    const pending = this.#pendingRecoveryAttempt;
    const attempt =
      pending !== null && pending.franchiseId === franchiseId && pending.focusRating === focusRating
        ? pending
        : {
            commandId: this.#commandIdFor(expectedRevision),
            franchiseId,
            focusRating,
            committedAtIso: this.#nowIso(),
          };
    this.#pendingRecoveryAttempt = attempt;
    this.#selectedRecoveryFranchiseId = franchiseId;
    this.#selectedRecoveryFocus = focusRating;
    this.#unsignedRecoveryBusy = true;
    this.#unsignedRecoveryError = null;
    this.#retryKind = 'unsignedRecovery';
    return (async () => {
      try {
        const outcome = await attemptHoopLegacyUnsignedRecovery(
          {
            universeId: snapshot.universe.universeId,
            expectedRevision,
            commandId: attempt.commandId,
            franchiseId: attempt.franchiseId,
            focusRating: attempt.focusRating,
            committedAtIso: attempt.committedAtIso,
          },
          { repository: this.#requireRepository() },
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          this.#pendingRecoveryAttempt = null;
          await this.#reloadSaved();
          if (this.#isDisposed()) return;
          this.#retryKind = 'load';
          this.#unsignedRecoveryError = {
            message:
              'This save changed while the tryout was open. The latest openings are loaded; choose again.',
            recoverable: true,
          };
          return;
        }
        this.#pendingRecoveryAttempt = null;
        this.#unsignedRecovery = {
          universe: outcome.universe,
          career: outcome.career,
          player: outcome.player,
          openings: outcome.openings,
          offers: outcome.offers,
          attempts: outcome.attempts,
          attemptsThisSeason: outcome.attemptsThisSeason,
          maxAttemptsPerSeason: outcome.maxAttemptsPerSeason,
          canAttempt: outcome.canAttempt,
          lastAttempt: outcome.lastAttempt,
        };
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#unsignedRecoveryError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
      } finally {
        if (!this.#isDisposed()) this.#unsignedRecoveryBusy = false;
      }
    })();
  }

  /** Moves the league calendar on while unsigned: simulate, or roll the season over. */
  advanceLeagueWhileUnsigned(): Promise<void> {
    if (this.#busy || this.#unsignedRecoveryBusy || this.#isDisposed()) return Promise.resolve();
    if (this.#careerSnapshot?.career?.status !== 'free-agent') return Promise.resolve();
    return this.#seasonSnapshot?.stage === 'complete'
      ? this.advanceOffseason()
      : this.simulateCareer();
  }

  selectCapBreakerGrant(grantId: string): void {
    if (this.#busy || this.#capBreakersBusy) return;
    const grants = this.#capBreakers?.grants ?? [];
    if (!grants.some((grant) => grant.grantId === grantId && grant.spent === null)) return;
    this.#selectedCapGrantId = grantId;
    this.#capBreakersError = null;
  }

  selectCapBreakerRating(rating: HoopLegacyRiseRatingKeyFacts): void {
    if (this.#busy || this.#capBreakersBusy) return;
    const caps = this.#capBreakers?.caps ?? null;
    if (caps === null || caps[rating] >= 99) return;
    this.#selectedCapRating = rating;
    this.#capBreakersError = null;
  }

  #capBreakerCommandId(kind: 'claim' | 'spend', revision: number): CommandId {
    const key = `${kind}:${String(revision)}`;
    let commandId = this.#capBreakerCommands.get(key);
    if (commandId === undefined) {
      commandId = this.#commandIdFor(revision);
      this.#capBreakerCommands.set(key, commandId);
    }
    return commandId;
  }

  #spendableRatingOf(
    caps: NonNullable<HoopLegacyCapBreakerSnapshot['caps']>,
  ): HoopLegacyRiseRatingKeyFacts | null {
    const entry = Object.entries(caps).find(([, cap]) => cap < 99);
    return entry === undefined ? null : (entry[0] as HoopLegacyRiseRatingKeyFacts);
  }

  /** Claims the breaker the saved completed season actually qualified for. */
  claimCapBreaker(): Promise<void> {
    if (this.#busy || this.#capBreakersBusy || this.#isDisposed()) return Promise.resolve();
    const snapshot = this.#capBreakers;
    const universe = this.#snapshot?.universe ?? null;
    const caps = snapshot?.caps ?? null;
    const earned = snapshot?.earned ?? null;
    if (
      universe === null ||
      caps === null ||
      earned === null ||
      earned.alreadyGranted ||
      earned.qualification.activity === null
    ) {
      return Promise.resolve();
    }
    const expectedRevision = universe.revision;
    const commandId = this.#capBreakerCommandId('claim', expectedRevision);
    const committedAtIso = this.#nowIso();
    this.#capBreakersBusy = true;
    this.#capBreakersError = null;
    this.#capBreakersResult = null;
    this.#retryKind = 'capBreakers';
    this.#pendingCapBreakerAction = 'claim';
    return (async () => {
      try {
        const outcome = await claimHoopLegacyEarnedCapBreaker(
          {
            universeId: universe.universeId,
            expectedRevision,
            commandId,
            seasonKey: earned.seasonKey,
            committedAtIso,
          },
          { repository: this.#requireRepository() },
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          await this.#reloadSaved();
          if (this.#isDisposed()) return;
          this.#retryKind = 'load';
          this.#capBreakersError = {
            message:
              'This save changed while the breaker was open. The latest state is loaded; claim again.',
            recoverable: true,
          };
          return;
        }
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        if (outcome.kind !== 'committed' && outcome.kind !== 'replayed') return;
        this.#capBreakersResult = `Earned · ${outcome.receipt.label} One breaker is ready to spend.`;
        this.#pendingCapBreakerAction = null;
        this.#retryKind = 'load';
      } catch (error) {
        if (!this.#isDisposed()) {
          this.#capBreakersError = {
            message: errorMessageOf(error),
            recoverable: !(error instanceof SaveLoadError),
          };
        }
      } finally {
        if (!this.#isDisposed()) this.#capBreakersBusy = false;
      }
    })();
  }

  /** Spends one saved grant on a single cap below the ceiling, never a rating. */
  spendCapBreaker(): Promise<void> {
    if (this.#busy || this.#capBreakersBusy || this.#isDisposed()) return Promise.resolve();
    const snapshot = this.#capBreakers;
    const universe = this.#snapshot?.universe ?? null;
    const caps = snapshot?.caps ?? null;
    if (universe === null || snapshot === null || caps === null) return Promise.resolve();
    const grantId =
      this.#selectedCapGrantId ??
      snapshot.grants.find((grant) => grant.spent === null)?.grantId ??
      null;
    const rating = this.#selectedCapRating ?? this.#spendableRatingOf(caps);
    if (grantId === null || rating === null) return Promise.resolve();
    const expectedRevision = universe.revision;
    const commandId = this.#capBreakerCommandId('spend', expectedRevision);
    const committedAtIso = this.#nowIso();
    this.#capBreakersBusy = true;
    this.#capBreakersError = null;
    this.#capBreakersResult = null;
    this.#retryKind = 'capBreakers';
    this.#pendingCapBreakerAction = 'spend';
    return (async () => {
      try {
        const outcome = await spendHoopLegacyCapBreaker(
          {
            universeId: universe.universeId,
            expectedRevision,
            commandId,
            grantId,
            rating,
            committedAtIso,
          },
          { repository: this.#requireRepository() },
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          await this.#reloadSaved();
          if (this.#isDisposed()) return;
          this.#retryKind = 'load';
          this.#capBreakersError = {
            message:
              'This save changed while the breaker was open. The latest state is loaded; choose again.',
            recoverable: true,
          };
          return;
        }
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        if (outcome.kind !== 'committed' && outcome.kind !== 'replayed') return;
        this.#capBreakersResult = `${hoopLegacyRatingLabelOf(rating)} cap ${String(outcome.receipt.capBefore)} → ${String(outcome.receipt.capAfter)}. Current ${String(outcome.receipt.current)} and ${String(outcome.receipt.overall)} OVR unchanged.`;
        this.#pendingCapBreakerAction = null;
        this.#retryKind = 'load';
      } catch (error) {
        if (!this.#isDisposed()) {
          this.#capBreakersError = {
            message: errorMessageOf(error),
            recoverable: !(error instanceof SaveLoadError),
          };
        }
      } finally {
        if (!this.#isDisposed()) this.#capBreakersBusy = false;
      }
    })();
  }

  setCareerPlaystyleTendency(key: HoopLegacyPlaystyleTendencyKey, value: number): void {
    if (this.#busy || this.#playstyleBusy) return;
    if (!Number.isFinite(value)) return;
    const control = this.#playstyle?.controls.find((entry) => entry.key === key);
    if (control === undefined || control.value === null) return;
    this.#playstyleDraft = {
      ...this.#playstyleDraft,
      [key]: Math.min(100, Math.max(0, Math.round(value))),
    };
    this.#playstyleError = null;
  }

  clearCareerPlaystyleTendency(key: HoopLegacyPlaystyleTendencyKey): void {
    if (this.#busy || this.#playstyleBusy) return;
    const saved = this.#playstyle?.controls.find((entry) => entry.key === key)?.value ?? null;
    if (saved === null) return;
    this.#playstyleDraft = { ...this.#playstyleDraft, [key]: saved };
    this.#playstyleError = null;
  }

  #playstyleDraftOf(
    snapshot: HoopLegacyPlaystyleSnapshot,
  ): Partial<Record<HoopLegacyPlaystyleTendencyKey, number>> {
    const draft: Partial<Record<HoopLegacyPlaystyleTendencyKey, number>> = {};
    for (const control of snapshot.controls) {
      if (control.value !== null) draft[control.key] = control.value;
    }
    return draft;
  }

  #playstyleAttemptOf(revision: number): { commandId: CommandId; committedAtIso: string } {
    let attempt = this.#playstyleCommands.get(revision);
    if (attempt === undefined) {
      attempt = {
        commandId: this.#commandIdFor(revision),
        committedAtIso: this.#nowIso(),
      };
      this.#playstyleCommands.set(revision, attempt);
    }
    return attempt;
  }

  /**
   * Restores the active pregame stop after a journey refresh: the refresh
   * clears transient selections, but a style save never consumes the pending
   * decision, so a still-offered approach, skill pick, or free-agent offer
   * keeps its selection. Anything the new save no longer offers stays cleared.
   */
  #restoreActiveStops(preserved: {
    readonly approach: HoopLegacyApproachChoice | null;
    readonly development: HoopLegacyRiseRatingKeyFacts | null;
    readonly developmentSkipped: boolean;
    readonly freeAgentOfferId: string | null;
  }): void {
    const decision = this.#seasonSnapshot?.pendingDecision ?? null;
    if (
      preserved.approach !== null &&
      decision !== null &&
      decision.options.includes(preserved.approach)
    ) {
      this.#selectedApproach = preserved.approach;
    }
    const offer = this.#seasonSnapshot?.pendingDevelopment ?? null;
    if (offer !== null && preserved.developmentSkipped) {
      this.#selectedDevelopment = null;
      this.#developmentSkipped = true;
    } else if (
      offer !== null &&
      preserved.development !== null &&
      offer.options.some((option) => option.rating === preserved.development)
    ) {
      this.#selectedDevelopment = preserved.development;
      this.#developmentSkipped = false;
    }
    const offers = this.#careerSnapshot?.pendingFreeAgency?.offers ?? [];
    if (
      preserved.freeAgentOfferId !== null &&
      offers.some((offer) => offer.offerId === preserved.freeAgentOfferId)
    ) {
      this.#freeAgentOfferId = preserved.freeAgentOfferId;
    }
  }

  /**
   * Saves the Player panel's style dials as absolute tendencies on the live
   * controlled athlete. Ratings, caps, role, and overall never move, and the
   * draft facts are history. The application reports back `committed`,
   * `replayed`, `unchanged`, `ineligible`, or `stale`; each outcome is shown
   * in the panel instead of a generic failure.
   */
  savePlaystyle(): Promise<void> {
    if (this.#busy || this.#playstyleBusy || this.#isDisposed()) return Promise.resolve();
    const snapshot = this.#playstyle;
    const universe = this.#snapshot?.universe ?? null;
    if (snapshot === null || universe === null || snapshot.tendencies === null) {
      return Promise.resolve();
    }
    const tendencies: Partial<Record<HoopLegacyPlaystyleTendencyKey, number>> = {};
    for (const control of snapshot.controls) {
      const value = this.#playstyleDraft[control.key] ?? control.value;
      if (value !== null) tendencies[control.key] = value;
    }
    if (Object.keys(tendencies).length === 0) return Promise.resolve();
    const expectedRevision = universe.revision;
    const attempt = this.#playstyleAttemptOf(expectedRevision);
    const preserved = {
      approach: this.#selectedApproach,
      development: this.#selectedDevelopment,
      developmentSkipped: this.#developmentSkipped,
      freeAgentOfferId: this.#freeAgentOfferId,
    };
    this.#playstyleBusy = true;
    this.#playstyleError = null;
    this.#playstyleResult = null;
    this.#retryKind = 'playstyle';
    return (async () => {
      try {
        const outcome = await updateHoopLegacyPlaystyle(
          {
            universeId: universe.universeId,
            expectedRevision,
            commandId: attempt.commandId,
            tendencies,
            committedAtIso: attempt.committedAtIso,
          },
          { repository: this.#requireRepository() },
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          await this.#reloadSaved();
          if (this.#isDisposed()) return;
          this.#restoreActiveStops(preserved);
          this.#retryKind = 'load';
          this.#playstyleError = {
            message:
              'This save changed while the play style was open. The latest style is loaded; set it again and save.',
            recoverable: true,
          };
          return;
        }
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        this.#restoreActiveStops(preserved);
        if (outcome.kind === 'ineligible') {
          this.#playstyleError = { message: outcome.reason, recoverable: false };
          this.#retryKind = 'load';
          return;
        }
        if (outcome.kind === 'unchanged') {
          this.#playstyleResult =
            'No change saved — your play style already matches these values. Ratings, caps, and OVR are unchanged.';
          this.#retryKind = 'load';
          return;
        }
        const changes = Object.entries(outcome.receipt.tendenciesAfter)
          .map(([key, after]) => {
            const before = outcome.receipt.tendenciesBefore[key as HoopLegacyPlaystyleTendencyKey];
            const label = outcome.controls.find((control) => control.key === key)?.label ?? key;
            return `${label} ${String(before)} → ${String(after)}`;
          })
          .join('; ');
        this.#playstyleResult = `Play style saved${changes.length > 0 ? ` · ${changes}` : ''}. Ratings, caps, and ${String(outcome.receipt.overall)} OVR unchanged; the new style applies from your next game.`;
        this.#retryKind = 'load';
      } catch (error) {
        if (!this.#isDisposed()) {
          this.#playstyleError = {
            message: errorMessageOf(error),
            recoverable: !(error instanceof SaveLoadError),
          };
        }
      } finally {
        if (!this.#isDisposed()) this.#playstyleBusy = false;
      }
    })();
  }

  selectHistorySeason(seasonKey: string | null): Promise<void> {
    if (this.#historyBusy) return Promise.resolve();
    if (seasonKey === this.#selectedHistorySeasonKey && this.#seasonHistory !== null) {
      return Promise.resolve();
    }
    this.#selectedHistorySeasonKey = seasonKey;
    if (seasonKey === null) {
      this.#seasonHistory = null;
      this.#historyError = null;
      return Promise.resolve();
    }
    this.#historyBusy = true;
    this.#historyError = null;
    return (async () => {
      try {
        const history = await openHoopLegacySeasonHistory(
          {
            universeId: this.#universeId,
            seasonKey,
            offset: Math.max(0, HOOP_LEGACY_SEASON_FIXTURE_COUNT - 12),
            limit: 12,
          },
          this.#seasonDependencies(),
        );
        if (this.#isDisposed()) return;
        this.#seasonHistory = history;
      } catch (error) {
        if (!this.#isDisposed()) {
          this.#historyError = {
            message: errorMessageOf(error),
            recoverable: !(error instanceof SaveLoadError),
          };
        }
      } finally {
        if (!this.#isDisposed()) this.#historyBusy = false;
      }
    })();
  }

  advanceOffseason(): Promise<void> {
    if (this.#busy || this.#offseasonBusy || this.#isDisposed()) return Promise.resolve();
    // Unsigned careers roll over with a null career payload below; the league
    // ages the athlete and rebuilds the market for the new season.
    const season = this.#seasonSnapshot;
    const universe = season?.universe ?? null;
    const career = universe?.career ?? null;
    if (season === null || universe === null || season.stage !== 'complete') {
      return Promise.resolve();
    }
    const active = career !== null && career.status === 'active';
    if (active && this.#selectedPlanId === 'custom' && this.#customFocus.length === 0) {
      return Promise.resolve();
    }
    const completedSeasonKey = universe.seasonKey;
    const player = active
      ? hoopLegacyControlledPlayerStateOf(universe, career, this.#careerSnapshot?.draft ?? null)
      : null;
    const maxUpgradePoints = player === null ? 0 : Math.min(12, player.bankedDevelopmentPoints);
    const upgradePoints =
      this.#upgradeFocus === null
        ? 0
        : Math.max(0, Math.min(maxUpgradePoints, Math.round(this.#upgradePoints)));
    const contractApplicable =
      player?.contractYearsRemaining !== null &&
      player?.contractYearsRemaining !== undefined &&
      player.contractYearsRemaining <= 1;
    this.#offseasonBusy = true;
    this.#offseasonError = null;
    this.#retryKind = 'offseason';
    return (async () => {
      try {
        const outcome = await advanceHoopLegacyOffseason(
          {
            universeId: universe.universeId,
            expectedRevision: universe.revision,
            expectedSeasonKey: universe.seasonKey,
            commandId: this.#commandIdOf(universe.revision),
            committedAtIso: this.#nowIso(),
            career: active
              ? {
                  voluntaryRetirement: this.#voluntaryRetirement,
                  developmentPlan:
                    this.#developmentFocus === null ? null : { focus: this.#developmentFocus },
                  plan: this.#planSelectionOf(),
                  manualUpgrade:
                    this.#upgradeFocus === null || upgradePoints <= 0
                      ? null
                      : { focus: this.#upgradeFocus, points: upgradePoints },
                  contractChoice: contractApplicable ? (this.#contractChoice ?? 're-sign') : null,
                }
              : null,
            trades: [],
            waivers: [],
          },
          this.#seasonDependencies(),
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          await this.#reloadSaved();
          return;
        }
        if (outcome.trainingCamp !== null) {
          this.#camp = { seasonKey: completedSeasonKey, outcome: outcome.trainingCamp };
          this.#campDismissed = false;
        }
        this.#resetOffseasonChoices();
        this.#seasonSummary = null;
        this.#lastChoice = null;
        this.#selectedApproach = null;
        this.#resetDevelopmentChoice();
        this.#playback = null;
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        await this.#loadCareerHistoryIfNeeded();
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#offseasonError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
      } finally {
        if (!this.#isDisposed()) this.#offseasonBusy = false;
      }
    })();
  }

  pauseSimulation(): void {
    if (this.#simulating) this.#pauseRequested = true;
  }

  selectApproach(approach: HoopLegacyApproachChoice): void {
    if (this.#busy) return;
    const decision = this.#seasonSnapshot?.pendingDecision ?? null;
    if (decision === null || !decision.options.includes(approach)) return;
    this.#selectedApproach = approach;
    this.#actionError = null;
  }

  /**
   * Picks one queued skill or explicitly skips the offer. Null is a valid
   * skip: the approach decision still commits and no extra stop is added.
   */
  selectDevelopment(rating: HoopLegacyRiseRatingKeyFacts | null): void {
    if (this.#busy) return;
    const offer = this.#seasonSnapshot?.pendingDevelopment ?? null;
    if (offer === null) return;
    if (rating !== null && !offer.options.some((option) => option.rating === rating)) return;
    this.#selectedDevelopment = rating;
    this.#developmentSkipped = rating === null;
    this.#actionError = null;
  }

  simulateDecision(): Promise<void> {
    return this.#runChoice('simulate');
  }

  watchDecision(): Promise<void> {
    return this.#runChoice('watch');
  }

  dismissPlayback(): void {
    this.#playback = null;
  }

  retry(): Promise<void> {
    if (
      this.#busy ||
      this.#freeAgencyBusy ||
      this.#capBreakersBusy ||
      this.#unsignedRecoveryBusy ||
      this.#playstyleBusy
    ) {
      return Promise.resolve();
    }
    if (this.#retryKind === 'create') return this.continueFromSetup();
    if (this.#retryKind === 'career') return this.startCareer();
    if (this.#retryKind === 'sign' && this.#pendingSigning !== null) {
      const pending = this.#pendingSigning;
      return this.signUndrafted(pending.franchiseId, pending.contractKind);
    }
    if (this.#retryKind === 'decline') return this.declineUndrafted();
    if (this.#retryKind === 'unsignedRecovery') return this.attemptUnsignedRecovery();
    if (this.#retryKind === 'freeAgency' && this.#pendingFreeAgentOffer !== null) {
      return this.#commitFreeAgentSigning(this.#pendingFreeAgentOffer);
    }
    if (this.#retryKind === 'season') return this.simulateCareer();
    if (this.#retryKind === 'next') return this.nextGame();
    if (this.#retryKind === 'decision') return this.simulateDecision();
    if (this.#retryKind === 'watch') return this.watchDecision();
    if (this.#retryKind === 'auditionStart') return this.startAudition();
    if (this.#retryKind === 'auditionReview' && this.#pendingAuditionDecision !== null) {
      return this.reviewAudition(this.#pendingAuditionDecision);
    }
    if (this.#retryKind === 'position' && this.#pendingPositionResponse !== null) {
      return this.respondPositionAssignment(this.#pendingPositionResponse);
    }
    if (this.#retryKind === 'offseason') return this.advanceOffseason();
    if (this.#retryKind === 'capBreakers') {
      if (this.#pendingCapBreakerAction === 'claim') return this.claimCapBreaker();
      if (this.#pendingCapBreakerAction === 'spend') return this.spendCapBreaker();
    }
    if (this.#retryKind === 'playstyle') return this.savePlaystyle();
    return this.load();
  }

  dispose(): void {
    this.#disposed = true;
    this.#worker?.dispose();
    this.#worker = null;
  }

  #canAdvance(): boolean {
    const season = this.#seasonSnapshot;
    // An unsigned free agent may still move the league calendar on; the saved
    // offers and tryouts stay on the save until a signing replaces them.
    return season !== null && season.stage !== 'complete' && season.pendingDecision === null;
  }

  #advance(mode: 'career' | 'next'): Promise<void> {
    if (this.#busy || this.#isDisposed() || !this.#canAdvance()) return Promise.resolve();
    this.#busy = true;
    this.#simulating = true;
    this.#pauseRequested = false;
    this.#actionError = null;
    this.#retryKind = mode === 'career' ? 'season' : 'next';
    return (async () => {
      try {
        await this.#ensureHealthProfiles();
        for (let step = 0; step < 200; step += 1) {
          if (this.#isDisposed()) return;
          const season = this.#seasonSnapshot;
          if (season === null || !this.#canAdvance()) break;
          const universe = season.universe;
          const dependencies = this.#seasonDependencies();
          if (season.stage === 'regular-season') {
            const outcome = await advanceHoopLegacySeason(
              {
                universeId: universe.universeId,
                expectedRevision: universe.revision,
                expectedFixtureIndex: universe.nextFixtureIndex,
                commandId: this.#commandIdOf(universe.revision),
                maxFixtures: 64,
                committedAtIso: this.#nowIso(),
              },
              dependencies,
            );
            if (this.#isDisposed()) return;
            if (outcome.kind === 'stale') {
              await this.#reloadSaved();
              break;
            }
            this.#applySeasonOutcome(outcome);
          } else {
            const outcome = await advanceHoopLegacyPlayoffs(
              {
                universeId: universe.universeId,
                expectedRevision: universe.revision,
                expectedPlayoffGames: season.playoffGamesPlayed,
                commandId: this.#commandIdOf(universe.revision),
                maxGames: 30,
                committedAtIso: this.#nowIso(),
              },
              dependencies,
            );
            if (this.#isDisposed()) return;
            if (outcome.kind === 'stale') {
              await this.#reloadSaved();
              break;
            }
            this.#applySeasonOutcome(outcome);
          }
          const current = this.#seasonSnapshot;
          if (current === null) break;
          if (current.stage === 'complete') {
            await this.#loadSummary();
            await this.#loadCareerHistoryIfNeeded();
            break;
          }
          if (current.pendingDecision !== null) break;
          if (mode === 'next') break;
          if (this.#pauseRequested) break;
        }
        await this.#refreshJourney();
        await this.#refreshSeasonDestinationIfShown();
        await this.#refreshPostseasonIfShown();
      } catch (error) {
        if (!this.#isDisposed()) {
          this.#actionError = {
            message: errorMessageOf(error),
            recoverable: !(error instanceof SaveLoadError),
          };
        }
      } finally {
        if (!this.#isDisposed()) {
          this.#busy = false;
          this.#simulating = false;
          this.#pauseRequested = false;
        }
      }
    })();
  }

  #runChoice(mode: ChoiceMode): Promise<void> {
    if (this.#busy || this.#isDisposed()) return Promise.resolve();
    const season = this.#seasonSnapshot;
    const decision = season?.pendingDecision ?? null;
    if (season === null || decision === null) return Promise.resolve();
    const approach =
      this.#selectedApproach !== null && decision.options.includes(this.#selectedApproach)
        ? this.#selectedApproach
        : null;
    if (approach === null) {
      this.#actionError = {
        message: 'Choose how you want to play before this game.',
        recoverable: true,
      };
      return Promise.resolve();
    }
    const universe = season.universe;
    const expectedRevision = universe.revision;
    const offer = season.pendingDevelopment;
    const picked =
      decision.phase === 'regular-season' &&
      offer !== null &&
      this.#selectedDevelopment !== null &&
      !this.#developmentSkipped &&
      offer.options.some((option) => option.rating === this.#selectedDevelopment)
        ? { offerId: offer.offerId, rating: this.#selectedDevelopment }
        : null;
    const command = {
      universeId: universe.universeId,
      expectedRevision,
      commandId: this.#commandIdOf(expectedRevision),
      decisionId: decision.decisionId,
      approach,
      ...(picked === null ? {} : { development: picked }),
      committedAtIso: this.#nowIso(),
    };
    this.#busy = true;
    this.#simulating = false;
    this.#actionError = null;
    this.#retryKind = mode === 'watch' ? 'watch' : 'decision';
    return (async () => {
      try {
        await this.#ensureHealthProfiles();
        let watched: WatchedFacts | null = null;
        if (mode === 'watch') {
          try {
            watched = await this.#watchFacts(universe, decision, approach);
          } catch (error) {
            const message = errorMessageOf(error);
            if (message.toLowerCase().includes('forfeit')) {
              this.#retryKind = 'decision';
              this.#actionError = {
                message:
                  'This game is a forfeit because a team cannot field five available players. Simulate the game to record the 2–0 result.',
                recoverable: true,
              };
              return;
            }
            throw error;
          }
        }
        if (this.#isDisposed()) return;
        const outcome = await submitHoopLegacyPregameChoice(
          command,
          watched === null ? this.#seasonDependencies() : this.#watchedDependencies(watched),
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          await this.#reloadSaved();
          await this.#refreshSeasonDestinationIfShown();
          await this.#refreshPostseasonIfShown();
          return;
        }
        this.#applySeasonOutcome(outcome);
        this.#selectedApproach = null;
        this.#resetDevelopmentChoice();
        this.#lastChoice = await this.#lastChoiceOf(outcome.receipt);
        if (watched !== null) this.#playback = watched.playback;
        await this.#refreshJourney();
        if (this.#isDisposed()) return;
        if (this.#seasonSnapshot?.stage === 'complete') {
          await this.#loadCareerHistoryIfNeeded();
        }
        await this.#refreshSeasonDestinationIfShown();
        await this.#refreshPostseasonIfShown();
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#actionError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
      } finally {
        if (!this.#isDisposed()) {
          this.#busy = false;
          this.#simulating = false;
        }
      }
    })();
  }

  async #watchFacts(
    universe: HoopLegacyUniverse,
    decision: HoopLegacyPregameDecision,
    approach: HoopLegacyApproachChoice,
  ): Promise<WatchedFacts> {
    if (decision.phase === 'regular-season') {
      if (decision.scheduleOrder === null) {
        throw new Error('hoop legacy: the pending decision is missing its fixture');
      }
      const fixture = universe.fixtures[decision.scheduleOrder];
      if (fixture === undefined) {
        throw new Error('hoop legacy: the pending decision lost its scheduled fixture');
      }
      const storedHealth = this.#seasonSnapshot?.health;
      const health =
        storedHealth === undefined
          ? undefined
          : await hoopLegacyRegularHealthAtCursor({
              universe,
              health: storedHealth,
              repository: this.#requireRepository(),
            });
      const request = buildHoopLegacySeasonFixtureRequest({
        universe,
        fixture,
        approach,
        ...(health === undefined ? {} : { health }),
        ...(this.#injuryProfiles === null ? {} : { injuryProfiles: this.#injuryProfiles }),
      });
      const watched = await this.#runner().simulateWatchedFixture(request);
      const applied = hoopLegacyAppliedApproachForRequest(request);
      if (applied === null) {
        throw new Error('hoop legacy: the watched fixture did not resolve an approach plan');
      }
      return {
        kind: 'regular',
        fixtureId: fixture.fixtureId,
        facts: watched.facts,
        playback: watched.playback,
        applied,
      };
    }
    const plan = hoopLegacyPlayoffPlanOfDecision(universe, decision);
    const health = this.#seasonSnapshot?.health;
    const previousPlayoffGames = await this.#requireRepository().listPlayoffGames(
      universe.universeId,
      universe.seasonKey,
    );
    const request = buildHoopLegacyPlayoffFixtureRequest({
      universe,
      plan,
      approach,
      playoffGameIndex: this.#seasonSnapshot?.playoffGamesPlayed ?? 0,
      ...(health === undefined ? {} : { health }),
      previousPlayoffGames,
      ...(this.#injuryProfiles === null ? {} : { injuryProfiles: this.#injuryProfiles }),
    });
    const watched = await this.#runner().simulateWatchedPlayoffFixture(request);
    return {
      kind: 'playoff',
      fixtureId: plan.gameId,
      facts: watched.facts,
      playback: watched.playback,
      applied: null,
    };
  }

  #watchedDependencies(watched: WatchedFacts): HoopLegacySeasonDependencies {
    const base = this.#seasonDependencies();
    return {
      ...base,
      simulateSeasonBatch: (request) => {
        if (
          watched.kind === 'regular' &&
          request.fixtures.length === 1 &&
          request.fixtures[0]?.fixture.fixtureId === watched.fixtureId
        ) {
          return Promise.resolve([
            {
              facts: watched.facts as HoopLegacyGameFacts,
              approach: watched.applied,
            },
          ]);
        }
        return base.simulateSeasonBatch(request);
      },
      simulatePlayoffFixture: (request) => {
        const pending = this.#seasonSnapshot?.pendingDecision ?? null;
        if (
          watched.kind === 'playoff' &&
          pending !== null &&
          request.plan.gameId === watched.fixtureId &&
          request.plan.round === pending.round &&
          request.plan.seriesSlot === pending.seriesSlot &&
          request.plan.gameOrdinal === pending.gameOrdinal
        ) {
          return Promise.resolve(watched.facts as HoopLegacyPlayoffGameFacts);
        }
        return base.simulatePlayoffFixture(request);
      },
    };
  }

  #seasonDependencies(): HoopLegacySeasonDependencies {
    return {
      repository: this.#requireRepository(),
      simulateSeasonBatch: (request) => this.#runner().simulateSeasonBatch(request),
      simulatePlayoffFixture: (request) => this.#runner().simulatePlayoffFixture(request),
      nowIso: this.#nowIso,
      ...(this.#injuryProfiles === null ? {} : { injuryProfiles: this.#injuryProfiles }),
    };
  }

  async #lastChoiceOf(
    receipt: HoopLegacyPregameChoiceReceipt,
  ): Promise<HoopLegacyChoiceOutcomeState> {
    const repository = this.#requireRepository();
    const facts =
      receipt.phase === 'regular-season'
        ? await repository.getGameFacts(receipt.universeId, receipt.fixtureId)
        : ((await repository.listPlayoffGames(receipt.universeId)).find(
            (game) => game.gameId === receipt.fixtureId,
          ) ?? null);
    if (facts === null) {
      throw new Error('hoop legacy: the committed choice is missing its game facts');
    }
    return hoopLegacyChoiceOutcomeOfFacts(facts, receipt.applied);
  }

  /**
   * Rebuilds the newest committed result for the controlled athlete after a
   * cold open. The last choice is transient, so it is recovered from the saved
   * cursor and game facts with one fact read and one season-scoped playoff list.
   */
  async #restoreLastChoice(): Promise<void> {
    const season = this.#seasonSnapshot;
    const universe = season?.universe ?? null;
    const franchiseId = universe?.career?.placement?.franchiseId ?? null;
    if (season === null || universe === null || franchiseId === null) return;
    const repository = this.#requireRepository();
    if (season.playoffGamesPlayed > 0) {
      const playoff = (await repository.listPlayoffGames(universe.universeId, universe.seasonKey))
        .filter(
          (game) => game.homeFranchiseId === franchiseId || game.awayFranchiseId === franchiseId,
        )
        .reduce<HoopLegacyPlayoffGameFacts | null>(
          (latest, game) => (latest === null || game.dayOffset >= latest.dayOffset ? game : latest),
          null,
        );
      if (this.#isDisposed()) return;
      if (playoff !== null) {
        this.#lastChoice = hoopLegacyChoiceOutcomeOfFacts(playoff, null);
        return;
      }
    }
    for (
      let order = Math.min(universe.nextFixtureIndex, universe.fixtures.length) - 1;
      order >= 0;
      order -= 1
    ) {
      const fixture = universe.fixtures[order];
      if (fixture === undefined) continue;
      if (fixture.homeFranchiseId !== franchiseId && fixture.awayFranchiseId !== franchiseId) {
        continue;
      }
      const facts = await repository.getGameFacts(universe.universeId, fixture.fixtureId);
      if (this.#isDisposed()) return;
      if (facts !== null && facts.seasonKey === universe.seasonKey) {
        this.#lastChoice = hoopLegacyChoiceOutcomeOfFacts(facts, null);
      }
      return;
    }
  }

  #applySeasonOutcome(outcome: HoopLegacySeasonSnapshot): void {
    this.#seasonSnapshot = {
      universe: outcome.universe,
      checkpoint: outcome.checkpoint,
      stage: outcome.stage,
      pendingDecision: outcome.pendingDecision,
      nextFixture: outcome.nextFixture,
      regularSeasonGamesPlayed: outcome.regularSeasonGamesPlayed,
      playoffGamesPlayed: outcome.playoffGamesPlayed,
      summaryId: outcome.summaryId,
      pendingDevelopment: outcome.pendingDevelopment,
      lastDevelopment: outcome.lastDevelopment,
    };
    this.#snapshot = {
      universe: outcome.universe,
      nextFixture: outcome.nextFixture,
      latestFacts: this.#snapshot?.latestFacts ?? null,
    };
  }

  async #loadSummary(): Promise<void> {
    const season = this.#seasonSnapshot;
    if (season === null || season.summaryId === null) {
      this.#seasonSummary = null;
      return;
    }
    const summary = await openHoopLegacySeasonSummary(
      { universeId: this.#universeId, seasonKey: season.universe.seasonKey },
      this.#seasonDependencies(),
    );
    if (this.#isDisposed()) return;
    this.#seasonSummary = summary;
  }

  async #readJourney(snapshot: Awaited<ReturnType<typeof openHoopLegacyUniverse>>) {
    if (snapshot === null) {
      return {
        snapshot: null,
        careerSnapshot: null,
        season: null,
        summary: null,
        statLine: null,
        plans: null,
        positionAssignment: null,
        unsignedRecovery: null,
        playstyle: null,
      };
    }
    const careerSnapshot = await this.#openCareer();
    if (careerSnapshot?.career == null || careerSnapshot.career.status === 'awaiting-signing') {
      return {
        snapshot,
        careerSnapshot,
        season: null,
        summary: null,
        statLine: null,
        plans: null,
        positionAssignment: null,
        unsignedRecovery: null,
        playstyle: null,
      };
    }
    const season = await openHoopLegacySeason(
      { universeId: this.#universeId },
      this.#seasonDependencies(),
    );
    if (this.#isDisposed()) {
      return {
        snapshot,
        careerSnapshot,
        season: null,
        summary: null,
        statLine: null,
        plans: null,
        positionAssignment: null,
        unsignedRecovery: null,
        playstyle: null,
      };
    }
    const [
      summary,
      statLine,
      plans,
      opportunity,
      capBreakers,
      positionAssignment,
      unsignedRecovery,
      playstyle,
    ] = await Promise.all([
      season === null || season.summaryId === null
        ? Promise.resolve(null)
        : openHoopLegacySeasonSummary(
            { universeId: this.#universeId, seasonKey: season.universe.seasonKey },
            this.#seasonDependencies(),
          ),
      openHoopLegacySeasonStatLine({ universeId: this.#universeId }, this.#seasonDependencies()),
      season?.stage === 'complete'
        ? openHoopLegacyOffseasonPlans({ universeId: this.#universeId }, this.#seasonDependencies())
        : Promise.resolve(null),
      openHoopLegacyRookieOpportunity(
        { universeId: this.#universeId },
        this.#seasonDependencies(),
      ).catch(() => null),
      openHoopLegacyCapBreakers({ universeId: this.#universeId }, this.#seasonDependencies()),
      // Older saves and non-roster careers have no position facts; a failed read
      // must never block the existing pregame stop.
      openHoopLegacyPositionAssignment(
        { universeId: this.#universeId },
        this.#seasonDependencies(),
      ).catch(() => null),
      careerSnapshot.career.status === 'free-agent'
        ? openHoopLegacyUnsignedRecovery(
            { universeId: this.#universeId },
            { repository: this.#requireRepository() },
          ).catch(() => null)
        : Promise.resolve(null),
      // The live style reads the roster the journey already opened; a failed
      // read leaves ratings and decisions exactly as shipped, panel hidden.
      openHoopLegacyPlaystyle(
        { universeId: this.#universeId },
        { repository: this.#requireRepository() },
      ).catch(() => null),
    ]);
    // The line carries the season of its own atomic facts transaction. Publish
    // it only when that season is the one this refresh displays, so a rollover
    // in another tab between the reads cannot show another season's totals
    // under this season's label. A mismatch defers the line to the next refresh.
    const visibleStatLine =
      statLine !== null &&
      statLine.seasonKey === snapshot.universe.seasonKey &&
      statLine.seasonKey === season?.universe.seasonKey
        ? statLine
        : null;
    return {
      snapshot,
      careerSnapshot,
      season,
      summary,
      statLine: visibleStatLine,
      plans,
      opportunity,
      capBreakers,
      positionAssignment,
      unsignedRecovery,
      playstyle,
    };
  }

  #applyJourney(journey: {
    readonly snapshot: Awaited<ReturnType<typeof openHoopLegacyUniverse>> | null;
    readonly careerSnapshot: HoopLegacyCareerSnapshot | null;
    readonly season: HoopLegacySeasonSnapshot | null;
    readonly summary: HoopLegacySeasonSummary | null;
    readonly statLine: HoopLegacyPlayerSeasonSummary | null;
    readonly plans?: HoopLegacyOffseasonPlansSnapshot | null;
    readonly opportunity?: HoopLegacyRookieOpportunitySnapshot | null;
    readonly capBreakers?: HoopLegacyCapBreakerSnapshot | null;
    readonly positionAssignment?: HoopLegacyPositionAssignmentSnapshot | null;
    readonly unsignedRecovery?: HoopLegacyUnsignedRecoverySnapshot | null;
    readonly playstyle?: HoopLegacyPlaystyleSnapshot | null;
  }): void {
    const universe = journey.snapshot?.universe ?? null;
    if (universe !== null && journey.careerSnapshot?.career == null) {
      this.#careerSetup = universe.universeKind === 'custom' ? { mode: 'lab' } : { mode: 'rise' };
    }
    this.#snapshot = journey.snapshot;
    this.#careerSnapshot = journey.careerSnapshot;
    this.#seasonSnapshot = journey.season;
    this.#seasonSummary = journey.summary;
    this.#seasonStatLine = journey.statLine;
    this.#plans = journey.plans ?? null;
    this.#opportunity = journey.opportunity ?? null;
    this.#positionAssignment = journey.positionAssignment ?? null;
    this.#positionError = null;
    this.#pendingPositionResponse = null;
    this.#capBreakers = journey.capBreakers ?? null;
    this.#unsignedRecovery = journey.unsignedRecovery ?? null;
    this.#resetUnsignedRecoveryChoices();
    this.#selectedCapGrantId = null;
    this.#selectedCapRating = null;
    this.#capBreakersResult = null;
    this.#capBreakersError = null;
    this.#pendingCapBreakerAction = null;
    this.#playstyle = journey.playstyle ?? null;
    this.#playstyleDraft =
      journey.playstyle == null ? {} : this.#playstyleDraftOf(journey.playstyle);
    this.#playstyleResult = null;
    this.#playstyleError = null;
    this.#camp = null;
    this.#campDismissed = false;
    if (
      this.#postseason !== null &&
      (journey.season === null ||
        journey.season.stage === 'regular-season' ||
        this.#postseason.universe.seasonKey !== journey.snapshot?.universe.seasonKey ||
        this.#postseason.universe.revision !== journey.season.universe.revision ||
        this.#postseason.playoffGamesPlayed !== journey.season.playoffGamesPlayed)
    ) {
      this.#postseason = null;
      this.#postseasonError = null;
    }
    if (
      this.#seasonRead !== null &&
      (journey.season === null ||
        this.#seasonRead.seasonKey !== journey.snapshot?.universe.seasonKey ||
        this.#seasonRead.revision !== journey.season.universe.revision ||
        this.#seasonRead.cursor !== journey.snapshot.universe.nextFixtureIndex)
    ) {
      this.#clearSeasonRead();
    }
    this.#playback = null;
    this.#selectedApproach = null;
    this.#resetDevelopmentChoice();
    this.#lastChoice = null;
    this.#revealDraft = false;
    this.#gamecastPlayers =
      journey.snapshot === null ? {} : hoopLegacyGamecastPlayersOf(journey.snapshot.universe);
    if (journey.careerSnapshot?.career == null) this.#clearCareerHistory();
    this.#resetOffseasonChoices();
    this.#resetFreeAgencyChoices();
    this.#error = null;
    this.#setupError = null;
    this.#builderError = null;
    this.#draftError = null;
    this.#auditionError = null;
    this.#actionError = null;
    this.#offseasonError = null;
  }

  #applyEmptyJourney(): void {
    this.#applyJourney({
      snapshot: null,
      careerSnapshot: null,
      season: null,
      summary: null,
      statLine: null,
    });
    this.#snapshot = null;
    this.#careerSnapshot = null;
    this.#seasonSnapshot = null;
    this.#seasonSummary = null;
    this.#seasonStatLine = null;
    this.#gamecastPlayers = {};
    this.#clearCareerHistory();
    this.#resetOffseasonChoices();
  }

  #builderDraftForSetup(): HoopLegacyBuilderDraft {
    // The default Rise draft is already seeded from its path profile; a build
    // injected by the caller or tests is used exactly as supplied.
    if (this.#careerSetup.mode === 'rise') return this.#initialBuild;
    return hoopLegacyCareerEntryBuilderDraft(this.#careerSetup);
  }

  #leagueLabelOf(): string | null {
    const universe = this.#snapshot?.universe ?? null;
    if (universe === null) return null;
    const era = universe.pinnedProfile.eraId === '2020s' ? 'Modern' : universe.pinnedProfile.eraId;
    return `${era} · ${universe.seasonKey}`;
  }

  #generatedClassFor(seed: Seed): readonly HoopLegacyProspect[] {
    if (this.#classSeed !== seed) {
      this.#classSeed = seed;
      this.#classProspects = generateHoopLegacyDraftClass({
        seed,
        size: HOOP_LEGACY_DRAFT_CLASS_SIZE - 1,
      });
    }
    return this.#classProspects;
  }

  #ensureHealthProfiles(): Promise<void> {
    if (this.#healthProfilesPromise === null) {
      this.#healthProfilesPromise = this.#loadHealthProfiles()
        .then((profiles) => {
          if (!this.#isDisposed()) this.#injuryProfiles = profiles;
        })
        .catch(() => null)
        .then(() => undefined);
    }
    return this.#healthProfilesPromise;
  }

  #maxUpgradePointsOf(): number {
    const universe = this.#seasonSnapshot?.universe ?? null;
    const career = universe?.career ?? null;
    if (universe === null || career === null || career.status !== 'active') return 0;
    const player = hoopLegacyControlledPlayerStateOf(
      universe,
      career,
      this.#careerSnapshot?.draft ?? null,
    );
    return Math.min(12, player.bankedDevelopmentPoints);
  }

  #planSelectionOf(): {
    planId: HoopLegacyOffseasonPlanId;
    focus?: HoopLegacyRiseRatingKeyFacts[];
  } | null {
    const planId = this.#selectedPlanId;
    if (planId === null) return null;
    if (planId === 'custom') return { planId, focus: [...this.#customFocus] };
    return { planId };
  }

  /** Reuses the already-loaded recap editions; no new history read or replay. */
  #campOf(): {
    readonly seasonKey: string;
    readonly outcome: HoopLegacyTrainingCampOutcome;
  } | null {
    if (this.#campDismissed) return null;
    if (this.#camp !== null) return this.#camp;
    let latest: {
      readonly seasonKey: string;
      readonly outcome: HoopLegacyTrainingCampOutcome;
    } | null = null;
    for (const season of this.#careerRecap?.seasons ?? []) {
      const camp = season.edition.trainingCamp;
      if (camp == null) continue;
      if (latest === null || season.edition.seasonKey > latest.seasonKey) {
        latest = { seasonKey: season.edition.seasonKey, outcome: camp };
      }
    }
    return latest;
  }

  /** Clears the transient skill pick when the offer or the journey changes. */
  #resetDevelopmentChoice(): void {
    this.#selectedDevelopment = null;
    this.#developmentSkipped = false;
  }

  #resetOffseasonChoices(): void {
    this.#selectedPlanId = null;
    this.#customFocus = [];
    this.#developmentFocus = null;
    this.#upgradeFocus = null;
    this.#upgradePoints = 0;
    this.#contractChoice = null;
    this.#voluntaryRetirement = false;
  }

  #resetFreeAgencyChoices(): void {
    this.#freeAgentOfferId = null;
    this.#freeAgencyError = null;
    this.#pendingFreeAgentOffer = null;
    this.#pendingFreeAgentSignedAtIso = null;
    this.#freeAgentCommand = null;
  }

  #resetUnsignedRecoveryChoices(): void {
    this.#unsignedRecoveryError = null;
    this.#pendingRecoveryAttempt = null;
  }

  #clearCareerHistory(): void {
    this.#careerRecap = null;
    this.#leagueHistory = null;
    this.#seasonHistory = null;
    this.#selectedHistorySeasonKey = null;
    this.#historyBusy = false;
    this.#historyError = null;
  }

  async #loadCareerHistoryIfNeeded(): Promise<void> {
    const careerSnapshot = this.#careerSnapshot;
    if (careerSnapshot?.career == null) {
      this.#clearCareerHistory();
      return;
    }
    try {
      const dependencies = this.#seasonDependencies();
      const [careerRecap, leagueHistory] = await Promise.all([
        openHoopLegacyCareerRecap({ universeId: this.#universeId }, dependencies),
        openHoopLegacyLeagueHistory({ universeId: this.#universeId }, dependencies),
      ]);
      if (this.#isDisposed()) return;
      this.#careerRecap = careerRecap;
      this.#leagueHistory = leagueHistory;
      this.#historyError = null;
      if (this.#selectedHistorySeasonKey !== null) {
        const stillExists = leagueHistory?.editions.some(
          (edition) => edition.seasonKey === this.#selectedHistorySeasonKey,
        );
        if (stillExists !== true) {
          this.#selectedHistorySeasonKey = null;
          this.#seasonHistory = null;
        }
      }
    } catch (error) {
      if (!this.#isDisposed()) {
        this.#historyError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
      }
    }
  }

  #isDisposed(): boolean {
    return this.#disposed;
  }

  #applyCareerOutcome(outcome: {
    readonly universe: HoopLegacyUniverse;
    readonly career: HoopLegacyCareerSnapshot['career'];
    readonly draft: HoopLegacyCareerSnapshot['draft'];
    readonly pendingSigning: HoopLegacyCareerSnapshot['pendingSigning'];
    readonly pendingFreeAgency: HoopLegacyCareerSnapshot['pendingFreeAgency'];
  }): void {
    this.#snapshot = {
      universe: outcome.universe,
      nextFixture: hoopLegacyNextFixture(outcome.universe),
      latestFacts: null,
    };
    this.#careerSnapshot = {
      universe: outcome.universe,
      career: outcome.career,
      draft: outcome.draft,
      pendingSigning: outcome.pendingSigning,
      pendingFreeAgency: outcome.pendingFreeAgency,
    };
    this.#gamecastPlayers = hoopLegacyGamecastPlayersOf(outcome.universe);
    this.#error = null;
    this.#builderError = null;
    this.#draftError = null;
  }

  async #reloadSaved(): Promise<void> {
    const snapshot = await this.#open();
    const journey = await this.#readJourney(snapshot);
    if (this.#isDisposed()) return;
    this.#applyJourney(journey);
    await this.#restoreLastChoice();
  }

  async #refreshJourney(): Promise<void> {
    const snapshot = await this.#open();
    const journey = await this.#readJourney(snapshot);
    if (this.#isDisposed()) return;
    const playback = this.#playback;
    const lastChoice = this.#lastChoice;
    const camp = this.#camp;
    const campDismissed = this.#campDismissed;
    this.#applyJourney(journey);
    this.#playback = playback;
    this.#lastChoice = lastChoice;
    this.#camp = camp;
    this.#campDismissed = campDismissed;
  }

  #runLoad(message: string, action: () => Promise<void>): Promise<void> {
    if (this.#busy || this.#isDisposed()) return Promise.resolve();
    this.#busy = true;
    this.#error = null;
    this.#recoverable = true;
    this.#retryKind = 'load';
    this.#loading = true;
    this.#loadingMessage = message;
    return (async () => {
      try {
        await action();
      } catch (error) {
        if (!this.#isDisposed()) {
          this.#error = errorMessageOf(error);
          this.#recoverable = !(error instanceof SaveLoadError);
        }
      } finally {
        if (!this.#isDisposed()) {
          this.#busy = false;
          this.#loading = false;
          this.#loadingMessage = null;
        }
      }
    })();
  }

  #loadPortraits(): void {
    if (typeof document === 'undefined') return;
    void this.#loadPortraitLibrary()
      .then((library) => {
        if (!this.#isDisposed()) this.#portraitLibrary = library;
      })
      .catch(() => null);
  }

  #open(): Promise<Awaited<ReturnType<typeof openHoopLegacyUniverse>>> {
    return openHoopLegacyUniverse(
      { universeId: this.#universeId },
      { repository: this.#requireRepository() },
    );
  }

  #openCareer(): Promise<HoopLegacyCareerSnapshot | null> {
    return openHoopLegacyCareer(
      { universeId: this.#universeId },
      { repository: this.#requireRepository() },
    );
  }

  #requireRepository(): HoopLegacyLocalRepository {
    this.#repositoryPort ??= this.#repository ?? getPersistence().hoopLegacyUniverseRepository;
    return this.#repositoryPort;
  }

  #runner(): HoopLegacyWorkerRunner {
    this.#worker ??= this.#createWorker();
    return this.#worker;
  }

  #commandIdOf(revision: number): CommandId {
    let commandId = this.#commandIds.get(revision);
    if (commandId === undefined) {
      commandId = this.#commandIdFor(revision);
      this.#commandIds.set(revision, commandId);
    }
    return commandId;
  }
}

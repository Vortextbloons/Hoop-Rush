/**
 * Presentation contract for the Hoop Legacy career-entry rookie builder.
 *
 * All budget accounting, rating legality, physical eligibility, scouting
 * estimates, and draft outcomes stay outside this view. The caller supplies
 * display-ready values plus enabled edit intents; the view renders them and
 * emits typed selections.
 */
import type {
  HoopLegacyPlaystyleTendencyKey,
  PeakPlayerSeason,
  SimulationRatings,
} from '@hoop-rush/data-contracts';
import type {
  HoopLegacyAgentPriority,
  HoopLegacyInterviewRole,
  HoopLegacyShowcaseChoice,
  HoopLegacyWorkoutFocus,
} from '@hoop-rush/engine';
import type { HoopLegacyPortraitView } from './hoop-legacy-view.js';
import type {
  HoopLegacyBuilderValidationView,
  HoopLegacyPathView,
} from './hoop-legacy-builder-presenter.js';

export type { HoopLegacyPortraitView };
/**
 * The root builder props and the sub-views with a single presenter builder
 * are exactly that builder's return type; defined there so they cannot
 * drift. Re-exported here so view consumers keep importing the presentation
 * contract from this module.
 */
export type {
  HoopLegacyBackgroundOptionView,
  HoopLegacyBodyView,
  HoopLegacyBudgetView,
  HoopLegacyBuilderIdentityView,
  HoopLegacyBuilderPlaystyleView,
  HoopLegacyBuilderViewProps,
  HoopLegacyCareerEntryStoryView,
  HoopLegacyCareerEntryView,
  HoopLegacyMeasurementInputView,
  HoopLegacyMeasurementView,
  HoopLegacyPathChooserView,
  HoopLegacyPositionOptionView,
  HoopLegacyRatingGroupView,
  HoopLegacyRatingView,
  HoopLegacyTradeoffView,
} from './hoop-legacy-builder-presenter.js';
export type { HoopLegacyBuilderValidationView, HoopLegacyPathView };
export type {
  HoopLegacyAgentPriority,
  HoopLegacyInterviewRole,
  HoopLegacyShowcaseChoice,
  HoopLegacyWorkoutFocus,
};

export type HoopLegacyBuilderStageId = 'player' | 'body' | 'game' | 'future';

export const HOOP_LEGACY_BUILDER_STAGES = [
  {
    id: 'player',
    label: 'Your Player',
    summary: 'Name and portrait',
  },
  {
    id: 'body',
    label: 'Body & Position',
    summary: 'Frame and measurements',
  },
  {
    id: 'game',
    label: 'Build Your Game',
    summary: 'Ratings, budget, and live scouting',
  },
  {
    id: 'future',
    label: 'Your NBA Future',
    summary: 'Projection and draft night',
  },
] as const;

/** One builder stage; exactly one entry of the staged list above. */
export type HoopLegacyBuilderStageView = (typeof HOOP_LEGACY_BUILDER_STAGES)[number];

export type HoopLegacyRatingKey = keyof SimulationRatings;
export type HoopLegacyMeasurementId = 'heightInches' | 'weightLbs' | 'wingspanInches';
export type HoopLegacyScoutingStatus = 'live' | 'pending' | 'unavailable';

export interface HoopLegacyIdentityPatch {
  readonly firstName?: string;
  readonly lastName?: string;
  readonly age?: number;
}

export interface HoopLegacyMeasurementEdit {
  readonly id: HoopLegacyMeasurementId;
  readonly value: number;
}

/** One cap-breaker allocation; a null slot is unspent. */
export interface HoopLegacyCapBreakerSlotView {
  readonly index: number;
  readonly rating: HoopLegacyRatingKey | null;
  readonly label: string | null;
  /** The attribute's cap including this slot, for example `94`. */
  readonly capLabel: string | null;
  /** The attribute's current rating, when the slot names a cap it can raise. */
  readonly currentLabel?: string | null;
}

/** The breaker picker shared by Rise paths and Origin Stories. */
export interface HoopLegacyCapBreakersView {
  readonly total: number;
  readonly used: number;
  readonly remaining: number;
  /** Attributes the standout tool may be chosen from on this path. */
  readonly standoutOptions: readonly HoopLegacyRatingKey[];
  readonly slots: readonly HoopLegacyCapBreakerSlotView[];
}

/**
 * A standard Origin Story's starting breakers. The story supplies the standout
 * skill and the development ceilings; the player only chooses where the three
 * cap points go. Current ratings and the draft entry ceiling never move here.
 */
export interface HoopLegacyStoryBreakersView {
  readonly standoutTool: HoopLegacyRatingKey | null;
  readonly standoutToolLabel: string | null;
  /** Lowest and highest development cap the story's attributes start from. */
  readonly capRange: { readonly min: number; readonly max: number };
  /** One plain sentence explaining what a breaker does and does not change. */
  readonly note: string;
  readonly breakers: HoopLegacyCapBreakersView;
}

export interface HoopLegacyRatingEdit {
  readonly key: HoopLegacyRatingKey;
  /** Relative step from minus and plus controls. */
  readonly delta?: -1 | 1;
  /** Absolute value from the slider or numeric field. */
  readonly value?: number;
}

export interface HoopLegacyRatingNotice {
  readonly key: HoopLegacyRatingKey;
  readonly message: string;
}

export interface HoopLegacyScoutRangeView {
  readonly low: number;
  readonly high: number;
}

export type HoopLegacyComparisonFace = Pick<
  PeakPlayerSeason,
  'playerId' | 'playerExternalId' | 'altIds'
>;

export interface HoopLegacyComparisonView {
  readonly face: HoopLegacyComparisonFace;
  readonly displayName: string;
  /** Exact season the comparison headshot belongs to. */
  readonly seasonLabel: string;
  readonly archetypeLabel?: string | null;
  /** Short playstyle reason for the comparison. */
  readonly note: string;
}

export interface HoopLegacyScoutingShowcaseView {
  readonly scenarioLabel: string;
  readonly choiceLabel: string;
  readonly skipped: boolean;
  readonly score: number;
  readonly note: string;
  readonly evidence: readonly HoopLegacyAssessmentMetricView[];
}

export interface HoopLegacyScoutingView {
  readonly status: HoopLegacyScoutingStatus;
  readonly statusLabel?: string | null;
  readonly draftRange: HoopLegacyScoutRangeView | null;
  readonly potentialRange: HoopLegacyScoutRangeView | null;
  readonly strengths: readonly string[];
  readonly weaknesses: readonly string[];
  readonly comparisons: readonly HoopLegacyComparisonView[];
  readonly outlook: string | null;
  readonly message?: string | null;
  /** Starting path the prospect brings to the draft; null for a legacy build. */
  readonly path?: HoopLegacyPathView | null;
  /** Agent priority the prospect chose; absent for a legacy build and other modes. */
  readonly agentPriority?: {
    readonly id: string;
    readonly label: string;
    readonly note: string;
  } | null;
  /** Resolved showcase evidence carried from the persisted pre-draft report. */
  readonly showcase?: HoopLegacyScoutingShowcaseView | null;
  readonly updatedLabel?: string | null;
}

export type HoopLegacyAssessmentStatus = 'idle' | 'pending' | 'complete' | 'unavailable';

export interface HoopLegacyAssessmentChoiceView<TId extends string> {
  readonly id: TId;
  readonly label: string;
  /** What the choice tests, in plain basketball language. */
  readonly note?: string | null;
}

export interface HoopLegacyAssessmentMetricView {
  readonly id: string;
  readonly label: string;
  readonly valueLabel: string;
}

/** One supplied combine or interview read. */
export interface HoopLegacyAssessmentReadView {
  readonly label: string;
  readonly valueLabel: string;
  /** Context such as the chosen focus or role. */
  readonly note?: string | null;
  readonly metrics: readonly HoopLegacyAssessmentMetricView[];
}

export interface HoopLegacyAssessmentScoutingView {
  /** Board points this assessment adds to the scout consensus, -2..2. */
  readonly scoutingAdjustment: number;
  /** Updated projection from the caller's scout report; shown as an estimate. */
  readonly draftRange?: HoopLegacyScoutRangeView | null;
  readonly label?: string | null;
  readonly note?: string | null;
}

export interface HoopLegacyAssessmentTeamFitView {
  readonly franchiseId: string;
  readonly teamLabel: string;
  readonly abbreviation?: string | null;
  /** Need at the interviewed role, 0 (little need) to 40 (clear opening). */
  readonly roleNeed: number;
  /** Prospect's fit for the interviewed role, 0–100. */
  readonly roleFit: number;
  /** This team's board adjustment from the assessment, -2..2. */
  readonly draftAdjustment: number;
  /** How well the club matches the agent priority, 0–100. */
  readonly priorityFit?: number | null;
  /** True for the clubs the agent steered a close look toward. */
  readonly closeLook?: boolean;
  /** Basketball reason this club fits or does not fit the priority. */
  readonly reason?: string | null;
}

/** The agent priority the prospect gave before the draft. */
export interface HoopLegacyAssessmentPriorityView {
  readonly selected: HoopLegacyAgentPriority | null;
  readonly options: readonly HoopLegacyAssessmentChoiceView<HoopLegacyAgentPriority>[];
  readonly note?: string | null;
}

/** One skippable background showcase with its resolved read. */
export interface HoopLegacyAssessmentShowcaseView {
  readonly scenarioLabel: string;
  readonly scenarioNote: string;
  readonly selectedId: HoopLegacyShowcaseChoice | null;
  readonly options: readonly HoopLegacyAssessmentChoiceView<HoopLegacyShowcaseChoice>[];
  readonly skipped: boolean;
  readonly defaultId: HoopLegacyShowcaseChoice;
  readonly defaultLabel: string;
  /** What the scouts saw from the choice or the default. */
  readonly result: HoopLegacyAssessmentReadView | null;
}

/**
 * The optional one-time combine, workout, and interview assessment for the
 * final builder stage. The caller supplies the choices, the persisted readings,
 * the updated scouting summary, and the team-fit rows; the view never reruns
 * the assessment or recalculates its numbers.
 */
export interface HoopLegacyAssessmentView {
  readonly status: HoopLegacyAssessmentStatus;
  readonly statusLabel?: string | null;
  readonly message?: string | null;
  /** Agent priority and the clubs it steers; null outside The Rise. */
  readonly agentPriority?: HoopLegacyAssessmentPriorityView | null;
  /** Path showcase and its resolved read; null outside The Rise. */
  readonly showcase?: HoopLegacyAssessmentShowcaseView | null;
  readonly workoutFocus: {
    readonly selected: HoopLegacyWorkoutFocus;
    readonly options: readonly HoopLegacyAssessmentChoiceView<HoopLegacyWorkoutFocus>[];
  };
  readonly interviewRole: {
    readonly selected: HoopLegacyInterviewRole;
    readonly options: readonly HoopLegacyAssessmentChoiceView<HoopLegacyInterviewRole>[];
    /** Position-aware club question for the selected role; null when unavailable. */
    readonly prompt?: string | null;
  };
  /** Workout/combine read; null until the assessment has run. */
  readonly workout?: HoopLegacyAssessmentReadView | null;
  /** Interview read; null until the assessment has run. */
  readonly interview?: HoopLegacyAssessmentReadView | null;
  readonly scouting?: HoopLegacyAssessmentScoutingView | null;
  /** Short, caller-ordered fit list; the view renders it as given. */
  readonly teamFits?: readonly HoopLegacyAssessmentTeamFitView[];
  readonly updatedLabel?: string | null;
}

export interface HoopLegacyPlaystyleEdit {
  readonly key: HoopLegacyPlaystyleTendencyKey;
  /** Absolute 0–100 value, or null to clear the override back to derived. */
  readonly value: number | null;
}

export interface HoopLegacyValidationIssueView {
  readonly id: string;
  readonly field?: string | null;
  readonly message: string;
  readonly blocking: boolean;
}

export interface HoopLegacyBuilderErrorView {
  readonly message: string;
  readonly recoverable: boolean;
}

/**
 * The edit intents the builder view emits. Kept as the single declaration of
 * the handler signatures: the presenter spreads these into its view props, so
 * deriving the root props from the presenter builder cannot drift.
 */
export interface HoopLegacyBuilderHandlers {
  readonly onStageChange: (stage: HoopLegacyBuilderStageId) => void;
  readonly onIdentityChange: (patch: HoopLegacyIdentityPatch) => void;
  readonly onPositionChange: (positionId: string) => void;
  /** Empty value clears the secondary position; absent outside The Rise. */
  readonly onSecondaryPositionChange?: (positionId: string) => void;
  readonly onPortraitSelect: (portraitId: string) => void;
  readonly onMeasurementChange: (edit: HoopLegacyMeasurementEdit) => void;
  readonly onRatingChange: (edit: HoopLegacyRatingEdit) => void;
  /** Sets one style dial, or clears its override with a null value. */
  readonly onPlaystyleChange?: (edit: HoopLegacyPlaystyleEdit) => void;
  readonly onBackgroundChange?: (backgroundId: string) => void;
  readonly onStandoutToolChange?: (rating: HoopLegacyRatingKey | null) => void;
  readonly onCapBreakerChange?: (slotIndex: number, rating: HoopLegacyRatingKey | null) => void;
  readonly onStoryCapBreakerChange?: (
    slotIndex: number,
    rating: HoopLegacyRatingKey | null,
  ) => void;
  readonly onWorkoutFocusChange?: (focus: HoopLegacyWorkoutFocus) => void;
  readonly onInterviewRoleChange?: (role: HoopLegacyInterviewRole) => void;
  readonly onAgentPriorityChange?: (priority: HoopLegacyAgentPriority) => void;
  readonly onShowcaseChange?: (choice: HoopLegacyShowcaseChoice) => void;
  readonly onShowcaseSkip?: () => void;
  readonly onResetStage: () => void;
  readonly onResetBuild: () => void;
  readonly onComplete: () => void;
  readonly onRetry?: () => void;
  readonly onRetryScouting?: () => void;
}

export function hoopLegacyBuilderStage(id: HoopLegacyBuilderStageId): HoopLegacyBuilderStageView {
  const stage = HOOP_LEGACY_BUILDER_STAGES.find((entry) => entry.id === id);
  if (stage === undefined) {
    throw new Error(`hoop legacy: unknown builder stage ${id}`);
  }
  return stage;
}

export function hoopLegacyStageIndex(id: HoopLegacyBuilderStageId): number {
  return HOOP_LEGACY_BUILDER_STAGES.findIndex((entry) => entry.id === id);
}

export function hoopLegacyNextBuilderStage(
  id: HoopLegacyBuilderStageId,
): HoopLegacyBuilderStageView | null {
  const index = hoopLegacyStageIndex(id);
  return HOOP_LEGACY_BUILDER_STAGES[index + 1] ?? null;
}

export function hoopLegacyPreviousBuilderStage(
  id: HoopLegacyBuilderStageId,
): HoopLegacyBuilderStageView | null {
  const index = hoopLegacyStageIndex(id);
  return index <= 0 ? null : (HOOP_LEGACY_BUILDER_STAGES[index - 1] ?? null);
}

export function hoopLegacyBlockingIssues(
  validation: HoopLegacyBuilderValidationView,
): HoopLegacyValidationIssueView[] {
  return validation.issues.filter((issue) => issue.blocking);
}

export function hoopLegacyIssueForField(
  validation: HoopLegacyBuilderValidationView,
  field: string,
): HoopLegacyValidationIssueView | null {
  return validation.issues.find((issue) => issue.field === field) ?? null;
}

export function hoopLegacyScoutRangeLabel(range: HoopLegacyScoutRangeView): string {
  return range.low === range.high
    ? String(range.low)
    : `${String(range.low)}–${String(range.high)}`;
}

export function hoopLegacyDraftRangeLabel(range: HoopLegacyScoutRangeView): string {
  return range.low === range.high
    ? `Pick ${String(range.low)}`
    : `Pick ${String(range.low)}–${String(range.high)}`;
}

export function hoopLegacyAssessmentAdjustmentLabel(value: number): string {
  return value > 0 ? `+${String(value)}` : String(value);
}

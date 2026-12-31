import type { HotSeatState } from '@hoop-rush/data-contracts';

export {
  capPresentationForState,
  capSummaryForState,
  deadlineStatusOf,
  deadMoneyDollarsOf,
  offseasonPrimaryActionOf,
  regularSeasonPacingOf,
  seasonCapLinesFor,
  teamCapPresentationOf,
  teamPayrollDollarsOf,
  type HotSeatCapPresentation,
  type HotSeatOffseasonPrimaryAction,
  type HotSeatSeasonCapLines,
  type HotSeatTeamCapPresentation,
} from '@hoop-rush/engine';

export {
  brandOfRun,
  clockLabelForRun,
  controllerTabForShellTab,
  economicsYearLabelForRun,
  historySectionDeepLink,
  isHotSeatScenarioId,
  leagueSectionDeepLink,
  runBriefing,
  shellTabForControllerTab,
  showsChallengeReport,
  showsOwnerPressure,
  showsSeasonClock,
  themeVarsForTeamColors,
  variantBrand,
  variantOfRun,
  MY_NBA_SHELL_TABS,
  type MyNbaControllerTab,
  type MyNbaRunBriefing,
  type MyNbaShellTab,
  type MyNbaVariant,
  type MyNbaVariantBrand,
  type MyNbaVariantSource,
} from '../mynba/my-nba-shell.js';

/**
 * When the frozen challenge report may be opened. The outcome freezes at the
 * Finals (mid-offseason, phase `lottery-and-draft`) for completed/fired runs,
 * and continued play keeps the frozen outcome available. Any frozen run whose
 * outcome is final (completed, fired, or continued) can open its report; the
 * legacy `next-season-setup` completion path stays covered as well.
 */
export function canOpenFrozenReport(
  run: Pick<HotSeatState, 'phase' | 'status' | 'frozenOutcome'>,
): boolean {
  if (run.frozenOutcome === null) return false;
  return (
    run.status === 'completed' ||
    run.status === 'fired' ||
    run.status === 'continued' ||
    run.phase === 'next-season-setup'
  );
}

export {
  HOT_SEAT_SCENARIO_UI_LIST,
  HOT_SEAT_TEAM_COLORS,
  scenarioMetaForId,
  scenarioMetaOf,
  teamColorsOf,
  teamIdentityOf,
  themeVarsForRun,
  themeVarsForScenario,
} from './hot-seat-presentation-theme.ts';
export type {
  HotSeatFrontOfficeSection,
  HotSeatHubTab,
  HotSeatScenarioUiMeta,
  HotSeatTeamSection,
} from './hot-seat-presentation-theme.ts';
export {
  capTierLabel,
  capTierTone,
  defaultFrontOfficeSectionFor,
  displayDollarYearLabel,
  displayDollarYearLabelForRun,
  displayDollarsOf,
  displayMillionsInputOf,
  formatMoneyForScenario,
  formatSignedMoneyForScenario,
  frozenAssetIdsOf,
  phaseLabel,
  seasonLoopSteps,
  seasonTransitionSteps,
  seatStatusLabel,
  seatStatusTone,
  simulationDollarsFromDisplay,
} from './hot-seat-presentation-money.ts';
export {
  gmPersonalityLabel,
  gmPersonalityTone,
  isGoldGrade,
  moodDotColor,
  patienceBandLabel,
  patienceBandTone,
  playoffFinishLabel,
  roleExpectationLabel,
  trainingIntensityHint,
  trainingIntensityLabel,
  userRosterOf,
} from './hot-seat-presentation-labels.ts';
export {
  contractTypeLabel,
  moraleTone,
  negotiationStatusLabel,
  offseasonProgramHint,
  offseasonProgramLabel,
  optionTypeLabel,
  trainingFocusHint,
  trainingFocusLabel,
} from './hot-seat-presentation-training.ts';
export {
  PITCH_DIMENSIONS,
  cleanWireText,
  motivationLabel,
  waveLabel,
  wirePersonaMeta,
} from './hot-seat-presentation-wire.ts';
export type { PitchDimensionKey } from './hot-seat-presentation-wire.ts';
export {
  assetShortLabel,
  finalsMadeByUser,
  formatPlayerStatsShort,
  friendlyErrorMessage,
  isDarkLogoTeam,
  mandateProgressOf,
  prospectInitials,
  scenarioCoreCards,
  seasonIndexOf,
  seatHeatMeta,
  seriesWinsByUser,
  titlesWonByUser,
  userRecordOf,
  userTeamOf,
} from './hot-seat-presentation-state.ts';

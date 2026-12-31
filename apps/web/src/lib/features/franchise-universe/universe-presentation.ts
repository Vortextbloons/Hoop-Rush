import type { UniverseState } from '@hoop-rush/data-contracts';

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
  type UniverseCapPresentation,
  type UniverseOffseasonPrimaryAction,
  type UniverseSeasonCapLines,
  type UniverseTeamCapPresentation,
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
  type UniverseControllerTab,
  type UniverseRunBriefing,
  type UniverseShellTab,
  type UniverseVariant,
  type UniverseVariantBrand,
  type UniverseVariantSource,
} from './entry/universe-shell.js';

/**
 * When the frozen challenge report may be opened. The outcome freezes at the
 * Finals (mid-offseason, phase `lottery-and-draft`) for completed/fired runs,
 * and continued play keeps the frozen outcome available. Any frozen run whose
 * outcome is final (completed, fired, or continued) can open its report; the
 * legacy `next-season-setup` completion path stays covered as well.
 */
export function canOpenFrozenReport(
  run: Pick<UniverseState, 'phase' | 'status' | 'frozenOutcome'>,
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
  UNIVERSE_TEAM_COLORS,
  scenarioMetaForId,
  scenarioMetaOf,
  teamColorsOf,
  teamIdentityOf,
  themeVarsForRun,
  themeVarsForScenario,
} from './universe-presentation-theme.ts';
export type {
  UniverseFrontOfficeSection,
  UniverseHubTab,
  HotSeatScenarioUiMeta,
  UniverseTeamSection,
} from './universe-presentation-theme.ts';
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
} from './universe-presentation-money.ts';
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
} from './universe-presentation-labels.ts';
export {
  contractTypeLabel,
  moraleTone,
  negotiationStatusLabel,
  offseasonProgramHint,
  offseasonProgramLabel,
  optionTypeLabel,
  trainingFocusHint,
  trainingFocusLabel,
} from './universe-presentation-training.ts';
export {
  PITCH_DIMENSIONS,
  cleanWireText,
  motivationLabel,
  waveLabel,
  wirePersonaMeta,
} from './universe-presentation-wire.ts';
export type { PitchDimensionKey } from './universe-presentation-wire.ts';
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
} from './universe-presentation-state.ts';

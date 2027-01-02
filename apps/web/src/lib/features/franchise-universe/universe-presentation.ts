import type { PlayerAppearanceConfig, UniverseState } from '@hoop-rush/data-contracts';
import { teamColorsOf } from './universe-presentation-theme.js';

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
  leagueSectionDeepLink,
  offseasonSectionLabelForPhase,
  runBriefing,
  shellTabForControllerTab,
  showsChallengeReport,
  showsOwnerPressure,
  showsSeasonClock,
  themeVarsForTeamColors,
  variantBrand,
  variantOfRun,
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
  run: Pick<UniverseState, 'phase' | 'status' | 'frozenOutcome'> & { readonly challenge?: UniverseState['challenge'] },
): boolean {
  if (run.challenge !== undefined) {
    return run.challenge.frozenResult !== null && (run.status === 'completed' || run.status === 'continued');
  }
  if (run.frozenOutcome === null) return false;
  return run.status === 'completed' || run.status === 'fired' || run.status === 'continued' || run.phase === 'next-season-setup';
}

/**
 * A generated player's appearance re-stamped into his current club's
 * kit colors. The face fields are permanent; only the jersey follows
 * the team (trades and signings restamp automatically at render).
 * Returns the stored appearance untouched when none is present.
 */
export function appearanceWithTeamJersey(
  player: { readonly appearance?: PlayerAppearanceConfig; readonly teamId?: string } | null | undefined,
): PlayerAppearanceConfig | undefined {
  if (player === null || player === undefined || player.appearance === undefined) return undefined;
  const { primary, secondary } = teamColorsOf(player.teamId ?? '');
  return { ...player.appearance, teamColors: [primary, secondary, '#f3f1eb'] };
}

/**
 * Permanent Faces.js appearances for generated (non-historical) players,
 * keyed by playerId and already wearing their current club's jersey.
 * Historical players carry no appearance and resolve through
 * shared-art photos instead, so they are absent from the map. Rows that
 * only know a playerId (awards, leaders, records, progression) pass
 * `appearanceByPlayerIdOf(run).get(playerId)` as the portrait
 * `appearance` so generated players keep their face everywhere, not
 * just where a full UniversePlayer is in scope.
 */
export function appearanceByPlayerIdOf(run: Pick<UniverseState, 'players'>): ReadonlyMap<string, PlayerAppearanceConfig> {
  const byPlayerId = new Map<string, PlayerAppearanceConfig>();
  for (const player of run.players) {
    const appearance = appearanceWithTeamJersey(player);
    if (appearance !== undefined) byPlayerId.set(player.playerId, appearance);
  }
  return byPlayerId;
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
  displayDollarYearLabelForRun,
  displayDollarsOf,
  displayMillionsInputOf,
  formatMoneyForScenario,
  formatNullableMoneyForScenario,
  formatSignedMoneyForScenario,
  moneyFormatterForScenario,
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
  wireAccountForPost,
  wirePersonaMeta,
  type WireAccount,
} from './universe-presentation-wire.ts';
export {
  assetShortLabel,
  finalsMadeByUser,
  friendlyErrorMessage,
  isDarkLogoTeam,
  mandateProgressOf,
  scenarioCoreCards,
  seasonIndexOf,
  seatHeatMeta,
  seriesWinsByUser,
  titlesWonByUser,
  userRecordOf,
  userTeamOf,
} from './universe-presentation-state.ts';

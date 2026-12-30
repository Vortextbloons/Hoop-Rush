import type {
  HotSeatCapSummary,
  HotSeatGrade,
  HotSeatOffseasonProgram,
  HotSeatPhase,
  HotSeatPlayer,
  HotSeatRoleExpectation,
  HotSeatScenarioId,
  HotSeatSeatStatus,
  HotSeatState,
  HotSeatTeam,
  HotSeatTrainingFocus,
  HotSeatTrainingIntensity,
  OffseasonContractOption,
  OffseasonContractType,
  OffseasonMotivation,
  OffseasonWave,
  RewritePlayoffFinish,
  StarPatienceBand,
  TradeGmPersonality,
  WirePersona,
} from '@hoop-rush/data-contracts';
import {
  BKN_2013_SCENARIO,
  buildHotSeatCapSummary,
  capTierFor,
  deadMoneyDueThisSeason,
  frozenPickAssetIdsForState,
  getHotSeatScenarioRule,
  hotSeatDisplayDollars,
  hotSeatSimulationDollars,
  offseasonCapRulesFor,
  OKC_2012_SCENARIO,
  PHI_2013_SCENARIO,
  SAS_2023_SCENARIO,
} from '@hoop-rush/engine';
import type { StepItem } from '#lib/components/ui/StepIndicator.svelte';
import { formatMillions } from '#lib/format.js';

export type HotSeatHubTab = 'home' | 'team' | 'office' | 'around' | 'league' | 'awards' | 'legacy';
export type HotSeatTeamSection = 'roster' | 'rotation' | 'locker-room';
export type HotSeatFrontOfficeSection = 'trade' | 'transition' | 'assets';

export interface HotSeatScenarioUiMeta {
  readonly id: HotSeatScenarioId;
  readonly teamId: string;
  readonly teamName: string;
  readonly shortName: string;
  readonly seasonKey: string;
  readonly seasonYear: number;
  readonly startYear: string;
  readonly conference: 'east' | 'west';
  readonly abbreviation: string;
  readonly rim: string;
  readonly rimSecondary: string;
  readonly title: string;
  readonly subtitle: string;
  readonly mandateShort: string;
  readonly premise: string;
  readonly heroStarName: string;
  readonly featuredPlayerNames: readonly string[];
  readonly stakes: string;
  readonly difficulty: 'Moderate' | 'High' | 'Brutal';
  readonly keyPressureLabel: string;
  readonly keyPressureValue: string;
  readonly ruleTag: string;
}

export const HOT_SEAT_SCENARIO_UI_LIST: readonly HotSeatScenarioUiMeta[] = [
  {
    id: OKC_2012_SCENARIO.id,
    teamId: OKC_2012_SCENARIO.userTeamId,
    teamName: 'Oklahoma City Thunder',
    shortName: 'Thunder',
    seasonKey: OKC_2012_SCENARIO.seasonKey,
    seasonYear: OKC_2012_SCENARIO.seasonYear,
    startYear: '2012',
    conference: 'west',
    abbreviation: 'OKC',
    rim: '#007ac1',
    rimSecondary: '#ef3b24',
    title: OKC_2012_SCENARIO.title,
    subtitle: 'Pre-Harden Trade',
    mandateShort: '2 Titles · Keep Trio',
    premise: OKC_2012_SCENARIO.premise,
    heroStarName: 'James Harden',
    featuredPlayerNames: OKC_2012_SCENARIO.featuredPlayerNames,
    stakes: 'Dynasty window vs. luxury tax bill',
    difficulty: 'Brutal',
    keyPressureLabel: 'Mandate',
    keyPressureValue: '2 Titles',
    ruleTag: 'Keep Trio',
  },
  {
    id: PHI_2013_SCENARIO.id,
    teamId: PHI_2013_SCENARIO.userTeamId,
    teamName: 'Philadelphia 76ers',
    shortName: 'Sixers',
    seasonKey: PHI_2013_SCENARIO.seasonKey,
    seasonYear: PHI_2013_SCENARIO.seasonYear,
    startYear: '2013',
    conference: 'east',
    abbreviation: 'PHI',
    rim: '#006bb6',
    rimSecondary: '#ed174c',
    title: PHI_2013_SCENARIO.title,
    subtitle: 'Draft & Asset Rebuild',
    mandateShort: 'Draft Core · Win a Series',
    premise: PHI_2013_SCENARIO.premise,
    heroStarName: 'Michael Carter-Williams',
    featuredPlayerNames: PHI_2013_SCENARIO.featuredPlayerNames,
    stakes: 'Longest view in the room',
    difficulty: 'Moderate',
    keyPressureLabel: 'Mandate',
    keyPressureValue: '1 Series Win',
    ruleTag: 'Draft Build',
  },
  {
    id: BKN_2013_SCENARIO.id,
    teamId: BKN_2013_SCENARIO.userTeamId,
    teamName: 'Brooklyn Nets',
    shortName: 'Nets',
    seasonKey: BKN_2013_SCENARIO.seasonKey,
    seasonYear: BKN_2013_SCENARIO.seasonYear,
    startYear: '2013',
    conference: 'east',
    abbreviation: 'BKN',
    rim: '#e8eaef',
    rimSecondary: '#5a606c',
    title: BKN_2013_SCENARIO.title,
    subtitle: 'Post-Boston Trade',
    mandateShort: 'Reach the NBA Finals',
    premise: BKN_2013_SCENARIO.premise,
    heroStarName: 'Paul Pierce',
    featuredPlayerNames: BKN_2013_SCENARIO.featuredPlayerNames,
    stakes: 'Zero picks. Aging icons.',
    difficulty: 'Brutal',
    keyPressureLabel: 'Mandate',
    keyPressureValue: 'NBA Finals',
    ruleTag: 'All-In Clock',
  },
  {
    id: SAS_2023_SCENARIO.id,
    teamId: SAS_2023_SCENARIO.userTeamId,
    teamName: 'San Antonio Spurs',
    shortName: 'Spurs',
    seasonKey: SAS_2023_SCENARIO.seasonKey,
    seasonYear: SAS_2023_SCENARIO.seasonYear,
    startYear: '2023',
    conference: 'west',
    abbreviation: 'SAS',
    rim: '#c4ced4',
    rimSecondary: '#6f7b85',
    title: SAS_2023_SCENARIO.title,
    subtitle: 'Wembanyama Era',
    mandateShort: 'Keep Wemby · Win a Series',
    premise: SAS_2023_SCENARIO.premise,
    heroStarName: 'Victor Wembanyama',
    featuredPlayerNames: SAS_2023_SCENARIO.featuredPlayerNames,
    stakes: 'Generational #1 pick timeline',
    difficulty: 'High',
    keyPressureLabel: 'Mandate',
    keyPressureValue: '1 Series Win',
    ruleTag: 'Keep Wemby',
  },
];

export function scenarioMetaOf(scenarioId: string | undefined): HotSeatScenarioUiMeta {
  const found = HOT_SEAT_SCENARIO_UI_LIST.find((item) => item.id === scenarioId);
  if (found !== undefined) return found;
  const fallback = HOT_SEAT_SCENARIO_UI_LIST[0];
  if (fallback === undefined) throw new Error('Hot Seat scenario list is empty');
  return fallback;
}

export const HOT_SEAT_TEAM_COLORS: Readonly<
  Record<string, { readonly primary: string; readonly secondary: string }>
> = {
  thunder: { primary: '#007ac1', secondary: '#ef3b24' },
  sixers: { primary: '#006bb6', secondary: '#ed174c' },
  nets: { primary: '#e8eaef', secondary: '#5a606c' },
  spurs: { primary: '#c4ced4', secondary: '#6f7b85' },
  celtics: { primary: '#007a33', secondary: '#ba9653' },
  bulls: { primary: '#ce1141', secondary: '#3a3f4a' },
  heat: { primary: '#98002e', secondary: '#f9a01b' },
  lakers: { primary: '#552583', secondary: '#fdb927' },
  warriors: { primary: '#1d428a', secondary: '#ffc72c' },
  rockets: { primary: '#ce1141', secondary: '#8c929c' },
  clippers: { primary: '#c8102e', secondary: '#1d428a' },
  nuggets: { primary: '#0e2240', secondary: '#fec524' },
  mavericks: { primary: '#00538c', secondary: '#b8c4ca' },
  grizzlies: { primary: '#5d76a9', secondary: '#f5b112' },
  knicks: { primary: '#006bb6', secondary: '#f58426' },
  pacers: { primary: '#002d62', secondary: '#fdbb30' },
  hawks: { primary: '#e03a3e', secondary: '#c1d32f' },
  blazers: { primary: '#e03a3e', secondary: '#737b8a' },
  jazz: { primary: '#002b5c', secondary: '#f9a01b' },
  suns: { primary: '#1d1160', secondary: '#e56020' },
  kings: { primary: '#5a2d81', secondary: '#63727a' },
  raptors: { primary: '#ce1141', secondary: '#737b8a' },
  bucks: { primary: '#00471b', secondary: '#eee1c6' },
  cavaliers: { primary: '#860038', secondary: '#fdbb30' },
  pistons: { primary: '#c8102e', secondary: '#1d42ba' },
  hornets: { primary: '#00788c', secondary: '#737b8a' },
  magic: { primary: '#0077c0', secondary: '#c4ced4' },
  pelicans: { primary: '#0c2340', secondary: '#b4975a' },
  timberwolves: { primary: '#0c2340', secondary: '#236192' },
  wizards: { primary: '#002b5c', secondary: '#e31837' },
};

export function teamColorsOf(teamId: string): {
  readonly primary: string;
  readonly secondary: string;
} {
  return HOT_SEAT_TEAM_COLORS[teamId] ?? { primary: '#4c7ea8', secondary: '#737b8a' };
}

export function themeVarsForScenario(scenarioId: string | undefined): string {
  const meta = scenarioMetaOf(scenarioId);
  return `--hs-rim:${meta.rim};--hs-rim-2:${meta.rimSecondary};`;
}

export function teamIdentityOf(team: Pick<HotSeatTeam, 'teamId' | 'abbreviation'>) {
  return {
    teamId: team.teamId,
    abbreviation: team.abbreviation,
    colors: teamColorsOf(team.teamId),
  };
}

export function displayDollarsOf(
  simulationDollars: number,
  scenarioId: string | undefined,
): number {
  return hotSeatDisplayDollars(Math.max(0, simulationDollars), scenarioId);
}

export function simulationDollarsFromDisplay(
  displayDollars: number,
  scenarioId: string | undefined,
): number {
  return hotSeatSimulationDollars(Math.max(0, displayDollars), scenarioId);
}

export function formatMoneyForScenario(
  simulationDollars: number,
  scenarioId: string | undefined,
): string {
  return formatMillions(displayDollarsOf(simulationDollars, scenarioId));
}

export function formatSignedMoneyForScenario(
  signedSimulationDollars: number,
  scenarioId: string | undefined,
): string {
  if (signedSimulationDollars < 0) {
    return `-${formatMoneyForScenario(Math.abs(signedSimulationDollars), scenarioId)}`;
  }
  return formatMoneyForScenario(signedSimulationDollars, scenarioId);
}

export interface HotSeatSeasonCapLines {
  readonly seasonYear: number;
  /** Simulation dollars for the state's current season (engine rules/summary). */
  readonly capLineDollars: number;
  readonly taxLineDollars: number;
  readonly firstApronDollars: number;
  readonly secondApronDollars: number;
  /** Scenario display dollars, converted from the sim lines exactly once. */
  readonly capLineDisplay: number;
  readonly taxLineDisplay: number;
  readonly firstApronDisplay: number;
  readonly secondApronDisplay: number;
}

export interface HotSeatCapPresentation {
  readonly summary: HotSeatCapSummary | null;
  readonly lines: HotSeatSeasonCapLines;
  /** User-team payroll in sim dollars, dead money included. */
  readonly payrollDollars: number;
  readonly deadMoneyDollars: number;
  readonly tier: HotSeatCapSummary['tier'];
}

export interface HotSeatTeamCapPresentation {
  readonly lines: HotSeatSeasonCapLines;
  /** Team payroll in sim dollars (roster salaries + dead money due this season). */
  readonly payrollDollars: number;
  readonly deadMoneyDollars: number;
  readonly tier: HotSeatCapSummary['tier'];
}

function startedSeasonYearOf(state: HotSeatState): number {
  return state.header.startedSeasonYear;
}

/**
 * The worker cap-summary cache for this exact season when available, else the
 * synchronous engine projection (first paint / SSR). A summary stamped for a
 * different season is stale and rebuilt rather than shown.
 */
export function capSummaryForState(
  state: HotSeatState,
  provided?: HotSeatCapSummary | null,
): HotSeatCapSummary | null {
  if (
    provided !== null &&
    provided !== undefined &&
    (provided.seasonYear === undefined || provided.seasonYear === state.seasonYear)
  ) {
    return provided;
  }
  try {
    return buildHotSeatCapSummary(state);
  } catch {
    return null;
  }
}

/**
 * Season-aware cap/tax/apron lines for the state's current season. Summary
 * fields win when present; otherwise the engine's per-season rules fill in.
 * Every line stays in sim dollars here and is scaled to scenario display
 * dollars once, above.
 */
export function seasonCapLinesFor(
  state: HotSeatState,
  summary?: HotSeatCapSummary | null,
): HotSeatSeasonCapLines {
  // Components format money with `header.scenarioId ?? 'okc-2012'`; the
  // display lines must use the same fallback or they would be unscaled
  // next to scaled payroll figures on scenario-less states.
  const scenarioId = state.header.scenarioId ?? 'okc-2012';
  let rules: ReturnType<typeof offseasonCapRulesFor> | null = null;
  try {
    rules = offseasonCapRulesFor(state.seasonYear, startedSeasonYearOf(state));
  } catch {
    rules = null;
  }
  const capLineDollars = summary?.capLineDollars ?? rules?.salaryCapDollars ?? 0;
  const taxLineDollars = summary?.taxLineDollars ?? rules?.taxLineDollars ?? 0;
  const firstApronDollars = summary?.firstApronDollars ?? rules?.firstApronDollars ?? 0;
  const secondApronDollars = summary?.secondApronDollars ?? rules?.secondApronDollars ?? 0;
  return {
    seasonYear: state.seasonYear,
    capLineDollars,
    taxLineDollars,
    firstApronDollars,
    secondApronDollars,
    capLineDisplay: displayDollarsOf(capLineDollars, scenarioId),
    taxLineDisplay: displayDollarsOf(taxLineDollars, scenarioId),
    firstApronDisplay: displayDollarsOf(firstApronDollars, scenarioId),
    secondApronDisplay: displayDollarsOf(secondApronDollars, scenarioId),
  };
}

/** Assets frozen by the second-apron pick penalty; the engine owns the rule. */
export function frozenAssetIdsOf(state: HotSeatState): ReadonlySet<string> {
  try {
    return new Set(frozenPickAssetIdsForState(state));
  } catch {
    return new Set();
  }
}

export function deadMoneyDollarsOf(state: HotSeatState, teamId: string): number {
  if (!Array.isArray(state.buyouts)) return 0;
  try {
    return deadMoneyDueThisSeason(state, teamId);
  } catch {
    return 0;
  }
}

/** Engine payroll definition for any team: roster salaries + dead money due this season. */
export function teamPayrollDollarsOf(state: HotSeatState, teamId: string): number {
  const salaries = state.players
    .filter((player) => player.teamId === teamId)
    .reduce((sum, player) => sum + player.contract.salaryDollars, 0);
  return salaries + deadMoneyDollarsOf(state, teamId);
}

function tierForPayroll(
  payrollDollars: number,
  state: HotSeatState,
  lines: HotSeatSeasonCapLines,
): HotSeatCapSummary['tier'] {
  try {
    return capTierFor(payrollDollars, state.seasonYear, startedSeasonYearOf(state));
  } catch {
    if (payrollDollars <= lines.capLineDollars) return 'under-cap';
    if (payrollDollars <= lines.firstApronDollars) return 'over-cap-below-first-apron';
    if (payrollDollars <= lines.secondApronDollars) return 'between-aprons';
    return 'above-second-apron';
  }
}

/** Shared season-aware cap presentation for the user team (roster, stakes, trade room, front office). */
export function capPresentationForState(
  state: HotSeatState,
  provided?: HotSeatCapSummary | null,
): HotSeatCapPresentation {
  const summary = capSummaryForState(state, provided);
  const lines = seasonCapLinesFor(state, summary);
  const deadMoneyDollars = summary?.deadMoneyDollars ?? deadMoneyDollarsOf(state, state.userTeamId);
  const payrollDollars = summary?.payrollDollars ?? teamPayrollDollarsOf(state, state.userTeamId);
  return {
    summary,
    lines,
    payrollDollars,
    deadMoneyDollars,
    tier: summary?.tier ?? tierForPayroll(payrollDollars, state, lines),
  };
}

/** Same presentation for an arbitrary team sheet (user or rival), from engine rules + dead money. */
export function teamCapPresentationOf(
  state: HotSeatState,
  teamId: string,
): HotSeatTeamCapPresentation {
  const lines = seasonCapLinesFor(state, null);
  const payrollDollars = teamPayrollDollarsOf(state, teamId);
  return {
    lines,
    payrollDollars,
    deadMoneyDollars: deadMoneyDollarsOf(state, teamId),
    tier: tierForPayroll(payrollDollars, state, lines),
  };
}

export function displayDollarYearLabel(scenarioId: string | undefined): string {
  return `${scenarioMetaOf(scenarioId).startYear}$`;
}

export function capTierLabel(tier: string): string {
  switch (tier) {
    case 'under-cap':
      return 'Under cap';
    case 'over-cap-below-first-apron':
      return 'Over cap';
    case 'between-aprons':
      return 'Between aprons';
    case 'above-second-apron':
      return '2nd apron';
    default:
      return tier;
  }
}

export function capTierTone(tier: string): 'positive' | 'accent' | 'negative' | 'neutral' {
  switch (tier) {
    case 'under-cap':
      return 'positive';
    case 'over-cap-below-first-apron':
      return 'neutral';
    case 'between-aprons':
      return 'accent';
    case 'above-second-apron':
      return 'negative';
    default:
      return 'neutral';
  }
}

export function phaseLabel(phase: HotSeatPhase): string {
  switch (phase) {
    case 'regular-season':
      return 'Regular season';
    case 'playoffs':
      return 'Playoffs';
    case 'lottery-and-draft':
      return 'Lottery & Draft';
    case 'options-extensions-fa':
      return 'Offseason';
    case 'progression-and-retirements':
      return 'Progression';
    case 'next-season-setup':
      return 'Next season';
  }
}

export function seasonLoopSteps(phase: HotSeatPhase): readonly StepItem[] {
  const order: readonly { readonly id: HotSeatPhase; readonly label: string }[] = [
    { id: 'regular-season', label: 'Season' },
    { id: 'playoffs', label: 'Playoffs' },
    { id: 'lottery-and-draft', label: 'Draft' },
    { id: 'options-extensions-fa', label: 'Offseason' },
    { id: 'progression-and-retirements', label: 'Progress' },
    { id: 'next-season-setup', label: 'Roll' },
  ];
  const currentIdx = order.findIndex((entry) => entry.id === phase);
  return order.map((entry, idx) => ({
    id: entry.id,
    label: entry.label,
    state: idx < currentIdx ? 'complete' : idx === currentIdx ? 'current' : 'upcoming',
  }));
}

export function seasonTransitionSteps(phase: HotSeatPhase): readonly {
  readonly id: string;
  readonly label: string;
  readonly state: 'complete' | 'current' | 'upcoming';
}[] {
  const order: readonly { readonly id: HotSeatPhase; readonly label: string }[] = [
    { id: 'lottery-and-draft', label: 'Lottery & Draft' },
    { id: 'options-extensions-fa', label: 'Offseason' },
    { id: 'progression-and-retirements', label: 'Progression' },
    { id: 'next-season-setup', label: 'Rollover' },
  ];
  const currentIndex = order.findIndex((entry) => entry.id === phase);
  return order.map((entry, index) => ({
    id: entry.id,
    label: entry.label,
    state:
      currentIndex < 0
        ? 'upcoming'
        : index < currentIndex
          ? 'complete'
          : index === currentIndex
            ? 'current'
            : 'upcoming',
  }));
}

export function seatStatusLabel(status: HotSeatSeatStatus): string {
  switch (status) {
    case 'safe':
      return 'Seat safe';
    case 'warm':
      return 'Seat warm';
    case 'hot':
      return 'Hot seat';
    case 'final-warning':
      return 'Final warning';
    case 'fired':
      return 'Fired';
  }
}

export function seatStatusTone(
  status: HotSeatSeatStatus,
): 'positive' | 'accent' | 'negative' | 'neutral' {
  switch (status) {
    case 'safe':
      return 'positive';
    case 'warm':
      return 'accent';
    case 'hot':
    case 'final-warning':
    case 'fired':
      return 'negative';
  }
}

export function playoffFinishLabel(finish: RewritePlayoffFinish | null): string {
  switch (finish) {
    case 'champion':
      return 'Champion';
    case 'finals':
      return 'Finals';
    case 'conference-finals':
      return 'Conf. Finals';
    case 'semifinals':
      return 'Semifinals';
    case 'first-round':
      return 'First Round';
    case 'missed':
      return 'Missed playoffs';
    default:
      return '—';
  }
}

/** Gold strictly reserved for rings, banners, and A+. */
export function isGoldGrade(grade: HotSeatGrade | null | undefined): boolean {
  return grade === 'A+';
}

export function gmPersonalityLabel(personality: TradeGmPersonality): string {
  switch (personality) {
    case 'win-now-desperate':
      return 'Win-now';
    case 'tank-commander':
      return 'Rebuilding';
    case 'analytics-lab':
      return 'Analytics';
    case 'chaos-gm':
      return 'Wildcard';
    case 'balanced':
      return 'Balanced';
  }
}

export function gmPersonalityTone(
  personality: TradeGmPersonality,
): 'positive' | 'accent' | 'negative' | 'neutral' {
  switch (personality) {
    case 'win-now-desperate':
      return 'negative';
    case 'tank-commander':
      return 'positive';
    case 'chaos-gm':
      return 'accent';
    default:
      return 'neutral';
  }
}

export function patienceBandLabel(band: StarPatienceBand): string {
  switch (band) {
    case 'content':
      return 'Content';
    case 'restless':
      return 'Restless';
    case 'extension-refusal':
      return 'Refuses ext.';
    case 'trade-demand':
      return 'Trade demand';
  }
}

export function patienceBandTone(band: StarPatienceBand): 'positive' | 'accent' | 'negative' {
  switch (band) {
    case 'content':
      return 'positive';
    case 'restless':
      return 'accent';
    case 'extension-refusal':
    case 'trade-demand':
      return 'negative';
  }
}

export function moodDotColor(patience: number): string {
  if (patience >= 65) return 'var(--hs-good)';
  if (patience >= 45) return 'var(--hs-warn)';
  return 'var(--hs-bad)';
}

export function trainingIntensityLabel(intensity: HotSeatTrainingIntensity): string {
  switch (intensity) {
    case 'light':
      return 'Light';
    case 'standard':
      return 'Standard';
    case 'heavy':
      return 'Heavy';
  }
}

export function trainingIntensityHint(intensity: HotSeatTrainingIntensity): string {
  switch (intensity) {
    case 'light':
      return 'Lowers fatigue and injury risk; slower young-player growth.';
    case 'standard':
      return 'Balanced practice load, recovery, and progression.';
    case 'heavy':
      return 'Pushes development focus hardest; adds fatigue and soreness.';
  }
}

export function roleExpectationLabel(role: HotSeatRoleExpectation): string {
  switch (role) {
    case 'star':
      return 'Star';
    case 'starter':
      return 'Starter';
    case 'sixth-man':
      return 'Sixth man';
    case 'rotation':
      return 'Rotation';
    case 'development':
      return 'Development';
  }
}

export function moraleTone(morale: number): 'positive' | 'accent' | 'negative' {
  if (morale >= 65) return 'positive';
  if (morale >= 45) return 'accent';
  return 'negative';
}

export function trainingFocusLabel(focus: HotSeatTrainingFocus): string {
  switch (focus) {
    case 'shooting':
      return 'Shooting';
    case 'defense':
      return 'Defense';
    case 'playmaking':
      return 'Playmaking';
    case 'rebounding':
      return 'Rebounding';
    case 'athleticism':
      return 'Athleticism';
    case 'iq':
      return 'Basketball IQ';
  }
}

export function trainingFocusHint(focus: HotSeatTrainingFocus): string {
  switch (focus) {
    case 'shooting':
      return 'Extra finishing, midrange and three-point work in every session.';
    case 'defense':
      return 'Slides, closeouts and shell drills — perimeter and interior work.';
    case 'playmaking':
      return 'Ball-handling and passing reps that sharpen offensive reads.';
    case 'rebounding':
      return 'Box-out circuits and pursuit work on both boards.';
    case 'athleticism':
      return 'Speed, vertical and strength work — the physical edge.';
    case 'iq':
      return 'Film, positioning and decision-making for both ends.';
  }
}

export function offseasonProgramLabel(program: HotSeatOffseasonProgram): string {
  switch (program) {
    case 'skills':
      return 'Skills';
    case 'strength':
      return 'Strength';
    case 'recovery':
      return 'Recovery';
    case 'chemistry':
      return 'Chemistry';
  }
}

export function offseasonProgramHint(program: HotSeatOffseasonProgram): string {
  switch (program) {
    case 'skills':
      return 'Shooting and IQ gains; lighter on the body.';
    case 'strength':
      return 'Athleticism and rebounding gains, with real soreness.';
    case 'recovery':
      return 'Engineered rest — slower gains, gentler aging curve.';
    case 'chemistry':
      return 'Team bonding that steadies morale through the summer.';
  }
}

export function contractTypeLabel(type: OffseasonContractType): string {
  switch (type) {
    case 'cap-space':
      return 'Cap space';
    case 'bird-rights':
      return 'Bird rights';
    case 'room-exception':
      return 'Room MLE';
    case 'full-mle':
      return 'Full MLE';
    case 'taxpayer-mle':
      return 'Taxpayer MLE';
    case 'veteran-minimum':
      return 'Vet min';
    case 'rookie-scale':
      return 'Rookie scale';
  }
}

export function optionTypeLabel(option: OffseasonContractOption): string {
  switch (option) {
    case 'team':
      return 'Team option';
    case 'player':
      return 'Player option';
    case 'early-termination':
      return 'Early termination';
    case 'none':
      return 'Fully guaranteed';
  }
}

export function negotiationStatusLabel(
  status:
    | 'meeting'
    | 'bid-live'
    | 'countered'
    | 'offer-sheet'
    | 'sign-and-trade'
    | 'matched'
    | 'won'
    | 'lost'
    | 'closed',
): string {
  switch (status) {
    case 'meeting':
      return 'Agent meeting';
    case 'bid-live':
      return 'Bid live';
    case 'countered':
      return 'Camp countered';
    case 'offer-sheet':
      return 'Offer sheet live';
    case 'sign-and-trade':
      return 'Sign-and-trade';
    case 'matched':
      return 'Matched by incumbent';
    case 'won':
      return 'Signed';
    case 'lost':
      return 'Lost';
    case 'closed':
      return 'Closed';
  }
}

/** Broadcast pitch dimensions, in the order the meeting room reads them. */
export const PITCH_DIMENSIONS = [
  { key: 'money', label: 'Money' },
  { key: 'role', label: 'Role & minutes' },
  { key: 'contender', label: 'Contender' },
  { key: 'loyalty', label: 'Loyalty' },
  { key: 'development', label: 'Development' },
  { key: 'city', label: 'City' },
] as const;
export type PitchDimensionKey = (typeof PITCH_DIMENSIONS)[number]['key'];

export function motivationLabel(motivation: OffseasonMotivation): string {
  switch (motivation) {
    case 'ring-chaser':
      return 'Ring chaser';
    case 'bag-chaser':
      return 'Money first';
    case 'spotlight-seeker':
      return 'Big role';
    case 'loyalist':
      return 'Loyalist';
  }
}

export function waveLabel(wave: OffseasonWave | null): string {
  switch (wave) {
    case 'wave-1-star':
      return 'Wave 1 · Stars';
    case 'wave-2-starter':
      return 'Wave 2 · Starters';
    case 'wave-3-roster-fill':
      return 'Wave 3 · Fill';
    default:
      return 'Complete';
  }
}

export function wirePersonaMeta(persona: WirePersona): {
  readonly label: string;
  readonly name: string;
  readonly handle: string;
  readonly initials: string;
  readonly color: string;
  readonly verified: boolean;
  readonly tagline: string;
} {
  switch (persona) {
    case 'insider':
      return {
        label: 'Insider',
        name: 'Front Office Wire',
        handle: '@FrontOfficeWire',
        initials: 'FO',
        color: '#38bdf8',
        verified: true,
        tagline: 'Insider intel & front-office buzz',
      };
    case 'hot-take':
      return {
        label: 'Debate Desk',
        name: 'Prime Time Takes',
        handle: '@PrimeTimeTakes',
        initials: 'DT',
        color: '#ef4444',
        verified: true,
        tagline: 'League debate, loud edition',
      };
    case 'stat-nerd':
      return {
        label: 'Analytics',
        name: 'Numbers Don’t Lie',
        handle: '@NumbersDontLie',
        initials: 'AN',
        color: '#a78bfa',
        verified: false,
        tagline: 'Analytics lab & surplus grades',
      };
    case 'petty-fan':
      return {
        label: 'Fan Pulse',
        name: 'Upper Deck Voice',
        handle: '@UpperDeckVoice',
        initials: 'FP',
        color: '#f59e0b',
        verified: false,
        tagline: 'Fan pulse from the cheap seats',
      };
    case 'player-quote':
      return {
        label: 'Locker Room',
        name: 'Inside the Tunnel',
        handle: '@InsideTheTunnel',
        initials: 'LR',
        color: '#22c55e',
        verified: true,
        tagline: 'Locker-room quotes, first',
      };
    case 'captain-obvious':
      return {
        label: 'Headline',
        name: 'League Desk',
        handle: '@LeagueDesk',
        initials: 'LD',
        color: '#94a3b8',
        verified: true,
        tagline: 'Headlines & league notices',
      };
  }
}

export function cleanWireText(text: string): string {
  return text
    .replace(/_([^_]+)_:/g, '$1:')
    .replace(/_([^_]+)_/g, '$1')
    .trim();
}

export function userRecordOf(state: HotSeatState): {
  readonly wins: number;
  readonly losses: number;
} {
  let wins = 0;
  let losses = 0;
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    if (game.homeTeamId === state.userTeamId) {
      if (game.homePoints > game.awayPoints) wins += 1;
      else losses += 1;
    } else if (game.awayTeamId === state.userTeamId) {
      if (game.awayPoints > game.homePoints) wins += 1;
      else losses += 1;
    }
  }
  return { wins, losses };
}

export function userTeamOf(state: HotSeatState): HotSeatTeam {
  const meta = scenarioMetaOf(state.header.scenarioId);
  return (
    state.teams.find((team) => team.teamId === state.userTeamId) ?? {
      teamId: state.userTeamId,
      displayName: meta.teamName,
      abbreviation: meta.abbreviation,
      conference: meta.conference,
      gmPersonality: 'balanced',
    }
  );
}

export function userRosterOf(state: HotSeatState): readonly HotSeatPlayer[] {
  return [...state.players]
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating);
}

export function seasonIndexOf(state: HotSeatState): number {
  return state.seasonYear - state.header.startedSeasonYear + 1;
}

export function titlesWonByUser(state: HotSeatState): number {
  return state.history.filter((archive) => archive.championTeamId === state.userTeamId).length;
}

export function finalsMadeByUser(state: HotSeatState): number {
  return state.history.filter(
    (archive) => archive.userPlayoffFinish === 'finals' || archive.userPlayoffFinish === 'champion',
  ).length;
}

export function seriesWinsByUser(state: HotSeatState): number {
  let total = 0;
  for (const archive of state.history) {
    for (const s of archive.playoffs?.series ?? []) {
      if (s.highTeamId !== state.userTeamId && s.lowTeamId !== state.userTeamId) continue;
      const userWins = s.games.filter((g) => g.winnerTeamId === state.userTeamId).length;
      const oppWins = s.games.length - userWins;
      if (userWins > oppWins) total += 1;
    }
  }
  for (const s of state.playoffs?.series ?? []) {
    if (s.highTeamId !== state.userTeamId && s.lowTeamId !== state.userTeamId) continue;
    const userWins = s.games.filter((g) => g.winnerTeamId === state.userTeamId).length;
    const oppWins = s.games.length - userWins;
    if (userWins >= 4 && userWins > oppWins) total += 1;
  }
  return total;
}

export function mandateProgressOf(state: HotSeatState): {
  readonly label: string;
  readonly current: number;
  readonly target: number;
  readonly unit: string;
} {
  const mandate = state.header.ownerMandate;
  if (mandate.kind === 'win-titles') {
    return {
      label: 'Championship progress',
      current: titlesWonByUser(state),
      target: mandate.targetTitles ?? 2,
      unit: 'banners',
    };
  }
  if (mandate.kind === 'reach-finals') {
    return {
      label: 'NBA Finals target',
      current: finalsMadeByUser(state),
      target: 1,
      unit: 'trip',
    };
  }
  if (mandate.kind === 'win-playoff-series') {
    return {
      label: 'Playoff series target',
      current: seriesWinsByUser(state),
      target: mandate.targetSeriesWins ?? 1,
      unit: 'series win',
    };
  }
  return {
    label: 'Championship progress',
    current: titlesWonByUser(state),
    target: 1,
    unit: 'banner',
  };
}

export function scenarioCoreCards(state: HotSeatState): {
  readonly label: string;
  readonly mandatory: boolean;
  readonly cards: readonly {
    readonly name: string;
    readonly onTeam: boolean;
    readonly player: HotSeatPlayer | null;
  }[];
} {
  const roster = userRosterOf(state);
  const scenarioId = state.header.scenarioId;
  const meta = scenarioMetaOf(scenarioId);
  const rule = getHotSeatScenarioRule(scenarioId);
  if (rule !== null && rule.corePlayers.length > 0) {
    return {
      label: rule.corePlayers.length > 1 ? 'Mandatory core' : 'Franchise cornerstone',
      mandatory: true,
      cards: rule.corePlayers.map((core) => {
        const player =
          roster.find((entry) =>
            core.tokens.some((tok) => entry.displayName.toLowerCase().includes(tok)),
          ) ?? null;
        return { name: core.label, onTeam: player !== null, player };
      }),
    };
  }
  const names = meta.featuredPlayerNames.slice(0, 3);
  return {
    label: scenarioId === 'phi-2013' ? 'Young core watch' : 'Veteran window core',
    mandatory: false,
    cards: names.map((name) => {
      const player = roster.find((entry) => entry.displayName === name) ?? null;
      return { name, onTeam: player !== null, player };
    }),
  };
}

export function seatHeatMeta(
  status: HotSeatSeatStatus,
  ungraded = false,
): {
  readonly label: string;
  readonly color: string;
  readonly bg: string;
  readonly border: string;
  readonly level: 1 | 2 | 3 | 4;
  readonly pipColors: readonly [string, string, string, string];
} {
  const pipColors = ['#38bdf8', '#22c55e', '#f59e0b', '#ef4444'] as const;
  if (ungraded) {
    return {
      label: 'Cool · Ungraded',
      color: '#7dd3fc',
      bg: 'rgb(56 189 248 / 0.14)',
      border: 'rgb(56 189 248 / 0.45)',
      level: 1,
      pipColors,
    };
  }
  switch (status) {
    case 'safe':
      return {
        label: 'Seat safe',
        color: '#4ade80',
        bg: 'rgb(34 197 94 / 0.14)',
        border: 'rgb(34 197 94 / 0.45)',
        level: 2,
        pipColors,
      };
    case 'warm':
      return {
        label: 'Seat warm',
        color: '#fcd34d',
        bg: 'rgb(245 158 11 / 0.16)',
        border: 'rgb(245 158 11 / 0.5)',
        level: 3,
        pipColors,
      };
    case 'hot':
      return {
        label: 'Hot seat',
        color: '#fb923c',
        bg: 'rgb(249 115 22 / 0.18)',
        border: 'rgb(249 115 22 / 0.55)',
        level: 4,
        pipColors,
      };
    case 'final-warning':
      return {
        label: 'Final warning',
        color: '#fca5a5',
        bg: 'rgb(239 68 68 / 0.2)',
        border: 'rgb(239 68 68 / 0.62)',
        level: 4,
        pipColors,
      };
    case 'fired':
      return {
        label: 'Fired',
        color: '#fca5a5',
        bg: 'rgb(239 68 68 / 0.22)',
        border: 'rgb(239 68 68 / 0.65)',
        level: 4,
        pipColors,
      };
  }
}

export function isDarkLogoTeam(teamId: string): boolean {
  return teamId === 'spurs' || teamId === 'nets';
}

export function regularSeasonPacingOf(state: HotSeatState): {
  readonly gamesPlayed: number;
  readonly totalGames: number;
  readonly deadlineGame: number;
  readonly lastOpenTradeGame: number;
  readonly gamesLeftToLastChance: number;
  readonly gamesLeftToSeasonEnd: number;
  readonly beforeDeadline: boolean;
  readonly atLastChance: boolean;
  readonly afterDeadline: boolean;
  readonly simTenStep: number;
} {
  const totalGames = 82;
  const gamesPlayed = state.season.completedRegularSlots;
  const deadlineGame = state.header.tradeDeadlineSlot;
  const lastOpenTradeGame = Math.max(0, deadlineGame - 1);
  const gamesLeftToLastChance = Math.max(0, lastOpenTradeGame - gamesPlayed);
  const gamesLeftToSeasonEnd = Math.max(0, totalGames - gamesPlayed);
  const isRegular = state.phase === 'regular-season';
  const beforeDeadline = isRegular && gamesPlayed < lastOpenTradeGame;
  const atLastChance = isRegular && gamesPlayed === lastOpenTradeGame;
  const afterDeadline = isRegular && gamesPlayed >= deadlineGame;
  const simTenStep = beforeDeadline
    ? Math.min(10, gamesLeftToLastChance)
    : afterDeadline
      ? Math.min(10, gamesLeftToSeasonEnd)
      : 0;
  return {
    gamesPlayed,
    totalGames,
    deadlineGame,
    lastOpenTradeGame,
    gamesLeftToLastChance,
    gamesLeftToSeasonEnd,
    beforeDeadline,
    atLastChance,
    afterDeadline,
    simTenStep,
  };
}

export function deadlineStatusOf(state: HotSeatState): {
  readonly label: string;
  readonly value: string;
  readonly urgent: boolean;
  readonly open: boolean;
  readonly lastChance: boolean;
} {
  if (state.phase === 'options-extensions-fa') {
    return { label: 'Trade window', value: 'Open', urgent: false, open: true, lastChance: false };
  }
  if (state.phase !== 'regular-season') {
    return {
      label: 'Trade window',
      value: 'Locked',
      urgent: false,
      open: false,
      lastChance: false,
    };
  }
  const pacing = regularSeasonPacingOf(state);
  if (pacing.afterDeadline) {
    return {
      label: 'Trade deadline',
      value: 'Passed',
      urgent: false,
      open: false,
      lastChance: false,
    };
  }
  if (pacing.atLastChance) {
    return {
      label: 'Trade deadline',
      value: 'Last chance',
      urgent: true,
      open: true,
      lastChance: true,
    };
  }
  return {
    label: 'Deadline',
    value: `${String(pacing.gamesLeftToLastChance)}G left`,
    urgent: pacing.gamesLeftToLastChance <= 10,
    open: true,
    lastChance: false,
  };
}

export function formatPlayerStatsShort(state: HotSeatState, playerId: string): string {
  const line = state.season.playerStats.find((entry) => entry.playerId === playerId);
  if (line === undefined || line.gamesPlayed === 0) return '0 GP';
  const g = line.gamesPlayed;
  return `${(line.points / g).toFixed(1)} / ${(line.rebounds / g).toFixed(1)} / ${(line.assists / g).toFixed(1)}`;
}

export function prospectInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return (parts[0] ?? '').slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ''}${parts.at(-1)?.[0] ?? ''}`.toUpperCase();
}

export function assetShortLabel(
  asset: HotSeatState['draftAssets'][number],
  teamAbbr: (id: string) => string,
): string {
  const round = asset.round === 1 ? '1st' : '2nd';
  if (asset.kind === 'swap') {
    return `${String(asset.draftYear)} ${round} swap vs ${teamAbbr(asset.counterpartyTeamId)}`;
  }
  return `${String(asset.draftYear)} ${round} (${teamAbbr(asset.originalTeamId)})`;
}

export function friendlyErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const colonIdx = raw.indexOf(': ');
  if (colonIdx > 0 && colonIdx < 28 && !raw.includes(' ')) return raw.slice(colonIdx + 2);
  return raw;
}

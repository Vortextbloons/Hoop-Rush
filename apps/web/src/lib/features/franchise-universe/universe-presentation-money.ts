import type { HotSeatSeatStatus, UniverseState } from '@hoop-rush/data-contracts';
import { frozenPickAssetIdsForState, historicalDisplayDollars, universeSimulationDollars } from '@hoop-rush/engine';
import { formatFixed, formatMillions } from '#lib/format.js';
import { economicsYearLabelForRun } from './entry/universe-shell.js';
import { scenarioMetaForId } from './universe-presentation-theme.ts';

export function displayDollarsOf(simulationDollars: number, scenarioId: string | undefined): number {
  return historicalDisplayDollars(Math.max(0, simulationDollars), scenarioId);
}

export function simulationDollarsFromDisplay(displayDollars: number, scenarioId: string | undefined): number {
  return universeSimulationDollars(Math.max(0, displayDollars), scenarioId);
}

export function salaryFromMillions(input: string, scenarioId: string | undefined): number | null {
  const dollars = Math.round(Number(input) * 1_000_000);
  if (!Number.isSafeInteger(dollars) || dollars < 100_000) return null;
  const salary = simulationDollarsFromDisplay(dollars, scenarioId);
  return Number.isSafeInteger(salary) && salary > 0 ? salary : null;
}

/**
 * Salary-input text (in display $M, one decimal) for an editable field.
 * Era mapping still runs through `displayDollarsOf`; tiny or invalid
 * simulation salaries fall back instead of rendering "NaN"/"0.0", which
 * the offer submit paths would reject or misread as a real $0 ask.
 */
export function displayMillionsInputOf(
  simulationDollars: number,
  scenarioId: string | undefined,
  options: { readonly fallbackM?: number; readonly minimumM?: number } = {},
): string {
  const fallbackM =
    options.fallbackM !== undefined && Number.isFinite(options.fallbackM) && options.fallbackM > 0 ? options.fallbackM : 0.5;
  const minimumM =
    options.minimumM !== undefined && Number.isFinite(options.minimumM) && options.minimumM > 0 ? Math.max(options.minimumM, 0.1) : 0.1;
  // Validate before the era conversion: the engine rejects non-finite amounts.
  const displayM =
    Number.isFinite(simulationDollars) && simulationDollars > 0 ? displayDollarsOf(simulationDollars, scenarioId) / 1_000_000 : Number.NaN;
  const candidate = Number.isFinite(displayM) && displayM > 0 ? displayM : fallbackM;
  return formatFixed(Math.max(candidate, minimumM), 1);
}

export function formatMoneyForScenario(simulationDollars: number, scenarioId: string | undefined): string {
  // Presentation boundary: non-finite amounts render as unavailable
  // (like `formatMillions`) instead of throwing in the era conversion.
  // Finite amounts keep the exact existing era mapping.
  if (!Number.isFinite(simulationDollars)) return '—';
  return formatMillions(displayDollarsOf(simulationDollars, scenarioId));
}

/** Nullish dollar amounts render as an em dash; finite ones format as money. */
export function formatNullableMoneyForScenario(simulationDollars: number | null | undefined, scenarioId: string | undefined): string {
  return simulationDollars === null || simulationDollars === undefined ? '—' : formatMoneyForScenario(simulationDollars, scenarioId);
}

/** Scenario-bound money formatter for components that thread `scenarioId` through every call. */
export function moneyFormatterForScenario(scenarioId: string | undefined): (simulationDollars: number | null | undefined) => string {
  return (simulationDollars) => formatNullableMoneyForScenario(simulationDollars, scenarioId);
}

/** Nullish/absent dollar amounts render as an em dash for compact rows. */
export function formatSignedMoneyForScenario(signedSimulationDollars: number, scenarioId: string | undefined): string {
  if (!Number.isFinite(signedSimulationDollars)) return '—';
  if (signedSimulationDollars < 0) {
    return `-${formatMoneyForScenario(Math.abs(signedSimulationDollars), scenarioId)}`;
  }
  return formatMoneyForScenario(signedSimulationDollars, scenarioId);
}

export function frozenAssetIdsOf(state: UniverseState): ReadonlySet<string> {
  try {
    return new Set(frozenPickAssetIdsForState(state));
  } catch {
    return new Set();
  }
}
/** Era dollar label for the actual run (its starting season), any variant. */
export function displayDollarYearLabelForRun(run: UniverseState): string {
  const meta = scenarioMetaForId(run.header.scenarioId);
  return meta === null ? economicsYearLabelForRun(run) : `${meta.startYear}$`;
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

export { defaultFrontOfficeSectionFor, phaseLabel, seasonLoopSteps, seasonTransitionSteps } from '@hoop-rush/engine';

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

export function seatStatusTone(status: HotSeatSeatStatus): 'positive' | 'accent' | 'negative' | 'neutral' {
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

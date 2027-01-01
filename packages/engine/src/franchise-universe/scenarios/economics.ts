import { OFFSEASON_CAP_LINE_DOLLARS } from '@hoop-rush/data-contracts';
import { roundToHundredThousands } from '../../offseason/index.ts';
import { eraCapDollarsForYear } from '../systems/era-fidelity.ts';

/**
 * Opening season-start year per scenario id, including the retired
 * `phi-2013` so legacy saves keep their era dollar display.
 */
const SCENARIO_OPENING_YEAR: Readonly<Record<string, number>> = {
  'okc-2012': 2012,
  'phi-2013': 2013,
  'bkn-2013': 2013,
  'sas-2023': 2023,
  'det-2023': 2023,
};

// One authoritative era cap table (systems/era-fidelity.ts): exact
// league-announced caps per season start year, interpolated between
// listed years and extrapolated outside them.
export function historicalOpeningCapDollarsForYear(seasonYear: number): number {
  return eraCapDollarsForYear(seasonYear);
}

export function historicalOpeningCapDollarsForScenario(scenarioId: string): number {
  const seasonYear = SCENARIO_OPENING_YEAR[scenarioId];
  if (seasonYear === undefined) {
    throw new Error(`hot seat scenario: unknown scenario ${scenarioId}`);
  }
  return historicalOpeningCapDollarsForYear(seasonYear);
}

/**
 * Hot Seat scenario dollars scaling only applies to the researched Hot Seat
 * starts (including the retired `phi-2013` for legacy-save display). Other
 * run ids (historical challenge ids) already work in simulation dollars
 * and stay unscaled.
 */
function scenarioScaleFor(scenarioId: string): number | null {
  if (!Object.hasOwn(SCENARIO_OPENING_YEAR, scenarioId)) return null;
  return OFFSEASON_CAP_LINE_DOLLARS / historicalOpeningCapDollarsForScenario(scenarioId);
}

function assertAmount(amount: number, helper: string): void {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error(`${helper}: amount must be a finite nonnegative number (got ${String(amount)})`);
  }
}

/**
 * Constant scenario opening-year dollars -> shared simulation dollars.
 * Simulation contracts live in OFFSEASON_CAP_LINE_DOLLARS units (the
 * modern offseason economy); historical scenarios preserve payroll/cap
 * ratios by scaling actual opening-year dollars by
 * capLine / realOpeningCap. Without a scenarioId the amount is already
 * in simulation units and is returned unchanged.
 */
export function universeSimulationDollars(amount: number, scenarioId?: string): number {
  assertAmount(amount, 'universeSimulationDollars');
  if (scenarioId === undefined) return amount;
  const scale = scenarioScaleFor(scenarioId);
  if (scale === null) return roundToHundredThousands(amount);
  return roundToHundredThousands(amount * scale);
}

export function universeSimulationDollarsForSeasonYear(amount: number, seasonYear: number): number {
  assertAmount(amount, 'universeSimulationDollars');
  const scale = OFFSEASON_CAP_LINE_DOLLARS / historicalOpeningCapDollarsForYear(seasonYear);
  return roundToHundredThousands(amount * scale);
}

/**
 * Simulation dollars -> constant scenario opening-year (display) dollars.
 * Inverse of universeSimulationDollars up to its $100k rounding step.
 */
export function historicalDisplayDollars(amount: number, scenarioId?: string): number {
  assertAmount(amount, 'historicalDisplayDollars');
  if (scenarioId === undefined) return amount;
  const scale = scenarioScaleFor(scenarioId);
  if (scale === null) return Math.round(amount);
  return Math.round(amount / scale);
}

export function hotSeatScenarioDollarsScale(scenarioId?: string): number {
  if (scenarioId === undefined) return 1;
  return scenarioScaleFor(scenarioId) ?? 1;
}

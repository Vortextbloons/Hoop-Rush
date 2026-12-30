import type { HotSeatSeatStatus, HotSeatState } from '@hoop-rush/data-contracts';
import {
  frozenPickAssetIdsForState,
  hotSeatDisplayDollars,
  hotSeatSimulationDollars,
} from '@hoop-rush/engine';
import { formatMillions } from '#lib/format.js';
import { economicsYearLabelForRun } from '../mynba/my-nba-shell.js';
import { scenarioMetaForId } from './hot-seat-presentation-theme.ts';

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

export function frozenAssetIdsOf(state: HotSeatState): ReadonlySet<string> {
  try {
    return new Set(frozenPickAssetIdsForState(state));
  } catch {
    return new Set();
  }
}

export function displayDollarYearLabel(scenarioId: string | null | undefined): string {
  const meta = scenarioMetaForId(scenarioId);
  return meta === null ? 'current$' : `${meta.startYear}$`;
}

/** Era dollar label for the actual run (its starting season), any variant. */
export function displayDollarYearLabelForRun(run: HotSeatState): string {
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

export {
  defaultFrontOfficeSectionFor,
  phaseLabel,
  seasonLoopSteps,
  seasonTransitionSteps,
} from '@hoop-rush/engine';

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

import type {
  OffseasonContractOption,
  OffseasonContractType,
  OffseasonSigningTool,
  UniverseOffseasonFreeAgentView,
} from '@hoop-rush/data-contracts';
import { formatFixed } from '#lib/format.js';
import { displayDollarsOf, displayMillionsInputOf, salaryFromMillions } from '../universe-presentation-money.js';

export interface FreeAgentBidForm {
  readonly contractType: OffseasonContractType;
  /** Salary field text, in display $M/yr (one decimal, except an unroundable Veteran Minimum). */
  readonly salaryM: string;
  readonly years: string;
  readonly option: OffseasonContractOption;
  /** True when the salary came from a live submitted bid, not the automatic ask fill. */
  readonly salaryEdited: boolean;
}

function positiveFinite(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * The signing tool the offer form opens on: your own Bird Rights first, then
 * cap space, then the MLEs. Anything else falls back to the first available
 * tool on the sheet (in practice the Veteran Minimum, the one tool every
 * team always has).
 */
export function preferredFreeAgentTool(
  tools: readonly OffseasonSigningTool[],
  fa: UniverseOffseasonFreeAgentView,
  userTeamId: string,
): OffseasonSigningTool | null {
  const available = tools.filter((tool) => tool.available);
  return (
    available.find((tool) => tool.tool === 'bird-rights' && fa.birdRights && fa.incumbentTeamId === userTeamId) ??
    available.find((tool) => tool.tool === 'cap-space') ??
    available.find((tool) => tool.tool === 'full-mle') ??
    available.find((tool) => tool.tool === 'taxpayer-mle') ??
    available.find((tool) => tool.tool === 'room-exception') ??
    available[0] ??
    null
  );
}

/**
 * Simulation dollars the form should open with for a given ask and tool: the
 * ask itself, capped at the tool's max so a player asking more than you can
 * pay fills to the max instead of an illegal number. Veteran Minimums pay
 * exactly their fixed salary, so the ask never applies there.
 */
export function defaultBidSalaryDollars(askSimDollars: number, tool: OffseasonSigningTool | null): number {
  const ask = positiveFinite(askSimDollars);
  if (tool === null) return ask;
  if (tool.tool === 'veteran-minimum') return tool.maxSalaryDollars;
  const max = positiveFinite(tool.maxSalaryDollars);
  if (max === 0) return ask;
  return Math.min(ask === 0 ? max : ask, max);
}

function tenthsInput(tenths: number): string {
  return formatFixed(tenths / 10, 1);
}

/**
 * Step a $M/yr input down in $0.1M increments until the salary it converts
 * back to fits under the tool max. The input rounds to the nearest $0.1M
 * (display) and converts back rounded to $100k (simulation), either of
 * which can nudge a filled-to-the-max number a hair over an arbitrary cap
 * room figure and make the opening offer illegal.
 */
function stepDownToToolMax(input: string, tool: OffseasonSigningTool, scenarioId: string | undefined): string {
  const value = Number(input);
  if (!Number.isFinite(value) || tool.maxSalaryDollars <= 0) return input;
  let tenths = Math.round(value * 10);
  while (tenths > 1) {
    const sim = salaryFromMillions(tenthsInput(tenths), scenarioId);
    if (sim !== null && sim <= tool.maxSalaryDollars) break;
    tenths -= 1;
  }
  return tenthsInput(Math.max(1, tenths));
}

/**
 * Veteran Minimums must pay exactly the fixed salary, but a $0.1M display
 * step cannot always name that amount (the era-converted figure lands
 * between steps). Find the nearest step that converts back exactly, and
 * fall back to a finer-grained input when no step does.
 */
function veteranMinimumInput(maxSimDollars: number, scenarioId: string | undefined): string {
  const nearest = displayMillionsInputOf(maxSimDollars, scenarioId);
  const base = Math.round(Number(nearest) * 10);
  for (const delta of [0, -1, 1, -2, 2, -3, 3]) {
    const tenths = base + delta;
    if (tenths >= 1 && salaryFromMillions(tenthsInput(tenths), scenarioId) === maxSimDollars) {
      return tenthsInput(tenths);
    }
  }
  const displayM = displayDollarsOf(maxSimDollars, scenarioId) / 1_000_000;
  for (const digits of [3, 4, 5, 6]) {
    const input = formatFixed(displayM, digits);
    if (salaryFromMillions(input, scenarioId) === maxSimDollars) return input;
  }
  return nearest;
}

/**
 * Salary field text for "fill in what this camp is asking", capped at the
 * selected tool's max. All amounts are simulation dollars in and display
 * $M text out; never pass a $M figure where dollars are expected.
 */
export function bidSalaryInputForAsk(askSimDollars: number, tool: OffseasonSigningTool | null, scenarioId: string | undefined): string {
  if (tool?.tool === 'veteran-minimum' && positiveFinite(tool.maxSalaryDollars) > 0) {
    return veteranMinimumInput(tool.maxSalaryDollars, scenarioId);
  }
  const input = displayMillionsInputOf(defaultBidSalaryDollars(askSimDollars, tool), scenarioId);
  return tool === null ? input : stepDownToToolMax(input, tool, scenarioId);
}

/** Salary field text for the most this tool can legally pay. */
export function maxedSalaryInputForTool(tool: OffseasonSigningTool, scenarioId: string | undefined): string {
  return bidSalaryInputForAsk(tool.maxSalaryDollars, tool, scenarioId);
}

/**
 * Salary after the user picks a different cap tool. An untouched (auto-filled)
 * salary re-fills to the ask under the new tool; a manually typed salary is
 * kept unless it no longer fits, in which case it drops to the new tool's
 * max. Veteran Minimums always reset to their exact fixed salary.
 */
export function salaryAfterToolChange(
  currentInput: string,
  salaryEdited: boolean,
  fa: UniverseOffseasonFreeAgentView,
  tool: OffseasonSigningTool,
  scenarioId: string | undefined,
): string {
  if (tool.tool === 'veteran-minimum') {
    return bidSalaryInputForAsk(fa.expectedSalaryDollars, tool, scenarioId);
  }
  if (!salaryEdited) return bidSalaryInputForAsk(fa.expectedSalaryDollars, tool, scenarioId);
  const sim = salaryFromMillions(currentInput, scenarioId);
  if (sim !== null && sim > tool.maxSalaryDollars) return maxedSalaryInputForTool(tool, scenarioId);
  return currentInput;
}

/**
 * Opening form state for one free agent. A live submitted bid restores its
 * own filed terms (that is what "Revise bid" edits); everyone else opens at
 * their ask, filled to the preferred tool's max when the ask is bigger.
 * Length opens at 3 years (2 from age 32), capped by the tool.
 */
export function bidFormForFreeAgent(
  fa: UniverseOffseasonFreeAgentView,
  tools: readonly OffseasonSigningTool[],
  userTeamId: string,
  scenarioId: string | undefined,
): FreeAgentBidForm {
  const live = fa.userOffer;
  if (live !== null && live !== undefined) {
    const tool = tools.find((entry) => entry.tool === live.contractType) ?? null;
    const years = Math.max(1, tool === null ? live.years : Math.min(live.years, tool.maxYears));
    return {
      contractType: live.contractType,
      salaryM: displayMillionsInputOf(live.firstYearSalaryDollars, scenarioId),
      years: String(years),
      option: years >= 2 ? live.option : 'none',
      salaryEdited: true,
    };
  }
  const tool = preferredFreeAgentTool(tools, fa, userTeamId);
  if (tool === null) {
    return {
      contractType: 'veteran-minimum',
      salaryM: bidSalaryInputForAsk(fa.expectedSalaryDollars, null, scenarioId),
      years: '1',
      option: 'none',
      salaryEdited: false,
    };
  }
  const years = Math.max(1, Math.min(tool.maxYears, fa.age >= 32 ? 2 : 3));
  return {
    contractType: tool.tool,
    salaryM: bidSalaryInputForAsk(fa.expectedSalaryDollars, tool, scenarioId),
    years: String(years),
    option: 'none',
    salaryEdited: false,
  };
}

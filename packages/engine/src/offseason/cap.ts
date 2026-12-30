import type {
  OffseasonCapSheet,
  OffseasonContractOffer,
  OffseasonContractOption,
  OffseasonContractType,
  OffseasonHardCap,
  OffseasonPayrollTier,
  OffseasonSigningTool,
} from '@hoop-rush/data-contracts';
import {
  OFFSEASON_CAP_LINE_DOLLARS,
  OFFSEASON_FIRST_APRON_DOLLARS,
  OFFSEASON_FULL_MLE_DOLLARS,
  OFFSEASON_FULL_MLE_MAX_YEARS,
  OFFSEASON_MAX_CONTRACT_YEARS,
  OFFSEASON_MAX_SALARY_DOLLARS,
  OFFSEASON_ROOKIE_SCALE_MAX_AGE,
  OFFSEASON_ROOKIE_SCALE_MAX_DOLLARS,
  OFFSEASON_ROOKIE_SCALE_MAX_YEARS,
  OFFSEASON_ROOM_EXCEPTION_DOLLARS,
  OFFSEASON_ROOM_EXCEPTION_MAX_YEARS,
  OFFSEASON_SECOND_APRON_DOLLARS,
  OFFSEASON_TAXPAYER_MLE_DOLLARS,
  OFFSEASON_TAXPAYER_MLE_MAX_YEARS,
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  OFFSEASON_VETERAN_MINIMUM_MAX_YEARS,
  offseasonCapSheetSchema,
} from '@hoop-rush/data-contracts';
import { fairSalaryDollarsFor } from '../trade/valuation.ts';

export const OFFSEASON_CONTRACT_TYPE_LABELS: Readonly<Record<OffseasonContractType, string>> = {
  'cap-space': 'Cap Space',
  'bird-rights': 'Bird Rights',
  'room-exception': 'Room Exception',
  'full-mle': 'Full MLE',
  'taxpayer-mle': 'Taxpayer MLE',
  'veteran-minimum': 'Veteran Minimum',
  'rookie-scale': 'Rookie Scale',
};

export const OFFSEASON_PAYROLL_TIER_LABELS: Readonly<Record<OffseasonPayrollTier, string>> = {
  'under-cap': 'Under cap',
  'over-cap-below-first-apron': 'Over cap, below 1st apron',
  'between-aprons': 'Between 1st and 2nd apron',
  'above-second-apron': 'Above 2nd apron',
};

export const OFFSEASON_HARD_CAP_LABELS: Readonly<Record<OffseasonHardCap, string>> = {
  none: 'No hard cap',
  'first-apron': 'Hard-capped at 1st apron',
  'second-apron': 'Hard-capped at 2nd apron',
};

export const OFFSEASON_ONE_TIME_TOOLS: readonly OffseasonContractType[] = [
  'room-exception',
  'full-mle',
  'taxpayer-mle',
];

export function formatOffseasonMoneyCompact(dollars: number): string {
  const rounded = Math.round(dollars);
  const sign = rounded < 0 ? '-' : '';
  const millions = Math.abs(rounded) / 1_000_000;
  if (millions >= 100) return `${sign}$${millions.toFixed(1)}M`;
  return `${sign}$${millions.toFixed(1)}M`;
}

export function roundToHundredThousands(value: number): number {
  return Math.round(value / 100_000) * 100_000;
}

export function clampDollars(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function offseasonPayrollTierFor(payrollDollars: number): OffseasonPayrollTier {
  if (!Number.isInteger(payrollDollars) || payrollDollars < 0) {
    throw new Error(
      `offseason payroll must be a nonnegative integer dollar amount (got ${String(payrollDollars)})`,
    );
  }
  if (payrollDollars <= OFFSEASON_CAP_LINE_DOLLARS) return 'under-cap';
  if (payrollDollars <= OFFSEASON_FIRST_APRON_DOLLARS) return 'over-cap-below-first-apron';
  if (payrollDollars <= OFFSEASON_SECOND_APRON_DOLLARS) return 'between-aprons';
  return 'above-second-apron';
}

export function hardCapForOffseasonTier(tier: OffseasonPayrollTier): OffseasonHardCap {
  if (tier === 'between-aprons') return 'first-apron';
  if (tier === 'above-second-apron') return 'second-apron';
  return 'none';
}

export function maxSalaryDollarsFor(): number {
  return OFFSEASON_MAX_SALARY_DOLLARS;
}

export function rookieScaleDollarsFor(overall: number, seasonYear: number): number {
  const fair = fairSalaryDollarsFor(overall, seasonYear);
  return roundToHundredThousands(
    Math.max(1_500_000, Math.min(OFFSEASON_ROOKIE_SCALE_MAX_DOLLARS, fair * 0.45)),
  );
}

export function isOneTimeOffseasonTool(tool: OffseasonContractType): boolean {
  return OFFSEASON_ONE_TIME_TOOLS.includes(tool);
}

function signingTool(
  tool: OffseasonContractType,
  available: boolean,
  maxSalaryDollars: number,
  maxYears: number,
  reason: string,
): OffseasonSigningTool {
  return {
    tool,
    available,
    maxSalaryDollars: Math.max(0, Math.round(maxSalaryDollars)),
    maxYears: Math.min(OFFSEASON_MAX_CONTRACT_YEARS, Math.max(1, maxYears)),
    reason,
  };
}

export interface OffseasonSigningToolsInput {
  readonly tier: OffseasonPayrollTier;
  readonly capSpaceDollars: number;
  readonly usedTools?: readonly OffseasonContractType[];
  readonly hasBirdRightsFreeAgents: boolean;
}

export function buildOffseasonSigningTools(
  input: OffseasonSigningToolsInput,
): OffseasonSigningTool[] {
  const used = new Set(input.usedTools ?? []);
  const underCap = input.tier === 'under-cap';
  const tools: OffseasonSigningTool[] = [];

  const capSpaceTool = signingTool(
    'cap-space',
    underCap && input.capSpaceDollars > 0,
    underCap ? input.capSpaceDollars : 0,
    OFFSEASON_MAX_CONTRACT_YEARS,
    underCap
      ? input.capSpaceDollars > 0
        ? `Under the cap with ${formatOffseasonMoneyCompact(input.capSpaceDollars)} in cap space.`
        : 'No cap space remaining.'
      : 'Only teams under the cap can sign with cap space.',
  );
  tools.push(capSpaceTool);

  const usedRoom = used.has('room-exception');
  tools.push(
    signingTool(
      'room-exception',
      underCap && !usedRoom,
      OFFSEASON_ROOM_EXCEPTION_DOLLARS,
      OFFSEASON_ROOM_EXCEPTION_MAX_YEARS,
      !underCap
        ? 'Only teams under the cap have the Room Exception.'
        : usedRoom
          ? 'Room Exception already used this offseason.'
          : 'Under-cap Room Exception (up to 2 years).',
    ),
  );

  const usedFullMle = used.has('full-mle');
  tools.push(
    signingTool(
      'full-mle',
      input.tier === 'over-cap-below-first-apron' && !usedFullMle,
      OFFSEASON_FULL_MLE_DOLLARS,
      OFFSEASON_FULL_MLE_MAX_YEARS,
      input.tier === 'under-cap'
        ? 'Under the cap: use cap space or the Room Exception.'
        : input.tier === 'between-aprons'
          ? 'Buyout and Full MLE tools are blocked above the first apron; Taxpayer MLE only.'
          : input.tier === 'above-second-apron'
            ? 'Blocked above the second apron: no MLE is available.'
            : usedFullMle
              ? 'Full MLE already used this offseason.'
              : 'Over cap, below the first apron: Full Non-Taxpayer MLE (up to 4 years).',
    ),
  );

  const usedTaxpayerMle = used.has('taxpayer-mle');
  tools.push(
    signingTool(
      'taxpayer-mle',
      input.tier === 'between-aprons' && !usedTaxpayerMle,
      OFFSEASON_TAXPAYER_MLE_DOLLARS,
      OFFSEASON_TAXPAYER_MLE_MAX_YEARS,
      input.tier === 'above-second-apron'
        ? 'Blocked above the second apron: no MLE is available.'
        : input.tier === 'under-cap'
          ? 'Only teams between the first and second aprons have the Taxpayer MLE.'
          : input.tier === 'over-cap-below-first-apron'
            ? 'Below the first apron: use the Full MLE instead.'
            : usedTaxpayerMle
              ? 'Taxpayer MLE already used this offseason.'
              : 'Between the aprons: Taxpayer MLE (up to 2 years).',
    ),
  );

  tools.push(
    signingTool(
      'veteran-minimum',
      true,
      OFFSEASON_VETERAN_MINIMUM_DOLLARS,
      OFFSEASON_VETERAN_MINIMUM_MAX_YEARS,
      'Available to every team (up to 2 years).',
    ),
  );

  tools.push(
    signingTool(
      'bird-rights',
      input.hasBirdRightsFreeAgents,
      OFFSEASON_MAX_SALARY_DOLLARS,
      OFFSEASON_MAX_CONTRACT_YEARS,
      input.hasBirdRightsFreeAgents
        ? 'Re-sign your own Bird Rights free agents above the cap.'
        : 'No Bird Rights free agents to re-sign.',
    ),
  );

  tools.push(
    signingTool(
      'rookie-scale',
      underCap && input.capSpaceDollars > 0,
      underCap
        ? Math.min(OFFSEASON_ROOKIE_SCALE_MAX_DOLLARS, input.capSpaceDollars)
        : OFFSEASON_ROOKIE_SCALE_MAX_DOLLARS,
      OFFSEASON_ROOKIE_SCALE_MAX_YEARS,
      underCap
        ? input.capSpaceDollars > 0
          ? `Under-cap Rookie Scale deal (age ${String(OFFSEASON_ROOKIE_SCALE_MAX_AGE)} or younger, up to 4 years).`
          : 'No cap space remaining for a Rookie Scale deal.'
        : 'Only teams under the cap with cap space can sign Rookie Scale deals.',
    ),
  );

  return tools;
}

export interface OffseasonCapSheetInput {
  readonly teamId: string;
  readonly payrollDollars: number;
  readonly birdRightsFreeAgentIds?: readonly string[];
  readonly usedTools?: readonly OffseasonContractType[];
  /** Locks the team's exception tier for the offseason while payroll moves. */
  readonly tier?: OffseasonPayrollTier;
  /** Active cap holds for expiring Bird Rights free agents. */
  readonly capHoldDollars?: number;
}

export function buildOffseasonCapSheet(input: OffseasonCapSheetInput): OffseasonCapSheet {
  if (!Number.isInteger(input.payrollDollars) || input.payrollDollars < 0) {
    throw new Error(
      `offseason cap sheet payroll must be a nonnegative integer (got ${String(input.payrollDollars)})`,
    );
  }
  const capHoldDollars = input.capHoldDollars ?? 0;
  if (!Number.isInteger(capHoldDollars) || capHoldDollars < 0) {
    throw new Error(
      `offseason cap hold must be a nonnegative integer (got ${String(capHoldDollars)})`,
    );
  }
  const committedDollars = input.payrollDollars + capHoldDollars;
  const tier = input.tier ?? offseasonPayrollTierFor(committedDollars);
  const capSpaceDollars = Math.max(0, OFFSEASON_CAP_LINE_DOLLARS - committedDollars);
  const birdRightsFreeAgentIds = [...(input.birdRightsFreeAgentIds ?? [])];
  const tools = buildOffseasonSigningTools({
    tier,
    capSpaceDollars,
    usedTools: input.usedTools,
    hasBirdRightsFreeAgents: birdRightsFreeAgentIds.length > 0,
  });
  return offseasonCapSheetSchema.parse({
    teamId: input.teamId,
    payrollDollars: input.payrollDollars,
    capSpaceDollars,
    tier,
    hardCappedAt: hardCapForOffseasonTier(tier),
    tools,
    birdRightsFreeAgentIds,
  });
}

export type OffseasonOfferViolationCode =
  | 'team-mismatch'
  | 'player-mismatch'
  | 'invalid-years'
  | 'invalid-option'
  | 'offer-arithmetic'
  | 'roster-full'
  | 'tool-unavailable'
  | 'exception-already-used'
  | 'apron-tool-blocked'
  | 'salary-above-tool-max'
  | 'years-above-tool-max'
  | 'vet-minimum-salary-fixed'
  | 'bird-rights-ineligible'
  | 'rookie-scale-ineligible'
  | 'rookie-option-invalid'
  | 'rookie-scale-salary';

export interface OffseasonOfferViolation {
  readonly code: OffseasonOfferViolationCode;
  readonly message: string;
}

export interface OffseasonOfferPlayerInfo {
  readonly playerId: string;
  readonly age: number;
  readonly overall: number;
  readonly incumbentTeamId: string | null;
  readonly birdRights: boolean;
}

export interface OffseasonOfferLegalityInput {
  readonly capSheet: OffseasonCapSheet;
  readonly offer: OffseasonContractOffer;
  readonly player: OffseasonOfferPlayerInfo;
  readonly seasonYear: number;
  readonly usedTools?: readonly OffseasonContractType[];
  readonly rosterSize?: number;
  readonly rosterMaxSize?: number;
}

export interface OffseasonOfferLegalityResult {
  readonly legal: boolean;
  readonly violations: readonly OffseasonOfferViolation[];
}

/**
 * Checks one free-agent offer against the team's cap sheet, exception tool,
 * player eligibility (Bird Rights / Rookie Scale), and optional roster limit.
 */
export function evaluateOfferLegality(
  input: OffseasonOfferLegalityInput,
): OffseasonOfferLegalityResult {
  const { capSheet, offer, player } = input;
  const violations: OffseasonOfferViolation[] = [];
  const add = (code: OffseasonOfferViolationCode, message: string): void => {
    violations.push({ code, message });
  };
  const typeLabel = OFFSEASON_CONTRACT_TYPE_LABELS[offer.contractType];
  const tool = capSheet.tools.find((entry) => entry.tool === offer.contractType);

  if (offer.teamId !== capSheet.teamId) {
    add(
      'team-mismatch',
      `Offer team ${offer.teamId} does not match cap sheet team ${capSheet.teamId}.`,
    );
  }
  if (offer.playerId !== player.playerId) {
    add(
      'player-mismatch',
      `Offer player ${offer.playerId} does not match evaluated player ${player.playerId}.`,
    );
  }
  const yearsValid =
    Number.isInteger(offer.years) &&
    offer.years >= 1 &&
    offer.years <= OFFSEASON_MAX_CONTRACT_YEARS;
  if (!yearsValid) {
    add(
      'invalid-years',
      `Offseason contracts must be 1-${String(OFFSEASON_MAX_CONTRACT_YEARS)} years (got ${String(offer.years)}).`,
    );
  }
  if (offer.option !== 'none' && (!yearsValid || offer.years < 2)) {
    add('invalid-option', 'Team/Player options require a contract of at least 2 years.');
  }
  const guaranteedYears = offer.years - (offer.option === 'none' ? 0 : 1);
  if (
    offer.totalDollars !== offer.firstYearSalaryDollars * offer.years ||
    offer.guaranteedDollars !== offer.firstYearSalaryDollars * guaranteedYears
  ) {
    add('offer-arithmetic', 'Offer total and guaranteed dollars must match a flat annual salary.');
  }

  if (
    input.rosterSize !== undefined &&
    input.rosterMaxSize !== undefined &&
    input.rosterSize >= input.rosterMaxSize
  ) {
    add(
      'roster-full',
      `Roster is full (${String(input.rosterSize)}/${String(input.rosterMaxSize)}).`,
    );
  }

  if (offer.contractType === 'full-mle' && capSheet.tier === 'between-aprons') {
    add(
      'apron-tool-blocked',
      'Buyout and Full MLE tools are blocked above the first apron; use the Taxpayer MLE (up to 2 years) or Veteran Minimums.',
    );
  } else if (
    capSheet.tier === 'above-second-apron' &&
    offer.contractType !== 'veteran-minimum' &&
    offer.contractType !== 'bird-rights'
  ) {
    add(
      'apron-tool-blocked',
      `${typeLabel} is blocked above the second apron; only Veteran Minimums and Bird Rights re-signings are allowed.`,
    );
  }

  if (offer.contractType === 'bird-rights') {
    if (player.incumbentTeamId !== capSheet.teamId || !player.birdRights) {
      add(
        'bird-rights-ineligible',
        `Bird Rights only apply to ${capSheet.teamId}'s own free agents with Bird Rights.`,
      );
    }
  }

  if (offer.contractType === 'rookie-scale') {
    if (player.age > OFFSEASON_ROOKIE_SCALE_MAX_AGE) {
      add(
        'rookie-scale-ineligible',
        `Rookie Scale deals require age ${String(OFFSEASON_ROOKIE_SCALE_MAX_AGE)} or younger (age ${String(player.age)}).`,
      );
    }
    if (offer.option === 'player') {
      add('rookie-option-invalid', 'Rookie Scale deals may only carry a team option.');
    }
    const scaleMax = rookieScaleDollarsFor(player.overall, input.seasonYear);
    if (offer.firstYearSalaryDollars > scaleMax) {
      add(
        'rookie-scale-salary',
        `Rookie Scale salary for ${String(player.overall)} OVR is capped at ${formatOffseasonMoneyCompact(scaleMax)}.`,
      );
    }
  }

  if (offer.contractType === 'veteran-minimum') {
    if (offer.firstYearSalaryDollars !== OFFSEASON_VETERAN_MINIMUM_DOLLARS) {
      add(
        'vet-minimum-salary-fixed',
        `Veteran Minimum deals must pay exactly ${formatOffseasonMoneyCompact(OFFSEASON_VETERAN_MINIMUM_DOLLARS)} in year one.`,
      );
    }
  }

  const used = new Set(input.usedTools ?? []);
  if (tool === undefined) {
    add('tool-unavailable', `Unknown signing tool ${offer.contractType}.`);
    return { legal: false, violations };
  }
  if (isOneTimeOffseasonTool(offer.contractType) && used.has(offer.contractType)) {
    add('exception-already-used', `${typeLabel} has already been used this offseason.`);
  } else if (!tool.available) {
    add('tool-unavailable', `${typeLabel} is unavailable: ${tool.reason}`);
  }

  if (
    offer.contractType !== 'veteran-minimum' &&
    offer.firstYearSalaryDollars > tool.maxSalaryDollars
  ) {
    add(
      'salary-above-tool-max',
      `${typeLabel} max salary is ${formatOffseasonMoneyCompact(tool.maxSalaryDollars)} (offer ${formatOffseasonMoneyCompact(offer.firstYearSalaryDollars)}).`,
    );
  }
  if (offer.years > tool.maxYears) {
    add(
      'years-above-tool-max',
      `${typeLabel} max length is ${String(tool.maxYears)} years (offer ${String(offer.years)}).`,
    );
  }

  return { legal: violations.length === 0, violations };
}

export function offerGuaranteedYears(option: OffseasonContractOption, years: number): number {
  return Math.max(1, years - (option === 'none' ? 0 : 1));
}

export function toolFor(
  capSheet: OffseasonCapSheet,
  tool: OffseasonContractType,
): OffseasonSigningTool | undefined {
  return capSheet.tools.find((entry) => entry.tool === tool);
}

export function availableToolsFor(capSheet: OffseasonCapSheet): readonly OffseasonSigningTool[] {
  return capSheet.tools.filter((entry) => entry.available);
}

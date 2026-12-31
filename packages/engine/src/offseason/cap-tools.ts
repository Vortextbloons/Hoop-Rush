import type {
  OffseasonCapSheet,
  OffseasonContractOffer,
  OffseasonContractType,
  OffseasonPayrollTier,
  OffseasonSigningTool,
} from '@hoop-rush/data-contracts';
import {
  OFFSEASON_CAP_BASE_SEASON_YEAR,
  OFFSEASON_FULL_MLE_MAX_YEARS,
  OFFSEASON_MAX_OFFER_YEARS,
  OFFSEASON_ROOKIE_SCALE_MAX_AGE,
  OFFSEASON_ROOKIE_SCALE_MAX_YEARS,
  OFFSEASON_ROOM_EXCEPTION_MAX_YEARS,
  OFFSEASON_TAXPAYER_MLE_MAX_YEARS,
  OFFSEASON_VETERAN_MINIMUM_MAX_YEARS,
  offseasonCapSheetSchema,
  offseasonContractGuaranteedDollarsFor,
  offseasonContractTotalDollarsFor,
} from '@hoop-rush/data-contracts';
import {
  OFFSEASON_CONTRACT_TYPE_LABELS,
  OFFSEASON_MAX_SALARY_TIER_LABELS,
  OFFSEASON_ONE_TIME_TOOLS,
  formatOffseasonMoneyCompact,
  hardCapForOffseasonTier,
  isNoTradeClauseEligible,
  maxRaisePercentForContractType,
  maxSalaryDollarsForServiceYears,
  maxSalaryTierForServiceYears,
  offseasonCapRulesFor,
  offseasonPayrollTierFor,
  rookieScaleDollarsFor,
  rookieScaleDollarsForPick,
  yearsOfServiceForPlayer,
} from './cap-rules.ts';
import { offseasonApronPenaltyFor, offseasonLuxuryTaxFor } from './cap-tax.ts';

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
    maxYears: Math.min(OFFSEASON_MAX_OFFER_YEARS, Math.max(1, maxYears)),
    maxRaisePercent: maxRaisePercentForContractType(tool),
    reason,
  };
}

export interface OffseasonSigningToolsInput {
  readonly tier: OffseasonPayrollTier;
  readonly capSpaceDollars: number;
  readonly usedTools?: readonly OffseasonContractType[];
  readonly hasBirdRightsFreeAgents: boolean;
  readonly seasonYear?: number;
  readonly baseSeasonYear?: number;
}

export function buildOffseasonSigningTools(
  input: OffseasonSigningToolsInput,
): OffseasonSigningTool[] {
  const rules = offseasonCapRulesFor(
    input.seasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR,
    input.baseSeasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR,
  );
  const used = new Set(input.usedTools ?? []);
  const underCap = input.tier === 'under-cap';
  const tools: OffseasonSigningTool[] = [];

  const capSpaceTool = signingTool(
    'cap-space',
    underCap && input.capSpaceDollars > 0,
    underCap ? input.capSpaceDollars : 0,
    rules.nonBirdMaxYears,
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
      rules.roomExceptionDollars,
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
      rules.fullMleDollars,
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
      rules.taxpayerMleDollars,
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
      rules.veteranMinimumDollars,
      OFFSEASON_VETERAN_MINIMUM_MAX_YEARS,
      'Available to every team (up to 2 years).',
    ),
  );

  tools.push(
    signingTool(
      'bird-rights',
      input.hasBirdRightsFreeAgents,
      rules.maxSalaryDollars,
      rules.birdMaxYears,
      input.hasBirdRightsFreeAgents
        ? 'Re-sign your own Bird Rights free agents above the cap (up to 5 years).'
        : 'No Bird Rights free agents to re-sign.',
    ),
  );

  tools.push(
    signingTool(
      'rookie-scale',
      underCap && input.capSpaceDollars > 0,
      underCap
        ? Math.min(rules.rookieScaleMaxDollars, input.capSpaceDollars)
        : rules.rookieScaleMaxDollars,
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
  readonly tier?: OffseasonPayrollTier;
  readonly capHoldDollars?: number;
  readonly seasonYear?: number;
  readonly baseSeasonYear?: number;
  readonly deadMoneyDollars?: number;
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
  const seasonYear = input.seasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR;
  const baseSeasonYear = input.baseSeasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR;
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  const committedDollars = input.payrollDollars + capHoldDollars;
  const tier = input.tier ?? offseasonPayrollTierFor(committedDollars, seasonYear, baseSeasonYear);
  const capSpaceDollars = Math.max(0, rules.salaryCapDollars - committedDollars);
  const birdRightsFreeAgentIds = [...(input.birdRightsFreeAgentIds ?? [])];
  const tools = buildOffseasonSigningTools({
    tier,
    capSpaceDollars,
    usedTools: input.usedTools,
    hasBirdRightsFreeAgents: birdRightsFreeAgentIds.length > 0,
    seasonYear,
    baseSeasonYear,
  });
  const luxuryTax = offseasonLuxuryTaxFor(input.payrollDollars, seasonYear, baseSeasonYear);
  const penalty = offseasonApronPenaltyFor(tier, seasonYear);
  return offseasonCapSheetSchema.parse({
    teamId: input.teamId,
    payrollDollars: input.payrollDollars,
    capSpaceDollars,
    tier,
    hardCappedAt: hardCapForOffseasonTier(tier),
    tools,
    birdRightsFreeAgentIds,
    seasonYear,
    baseSeasonYear,
    taxLineDollars: rules.taxLineDollars,
    firstApronDollars: rules.firstApronDollars,
    secondApronDollars: rules.secondApronDollars,
    maxSalaryDollars: rules.maxSalaryDollars,
    luxuryTaxDollars: luxuryTax.billDollars,
    deadMoneyDollars: Math.max(0, Math.round(input.deadMoneyDollars ?? 0)),
    apronPickPenaltyYear: penalty.draftPickPenaltyYear,
    apronPenaltyNote: penalty.description,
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
  | 'salary-above-player-max'
  | 'years-above-tool-max'
  | 'raise-above-tool-max'
  | 'no-trade-clause-ineligible'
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
  readonly yearsOfService?: number;
  readonly draftYear?: number | null;
  readonly rookieScalePick?: number | null;
}

export interface OffseasonOfferLegalityInput {
  readonly capSheet: OffseasonCapSheet;
  readonly offer: OffseasonContractOffer;
  readonly player: OffseasonOfferPlayerInfo;
  readonly seasonYear: number;
  readonly baseSeasonYear?: number;
  readonly usedTools?: readonly OffseasonContractType[];
  readonly rosterSize?: number;
  readonly rosterMaxSize?: number;
}

export interface OffseasonOfferLegalityResult {
  readonly legal: boolean;
  readonly violations: readonly OffseasonOfferViolation[];
}

export function evaluateOfferLegality(
  input: OffseasonOfferLegalityInput,
): OffseasonOfferLegalityResult {
  const { capSheet, offer, player } = input;
  const baseSeasonYear =
    input.baseSeasonYear ?? capSheet.baseSeasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR;
  const rules = offseasonCapRulesFor(input.seasonYear, baseSeasonYear);
  const violations: OffseasonOfferViolation[] = [];
  const add = (code: OffseasonOfferViolationCode, message: string): void => {
    violations.push({ code, message });
  };
  const typeLabel = OFFSEASON_CONTRACT_TYPE_LABELS[offer.contractType];
  const tool = capSheet.tools.find((entry) => entry.tool === offer.contractType);
  const raisePercent = offer.raisePercent ?? 0;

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
    Number.isInteger(offer.years) && offer.years >= 1 && offer.years <= OFFSEASON_MAX_OFFER_YEARS;
  if (!yearsValid) {
    add(
      'invalid-years',
      `Offseason contracts must be 1-${String(OFFSEASON_MAX_OFFER_YEARS)} years (got ${String(offer.years)}).`,
    );
  }
  if (offer.option !== 'none' && (!yearsValid || offer.years < 2)) {
    add('invalid-option', 'Team/player/early-termination options require at least 2 years.');
  }
  const expectedTotal = offseasonContractTotalDollarsFor(
    offer.firstYearSalaryDollars,
    offer.years,
    raisePercent,
  );
  const expectedGuaranteed = offseasonContractGuaranteedDollarsFor(
    offer.firstYearSalaryDollars,
    offer.years,
    offer.option,
    raisePercent,
  );
  if (offer.totalDollars !== expectedTotal || offer.guaranteedDollars !== expectedGuaranteed) {
    add(
      'offer-arithmetic',
      'Offer total and guaranteed dollars must match the annual raise schedule.',
    );
  }
  const maxRaisePercent = maxRaisePercentForContractType(offer.contractType);
  if (raisePercent > maxRaisePercent) {
    add(
      'raise-above-tool-max',
      `${typeLabel} raises cap at ${String(maxRaisePercent)}% per year (offer ${String(raisePercent)}%).`,
    );
  }
  if (offer.noTradeClause === true) {
    if (
      !isNoTradeClauseEligible({
        yearsOfService: yearsOfServiceForPlayer(player, input.seasonYear),
        birdRights: player.birdRights,
        incumbentTeamId: player.incumbentTeamId,
        teamId: capSheet.teamId,
        contractType: offer.contractType,
      })
    ) {
      add(
        'no-trade-clause-ineligible',
        'A no-trade clause requires Bird Rights, 8+ years of service, and a re-signing with his own team.',
      );
    }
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
    if (offer.option === 'player' || offer.option === 'early-termination') {
      add('rookie-option-invalid', 'Rookie Scale deals may only carry a team option.');
    }
    const scaleMax =
      player.rookieScalePick !== undefined && player.rookieScalePick !== null
        ? rookieScaleDollarsForPick(player.rookieScalePick, input.seasonYear, baseSeasonYear)
        : rookieScaleDollarsFor(player.overall, input.seasonYear, null, baseSeasonYear);
    if (offer.firstYearSalaryDollars > scaleMax) {
      add(
        'rookie-scale-salary',
        player.rookieScalePick !== undefined && player.rookieScalePick !== null
          ? `Rookie Scale salary for pick #${String(player.rookieScalePick)} is capped at ${formatOffseasonMoneyCompact(scaleMax)}.`
          : `Rookie Scale salary for ${String(player.overall)} OVR is capped at ${formatOffseasonMoneyCompact(scaleMax)}.`,
      );
    }
  }

  const fixedMinimum = rules.veteranMinimumDollars;
  if (offer.contractType === 'veteran-minimum') {
    if (offer.firstYearSalaryDollars !== fixedMinimum) {
      add(
        'vet-minimum-salary-fixed',
        `Veteran Minimum deals must pay exactly ${formatOffseasonMoneyCompact(fixedMinimum)} in year one.`,
      );
    }
  }

  const serviceYears = yearsOfServiceForPlayer(player, input.seasonYear);
  const playerMaxSalary = maxSalaryDollarsForServiceYears(
    input.seasonYear,
    serviceYears,
    baseSeasonYear,
  );
  if (
    offer.contractType !== 'veteran-minimum' &&
    offer.contractType !== 'rookie-scale' &&
    offer.firstYearSalaryDollars > playerMaxSalary &&
    (tool === undefined || offer.firstYearSalaryDollars <= tool.maxSalaryDollars)
  ) {
    add(
      'salary-above-player-max',
      `${String(serviceYears)} years of service caps this player at ${formatOffseasonMoneyCompact(playerMaxSalary)} (${OFFSEASON_MAX_SALARY_TIER_LABELS[maxSalaryTierForServiceYears(serviceYears)]}); offer is ${formatOffseasonMoneyCompact(offer.firstYearSalaryDollars)}.`,
    );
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

export function toolFor(
  capSheet: OffseasonCapSheet,
  tool: OffseasonContractType,
): OffseasonSigningTool | undefined {
  return capSheet.tools.find((entry) => entry.tool === tool);
}

export function availableToolsFor(capSheet: OffseasonCapSheet): readonly OffseasonSigningTool[] {
  return capSheet.tools.filter((entry) => entry.available);
}

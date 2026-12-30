import type {
  OffseasonContractOffer,
  OffseasonContractOption,
  OffseasonContractType,
  OffseasonExtension,
  OffseasonOptionDecision,
  OffseasonOptionType,
  Seed,
  TradeGmPersonality,
  TradePlayer,
} from '@hoop-rush/data-contracts';
import {
  OFFSEASON_CAP_BASE_SEASON_YEAR,
  offseasonContractOfferSchema,
  offseasonExtensionSchema,
  offseasonOptionDecisionSchema,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import { fairSalaryDollarsFor } from '../trade/valuation.ts';
import {
  clampDollars,
  contractGuaranteedDollarsFor,
  contractTotalDollarsFor,
  formatOffseasonMoneyCompact,
  isNoTradeClauseEligible,
  maxContractYearsForContractType,
  maxRaisePercentForContractType,
  maxSalaryDollarsForPlayer,
  maxSalaryTierForServiceYears,
  OFFSEASON_MAX_SALARY_TIER_LABELS,
  offseasonCapRulesFor,
  roundToHundredThousands,
} from './cap.ts';
import { isExtensionRefused, patienceBandFor, STAR_PATIENCE_BAND_LABELS } from './patience.ts';

export function ageSalaryFactor(age: number): number {
  if (age <= 22) return 0.85;
  if (age <= 27) return 0.95;
  if (age <= 30) return 1;
  if (age <= 32) return 0.9;
  if (age <= 34) return 0.78;
  if (age <= 36) return 0.62;
  return 0.45;
}

export function expectedMarketSalaryDollars(
  player: {
    readonly age: number;
    readonly overall: number;
    readonly yearsOfService?: number;
    readonly draftYear?: number | null;
  },
  seasonYear: number,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): number {
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  const fair = fairSalaryDollarsFor(player.overall, seasonYear);
  const adjusted = fair * ageSalaryFactor(player.age);
  const playerMax = maxSalaryDollarsForPlayer(
    {
      age: player.age,
      ...(player.yearsOfService === undefined ? {} : { yearsOfService: player.yearsOfService }),
      ...(player.draftYear === undefined ? {} : { draftYear: player.draftYear }),
    },
    seasonYear,
    baseSeasonYear,
  );
  return roundToHundredThousands(
    clampDollars(
      adjusted,
      rules.veteranMinimumDollars,
      Math.min(rules.maxSalaryDollars, playerMax),
    ),
  );
}

export interface BuildContractOfferInput {
  readonly offerId: string;
  readonly teamId: string;
  readonly playerId: string;
  readonly contractType: OffseasonContractType;
  readonly firstYearSalaryDollars: number;
  readonly years: number;
  readonly option: OffseasonContractOption;
  readonly raisePercent?: number;
  readonly noTradeClause?: boolean;
}

export function buildContractOffer(input: BuildContractOfferInput): OffseasonContractOffer {
  if (!Number.isInteger(input.firstYearSalaryDollars) || input.firstYearSalaryDollars <= 0) {
    throw new Error(
      `offer first-year salary must be a positive integer (got ${String(input.firstYearSalaryDollars)})`,
    );
  }
  const maxYears = maxContractYearsForContractType(input.contractType);
  if (!Number.isInteger(input.years) || input.years < 1 || input.years > maxYears) {
    throw new Error(
      `offer years must be 1..${String(maxYears)} for ${input.contractType} (got ${String(input.years)})`,
    );
  }
  const maxRaise = maxRaisePercentForContractType(input.contractType);
  const raisePercent = input.raisePercent ?? 0;
  if (!Number.isFinite(raisePercent) || raisePercent < 0 || raisePercent > maxRaise) {
    throw new Error(
      `offer raise must be 0..${String(maxRaise)}% for ${input.contractType} (got ${String(raisePercent)})`,
    );
  }
  const totalDollars = contractTotalDollarsFor(
    input.firstYearSalaryDollars,
    input.years,
    raisePercent,
  );
  const guaranteedDollars = contractGuaranteedDollarsFor(
    input.firstYearSalaryDollars,
    input.years,
    input.option,
    raisePercent,
  );
  return offseasonContractOfferSchema.parse({
    offerId: input.offerId,
    teamId: input.teamId,
    playerId: input.playerId,
    contractType: input.contractType,
    firstYearSalaryDollars: input.firstYearSalaryDollars,
    years: input.years,
    option: input.option,
    ...(input.raisePercent === undefined ? {} : { raisePercent: input.raisePercent }),
    ...(input.noTradeClause === undefined ? {} : { noTradeClause: input.noTradeClause }),
    totalDollars,
    guaranteedDollars,
  });
}

export function optionTypeForPlayer(player: TradePlayer): OffseasonOptionType {
  if (player.contract.optionType !== undefined && player.contract.optionType !== 'none') {
    return player.contract.optionType;
  }
  if (player.contract.rookieScale) return 'team';
  if (player.age <= 25 && player.overall < 84) return 'team';
  return 'player';
}

export interface DecideOptionInput {
  readonly player: TradePlayer;
  readonly team: { readonly teamId: string; readonly displayName: string };
  readonly personality: TradeGmPersonality;
  readonly seasonYear: number;
  readonly baseSeasonYear?: number;
  readonly seed: Seed;
}

export function decideOption(input: DecideOptionInput): OffseasonOptionDecision {
  const { player } = input;
  if (!player.contract.option) {
    throw new Error(`player ${player.playerId} does not have a contract option`);
  }
  const optionType = optionTypeForPlayer(player);
  const expected = expectedMarketSalaryDollars(
    player,
    input.seasonYear,
    input.baseSeasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR,
  );
  const salary = player.contract.salaryDollars;
  const surplus = expected - salary;
  let exercised: boolean;

  if (optionType === 'player' || optionType === 'early-termination') {
    exercised = salary >= expected * 0.92;
  } else if (input.personality === 'tank-commander') {
    exercised =
      (player.age <= 25 && surplus >= 0) || (player.age <= 27 && surplus >= -0.05 * expected);
  } else if (input.personality === 'win-now-desperate') {
    exercised = surplus >= -0.25 * expected && (player.overall >= 70 || player.age <= 24);
  } else if (input.personality === 'analytics-lab') {
    exercised = surplus >= 0 && (player.age < 31 || surplus >= 0.15 * expected);
  } else if (input.personality === 'chaos-gm') {
    const rng = createRng(`${input.seed}:offseason:option:${input.team.teamId}:${player.playerId}`);
    const threshold = -0.12 + rng.next() * 0.24;
    exercised = surplus >= threshold * expected;
  } else {
    exercised = surplus >= -0.05 * expected;
  }

  const reason =
    optionType === 'early-termination'
      ? exercised
        ? `Player declines early termination and stays for ${formatOffseasonMoneyCompact(salary)} (market value ~${formatOffseasonMoneyCompact(expected)}).`
        : `Player exercises early termination on ${formatOffseasonMoneyCompact(salary)} to test free agency (market value ~${formatOffseasonMoneyCompact(expected)}).`
      : optionType === 'player'
        ? exercised
          ? `Player opts into ${formatOffseasonMoneyCompact(salary)} (market value ~${formatOffseasonMoneyCompact(expected)}).`
          : `Player declines ${formatOffseasonMoneyCompact(salary)} option to test free agency (market value ~${formatOffseasonMoneyCompact(expected)}).`
        : exercised
          ? `Team exercises ${formatOffseasonMoneyCompact(salary)} option (market value ~${formatOffseasonMoneyCompact(expected)}).`
          : `Team declines ${formatOffseasonMoneyCompact(salary)} option (market value ~${formatOffseasonMoneyCompact(expected)}).`;

  return offseasonOptionDecisionSchema.parse({
    playerId: player.playerId,
    displayName: player.displayName,
    teamId: input.team.teamId,
    teamName: input.team.displayName,
    optionType,
    salaryDollars: salary,
    exercised,
    reason,
  });
}

export function isEarlyExtensionEligible(player: TradePlayer): boolean {
  return (
    player.contract.yearsRemaining >= 1 &&
    player.contract.yearsRemaining <= 2 &&
    player.age <= 34 &&
    player.overall >= 78
  );
}

export function extensionSalaryDollars(
  player: TradePlayer,
  seasonYear: number,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): number {
  const expected = expectedMarketSalaryDollars(player, seasonYear, baseSeasonYear);
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  const factor = player.age <= 27 ? 1.05 : player.age <= 31 ? 0.98 : 0.88;
  const playerMax = maxSalaryDollarsForPlayer(player, seasonYear, baseSeasonYear);
  return roundToHundredThousands(
    clampDollars(
      expected * factor,
      rules.veteranMinimumDollars,
      Math.min(rules.maxSalaryDollars, playerMax),
    ),
  );
}

export function extensionYearsRemaining(player: TradePlayer): number {
  return Math.min(5, player.contract.yearsRemaining + 3);
}

export interface EarlyExtensionDecision {
  readonly eligible: boolean;
  readonly offered: boolean;
  readonly accepted: boolean | null;
  readonly newSalaryDollars: number | null;
  readonly newYearsRemaining: number | null;
  readonly reason: string;
}

export interface EvaluateEarlyExtensionInput {
  readonly player: TradePlayer;
  readonly team: { readonly teamId: string; readonly displayName: string };
  readonly personality: TradeGmPersonality;
  readonly seasonYear: number;
  readonly baseSeasonYear?: number;
  readonly patience: number;
  readonly seed: Seed;
}

function teamOffersEarlyExtension(
  player: TradePlayer,
  personality: TradeGmPersonality,
  teamId: string,
  seed: Seed,
): boolean {
  if (personality === 'tank-commander') {
    return player.age <= 26 && player.overall >= 80;
  }
  if (personality === 'win-now-desperate') {
    return player.overall >= 80 || (player.overall >= 76 && player.age <= 30);
  }
  if (personality === 'analytics-lab') {
    return player.age <= 31 && player.overall >= 80;
  }
  if (personality === 'chaos-gm') {
    const rng = createRng(`${seed}:offseason:extension:${teamId}:${player.playerId}`);
    return rng.chance(0.65);
  }
  return player.overall >= 79 && player.age <= 33;
}

export function evaluateEarlyExtensionDecision(
  input: EvaluateEarlyExtensionInput,
): EarlyExtensionDecision {
  const { player } = input;
  if (!isEarlyExtensionEligible(player)) {
    return {
      eligible: false,
      offered: false,
      accepted: null,
      newSalaryDollars: null,
      newYearsRemaining: null,
      reason: 'Not eligible for an early extension.',
    };
  }
  if (!teamOffersEarlyExtension(player, input.personality, input.team.teamId, input.seed)) {
    return {
      eligible: true,
      offered: false,
      accepted: null,
      newSalaryDollars: null,
      newYearsRemaining: null,
      reason: 'Team declined to offer an early extension.',
    };
  }
  const newSalaryDollars = extensionSalaryDollars(
    player,
    input.seasonYear,
    input.baseSeasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR,
  );
  const newYearsRemaining = extensionYearsRemaining(player);
  const patience = Math.max(0, Math.min(100, Math.round(input.patience)));
  const refusedForPatience = isExtensionRefused(patience);
  const openMarketChance = patience < 65 ? 0.42 : patience < 80 ? 0.28 : patience < 95 ? 0.2 : 0.14;
  const refusedForMarket =
    !refusedForPatience &&
    createRng(
      `${input.seed}:offseason:extension-test-market:${input.team.teamId}:${player.playerId}`,
    ).chance(openMarketChance);
  const refused = refusedForPatience || refusedForMarket;
  const bandLabel = STAR_PATIENCE_BAND_LABELS[patienceBandFor(patience)];
  return {
    eligible: true,
    offered: true,
    accepted: !refused,
    newSalaryDollars,
    newYearsRemaining,
    reason: refusedForPatience
      ? `Refused early extension at patience ${String(patience)} (${bandLabel}).`
      : refusedForMarket
        ? `Declined early extension to test the open market (patience ${String(patience)}, ${bandLabel}).`
        : `Accepted early extension: ${formatOffseasonMoneyCompact(newSalaryDollars)}/yr, ${String(newYearsRemaining)} total years (patience ${String(patience)}).`,
  };
}

export function buildExtensionRecord(input: {
  readonly player: TradePlayer;
  readonly team: { readonly teamId: string; readonly displayName: string };
  readonly decision: EarlyExtensionDecision;
  readonly patience: number;
}): OffseasonExtension {
  const { player, decision } = input;
  if (
    !decision.offered ||
    decision.newSalaryDollars === null ||
    decision.newYearsRemaining === null
  ) {
    throw new Error('cannot build an extension record when no extension was offered');
  }
  return offseasonExtensionSchema.parse({
    playerId: player.playerId,
    displayName: player.displayName,
    teamId: input.team.teamId,
    teamName: input.team.displayName,
    age: player.age,
    overall: player.overall,
    previousSalaryDollars: player.contract.salaryDollars,
    newSalaryDollars: decision.newSalaryDollars,
    previousYearsRemaining: player.contract.yearsRemaining,
    newYearsRemaining: decision.newYearsRemaining,
    accepted: decision.accepted === true,
    patience: Math.max(0, Math.min(100, Math.round(input.patience))),
    reason: decision.reason,
  });
}

export function applyEarlyExtension(
  player: TradePlayer,
  extension: OffseasonExtension,
): TradePlayer {
  if (!extension.accepted) return player;
  const qualifiesForNoTradeClause = isNoTradeClauseEligible({
    yearsOfService: player.yearsOfService,
    age: player.age,
    birdRights: true,
  });
  return {
    ...player,
    contract: {
      salaryDollars: extension.newSalaryDollars,
      yearsRemaining: extension.newYearsRemaining,
      rookieScale: false,
      option: false,
      optionType: 'none',
      birdRights: true,
      ...(player.contract.noTradeClause === true || qualifiesForNoTradeClause
        ? { noTradeClause: true }
        : {}),
    },
  };
}

export function describeMaxSalaryTier(player: TradePlayer, seasonYear: number): string {
  const service = player.yearsOfService ?? Math.max(0, Math.round(player.age) - 19);
  const tier = maxSalaryTierForServiceYears(service);
  const max = maxSalaryDollarsForPlayer(
    { ...player, yearsOfService: service },
    seasonYear,
    OFFSEASON_CAP_BASE_SEASON_YEAR,
  );
  return `${OFFSEASON_MAX_SALARY_TIER_LABELS[tier]} · ${formatOffseasonMoneyCompact(max)}`;
}

export function formatOptionDecision(decision: OffseasonOptionDecision): string {
  return `${decision.displayName} (${decision.optionType} option, ${formatOffseasonMoneyCompact(decision.salaryDollars)}): ${decision.exercised ? 'exercised' : 'declined'} — ${decision.reason}`;
}

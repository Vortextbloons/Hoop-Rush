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
  OFFSEASON_MAX_SALARY_DOLLARS,
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  offseasonContractOfferSchema,
  offseasonExtensionSchema,
  offseasonOptionDecisionSchema,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import { fairSalaryDollarsFor } from '../trade/valuation.ts';
import {
  clampDollars,
  formatOffseasonMoneyCompact,
  offerGuaranteedYears,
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
  player: { readonly age: number; readonly overall: number },
  seasonYear: number,
): number {
  const fair = fairSalaryDollarsFor(player.overall, seasonYear);
  const adjusted = fair * ageSalaryFactor(player.age);
  return roundToHundredThousands(
    clampDollars(adjusted, OFFSEASON_VETERAN_MINIMUM_DOLLARS, OFFSEASON_MAX_SALARY_DOLLARS),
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
}

/** Builds a validated flat-salary offer, deriving total and guaranteed dollars. */
export function buildContractOffer(input: BuildContractOfferInput): OffseasonContractOffer {
  if (!Number.isInteger(input.firstYearSalaryDollars) || input.firstYearSalaryDollars <= 0) {
    throw new Error(
      `offer first-year salary must be a positive integer (got ${String(input.firstYearSalaryDollars)})`,
    );
  }
  if (!Number.isInteger(input.years) || input.years < 1 || input.years > 4) {
    throw new Error(`offer years must be 1..4 (got ${String(input.years)})`);
  }
  const guaranteedYears = offerGuaranteedYears(input.option, input.years);
  return offseasonContractOfferSchema.parse({
    ...input,
    totalDollars: input.firstYearSalaryDollars * input.years,
    guaranteedDollars: input.firstYearSalaryDollars * guaranteedYears,
  });
}

/** Young/rookie contracts carry team options; established players carry player options. */
export function optionTypeForPlayer(player: TradePlayer): OffseasonOptionType {
  if (player.contract.rookieScale) return 'team';
  if (player.age <= 25 && player.overall < 84) return 'team';
  return 'player';
}

export interface DecideOptionInput {
  readonly player: TradePlayer;
  readonly team: { readonly teamId: string; readonly displayName: string };
  readonly personality: TradeGmPersonality;
  readonly seasonYear: number;
  readonly seed: Seed;
}

/**
 * Deterministic AI option decision. Player options compare the option salary
 * to age-adjusted market value; team options weigh contract surplus plus the
 * GM's personality (tank commanders cut expensive vets, win-now GMs tolerate
 * slight overpays, analytics labs demand positive surplus).
 */
export function decideOption(input: DecideOptionInput): OffseasonOptionDecision {
  const { player } = input;
  if (!player.contract.option) {
    throw new Error(`player ${player.playerId} does not have a contract option`);
  }
  const optionType = optionTypeForPlayer(player);
  const expected = expectedMarketSalaryDollars(player, input.seasonYear);
  const salary = player.contract.salaryDollars;
  const surplus = expected - salary;
  let exercised: boolean;

  if (optionType === 'player') {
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
    optionType === 'player'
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

export function extensionSalaryDollars(player: TradePlayer, seasonYear: number): number {
  const expected = expectedMarketSalaryDollars(player, seasonYear);
  const factor = player.age <= 27 ? 1.05 : player.age <= 31 ? 0.98 : 0.88;
  return roundToHundredThousands(
    clampDollars(
      expected * factor,
      OFFSEASON_VETERAN_MINIMUM_DOLLARS,
      OFFSEASON_MAX_SALARY_DOLLARS,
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

/**
 * Team decides whether to offer an early extension, then the player accepts
 * unless patience has fallen into the Extension Refusal band or worse.
 */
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
  const newSalaryDollars = extensionSalaryDollars(player, input.seasonYear);
  const newYearsRemaining = extensionYearsRemaining(player);
  const patience = Math.max(0, Math.min(100, Math.round(input.patience)));
  const refusedForPatience = isExtensionRefused(patience);
  // Even content stars occasionally bet on themselves and test the open market.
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

/** Builds a validated extension event and optionally applies the new contract. */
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
  return {
    ...player,
    contract: {
      salaryDollars: extension.newSalaryDollars,
      yearsRemaining: extension.newYearsRemaining,
      rookieScale: false,
      option: false,
      birdRights: true,
    },
  };
}

export function formatOptionDecision(decision: OffseasonOptionDecision): string {
  return `${decision.displayName} (${decision.optionType} option, ${formatOffseasonMoneyCompact(decision.salaryDollars)}): ${decision.exercised ? 'exercised' : 'declined'} — ${decision.reason}`;
}

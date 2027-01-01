import type { UniverseContract } from '@hoop-rush/data-contracts';
import {
  contractYearlySalariesFor,
  maxSalaryDollarsForPlayer,
  offseasonCapRulesFor,
  offseasonEraSalaryScaleForYear,
  rookieScaleDollarsFor,
  rookieScaleDollarsForPick,
  roundToHundredThousands,
} from '../../offseason/index.ts';
import { createRng } from '../../sim/rng.ts';
import { clamp } from '../util.ts';
import type { UniverseHistoricalPlayer } from './types.ts';

/**
 * Estimated contract for a historical player without researched terms.
 *
 * No real historical salary source ships with the catalog, so these deals are
 * deliberately cap-share based and deterministic per player-season: a steeper
 * star curve than the old overall bands, age/role/minutes adjustments, real
 * max tiers by service years, pick-based rookie scale when draft data exists,
 * and varied lengths/options instead of every veteran getting 4 years plus a
 * player option. The result is marked `contractSource: 'estimated'`.
 */
export interface HistoricalEstimatedContractInput {
  readonly player: UniverseHistoricalPlayer;
  readonly seasonKey: string;
  readonly seasonYear: number;
}

const MINUTES_FLOOR = 8;
const USAGE_NEUTRAL = 20;

function estimatedCapShare(input: {
  readonly overall: number;
  readonly age: number;
  readonly minutesPerGame: number | null;
  readonly gamesPlayed: number | null;
  readonly usageRate: number | null;
  readonly draftPick: number | null;
  readonly isRookie: boolean;
}): number {
  const curve = clamp((input.overall - 55) / 44, 0, 1);
  // Real slot shares of the cap drive this curve (2024-25 averages):
  // ~25% for a 90 overall, ~19% at 85, ~14% at 80, ~9% at 75, ~5% at
  // 70, with bench players falling to the veteran-minimum floor (~2%).
  // The old 1.5% floor paid the whole bench like rotation players and
  // pushed a typical 15-man payroll to ~1.3x the cap before apron play.
  let share = 0.004 + 0.38 * Math.pow(curve, 1.85);

  const age = input.age;
  let ageFactor: number;
  if (age <= 22) ageFactor = 0.9;
  else if (age <= 25) ageFactor = 0.96;
  else if (age <= 30) ageFactor = 1.04;
  else if (age <= 32) ageFactor = 0.98;
  else if (age <= 34) ageFactor = 0.92;
  else if (age <= 36) ageFactor = 0.84;
  else ageFactor = 0.74;
  // Stars keep getting paid past their prime; only fringe veterans crater.
  if (input.overall >= 88) ageFactor = 1 + (ageFactor - 1) * 0.5;
  share *= ageFactor;

  if (input.minutesPerGame !== null) {
    const minuteFactor = clamp((input.minutesPerGame - MINUTES_FLOOR) / 30, 0, 1);
    share *= 0.86 + 0.22 * minuteFactor;
  }
  if (input.gamesPlayed !== null && input.gamesPlayed < 45) {
    share *= 0.9 + 0.1 * clamp(input.gamesPlayed / 45, 0, 1);
  }
  if (input.usageRate !== null) {
    const usageFactor = clamp((input.usageRate - USAGE_NEUTRAL) / 18, -1, 1);
    share *= 1 + usageFactor * 0.06;
  }
  if (input.isRookie) share *= 0.55;
  else if (age <= 23 && input.draftPick !== null && input.draftPick <= 14) share *= 1.12;

  return Math.max(0.01, Math.min(0.35, share));
}

function rookieScaleSalaryFor(input: { readonly player: UniverseHistoricalPlayer; readonly seasonYear: number }): number {
  const overall = input.player.summaryRatings.overallRating;
  const pick = input.player.draftPick;
  if (pick !== undefined && pick !== null && pick >= 1 && pick <= 60) {
    return rookieScaleDollarsForPick(pick, input.seasonYear, input.seasonYear);
  }
  return rookieScaleDollarsFor(overall, input.seasonYear, null, input.seasonYear);
}

function estimatedContractShape(input: {
  readonly player: UniverseHistoricalPlayer;
  readonly age: number;
  readonly overall: number;
  readonly serviceYears: number;
  readonly rookieScale: boolean;
  readonly seasonKey: string;
  readonly seasonYear: number;
  readonly playerId: string;
}): { readonly yearsRemaining: number; readonly optionType: UniverseContract['optionType'] } {
  const rng = createRng(`${input.seasonKey}:contract-shape:${input.playerId}`);
  if (input.rookieScale) {
    const elapsed =
      input.player.draftYear !== undefined && input.player.draftYear !== null && input.player.draftYear > 0
        ? Math.max(0, input.seasonYear - input.player.draftYear)
        : 0;
    const yearsRemaining = clamp(4 - elapsed, 1, 4);
    return { yearsRemaining, optionType: yearsRemaining >= 2 ? 'team' : 'none' };
  }

  const { age, overall, serviceYears } = input;
  const star = overall >= 86;
  const rotation = overall >= 74;
  let years: number;
  if (age <= 21) years = overall >= 70 ? 4 : 3;
  else if (age <= 24) years = overall >= 78 ? 4 : rotation ? 4 : 3;
  else if (age <= 29) years = star ? (rng.chance(0.25) && serviceYears >= 7 ? 5 : 4) : rotation ? 4 : 3;
  else if (age <= 32) years = star ? 4 : rotation ? 3 : 2;
  else if (age <= 34) years = star ? 3 : rotation ? 2 : 1;
  else if (age <= 36) years = star ? 2 : 1;
  else years = 1;
  if (overall < 70 && years > 2) years = 2;
  if (overall < 64) years = 1;

  let optionType: UniverseContract['optionType'] = 'none';
  if (years >= 2) {
    if (age <= 24 && !star) {
      if (rng.chance(0.35)) optionType = 'team';
    } else if (star && age >= 25 && age <= 33) {
      if (rng.chance(0.4)) optionType = 'player';
    } else if (rotation && age >= 27 && age <= 32) {
      if (rng.chance(0.18)) optionType = 'player';
    } else if (age >= 35 && star) {
      if (rng.chance(0.25)) optionType = 'player';
    }
  }
  // A one-year estimated deal never carries an unresolved option: the engine's
  // option window belongs to the final year of a multi-year deal.
  if (years === 1) optionType = 'none';
  return { yearsRemaining: years, optionType };
}

export function estimatedHistoricalContract(input: HistoricalEstimatedContractInput): UniverseContract {
  const player = input.player;
  const age = clamp(Math.round(player.age ?? 25), 18, 45);
  const overall = player.summaryRatings.overallRating;
  const draftYear = player.draftYear ?? null;
  const draftPick = player.draftPick ?? null;
  const hasDraftYear = draftYear !== null && draftYear > 0;
  const serviceYears = hasDraftYear ? clamp(input.seasonYear - draftYear, 0, 22) : clamp(age - 19, 0, 22);
  const yearsSinceDraft = hasDraftYear ? input.seasonYear - draftYear : null;
  const isKnownDraftRookie = yearsSinceDraft !== null && yearsSinceDraft >= 0 && yearsSinceDraft <= 3;
  const isOldEraRookie = !hasDraftYear && player.isRookie === true && age <= 23;
  const rookieScale = isKnownDraftRookie || isOldEraRookie || player.isRookie === true;
  const rules = offseasonCapRulesFor(input.seasonYear, input.seasonYear);
  const rng = createRng(`${input.seasonKey}:contract:${player.playerId}`);

  const shape = estimatedContractShape({
    player,
    age,
    overall,
    serviceYears,
    rookieScale,
    seasonKey: input.seasonKey,
    seasonYear: input.seasonYear,
    playerId: player.playerId,
  });

  if (rookieScale) {
    const salary = Math.min(
      rules.maxSalaryDollars,
      Math.max(rules.veteranMinimumDollars, roundToHundredThousands(rookieScaleSalaryFor({ player, seasonYear: input.seasonYear }))),
    );
    const raisePercent = 5;
    return {
      salaryDollars: salary,
      yearsRemaining: shape.yearsRemaining,
      optionType: shape.yearsRemaining >= 2 ? 'team' : 'none',
      rookieScale: true,
      birdRights: false,
      contractType: 'rookie-scale',
      contractSource: 'estimated',
      signedSeasonKey: input.seasonKey as UniverseContract['signedSeasonKey'],
      salaryScheduleDollars: contractYearlySalariesFor(salary, shape.yearsRemaining, raisePercent),
      annualRaisePercent: raisePercent,
      ...(draftPick !== null && draftPick >= 1 && draftPick <= 60 ? { rookieScalePick: draftPick } : {}),
    };
  }

  const anchors = player.anchors;
  const minutesPerGame = anchors?.minutesPerGame ?? player.stamina?.historicalMpg ?? null;
  const gamesPlayed = anchors?.gamesPlayed ?? null;
  const usageRate = player.tendencies?.usageRate ?? null;
  const share = estimatedCapShare({
    overall,
    age,
    minutesPerGame: typeof minutesPerGame === 'number' && Number.isFinite(minutesPerGame) ? minutesPerGame : null,
    gamesPlayed: typeof gamesPlayed === 'number' && Number.isFinite(gamesPlayed) ? gamesPlayed : null,
    usageRate: typeof usageRate === 'number' && Number.isFinite(usageRate) ? usageRate : null,
    draftPick,
    isRookie: false,
  });
  const playerMax = maxSalaryDollarsForPlayer({ age, ...(draftYear === null ? {} : { draftYear }) }, input.seasonYear, input.seasonYear);
  // Older eras backtrack to the same real payroll band: their catalog
  // rotations are shallower, so the era scale lifts the whole market
  // (max-tier ceilings still bind) instead of only modern seasons.
  const rawSalary = rules.salaryCapDollars * share * offseasonEraSalaryScaleForYear(input.seasonYear);
  const ceil = Math.min(rules.maxSalaryDollars, playerMax);
  const rounded = Math.round(clamp(rawSalary, rules.veteranMinimumDollars, ceil) / 100_000) * 100_000;
  const salary = Math.max(rules.veteranMinimumDollars, Math.min(ceil, rounded));
  const birdRights = serviceYears >= 3;
  const raisePercent = birdRights ? 8 : 5;
  const hasRaises = rng.chance(0.8);
  const yearsRemaining = shape.yearsRemaining;
  return {
    salaryDollars: salary,
    yearsRemaining,
    optionType: yearsRemaining >= 2 ? shape.optionType : 'none',
    rookieScale: false,
    birdRights,
    contractSource: 'estimated',
    signedSeasonKey: input.seasonKey as UniverseContract['signedSeasonKey'],
    salaryScheduleDollars: contractYearlySalariesFor(salary, yearsRemaining, hasRaises ? raisePercent : 0),
    ...(hasRaises ? { annualRaisePercent: raisePercent } : {}),
  };
}

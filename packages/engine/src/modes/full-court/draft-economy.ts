import type {
  CapRushPayrollStatus,
  FullCourtDraftPick,
  FullCourtDraftState,
  FullCourtMoneyConfig,
  FullCourtSpendingEntry,
  FullCourtVariant,
  PlayerId,
  SimulationRatings,
} from '@hoop-rush/data-contracts';
import {
  FULL_COURT_MATCH_MINIMUM_PLAYERS,
  FULL_COURT_MIN_ROSTER_SIZE,
  fullCourtRosterLimit,
} from '@hoop-rush/data-contracts';
import { effectiveRatings, payrollStatusFor } from '../shared/salary.ts';
import type { FullCourtCatalogIndex } from './draft-catalog.ts';
import { fullCourtMinimumCompletionDollars } from './draft-catalog.ts';

export function fullCourtPayrollDollars(picks: readonly FullCourtDraftPick[]): number {
  return picks.reduce((total, pick) => total + pick.salaryDollars, 0);
}

export function fullCourtSpentDollars(spending: readonly FullCourtSpendingEntry[]): number {
  return spending.reduce((total, entry) => total + entry.dollars, 0);
}

export function fullCourtPerkSpendDollars(spending: readonly FullCourtSpendingEntry[]): number {
  return spending
    .filter((entry) => entry.kind === 'scouting')
    .reduce((total, entry) => total + entry.dollars, 0);
}

export function fullCourtWarChestDollars(state: {
  readonly money: FullCourtMoneyConfig;
  readonly spending: readonly FullCourtSpendingEntry[];
  readonly variant?: FullCourtVariant;
}): number {
  if (state.variant === 'sandbox') {
    return state.money.startingWarChestDollars - fullCourtPerkSpendDollars(state.spending);
  }
  return state.money.startingWarChestDollars - fullCourtSpentDollars(state.spending);
}

export function fullCourtPayrollStatus(
  payrollDollars: number,
  money: FullCourtMoneyConfig,
): CapRushPayrollStatus {
  return payrollStatusFor(payrollDollars, money);
}

export function fullCourtEffectiveRatings(
  ratings: SimulationRatings,
  payrollDollars: number,
  money: FullCourtMoneyConfig,
): SimulationRatings {
  return effectiveRatings(ratings, payrollDollars, {
    capLineDollars: money.capLineDollars,
    hardLimitDollars: money.hardLimitDollars,
  });
}

export type FullCourtPickRejectionReason =
  'phase-mismatch' | 'roster-full' | 'duplicate-player' | 'hard-limit' | 'cash' | 'completion';

export type FullCourtPickAssessment = {
  readonly payrollAfterPick: number;
  readonly warChestAfterPick: number;
  readonly minimumCompletionDollars: number | null;
  readonly projectedPayroll: number | null;
} & (
  | { readonly legal: true; readonly reason: null }
  | { readonly legal: false; readonly reason: FullCourtPickRejectionReason }
);

export function fullCourtAssessPick(input: {
  readonly index: FullCourtCatalogIndex;
  readonly state: FullCourtDraftState;
  readonly playerId: PlayerId;
  readonly salaryDollars: number;
}): FullCourtPickAssessment {
  const payrollAfterPick = fullCourtPayrollDollars(input.state.picks) + input.salaryDollars;
  const warChestAfterPick =
    fullCourtWarChestDollars(input.state) -
    (input.state.variant === 'sandbox' ? 0 : input.salaryDollars);
  const rejected = (
    reason: FullCourtPickRejectionReason,
    minimumCompletionDollars: number | null,
    projectedPayroll: number | null,
  ): FullCourtPickAssessment => ({
    legal: false,
    reason,
    payrollAfterPick,
    warChestAfterPick,
    minimumCompletionDollars,
    projectedPayroll,
  });

  if (input.state.stage !== 'drafting') return rejected('phase-mismatch', null, null);
  if (input.state.picks.length >= fullCourtRosterLimit(input.state.variant)) {
    return rejected('roster-full', null, null);
  }
  const excluded = new Set(input.state.picks.map((pick) => pick.player.playerId));
  if (excluded.has(input.playerId)) return rejected('duplicate-player', null, null);
  if (input.state.variant === 'sandbox') {
    return {
      legal: true,
      reason: null,
      payrollAfterPick,
      warChestAfterPick,
      minimumCompletionDollars: null,
      projectedPayroll: null,
    };
  }
  if (payrollAfterPick > input.state.money.hardLimitDollars) {
    return rejected('hard-limit', null, null);
  }
  if (warChestAfterPick < 0) return rejected('cash', null, null);

  const rosterAfter = input.state.picks.length + 1;
  if (rosterAfter >= FULL_COURT_MIN_ROSTER_SIZE) {
    return {
      legal: true,
      reason: null,
      payrollAfterPick,
      warChestAfterPick,
      minimumCompletionDollars: null,
      projectedPayroll: null,
    };
  }
  excluded.add(input.playerId);
  const minimumCompletionDollars = fullCourtMinimumCompletionDollars(
    input.index,
    excluded,
    FULL_COURT_MIN_ROSTER_SIZE - rosterAfter,
    input.state.pool,
  );
  if (minimumCompletionDollars === null) {
    return rejected('completion', null, null);
  }
  const projectedPayroll = payrollAfterPick + minimumCompletionDollars;
  if (projectedPayroll > input.state.money.hardLimitDollars) {
    return rejected('completion', minimumCompletionDollars, projectedPayroll);
  }
  if (warChestAfterPick < minimumCompletionDollars) {
    return rejected('cash', minimumCompletionDollars, projectedPayroll);
  }
  return {
    legal: true,
    reason: null,
    payrollAfterPick,
    warChestAfterPick,
    minimumCompletionDollars,
    projectedPayroll,
  };
}

export type FullCourtPurchaseRejectionReason = 'cash' | 'completion';

export interface FullCourtPurchaseAssessment {
  readonly priceDollars: number;
  readonly warChestAfterPurchase: number;
  readonly payrollDollars: number;
  readonly payrollStatus: CapRushPayrollStatus;
  readonly minimumCompletionDollars: number | null;
  readonly legal: boolean;
  readonly reason: FullCourtPurchaseRejectionReason | null;
}

export function fullCourtAssessPurchase(input: {
  readonly index: FullCourtCatalogIndex;
  readonly state: FullCourtDraftState;
  readonly priceDollars: number;
}): FullCourtPurchaseAssessment {
  if (!Number.isInteger(input.priceDollars) || input.priceDollars <= 0) {
    throw new Error(
      `full court purchase requires a positive integer dollar price (got ${String(input.priceDollars)})`,
    );
  }
  const payrollDollars = fullCourtPayrollDollars(input.state.picks);
  const warChestAfterPurchase = fullCourtWarChestDollars(input.state) - input.priceDollars;
  const base = {
    priceDollars: input.priceDollars,
    warChestAfterPurchase,
    payrollDollars,
    payrollStatus: fullCourtPayrollStatus(payrollDollars, input.state.money),
  };
  if (input.state.variant === 'sandbox') {
    return {
      ...base,
      minimumCompletionDollars: null,
      legal: warChestAfterPurchase >= 0,
      reason: warChestAfterPurchase < 0 ? 'cash' : null,
    };
  }
  if (warChestAfterPurchase < 0) {
    return { ...base, minimumCompletionDollars: null, legal: false, reason: 'cash' };
  }
  const missingPlayers = Math.max(0, FULL_COURT_MIN_ROSTER_SIZE - input.state.picks.length);
  if (missingPlayers === 0) {
    return { ...base, minimumCompletionDollars: null, legal: true, reason: null };
  }
  const excluded = new Set(input.state.picks.map((pick) => pick.player.playerId));
  const minimumCompletionDollars = fullCourtMinimumCompletionDollars(
    input.index,
    excluded,
    missingPlayers,
    input.state.pool,
  );
  if (minimumCompletionDollars === null) {
    return { ...base, minimumCompletionDollars: null, legal: false, reason: 'completion' };
  }
  if (warChestAfterPurchase < minimumCompletionDollars) {
    return { ...base, minimumCompletionDollars, legal: false, reason: 'cash' };
  }
  return { ...base, minimumCompletionDollars, legal: true, reason: null };
}

export interface FullCourtDepthForecast {
  readonly costDollars: number | null;
  readonly missingPlayers: number;
}

export function fullCourtDepthForecast(input: {
  readonly index: FullCourtCatalogIndex;
  readonly state: FullCourtDraftState;
}): FullCourtDepthForecast {
  const rosterSize = input.state.picks.length;
  if (input.state.stage === 'complete' || rosterSize >= fullCourtRosterLimit(input.state.variant)) {
    return { costDollars: null, missingPlayers: 0 };
  }
  if (input.state.variant === 'sandbox') {
    return {
      costDollars: null,
      missingPlayers: Math.max(0, FULL_COURT_MIN_ROSTER_SIZE - rosterSize),
    };
  }
  const excluded = new Set(input.state.picks.map((pick) => pick.player.playerId));
  const places = Math.max(1, FULL_COURT_MIN_ROSTER_SIZE - rosterSize);
  return {
    costDollars: fullCourtMinimumCompletionDollars(input.index, excluded, places, input.state.pool),
    missingPlayers: Math.max(0, FULL_COURT_MIN_ROSTER_SIZE - rosterSize),
  };
}

export function fullCourtAbsenceTolerance(rosterSize: number): number {
  return Math.max(0, rosterSize - FULL_COURT_MATCH_MINIMUM_PLAYERS);
}

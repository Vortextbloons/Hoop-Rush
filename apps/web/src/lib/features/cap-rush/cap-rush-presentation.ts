import type {
  CapRushBucket,
  CapRushHistoryPostseason,
  CapRushPayrollStatus,
  CapRushPlayerSeasonLine,
  CapRushSpinPurchaseId,
  CapRushVariant,
} from '@hoop-rush/data-contracts';
import { usagePossessions } from '#lib/format.js';
import { capRushConferenceRoundName, capRushRoundName } from '@hoop-rush/data-contracts';
import {
  capRushApronProgress,
  capRushApronReductions,
  type CapRushApronReduction,
} from '@hoop-rush/engine';

export { initialsOf } from '#lib/branding.js';

export function postseasonOutcomeLabel(postseason: CapRushHistoryPostseason): string {
  if (postseason.isUserChampion) return 'Champion';
  if (postseason.userStatus === 'champion') return 'Champion';
  if (postseason.userStatus === 'not-qualified') return 'Missed the playoffs';
  const round =
    postseason.conference === undefined
      ? capRushRoundName(postseason.userRound ?? 1)
      : capRushConferenceRoundName(postseason.userRound ?? 1);
  return `Out in the ${round.toLowerCase()}`;
}

export function postseasonResultClass(postseason: CapRushHistoryPostseason): string {
  if (postseason.isUserChampion) return 'border-accent/50 bg-accent/10 text-accent';
  if (postseason.userStatus === 'not-qualified')
    return 'border-line-strong bg-surface-2 text-muted-foreground';
  if (postseason.userStatus === 'eliminated')
    return 'border-negative/40 bg-negative/10 text-negative';
  return 'border-primary/40 bg-primary/10 text-primary';
}

export function variantLabel(variant: CapRushVariant): string {
  return variant === 'clash' ? 'Cap Clash' : 'Cap Roulette';
}

export function capRushSpinPurchaseLabel(purchase: CapRushSpinPurchaseId): string {
  return purchase === 'standard' ? 'Mutation Spark' : 'Mutation Surge';
}

export interface CapRushSpinOutcomeRow {
  readonly tier: 1 | 2 | 3;
  readonly label: string;
  readonly odds: number;
}

export function capRushSpinOutcomeRows(
  purchase: CapRushSpinPurchaseId,
  odds: Readonly<Record<1 | 2 | 3, number>>,
): CapRushSpinOutcomeRow[] {
  return ([1, 2, 3] as const).map((tier) => {
    const chance = odds[tier];
    let label: string;
    if (chance <= 0) {
      label = `No Tier ${String(tier)} outcome`;
    } else if (purchase === 'standard') {
      label = `1 Tier ${String(tier)} mutation`;
    } else if (tier === 1) {
      label = '3 Tier 1 mutations';
    } else if (tier === 2) {
      label = '2 mutations: 1 Tier 2 + 1 Tier 1';
    } else {
      label = '1 Tier 3 mutation';
    }
    return { tier, label, odds: chance };
  });
}

export function capStatusLabel(status: CapRushPayrollStatus): string {
  switch (status) {
    case 'under-cap':
      return 'Under the cap';
    case 'first-apron':
      return 'First apron';
    case 'second-apron':
      return 'Second apron';
    case 'illegal':
      return 'Over the hard limit';
  }
}

export function capStatusShortLabel(status: CapRushPayrollStatus): string {
  switch (status) {
    case 'under-cap':
      return 'Under';
    case 'first-apron':
      return '1st apron';
    case 'second-apron':
      return '2nd apron';
    case 'illegal':
      return 'Over';
  }
}

export function capStatusClass(status: CapRushPayrollStatus): string {
  switch (status) {
    case 'under-cap':
      return 'border-positive/40 bg-positive/10 text-positive';
    case 'first-apron':
      return 'border-accent/50 bg-accent/10 text-accent';
    case 'second-apron':
      return 'border-primary/50 bg-primary/10 text-primary';
    case 'illegal':
      return 'border-negative/50 bg-negative/10 text-negative';
  }
}

export function bucketLabel(bucket: CapRushBucket): string {
  switch (bucket) {
    case 'elite':
      return 'Elite';
    case 'star':
      return 'Star';
    case 'strong':
      return 'Strong';
    case 'rotation':
      return 'Rotation';
    case 'budget':
      return 'Budget';
    case 'wildcard':
      return 'Wildcard';
  }
}

export function bucketClass(bucket: CapRushBucket): string {
  switch (bucket) {
    case 'elite':
    case 'star':
      return 'border-accent/50 bg-accent/10 text-accent';
    case 'strong':
      return 'border-primary/40 bg-primary/10 text-primary';
    case 'rotation':
      return 'border-line-strong bg-surface-2 text-foreground';
    case 'budget':
      return 'border-line-soft bg-surface-1 text-muted-foreground';
    case 'wildcard':
      return 'border-dashed border-line-strong bg-surface-1 text-foreground';
  }
}

const RATING_LABELS: Record<string, string> = {
  passing: 'Passing',
  ballHandling: 'Ball handling',
  offensiveIq: 'Offensive IQ',
  defensiveIq: 'Defensive IQ',
  perimeterDefense: 'Perimeter defense',
  interiorDefense: 'Interior defense',
  threePoint: 'Three-point',
  midrange: 'Midrange',
  insideScoring: 'Inside scoring',
  closeShot: 'Close shot',
  offensiveRebound: 'Off. rebounding',
  defensiveRebound: 'Def. rebounding',
};

export interface ApronPenaltyRow {
  readonly label: string;
  readonly reduction: number;
}

export function apronPenaltyRows(payrollDollars: number): ApronPenaltyRow[] {
  return capRushApronReductions(payrollDollars).map(
    (entry: CapRushApronReduction): ApronPenaltyRow => ({
      label: RATING_LABELS[entry.field] ?? entry.field,
      reduction: entry.reduction,
    }),
  );
}

export function apronPressurePercent(payrollDollars: number): number {
  return Math.round(capRushApronProgress(payrollDollars) * 100);
}

export function apronPenaltyTitle(status: CapRushPayrollStatus): string {
  switch (status) {
    case 'first-apron':
      return 'Superstar Syndrome + Telegraphed Passes (1.2% extra interception chance per pass)';
    case 'second-apron':
      return 'Locker Room Meltdown + Telegraphed Passes (5% extra interception chance per pass) + Defensive Strike';
    default:
      return 'No apron penalties';
  }
}

export interface ApronImpactRow {
  readonly label: string;
  readonly original: number;
  readonly effective: number;
  readonly reduction: number;
}

export type CapRushCountingField =
  | 'points'
  | 'rebounds'
  | 'assists'
  | 'steals'
  | 'blocks'
  | 'turnovers'
  | 'fieldGoalsMade'
  | 'fieldGoalsAttempted'
  | 'freeThrowsMade'
  | 'freeThrowsAttempted'
  | 'threesMade'
  | 'threesAttempted';

/** Sums one counting field across a set of Cap Rush season lines. */
export function capRushLineTotal(
  lines: readonly CapRushPlayerSeasonLine[],
  field: CapRushCountingField,
): number {
  return lines.reduce((total, line) => total + line[field], 0);
}

/** Team usage possessions for a set of lines, the denominator behind USG%. */
export function capRushTeamUsage(lines: readonly CapRushPlayerSeasonLine[]): number {
  return usagePossessions(
    capRushLineTotal(lines, 'fieldGoalsAttempted'),
    capRushLineTotal(lines, 'freeThrowsAttempted'),
    capRushLineTotal(lines, 'turnovers'),
  );
}

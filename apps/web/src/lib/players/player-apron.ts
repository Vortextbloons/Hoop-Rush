import type { CapRushPayrollStatus } from '@hoop-rush/data-contracts';

export type PlayerApronStatus =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'projected';
      readonly tier: 'first' | 'second';
      readonly payrollDollars: number;
    }
  | {
      readonly kind: 'applied';
      readonly tier: 'first' | 'second';
      readonly payrollDollars: number;
    };

export interface PlayerApronReduction {
  readonly label: string;
  readonly original: number;
  readonly effective: number;
}

export interface PlayerApronView {
  readonly status: PlayerApronStatus;
  readonly progress: number;
  readonly reductions: readonly PlayerApronReduction[];
  readonly rules: readonly string[];
  readonly ruleDetail: string | null;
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

export function apronTierLabel(tier: 'first' | 'second'): string {
  return tier === 'first' ? 'First apron' : 'Second apron';
}

export function apronTierShortLabel(tier: 'first' | 'second'): string {
  return tier === 'first' ? '1st apron' : '2nd apron';
}

export function apronHeadlineReductions(
  reductions: readonly PlayerApronReduction[],
  limit = 2,
): readonly PlayerApronReduction[] {
  return [...reductions]
    .sort((left, right) => {
      const leftDrop = left.original - left.effective;
      const rightDrop = right.original - right.effective;
      return rightDrop - leftDrop;
    })
    .slice(0, limit);
}

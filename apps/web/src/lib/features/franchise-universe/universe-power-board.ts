import { buildUniversePowerBoard } from '@hoop-rush/engine';
import { memoizedUniverseSnapshot } from './universe-snapshot-cache.ts';

export function powerWinPctLabel(winPct: number): string {
  if (winPct >= 1) return '1.000';
  return `.${String(Math.round(winPct * 1000)).padStart(3, '0')}`;
}

export function powerStreakLabel(streak: number): string | null {
  if (streak > 0) return `W${String(streak)} streak`;
  if (streak < 0) return `L${String(Math.abs(streak))} streak`;
  return null;
}

export function powerConferenceLabel(conference: string): string {
  return conference === 'east' ? 'East' : 'West';
}

export function powerOddsLabel(odds: number): string {
  return `${String(Math.round(odds * 100))}%`;
}

export function powerOddsTone(odds: number): 'positive' | 'primary' | 'accent' | 'negative' | 'neutral' {
  if (odds >= 0.9) return 'positive';
  if (odds >= 0.5) return 'primary';
  if (odds >= 0.15) return 'accent';
  if (odds <= 0.01) return 'neutral';
  return 'negative';
}

export function powerTierTone(tier: string): 'accent' | 'primary' | 'positive' | 'neutral' {
  if (tier === 'contender') return 'accent';
  if (tier === 'playoff') return 'primary';
  if (tier === 'bubble') return 'positive';
  return 'neutral';
}

/** Rank span per tier (`#1–4`), computed in one pass instead of filtering rows per tier. */
export function powerTierRangesOf(rows: readonly { readonly tier: string; readonly rank: number }[]): ReadonlyMap<string, string> {
  const first = new Map<string, number>();
  const last = new Map<string, number>();
  for (const row of rows) {
    if (!first.has(row.tier)) first.set(row.tier, row.rank);
    last.set(row.tier, row.rank);
  }
  const ranges = new Map<string, string>();
  for (const [tier, lo] of first) {
    ranges.set(tier, `#${String(lo)}–${String(last.get(tier) ?? lo)}`);
  }
  return ranges;
}

/** Memoizes the power-board Monte Carlo for one immutable UI state snapshot. */
export const powerBoardOf = memoizedUniverseSnapshot((state) => buildUniversePowerBoard(state));

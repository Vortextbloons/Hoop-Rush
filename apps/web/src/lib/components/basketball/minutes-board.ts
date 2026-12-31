import type { MinutesBoardGroup, MinutesBoardRow } from '#lib/ui/player-view.js';

export type MinutesBoardBudgetState = 'balanced' | 'over' | 'under';

export type MinutesBoardBudgetTone = 'positive' | 'negative' | 'primary';

export interface MinutesBoardSummary {
  readonly allRows: readonly MinutesBoardRow[];
  readonly lockedCount: number;
  readonly activeCount: number;
  readonly dnpCount: number;
  readonly totalMinutes: number;
  readonly remainingMinutes: number;
  readonly budgetState: MinutesBoardBudgetState;
  readonly budgetTone: MinutesBoardBudgetTone;
  readonly budgetSummary: string;
}

export function summarizeMinutesBoard(
  groups: readonly MinutesBoardGroup[],
  budgetTotal: number,
): MinutesBoardSummary {
  const allRows = groups.flatMap((group) => group.rows);
  const lockedCount = allRows.filter((row) => row.locked === true).length;
  const activeCount = allRows.filter((row) => row.minutes > 0).length;
  const dnpCount = allRows.length - activeCount;
  const totalMinutes = allRows.reduce((sum, row) => sum + row.minutes, 0);
  const remainingMinutes = budgetTotal - totalMinutes;
  const budgetState: MinutesBoardBudgetState =
    remainingMinutes === 0 ? 'balanced' : remainingMinutes < 0 ? 'over' : 'under';
  const budgetTone: MinutesBoardBudgetTone =
    remainingMinutes === 0 ? 'positive' : remainingMinutes < 0 ? 'negative' : 'primary';
  const budgetSummary =
    remainingMinutes === 0
      ? `All ${String(budgetTotal)} minutes assigned.`
      : remainingMinutes > 0
        ? `${String(remainingMinutes)} ${remainingMinutes === 1 ? 'minute' : 'minutes'} left to assign.`
        : `${String(Math.abs(remainingMinutes))} ${Math.abs(remainingMinutes) === 1 ? 'minute' : 'minutes'} over ${String(budgetTotal)}.`;
  return {
    allRows,
    lockedCount,
    activeCount,
    dnpCount,
    totalMinutes,
    remainingMinutes,
    budgetState,
    budgetTone,
    budgetSummary,
  };
}

export interface MinutesBoardGroupTotal {
  readonly key: string;
  readonly label: string;
  readonly total: number;
  readonly pct: number;
  readonly active: number;
  readonly count: number;
}

export function groupMinutesTotals(
  groups: readonly MinutesBoardGroup[],
  budgetTotal: number,
): readonly MinutesBoardGroupTotal[] {
  return groups.map((group) => {
    const total = group.rows.reduce((sum, row) => sum + row.minutes, 0);
    const pct = budgetTotal > 0 ? Math.round((total / budgetTotal) * 100) : 0;
    const active = group.rows.filter((row) => row.minutes > 0).length;
    return {
      key: group.key,
      label: group.label,
      total,
      pct,
      active,
      count: group.rows.length,
    };
  });
}

export type MinutesBoardSegmentTone = 'negative' | 'warning' | 'primary' | 'accent';

export interface MinutesBoardSegment {
  readonly label: string;
  readonly total: number;
  readonly pct: number;
  readonly widthPct: number;
  readonly tone: MinutesBoardSegmentTone;
  readonly role: 'primary' | 'secondary' | 'over';
}

export function minutesBudgetSegments(
  groups: readonly MinutesBoardGroup[],
  groupTotals: readonly MinutesBoardGroupTotal[],
  totalMinutes: number,
  remainingMinutes: number,
  budgetTotal: number,
): readonly MinutesBoardSegment[] | null {
  if (groups.length < 2 || totalMinutes <= 0) return null;
  const over = remainingMinutes < 0;
  return groupTotals.map((group, index) => {
    const widthPct = over ? (group.total / totalMinutes) * 100 : (group.total / budgetTotal) * 100;
    const tone: MinutesBoardSegmentTone = over
      ? index % 2 === 0
        ? 'negative'
        : 'warning'
      : index % 2 === 0
        ? 'primary'
        : 'accent';
    return {
      label: group.label,
      total: group.total,
      pct: group.pct,
      widthPct,
      tone,
      role: over ? 'over' : index % 2 === 0 ? 'primary' : 'secondary',
    };
  });
}

export function minutesScaleMarks(maxPerPlayer: number): number[] {
  return [
    ...new Set([0, 0.25, 0.5, 0.75, 1].map((fraction) => Math.round(fraction * maxPerPlayer))),
  ];
}

export function clampMinutes(value: number, maxPerPlayer: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(maxPerPlayer, Math.round(value)));
}

export function isMinutesRowDisabled(
  row: Pick<MinutesBoardRow, 'disabled' | 'locked'>,
  disabled: boolean,
): boolean {
  return disabled || row.disabled === true || row.locked === true;
}

export function steppedMinutes(current: number, delta: number, maxPerPlayer: number): number {
  return clampMinutes(current + delta, maxPerPlayer);
}

export function formatMinutesDelta(delta: number): string {
  return delta > 0 ? `+${String(delta)}` : `−${String(Math.abs(delta))}`;
}

export function fatigueLevel(fatigue: number): 'high' | 'mid' | 'low' {
  if (fatigue >= 70) return 'high';
  if (fatigue >= 45) return 'mid';
  return 'low';
}

export const MINUTES_HOLD_DELAY_MS = 380;
export const MINUTES_HOLD_REPEAT_MS = 70;
export const MINUTES_CLICK_SUPPRESS_MS = 150;

export function isPrimaryHoldPointer(pointerType: string, button: number): boolean {
  return !(pointerType === 'mouse' && button !== 0);
}

import { describe, expect, test } from 'bun:test';
import type { MinutesBoardGroup, MinutesBoardRow } from '#lib/ui/player-view.js';
import {
  clampMinutes,
  fatigueLevel,
  formatMinutesDelta,
  groupMinutesTotals,
  isMinutesRowDisabled,
  isPrimaryHoldPointer,
  MINUTES_CLICK_SUPPRESS_MS,
  MINUTES_HOLD_DELAY_MS,
  MINUTES_HOLD_REPEAT_MS,
  minutesBudgetSegments,
  minutesScaleMarks,
  steppedMinutes,
  summarizeMinutesBoard,
} from './minutes-board.js';

function row(
  id: string,
  minutes: number,
  overrides: Partial<MinutesBoardRow> = {},
): MinutesBoardRow {
  return { id, name: id, minutes, ...overrides };
}

function groups(): readonly MinutesBoardGroup[] {
  return [
    {
      key: 'starters',
      label: 'Starters',
      rows: [row('a', 36, { locked: true }), row('b', 38)],
    },
    {
      key: 'bench',
      label: 'Bench',
      rows: [row('c', 24), row('d', 0, { locked: true })],
    },
  ];
}

describe('summarizeMinutesBoard', () => {
  test('computes totals, counts, and over-budget state/tones', () => {
    const summary = summarizeMinutesBoard(groups(), 100);
    expect(summary.allRows).toHaveLength(4);
    expect(summary.lockedCount).toBe(2);
    expect(summary.activeCount).toBe(3);
    expect(summary.dnpCount).toBe(1);
    expect(summary.totalMinutes).toBe(98);
    expect(summary.remainingMinutes).toBe(2);
    expect(summary.budgetState).toBe('under');
    expect(summary.budgetTone).toBe('primary');
    expect(summary.budgetSummary).toBe('2 minutes left to assign.');
  });

  test('handles balanced, singular, and over messages', () => {
    const balanced = summarizeMinutesBoard(
      [{ key: 'all', label: 'All', rows: [row('a', 100)] }],
      100,
    );
    expect(balanced.remainingMinutes).toBe(0);
    expect(balanced.budgetState).toBe('balanced');
    expect(balanced.budgetTone).toBe('positive');
    expect(balanced.budgetSummary).toBe('All 100 minutes assigned.');

    const oneLeft = summarizeMinutesBoard(
      [{ key: 'all', label: 'All', rows: [row('a', 99)] }],
      100,
    );
    expect(oneLeft.budgetSummary).toBe('1 minute left to assign.');

    const oneOver = summarizeMinutesBoard(
      [{ key: 'all', label: 'All', rows: [row('a', 101)] }],
      100,
    );
    expect(oneOver.remainingMinutes).toBe(-1);
    expect(oneOver.budgetState).toBe('over');
    expect(oneOver.budgetTone).toBe('negative');
    expect(oneOver.budgetSummary).toBe('1 minute over 100.');
  });
});

describe('group totals and budget segments', () => {
  test('summarizes per-group totals, percentages, and active counts', () => {
    const totals = groupMinutesTotals(groups(), 100);
    expect(totals).toEqual([
      { key: 'starters', label: 'Starters', total: 74, pct: 74, active: 2, count: 2 },
      { key: 'bench', label: 'Bench', total: 24, pct: 24, active: 1, count: 2 },
    ]);
    expect(groupMinutesTotals(groups(), 0)[0]?.pct).toBe(0);
  });

  test('builds under and over budget segments with alternating roles', () => {
    const groupList = groups();
    const totals = groupMinutesTotals(groupList, 100);
    const under = minutesBudgetSegments(groupList, totals, 98, 2, 100);
    expect(under).toEqual([
      { label: 'Starters', total: 74, pct: 74, widthPct: 74, tone: 'primary', role: 'primary' },
      { label: 'Bench', total: 24, pct: 24, widthPct: 24, tone: 'accent', role: 'secondary' },
    ]);

    const over = minutesBudgetSegments(groupList, totals, 98, -4, 100);
    expect(over?.[0]?.tone).toBe('negative');
    expect(over?.[0]?.role).toBe('over');
    expect(over?.[0]?.widthPct).toBeCloseTo((74 / 98) * 100);
    expect(over?.[1]?.tone).toBe('warning');

    expect(
      minutesBudgetSegments(groupList.slice(0, 1), totals.slice(0, 1), 74, -2, 100),
    ).toBeNull();
    expect(minutesBudgetSegments(groupList, totals, 0, 2, 100)).toBeNull();
  });
});

describe('scale, clamping, and display helpers', () => {
  test('dedupes scale marks for the max per player', () => {
    expect(minutesScaleMarks(48)).toEqual([0, 12, 24, 36, 48]);
    expect(minutesScaleMarks(2)).toEqual([0, 1, 2]);
  });

  test('clamps to finite whole minutes within the max', () => {
    expect(clampMinutes(Number.NaN, 48)).toBe(0);
    expect(clampMinutes(-3, 48)).toBe(0);
    expect(clampMinutes(51, 48)).toBe(48);
    expect(clampMinutes(12.6, 48)).toBe(13);
    expect(steppedMinutes(0, -1, 48)).toBe(0);
    expect(steppedMinutes(48, 1, 48)).toBe(48);
    expect(steppedMinutes(17, -1, 48)).toBe(16);
  });

  test('respects disabled, locked, and component-level disabled flags', () => {
    expect(isMinutesRowDisabled(row('a', 10), false)).toBe(false);
    expect(isMinutesRowDisabled(row('a', 10), true)).toBe(true);
    expect(isMinutesRowDisabled(row('a', 10, { disabled: true }), false)).toBe(true);
    expect(isMinutesRowDisabled(row('a', 10, { locked: true }), false)).toBe(true);
  });

  test('formats signed minute deltas with a true minus', () => {
    expect(formatMinutesDelta(3)).toBe('+3');
    expect(formatMinutesDelta(0)).toBe('−0');
    expect(formatMinutesDelta(-4)).toBe('−4');
  });

  test('buckets fatigue thresholds', () => {
    expect(fatigueLevel(70)).toBe('high');
    expect(fatigueLevel(69)).toBe('mid');
    expect(fatigueLevel(45)).toBe('mid');
    expect(fatigueLevel(44)).toBe('low');
  });

  test('only primary mouse pointers start a hold and timings stay stable', () => {
    expect(isPrimaryHoldPointer('mouse', 0)).toBe(true);
    expect(isPrimaryHoldPointer('mouse', 2)).toBe(false);
    expect(isPrimaryHoldPointer('touch', 0)).toBe(true);
    expect(isPrimaryHoldPointer('pen', 5)).toBe(true);
    expect([MINUTES_HOLD_DELAY_MS, MINUTES_HOLD_REPEAT_MS, MINUTES_CLICK_SUPPRESS_MS]).toEqual([
      380, 70, 150,
    ]);
  });
});

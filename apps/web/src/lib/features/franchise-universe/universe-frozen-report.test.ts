import { describe, expect, test } from 'bun:test';
import type { HotSeatState } from '@hoop-rush/data-contracts';
import { _initialViewModeFor } from './universe-controller-storage.ts';
import { canOpenFrozenReport } from './universe-presentation.ts';

type FrozenState = Pick<HotSeatState, 'phase' | 'status' | 'frozenOutcome'>;

function run(
  status: HotSeatState['status'],
  phase: HotSeatState['phase'],
  frozen: boolean,
): FrozenState {
  return {
    status,
    phase,
    frozenOutcome: (frozen ? { seasonKey: '2012-13' } : null) as HotSeatState['frozenOutcome'],
  };
}

function viewMode(state: FrozenState): 'report' | 'hub' {
  return _initialViewModeFor(state as HotSeatState);
}

describe('frozen report availability', () => {
  test('completed and fired runs frozen at the Finals can open the report and land on it', () => {
    for (const status of ['completed', 'fired'] as const) {
      const state = run(status, 'lottery-and-draft', true);
      expect(canOpenFrozenReport(state)).toBe(true);
      expect(viewMode(state)).toBe('report');
    }
  });

  test('continued runs keep the frozen report available but land in the hub', () => {
    const state = run('continued', 'lottery-and-draft', true);
    expect(canOpenFrozenReport(state)).toBe(true);
    expect(viewMode(state)).toBe('hub');
  });

  test('legacy next-season-setup frozen runs remain report-openable', () => {
    const state = run('active', 'next-season-setup', true);
    expect(canOpenFrozenReport(state)).toBe(true);
    expect(viewMode(state)).toBe('report');
  });

  test('active runs without a frozen outcome stay in the hub', () => {
    const state = run('active', 'regular-season', false);
    expect(canOpenFrozenReport(state)).toBe(false);
    expect(viewMode(state)).toBe('hub');
  });
});

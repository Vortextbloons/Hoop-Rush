import { describe, expect, test } from 'bun:test';
import { hoopLegacyRegularSeasonDayOffset } from '@hoop-rush/engine';
import {
  FULL_COURT_HEALTH_VERSION,
  type HoopLegacyCareer,
  type HoopLegacyTeamHealthMap,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import { hoopLegacyControlledHealthViewOf } from './hoop-legacy-health-view.js';

const CAREER = {
  careerId: 'career-1',
  controlledPlayerId: 'p-1',
  controlledPersonId: 'person-1',
  controlledPlayerVersionId: 'pv-1',
  draftId: 'draft-1',
  status: 'active',
  placement: { kind: 'signed', franchiseId: 'celtics', contractKind: 'two-way' },
  role: { assignment: 'bench', minutesPerGame: 12 },
  pendingOffers: [],
  rulesVersion: 'hoop-legacy-career-v1',
  startedAtIso: '2026-06-20T00:00:00.000Z',
} as unknown as HoopLegacyCareer;

const SCHEDULE_ORDERS = [0, 41, 82];
const DAYS = SCHEDULE_ORDERS.map((order) => hoopLegacyRegularSeasonDayOffset(1, order));

const UNIVERSE = {
  universeId: 'universe-1',
  seasonNumber: 1,
  seasonKey: '2025-26',
  fixtures: SCHEDULE_ORDERS.map((scheduleOrder, index) => ({
    fixtureId: `f-${String(index)}`,
    scheduleOrder,
    homeFranchiseId: index === 1 ? 'nuggets' : 'celtics',
    awayFranchiseId: index === 1 ? 'celtics' : 'nuggets',
  })),
} as unknown as HoopLegacyUniverse;

function healthWith(
  availableFromDay: number | null,
  loadBasisPoints = 1_000,
): HoopLegacyTeamHealthMap {
  return {
    celtics: {
      version: FULL_COURT_HEALTH_VERSION,
      teamId: 'celtics',
      throughDay: 0,
      players: {
        'p-1': { loadBasisPoints, availableFromDay },
      },
    },
  } as unknown as HoopLegacyTeamHealthMap;
}

describe('hoopLegacyControlledHealthViewOf', () => {
  test('reports the remaining games before an injury return', () => {
    const view = hoopLegacyControlledHealthViewOf({
      universe: UNIVERSE,
      career: CAREER,
      health: healthWith(DAYS[1] ?? 0),
      stage: 'regular-season',
      nextFixture: UNIVERSE.fixtures[0] ?? null,
      pendingDecision: null,
    });
    expect(view).toEqual({
      tone: 'unavailable',
      label: 'Out · 1 game',
      detail: 'Expected back after 1 more game.',
    });
  });

  test('shows a cleared injury once the return day arrives', () => {
    const view = hoopLegacyControlledHealthViewOf({
      universe: UNIVERSE,
      career: CAREER,
      health: healthWith(DAYS[1] ?? 0),
      stage: 'regular-season',
      nextFixture: UNIVERSE.fixtures[1] ?? null,
      pendingDecision: null,
    });
    expect(view?.tone).toBe('available');
    expect(view?.label).toBe('Cleared to play');
  });

  test('calls out heavy workload when the athlete is available', () => {
    const view = hoopLegacyControlledHealthViewOf({
      universe: UNIVERSE,
      career: CAREER,
      health: healthWith(null, 7_500),
      stage: 'regular-season',
      nextFixture: UNIVERSE.fixtures[0] ?? null,
      pendingDecision: null,
    });
    expect(view?.tone).toBe('fatigued');
    expect(view?.label).toBe('Heavy workload');
    expect(view?.detail).toContain('75%');
  });

  test('returns null without a controlled placement or saved health row', () => {
    expect(
      hoopLegacyControlledHealthViewOf({
        universe: UNIVERSE,
        career: { ...CAREER, placement: null, role: null },
        health: healthWith(DAYS[1] ?? 0),
        stage: 'regular-season',
        nextFixture: UNIVERSE.fixtures[0] ?? null,
        pendingDecision: null,
      }),
    ).toBeNull();
    expect(
      hoopLegacyControlledHealthViewOf({
        universe: UNIVERSE,
        career: CAREER,
        health: undefined,
        stage: 'regular-season',
        nextFixture: UNIVERSE.fixtures[0] ?? null,
        pendingDecision: null,
      }),
    ).toBeNull();
  });
});

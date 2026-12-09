import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import {
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_LEAGUE_SCHEMA_VERSION,
  REQUIRED_RATING_KEYS,
  hoopLegacyFreeAgentOfferSchema,
  type HoopLegacyCareer,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyUnsignedRecoverySnapshot } from '@hoop-rush/application/hoop-legacy';
import HoopLegacyUnsignedRecoveryPanel from './HoopLegacyUnsignedRecoveryPanel.svelte';
import { hoopLegacyUnsignedRecoveryViewOf } from './hoop-legacy-unsigned-recovery-view.js';

const CONTROLLED = 'p-1';

function ratingsOf(overrides: Record<string, number> = {}): Record<string, number> {
  return Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, overrides[key] ?? 70]));
}

const OFFER = hoopLegacyFreeAgentOfferSchema.parse({
  offerId: 'hl-fa-offer-celtics',
  franchiseId: 'celtics',
  yearsRemaining: 2,
  annualSalary: 2_000_000,
  role: { assignment: 'bench', minutesPerGame: 12 },
});

const UNIVERSE = {
  universeId: 'universe-1',
  seasonKey: '2026-27',
  seed: '0123456789abcdef'.repeat(2),
  pinnedProfile: { eraId: '2020s', seasons: ['2025-26', '2026-27'] },
  pinnedRoster: {
    franchises: [
      { franchiseId: 'celtics', displayName: 'Boston Celtics', teamExternalId: '2' },
      { franchiseId: 'nuggets', displayName: 'Denver Nuggets', teamExternalId: '7' },
    ],
  },
  league: {
    version: HOOP_LEGACY_LEAGUE_SCHEMA_VERSION,
    teams: [
      { franchiseId: 'celtics', roster: [] },
      { franchiseId: 'nuggets', roster: [] },
    ],
    freeAgents: [
      {
        player: {
          playerId: CONTROLLED,
          displayName: 'Unsigned Rookie',
          positions: ['SG'],
          heightInches: 76,
          weightLbs: 195,
          ratings: ratingsOf({ threePoint: 90 }),
          tendencies: {},
          overall: 74,
        },
        personId: 'person-1',
        age: 22,
        contract: { yearsRemaining: 0, annualSalary: 0 },
        potentialOverall: 84,
        developmentCaps: { threePoint: 90 },
        availability: { playerId: CONTROLLED, available: true },
        development: { bankedPoints: 0, plan: null },
      },
    ],
  },
} as unknown as HoopLegacyUniverse;

const CAREER = {
  careerId: 'career-1',
  controlledPlayerId: CONTROLLED,
  controlledPersonId: 'person-1',
  controlledPlayerVersionId: 'pv-1',
  draftId: 'draft-1',
  status: 'free-agent',
  placement: null,
  role: null,
  pendingOffers: [],
  freeAgentOffers: [OFFER],
  retirement: null,
  rulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
  startedAtIso: '2026-06-20T00:00:00.000Z',
  unsignedRecoveryAttempts: [],
} as unknown as HoopLegacyCareer;

const ATTEMPT = {
  attemptId: 'attempt-1',
  commandId: 'cmd-1',
  seasonKey: '2026-27',
  franchiseId: 'celtics',
  focusRating: 'insideScoring',
  outcome: 'declined',
  fit: 61,
  evidenceScore: 66,
  bar: 68,
  ratingBefore: 70,
  ratingAfter: 71,
  cap: 99,
  overallBefore: 74,
  overallAfter: 74,
  offerId: null,
  reason: 'The evidence landed just under this club bar; the work is banked.',
  committedAtIso: '2026-10-01T00:00:00.000Z',
};

function snapshotOf(
  overrides: Partial<HoopLegacyUnsignedRecoverySnapshot> = {},
): HoopLegacyUnsignedRecoverySnapshot {
  return {
    universe: UNIVERSE,
    career: CAREER,
    player: {
      playerId: CONTROLLED,
      displayName: 'Unsigned Rookie',
      age: 22,
      overall: 74,
      positions: ['SG'],
    },
    openings: [
      {
        franchiseId: 'celtics',
        displayName: 'Boston Celtics',
        rosterSize: 17,
        rosterSpots: 3,
        fit: 72,
        playersAheadAtPosition: 2,
      },
      {
        franchiseId: 'nuggets',
        displayName: 'Denver Nuggets',
        rosterSize: 19,
        rosterSpots: 1,
        fit: 58,
        playersAheadAtPosition: 4,
      },
    ],
    offers: [OFFER],
    attempts: [],
    attemptsThisSeason: 0,
    maxAttemptsPerSeason: 3,
    canAttempt: true,
    lastAttempt: null,
    ...overrides,
  } as HoopLegacyUnsignedRecoverySnapshot;
}

function viewOf(
  snapshot: HoopLegacyUnsignedRecoverySnapshot = snapshotOf(),
  selected: { franchiseId?: string | null; focus?: never } = {},
) {
  return hoopLegacyUnsignedRecoveryViewOf({
    snapshot,
    manifest: null,
    selectedFranchiseId: selected.franchiseId ?? null,
    selectedFocusRating: null,
    seasonStage: 'regular-season',
    busy: false,
    error: null,
  });
}

describe('hoopLegacyUnsignedRecoveryViewOf', () => {
  test('shows real openings, remaining attempts, and only selectable focus ratings', () => {
    const view = viewOf();
    if (view === null) throw new Error('Expected an unsigned recovery view');
    expect(view.remainingAttempts).toBe(3);
    expect(view.openings.map((opening) => opening.team.label)).toEqual([
      'Boston Celtics',
      'Denver Nuggets',
    ]);
    expect(view.openings[0]).toMatchObject({ rosterSpots: 3, fit: 72, selected: true });
    const threePoint = view.focusRatings.find((focus) => focus.rating === 'threePoint');
    expect(threePoint).toMatchObject({ current: 90, cap: 90, selectable: false });
    expect(view.selectedFocusRating).not.toBe('threePoint');
    expect(view.canAttempt).toBe(true);
    expect(view.canAdvanceLeague).toBe(true);
    expect(view.advanceLeagueLabel).toBe('Simulate league');
  });

  test('counts a saved declined attempt and shows its banked improvement', () => {
    const view = viewOf(
      snapshotOf({
        attempts: [ATTEMPT] as never,
        attemptsThisSeason: 1,
        lastAttempt: ATTEMPT as never,
      }),
    );
    if (view === null) throw new Error('Expected an unsigned recovery view');
    expect(view.remainingAttempts).toBe(2);
    expect(view.lastAttempt).toMatchObject({
      outcomeLabel: 'Club passed',
      focusLabel: 'Inside scoring',
    });
    expect(view.lastAttempt?.changeLabel).toContain('70 → 71 of 99');
    expect(view.lastAttempt?.changeLabel).toContain('74 OVR unchanged');
    expect(view.lastAttempt?.reason).toContain('work is banked');
  });

  test('blocks attempts once the season count is used and offers the next season', () => {
    const view = hoopLegacyUnsignedRecoveryViewOf({
      snapshot: snapshotOf({ attemptsThisSeason: 3, canAttempt: false }),
      manifest: null,
      selectedFranchiseId: null,
      selectedFocusRating: null,
      seasonStage: 'complete',
      busy: false,
      error: null,
    });
    if (view === null) throw new Error('Expected an unsigned recovery view');
    expect(view.remainingAttempts).toBe(0);
    expect(view.canAttempt).toBe(false);
    expect(view.attemptsExhaustedNote).toContain('All 3 tryouts this season are used');
    expect(view.advanceLeagueLabel).toBe('Start next season');
  });

  test('returns null unless the career is an unsigned free agent', () => {
    const view = viewOf(snapshotOf({ player: null, career: null }));
    expect(view).toBeNull();
  });
});

describe('HoopLegacyUnsignedRecoveryPanel', () => {
  test('renders openings, focus caps, attempts left, and both actions', () => {
    const view = viewOf(
      snapshotOf({
        attempts: [ATTEMPT] as never,
        attemptsThisSeason: 1,
        lastAttempt: ATTEMPT as never,
      }),
    );
    if (view === null) throw new Error('Expected an unsigned recovery view');
    const body = render(HoopLegacyUnsignedRecoveryPanel, {
      props: {
        view,
        onSelectTeam: () => undefined,
        onSelectFocus: () => undefined,
        onAttempt: () => undefined,
        onAdvanceLeague: () => undefined,
      },
    }).body;
    expect(body).toContain('Earn a roster spot');
    expect(body).toContain('2 of 3 tryouts left');
    expect(body).toContain('Boston Celtics');
    expect(body).toContain('fit 72');
    expect(body).toContain('Three-point');
    expect(body).toContain('at cap');
    expect(body).toContain('Try out with the Boston Celtics');
    expect(body).toContain('Simulate league');
    expect(body).toContain('Club passed');
    expect(body).toContain('70 → 71');
  });
});

import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import type { HoopLegacyCapBreakerSnapshot } from '@hoop-rush/application/hoop-legacy';
import {
  hoopLegacyCapBreakerGrantSchema,
  type HoopLegacyCareer,
  type HoopLegacyDevelopmentCaps,
  type HoopLegacyUniverse,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { hoopLegacyCapBreakersViewOf } from './hoop-legacy-career-destinations.js';
import HoopLegacyCapBreakerPanel from './HoopLegacyCapBreakerPanel.svelte';

const UNIVERSE = { seasonKey: '2026-27' } as unknown as HoopLegacyUniverse;
const CAREER = { status: 'active' } as unknown as HoopLegacyCareer;
const CAPS = {
  threePoint: 92,
  ballHandling: 88,
  block: 99,
} as unknown as HoopLegacyDevelopmentCaps;
const RATINGS = {
  threePoint: 66,
  ballHandling: 61,
  block: 90,
} as unknown as SimulationRatings;

const QUALIFICATION = {
  activity: 'perimeter-defense' as const,
  label: 'Perimeter defense: 1.5 steals and 0.3 blocks per game.',
  gamesPlayed: 70,
  minutesPerGame: 28,
  reason: 'Perimeter defense: 1.5 steals and 0.3 blocks per game.',
};

const EARNED_GRANT = hoopLegacyCapBreakerGrantSchema.parse({
  grantId: 'hl-cap-breaker-earned-1',
  source: {
    kind: 'earned',
    seasonKey: '2026-27',
    activity: 'perimeter-defense',
  },
  label: QUALIFICATION.label,
  grantedAtIso: '2026-07-01T00:00:00.000Z',
  spent: null,
});

const CONTRACT_GRANT = hoopLegacyCapBreakerGrantSchema.parse({
  grantId: 'hl-cap-breaker-contract-1',
  source: {
    kind: 'contract',
    seasonKey: '2026-27',
    offerId: 'hl-fa-offer-perk',
    franchiseId: 'nuggets',
  },
  label: 'Rare contract perk: one-time cap breaker.',
  grantedAtIso: '2026-07-01T00:00:00.000Z',
  spent: null,
});

function snapshotOf(
  overrides: Partial<HoopLegacyCapBreakerSnapshot> = {},
): HoopLegacyCapBreakerSnapshot {
  return {
    universe: UNIVERSE,
    career: CAREER,
    grants: [EARNED_GRANT],
    caps: CAPS,
    earned: {
      seasonKey: '2026-27',
      alreadyGranted: false,
      qualification: QUALIFICATION,
    },
    ...overrides,
  };
}

function viewOf(snapshot: HoopLegacyCapBreakerSnapshot) {
  return hoopLegacyCapBreakersViewOf({
    universe: UNIVERSE,
    capBreakers: snapshot,
    ratings: RATINGS,
  });
}

function renderView(snapshot: HoopLegacyCapBreakerSnapshot): string {
  const view = viewOf(snapshot);
  if (view === null) throw new Error('Expected a cap-breaker view');
  return render(HoopLegacyCapBreakerPanel, {
    props: {
      view,
      onClaim: () => undefined,
      onSelectGrant: () => undefined,
      onSelectRating: () => undefined,
      onSpend: () => undefined,
      onRetry: () => undefined,
    },
  }).body;
}

describe('hoopLegacyCapBreakersViewOf', () => {
  test('uses the real qualification and only offers caps below the ceiling', () => {
    const view = viewOf(snapshotOf());
    if (view === null) throw new Error('Expected a cap-breaker view');
    expect(view.earnedLabel).toBe(QUALIFICATION.label);
    expect(view.grants).toHaveLength(1);
    expect(view.grants[0]?.sourceLabel).toContain('Earned · 2026-27');
    expect(view.attributes.map((attribute) => attribute.rating)).toEqual([
      'ballHandling',
      'threePoint',
    ]);
    expect(view.attributes.find((attribute) => attribute.rating === 'threePoint')).toMatchObject({
      current: 66,
      cap: 92,
    });
    expect(view.selectedGrantId).toBe(EARNED_GRANT.grantId);
    expect(view.canClaim).toBe(true);
    expect(view.canSpend).toBe(true);
  });

  test('is quiet without a qualification or a saved grant', () => {
    expect(viewOf(snapshotOf({ grants: [], earned: null, caps: null }))).toBeNull();
    expect(viewOf(snapshotOf({ grants: [], earned: null }))).toBeNull();
    expect(
      viewOf(
        snapshotOf({
          grants: [],
          earned: {
            seasonKey: '2026-27',
            alreadyGranted: false,
            qualification: { ...QUALIFICATION, activity: null, label: null },
          },
        }),
      ),
    ).toBeNull();
  });

  test('shows a granted contract perk as a spendable breaker', () => {
    const view = viewOf(snapshotOf({ grants: [CONTRACT_GRANT], earned: null }));
    if (view === null) throw new Error('Expected a cap-breaker view');
    expect(view.earnedLabel).toBeNull();
    expect(view.grants[0]?.sourceLabel).toContain('Contract perk · 2026-27');
    expect(view.selectedGrantId).toBe(CONTRACT_GRANT.grantId);
    expect(view.canSpend).toBe(true);
  });

  test('shows a spent grant instead of a spend control', () => {
    const view = viewOf(
      snapshotOf({
        grants: [
          hoopLegacyCapBreakerGrantSchema.parse({
            ...EARNED_GRANT,
            spent: {
              rating: 'threePoint',
              atIso: '2026-07-02T00:00:00.000Z',
              commandId: 'spend-1',
              revisionAfter: 12,
              capBefore: 92,
              capAfter: 93,
            },
          }),
        ],
        earned: { seasonKey: '2026-27', alreadyGranted: true, qualification: QUALIFICATION },
      }),
    );
    if (view === null) throw new Error('Expected a cap-breaker view');
    expect(view.earnedLabel).toBeNull();
    expect(view.grants[0]?.spentLabel).toContain('Three-point · cap 92 → 93');
    expect(view.selectedGrantId).toBeNull();
    expect(view.canSpend).toBe(false);
  });
});

describe('HoopLegacyCapBreakerPanel', () => {
  test('renders the real offer, the non-ceiling attribute choices, and the primary actions', () => {
    const body = renderView(snapshotOf());
    expect(body).toContain('Cap breakers');
    expect(body).toContain(QUALIFICATION.label);
    expect(body).toContain('Claim cap breaker');
    expect(body).toContain('Three-point · 66 now / 92 cap');
    expect(body).toContain('Raise cap');
    expect(body).not.toContain('Block · 90 now / 99 cap');
  });

  test('shows the committed cap change and unchanged current rating and OVR', () => {
    const body = renderView(
      snapshotOf({
        grants: [
          hoopLegacyCapBreakerGrantSchema.parse({
            ...EARNED_GRANT,
            spent: {
              rating: 'threePoint',
              atIso: '2026-07-02T00:00:00.000Z',
              commandId: 'spend-1',
              revisionAfter: 12,
              capBefore: 92,
              capAfter: 93,
            },
          }),
        ],
        earned: { seasonKey: '2026-27', alreadyGranted: true, qualification: QUALIFICATION },
      }),
    );
    expect(body).toContain('Three-point · cap 92 → 93');
    expect(body).not.toContain('Raise cap');
  });

  test('surfaces a committed spend result as status text', () => {
    const view = viewOf(snapshotOf());
    if (view === null) throw new Error('Expected a cap-breaker view');
    const body = render(HoopLegacyCapBreakerPanel, {
      props: {
        view: {
          ...view,
          result: 'Three-point cap 92 → 93. Current 66 and 81 OVR unchanged.',
        },
        onClaim: () => undefined,
        onSelectGrant: () => undefined,
        onSelectRating: () => undefined,
        onSpend: () => undefined,
        onRetry: () => undefined,
      },
    }).body;
    expect(body).toContain('Current 66 and 81 OVR unchanged.');
  });
});

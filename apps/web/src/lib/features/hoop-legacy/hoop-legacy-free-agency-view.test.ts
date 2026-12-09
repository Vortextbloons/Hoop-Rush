import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import {
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_LEAGUE_SCHEMA_VERSION,
  hoopLegacyFreeAgentOfferSchema,
  type HoopLegacyCareer,
  type HoopLegacyFreeAgentOffer,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyCareerSnapshot } from '@hoop-rush/application/hoop-legacy';
import HoopLegacyFreeAgencyView from './HoopLegacyFreeAgencyView.svelte';
import { hoopLegacyFreeAgencyViewOf } from './hoop-legacy-free-agency-view.js';

const CONTROLLED = 'p-1';

const OFFERS: readonly HoopLegacyFreeAgentOffer[] = [
  hoopLegacyFreeAgentOfferSchema.parse({
    offerId: 'hl-fa-offer-celtics',
    franchiseId: 'celtics',
    yearsRemaining: 3,
    annualSalary: 3_200_000,
    role: { assignment: 'starter', minutesPerGame: 30 },
  }),
  hoopLegacyFreeAgentOfferSchema.parse({
    offerId: 'hl-fa-offer-nuggets',
    franchiseId: 'nuggets',
    yearsRemaining: 1,
    annualSalary: 2_000_000,
    role: { assignment: 'bench', minutesPerGame: 14 },
  }),
];

const PERK_OFFER = hoopLegacyFreeAgentOfferSchema.parse({
  offerId: 'hl-fa-offer-perk',
  franchiseId: 'nuggets',
  yearsRemaining: 2,
  annualSalary: 2_500_000,
  role: { assignment: 'rotation', minutesPerGame: 24 },
  perk: 'cap-breaker',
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
          displayName: 'Malachi Rivers',
          positions: ['SG'],
          heightInches: 76,
          weightLbs: 195,
          ratings: {},
          tendencies: {},
          overall: 81,
        },
        personId: 'person-1',
        age: 29,
        contract: { yearsRemaining: 0, annualSalary: 4_000_000 },
        potentialOverall: 84,
        availability: { playerId: CONTROLLED, available: true },
        development: { bankedPoints: 6, plan: null },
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
  freeAgentOffers: OFFERS,
  retirement: null,
  rulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
  startedAtIso: '2026-06-20T00:00:00.000Z',
} as unknown as HoopLegacyCareer;

function snapshotOf(offers: readonly HoopLegacyFreeAgentOffer[]): HoopLegacyCareerSnapshot {
  return {
    universe: UNIVERSE,
    career: { ...CAREER, freeAgentOffers: offers } as HoopLegacyCareer,
    draft: null,
    pendingSigning: null,
    pendingFreeAgency: {
      kind: 'free-agent-offers',
      careerId: 'career-1',
      playerId: CONTROLLED,
      displayName: 'Malachi Rivers',
      age: 29,
      overall: 81,
      offers,
    },
  };
}

function viewOf(selectedOfferId: string | null = null) {
  return hoopLegacyFreeAgencyViewOf({
    universe: UNIVERSE,
    careerSnapshot: snapshotOf(OFFERS),
    manifest: null,
    portraitLibrary: null,
    selectedOfferId,
    busy: false,
    error: null,
  });
}

function viewWithOffers(offers: readonly HoopLegacyFreeAgentOffer[]) {
  return hoopLegacyFreeAgencyViewOf({
    universe: UNIVERSE,
    careerSnapshot: snapshotOf(offers),
    manifest: null,
    portraitLibrary: null,
    selectedOfferId: null,
    busy: false,
    error: null,
  });
}

function renderView(selectedOfferId: string | null = null): string {
  const freeAgency = viewOf(selectedOfferId);
  if (freeAgency === null) throw new Error('Expected a free-agency view');
  return render(HoopLegacyFreeAgencyView, {
    props: {
      freeAgency,
      manifest: null,
      onSelectOffer: () => undefined,
      onSign: () => undefined,
      onRetry: () => undefined,
    },
  }).body;
}

describe('hoopLegacyFreeAgencyViewOf', () => {
  test('renders every saved offer with real team names, contract terms, and role', () => {
    const view = viewOf();
    if (view === null) throw new Error('Expected a free-agency view');
    expect(view.displayName).toBe('Malachi Rivers');
    expect(view.positionLabel).toBe('Shooting guard');
    expect(view.offers).toHaveLength(2);
    expect(view.offers[0]).toMatchObject({
      offerId: 'hl-fa-offer-celtics',
      salaryLabel: '$3.2M',
      yearsLabel: '3 years',
      roleLabel: 'Starter',
      minutesLabel: '30 min / game',
      selected: false,
    });
    expect(view.offers[0]?.team.label).toBe('Boston Celtics');
    expect(view.offers[1]?.team.label).toBe('Denver Nuggets');
    expect(view.offers[1]).toMatchObject({
      yearsLabel: '1 year',
      roleLabel: 'Bench',
      minutesLabel: '14 min / game',
    });
    expect(view.selectedOfferId).toBeNull();
    expect(view.canSign).toBe(false);
  });

  test('marks only the selected saved offer and enables the signing', () => {
    const view = viewOf('hl-fa-offer-nuggets');
    if (view === null) throw new Error('Expected a free-agency view');
    expect(view.selectedOfferId).toBe('hl-fa-offer-nuggets');
    expect(view.canSign).toBe(true);
    expect(view.offers.map((offer) => offer.selected)).toEqual([false, true]);
  });

  test('ignores a selection that is not on the saved market', () => {
    const view = viewOf('not-a-saved-offer');
    if (view === null) throw new Error('Expected a free-agency view');
    expect(view.selectedOfferId).toBeNull();
    expect(view.canSign).toBe(false);
  });

  test('labels only the saved offer that actually carries the rare perk', () => {
    const view = viewWithOffers([...OFFERS, PERK_OFFER]);
    if (view === null) throw new Error('Expected a free-agency view');
    expect(view.offers.map((offer) => offer.perkLabel)).toEqual([
      null,
      null,
      'One-time cap breaker',
    ]);
  });

  test('returns null when the career has no pending free-agent decision', () => {
    const view = hoopLegacyFreeAgencyViewOf({
      universe: UNIVERSE,
      careerSnapshot: {
        ...snapshotOf(OFFERS),
        pendingFreeAgency: null,
      },
      manifest: null,
      portraitLibrary: null,
      selectedOfferId: null,
      busy: false,
      error: null,
    });
    expect(view).toBeNull();
  });
});

describe('HoopLegacyFreeAgencyView', () => {
  test('keeps the signing explicit before an offer is chosen', () => {
    const body = renderView();
    expect(body).toContain('Choose your next team');
    expect(body).toContain('Boston Celtics');
    expect(body).toContain('3 years · $3.2M per year');
    expect(body).toContain('Starter · 30 min / game');
    expect(body).toContain('Denver Nuggets');
    expect(body).toContain('Select an offer to sign');
    expect(body).toContain('Nothing is signed until you accept one');
    expect(body).not.toContain('checked');
  });

  test('shows the chosen team on the signing action', () => {
    const body = renderView('hl-fa-offer-celtics');
    expect(body).toContain('checked');
    expect(body).toContain('Sign with the Boston Celtics');
  });

  test('shows the rare perk on the real offer without inventing one on ordinary offers', () => {
    const view = viewWithOffers([...OFFERS, PERK_OFFER]);
    if (view === null) throw new Error('Expected a free-agency view');
    const body = render(HoopLegacyFreeAgencyView, {
      props: {
        freeAgency: view,
        manifest: null,
        onSelectOffer: () => undefined,
        onSign: () => undefined,
        onRetry: () => undefined,
      },
    }).body;
    expect(body).toContain('Rare perk · One-time cap breaker');
    expect(body.match(/Rare perk · One-time cap breaker/g)).toHaveLength(1);
    expect(body.match(/Rare perk ·/g)).toHaveLength(1);
  });

  test('shows the recoverable signing error with a retry action', () => {
    const view = viewOf('hl-fa-offer-celtics');
    if (view === null) throw new Error('Expected a free-agency view');
    const body = render(HoopLegacyFreeAgencyView, {
      props: {
        freeAgency: {
          ...view,
          error: { message: 'The connection dropped.', recoverable: true },
        },
        manifest: null,
        onSelectOffer: () => undefined,
        onSign: () => undefined,
        onRetry: () => undefined,
      },
    }).body;
    expect(body).toContain('The signing did not finish');
    expect(body).toContain('The connection dropped.');
    expect(body).toContain('Try again');
  });
});

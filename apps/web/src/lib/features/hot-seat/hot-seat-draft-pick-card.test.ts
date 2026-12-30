import { describe, expect, test } from 'bun:test';
import type { FranchiseId, HotSeatDraftAsset, HotSeatTeam } from '@hoop-rush/data-contracts';
import { render } from 'svelte/server';
import HotSeatDraftPickCard from './HotSeatDraftPickCard.svelte';

const CELTICS: HotSeatTeam = {
  teamId: 'celtics' as FranchiseId,
  displayName: 'Boston Celtics',
  abbreviation: 'BOS',
  conference: 'east',
  gmPersonality: 'analytics-lab',
};

const THUNDER: HotSeatTeam = {
  teamId: 'thunder' as FranchiseId,
  displayName: 'Oklahoma City Thunder',
  abbreviation: 'OKC',
  conference: 'west',
  gmPersonality: 'balanced',
};

function abbrOf(id: string): string {
  if (id === CELTICS.teamId) return CELTICS.abbreviation;
  if (id === THUNDER.teamId) return THUNDER.abbreviation;
  return id.toUpperCase();
}

function pickAsset(overrides: Partial<HotSeatDraftAsset> = {}): HotSeatDraftAsset {
  return {
    pickId: 'pick-2026-1-bos',
    ownerTeamId: 'thunder' as FranchiseId,
    kind: 'pick',
    originalTeamId: 'celtics' as FranchiseId,
    round: 1,
    draftYear: 2026,
    protection: 'unprotected',
    ...overrides,
  } as HotSeatDraftAsset;
}

function renderCard(asset: HotSeatDraftAsset, canShop = true) {
  return render(HotSeatDraftPickCard, {
    props: {
      asset,
      originTeam: CELTICS,
      seasonKey: '2012-13',
      abbrOf,
      canShop,
      shopLockReason: canShop ? null : 'Trade deadline passed',
      busy: false,
      onShop: () => undefined,
    },
  }).body;
}

describe('HotSeatDraftPickCard', () => {
  test('renders an unprotected first-round pick as a ticket stub', () => {
    const body = renderCard(pickAsset());

    expect(body).toContain('2026');
    expect(body).toContain('1st round');
    expect(body).toContain('BOS pick');
    expect(body).toContain('Originally BOS');
    expect(body).toContain('Unprotected');
    expect(body).toContain('Shop 2026 1st (BOS)');
    expect(body).not.toContain('Lottery protected');
  });

  test('flags lottery protection and second-round value', () => {
    const body = renderCard(
      pickAsset({
        pickId: 'pick-2015-2-bos',
        round: 2,
        draftYear: 2015,
        protection: 'lottery',
      }),
    );

    expect(body).toContain('2015');
    expect(body).toContain('2nd round');
    expect(body).toContain('Lottery protected');
    expect(body).toContain('data-protected');
  });

  test('renders swap rights against the counterparty', () => {
    const body = render(HotSeatDraftPickCard, {
      props: {
        asset: {
          pickId: 'swap-2027-1-okc',
          ownerTeamId: 'celtics' as FranchiseId,
          kind: 'swap',
          counterpartyTeamId: 'thunder' as FranchiseId,
          round: 1,
          draftYear: 2027,
          protection: 'top-3',
        } as HotSeatDraftAsset,
        originTeam: THUNDER,
        seasonKey: '2012-13',
        abbrOf,
        canShop: true,
        shopLockReason: null,
        busy: false,
        onShop: () => undefined,
      },
    }).body;

    expect(body).toContain('2027');
    expect(body).toContain('Swap vs OKC');
    expect(body).toContain('Pick swap rights');
    expect(body).toContain('Top-3 protected');
  });

  test('shop stub is disabled with the lock reason when shopping is unavailable', () => {
    const body = renderCard(pickAsset(), false);

    expect(body).toContain('Shop 2026 1st (BOS) disabled: Trade deadline passed');
  });

  test('falls back to the club abbreviation when the origin team is unknown', () => {
    const body = render(HotSeatDraftPickCard, {
      props: {
        asset: pickAsset({ originalTeamId: 'suns' as FranchiseId }),
        originTeam: null,
        seasonKey: '2012-13',
        abbrOf,
        canShop: true,
        shopLockReason: null,
        busy: false,
        onShop: () => undefined,
      },
    }).body;

    expect(body).toContain('SUNS pick');
    expect(body).toContain('Originally SUNS');
  });
});

import { describe, expect, it } from 'bun:test';
import type { TradeGmPersonality } from '@hoop-rush/data-contracts';
import { evaluateTeamTradeSide } from './gm.ts';
import { findTradeOffers, shopTradeDraftAsset, shopTradePlayer } from './finder.ts';
import { validateTrade } from './legality.ts';
import { TRADE_GM_PERSONALITY_LABELS } from './valuation.ts';
import {
  makePickAsset,
  makeTradeIndex,
  makeTradeSnapshot,
  type TestPlayerInput,
} from './trade-test-support.ts';

const BUYER_PERSONALITIES: ReadonlyArray<{
  teamId: string;
  wins: number;
  personality: TradeGmPersonality;
}> = [
  { teamId: 'buyer-tank', wins: 22, personality: 'tank-commander' },
  { teamId: 'buyer-win', wins: 60, personality: 'win-now-desperate' },
  { teamId: 'buyer-analytics', wins: 45, personality: 'analytics-lab' },
  { teamId: 'buyer-chaos', wins: 40, personality: 'chaos-gm' },
  { teamId: 'buyer-balanced', wins: 45, personality: 'balanced' },
  { teamId: 'buyer-balanced2', wins: 50, personality: 'balanced' },
  { teamId: 'buyer-balanced3', wins: 30, personality: 'balanced' },
];

function finderFixture() {
  const teams = [
    {
      teamId: 'shop',
      wins: 35,
      draftAssets: [
        makePickAsset({
          assetId: 'pick-shop-2027',
          originalTeamId: 'shop',
          year: 2027,
          protection: 'unprotected',
        }),
        makePickAsset({
          assetId: 'pick-shop-2028',
          originalTeamId: 'shop',
          year: 2028,
          protection: 'unprotected',
        }),
        makePickAsset({
          assetId: 'pick-shop-2027-r2',
          originalTeamId: 'shop',
          year: 2027,
          round: 2,
          protection: 'unprotected',
        }),
      ],
    },
    ...BUYER_PERSONALITIES.map((buyer) => ({
      teamId: buyer.teamId,
      wins: buyer.wins,
      draftAssets: [
        makePickAsset({
          assetId: `pick-${buyer.teamId}-2027`,
          originalTeamId: buyer.teamId,
          year: 2027,
          protection: 'unprotected',
        }),
        makePickAsset({
          assetId: `pick-${buyer.teamId}-2028`,
          originalTeamId: buyer.teamId,
          year: 2028,
          protection: 'unprotected',
        }),
        makePickAsset({
          assetId: `pick-${buyer.teamId}-2029`,
          originalTeamId: buyer.teamId,
          year: 2029,
          protection: 'top-3',
        }),
        makePickAsset({
          assetId: `pick-${buyer.teamId}-2027-r2`,
          originalTeamId: buyer.teamId,
          year: 2027,
          round: 2,
          protection: 'unprotected',
        }),
      ],
    })),
  ];

  const shopPlayers: TestPlayerInput[] = [
    {
      id: 'star',
      teamId: 'shop',
      displayName: 'Shop Star',
      overall: 94,
      age: 27,
      salaryDollars: 30_000_000,
      yearsRemaining: 3,
    },
    { id: 'shop-1', teamId: 'shop', overall: 62, age: 25, salaryDollars: 2_000_000 },
    { id: 'shop-2', teamId: 'shop', overall: 61, age: 26, salaryDollars: 2_000_000 },
    { id: 'shop-3', teamId: 'shop', overall: 60, age: 24, salaryDollars: 2_000_000 },
    { id: 'shop-4', teamId: 'shop', overall: 60, age: 28, salaryDollars: 2_000_000 },
  ];
  const buyerPlayers: TestPlayerInput[] = BUYER_PERSONALITIES.flatMap((buyer) => [
    {
      id: `${buyer.teamId}-partner-star`,
      teamId: buyer.teamId,
      overall: 88,
      age: 26,
      salaryDollars: 25_000_000,
      yearsRemaining: 2,
    },
    {
      id: `${buyer.teamId}-young`,
      teamId: buyer.teamId,
      overall: 79,
      age: 22,
      salaryDollars: 7_000_000,
      yearsRemaining: 3,
      rookieScale: true,
      option: true,
    },
    {
      id: `${buyer.teamId}-starter`,
      teamId: buyer.teamId,
      overall: 82,
      age: 28,
      salaryDollars: 15_000_000,
      yearsRemaining: 2,
    },
    {
      id: `${buyer.teamId}-bench1`,
      teamId: buyer.teamId,
      overall: 68,
      age: 27,
      salaryDollars: 4_000_000,
    },
    {
      id: `${buyer.teamId}-bench2`,
      teamId: buyer.teamId,
      overall: 64,
      age: 29,
      salaryDollars: 3_000_000,
    },
    {
      id: `${buyer.teamId}-filler`,
      teamId: buyer.teamId,
      overall: 60,
      age: 25,
      salaryDollars: 2_000_000,
    },
  ]);

  const snapshot = makeTradeSnapshot({
    seasonYear: 2026,
    teams,
    players: [...shopPlayers, ...buyerPlayers],
  });
  const personalities: Record<string, TradeGmPersonality> = {
    shop: 'balanced',
  };
  for (const buyer of BUYER_PERSONALITIES) {
    personalities[buyer.teamId] = buyer.personality;
  }
  return { snapshot, personalities };
}

describe('Shop Player / Shop Pick trade finder', () => {
  const { snapshot, personalities } = finderFixture();
  const index = makeTradeIndex({ snapshot, personalities, seed: 'finder-seed' });

  it('returns 3-5 legal realistic offers for a superstar with partner-side reasons', () => {
    const offers = shopTradePlayer(index, 'shop', 'star', { maxOffers: 5 });
    expect(offers.length).toBeGreaterThanOrEqual(3);
    expect(offers.length).toBeLessThanOrEqual(5);
    const partnerIds = new Set<string>();
    for (const offer of offers) {
      expect(String(offer.shopTeamId)).toBe('shop');
      expect(String(offer.partnerTeamId)).not.toBe('shop');
      expect(partnerIds.has(offer.partnerTeamId)).toBe(false);
      partnerIds.add(offer.partnerTeamId);
      expect(offer.reason.length).toBeGreaterThan(0);
      expect(offer.reason).toContain(TRADE_GM_PERSONALITY_LABELS[offer.partnerPersonality]);
      expect(String(offer.proposal.sides[0]?.teamId)).toBe('shop');
      expect((offer.proposal.sides[0]?.playerIds ?? []).map(String)).toContain('star');
      const legality = validateTrade(snapshot, offer.proposal);
      expect(legality.legal).toBe(true);
      const partnerEvaluation = evaluateTeamTradeSide(
        index,
        offer.partnerTeamId,
        offer.proposal.sides[0] ?? { playerIds: [], assetIds: [] },
        offer.proposal.sides[1] ?? { playerIds: [], assetIds: [] },
      );
      expect(partnerEvaluation.accepted).toBe(true);
      expect(offer.returnValueToShopTeam).toBeGreaterThanOrEqual(0);
    }
    const scores = offers.map(
      (offer) => offer.returnValueToShopTeam - offer.outgoingValueFromShopTeam,
    );
    expect([...scores].sort((left, right) => right - left)).toEqual(scores);
  });

  it('returns legal realistic offers for an unprotected first-round pick', () => {
    const offers = shopTradeDraftAsset(index, 'shop', 'pick-shop-2027', { maxOffers: 5 });
    expect(offers.length).toBeGreaterThanOrEqual(3);
    expect(offers.length).toBeLessThanOrEqual(5);
    for (const offer of offers) {
      expect((offer.proposal.sides[0]?.assetIds ?? []).map(String)).toContain('pick-shop-2027');
      expect(validateTrade(snapshot, offer.proposal).legal).toBe(true);
      expect(offer.reason.length).toBeGreaterThan(0);
    }
  });

  it('is deterministic for the same seed and index, and accepts either player or asset targets', () => {
    const first = findTradeOffers(
      index,
      { kind: 'player', teamId: 'shop', playerId: 'star' },
      { maxOffers: 4 },
    );
    const second = findTradeOffers(
      index,
      { kind: 'player', teamId: 'shop', playerId: 'star' },
      { maxOffers: 4 },
    );
    expect(second).toEqual(first);
    expect(first).toHaveLength(4);

    const sameSeedIndex = makeTradeIndex({ snapshot, personalities, seed: 'finder-seed' });
    expect(
      findTradeOffers(
        sameSeedIndex,
        { kind: 'player', teamId: 'shop', playerId: 'star' },
        { maxOffers: 4 },
      ),
    ).toEqual(first);
  });

  it('surfaces lower-ranked partners when the filter removes the top candidates', () => {
    const unfiltered = shopTradePlayer(index, 'shop', 'star', { maxOffers: 5 });
    expect(unfiltered.length).toBe(5);
    const excluded = new Set(unfiltered.slice(0, 2).map((offer) => String(offer.partnerTeamId)));
    const unfilteredPartners = new Set(unfiltered.map((offer) => String(offer.partnerTeamId)));
    const filtered = findTradeOffers(
      index,
      { kind: 'player', teamId: 'shop', playerId: 'star' },
      {
        maxOffers: 5,
        filterOffer: (offer) => !excluded.has(String(offer.partnerTeamId)),
      },
    );
    // Six of the seven buyers produce candidates for a prime star (the tank
    // commander is skipped); excluding the top two leaves four.
    expect(filtered.length).toBe(4);
    const filteredPartners = filtered.map((offer) => String(offer.partnerTeamId));
    expect(new Set(filteredPartners).size).toBe(filteredPartners.length);
    for (const partnerId of filteredPartners) {
      expect(excluded.has(partnerId)).toBe(false);
    }
    // At least one partner ranked below the unfiltered top five surfaces.
    expect(filteredPartners.some((partnerId) => !unfilteredPartners.has(partnerId))).toBe(true);
    for (const offer of filtered) {
      expect(validateTrade(snapshot, offer.proposal).legal).toBe(true);
    }
  });

  it('applies the filter per candidate so a lesser package from the same partner can surface', () => {
    const unfiltered = shopTradePlayer(index, 'shop', 'star', { maxOffers: 5 });
    const top = unfiltered[0];
    if (top === undefined) throw new Error('missing top offer');
    const topPartnerId = String(top.partnerTeamId);
    const topReturn = top.returnValueToShopTeam;
    const filtered = findTradeOffers(
      index,
      { kind: 'player', teamId: 'shop', playerId: 'star' },
      {
        maxOffers: 5,
        filterOffer: (offer) => offer.returnValueToShopTeam < topReturn,
      },
    );
    expect(filtered.length).toBeGreaterThanOrEqual(3);
    for (const offer of filtered) {
      expect(offer.returnValueToShopTeam).toBeLessThan(topReturn);
    }
    // The top partner remains reachable through a lesser package.
    expect(filtered.some((offer) => String(offer.partnerTeamId) === topPartnerId)).toBe(true);
  });

  it('returns honest empty results when the filter excludes every candidate', () => {
    const filtered = findTradeOffers(
      index,
      { kind: 'player', teamId: 'shop', playerId: 'star' },
      { maxOffers: 5, filterOffer: () => false },
    );
    expect(filtered).toEqual([]);
  });

  it('rejects targets that are unknown or not owned by the shopping team', () => {
    expect(() => shopTradePlayer(index, 'shop', 'missing-player')).toThrow('does not own');
    expect(() => shopTradePlayer(index, 'unknown-team', 'star')).toThrow('unknown team');
    expect(() => shopTradeDraftAsset(index, 'shop', 'pick-buyer-win-2027')).toThrow('does not own');
    expect(() => shopTradeDraftAsset(index, 'shop', 'missing-pick')).toThrow('does not own');
  });
});

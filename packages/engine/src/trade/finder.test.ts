import { describe, expect, test } from 'bun:test';
import { findTradeOffers, shopTradePackage, shopTradePlayer } from './finder.ts';
import { makePickAsset, makeTradeIndex, makeTradeSnapshot } from './trade-test-support.ts';

function buildIndex(frozenPickAssetIds?: readonly string[]) {
  const snapshot = makeTradeSnapshot({
    seasonYear: 2026,
    frozenPickAssetIds,
    teams: [
      {
        teamId: 'alpha',
        wins: 41,
        losses: 41,
        draftAssets: [
          makePickAsset({ assetId: 'alpha-2027-first', originalTeamId: 'alpha', year: 2027, round: 1 }),
          makePickAsset({ assetId: 'alpha-2028-second', originalTeamId: 'alpha', year: 2028, round: 2 }),
        ],
      },
      {
        teamId: 'bravo',
        wins: 40,
        losses: 42,
        draftAssets: [makePickAsset({ assetId: 'bravo-2027-first', originalTeamId: 'bravo', year: 2027, round: 1 })],
      },
      { teamId: 'charlie', wins: 38, losses: 44, draftAssets: [] },
    ],
    players: [
      // alpha (the shopping team)
      { id: 'a1', teamId: 'alpha', overall: 84, age: 27, salaryDollars: 20_000_000, positions: ['SF'] },
      { id: 'a2', teamId: 'alpha', overall: 78, age: 26, salaryDollars: 12_000_000, positions: ['SG'] },
      { id: 'a3', teamId: 'alpha', overall: 74, age: 25, salaryDollars: 8_000_000, positions: ['PF'] },
      { id: 'a4', teamId: 'alpha', overall: 70, age: 28, salaryDollars: 5_000_000, positions: ['C'] },
      { id: 'a5', teamId: 'alpha', overall: 68, age: 24, salaryDollars: 3_000_000, positions: ['PG'] },
      { id: 'a6', teamId: 'alpha', overall: 66, age: 30, salaryDollars: 2_000_000, positions: ['SF'] },
      // bravo
      { id: 'b1', teamId: 'bravo', overall: 86, age: 28, salaryDollars: 24_000_000, positions: ['SF'] },
      { id: 'b2', teamId: 'bravo', overall: 80, age: 26, salaryDollars: 14_000_000, positions: ['SG'] },
      { id: 'b3', teamId: 'bravo', overall: 76, age: 25, salaryDollars: 9_000_000, positions: ['PF'] },
      { id: 'b4', teamId: 'bravo', overall: 72, age: 27, salaryDollars: 6_000_000, positions: ['C'] },
      { id: 'b5', teamId: 'bravo', overall: 69, age: 23, salaryDollars: 4_000_000, positions: ['PG'] },
      { id: 'b6', teamId: 'bravo', overall: 67, age: 29, salaryDollars: 2_000_000, positions: ['SF'] },
      // charlie
      { id: 'c1', teamId: 'charlie', overall: 83, age: 27, salaryDollars: 19_000_000, positions: ['SF'] },
      { id: 'c2', teamId: 'charlie', overall: 79, age: 26, salaryDollars: 13_000_000, positions: ['SG'] },
      { id: 'c3', teamId: 'charlie', overall: 75, age: 24, salaryDollars: 8_000_000, positions: ['PF'] },
      { id: 'c4', teamId: 'charlie', overall: 71, age: 28, salaryDollars: 5_000_000, positions: ['C'] },
      { id: 'c5', teamId: 'charlie', overall: 68, age: 22, salaryDollars: 3_000_000, positions: ['PG'] },
      { id: 'c6', teamId: 'charlie', overall: 65, age: 30, salaryDollars: 2_000_000, positions: ['SF'] },
    ],
  });
  return makeTradeIndex({ snapshot, personalities: { alpha: 'balanced', bravo: 'balanced', charlie: 'balanced' } });
}

function sentOf(offer: ReturnType<typeof shopTradePackage>[number]) {
  return offer.proposal.sides[0];
}

describe('trade finder package target', () => {
  test('shops several pieces together and returns offers for exactly that package', () => {
    const index = buildIndex();
    const offers = shopTradePackage(index, 'alpha', { playerIds: ['a2', 'a3'], assetIds: ['alpha-2027-first'] }, { maxOffers: 5 });
    expect(offers.length).toBeGreaterThan(0);
    for (const offer of offers) {
      const sent = sentOf(offer);
      expect(sent?.teamId as string | undefined).toBe('alpha');
      expect([...(sent?.playerIds ?? [])].map(String).sort()).toEqual(['a2', 'a3']);
      expect([...(sent?.assetIds ?? [])].sort()).toEqual(['alpha-2027-first']);
      // The partner must send something back.
      const received = offer.proposal.sides[1];
      expect((received?.playerIds.length ?? 0) + (received?.assetIds.length ?? 0)).toBeGreaterThan(0);
    }
  });

  test('findTradeOffers accepts a package target directly', () => {
    const index = buildIndex();
    const offers = findTradeOffers(
      index,
      { kind: 'package', teamId: 'alpha', playerIds: ['a1'], assetIds: ['alpha-2027-first', 'alpha-2028-second'] },
      { maxOffers: 5 },
    );
    expect(offers.length).toBeGreaterThan(0);
    for (const offer of offers) {
      const sent = sentOf(offer);
      expect([...(sent?.playerIds ?? [])].map(String)).toEqual(['a1']);
      expect([...(sent?.assetIds ?? [])].sort()).toEqual(['alpha-2027-first', 'alpha-2028-second']);
    }
  });

  test('shops a picks-only package', () => {
    const index = buildIndex();
    const offers = shopTradePackage(
      index,
      'alpha',
      { playerIds: [], assetIds: ['alpha-2027-first', 'alpha-2028-second'] },
      { maxOffers: 5 },
    );
    expect(offers.length).toBeGreaterThan(0);
    for (const offer of offers) {
      const sent = sentOf(offer);
      expect(sent?.playerIds.length).toBe(0);
      expect([...(sent?.assetIds ?? [])].sort()).toEqual(['alpha-2027-first', 'alpha-2028-second']);
    }
  });

  test('rejects empty packages and pieces the team does not own', () => {
    const index = buildIndex();
    expect(() => shopTradePackage(index, 'alpha', { playerIds: [], assetIds: [] })).toThrow('at least one');
    expect(() => shopTradePackage(index, 'alpha', { playerIds: ['b1'], assetIds: [] })).toThrow('does not own player b1');
    expect(() => shopTradePackage(index, 'alpha', { playerIds: [], assetIds: ['bravo-2027-first'] })).toThrow(
      'does not own draft asset bravo-2027-first',
    );
  });

  test('a package containing a frozen pick has no takers', () => {
    const index = buildIndex(['alpha-2027-first']);
    const offers = shopTradePackage(index, 'alpha', { playerIds: ['a2'], assetIds: ['alpha-2027-first'] });
    expect(offers).toEqual([]);
  });

  test('duplicate pieces in a package are shopped once', () => {
    const index = buildIndex();
    const offers = shopTradePackage(index, 'alpha', { playerIds: ['a2', 'a2'], assetIds: [] }, { maxOffers: 5 });
    for (const offer of offers) {
      expect([...(sentOf(offer)?.playerIds ?? [])].map(String)).toEqual(['a2']);
    }
  });

  test('single-player shopping still finds offers including the target player', () => {
    const index = buildIndex();
    const offers = shopTradePlayer(index, 'alpha', 'a1', { maxOffers: 5 });
    expect(offers.length).toBeGreaterThan(0);
    for (const offer of offers) {
      expect((sentOf(offer)?.playerIds ?? []).map(String)).toContain('a1');
    }
  });
});

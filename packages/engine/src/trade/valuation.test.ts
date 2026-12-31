import { describe, expect, it } from 'bun:test';
import { seedFromString, seedSchema, type Seed } from '@hoop-rush/data-contracts';
import {
  chaosTradeMultiplier,
  draftAssetTradeValue,
  packageTradeValue,
  playerTradeValue,
} from './valuation.ts';
import { assignTradeGmPersonalities, evaluateTeamTradeSide } from './gm.ts';
import {
  ALL_PERSONALITIES,
  makePickAsset,
  makeSwapAsset,
  makeTradeIndex,
  makeTradeSnapshot,
  type TestPlayerInput,
} from './trade-test-support.ts';

const bench: TestPlayerInput[] = [
  { id: 'bench-1', teamId: 'weak', overall: 68, age: 28, salaryDollars: 4_000_000 },
  { id: 'bench-2', teamId: 'weak', overall: 66, age: 27, salaryDollars: 3_800_000 },
  { id: 'bench-3', teamId: 'weak', overall: 67, age: 29, salaryDollars: 4_100_000 },
  { id: 'bench-4', teamId: 'weak', overall: 65, age: 30, salaryDollars: 3_500_000 },
];

function valuationFixture() {
  return makeTradeSnapshot({
    seasonYear: 2026,
    teams: [
      {
        teamId: 'tank',
        displayName: 'Tank',
        wins: 20,
        draftAssets: [
          makePickAsset({
            assetId: 'pick-weak-2027-u',
            originalTeamId: 'weak',
            year: 2027,
            protection: 'unprotected',
          }),
          makePickAsset({
            assetId: 'pick-weak-2027-t3',
            originalTeamId: 'weak',
            year: 2027,
            protection: 'top-3',
          }),
          makePickAsset({
            assetId: 'pick-weak-2027-lot',
            originalTeamId: 'weak',
            year: 2027,
            protection: 'lottery',
          }),
          makePickAsset({
            assetId: 'pick-weak-2031-u',
            originalTeamId: 'weak',
            year: 2031,
            protection: 'unprotected',
          }),
          makePickAsset({
            assetId: 'pick-strong-2027-u',
            originalTeamId: 'strong',
            year: 2027,
            protection: 'unprotected',
          }),
          makePickAsset({
            assetId: 'pick-weak-2027-r2',
            originalTeamId: 'weak',
            year: 2027,
            round: 2,
            protection: 'unprotected',
          }),
        ],
      },
      {
        teamId: 'winnow',
        displayName: 'Win Now',
        wins: 62,
        draftAssets: [
          makePickAsset({
            assetId: 'pick-weak-2027-overpay',
            originalTeamId: 'weak',
            year: 2027,
            protection: 'unprotected',
          }),
        ],
      },
      { teamId: 'analytics', displayName: 'Analytics', wins: 45 },
      { teamId: 'chaos', displayName: 'Chaos', wins: 45 },
      { teamId: 'balanced', displayName: 'Balanced', wins: 45 },
      {
        teamId: 'weak',
        displayName: 'Weak',
        wins: 15,
        draftAssets: [
          makeSwapAsset({
            assetId: 'swap-weak-strong-2028',
            counterpartyTeamId: 'strong',
            year: 2028,
          }),
        ],
      },
      {
        teamId: 'strong',
        displayName: 'Strong',
        wins: 67,
        draftAssets: [
          makeSwapAsset({
            assetId: 'swap-strong-weak-2028',
            counterpartyTeamId: 'weak',
            year: 2028,
          }),
        ],
      },
    ],
    players: [
      {
        id: 'star',
        teamId: 'strong',
        overall: 96,
        age: 27,
        salaryDollars: 50_000_000,
        yearsRemaining: 3,
      },
      {
        id: 'young',
        teamId: 'weak',
        overall: 78,
        age: 21,
        salaryDollars: 7_000_000,
        yearsRemaining: 3,
        rookieScale: true,
        option: true,
      },
      {
        id: 'aging-star',
        teamId: 'weak',
        overall: 88,
        age: 34,
        salaryDollars: 38_000_000,
        yearsRemaining: 3,
        birdRights: true,
      },
      {
        id: 'starter',
        teamId: 'weak',
        overall: 80,
        age: 28,
        salaryDollars: 15_180_000,
        yearsRemaining: 2,
      },
      {
        id: 'bargain',
        teamId: 'weak',
        overall: 82,
        age: 26,
        salaryDollars: 4_000_000,
        yearsRemaining: 4,
        rookieScale: true,
      },
      {
        id: 'overpaid',
        teamId: 'weak',
        overall: 80,
        age: 35,
        salaryDollars: 30_000_000,
        yearsRemaining: 4,
        birdRights: true,
      },
      ...bench,
      { id: 'filler-tank', teamId: 'tank', overall: 62, age: 26, salaryDollars: 2_000_000 },
      { id: 'filler-winnow', teamId: 'winnow', overall: 62, age: 26, salaryDollars: 2_000_000 },
      {
        id: 'filler-analytics',
        teamId: 'analytics',
        overall: 62,
        age: 26,
        salaryDollars: 2_000_000,
      },
      { id: 'filler-chaos', teamId: 'chaos', overall: 62, age: 26, salaryDollars: 2_000_000 },
      {
        id: 'filler-balanced',
        teamId: 'balanced',
        overall: 62,
        age: 26,
        salaryDollars: 2_000_000,
      },
    ],
  });
}

describe('anti-cheese package valuation', () => {
  it('applies diminishing returns to positive packages while counting bad money in full', () => {
    expect(packageTradeValue([100, 100, 100, 100])).toBe(193);
    expect(packageTradeValue([100, 100, 100, 100])).toBeLessThan(400);
    expect(packageTradeValue([100, -40])).toBe(60);
    expect(packageTradeValue([10, 10])).toBe(15);
  });

  it('never lets four low-OVR bench players equal a superstar for any GM personality or seed', () => {
    const snapshot = valuationFixture();
    const benchIds = bench.map((player) => player.id);
    for (const personality of ALL_PERSONALITIES) {
      const seeds =
        personality === 'chaos-gm' ? ['chaos-1', 'chaos-2', 'chaos-3', 'chaos-4'] : ['seed-1'];
      for (const seed of seeds) {
        const index = makeTradeIndex({
          snapshot,
          personalities: { strong: personality },
          seed,
        });
        const benchPackage = packageTradeValue(
          benchIds.map((playerId) => playerTradeValue(index, playerId, 'strong')),
        );
        const starValue = playerTradeValue(index, 'star', 'strong');
        expect(benchPackage).toBeLessThan(starValue * 0.5);

        const evaluation = evaluateTeamTradeSide(
          index,
          'strong',
          { playerIds: benchIds, assetIds: [] },
          { playerIds: ['star'], assetIds: [] },
        );
        expect(evaluation.accepted).toBe(false);
        expect(evaluation.vetoes.some((veto) => veto.includes('blue-chip headliner'))).toBe(true);
      }
    }
  });
});

describe('AI GM personalities', () => {
  const snapshot = valuationFixture();
  const balancedIndex = makeTradeIndex({
    snapshot,
    personalities: {
      balanced: 'balanced',
      tank: 'tank-commander',
      winnow: 'win-now-desperate',
      analytics: 'analytics-lab',
      chaos: 'chaos-gm',
    },
    seed: 'seed-1',
  });

  it('Tank Commander values youth and unprotected firsts, discounts veterans, and vetoes aging stars', () => {
    expect(playerTradeValue(balancedIndex, 'young', 'tank')).toBeGreaterThan(
      playerTradeValue(balancedIndex, 'young', 'balanced'),
    );
    expect(playerTradeValue(balancedIndex, 'aging-star', 'tank')).toBeLessThan(
      playerTradeValue(balancedIndex, 'aging-star', 'balanced'),
    );
    const unprotected = draftAssetTradeValue(balancedIndex, 'pick-weak-2027-u', 'tank');
    const topThree = draftAssetTradeValue(balancedIndex, 'pick-weak-2027-t3', 'tank');
    const lottery = draftAssetTradeValue(balancedIndex, 'pick-weak-2027-lot', 'tank');
    expect(unprotected).toBeGreaterThan(topThree);
    expect(topThree).toBeGreaterThan(lottery);
    expect(unprotected).toBeGreaterThan(
      draftAssetTradeValue(balancedIndex, 'pick-weak-2027-u', 'balanced'),
    );

    const veto = evaluateTeamTradeSide(
      balancedIndex,
      'tank',
      { playerIds: ['aging-star'], assetIds: [] },
      { playerIds: [], assetIds: [] },
    );
    expect(veto.accepted).toBe(false);
    expect(veto.vetoes.some((message) => message.includes('aging star'))).toBe(true);
  });

  it('Win-Now Desperate overpays a future first for an immediate starter where Balanced refuses', () => {
    const winNowOffer = evaluateTeamTradeSide(
      balancedIndex,
      'winnow',
      { playerIds: ['starter'], assetIds: [] },
      { playerIds: [], assetIds: ['pick-weak-2027-overpay'] },
    );
    expect(winNowOffer.personality).toBe('win-now-desperate');
    expect(winNowOffer.threshold).toBe(0.84);
    expect(winNowOffer.accepted).toBe(true);

    const balancedTwin = makeTradeIndex({
      snapshot,
      personalities: { winnow: 'balanced' },
      seed: 'seed-1',
    });
    const balancedEvaluation = evaluateTeamTradeSide(
      balancedTwin,
      'winnow',
      { playerIds: ['starter'], assetIds: [] },
      { playerIds: [], assetIds: ['pick-weak-2027-overpay'] },
    );
    expect(balancedEvaluation.threshold).toBe(1);
    expect(balancedEvaluation.accepted).toBe(false);
    expect(draftAssetTradeValue(balancedIndex, 'pick-weak-2027-overpay', 'winnow')).toBeLessThan(
      draftAssetTradeValue(balancedTwin, 'pick-weak-2027-overpay', 'winnow'),
    );
  });

  it('Analytics Lab rewards surplus contracts and punishes overpays more than Balanced', () => {
    expect(playerTradeValue(balancedIndex, 'bargain', 'analytics')).toBeGreaterThan(
      playerTradeValue(balancedIndex, 'bargain', 'balanced'),
    );
    expect(playerTradeValue(balancedIndex, 'overpaid', 'analytics')).toBeLessThan(
      playerTradeValue(balancedIndex, 'overpaid', 'balanced'),
    );
  });

  it('Chaos GM is deterministic for a seed and varies across seeds', () => {
    const first = makeTradeIndex({
      snapshot,
      personalities: { chaos: 'chaos-gm' },
      seed: 'chaos-a',
    });
    const second = makeTradeIndex({
      snapshot,
      personalities: { chaos: 'chaos-gm' },
      seed: 'chaos-a',
    });
    const different = makeTradeIndex({
      snapshot,
      personalities: { chaos: 'chaos-gm' },
      seed: 'chaos-b',
    });
    expect(playerTradeValue(first, 'star', 'chaos')).toBe(
      playerTradeValue(second, 'star', 'chaos'),
    );
    expect(playerTradeValue(first, 'star', 'chaos')).not.toBe(
      playerTradeValue(different, 'star', 'chaos'),
    );
    const chaosSeed: Seed = seedSchema.parse(seedFromString('chaos-seed'));
    const multiplier = chaosTradeMultiplier(chaosSeed, 'chaos', 'player:star');
    expect(multiplier).toBeGreaterThanOrEqual(0.78);
    expect(multiplier).toBeLessThanOrEqual(1.32);
    expect(chaosTradeMultiplier(chaosSeed, 'chaos', 'player:star')).toBe(multiplier);
  });
});

describe('draft pick and swap valuation', () => {
  const snapshot = valuationFixture();
  const index = makeTradeIndex({
    snapshot,
    personalities: { balanced: 'balanced', weak: 'balanced', strong: 'balanced' },
    seed: 'seed-1',
  });

  it('orders picks by protection, year, round, and original-team strength', () => {
    const unprotected = draftAssetTradeValue(index, 'pick-weak-2027-u', 'balanced');
    const topThree = draftAssetTradeValue(index, 'pick-weak-2027-t3', 'balanced');
    const lottery = draftAssetTradeValue(index, 'pick-weak-2027-lot', 'balanced');
    expect(unprotected).toBeGreaterThan(topThree);
    expect(topThree).toBeGreaterThan(lottery);
    expect(unprotected).toBeGreaterThan(
      draftAssetTradeValue(index, 'pick-weak-2031-u', 'balanced'),
    );
    expect(unprotected).toBeGreaterThan(
      draftAssetTradeValue(index, 'pick-strong-2027-u', 'balanced'),
    );
    expect(unprotected).toBeGreaterThan(
      draftAssetTradeValue(index, 'pick-weak-2027-r2', 'balanced'),
    );
  });

  it('values a swap only when the counterparty pick is projected better than the owner pick', () => {
    const valuableSwap = draftAssetTradeValue(index, 'swap-strong-weak-2028', 'strong');
    const worthlessSwap = draftAssetTradeValue(index, 'swap-weak-strong-2028', 'weak');
    expect(valuableSwap).toBeGreaterThan(0);
    expect(worthlessSwap).toBe(0);
  });

  it('steepens the slot curve for imminent picks but not distant ones', () => {
    const weakImminent = draftAssetTradeValue(index, 'pick-weak-2027-u', 'balanced');
    const strongImminent = draftAssetTradeValue(index, 'pick-strong-2027-u', 'balanced');
    // Weak won 15, strong won 67: the old linear curve priced this gap at
    // ~1.9x; a next-draft pick's slot is nearly known, so it must widen.
    expect(weakImminent / strongImminent).toBeGreaterThan(2.4);
    const weakDistant = draftAssetTradeValue(index, 'pick-weak-2031-u', 'balanced');
    // Distant picks keep the flatter curve, so imminent-vs-distant for the
    // same original team falls slower than pure year decay (0.86^4 ≈ 0.55).
    expect(weakImminent / weakDistant).toBeGreaterThan(1.9);
  });
});

describe('GM personality assignment', () => {
  function thirtyTeamSnapshot() {
    return makeTradeSnapshot({
      seasonYear: 2026,
      teams: Array.from({ length: 30 }, (_, index) => ({
        teamId: `team-${String(index + 1).padStart(2, '0')}`,
        wins: 15 + ((index * 17) % 52),
      })),
      players: Array.from({ length: 30 }, (_, index) => ({
        id: `player-${String(index + 1).padStart(2, '0')}`,
        teamId: `team-${String(index + 1).padStart(2, '0')}`,
        overall: 70 + (index % 20),
        age: 20 + (index % 16),
        salaryDollars: 3_000_000 + index * 100_000,
      })),
    });
  }

  it('assigns all five identities deterministically with exact 30-team quotas', () => {
    const snapshot = thirtyTeamSnapshot();
    const seed: Seed = seedSchema.parse(seedFromString('trade-gm-seed'));
    const first = assignTradeGmPersonalities(snapshot, seed);
    const second = assignTradeGmPersonalities(snapshot, seed);
    expect(first).toEqual(second);
    expect(first).toHaveLength(30);
    expect(new Set(first.map((assignment) => assignment.teamId)).size).toBe(30);
    const counts = new Map<string, number>();
    for (const assignment of first) {
      counts.set(assignment.personality, (counts.get(assignment.personality) ?? 0) + 1);
    }
    expect(counts.get('tank-commander')).toBe(6);
    expect(counts.get('win-now-desperate')).toBe(6);
    expect(counts.get('analytics-lab')).toBe(7);
    expect(counts.get('chaos-gm')).toBe(5);
    expect(counts.get('balanced')).toBe(6);
    for (const personality of ALL_PERSONALITIES) {
      expect(counts.get(personality)).toBeGreaterThan(0);
    }
  });
});

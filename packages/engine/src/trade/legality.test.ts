import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_TRADE_APRON_THRESHOLDS,
  expandedMatchingLimit,
  formatTradeDollars,
  validateTrade,
} from './legality.ts';
import { makePickAsset, makeProposal, makeTradeSnapshot } from './trade-test-support.ts';

function picksFor(teamId: string) {
  return [makePickAsset({ assetId: `pick-${teamId}-2027`, originalTeamId: teamId, year: 2027 })];
}

describe('expanded matching bands', () => {
  it('uses 200% + $250k on small deals, outgoing + $7.5M in the middle, and 125% + $250k on large deals', () => {
    expect(expandedMatchingLimit(0)).toBe(250_000);
    expect(expandedMatchingLimit(5_000_000)).toBe(10_250_000);
    expect(expandedMatchingLimit(7_000_000)).toBe(14_250_000);
    expect(expandedMatchingLimit(7_500_000)).toBe(15_000_000);
    expect(expandedMatchingLimit(15_000_000)).toBe(22_500_000);
    expect(expandedMatchingLimit(29_000_000)).toBe(36_500_000);
    expect(expandedMatchingLimit(40_000_000)).toBe(50_250_000);
  });

  it('rejects negative or fractional outgoing salaries', () => {
    expect(() => expandedMatchingLimit(-1)).toThrow('nonnegative integer');
    expect(() => expandedMatchingLimit(1.5)).toThrow('nonnegative integer');
  });
});

describe('salary matching by apron tier', () => {
  it('accepts an under-first-apron trade at the expanded matching edge and rejects $1 over with a clear reason', () => {
    const legalSnapshot = makeTradeSnapshot({
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', draftAssets: picksFor('alpha') },
        { teamId: 'beta', displayName: 'Beta', draftAssets: picksFor('beta') },
      ],
      players: [
        { id: 'a-1', teamId: 'alpha', overall: 85, salaryDollars: 100_000_000 },
        { id: 'a-2', teamId: 'alpha', overall: 80, salaryDollars: 30_000_000 },
        { id: 'a-out', teamId: 'alpha', overall: 75, salaryDollars: 5_000_000 },
        { id: 'b-in', teamId: 'beta', overall: 75, salaryDollars: 10_250_000 },
      ],
    });
    const legal = validateTrade(
      legalSnapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['a-out'],
        secondTeamId: 'beta',
        secondPlayerIds: ['b-in'],
      }),
    );
    expect(legal.legal).toBe(true);

    const illegalSnapshot = makeTradeSnapshot({
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', draftAssets: picksFor('alpha') },
        { teamId: 'beta', displayName: 'Beta', draftAssets: picksFor('beta') },
      ],
      players: [
        { id: 'a-1', teamId: 'alpha', overall: 85, salaryDollars: 100_000_000 },
        { id: 'a-2', teamId: 'alpha', overall: 80, salaryDollars: 30_000_000 },
        { id: 'a-out', teamId: 'alpha', overall: 75, salaryDollars: 5_000_000 },
        { id: 'b-in', teamId: 'beta', overall: 75, salaryDollars: 10_250_001 },
      ],
    });
    const illegal = validateTrade(
      illegalSnapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['a-out'],
        secondTeamId: 'beta',
        secondPlayerIds: ['b-in'],
      }),
    );
    expect(illegal.legal).toBe(false);
    expect(illegal.violations[0]?.code).toBe('below-first-apron-matching');
    expect(illegal.violations[0]?.message).toContain('Alpha');
    expect(illegal.violations[0]?.message).toContain('expanded matching');
    expect(illegal.violations[0]?.message).toContain('$10,250,000');
    const matching = illegal.teams.find((team) => team.teamId === 'alpha')?.matching;
    expect(matching?.tier).toBe('below-first-apron');
    expect(matching?.expandedMatchingLimitDollars).toBe(10_250_000);
  });

  it('lets an under-cap team absorb salary into cap space and rejects salary over its room', () => {
    const snapshot = makeTradeSnapshot({
      teams: [
        { teamId: 'absorber', displayName: 'Absorber', draftAssets: picksFor('absorber') },
        { teamId: 'dumper', displayName: 'Dumper', draftAssets: picksFor('dumper') },
      ],
      players: [
        { id: 'abs-1', teamId: 'absorber', overall: 85, salaryDollars: 50_000_000 },
        { id: 'abs-2', teamId: 'absorber', overall: 75, salaryDollars: 10_000_000 },
        { id: 'dump-20', teamId: 'dumper', overall: 75, salaryDollars: 20_000_000 },
        { id: 'dump-66', teamId: 'dumper', overall: 80, salaryDollars: 66_000_000 },
      ],
    });
    const absorbTwenty = validateTrade(
      snapshot,
      makeProposal({
        firstTeamId: 'absorber',
        secondTeamId: 'dumper',
        secondPlayerIds: ['dump-20'],
      }),
    );
    expect(absorbTwenty.legal).toBe(true);
    const absorberMatching = absorbTwenty.teams.find(
      (team) => team.teamId === 'absorber',
    )?.matching;
    expect(absorberMatching?.capSpaceAvailableDollars).toBe(65_000_000);
    expect(absorberMatching?.allowedIncomingDollars).toBe(65_000_000);

    const absorbTooMuch = validateTrade(
      snapshot,
      makeProposal({
        firstTeamId: 'absorber',
        secondTeamId: 'dumper',
        secondPlayerIds: ['dump-66'],
      }),
    );
    expect(absorbTooMuch.legal).toBe(false);
    expect(
      absorbTooMuch.violations.some((violation) => violation.code === 'below-first-apron-matching'),
    ).toBe(true);
  });

  it('enforces strict 100% matching for teams projecting over the first apron without the $250k cushion', () => {
    const base = {
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', draftAssets: picksFor('alpha') },
        { teamId: 'beta', displayName: 'Beta', draftAssets: picksFor('beta') },
      ],
    };
    const roster = [
      { id: 'a-1', teamId: 'alpha', overall: 90, salaryDollars: 110_000_000 },
      { id: 'a-out', teamId: 'alpha', overall: 85, salaryDollars: 60_000_000 },
    ];
    const exactSnapshot = makeTradeSnapshot({
      ...base,
      players: [...roster, { id: 'b-in', teamId: 'beta', overall: 85, salaryDollars: 60_000_000 }],
    });
    const exact = validateTrade(
      exactSnapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['a-out'],
        secondTeamId: 'beta',
        secondPlayerIds: ['b-in'],
      }),
    );
    expect(exact.legal).toBe(true);
    expect(exact.teams.find((team) => team.teamId === 'alpha')?.matching?.tier).toBe('first-apron');

    const overSnapshot = makeTradeSnapshot({
      ...base,
      players: [...roster, { id: 'b-in', teamId: 'beta', overall: 85, salaryDollars: 60_250_000 }],
    });
    const over = validateTrade(
      overSnapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['a-out'],
        secondTeamId: 'beta',
        secondPlayerIds: ['b-in'],
      }),
    );
    expect(over.legal).toBe(false);
    const violation = over.violations.find((entry) => entry.code === 'first-apron-matching');
    expect(violation?.message).toContain('dollar-for-dollar');
    expect(violation?.message).toContain('Alpha');
    expect(violation?.message).toContain('$60,250,000');
  });

  it('treats a below-first-apron team as first-apron when the trade pushes it over the line', () => {
    const snapshot = makeTradeSnapshot({
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', draftAssets: picksFor('alpha') },
        { teamId: 'beta', displayName: 'Beta', draftAssets: picksFor('beta') },
      ],
      players: [
        { id: 'a-1', teamId: 'alpha', overall: 85, salaryDollars: 100_000_000 },
        { id: 'a-2', teamId: 'alpha', overall: 80, salaryDollars: 40_000_000 },
        { id: 'a-out', teamId: 'alpha', overall: 75, salaryDollars: 5_000_000 },
        { id: 'b-in', teamId: 'beta', overall: 78, salaryDollars: 15_000_000 },
      ],
    });
    const result = validateTrade(
      snapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['a-out'],
        secondTeamId: 'beta',
        secondPlayerIds: ['b-in'],
      }),
    );
    expect(result.teams.find((team) => team.teamId === 'alpha')?.matching?.tier).toBe(
      'first-apron',
    );
    expect(result.legal).toBe(false);
    expect(result.violations.some((violation) => violation.code === 'first-apron-matching')).toBe(
      true,
    );
  });

  it('allows a single-contract swap at the second apron when 100% matching holds', () => {
    const snapshot = makeTradeSnapshot({
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', draftAssets: picksFor('alpha') },
        { teamId: 'beta', displayName: 'Beta', draftAssets: picksFor('beta') },
      ],
      players: [
        { id: 'a-1', teamId: 'alpha', overall: 90, salaryDollars: 90_000_000 },
        { id: 'a-out', teamId: 'alpha', overall: 85, salaryDollars: 50_000_000 },
        { id: 'a-3', teamId: 'alpha', overall: 80, salaryDollars: 30_000_000 },
        { id: 'a-4', teamId: 'alpha', overall: 75, salaryDollars: 30_000_000 },
        { id: 'b-in', teamId: 'beta', overall: 86, salaryDollars: 50_000_000 },
      ],
    });
    const result = validateTrade(
      snapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['a-out'],
        secondTeamId: 'beta',
        secondPlayerIds: ['b-in'],
      }),
    );
    expect(result.legal).toBe(true);
    const matching = result.teams.find((team) => team.teamId === 'alpha')?.matching;
    expect(matching?.tier).toBe('second-apron');
    expect(matching?.aggregationAllowed).toBe(false);
  });

  it('blocks second-apron salary aggregation even when combined outgoing salary covers the incoming contract', () => {
    const snapshot = makeTradeSnapshot({
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', draftAssets: picksFor('alpha') },
        { teamId: 'beta', displayName: 'Beta', draftAssets: picksFor('beta') },
      ],
      players: [
        { id: 'a-1', teamId: 'alpha', overall: 90, salaryDollars: 90_000_000 },
        { id: 'a-2', teamId: 'alpha', overall: 85, salaryDollars: 40_000_000 },
        { id: 'a-3', teamId: 'alpha', overall: 80, salaryDollars: 30_000_000 },
        { id: 'a-out-1', teamId: 'alpha', overall: 76, salaryDollars: 20_000_000 },
        { id: 'a-out-2', teamId: 'alpha', overall: 76, salaryDollars: 20_000_000 },
        { id: 'b-in', teamId: 'beta', overall: 84, salaryDollars: 35_000_000 },
      ],
    });
    const result = validateTrade(
      snapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['a-out-1', 'a-out-2'],
        secondTeamId: 'beta',
        secondPlayerIds: ['b-in'],
      }),
    );
    expect(result.legal).toBe(false);
    expect(result.violations.map((violation) => violation.code)).toEqual([
      'second-apron-aggregation',
    ]);
    expect(result.violations[0]?.message).toContain('cannot aggregate');
    expect(result.violations[0]?.message).toContain('$40,000,000');
    expect(result.violations[0]?.message).toContain('$35,000,000');
  });

  it('rejects second-apron incoming salary above outgoing salary', () => {
    const snapshot = makeTradeSnapshot({
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', draftAssets: picksFor('alpha') },
        { teamId: 'beta', displayName: 'Beta', draftAssets: picksFor('beta') },
      ],
      players: [
        { id: 'a-1', teamId: 'alpha', overall: 90, salaryDollars: 100_000_000 },
        { id: 'a-2', teamId: 'alpha', overall: 85, salaryDollars: 50_000_000 },
        { id: 'a-3', teamId: 'alpha', overall: 80, salaryDollars: 30_000_000 },
        { id: 'a-out', teamId: 'alpha', overall: 76, salaryDollars: 20_000_000 },
        { id: 'b-in', teamId: 'beta', overall: 84, salaryDollars: 25_000_000 },
      ],
    });
    const result = validateTrade(
      snapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['a-out'],
        secondTeamId: 'beta',
        secondPlayerIds: ['b-in'],
      }),
    );
    expect(result.legal).toBe(false);
    const violation = result.violations.find((entry) => entry.code === 'second-apron-matching');
    expect(violation?.message).toContain('second apron');
    expect(violation?.message).toContain('$25,000,000');
  });

  it('uses projected post-trade payroll, so dropping below the second apron permits aggregation', () => {
    const snapshot = makeTradeSnapshot({
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', draftAssets: picksFor('alpha') },
        { teamId: 'beta', displayName: 'Beta', draftAssets: picksFor('beta') },
      ],
      players: [
        { id: 'a-1', teamId: 'alpha', overall: 92, salaryDollars: 100_000_000 },
        { id: 'a-out-1', teamId: 'alpha', overall: 85, salaryDollars: 50_000_000 },
        { id: 'a-out-2', teamId: 'alpha', overall: 82, salaryDollars: 40_000_000 },
        { id: 'a-4', teamId: 'alpha', overall: 75, salaryDollars: 10_000_000 },
        { id: 'b-in', teamId: 'beta', overall: 84, salaryDollars: 60_000_000 },
      ],
    });
    const result = validateTrade(
      snapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['a-out-1', 'a-out-2'],
        secondTeamId: 'beta',
        secondPlayerIds: ['b-in'],
      }),
    );
    expect(result.legal).toBe(true);
    expect(result.teams.find((team) => team.teamId === 'alpha')?.matching?.tier).toBe(
      'first-apron',
    );
  });
});

describe('trade structure validation', () => {
  const snapshot = makeTradeSnapshot({
    teams: [
      {
        teamId: 'alpha',
        displayName: 'Alpha',
        draftAssets: [
          makePickAsset({ assetId: 'pick-alpha-2027', originalTeamId: 'alpha', year: 2027 }),
        ],
      },
      {
        teamId: 'beta',
        displayName: 'Beta',
        draftAssets: [
          makePickAsset({ assetId: 'pick-beta-2027', originalTeamId: 'beta', year: 2027 }),
        ],
      },
    ],
    players: [
      { id: 'p-a', teamId: 'alpha', overall: 80, salaryDollars: 10_000_000 },
      { id: 'p-b', teamId: 'beta', overall: 80, salaryDollars: 10_000_000 },
    ],
  });

  function codesFor(proposal: ReturnType<typeof makeProposal>): string[] {
    return validateTrade(snapshot, proposal).violations.map((violation) => violation.code);
  }

  it('rejects empty trades, same-team trades, and unknown teams', () => {
    expect(codesFor(makeProposal({ firstTeamId: 'alpha', secondTeamId: 'beta' }))).toContain(
      'empty-trade',
    );
    // The runtime proposal schema refuses duplicate teams outright, so
    // the schema-built helper throws before legality ever runs.
    expect(() =>
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['p-a'],
        secondTeamId: 'alpha',
        secondPlayerIds: ['p-a'],
      }),
    ).toThrow('duplicate trade team alpha');
    // An unparsed same-team proposal still reaches the verdict layer,
    // which rejects it as a same-team trade.
    const sameTeamProposal = {
      sides: [
        { teamId: 'alpha', playerIds: ['p-a'], assetIds: [] },
        { teamId: 'alpha', playerIds: ['p-a'], assetIds: [] },
      ],
    } as unknown as ReturnType<typeof makeProposal>;
    expect(codesFor(sameTeamProposal)).toContain('same-team');
    expect(
      codesFor(
        makeProposal({
          firstTeamId: 'ghosts',
          firstPlayerIds: ['p-a'],
          secondTeamId: 'beta',
          secondPlayerIds: ['p-b'],
        }),
      ),
    ).toContain('unknown-team');
  });

  it('rejects unknown, unowned, and duplicate players and draft assets', () => {
    expect(
      codesFor(
        makeProposal({
          firstTeamId: 'alpha',
          firstPlayerIds: ['missing'],
          secondTeamId: 'beta',
          secondPlayerIds: ['p-b'],
        }),
      ),
    ).toContain('unknown-player');
    expect(
      codesFor(
        makeProposal({
          firstTeamId: 'alpha',
          firstPlayerIds: ['p-b'],
          secondTeamId: 'beta',
          secondPlayerIds: ['p-a'],
        }),
      ),
    ).toContain('player-not-owned');
    expect(
      codesFor(
        makeProposal({
          firstTeamId: 'alpha',
          firstPlayerIds: ['p-a'],
          secondTeamId: 'beta',
          secondPlayerIds: ['p-a'],
        }),
      ),
    ).toContain('duplicate-player');
    expect(
      codesFor(
        makeProposal({
          firstTeamId: 'alpha',
          firstPlayerIds: ['p-a'],
          firstAssetIds: ['missing-asset'],
          secondTeamId: 'beta',
          secondPlayerIds: ['p-b'],
        }),
      ),
    ).toContain('unknown-asset');
    const notOwned = validateTrade(
      snapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstPlayerIds: ['p-a'],
        firstAssetIds: ['pick-beta-2027'],
        secondTeamId: 'beta',
        secondPlayerIds: ['p-b'],
      }),
    );
    expect(notOwned.violations.some((violation) => violation.code === 'asset-not-owned')).toBe(
      true,
    );
    expect(
      codesFor(
        makeProposal({
          firstTeamId: 'alpha',
          firstPlayerIds: ['p-a'],
          firstAssetIds: ['pick-alpha-2027', 'pick-alpha-2027'],
          secondTeamId: 'beta',
          secondPlayerIds: ['p-b'],
        }),
      ),
    ).toContain('duplicate-asset');
  });

  it('formats dollar amounts deterministically and returns identical results on repeat validation', () => {
    expect(formatTradeDollars(60_250_000)).toBe('$60,250,000');
    const proposal = makeProposal({
      firstTeamId: 'alpha',
      firstPlayerIds: ['p-a'],
      secondTeamId: 'beta',
      secondPlayerIds: ['p-b'],
    });
    expect(validateTrade(snapshot, proposal)).toEqual(validateTrade(snapshot, proposal));
    expect(DEFAULT_TRADE_APRON_THRESHOLDS.salaryCapDollars).toBeLessThan(
      DEFAULT_TRADE_APRON_THRESHOLDS.firstApronDollars,
    );
    expect(DEFAULT_TRADE_APRON_THRESHOLDS.firstApronDollars).toBeLessThan(
      DEFAULT_TRADE_APRON_THRESHOLDS.secondApronDollars,
    );
  });

  it('enforces the Stepien Rule on consecutive future 1st-round picks', () => {
    const stepienSnapshot = makeTradeSnapshot({
      seasonYear: 2026,
      teams: [
        {
          teamId: 'alpha',
          displayName: 'Alpha',
          draftAssets: [
            makePickAsset({ assetId: 'a-2027-r1', originalTeamId: 'alpha', year: 2027 }),
            makePickAsset({ assetId: 'a-2028-r1', originalTeamId: 'alpha', year: 2028 }),
            makePickAsset({ assetId: 'a-2029-r1', originalTeamId: 'alpha', year: 2029 }),
          ],
        },
        {
          teamId: 'beta',
          displayName: 'Beta',
          draftAssets: [
            makePickAsset({ assetId: 'b-2028-r1', originalTeamId: 'beta', year: 2028 }),
          ],
        },
      ],
      players: [
        { id: 'p-a', teamId: 'alpha', overall: 80, salaryDollars: 10_000_000 },
        { id: 'p-b', teamId: 'beta', overall: 80, salaryDollars: 10_000_000 },
      ],
    });
    const consecutive = validateTrade(
      stepienSnapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstAssetIds: ['a-2027-r1', 'a-2028-r1'],
        secondTeamId: 'beta',
      }),
    );
    expect(consecutive.legal).toBe(false);
    expect(consecutive.violations.some((violation) => violation.code === 'stepien-rule')).toBe(
      true,
    );

    const alternating = validateTrade(
      stepienSnapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstAssetIds: ['a-2027-r1', 'a-2029-r1'],
        secondTeamId: 'beta',
      }),
    );
    expect(alternating.legal).toBe(true);

    const replaced = validateTrade(
      stepienSnapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstAssetIds: ['a-2027-r1', 'a-2028-r1'],
        secondTeamId: 'beta',
        secondAssetIds: ['b-2028-r1'],
      }),
    );
    expect(replaced.legal).toBe(true);
  });

  it('blocks trading a frozen first-round pick and names the penalty year', () => {
    const frozenSnapshot = makeTradeSnapshot({
      seasonYear: 2026,
      frozenPickAssetIds: ['a-2027-r1'],
      teams: [
        {
          teamId: 'alpha',
          displayName: 'Alpha',
          draftAssets: [
            makePickAsset({ assetId: 'a-2027-r1', originalTeamId: 'alpha', year: 2027 }),
            makePickAsset({ assetId: 'a-2028-r1', originalTeamId: 'alpha', year: 2028 }),
            makePickAsset({ assetId: 'a-2029-r1', originalTeamId: 'alpha', year: 2029 }),
          ],
        },
        {
          teamId: 'beta',
          displayName: 'Beta',
          draftAssets: [
            makePickAsset({ assetId: 'b-2027-r1', originalTeamId: 'beta', year: 2027 }),
          ],
        },
      ],
      players: [
        { id: 'p-a', teamId: 'alpha', overall: 80, salaryDollars: 10_000_000 },
        { id: 'p-b', teamId: 'beta', overall: 80, salaryDollars: 10_000_000 },
      ],
    });
    const frozen = validateTrade(
      frozenSnapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstAssetIds: ['a-2027-r1'],
        secondTeamId: 'beta',
      }),
    );
    expect(frozen.legal).toBe(false);
    const violation = frozen.violations.find((entry) => entry.code === 'second-apron-pick-frozen');
    expect(violation?.teamId).toBe('alpha');
    expect(violation?.message).toContain('Alpha');
    expect(violation?.message).toContain('2027');
    expect(violation?.message).toContain('frozen');

    // A different first-rounder from the same team is not frozen.
    const unfrozen = validateTrade(
      frozenSnapshot,
      makeProposal({
        firstTeamId: 'alpha',
        firstAssetIds: ['a-2029-r1'],
        secondTeamId: 'beta',
      }),
    );
    expect(unfrozen.legal).toBe(true);
  });
});

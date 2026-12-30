import { describe, expect, it } from 'bun:test';
import { tradeContractSchema, tradeLeagueSnapshotSchema, tradeProposalSchema } from './trade.ts';

function player(playerId: string, teamId: string, salaryDollars = 5_000_000) {
  return {
    playerId,
    displayName: playerId,
    teamId,
    age: 27,
    overall: 80,
    positions: ['SF'],
    contract: {
      salaryDollars,
      yearsRemaining: 2,
      rookieScale: false,
      option: false,
      birdRights: true,
    },
  };
}

function pick(assetId: string, originalTeamId: string, year = 2028) {
  return {
    assetId,
    kind: 'pick',
    originalTeamId,
    round: 1,
    year,
    protection: 'unprotected',
  };
}

function snapshot() {
  return {
    schemaVersion: 1,
    seasonYear: 2026,
    teams: [
      {
        teamId: 'alpha',
        displayName: 'Alpha',
        wins: 41,
        losses: 41,
        draftAssets: [pick('pick-alpha-2028', 'alpha')],
      },
      {
        teamId: 'beta',
        displayName: 'Beta',
        wins: 41,
        losses: 41,
        draftAssets: [
          pick('pick-beta-2028', 'beta'),
          {
            assetId: 'swap-beta-alpha-2029',
            kind: 'swap',
            counterpartyTeamId: 'alpha',
            round: 1,
            year: 2029,
            protection: 'top-3',
          },
        ],
      },
    ],
    players: [player('p-alpha', 'alpha'), player('p-beta', 'beta')],
  };
}

describe('trade contract schemas', () => {
  it('validates salary, years, and the rookie-scale/option/bird-rights flags', () => {
    expect(
      tradeContractSchema.parse({
        salaryDollars: 12_000_000,
        yearsRemaining: 4,
        rookieScale: true,
        option: true,
        birdRights: false,
      }),
    ).toBeDefined();
    expect(() =>
      tradeContractSchema.parse({
        salaryDollars: 12_000_000,
        yearsRemaining: 6,
        rookieScale: false,
        option: false,
        birdRights: false,
      }),
    ).toThrow();
    expect(() =>
      tradeContractSchema.parse({
        salaryDollars: -1,
        yearsRemaining: 1,
        rookieScale: false,
        option: false,
        birdRights: false,
      }),
    ).toThrow();
  });
});

describe('trade league snapshot schema', () => {
  it('accepts a valid snapshot with picks and swaps', () => {
    const parsed = tradeLeagueSnapshotSchema.parse(snapshot());
    expect(parsed.teams).toHaveLength(2);
    expect(parsed.teams[1]?.draftAssets[1]?.kind).toBe('swap');
  });

  it('rejects picks more than five drafts out, duplicate assets, and self-swaps', () => {
    const tooFar = snapshot();
    const firstTeam = tooFar.teams[0];
    if (firstTeam === undefined) throw new Error('missing team');
    firstTeam.draftAssets = [pick('pick-alpha-2032', 'alpha', 2032)];
    expect(() => tradeLeagueSnapshotSchema.parse(tooFar)).toThrow('next 5 drafts');

    const duplicate = snapshot();
    const alpha = duplicate.teams[0];
    if (alpha === undefined) throw new Error('missing team');
    alpha.draftAssets = [pick('pick-alpha-2028', 'alpha'), pick('pick-alpha-2028', 'beta')];
    expect(() => tradeLeagueSnapshotSchema.parse(duplicate)).toThrow('duplicate draft asset');

    const selfSwap = snapshot();
    const beta = selfSwap.teams[1];
    if (beta === undefined) throw new Error('missing team');
    beta.draftAssets = [
      {
        assetId: 'swap-beta-beta-2029',
        kind: 'swap',
        counterpartyTeamId: 'beta',
        round: 1,
        year: 2029,
        protection: 'lottery',
      },
    ];
    expect(() => tradeLeagueSnapshotSchema.parse(selfSwap)).toThrow('counterparty');
  });

  it('rejects mismatched records, unknown teams, and duplicate players', () => {
    const badRecord = snapshot();
    const alpha = badRecord.teams[0];
    if (alpha === undefined) throw new Error('missing team');
    alpha.wins = 40;
    expect(() => tradeLeagueSnapshotSchema.parse(badRecord)).toThrow('must play 82 games');

    const unknownTeam = snapshot();
    unknownTeam.players.push(player('p-ghost', 'ghost'));
    expect(() => tradeLeagueSnapshotSchema.parse(unknownTeam)).toThrow('unknown team');

    const duplicatePlayer = snapshot();
    duplicatePlayer.players.push(player('p-alpha', 'beta'));
    expect(() => tradeLeagueSnapshotSchema.parse(duplicatePlayer)).toThrow('duplicate player');
  });
});

describe('trade proposal schema', () => {
  it('accepts a two-team asset package', () => {
    const parsed = tradeProposalSchema.parse({
      sides: [
        { teamId: 'alpha', playerIds: ['p-alpha'], assetIds: ['pick-alpha-2028'] },
        { teamId: 'beta', playerIds: ['p-beta'], assetIds: [] },
      ],
    });
    expect(parsed.sides).toHaveLength(2);
  });

  it('accepts a three-team cycle', () => {
    const parsed = tradeProposalSchema.parse({
      sides: [
        { teamId: 'alpha', playerIds: ['p-alpha'], assetIds: [] },
        { teamId: 'beta', playerIds: ['p-beta'], assetIds: [] },
        { teamId: 'gamma', playerIds: [], assetIds: ['pick-alpha-2028'] },
      ],
    });
    expect(parsed.sides).toHaveLength(3);
  });

  it('rejects a proposal with the same team twice', () => {
    expect(() =>
      tradeProposalSchema.parse({
        sides: [
          { teamId: 'alpha', playerIds: ['p-alpha'], assetIds: [] },
          { teamId: 'alpha', playerIds: ['p-beta'], assetIds: [] },
        ],
      }),
    ).toThrow('duplicate trade team');
  });
});

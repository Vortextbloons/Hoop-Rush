import { describe, expect, it } from 'bun:test';
import { seedFromString, seedSchema, type Seed } from '@hoop-rush/data-contracts';
import {
  TRADE_SNAPSHOT_DEFAULT_ROSTER_SIZE,
  buildTradeLeagueSnapshot,
  type TradeSnapshotProspect,
  type TradeSnapshotTeamInput,
} from './snapshot.ts';

function seedOf(material: string): Seed {
  return seedSchema.parse(seedFromString(material));
}

const teams: TradeSnapshotTeamInput[] = [
  { teamId: 'team-a', displayName: 'Team A' },
  { teamId: 'team-b', displayName: 'Team B' },
  { teamId: 'team-c', displayName: 'Team C' },
  { teamId: 'team-d', displayName: 'Team D' },
];

function prospectsFor(teamIds: readonly string[]): TradeSnapshotProspect[] {
  const prospects: TradeSnapshotProspect[] = [];
  for (const [teamIndex, teamId] of teamIds.entries()) {
    for (let index = 0; index < 4; index += 1) {
      prospects.push({
        playerId: `p-${teamId}-${String(index)}`,
        displayName: `${teamId} player ${String(index)}`,
        franchiseId: teamId,
        seasonKey: index === 0 ? '2020-21' : '2026-27',
        overall: 84 - teamIndex * 3 - index * 2,
        positions: index % 2 === 0 ? ['SF', 'PF'] : ['PG', 'SG'],
      });
    }
  }
  return prospects;
}

describe('trade league snapshot builder', () => {
  const prospects = prospectsFor(teams.map((team) => team.teamId));

  it('builds deterministic rosters, contracts, records, and future draft inventory', () => {
    const seed = seedOf('snapshot-seed');
    const snapshot = buildTradeLeagueSnapshot({
      seasonYear: 2026,
      seed,
      teams,
      prospects,
      rosterSize: 4,
    });
    expect(snapshot.seasonYear).toBe(2026);
    expect(snapshot.teams).toHaveLength(4);
    expect(snapshot.players).toHaveLength(16);
    expect(TRADE_SNAPSHOT_DEFAULT_ROSTER_SIZE).toBe(10);

    const totalWins = snapshot.teams.reduce((total, team) => total + team.wins, 0);
    expect(totalWins).toBe(41 * 4);
    for (const team of snapshot.teams) {
      expect(team.wins + team.losses).toBe(82);
      expect(snapshot.players.filter((player) => player.teamId === team.teamId)).toHaveLength(4);
      for (const asset of team.draftAssets) {
        expect(asset.year).toBeGreaterThanOrEqual(2027);
        expect(asset.year).toBeLessThanOrEqual(2031);
        if (asset.kind === 'swap') {
          expect(asset.counterpartyTeamId).not.toBe(team.teamId);
          expect(snapshot.teams.some((other) => other.teamId === asset.counterpartyTeamId)).toBe(
            true,
          );
        } else {
          expect(snapshot.teams.some((other) => other.teamId === asset.originalTeamId)).toBe(true);
        }
      }
    }

    const allAssets = snapshot.teams.flatMap((team) => team.draftAssets);
    expect(new Set(allAssets.map((asset) => asset.assetId)).size).toBe(allAssets.length);
    expect(allAssets.some((asset) => asset.kind === 'swap')).toBe(true);
    expect(allAssets.filter((asset) => asset.kind === 'pick' && asset.round === 1)).toHaveLength(
      20,
    );
    expect(allAssets.filter((asset) => asset.kind === 'pick' && asset.round === 2)).toHaveLength(
      20,
    );

    const veteran = snapshot.players.find((player) => player.playerId === 'p-team-a-0');
    expect(veteran?.age).toBe(25);
    expect(veteran?.contract.rookieScale).toBe(false);
    const young = snapshot.players.find((player) => player.playerId === 'p-team-a-1');
    expect(young?.age).toBe(19);
    for (const player of snapshot.players) {
      expect(player.age).toBeGreaterThanOrEqual(19);
      expect(player.age).toBeLessThanOrEqual(40);
      expect(player.contract.yearsRemaining).toBeGreaterThanOrEqual(1);
      expect(player.contract.yearsRemaining).toBeLessThanOrEqual(5);
      expect(player.contract.salaryDollars).toBeGreaterThanOrEqual(1_000_000);
      expect(player.contract.salaryDollars).toBeLessThanOrEqual(60_000_000);
      expect(player.contract.salaryDollars % 100_000).toBe(0);
      expect(Number.isInteger(player.contract.salaryDollars)).toBe(true);
    }
  });

  it('repeats identically for the same seed and changes with another seed', () => {
    const input = {
      seasonYear: 2026,
      teams,
      prospects,
      rosterSize: 4,
    } as const;
    const first = buildTradeLeagueSnapshot({ ...input, seed: seedOf('same-seed') });
    const second = buildTradeLeagueSnapshot({ ...input, seed: seedOf('same-seed') });
    const other = buildTradeLeagueSnapshot({ ...input, seed: seedOf('other-seed') });
    expect(second).toEqual(first);
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(first));
  });

  it('rejects invalid snapshot build inputs and teams with no prospects', () => {
    const seed = seedOf('snapshot-seed');
    expect(() =>
      buildTradeLeagueSnapshot({
        seasonYear: 2026,
        seed,
        teams: [teams[0] as TradeSnapshotTeamInput, teams[0] as TradeSnapshotTeamInput],
        prospects,
      }),
    ).toThrow('duplicate team');
    expect(() =>
      buildTradeLeagueSnapshot({
        seasonYear: 2026,
        seed,
        teams,
        prospects,
        rosterSize: 0,
      }),
    ).toThrow('rosterSize');
    expect(() =>
      buildTradeLeagueSnapshot({
        seasonYear: 2026,
        seed,
        teams: [...teams, { teamId: 'team-empty', displayName: 'Empty' }],
        prospects,
      }),
    ).toThrow('no prospects');
    expect(() =>
      buildTradeLeagueSnapshot({
        seasonYear: 2026,
        seed,
        teams,
        prospects: [],
      }),
    ).toThrow('at least one prospect');
    expect(() =>
      buildTradeLeagueSnapshot({
        seasonYear: 2026,
        seed,
        teams,
        prospects: prospects.filter((prospect) => prospect.seasonKey === '2026-27'),
      }),
    ).not.toThrow();
  });
});

import type {
  Position,
  Seed,
  TradeGmPersonality,
  TradeLeagueSnapshot,
  TradePlayer,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import {
  seedFromString,
  seedSchema,
  tradeGmAssignmentSchema,
  tradeLeagueSnapshotSchema,
  tradeProposalSchema,
} from '@hoop-rush/data-contracts';
import { createTradeLeagueIndex, type TradeLeagueIndex } from './valuation.ts';

export interface TestPlayerInput {
  readonly id: string;
  readonly teamId: string;
  readonly overall: number;
  readonly age?: number;
  readonly salaryDollars: number;
  readonly yearsRemaining?: number;
  readonly rookieScale?: boolean;
  readonly option?: boolean;
  readonly birdRights?: boolean;
  readonly positions?: readonly Position[];
  readonly displayName?: string;
}

export interface TestTeamInput {
  readonly teamId: string;
  readonly displayName?: string;
  readonly wins?: number;
  readonly losses?: number;
  readonly draftAssets?: readonly unknown[];
}

export interface TestSnapshotInput {
  readonly seasonYear?: number;
  readonly teams: readonly TestTeamInput[];
  readonly players: readonly TestPlayerInput[];
  readonly frozenPickAssetIds?: readonly string[];
}

export function makeTradeSnapshot(input: TestSnapshotInput): TradeLeagueSnapshot {
  const seasonYear = input.seasonYear ?? 2026;
  const teams = input.teams.map((team) => {
    const wins = team.wins ?? 41;
    return {
      teamId: team.teamId,
      displayName: team.displayName ?? team.teamId,
      wins,
      losses: team.losses ?? 82 - wins,
      draftAssets: team.draftAssets ?? [],
    };
  });
  const players = input.players.map((player) => ({
    playerId: player.id,
    displayName: player.displayName ?? player.id,
    teamId: player.teamId,
    age: player.age ?? 27,
    overall: player.overall,
    positions: player.positions ?? ['SF'],
    contract: {
      salaryDollars: player.salaryDollars,
      yearsRemaining: player.yearsRemaining ?? 2,
      rookieScale: player.rookieScale ?? false,
      option: player.option ?? false,
      birdRights: player.birdRights ?? false,
    },
  }));
  return tradeLeagueSnapshotSchema.parse({
    schemaVersion: 1,
    seasonYear,
    ...(input.frozenPickAssetIds === undefined
      ? {}
      : { frozenPickAssetIds: [...input.frozenPickAssetIds] }),
    teams,
    players,
  });
}

export function makePickAsset(input: {
  assetId: string;
  originalTeamId: string;
  year: number;
  round?: 1 | 2;
  protection?: 'unprotected' | 'top-3' | 'lottery';
}): {
  assetId: string;
  kind: 'pick';
  originalTeamId: string;
  round: 1 | 2;
  year: number;
  protection: 'unprotected' | 'top-3' | 'lottery';
} {
  return {
    assetId: input.assetId,
    kind: 'pick',
    originalTeamId: input.originalTeamId,
    round: input.round ?? 1,
    year: input.year,
    protection: input.protection ?? 'unprotected',
  };
}

export function makeSwapAsset(input: {
  assetId: string;
  counterpartyTeamId: string;
  year: number;
  round?: 1 | 2;
  protection?: 'unprotected' | 'top-3' | 'lottery';
}): {
  assetId: string;
  kind: 'swap';
  counterpartyTeamId: string;
  round: 1 | 2;
  year: number;
  protection: 'unprotected' | 'top-3' | 'lottery';
} {
  return {
    assetId: input.assetId,
    kind: 'swap',
    counterpartyTeamId: input.counterpartyTeamId,
    round: input.round ?? 1,
    year: input.year,
    protection: input.protection ?? 'unprotected',
  };
}

export function makeTradeIndex(args: {
  snapshot: TradeLeagueSnapshot;
  personalities: Readonly<Record<string, TradeGmPersonality>>;
  seed?: string;
}): TradeLeagueIndex {
  const seed: Seed = seedSchema.parse(seedFromString(args.seed ?? 'trade-test-seed'));
  const assignments = Object.entries(args.personalities).map(([teamId, personality]) =>
    tradeGmAssignmentSchema.parse({ teamId, personality }),
  );
  return createTradeLeagueIndex(args.snapshot, assignments, seed);
}

export function playerById(snapshot: TradeLeagueSnapshot, playerId: string): TradePlayer {
  const found = snapshot.players.find((player) => player.playerId === playerId);
  if (found === undefined) throw new Error(`missing test player ${playerId}`);
  return found;
}

export function makeProposal(input: {
  firstTeamId: string;
  firstPlayerIds?: readonly string[];
  firstAssetIds?: readonly string[];
  secondTeamId: string;
  secondPlayerIds?: readonly string[];
  secondAssetIds?: readonly string[];
}): TradeProposal {
  return tradeProposalSchema.parse({
    sides: [
      {
        teamId: input.firstTeamId,
        playerIds: [...(input.firstPlayerIds ?? [])],
        assetIds: [...(input.firstAssetIds ?? [])],
      },
      {
        teamId: input.secondTeamId,
        playerIds: [...(input.secondPlayerIds ?? [])],
        assetIds: [...(input.secondAssetIds ?? [])],
      },
    ],
  });
}

export const ALL_PERSONALITIES: readonly TradeGmPersonality[] = [
  'tank-commander',
  'win-now-desperate',
  'analytics-lab',
  'chaos-gm',
  'balanced',
];

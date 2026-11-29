import { describe, expect, it } from 'bun:test';
import {
  REQUIRED_RATING_KEYS,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedSchema,
  type HoopLegacyPlayerTotals,
  type Position,
  type SimulationPlayer,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { buildSimulationPlayer, seedFromString } from '@hoop-rush/test-fixtures';
import { HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE } from './offseason.ts';
import {
  applyHoopLegacyTrade,
  applyHoopLegacyWaiver,
  hoopLegacyPersonId,
  hoopLegacyRosterIsLegal,
  type HoopLegacyRosterPlayer,
  type HoopLegacyRosterTeam,
} from './roster-moves.ts';

const seed = seedSchema.parse(seedFromString('hoop-legacy-roster-moves'));
const seasonKey = '2025-26' as const;
const priorSeasonKey = seasonKeySchema.parse('2024-25');

function ratingsAt(value: number): SimulationRatings {
  return Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, value])) as SimulationRatings;
}

function stats(): HoopLegacyPlayerTotals {
  return {
    gamesPlayed: 60,
    gamesStarted: 40,
    seconds: 60 * 24 * 60,
    points: 720,
    rebounds: 300,
    offRebounds: 60,
    defRebounds: 240,
    assists: 180,
    steals: 60,
    blocks: 30,
    turnovers: 90,
    fouls: 120,
    fgm: 270,
    fga: 600,
    tpm: 60,
    tpa: 180,
    ftm: 120,
    fta: 150,
  };
}

function rosterPlayer(input: {
  readonly playerId: string;
  readonly franchiseId: string;
  readonly position: Position;
  readonly overall?: number;
}): HoopLegacyRosterPlayer {
  const playerId = playerIdSchema.parse(input.playerId);
  const overall = input.overall ?? 72;
  const player: SimulationPlayer = buildSimulationPlayer({
    playerId,
    playerVersionId: playerVersionId(playerId, input.franchiseId, '2020s', seasonKey),
    displayName: `Player ${input.playerId}`,
    positions: [input.position],
    overall,
    ratings: ratingsAt(overall),
  });
  return {
    player,
    personId: hoopLegacyPersonId(seed, playerId),
    age: 25,
    contract: { yearsRemaining: 2, annualSalary: 2_000_000 },
    seasonStats: stats(),
    role: { assignment: 'rotation', minutesPerGame: 24 },
    potentialOverall: overall + 5,
    editions: [
      {
        seasonKey: priorSeasonKey,
        franchiseId: input.franchiseId,
        playerId,
        personId: hoopLegacyPersonId(seed, playerId),
        playerVersionId: playerVersionId(playerId, input.franchiseId, '2020s', '2024-25'),
        age: 24,
        overall,
        ratings: ratingsAt(overall),
        regularSeason: stats(),
      },
    ],
  };
}

function legalTeam(franchiseId: string, extra: readonly Position[] = []): HoopLegacyRosterTeam {
  const positions: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C', ...extra];
  return {
    franchiseId,
    roster: positions.map((position, index) =>
      rosterPlayer({
        playerId: `p-${franchiseId}-${String(index)}`,
        franchiseId,
        position,
        overall: 70 + index,
      }),
    ),
  };
}

describe('hoop legacy roster moves', () => {
  it('recognizes a legal five-position roster and rejects a one-position roster', () => {
    const legal = legalTeam('team-a');
    expect(hoopLegacyRosterIsLegal(legal.roster.map((player) => player.player))).toBe(true);
    const guards = {
      franchiseId: 'team-b',
      roster: (['PG', 'PG', 'PG', 'PG', 'PG'] as const).map((position, index) =>
        rosterPlayer({
          playerId: `p-guards-${String(index)}`,
          franchiseId: 'team-b',
          position,
        }),
      ),
    };
    expect(hoopLegacyRosterIsLegal(guards.roster.map((player) => player.player))).toBe(false);
  });

  it('trades players between teams without mutating the input state', () => {
    const teams = [legalTeam('team-a'), legalTeam('team-b')];
    const before = structuredClone(teams);
    const outcome = applyHoopLegacyTrade({
      teams,
      request: {
        firstFranchiseId: 'team-a',
        secondFranchiseId: 'team-b',
        firstPlayerIds: [playerIdSchema.parse('p-team-a-0')],
        secondPlayerIds: [playerIdSchema.parse('p-team-b-0')],
      },
    });

    const first = outcome.teams.find((team) => team.franchiseId === 'team-a');
    const second = outcome.teams.find((team) => team.franchiseId === 'team-b');
    expect(first?.roster.some((player) => player.player.playerId === 'p-team-b-0')).toBe(true);
    expect(second?.roster.some((player) => player.player.playerId === 'p-team-a-0')).toBe(true);
    expect(first?.roster).toHaveLength(5);
    expect(second?.roster).toHaveLength(5);
    expect(hoopLegacyRosterIsLegal(first?.roster.map((player) => player.player) ?? [])).toBe(true);
    expect(outcome.moves.map((move) => move.kind)).toEqual(['trade', 'trade']);
    expect(teams).toEqual(before);
  });

  it('rejects unknown, same-team, duplicate, and illegal trades', () => {
    const teams = [legalTeam('team-a'), legalTeam('team-b')];

    expect(() =>
      applyHoopLegacyTrade({
        teams,
        request: {
          firstFranchiseId: 'team-a',
          secondFranchiseId: 'team-b',
          firstPlayerIds: [playerIdSchema.parse('p-missing')],
          secondPlayerIds: [],
        },
      }),
    ).toThrow(expect.objectContaining({ code: 'unknown-player' }));

    expect(() =>
      applyHoopLegacyTrade({
        teams,
        request: {
          firstFranchiseId: 'team-a',
          secondFranchiseId: 'team-a',
          firstPlayerIds: [playerIdSchema.parse('p-team-a-0')],
          secondPlayerIds: [],
        },
      }),
    ).toThrow(expect.objectContaining({ code: 'same-franchise' }));

    expect(() =>
      applyHoopLegacyTrade({
        teams,
        request: {
          firstFranchiseId: 'team-a',
          secondFranchiseId: 'team-b',
          firstPlayerIds: [playerIdSchema.parse('p-team-a-0')],
          secondPlayerIds: [playerIdSchema.parse('p-team-a-0')],
        },
      }),
    ).toThrow(expect.objectContaining({ code: 'duplicate-player' }));

    expect(() =>
      applyHoopLegacyTrade({
        teams,
        request: {
          firstFranchiseId: 'team-a',
          secondFranchiseId: 'team-b',
          firstPlayerIds: [playerIdSchema.parse('p-team-a-4')],
          secondPlayerIds: [playerIdSchema.parse('p-team-b-0')],
        },
      }),
    ).toThrow(expect.objectContaining({ code: 'illegal-roster' }));
  });

  it('waives a bench player and returns them as the move consequence', () => {
    const teams = [legalTeam('team-a', ['PG']), legalTeam('team-b')];
    const before = structuredClone(teams);
    const outcome = applyHoopLegacyWaiver({
      teams,
      request: {
        franchiseId: 'team-a',
        playerId: playerIdSchema.parse('p-team-a-5'),
      },
    });

    const team = outcome.teams.find((candidate) => candidate.franchiseId === 'team-a');
    expect(team?.roster).toHaveLength(5);
    expect(team?.roster.some((player) => player.player.playerId === 'p-team-a-5')).toBe(false);
    expect(outcome.waived.player.playerId).toBe(playerIdSchema.parse('p-team-a-5'));
    expect(outcome.move.kind).toBe('waiver');
    expect(outcome.move.fromFranchiseId).toBe('team-a');
    expect(outcome.move.toFranchiseId).toBeNull();
    expect(teams).toEqual(before);
  });

  it('rejects waivers that leave too few players or break the five-position lineup', () => {
    const five = [legalTeam('team-a'), legalTeam('team-b')];
    expect(() =>
      applyHoopLegacyWaiver({
        teams: five,
        request: {
          franchiseId: 'team-a',
          playerId: playerIdSchema.parse('p-team-a-0'),
        },
      }),
    ).toThrow(expect.objectContaining({ code: 'roster-size' }));

    const six = [legalTeam('team-a', ['PG']), legalTeam('team-b')];
    expect(() =>
      applyHoopLegacyWaiver({
        teams: six,
        request: {
          franchiseId: 'team-a',
          playerId: playerIdSchema.parse('p-team-a-4'),
        },
      }),
    ).toThrow(expect.objectContaining({ code: 'illegal-roster' }));

    expect(() =>
      applyHoopLegacyWaiver({
        teams: six,
        request: {
          franchiseId: 'team-a',
          playerId: playerIdSchema.parse('p-missing'),
        },
      }),
    ).toThrow(expect.objectContaining({ code: 'unknown-player' }));
  });

  it('keeps the fifteen-man target exported for offseason callers', () => {
    expect(HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE).toBe(15);
  });
});

import { describe, expect, it } from 'bun:test';
import { LINEUP_STRUCTURE, playerIdSchema, type SimulationPlayer } from '@hoop-rush/data-contracts';
import { buildSimulationPlayer } from '@hoop-rush/test-fixtures';
import { canPlay } from '../../domain/positions.ts';
import { FullCourtSetupError } from '../full-court/rotation.ts';
import { HOOP_LEGACY_MAX_GAME_DAY_ROSTER, resolveHoopLegacyGameDayRoster } from './roster.ts';

function legacyPlayer(
  index: number,
  positions: SimulationPlayer['positions'],
  overall: number,
): SimulationPlayer {
  return buildSimulationPlayer({
    playerId: playerIdSchema.parse(`legacy-${String(index).padStart(2, '0')}`),
    displayName: `Legacy ${String(index)}`,
    positions,
    overall,
  });
}

const PERIMETER_POSITIONS: SimulationPlayer['positions'][] = [['PG'], ['SG'], ['SF'], ['PF']];

function balancedRoster(size: number): SimulationPlayer[] {
  return Array.from({ length: size }, (_, index) =>
    legacyPlayer(
      index,
      PERIMETER_POSITIONS[index % PERIMETER_POSITIONS.length] ?? ['SG'],
      90 - index,
    ),
  );
}

function idOf(roster: readonly SimulationPlayer[], index: number): string {
  const player = roster[index];
  if (player === undefined) throw new Error(`fixture is missing roster index ${String(index)}`);
  return player.playerId;
}

describe('hoop legacy game-day roster', () => {
  it('cuts a modern roster to twelve and preserves source order and ids', () => {
    const roster = balancedRoster(18);
    const availability = roster.map((player) => ({
      playerId: player.playerId,
      available: true,
      energy: 0.5,
    }));
    const gameDay = resolveHoopLegacyGameDayRoster({
      teamId: 'home',
      roster,
      availability,
    });

    expect(gameDay.teamId).toBe('home');
    expect(gameDay.players).toHaveLength(HOOP_LEGACY_MAX_GAME_DAY_ROSTER);
    expect(gameDay.availability).toHaveLength(HOOP_LEGACY_MAX_GAME_DAY_ROSTER);
    expect(gameDay.availability.every((entry) => entry.energy === 0.5)).toBe(true);
    expect(gameDay.inactivePlayerIds).toHaveLength(6);

    const dressed = new Set(gameDay.players.map((player) => player.playerId));
    expect(gameDay.players.map((player) => player.playerId)).toEqual(
      roster.filter((player) => dressed.has(player.playerId)).map((player) => player.playerId),
    );
  });

  it('keeps center and slot depth when the perimeter holds the best players', () => {
    const roster: SimulationPlayer[] = [];
    for (let index = 0; index < 11; index += 1) {
      roster.push(
        legacyPlayer(index, PERIMETER_POSITIONS[index % PERIMETER_POSITIONS.length] ?? ['SG'], 90),
      );
    }
    for (let index = 11; index < 16; index += 1) {
      roster.push(legacyPlayer(index, ['C'], 50));
    }

    const gameDay = resolveHoopLegacyGameDayRoster({ teamId: 'depth', roster });
    const centers = gameDay.players.filter((player) => player.positions.includes('C'));
    expect(gameDay.players).toHaveLength(HOOP_LEGACY_MAX_GAME_DAY_ROSTER);
    expect(centers.length).toBeGreaterThanOrEqual(2);
    for (const requirement of LINEUP_STRUCTURE) {
      expect(gameDay.players.some((player) => canPlay(player.positions, requirement))).toBe(true);
    }
  });

  it('admits an explicit game-day lineup in roster order', () => {
    const roster = balancedRoster(16);
    const active = [1, 3, 4, 6, 8, 9, 11, 14].map((index) => idOf(roster, index));
    const gameDay = resolveHoopLegacyGameDayRoster({
      teamId: 'home',
      roster,
      activePlayerIds: active,
    });

    const selected = new Set(active);
    expect(gameDay.players.map((player) => player.playerId)).toEqual(
      roster.filter((player) => selected.has(player.playerId)).map((player) => player.playerId),
    );
    expect(gameDay.inactivePlayerIds).toHaveLength(8);
  });

  it('rejects illegal explicit lists and unavailable players', () => {
    const roster = balancedRoster(16);
    const ids = roster.map((player) => player.playerId);
    const base = { teamId: 'home', roster } as const;

    expect(() =>
      resolveHoopLegacyGameDayRoster({ ...base, activePlayerIds: ids.slice(0, 4) }),
    ).toThrow(FullCourtSetupError);
    expect(() =>
      resolveHoopLegacyGameDayRoster({ ...base, activePlayerIds: ids.slice(0, 13) }),
    ).toThrow(FullCourtSetupError);
    expect(() =>
      resolveHoopLegacyGameDayRoster({
        ...base,
        activePlayerIds: [
          idOf(roster, 0),
          idOf(roster, 0),
          idOf(roster, 1),
          idOf(roster, 2),
          idOf(roster, 3),
        ],
      }),
    ).toThrow(FullCourtSetupError);
    expect(() =>
      resolveHoopLegacyGameDayRoster({
        ...base,
        activePlayerIds: [...ids.slice(0, 4), 'legacy-missing'],
      }),
    ).toThrow(FullCourtSetupError);
    expect(() =>
      resolveHoopLegacyGameDayRoster({
        ...base,
        availability: [{ playerId: idOf(roster, 0), available: false }],
        activePlayerIds: ids.slice(0, 5),
      }),
    ).toThrow(FullCourtSetupError);
  });

  it('excludes unavailable players from the auto game-day group', () => {
    const roster = balancedRoster(16);
    const unavailable = idOf(roster, 0);
    const gameDay = resolveHoopLegacyGameDayRoster({
      teamId: 'home',
      roster,
      availability: [
        { playerId: unavailable, available: false },
        { playerId: idOf(roster, 1), available: true },
      ],
    });

    expect(gameDay.players.map((player) => player.playerId)).not.toContain(unavailable);
    expect(gameDay.inactivePlayerIds).toContain(unavailable);
    expect(gameDay.players).toHaveLength(HOOP_LEGACY_MAX_GAME_DAY_ROSTER);
  });
});

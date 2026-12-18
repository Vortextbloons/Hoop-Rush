import type {
  FixedFiveRoomMode,
  FixedFiveWorkerResultEntry,
  PlayerBoxScore,
} from '@hoop-rush/data-contracts';
import {
  aggregateRoomPlayerStats,
  type RoomPlayerStatLine,
} from '#lib/features/multiplayer/room-player-stats.js';

export type FixedFivePlayerStatLine = Omit<RoomPlayerStatLine, 'slotIndex'>;

export interface FixedFivePlayerStats {
  p1: FixedFivePlayerStatLine[];
  p2: FixedFivePlayerStatLine[];
}

function toFixedFiveLine(line: RoomPlayerStatLine): FixedFivePlayerStatLine {
  const { slotIndex, ...rest } = line;
  void slotIndex;
  return rest;
}

export function aggregateFixedFivePlayerStats(
  mode: FixedFiveRoomMode,
  entries: FixedFiveWorkerResultEntry[],
  p1TeamId = 'p1',
  p2TeamId = 'p2',
): FixedFivePlayerStats {
  const p1Games: PlayerBoxScore[][] = [];
  const p2Games: PlayerBoxScore[][] = [];
  for (const entry of entries) {
    const game = entry.game;
    if (mode === 'duel') {
      if (entry.tag !== 'duel') continue;
      if (game.home.teamId === p1TeamId) {
        p1Games.push(game.home.players);
        p2Games.push(game.away.players);
      } else if (game.home.teamId === p2TeamId) {
        p2Games.push(game.home.players);
        p1Games.push(game.away.players);
      }
      continue;
    }
    if (entry.tag === 'p1') {
      p1Games.push(game.home.players);
    } else if (entry.tag === 'p2') {
      p2Games.push(game.home.players);
    } else if (entry.tag === 'h2h') {
      p1Games.push(game.home.players);
      p2Games.push(game.away.players);
    }
  }
  return {
    p1: aggregateRoomPlayerStats(p1Games).map(toFixedFiveLine),
    p2: aggregateRoomPlayerStats(p2Games).map(toFixedFiveLine),
  };
}

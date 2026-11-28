import { GAMECAST_TICK_MS, gamecastBroadcastCursor } from '#lib/gamecast/gamecast-playback.js';

/** The multiplayer broadcast shares the one gamecast cadence. */
export const BROADCAST_TICK_MS = GAMECAST_TICK_MS;

export function broadcastCursor(elapsedMs: number, total: number, speed: 2 | 4): number {
  return gamecastBroadcastCursor(elapsedMs, total, speed);
}

import type { GameTapeEvent, GameTapeStatLine } from '@hoop-rush/data-contracts';
import type { GamecastRecordedGame } from './gamecast-types';

const LINE_LENGTH = 15;

export interface GamecastVisiblePeriod {
  period: number;
  homeScore: number;
  awayScore: number;
}
export interface GamecastVisibleState {
  homeScore: number;
  awayScore: number;
  homePlayerLines: GameTapeStatLine[];
  awayPlayerLines: GameTapeStatLine[];
  periods: GamecastVisiblePeriod[];
}

/**
 * Broadcast cadence shared by every gamecast: one 100ms tick reveals `speed`
 * percent of the tape, so 4x finishes in about two and a half seconds.
 */
export const GAMECAST_TICK_MS = 100;
export type GamecastSpeed = 1 | 2 | 4;

export function gamecastPlaybackStep(total: number, speed: GamecastSpeed): number {
  return Math.max(1, Math.ceil((total * speed) / 100));
}

/** Cursor for an elapsed clock, clamped to the tape's last frame. */
export function gamecastBroadcastCursor(
  elapsedMs: number,
  total: number,
  speed: GamecastSpeed,
): number {
  const step = gamecastPlaybackStep(total, speed);
  return Math.min(total, Math.floor(elapsedMs / GAMECAST_TICK_MS) * step);
}

function zeroLine(): GameTapeStatLine {
  return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
}

/** Clamp a playback cursor into `[0, length]`, treating NaN as the start. */
export function clampedCursorCount(length: number, count: number): number {
  return Number.isNaN(count) ? 0 : Math.max(0, Math.min(length, Math.trunc(count)));
}

/** Broadcast progress as a whole percentage in `[0, 100]`; NaN reads as 0. */
export function gamecastProgressPct(progress: number): number {
  return Math.round(Math.min(1, Math.max(0, Number.isNaN(progress) ? 0 : progress)) * 100);
}

/**
 * Items revealed at `progress`, where only `counted` items advance the reveal:
 * playback follows the counted items (trips, scoring plays) and stops just
 * before the first item that would pass the progress point.
 */
export function gamecastRevealedCount<T>(
  items: readonly T[],
  progress: number,
  counted: (item: T) => boolean,
): number {
  if (items.length === 0 || Number.isNaN(progress)) return 0;
  const clamped = Math.min(1, Math.max(0, progress));
  if (clamped >= 1) return items.length;
  let total = 0;
  for (const item of items) {
    if (counted(item)) total += 1;
  }
  if (total === 0) return items.length - 1;
  let running = 0;
  let count = 0;
  for (const item of items) {
    if (counted(item)) running += 1;
    if (running / total > clamped) break;
    count += 1;
  }
  return count;
}

export function gamecastVisibleEventCount(
  tape: readonly GameTapeEvent[],
  progress: number,
): number {
  return gamecastRevealedCount(tape, progress, (item) => item.kind === 'trip');
}

export function gamecastVisibleState(
  output: Pick<GamecastRecordedGame, 'tape'>,
  visibleCount: number,
): GamecastVisibleState {
  const events = output.tape;
  const count = clampedCursorCount(events.length, visibleCount);
  const homePlayerLines = Array.from({ length: 5 }, () => zeroLine());
  const awayPlayerLines = Array.from({ length: 5 }, () => zeroLine());
  const periods: GamecastVisiblePeriod[] = [];
  let homeScore = 0;
  let awayScore = 0;
  for (let index = 0; index < count; index += 1) {
    const event = events[index];
    if (event === undefined) continue;
    if (event.kind === 'period') {
      periods.push({
        period: event.period,
        homeScore: event.homeScore,
        awayScore: event.awayScore,
      });
      continue;
    }
    for (let side = 0; side < 2; side += 1) {
      const deltas = side === 0 ? event.homeDeltas : event.awayDeltas;
      const lines = side === 0 ? homePlayerLines : awayPlayerLines;
      for (let slot = 0; slot < 5; slot += 1) {
        const delta = deltas[slot];
        const line = lines[slot];
        if (delta === undefined || line === undefined) continue;
        for (let field = 0; field < LINE_LENGTH; field += 1) {
          line[field] = (line[field] ?? 0) + (delta[field] ?? 0);
        }
      }
    }
    homeScore += event.homeTeamDeltas[0];
    awayScore += event.awayTeamDeltas[0];
  }
  return { homeScore, awayScore, homePlayerLines, awayPlayerLines, periods };
}

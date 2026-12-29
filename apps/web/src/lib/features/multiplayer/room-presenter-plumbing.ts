import { isLiteMode } from '#lib/device-capabilities.js';
import { PlaybackCadence, presentationIntervalMs } from '#lib/playback-cadence.js';

export interface RoomPlaybackDriver {
  isDisposed(): boolean;
  hasBroadcast(): boolean;
  beginPlayback(): void;
  advancePlayback(advanceMs: number): void;
  progress(): number;
}

/**
 * Drives one room's replay playback. Both presenters run the same frame loop
 * and only differ in which session snapshot they read from.
 */
export class RoomPlaybackLoop {
  private rafId: number | null = null;
  private lastFrameMs: number | null = null;
  private cadence: PlaybackCadence | null = null;

  start(driver: RoomPlaybackDriver): void {
    if (driver.isDisposed()) return;
    if (!driver.hasBroadcast()) return;
    this.lastFrameMs = null;
    this.cadence = new PlaybackCadence(presentationIntervalMs(isLiteMode()));
    if (this.rafId !== null) return;
    driver.beginPlayback();
    driver.advancePlayback(0);
    const loop = () => {
      if (driver.isDisposed() || !driver.hasBroadcast()) {
        this.rafId = null;
        return;
      }
      const nowMs = Date.now();
      const lastFrameMs = this.lastFrameMs ?? nowMs;
      this.lastFrameMs = nowMs;
      const advanceMs = this.cadence?.add(nowMs - lastFrameMs) ?? null;
      if (advanceMs === null) {
        this.rafId = requestAnimationFrame(loop);
        return;
      }
      driver.advancePlayback(advanceMs);
      if (driver.progress() >= 1) {
        this.rafId = null;
        return;
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.rafId === null) return;
    cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.cadence = null;
  }

  get active(): boolean {
    return this.rafId !== null;
  }
}

interface RematchCommand {
  payload: { kind: string };
  actorParticipantId: string;
}

/** Whether the local player (or the rival) has already requested a rematch. */
export function rematchRequested(
  commands: readonly RematchCommand[],
  participantId: string | null,
  bySelf: boolean,
): boolean {
  return commands.some(
    (command) =>
      command.payload.kind === 'rematch-request' &&
      (command.actorParticipantId === participantId) === bySelf,
  );
}

export type GameVerificationStatus = 'pending' | 'verified' | 'mismatch';

/** Verification status for one game, pending until a client records a verdict. */
export function gameVerificationOf(
  entries: readonly { gameNumber: number; status: GameVerificationStatus }[],
  gameNumber: number | null | undefined,
): GameVerificationStatus {
  if (gameNumber === null || gameNumber === undefined) return 'pending';
  return entries.find((entry) => entry.gameNumber === gameNumber)?.status ?? 'pending';
}

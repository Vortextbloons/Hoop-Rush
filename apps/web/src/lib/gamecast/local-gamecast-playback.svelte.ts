import {
  GamecastPlaybackLifecycle,
  type GamecastPlaybackSpeed,
} from './gamecast-playback-lifecycle.svelte.js';

export interface LocalGamecastPlaybackOptions {
  /** Extra gate for tick advances; defaults to always allowed. */
  readonly enabled?: () => boolean;
}

/**
 * Independent, local-only playback for a recorded gamecast tape.
 *
 * The room's own timeline (session progress, phase changes, the opponent's
 * screen) is never touched: this cursor only decides how much of the tape
 * this player has revealed. Pause, skip, speed, and replay are purely
 * presentational, so either player can watch at their own pace — or rewatch
 * after the fact — without confirming anything to the room.
 *
 * Call `sync(key, total)` whenever the tape under review changes identity
 * (a new game) or size (the local simulation landed); a new key rewinds and
 * autoplays, while the same key keeps the current cursor.
 */
export class LocalGamecastPlayback {
  private cursorState = $state(0);
  private total = 0;
  private key: string | null = null;
  private readonly lifecycle: GamecastPlaybackLifecycle;

  constructor(options: LocalGamecastPlaybackOptions = {}) {
    this.lifecycle = new GamecastPlaybackLifecycle(
      () => ({
        total: this.total,
        maxCursor: this.total,
        cursor: this.cursorState,
        seek: (next) => {
          this.cursorState = next;
        },
      }),
      options.enabled ?? (() => true),
    );
  }

  /** Items revealed so far — the count every tape fold derives from. */
  get cursor(): number {
    return this.cursorState;
  }

  get paused(): boolean {
    return this.lifecycle.paused;
  }

  get speed(): GamecastPlaybackSpeed {
    return this.lifecycle.speed;
  }

  /** True once a non-empty tape has played (or been skipped) to its end. */
  get finished(): boolean {
    return this.total > 0 && this.lifecycle.finished;
  }

  /** Reveal fraction in `[0, 1]`; an empty tape reads as `0`, not complete. */
  get progress(): number {
    return this.total <= 0 ? 0 : this.lifecycle.progress;
  }

  /**
   * Point the player at a tape. A new `key` rewinds to the first frame and
   * resumes; the same key preserves the cursor (clamped if the tape shrank).
   */
  sync(key: string | null, total: number): void {
    const nextTotal = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
    if (key !== this.key) {
      this.key = key;
      this.total = nextTotal;
      this.lifecycle.seek(0);
      this.lifecycle.resume();
      return;
    }
    this.total = nextTotal;
    if (this.cursorState > nextTotal) this.lifecycle.seek(nextTotal);
  }

  /** Start the tick timer; returns the stop function for cleanup. */
  start(): () => void {
    return this.lifecycle.start();
  }

  stop(): void {
    this.lifecycle.stop();
  }

  /** Advance one tick (also what the timer calls); local-only. */
  advance(): void {
    this.lifecycle.advance();
  }

  toggle(): void {
    this.lifecycle.toggle();
  }

  pause(): void {
    this.lifecycle.pause();
  }

  resume(): void {
    this.lifecycle.resume();
  }

  setSpeed(speed: GamecastPlaybackSpeed): void {
    this.lifecycle.setSpeed(speed);
  }

  /** Jump to a revealed-count cursor, clamped to the tape. */
  seek(cursor: number): void {
    this.lifecycle.seek(cursor);
  }

  /** Forward-only timeline scrub, matching the shared broadcast cadence. */
  scrub(cursor: number): void {
    this.lifecycle.scrub(cursor);
  }

  /** Jump this screen to the final frame; the room timeline is unaffected. */
  skip(): void {
    this.lifecycle.skip();
  }

  /** Rewatch from the first frame, locally. */
  replay(): void {
    this.lifecycle.replay();
  }
}

export type { GamecastPlaybackSpeed };

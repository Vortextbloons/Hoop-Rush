import { GAMECAST_TICK_MS, gamecastPlaybackStep } from './gamecast-playback.js';

/** Playback speeds offered by the broadcast controls. Defaults to `4`. */
export type GamecastPlaybackSpeed = 1 | 2 | 4;

const PLAYBACK_SPEEDS: readonly GamecastPlaybackSpeed[] = [1, 2, 4];

interface GamecastPlaybackSource {
  /** Steps used to derive each tick; usually the tape length. */
  readonly total: number;
  /** Highest reachable cursor; `total` for append-only tapes, the last frame otherwise. */
  readonly maxCursor: number;
  readonly cursor: number;
  seek(cursor: number): void;
}

export interface GamecastPlaybackLifecycleOptions {
  /**
   * Interval between ticks. A function is re-read whenever the timer is
   * (re)scheduled, so a caller can change cadence with `restart()`.
   * Defaults to `GAMECAST_TICK_MS`.
   */
  readonly tickMs?: number | (() => number);
  /**
   * Cursor steps revealed per tick. Defaults to the shared broadcast step
   * (`gamecastPlaybackStep(total, speed)`); pass `1` for event-at-a-time tapes.
   */
  readonly stepSize?: number | ((total: number) => number);
  /** Whether playback starts paused. Defaults to `false` (playing). */
  readonly initialPaused?: boolean;
  /** Called after `advance()` moves the cursor; not called by seek/scrub/skip/replay. */
  readonly onAdvance?: () => void;
}

export class GamecastPlaybackLifecycle {
  paused = $state(false);
  speed = $state<GamecastPlaybackSpeed>(4);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly source: () => GamecastPlaybackSource,
    private readonly canAdvance: () => boolean = () => true,
    private readonly options: GamecastPlaybackLifecycleOptions = {},
  ) {
    this.paused = options.initialPaused ?? false;
  }

  get finished(): boolean {
    const { cursor, maxCursor } = this.source();
    return cursor >= maxCursor;
  }

  get progress(): number {
    const { cursor, maxCursor } = this.source();
    return maxCursor <= 0 ? 1 : Math.min(1, cursor / maxCursor);
  }

  start(): () => void {
    if (this.timer === null) {
      this.timer = setInterval(() => {
        this.advance();
      }, this.resolveTickMs());
    }
    return () => {
      this.stop();
    };
  }

  /** Clears the tick timer if one is running; `paused` is left unchanged. */
  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Reschedules a running timer at the current `tickMs`; a no-op when stopped. */
  restart(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      this.advance();
    }, this.resolveTickMs());
  }

  advance(): void {
    const source = this.source();
    if (this.paused || source.cursor >= source.maxCursor || !this.canAdvance()) return;
    const step = this.resolveStep(source.total);
    source.seek(Math.min(source.maxCursor, source.cursor + step));
    this.options.onAdvance?.();
  }

  toggle(): void {
    this.paused = !this.paused;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  /** Sets the reveal speed (1×, 2×, or 4×). Unknown values are ignored. */
  setSpeed(speed: GamecastPlaybackSpeed): void {
    if (PLAYBACK_SPEEDS.includes(speed)) this.speed = speed;
  }

  /** Timeline scrubbing is forward-only, matching the live broadcast. */
  scrub(cursor: number): void {
    const source = this.source();
    if (cursor <= source.cursor) return;
    this.paused = true;
    source.seek(Math.min(source.maxCursor, cursor));
  }

  seek(cursor: number): void {
    const source = this.source();
    source.seek(Math.max(0, Math.min(source.maxCursor, cursor)));
  }

  skip(): void {
    const source = this.source();
    source.seek(source.maxCursor);
  }

  replay(): void {
    this.source().seek(0);
    this.paused = false;
  }

  private resolveTickMs(): number {
    const tickMs = this.options.tickMs;
    const resolved = typeof tickMs === 'function' ? tickMs() : tickMs;
    return resolved !== undefined && Number.isFinite(resolved) && resolved > 0
      ? resolved
      : GAMECAST_TICK_MS;
  }

  private resolveStep(total: number): number {
    const stepSize = this.options.stepSize;
    if (stepSize === undefined) return gamecastPlaybackStep(total, this.speed);
    const resolved = typeof stepSize === 'function' ? stepSize(total) : stepSize;
    return Number.isFinite(resolved) ? Math.max(1, Math.trunc(resolved)) : 1;
  }
}

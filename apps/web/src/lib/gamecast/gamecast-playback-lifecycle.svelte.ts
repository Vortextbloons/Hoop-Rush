import { GAMECAST_TICK_MS, gamecastPlaybackStep } from './gamecast-playback.js';

interface GamecastPlaybackSource {
  /** Steps used to derive each tick; usually the tape length. */
  readonly total: number;
  /** Highest reachable cursor; `total` for append-only tapes, the last frame otherwise. */
  readonly maxCursor: number;
  readonly cursor: number;
  seek(cursor: number): void;
}

export class GamecastPlaybackLifecycle {
  paused = $state(false);
  readonly speed = 4;

  constructor(
    private readonly source: () => GamecastPlaybackSource,
    private readonly canAdvance: () => boolean = () => true,
  ) {}

  get finished(): boolean {
    const { cursor, maxCursor } = this.source();
    return cursor >= maxCursor;
  }

  get progress(): number {
    const { cursor, maxCursor } = this.source();
    return maxCursor <= 0 ? 1 : Math.min(1, cursor / maxCursor);
  }

  start(): () => void {
    const timer = setInterval(() => {
      this.advance();
    }, GAMECAST_TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }

  advance(): void {
    const source = this.source();
    if (this.paused || source.cursor >= source.maxCursor || !this.canAdvance()) return;
    const step = gamecastPlaybackStep(source.total, this.speed);
    source.seek(Math.min(source.maxCursor, source.cursor + step));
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
}

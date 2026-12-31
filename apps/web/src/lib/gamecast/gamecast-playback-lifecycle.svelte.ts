import { GAMECAST_TICK_MS, gamecastPlaybackStep } from './gamecast-playback.js';

export type GamecastPlaybackSpeed = 1 | 2 | 4;

const PLAYBACK_SPEEDS: readonly GamecastPlaybackSpeed[] = [1, 2, 4];
const SPEED_STORAGE_KEY = 'hoop-rush.gamecast.speed';

/** Last chosen playback speed on this device; 4× when unset or unavailable. */
function loadStoredSpeed(): GamecastPlaybackSpeed {
  try {
    if (typeof localStorage === 'undefined') return 4;
    const raw = Number(localStorage.getItem(SPEED_STORAGE_KEY));
    return PLAYBACK_SPEEDS.includes(raw as GamecastPlaybackSpeed) ? (raw as GamecastPlaybackSpeed) : 4;
  } catch {
    return 4;
  }
}

function storeSpeed(speed: GamecastPlaybackSpeed): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SPEED_STORAGE_KEY, String(speed));
  } catch {
    // Preference persistence is best-effort.
  }
}

interface GamecastPlaybackSource {
  readonly total: number;
  readonly maxCursor: number;
  readonly cursor: number;
  seek(cursor: number): void;
}

export interface GamecastPlaybackLifecycleOptions {
  readonly tickMs?: number | (() => number);
  readonly stepSize?: number | ((total: number) => number);
  readonly initialPaused?: boolean;
  /** Starting speed; defaults to the last speed chosen on this device (4× if none). */
  readonly initialSpeed?: GamecastPlaybackSpeed;
  readonly onAdvance?: () => void;
}

export class GamecastPlaybackLifecycle {
  paused = $state(false);
  speed = $state<GamecastPlaybackSpeed>(loadStoredSpeed());
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly source: () => GamecastPlaybackSource,
    private readonly canAdvance: () => boolean = () => true,
    private readonly options: GamecastPlaybackLifecycleOptions = {},
  ) {
    this.paused = options.initialPaused ?? false;
    if (options.initialSpeed !== undefined && PLAYBACK_SPEEDS.includes(options.initialSpeed)) this.speed = options.initialSpeed;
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

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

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

  setSpeed(speed: GamecastPlaybackSpeed): void {
    if (!PLAYBACK_SPEEDS.includes(speed)) return;
    this.speed = speed;
    storeSpeed(speed);
  }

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
    return resolved !== undefined && Number.isFinite(resolved) && resolved > 0 ? resolved : GAMECAST_TICK_MS;
  }

  private resolveStep(total: number): number {
    const stepSize = this.options.stepSize;
    if (stepSize === undefined) return gamecastPlaybackStep(total, this.speed);
    const resolved = typeof stepSize === 'function' ? stepSize(total) : stepSize;
    return Number.isFinite(resolved) ? Math.max(1, Math.trunc(resolved)) : 1;
  }
}

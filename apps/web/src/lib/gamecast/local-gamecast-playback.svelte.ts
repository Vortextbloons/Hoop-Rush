import {
  GamecastPlaybackLifecycle,
  type GamecastPlaybackSpeed,
} from './gamecast-playback-lifecycle.svelte.js';

export interface LocalGamecastPlaybackOptions {
  readonly enabled?: () => boolean;
}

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

  get cursor(): number {
    return this.cursorState;
  }

  get paused(): boolean {
    return this.lifecycle.paused;
  }

  get speed(): GamecastPlaybackSpeed {
    return this.lifecycle.speed;
  }

  get finished(): boolean {
    return this.total > 0 && this.lifecycle.finished;
  }

  get progress(): number {
    return this.total <= 0 ? 0 : this.lifecycle.progress;
  }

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

  start(): () => void {
    return this.lifecycle.start();
  }

  stop(): void {
    this.lifecycle.stop();
  }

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

  seek(cursor: number): void {
    this.lifecycle.seek(cursor);
  }

  scrub(cursor: number): void {
    this.lifecycle.scrub(cursor);
  }

  skip(): void {
    this.lifecycle.skip();
  }

  replay(): void {
    this.lifecycle.replay();
  }
}

export type { GamecastPlaybackSpeed };

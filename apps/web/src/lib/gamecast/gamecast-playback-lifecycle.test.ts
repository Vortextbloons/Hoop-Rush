import { expect, spyOn, test } from 'bun:test';
import { GamecastPlaybackLifecycle } from './gamecast-playback-lifecycle.svelte';

interface CapturedTimer {
  callback: () => void;
  ms: number | undefined;
  id: number;
}

function captureTimers() {
  const timers: CapturedTimer[] = [];
  const cleared: number[] = [];
  let nextId = 1;
  const intervalSpy = spyOn(globalThis, 'setInterval').mockImplementation(((
    callback: () => void,
    ms?: number,
  ) => {
    const id = nextId;
    nextId += 1;
    timers.push({ callback, ms, id });
    return id;
  }) as unknown as typeof setInterval);
  const clearSpy = spyOn(globalThis, 'clearInterval').mockImplementation(((id: number) => {
    cleared.push(id);
  }) as unknown as typeof clearInterval);
  return {
    timers,
    cleared,
    restore: () => {
      intervalSpy.mockRestore();
      clearSpy.mockRestore();
    },
  };
}

function harness(total: number, maxCursor: number, startCursor = 0) {
  let cursor = startCursor;
  const playback = new GamecastPlaybackLifecycle(() => ({
    total,
    maxCursor,
    cursor,
    seek: (next) => {
      cursor = next;
    },
  }));
  return { playback, cursor: () => cursor };
}

test('advances at the shared cadence and clamps at the final step', () => {
  const { playback, cursor } = harness(300, 299);
  playback.advance();
  expect(cursor()).toBe(12);
  expect(playback.progress).toBeCloseTo(12 / 299);

  for (let tick = 0; tick < 40; tick += 1) playback.advance();
  expect(cursor()).toBe(299);
  expect(playback.finished).toBe(true);
  expect(playback.progress).toBe(1);
});

test('pauses, scrubs forward only, skips, and replays from the recap', () => {
  const { playback, cursor } = harness(200, 199);
  playback.toggle();
  playback.advance();
  expect(cursor()).toBe(0);

  playback.toggle();
  playback.scrub(40);
  expect(cursor()).toBe(40);
  expect(playback.paused).toBe(true);

  playback.scrub(10);
  expect(cursor()).toBe(40);

  playback.skip();
  expect(cursor()).toBe(199);
  expect(playback.finished).toBe(true);

  playback.replay();
  expect(cursor()).toBe(0);
  expect(playback.paused).toBe(false);
  expect(playback.finished).toBe(false);
});

test('keeps an externally persisted cursor and honours the advance gate', () => {
  let cursor = 25;
  let blocked = true;
  const gated = new GamecastPlaybackLifecycle(
    () => ({
      total: 100,
      maxCursor: 100,
      cursor,
      seek: (next) => {
        cursor = next;
      },
    }),
    () => !blocked,
  );
  expect(gated.progress).toBe(0.25);
  gated.advance();
  expect(cursor).toBe(25);

  blocked = false;
  gated.advance();
  expect(cursor).toBe(29);
});

test('honours a custom step size, initial pause, and the advance hook', () => {
  let cursor = 0;
  let advances = 0;
  const playback = new GamecastPlaybackLifecycle(
    () => ({
      total: 100,
      maxCursor: 100,
      cursor,
      seek: (next) => {
        cursor = next;
      },
    }),
    undefined,
    {
      stepSize: 3,
      initialPaused: true,
      onAdvance: () => {
        advances += 1;
      },
    },
  );
  expect(playback.paused).toBe(true);
  playback.advance();
  expect(cursor).toBe(0);
  expect(advances).toBe(0);

  playback.resume();
  playback.advance();
  expect(cursor).toBe(3);
  expect(advances).toBe(1);

  playback.seek(50);
  playback.scrub(60);
  playback.skip();
  playback.replay();
  expect(advances).toBe(1);
});

test('schedules at tickMs, reschedules on restart, and stops and starts cleanly', () => {
  const captured = captureTimers();
  try {
    let cursor = 0;
    let tickMs = 250;
    const playback = new GamecastPlaybackLifecycle(
      () => ({
        total: 100,
        maxCursor: 100,
        cursor,
        seek: (next) => {
          cursor = next;
        },
      }),
      undefined,
      { tickMs: () => tickMs, stepSize: 1 },
    );
    const dispose = playback.start();
    playback.start();
    expect(captured.timers).toHaveLength(1);
    expect(captured.timers[0]?.ms).toBe(250);

    captured.timers[0]?.callback();
    expect(cursor).toBe(1);

    tickMs = 40;
    playback.restart();
    expect(captured.cleared).toContain(1);
    expect(captured.timers).toHaveLength(2);
    expect(captured.timers[1]?.ms).toBe(40);

    playback.stop();
    expect(captured.cleared).toContain(2);

    playback.start();
    expect(captured.timers).toHaveLength(3);
    dispose();
    expect(captured.cleared).toContain(3);
  } finally {
    captured.restore();
  }
});

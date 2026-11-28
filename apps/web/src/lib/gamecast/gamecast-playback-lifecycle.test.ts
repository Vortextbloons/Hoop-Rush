import { expect, test } from 'bun:test';
import { GamecastPlaybackLifecycle } from './gamecast-playback-lifecycle.svelte';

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

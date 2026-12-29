import { expect, test } from 'bun:test';
import { LocalGamecastPlayback } from './local-gamecast-playback.svelte.js';

test('syncing a new tape rewinds and autoplays; the same tape keeps the cursor', () => {
  const playback = new LocalGamecastPlayback();
  playback.sync('game-1', 200);
  playback.advance();
  expect(playback.cursor).toBe(8);
  expect(playback.progress).toBeCloseTo(8 / 200);

  // Re-syncing the same tape (e.g. a fresh snapshot) must not restart it.
  playback.sync('game-1', 200);
  expect(playback.cursor).toBe(8);

  // Pausing, then a new game arrives: the new tape rewinds and plays.
  playback.pause();
  playback.sync('game-2', 100);
  expect(playback.cursor).toBe(0);
  expect(playback.paused).toBe(false);
  playback.advance();
  expect(playback.cursor).toBe(4);
});

test('pause, skip, and replay are local-only and finish exactly at the end', () => {
  const playback = new LocalGamecastPlayback();
  playback.sync('game-1', 100);

  playback.pause();
  playback.advance();
  expect(playback.cursor).toBe(0);
  expect(playback.finished).toBe(false);

  playback.toggle();
  playback.skip();
  expect(playback.cursor).toBe(100);
  expect(playback.finished).toBe(true);
  expect(playback.progress).toBe(1);

  // Rewatching rewinds this screen only and re-arms the finish.
  playback.replay();
  expect(playback.cursor).toBe(0);
  expect(playback.finished).toBe(false);
  expect(playback.paused).toBe(false);
});

test('an empty tape never reads as finished and a shrunk tape clamps the cursor', () => {
  const playback = new LocalGamecastPlayback();
  playback.sync('game-1', 0);
  expect(playback.finished).toBe(false);
  expect(playback.progress).toBe(0);

  playback.sync('game-1', 50);
  playback.skip();
  expect(playback.cursor).toBe(50);

  playback.sync('game-1', 20);
  expect(playback.cursor).toBe(20);
  expect(playback.finished).toBe(true);
});

test('speed changes the reveal step and unknown speeds are ignored', () => {
  const playback = new LocalGamecastPlayback();
  playback.sync('game-1', 300);
  playback.setSpeed(1);
  playback.advance();
  expect(playback.cursor).toBe(3);

  playback.setSpeed(9 as never);
  expect(playback.speed).toBe(1);
});

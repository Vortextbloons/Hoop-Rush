import { expect, spyOn, test } from 'bun:test';
import {
  HavocGamecastState,
  havocPlaybackIntervalMs,
  type HavocPlaybackSpeed,
} from './havoc-gamecast-state.svelte.ts';
import { FakeHavocService } from './testing/havoc-service-double.ts';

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

async function createGamecast(): Promise<HavocGamecastState> {
  const service = new FakeHavocService();
  const session = await service.watchGame({ gameNumber: 1, variant: 'havoc' });
  return new HavocGamecastState(service, session, session.result);
}

test('maps Havoc speeds to the 260ms-per-speed cadence, floored at 40ms', () => {
  const speeds: HavocPlaybackSpeed[] = [1, 2, 4, 8];
  expect(speeds.map(havocPlaybackIntervalMs)).toEqual([260, 130, 65, 40]);
});

test('plays one event per tick at the speed interval and stops at the finish', async () => {
  const captured = captureTimers();
  try {
    const state = await createGamecast();
    expect(state.playing).toBe(false);
    expect(state.finished).toBe(false);
    expect(state.items.length).toBeGreaterThan(0);

    state.setSpeed(2);
    state.play();
    expect(state.playing).toBe(true);
    expect(captured.timers).toHaveLength(1);
    expect(captured.timers[0]?.ms).toBe(130);

    captured.timers[0]?.callback();
    expect(state.cursor).toBe(1);

    let guard = state.items.length + 5;
    while (!state.finished && guard > 0) {
      captured.timers[0]?.callback();
      guard -= 1;
    }
    expect(state.cursor).toBe(state.items.length);
    expect(state.finished).toBe(true);
    expect(state.playing).toBe(false);
    expect(captured.cleared).toContain(1);
    state.destroy();
  } finally {
    captured.restore();
  }
});

test('reschedules when the speed changes while playing and stops on pause', async () => {
  const captured = captureTimers();
  try {
    const state = await createGamecast();
    state.setSpeed(1);
    state.play();
    expect(captured.timers[0]?.ms).toBe(260);

    state.setSpeed(8);
    expect(state.playing).toBe(true);
    expect(captured.timers).toHaveLength(2);
    expect(captured.timers[1]?.ms).toBe(40);
    expect(captured.cleared).toContain(1);

    captured.timers[1]?.callback();
    expect(state.cursor).toBe(1);

    state.pause();
    expect(state.playing).toBe(false);
    expect(captured.cleared).toContain(2);
    captured.timers[1]?.callback();
    expect(state.cursor).toBe(1);
    state.destroy();
  } finally {
    captured.restore();
  }
});

test('advance(count) jumps while paused, clamps at the finish, and play() stays off', async () => {
  const captured = captureTimers();
  try {
    const state = await createGamecast();
    state.advance(3);
    expect(state.cursor).toBe(3);
    state.advance(0);
    state.advance(-2);
    expect(state.cursor).toBe(3);

    state.advance(100000);
    expect(state.cursor).toBe(state.items.length);
    expect(state.finished).toBe(true);

    state.play();
    expect(state.playing).toBe(false);
    expect(captured.timers).toHaveLength(0);

    const expectedPoints = state.items.reduce(
      (total, item) =>
        total + (item.kind === 'scoring' && item.scoring?.kind !== 'bonus' ? item.pointsDelta : 0),
      0,
    );
    expect(state.liveLines().reduce((total, line) => total + line.points, 0)).toBe(expectedPoints);
    state.destroy();
  } finally {
    captured.restore();
  }
});

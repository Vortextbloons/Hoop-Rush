import { afterEach, describe, expect, it, vi } from 'bun:test';
import { CapRushMultiplayerController } from './cap-rush-multiplayer-controller.svelte';
import * as assets from './cap-rush-multiplayer-assets';
import * as transports from './cap-rush-multiplayer-transport';

const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else Reflect.deleteProperty(globalThis, 'document');
});

function fakeTransport() {
  return {
    resume: vi.fn(() => new Promise(() => {})),
    sync: vi.fn(() => Promise.resolve({ snapshot: null, commands: [], commandCount: 0 })),
    subscribe: vi.fn(() => () => {}),
  };
}

function stubDocument() {
  const events = new EventTarget();
  let hidden = false;
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      get hidden() {
        return hidden;
      },
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    },
  });
  vi.spyOn(assets, 'getCapRushMultiplayerData').mockReturnValue(new Promise(() => {}));
  vi.spyOn(transports, 'getCapRushMultiplayerTransport').mockReturnValue(
    fakeTransport() as unknown as transports.CapRushMultiplayerSupabaseTransport,
  );
  return {
    setHidden: (value: boolean) => {
      hidden = value;
    },
    dispatchVisibilityChange: () => events.dispatchEvent(new Event('visibilitychange')),
  };
}

describe('cap rush polling cadence', () => {
  it('separates the UI clock from the network fallback and slows hidden tabs', () => {
    vi.useFakeTimers();
    const documentStub = stubDocument();

    const controller = new CapRushMultiplayerController('room-a');
    const tick = vi.spyOn(controller as unknown as { tick(): Promise<void> }, 'tick');
    const startedAt = controller.nowMs;
    controller.start();

    // The 1 s clock keeps updating nowMs, but the network fallback is 10 s now
    // (broadcast handles real-time wake-ups), so no tick fires in the first 3 s.
    vi.advanceTimersByTime(3_000);
    expect(tick).toHaveBeenCalledTimes(0);
    expect(controller.nowMs).toBeGreaterThanOrEqual(startedAt + 3_000);

    // Visible fallback cadence: one tick every 10 s.
    vi.advanceTimersByTime(7_000);
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(20_000);
    expect(tick).toHaveBeenCalledTimes(3);

    // A hidden tab keeps its clock ticking every second but polls far less often (30 s).
    const beforeHidden = controller.nowMs;
    documentStub.setHidden(true);
    documentStub.dispatchVisibilityChange();
    vi.advanceTimersByTime(10_000);
    expect(tick).toHaveBeenCalledTimes(3);
    expect(controller.nowMs).toBeGreaterThanOrEqual(beforeHidden + 10_000);
    vi.advanceTimersByTime(20_000);
    expect(tick).toHaveBeenCalledTimes(4);

    // Returning to the tab refreshes immediately, then resumes the 10 s cadence.
    documentStub.setHidden(false);
    documentStub.dispatchVisibilityChange();
    expect(tick).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(20_000);
    expect(tick).toHaveBeenCalledTimes(7);

    controller.dispose();
    vi.advanceTimersByTime(30_000);
    expect(tick).toHaveBeenCalledTimes(7);
  });

  it('closes a due recruiting deadline from the 1 s clock, not the 10 s network poll', () => {
    vi.useFakeTimers();
    const controller = new CapRushMultiplayerController('room-a');
    const view = {
      roomId: 'room-a',
      seat: 'p1',
      snapshot: { revision: 1 },
      state: { phase: 'recruiting', recruitment: null },
      locked: null,
      postseason: null,
      error: null,
      connection: 'connected',
      transportError: null,
      bothOnline: true,
      opponentOnline: true,
      localOnline: true,
    };
    let deadlineAt: string | null = new Date(Date.now() - 1_000).toISOString();
    let revision = 1;
    const closeDueAuctions = vi.fn(() => {
      deadlineAt = null;
      revision += 1;
      return Promise.resolve(null);
    });
    const refresh = vi.fn(() => Promise.resolve());
    Object.assign(controller, {
      view,
      session: {
        room: {
          get revision() {
            return revision;
          },
        },
        deadline: () => (deadlineAt === null ? null : { cursor: 'auction:0:x', atIso: deadlineAt }),
        closeDueAuctions,
        refresh,
        view: () => view,
        dispose: vi.fn(),
      },
    });
    controller.start();

    // One clock tick (1 s) is enough to close the due auction, long before the
    // 10 s fallback poll would fire.
    vi.advanceTimersByTime(1_000);
    expect(closeDueAuctions).toHaveBeenCalledTimes(1);

    // With no deadline due, the clock alone never triggers a network refresh.
    vi.advanceTimersByTime(5_000);
    expect(closeDueAuctions).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();

    controller.dispose();
  });
});

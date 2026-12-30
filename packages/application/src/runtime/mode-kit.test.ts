import { describe, expect, test } from 'bun:test';
import {
  ModeServiceError,
  ModeSnapshotStore,
  stampCommand,
  type CommandDraft,
  type ModeDispatchOutcome,
  type ModeDispatchService,
  type ModeSnapshot,
  type ModeWakePort,
} from './mode-kit.ts';

type WidgetCommand =
  | { type: 'rename'; commandId: string; runId: string; expectedRevision: number; name: string }
  | { type: 'score'; commandId: string; runId: string; expectedRevision: number; points: number };

type WidgetDraft = CommandDraft<WidgetCommand, 'commandId' | 'runId' | 'expectedRevision'>;

class WidgetServiceError extends ModeServiceError<'widget-failed'> {
  constructor(code: 'widget-failed', message: string) {
    super(code, message, 'WidgetServiceError');
  }
}

describe('mode kit', () => {
  test('service errors carry name, code, and message from the shared base', () => {
    const error = new WidgetServiceError('widget-failed', 'boom');
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(ModeServiceError);
    expect(error.name).toBe('WidgetServiceError');
    expect(error.code).toBe('widget-failed');
    expect(error.message).toBe('boom');
  });

  test('stampCommand adds identity fields without dropping payload', () => {
    const draft: WidgetDraft = { type: 'score', points: 3 };
    const stamped = stampCommand(draft, { commandId: 'c1', runId: 'r1', expectedRevision: 2 });
    expect(stamped).toEqual({
      type: 'score',
      points: 3,
      commandId: 'c1',
      runId: 'r1',
      expectedRevision: 2,
    });
    expect('commandId' in draft).toBe(false);
  });

  test('a minimal dispatch service satisfies the shared surface', async () => {
    type Snapshot = ModeSnapshot<{ score: number }>;
    type Outcome = ModeDispatchOutcome<{ score: number }, { accepted: true }>;
    const store = new ModeSnapshotStore<Snapshot>({ state: null });
    const service: ModeDispatchService<Snapshot, WidgetDraft, Outcome> = {
      getSnapshot: () => store.get(),
      loadActive: async () => store.get(),
      dispatch: async (draft: WidgetDraft) => {
        const stamped = stampCommand(draft, {
          commandId: 'c',
          runId: 'r',
          expectedRevision: 0,
        });
        const state = { score: stamped.type === 'score' ? stamped.points : 0 };
        store.set({ state });
        return { state, result: { accepted: true } };
      },
    };

    await service.dispatch({ type: 'score', points: 2 });
    expect(service.getSnapshot().state).toEqual({ score: 2 });
    store.dispose();
  });

  test('snapshot store notifies subscribers and stops after dispose', () => {
    const store = new ModeSnapshotStore<ModeSnapshot<number>>({ state: 0 });
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });
    store.set({ state: 1 });
    unsubscribe();
    store.set({ state: 2 });
    expect(calls).toBe(1);
    expect(store.get().state).toBe(2);
    store.dispose();
  });

  test('wake port is a plain subscription an implementation can fake', () => {
    const handlers = new Set<() => void>();
    const wake: ModeWakePort = {
      onWake(handler) {
        handlers.add(handler);
        return () => handlers.delete(handler);
      },
    };
    let wakes = 0;
    const off = wake.onWake(() => {
      wakes += 1;
    });
    for (const handler of handlers) handler();
    off();
    for (const handler of handlers) handler();
    expect(wakes).toBe(1);
  });
});

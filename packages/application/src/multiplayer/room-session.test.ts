import { describe, expect, it } from 'bun:test';
import type { TickScheduler } from '../runtime/index.ts';
import { RoomSession, type RoomSessionDeps, type SeriesRoomSnapshotBase } from './room-session.ts';

interface TestCommand {
  commandId: string;
  actorParticipantId: 'p1' | 'p2';
  payload: { kind: string };
  ordinal: number;
}

interface TestSnapshot extends SeriesRoomSnapshotBase {
  commandCount: number;
}

interface TestMembership {
  participantId: 'p1' | 'p2';
  roomId: string;
  code: string;
}

type TestDeps = RoomSessionDeps<
  TestMembership,
  TestSnapshot,
  never,
  TestCommand,
  { seed: number },
  never,
  never
>;

const snapshot: TestSnapshot = {
  roomId: 'room-1',
  revision: 1,
  commandCount: 1,
  phase: 'lobby',
  members: [],
  deadline: null,
};

const command: TestCommand = {
  commandId: 'cmd-1',
  actorParticipantId: 'p1',
  payload: { kind: 'ready' },
  ordinal: 0,
};

class SyncOnlySession extends RoomSession<
  {
    snapshot: TestSnapshot;
    phase: string;
    command: TestCommand;
    storedVerification: { seed: number };
    completed: never;
    resultRow: never;
    membership: TestMembership;
  },
  TestDeps
> {
  readonly appended: TestCommand[] = [];
  readonly restored: { seed: number }[] = [];
  rebuiltWith: readonly TestCommand[] | null = null;
  persistActiveCalls = 0;
  afterSynchronizedCalls = 0;
  assetGate: Promise<void> | null = null;
  assetCalls = 0;
  publishTicks = true;

  constructor(deps: TestDeps) {
    super(deps, { retryMs: 1000, readyWindowMs: 1000 });
  }

  protected readonly missingMembershipMessage = 'no membership';

  protected loadAssets(): Promise<void> {
    this.assetCalls += 1;
    return this.assetGate ?? Promise.resolve();
  }

  protected shouldPublishTick(): boolean {
    return this.publishTicks;
  }

  peekSnapshot(): TestSnapshot | null {
    return this.snapshot;
  }

  apply(next: TestSnapshot): void {
    this.applySnapshot(next);
  }

  protected resetModeState(): void {}

  protected restoreStoredState(stored: { seed: number }): void {
    this.restored.push(stored);
  }

  protected appendCommands(_roomId: string, commands: readonly TestCommand[]): Promise<void> {
    this.appended.push(...commands);
    return Promise.resolve();
  }

  protected persistActive(): Promise<void> {
    this.persistActiveCalls += 1;
    return Promise.resolve();
  }

  protected rebuildDraft(): void {
    this.rebuiltWith = [...this.commands];
  }

  protected afterSynchronized(): void {
    this.afterSynchronizedCalls += 1;
  }
}

function createHarness(stored: { seed: number } | null = null) {
  const scheduleTick: TickScheduler = () => () => {};
  const deps: TestDeps = {
    now: () => 0,
    newCommandId: () => 'cmd-next',
    friendlyError: (error) => (error instanceof Error ? error.message : String(error)),
    loadMembership: () => ({ participantId: 'p1', roomId: 'room-1', code: '0000' }),
    saveMembership: () => {},
    scheduleTick,
    transport: {
      resume: () =>
        Promise.resolve({
          snapshot,
          membership: { participantId: 'p1' as const, roomId: 'room-1', code: '0000' },
        }),
      subscribe: () => ({ unsubscribe: () => {} }),
      sync: () => Promise.resolve({ snapshot, commands: [command], commandCount: 1 }),
    },
    repository: {
      loadActive: () => Promise.resolve(stored),
      loadCompleted: () => Promise.resolve(null),
      loadResults: () => Promise.resolve([]),
      complete: () => Promise.resolve(),
    },
  };
  return { deps, session: new SyncOnlySession(deps) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
}

describe('RoomSession synchronization base', () => {
  it('syncs, persists, and runs after-sync flows without series execution hooks', async () => {
    const { session } = createHarness();
    await session.attach('room-1');
    expect(session.appended).toEqual([command]);
    expect(session.rebuiltWith).toEqual([command]);
    expect(session.persistActiveCalls).toBeGreaterThan(0);
    expect(session.afterSynchronizedCalls).toBeGreaterThan(0);

    const appendedBefore = session.appended.length;
    await session.refresh();
    expect(session.appended.length).toBe(appendedBefore);
  });

  it('loads assets and resumes in parallel, then reads durable state in parallel', async () => {
    const { deps, session } = createHarness({ seed: 3 });
    const assets = deferred<undefined>();
    const resumed = deferred<Awaited<ReturnType<TestDeps['transport']['resume']>>>();
    const active = deferred<{ seed: number } | null>();
    let resumeCalls = 0;
    const repositoryCalls: string[] = [];
    session.assetGate = assets.promise;
    deps.transport.resume = () => {
      resumeCalls += 1;
      return resumed.promise;
    };
    deps.repository.loadActive = () => {
      repositoryCalls.push('active');
      return active.promise;
    };
    deps.repository.loadCompleted = () => {
      repositoryCalls.push('completed');
      return Promise.resolve(null);
    };
    deps.repository.loadResults = () => {
      repositoryCalls.push('results');
      return Promise.resolve([]);
    };

    const attaching = session.attach('room-1');
    await flushMicrotasks();
    expect(session.assetCalls).toBe(1);
    expect(resumeCalls).toBe(1);
    expect(repositoryCalls).toEqual([]);

    resumed.resolve({
      snapshot,
      membership: { participantId: 'p1' as const, roomId: 'room-1', code: '0000' },
    });
    await flushMicrotasks();
    // Resume alone does not unlock the durable reads: assets must settle too.
    expect(repositoryCalls).toEqual([]);

    assets.resolve(undefined);
    await flushMicrotasks();
    expect(repositoryCalls).toEqual(['active', 'completed', 'results']);

    active.resolve({ seed: 3 });
    await attaching;
    expect(session.restored).toEqual([{ seed: 3 }]);
    session.dispose();
  });

  it('refuses a required missing membership before loading assets or resuming', async () => {
    const { deps, session } = createHarness();
    let resumeCalls = 0;
    deps.loadMembership = () => null;
    deps.transport.resume = () => {
      resumeCalls += 1;
      return Promise.resolve({
        snapshot,
        membership: { participantId: 'p1' as const, roomId: 'room-1', code: '0000' },
      });
    };

    await session.attach('room-1');

    expect(session.assetCalls).toBe(0);
    expect(resumeCalls).toBe(0);
    session.dispose();
  });

  it('surfaces an asset failure ahead of a resume failure', async () => {
    const { deps, session } = createHarness();
    let savedMemberships = 0;
    session.assetGate = Promise.reject(new Error('assets unavailable'));
    deps.transport.resume = () => Promise.reject(new Error('resume unavailable'));
    deps.saveMembership = () => {
      savedMemberships += 1;
    };

    await session.attach('room-1');

    expect(session.peekSnapshot()).toBeNull();
    expect(savedMemberships).toBe(0);
    session.dispose();
  });

  it('preserves the series object only while revision and command count are unchanged', async () => {
    const { session } = createHarness();
    await session.attach('room-1');
    const seriesA = { games: [] };
    const seriesB = { games: [] };

    session.apply({ ...snapshot, series: seriesA });
    expect(session.peekSnapshot()?.series).toBe(seriesA);
    session.apply({ ...snapshot, series: seriesB });
    expect(session.peekSnapshot()?.series).toBe(seriesA);
    session.apply({ ...snapshot, revision: 2, commandCount: 2, series: seriesB });
    expect(session.peekSnapshot()?.series).toBe(seriesB);
    session.dispose();
  });

  it('skips tick publishes when shouldPublishTick is false but still runs ticks', async () => {
    const tickSlot: { callback: (() => void) | null } = { callback: null };
    const scheduleTick: TickScheduler = (tick) => {
      tickSlot.callback = tick;
      return () => {};
    };
    const { deps } = createHarness();
    deps.scheduleTick = scheduleTick;
    const session = new SyncOnlySession(deps);
    session.publishTicks = false;
    await session.attach('room-1');
    expect(tickSlot.callback).not.toBeNull();

    let publishes = 0;
    session.subscribe(() => {
      publishes += 1;
    });
    tickSlot.callback?.();
    tickSlot.callback?.();
    expect(publishes).toBe(0);

    session.publishTicks = true;
    tickSlot.callback?.();
    expect(publishes).toBe(1);
    session.dispose();
  });

  it('restores stored state before the first sync and stops after dispose', async () => {
    const { session } = createHarness({ seed: 7 });
    await session.attach('room-1');
    expect(session.restored).toEqual([{ seed: 7 }]);

    session.dispose();
    const appendedBefore = session.appended.length;
    await session.attach('room-1');
    expect(session.appended.length).toBe(appendedBefore);
  });
});

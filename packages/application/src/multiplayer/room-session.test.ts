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
    transient: never;
  },
  TestDeps
> {
  readonly appended: TestCommand[] = [];
  readonly restored: { seed: number }[] = [];
  rebuiltWith: readonly TestCommand[] | null = null;
  persistActiveCalls = 0;
  afterSynchronizedCalls = 0;

  constructor(deps: TestDeps) {
    super(deps, { retryMs: 1000, holdMs: 1000, readyWindowMs: 1000 });
  }

  protected readonly missingMembershipMessage = 'no membership';

  protected loadAssets(): Promise<void> {
    return Promise.resolve();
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
      subscribeTransient: () => ({ unsubscribe: () => {} }),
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

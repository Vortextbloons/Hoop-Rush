import { afterEach, describe, expect, it, vi } from 'bun:test';
import {
  commandIdSchema,
  contentHashSchema,
  defaultDraftDuelVersionLocks,
  type DraftDuelCommand,
  type DraftDuelVersionLocks,
} from '@hoop-rush/data-contracts';
import { createInMemoryDraftDuelTransport } from './in-memory-transport.ts';
import {
  DraftDuelSession,
  type DraftDuelSessionAssets,
  type DraftDuelSessionDeps,
} from './session.ts';

const NOW = Date.parse('2026-10-13T12:00:00.000Z');
const VERSION_MISMATCH = 'This room was created with different engine or data versions.';

function buildAssets(): DraftDuelSessionAssets {
  return {
    catalog: {
      dataVersion: 'test-data',
      ratingsVersion: 'test-ratings',
      catalogVersion: 'test-catalog',
      catalogHash: contentHashSchema.parse('a'.repeat(64)),
      playerVersionIdVersion: 'test-player-version',
      positionNormalizationVersion: 'test-position',
      entries: [],
      byPlayerId: new Map(),
      byVersionId: new Map(),
      playerIds: [],
    },
    manifest: {} as never,
    profile: { profileVersion: 'test-profile' } as never,
    context: {} as never,
  };
}

function buildLocks(overrides: Partial<DraftDuelVersionLocks> = {}): DraftDuelVersionLocks {
  return {
    ...defaultDraftDuelVersionLocks({
      dataVersion: 'test-data',
      ratingsVersion: 'test-ratings',
      catalogVersion: 'test-catalog',
      catalogHash: contentHashSchema.parse('a'.repeat(64)),
      playerVersionIdVersion: 'test-player-version',
      positionNormalizationVersion: 'test-position',
      engineVersion: 'draft-duel-web-v1',
      profileVersion: 'test-profile',
    }),
    ...overrides,
  };
}

function createRepository(): DraftDuelSessionDeps['repository'] {
  return {
    loadActive: () => Promise.resolve(null),
    loadCompleted: () => Promise.resolve(null),
    loadResults: () => Promise.resolve([]),
    appendCommands: () => Promise.resolve(),
    saveResult: () => Promise.resolve(),
    saveVerification: () => Promise.resolve(),
    saveActive: () => Promise.resolve(),
    complete: () => Promise.resolve(),
  };
}

async function createHarness(versions: DraftDuelVersionLocks = buildLocks()) {
  const transport = createInMemoryDraftDuelTransport({
    clock: () => NOW,
    random: { seed: 'draft-duel-session-test' },
  });
  const created = await transport.create({
    fairness: 'fair',
    presentation: 'ratings',
    versions,
  });
  let commandSequence = 0;
  const session = new DraftDuelSession({
    transport,
    repository: createRepository(),
    runner: {
      runDraftDuelGame: () => Promise.reject(new Error('unused')),
      dispose: () => {},
    },
    loadAssets: () => Promise.resolve(buildAssets()),
    now: () => NOW,
    newCommandId: () => `dd-command-${String((commandSequence += 1))}`,
    friendlyError: (error) => (error instanceof Error ? error.message : String(error)),
    loadMembership: () => created.membership,
    saveMembership: () => {},
  });
  return { transport, created, session };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DraftDuelSession', () => {
  it('marks integrity as failed when a synced snapshot reports integrity-failed', async () => {
    const h = await createHarness();
    const realSync = h.transport.sync.bind(h.transport);
    vi.spyOn(h.transport, 'sync').mockImplementation(async (roomId, afterOrdinal) => {
      const out = await realSync(roomId, afterOrdinal);
      return {
        ...out,
        snapshot: { ...out.snapshot, rootSeed: null, phase: 'integrity-failed' },
      };
    });
    await h.session.attach(h.created.snapshot.roomId);
    expect(h.session.getSnapshot().integrityFailed).toBe(true);
    expect(h.session.getSnapshot().snapshot?.phase).toBe('integrity-failed');
    h.session.dispose();
  });

  it('marks integrity as failed when reloading an integrity-failed room', async () => {
    const h = await createHarness();
    const realResume = h.transport.resume.bind(h.transport);
    vi.spyOn(h.transport, 'resume').mockImplementation(async (roomId) => {
      const out = await realResume(roomId);
      return {
        ...out,
        snapshot: { ...out.snapshot, rootSeed: null, phase: 'integrity-failed' },
      };
    });
    const realSync = h.transport.sync.bind(h.transport);
    vi.spyOn(h.transport, 'sync').mockImplementation(async (roomId, afterOrdinal) => {
      const out = await realSync(roomId, afterOrdinal);
      return {
        ...out,
        snapshot: { ...out.snapshot, rootSeed: null, phase: 'integrity-failed' },
      };
    });
    await h.session.attach(h.created.snapshot.roomId);
    expect(h.session.getSnapshot().integrityFailed).toBe(true);
    h.session.dispose();
  });

  it('refuses to attach a room locked to different versions', async () => {
    const h = await createHarness(
      buildLocks({ catalogHash: contentHashSchema.parse('b'.repeat(64)) }),
    );
    const sync = vi.spyOn(h.transport, 'sync');
    await h.session.attach(h.created.snapshot.roomId);
    expect(h.session.getSnapshot().error).toBe(VERSION_MISMATCH);
    expect(sync).not.toHaveBeenCalled();
    h.session.dispose();
  });

  it('retries a stale command after resyncing with the same id and fresh revision', async () => {
    const h = await createHarness();
    const realSync = h.transport.sync.bind(h.transport);
    vi.spyOn(h.transport, 'sync').mockImplementation(async (roomId, afterOrdinal) => {
      const out = await realSync(roomId, afterOrdinal);
      return { ...out, snapshot: { ...out.snapshot, rootSeed: null } };
    });
    const original = h.transport.submitCommand.bind(h.transport);
    const submitted: Array<
      Omit<DraftDuelCommand, 'ordinal'> & { ordinal?: number; expectedRevision?: number }
    > = [];
    let injectStale = true;
    vi.spyOn(h.transport, 'submitCommand').mockImplementation(async (command) => {
      submitted.push(command);
      if (injectStale && command.actorParticipantId === 'p1' && command.payload.kind === 'ready') {
        injectStale = false;
        const peer = await original({
          schemaVersion: 1,
          roomId: h.created.snapshot.roomId,
          commandId: commandIdSchema.parse('peer-ready'),
          actorParticipantId: 'p2',
          payload: { kind: 'ready', ready: true },
        });
        return { ...peer, accepted: false, rejectionCode: 'stale-revision' };
      }
      return original(command);
    });
    await h.session.attach(h.created.snapshot.roomId);
    await h.session.setReady(true);
    const p1Commands = submitted.filter((command) => command.actorParticipantId === 'p1');
    expect(p1Commands).toHaveLength(2);
    expect(p1Commands[0]?.commandId).toBe(p1Commands[1]?.commandId);
    expect(p1Commands.map((command) => command.expectedRevision)).toEqual([0, 1]);
    const snapshot = (await h.transport.resume(h.created.snapshot.roomId)).snapshot;
    expect(snapshot.members.find((member) => member.participantId === 'p1')?.ready).toBe(true);
    h.session.dispose();
  });
});

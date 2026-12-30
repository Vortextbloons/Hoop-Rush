import type { CapRushMultiplayerCheckpointInput } from '@hoop-rush/persistence';
import * as persistence from '#lib/persistence.js';
import * as assets from './cap-rush-multiplayer-assets.js';
import {
  CapRushMultiplayerRunner,
  CapRushMultiplayerProjectionRejection,
} from './cap-rush-multiplayer-runner.js';
import { createSessionTestRoom } from '../../../../../../packages/application/src/cap-rush-multiplayer/session-test-fixtures.ts';
import { applyCapRushMultiplayerCommand, capRushMultiplayerStateDigest } from '@hoop-rush/engine';
import type {
  CapRushMultiplayerCommand,
  CapRushMultiplayerRoomSnapshot,
} from '@hoop-rush/data-contracts';
import { afterEach, expect, test, vi } from 'bun:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as runtime from '#lib/supabase-runtime.js';
import { createFakeSupabaseHarness } from '#lib/testing/fake-supabase-client.js';
import { CapRushMultiplayerSupabaseTransport } from './cap-rush-multiplayer-transport';

afterEach(() => {
  vi.restoreAllMocks();
});

async function flush() {
  await import('@supabase/supabase-js');
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

test('shares one room subscription and removes the channel after the last listener leaves', async () => {
  const harness = createFakeSupabaseHarness();
  const client = harness.createClient('https://test.supabase.co', 'test-key') as SupabaseClient;
  vi.spyOn(runtime, 'getMultiplayerClient').mockResolvedValue(client);
  const transport = new CapRushMultiplayerSupabaseTransport();
  const changed = vi.fn();
  const failed = vi.fn();
  const stopFirst = transport.subscribe('room-a', changed, failed);
  const second = vi.fn();
  const stopSecond = transport.subscribe('room-a', second, failed);
  await flush();
  expect(harness.channels).toHaveLength(1);
  const channel = harness.channels[0];
  expect(channel?.topic).toBe('cap-rush-multiplayer:room-a');
  expect(channel?.options).toEqual({
    config: { private: true, broadcast: { self: false, ack: false } },
  });
  expect(harness.authCalls).toContain('setAuth');
  expect(channel?.postgresHandlers).toEqual([]);
  expect(channel?.broadcastHandlers.map((handler) => handler.event)).toEqual(['room-changed']);
  // The initial SUBSCRIBED must not double-fire: attach already syncs.
  expect(changed).not.toHaveBeenCalled();
  channel?.triggerBroadcast({ revision: 2 });
  expect(changed).toHaveBeenCalled();
  expect(second).toHaveBeenCalled();
  channel?.triggerStatus('CHANNEL_ERROR');
  expect(failed).toHaveBeenCalled();
  changed.mockClear();
  channel?.triggerStatus('SUBSCRIBED');
  expect(changed).toHaveBeenCalledTimes(1);
  stopFirst();
  expect(harness.removedChannels).toHaveLength(0);
  stopSecond();
  await flush();
  expect(harness.removedChannels).toEqual(['cap-rush-multiplayer:room-a']);
});

test('does not create a channel when unsubscribed before the client is ready', async () => {
  const harness = createFakeSupabaseHarness();
  const client = harness.createClient('https://test.supabase.co', 'test-key') as SupabaseClient;
  let resolve!: (value: SupabaseClient) => void;
  vi.spyOn(runtime, 'getMultiplayerClient').mockReturnValue(
    new Promise((yes) => {
      resolve = yes;
    }),
  );
  const transport = new CapRushMultiplayerSupabaseTransport();
  const stop = transport.subscribe('room-b', vi.fn(), vi.fn());
  stop();
  resolve(client);
  await flush();
  expect(harness.channels).toHaveLength(0);
});

test('reads the server clock and room snapshot concurrently before submitting', async () => {
  let resolveClock!: (value: { data: unknown; error: null }) => void;
  const clock = new Promise<{ data: unknown; error: null }>((yes) => {
    resolveClock = yes;
  });
  const client = {
    rpc: vi.fn((name: string) =>
      name === 'cap_rush_multiplayer_clock'
        ? clock
        : Promise.resolve({ data: null, error: { message: 'unexpected rpc' } }),
    ),
  };
  vi.spyOn(runtime, 'getMultiplayerClient').mockResolvedValue(client as unknown as SupabaseClient);
  const transport = new CapRushMultiplayerSupabaseTransport();
  let resolveSnapshot!: (value: unknown) => void;
  const snapshot = new Promise((yes) => {
    resolveSnapshot = yes;
  });
  const snapshotSpy = vi
    .spyOn(transport, 'snapshot')
    .mockReturnValue(snapshot as unknown as ReturnType<typeof transport.snapshot>);

  const pending = transport.submitCommand({
    roomId: 'room-a',
    commandId: 'cmd-1',
    actorParticipantId: 'p1',
    expectedRevision: 0,
    payload: { kind: 'start' },
  });
  for (let i = 0; i < 5; i++) await Promise.resolve();
  expect(client.rpc).toHaveBeenCalledWith('cap_rush_multiplayer_clock');
  expect(snapshotSpy).toHaveBeenCalledTimes(1);

  resolveClock({ data: '2026-11-01T00:00:00.000Z', error: null });
  resolveSnapshot({
    roomId: 'room-a',
    revision: 0,
    commandCount: 0,
    state: null,
  });
  expect(await pending).toMatchObject({
    accepted: false,
    rejectionCode: 'invalid-phase',
  });
});

test('reports a remote acceptance without waiting for IndexedDB and retries the checkpoint later', async () => {
  const room = await createSessionTestRoom();
  const original = await room.transport.snapshot(room.roomId);
  if (!original.state) throw new Error('Missing fixture state');
  const command: CapRushMultiplayerCommand = {
    schemaVersion: 1,
    roomId: original.roomId,
    commandId: 'warm-checkpoint-command' as CapRushMultiplayerCommand['commandId'],
    ordinal: 0,
    expectedRevision: 0,
    actorParticipantId: 'p1',
    acceptedAtIso: '2026-11-01T00:00:00Z',
    payload: { kind: 'ready', ready: true },
  };
  const applied = applyCapRushMultiplayerCommand(original.state, command, room.environment);
  if (!applied.ok) throw new Error(applied.message);
  const projected = applied.state;
  const digest = capRushMultiplayerStateDigest(projected);
  const save = vi
    .fn<(input: CapRushMultiplayerCheckpointInput) => Promise<void>>()
    .mockRejectedValueOnce(new Error('indexeddb unavailable'))
    .mockResolvedValue(undefined);
  vi.spyOn(persistence, 'getPersistence').mockReturnValue({
    capRushMultiplayerRepository: {
      loadActive: () => Promise.resolve(null),
      saveCheckpoint: save,
    },
  } as unknown as ReturnType<typeof persistence.getPersistence>);
  vi.spyOn(assets, 'getCapRushMultiplayerData').mockResolvedValue({
    environment: room.environment,
    versionLocks: room.environment.versionLocks,
  } as Awaited<ReturnType<typeof assets.getCapRushMultiplayerData>>);
  vi.spyOn(CapRushMultiplayerRunner.prototype, 'projectDetailed').mockResolvedValue({
    state: projected,
    stateDigest: digest,
  });
  const rpc = vi.fn((name: string) => {
    if (name === 'cap_rush_multiplayer_clock')
      return Promise.resolve({ data: '2026-11-01T00:00:00.000Z', error: null });
    if (name === 'cap_rush_multiplayer_command_submit')
      return Promise.resolve({
        data: { accepted: true, revision: 1, ordinal: 0, rejectionCode: null },
        error: null,
      });
    return Promise.resolve({
      data: {
        room: {
          ...original,
          revision: 1,
          commandCount: 1,
          state: { _localSimulation: true, phase: projected.phase, ready: projected.ready },
          stateDigest: digest,
        },
        commands: [],
      },
      error: null,
    });
  });
  vi.spyOn(runtime, 'getMultiplayerClient').mockResolvedValue({ rpc } as unknown as SupabaseClient);
  const transport = new CapRushMultiplayerSupabaseTransport();
  vi.spyOn(transport, 'snapshot').mockResolvedValue(original);
  const receipt = await transport.submitCommand({
    roomId: room.roomId,
    commandId: command.commandId,
    actorParticipantId: 'p1',
    expectedRevision: 0,
    payload: command.payload,
  });
  expect(receipt.accepted).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(save).toHaveBeenCalledTimes(1);
  await transport.submitCommand({
    roomId: room.roomId,
    commandId: 'next-ready-command',
    actorParticipantId: 'p1',
    expectedRevision: 1,
    payload: { kind: 'ready', ready: false },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(
    save.mock.calls
      .at(-1)?.[0]
      .commands.map((entry: CapRushMultiplayerCommand) => String(entry.commandId)),
  ).toEqual([command.commandId, 'next-ready-command']);
  await transport.sync(room.roomId, 0);
  expect(save.mock.calls.length).toBeGreaterThanOrEqual(2);
  expect(save.mock.calls.at(-1)?.[0]).toMatchObject({ snapshot: { revision: 1 } });
});

test('projects compact commands, persists locally, resumes without replay, and rejects mismatches', async () => {
  const room = await createSessionTestRoom();
  const original = await room.transport.snapshot(room.roomId);
  if (!original.state) throw new Error('Missing fixture state');
  let state = original.state;
  const command: CapRushMultiplayerCommand = {
    schemaVersion: 1,
    roomId: original.roomId,
    commandId: 'ready-command' as CapRushMultiplayerCommand['commandId'],
    ordinal: 0,
    expectedRevision: 0,
    actorParticipantId: 'p1',
    acceptedAtIso: '2026-11-01T00:00:00Z',
    payload: { kind: 'ready', ready: true },
  };
  const applied = applyCapRushMultiplayerCommand(state, command, room.environment);
  if (!applied.ok) throw new Error(applied.message);
  state = applied.state;
  let saved: { snapshot: CapRushMultiplayerRoomSnapshot } | null = null;
  const save = vi.fn((input: { snapshot: CapRushMultiplayerRoomSnapshot }) => {
    saved = input;
    return Promise.resolve();
  });
  vi.spyOn(persistence, 'getPersistence').mockReturnValue({
    capRushMultiplayerRepository: {
      loadActive: () => Promise.resolve(saved),
      saveCheckpoint: save,
    },
  } as unknown as ReturnType<typeof persistence.getPersistence>);
  vi.spyOn(assets, 'getCapRushMultiplayerData').mockResolvedValue({
    environment: room.environment,
    versionLocks: room.environment.versionLocks,
  } as Awaited<ReturnType<typeof assets.getCapRushMultiplayerData>>);
  let digest = capRushMultiplayerStateDigest(state);
  const project = vi
    .spyOn(CapRushMultiplayerRunner.prototype, 'projectDetailed')
    .mockImplementation((input) => {
      let projected = input.state;
      for (const entry of input.commands) {
        const result = applyCapRushMultiplayerCommand(
          projected,
          entry,
          input.environment,
          input.variant,
        );
        if (!result.ok) throw new Error(result.message);
        projected = result.state;
      }
      return Promise.resolve({ state: projected, stateDigest: digest });
    });
  const rpc = vi.fn((_name: string, args: { p_after_ordinal: number }) =>
    Promise.resolve({
      error: null,
      data: {
        room: {
          ...original,
          revision: 1,
          commandCount: 1,
          state: { _localSimulation: true, phase: state.phase, ready: state.ready },
          stateDigest: digest,
        },
        commands:
          args.p_after_ordinal < 0
            ? [
                {
                  command_id: command.commandId,
                  ordinal: 0,
                  actor_participant_id: 'p1',
                  accepted_at: command.acceptedAtIso,
                  payload: command.payload,
                },
              ]
            : [],
      },
    }),
  );
  vi.spyOn(runtime, 'getMultiplayerClient').mockResolvedValue({ rpc } as unknown as SupabaseClient);
  const transport = new CapRushMultiplayerSupabaseTransport();
  const first = await transport.sync(room.roomId, 2147483647);
  expect(first.snapshot.state).toEqual(state);
  expect(save).toHaveBeenCalledTimes(1);
  expect(project).toHaveBeenCalledTimes(1);
  const reconnected = new CapRushMultiplayerSupabaseTransport();
  const resumed = await reconnected.sync(room.roomId, 2147483647);
  expect(resumed.snapshot.state).toEqual(state);
  expect(resumed.snapshot.state).toBe(first.snapshot.state);
  expect(project).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenLastCalledWith('cap_rush_multiplayer_room_sync', {
    p_room_id: room.roomId,
    p_after_ordinal: 0,
  });
  digest = 'invalid-digest';
  const mismatch = await reconnected.sync(room.roomId, 0).catch((error: unknown) => error);
  expect(mismatch).toBeInstanceOf(Error);
  expect((mismatch as Error).message).toContain('simulation mismatch');
  rpc.mockImplementation(() =>
    Promise.resolve({ error: null, data: command.acceptedAtIso } as never),
  );
  project.mockRejectedValueOnce(
    new CapRushMultiplayerProjectionRejection('invalid-phase', 'Invalid phase'),
  );
  const rejected = await reconnected.submitCommand({
    roomId: room.roomId,
    commandId: 'rejected-command',
    actorParticipantId: 'p1',
    expectedRevision: 1,
    payload: { kind: 'start' },
  });
  expect(rejected).toMatchObject({ accepted: false, rejectionCode: 'invalid-phase' });
});

test('reuses the cached server clock offset within its TTL and refetches once stale', async () => {
  const clockRpc = vi.fn(() => Promise.resolve({ data: '2026-11-01T00:00:00.000Z', error: null }));
  const client = {
    rpc: vi.fn((name: string) =>
      name === 'cap_rush_multiplayer_clock'
        ? clockRpc()
        : Promise.resolve({ data: null, error: { message: 'unexpected rpc' } }),
    ),
  };
  vi.spyOn(runtime, 'getMultiplayerClient').mockResolvedValue(client as unknown as SupabaseClient);
  const transport = new CapRushMultiplayerSupabaseTransport();
  vi.spyOn(transport, 'snapshot').mockResolvedValue({
    roomId: 'room-a',
    revision: 0,
    commandCount: 0,
    state: null,
  } as unknown as Awaited<ReturnType<typeof transport.snapshot>>);
  let now = Date.parse('2026-11-01T00:00:00.000Z');
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const submit = (commandId: string) =>
    transport.submitCommand({
      roomId: 'room-a',
      commandId,
      actorParticipantId: 'p1',
      expectedRevision: 0,
      payload: { kind: 'start' },
    });

  await submit('cmd-1');
  expect(clockRpc).toHaveBeenCalledTimes(1);
  now += 30_000;
  await submit('cmd-2');
  expect(clockRpc).toHaveBeenCalledTimes(1);
  now += 31_000;
  await submit('cmd-3');
  expect(clockRpc).toHaveBeenCalledTimes(2);
});

test('broadcasts room-changed hints after accepted cap rush mutations', async () => {
  const harness = createFakeSupabaseHarness();
  const client = harness.createClient('https://test.supabase.co', 'test-key') as SupabaseClient;
  vi.spyOn(runtime, 'getMultiplayerClient').mockResolvedValue(client);
  for (const name of [
    'cap_rush_multiplayer_room_remove_guest',
    'cap_rush_multiplayer_room_leave',
    'cap_rush_multiplayer_verification_submit',
    'cap_rush_multiplayer_room_complete',
    'cap_rush_multiplayer_room_fail',
  ]) {
    harness.setRpc(name, () => null);
  }
  const transport = new CapRushMultiplayerSupabaseTransport();
  const stop = transport.subscribe('room-a', vi.fn(), vi.fn());
  await flush();
  expect(harness.channels).toHaveLength(1);

  await transport.removeGuest('room-a', 'p2');
  await transport.leave('room-a');
  await transport.submitVerification('room-a', 'p1', {} as never);
  await transport.complete('room-a', 'digest-1');
  await transport.fail('room-a');

  expect(harness.broadcastSends.map((send) => send.topic)).toEqual([
    'cap-rush-multiplayer:room-a',
    'cap-rush-multiplayer:room-a',
    'cap-rush-multiplayer:room-a',
    'cap-rush-multiplayer:room-a',
    'cap-rush-multiplayer:room-a',
  ]);
  expect(harness.broadcastSends.map((send) => (send.message as { event: string }).event)).toEqual([
    'room-changed',
    'room-changed',
    'room-changed',
    'room-changed',
    'room-changed',
  ]);
  stop();
});

test('hints the other seat after an accepted command and drops the clock cache on stale-revision', async () => {
  const room = await createSessionTestRoom();
  const original = await room.transport.snapshot(room.roomId);
  if (!original.state) throw new Error('Missing fixture state');
  const command: CapRushMultiplayerCommand = {
    schemaVersion: 1,
    roomId: original.roomId,
    commandId: 'hint-command' as CapRushMultiplayerCommand['commandId'],
    ordinal: 0,
    expectedRevision: 0,
    actorParticipantId: 'p1',
    acceptedAtIso: '2026-11-01T00:00:00Z',
    payload: { kind: 'ready', ready: true },
  };
  const applied = applyCapRushMultiplayerCommand(original.state, command, room.environment);
  if (!applied.ok) throw new Error(applied.message);
  const projected = applied.state;
  const digest = capRushMultiplayerStateDigest(projected);
  vi.spyOn(persistence, 'getPersistence').mockReturnValue({
    capRushMultiplayerRepository: {
      loadActive: () => Promise.resolve(null),
      saveCheckpoint: () => Promise.resolve(),
    },
  } as unknown as ReturnType<typeof persistence.getPersistence>);
  vi.spyOn(assets, 'getCapRushMultiplayerData').mockResolvedValue({
    environment: room.environment,
    versionLocks: room.environment.versionLocks,
  } as Awaited<ReturnType<typeof assets.getCapRushMultiplayerData>>);
  vi.spyOn(CapRushMultiplayerRunner.prototype, 'projectDetailed').mockResolvedValue({
    state: projected,
    stateDigest: digest,
  });
  const harness = createFakeSupabaseHarness();
  const client = harness.createClient('https://test.supabase.co', 'test-key') as SupabaseClient;
  vi.spyOn(runtime, 'getMultiplayerClient').mockResolvedValue(client);
  let clockCalls = 0;
  harness.setRpc('cap_rush_multiplayer_clock', () => {
    clockCalls += 1;
    return '2026-11-01T00:00:00.000Z';
  });
  let accepted = true;
  harness.setRpc('cap_rush_multiplayer_command_submit', () =>
    accepted
      ? { accepted: true, revision: 1, ordinal: 0, rejectionCode: null }
      : { accepted: false, revision: 2, ordinal: 0, rejectionCode: 'stale-revision' },
  );
  const transport = new CapRushMultiplayerSupabaseTransport();
  vi.spyOn(transport, 'snapshot').mockResolvedValue(original);
  const stop = transport.subscribe(room.roomId, vi.fn(), vi.fn());
  await flush();
  expect(harness.channels).toHaveLength(1);
  expect(harness.channels[0]?.topic).toBe(`cap-rush-multiplayer:${room.roomId}`);

  const receipt = await transport.submitCommand({
    roomId: room.roomId,
    commandId: command.commandId,
    actorParticipantId: 'p1',
    expectedRevision: 0,
    payload: command.payload,
  });
  expect(receipt.accepted).toBe(true);
  expect(clockCalls).toBe(1);
  expect(harness.broadcastSends).toEqual([
    {
      topic: `cap-rush-multiplayer:${room.roomId}`,
      message: {
        type: 'broadcast',
        event: 'room-changed',
        payload: { revision: 1, ordinal: 0 },
      },
    },
  ]);

  accepted = false;
  const rejected = await transport.submitCommand({
    roomId: room.roomId,
    commandId: 'stale-command',
    actorParticipantId: 'p1',
    expectedRevision: 1,
    payload: command.payload,
  });
  expect(rejected).toMatchObject({ accepted: false, rejectionCode: 'stale-revision' });
  expect(harness.broadcastSends).toHaveLength(1);
  // The rejected submit reused the cached clock; the stale-revision
  // rejection dropped it, so the next submit measures the clock again.
  expect(clockCalls).toBe(1);

  accepted = true;
  await transport.submitCommand({
    roomId: room.roomId,
    commandId: 'third-command',
    actorParticipantId: 'p1',
    expectedRevision: 1,
    payload: command.payload,
  });
  expect(clockCalls).toBe(2);
  expect(harness.broadcastSends).toHaveLength(2);
  stop();
});

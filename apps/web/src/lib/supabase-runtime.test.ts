import { describe, expect, it, mock } from 'bun:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createFakeSupabaseHarness,
  type FakeSupabaseHarness,
} from '#lib/testing/fake-supabase-client.js';
import { waitFor } from '#lib/testing/wait-for.js';
import {
  createRealtimeRoomRegistry,
  fetchRoomRows,
  readRoomParticipant,
  resolveRoomTimeout,
  rpcChallenge,
  rpcCommandResult,
} from './supabase-runtime';

const mockState: { harness: FakeSupabaseHarness | null } = { harness: null };

void mock.module('@supabase/supabase-js', () => ({
  createClient: (url: string, key: string, options?: unknown) => {
    const harness = mockState.harness;
    if (!harness) throw new Error('fake supabase harness not installed');
    return harness.createClient(url, key, options);
  },
  REALTIME_SUBSCRIBE_STATES: {
    SUBSCRIBED: 'SUBSCRIBED',
    TIMED_OUT: 'TIMED_OUT',
    CLOSED: 'CLOSED',
    CHANNEL_ERROR: 'CHANNEL_ERROR',
  },
}));

const ROOM_ID = '00000000-0000-4000-8000-00000000000a';
const OTHER_ROOM_ID = '00000000-0000-4000-8000-00000000000b';
const ROOMS_TABLE = 'demo_rooms';
const MEMBERS_TABLE = 'demo_members';

function setup(): { harness: FakeSupabaseHarness; client: SupabaseClient } {
  const harness = createFakeSupabaseHarness();
  mockState.harness = harness;
  const client = harness.createClient('https://runtime-test.supabase.co', 'key') as SupabaseClient;
  return { harness, client };
}

function roomRows(client: SupabaseClient, roomId: string, roomSelect = 'id, revision') {
  return fetchRoomRows({
    client,
    roomsTable: ROOMS_TABLE,
    roomSelect,
    membersTable: MEMBERS_TABLE,
    membersSelect: 'participant_id, uid',
    roomId,
  });
}

describe('supabase runtime room reads', () => {
  it('returns the room and its members for one room', async () => {
    const { harness, client } = setup();
    harness.setRows(ROOMS_TABLE, [{ id: ROOM_ID, revision: 1 }]);
    harness.setRows(MEMBERS_TABLE, [
      { room_id: ROOM_ID, participant_id: 'p1', uid: 'user-1' },
      { room_id: ROOM_ID, participant_id: 'p2', uid: 'user-2' },
    ]);

    const result = await roomRows(client, ROOM_ID);

    expect(result.room).toMatchObject({ id: ROOM_ID, revision: 1 });
    expect(result.members).toHaveLength(2);
  });

  it('issues both reads before awaiting either of them', async () => {
    const { harness, client } = setup();
    harness.setRows(ROOMS_TABLE, [{ id: ROOM_ID, revision: 1 }]);
    harness.setRows(MEMBERS_TABLE, [{ room_id: ROOM_ID, participant_id: 'p1', uid: 'user-1' }]);
    const started: string[] = [];
    const original = client.from.bind(client);
    client.from = ((table: string) => {
      started.push(table);
      return original(table);
    }) as typeof client.from;

    await roomRows(client, ROOM_ID);

    // Room read first, member read started in the same turn: serial code would
    // only show one table until the room response resolved.
    expect(started).toEqual([ROOMS_TABLE, MEMBERS_TABLE]);
  });

  it('keeps the room error ahead of a membership error', async () => {
    const { harness, client } = setup();
    harness.setRows(ROOMS_TABLE, []);
    harness.setRows(MEMBERS_TABLE, []);

    await expect(roomRows(client, ROOM_ID, 'id')).rejects.toThrow(
      'authorization: cannot read room',
    );
  });

  it('rejects a room whose member list is empty', async () => {
    const { harness, client } = setup();
    harness.setRows(ROOMS_TABLE, [{ id: ROOM_ID }]);
    harness.setRows(MEMBERS_TABLE, []);

    await expect(roomRows(client, ROOM_ID)).rejects.toThrow(
      'members failed: cannot verify room membership',
    );
  });
});

describe('supabase runtime seat lookup', () => {
  it('uses a supplied uid and skips the auth round trip', async () => {
    const { harness, client } = setup();
    harness.setRows(MEMBERS_TABLE, [{ room_id: ROOM_ID, participant_id: 'p2', uid: 'user-1' }]);

    const seat = await readRoomParticipant(client, MEMBERS_TABLE, ROOM_ID, 'user-1');

    expect(seat).toBe('p2');
    expect(harness.authCalls).not.toContain('getUser');
    expect(harness.selectQueries.at(-1)).toMatchObject({
      table: MEMBERS_TABLE,
      columns: 'participant_id',
      filters: [
        { op: 'eq', column: 'room_id', value: ROOM_ID },
        { op: 'eq', column: 'uid', value: 'user-1' },
      ],
      single: true,
    });
  });

  it.each([undefined, null] as const)(
    'looks the uid up through auth when the caller uid is %s',
    async (uid) => {
      const { harness, client } = setup();
      harness.setRows(MEMBERS_TABLE, [{ room_id: ROOM_ID, participant_id: 'p1', uid: 'user-1' }]);

      expect(await readRoomParticipant(client, MEMBERS_TABLE, ROOM_ID, uid)).toBe('p1');
      expect(harness.authCalls).toContain('getUser');
    },
  );

  it('still refuses a uid that holds no seat in the room', async () => {
    const { harness, client } = setup();
    harness.setRows(MEMBERS_TABLE, [{ room_id: ROOM_ID, participant_id: 'p1', uid: 'user-1' }]);

    await expect(readRoomParticipant(client, MEMBERS_TABLE, ROOM_ID, 'user-2')).rejects.toThrow(
      'membership: no seat in this room',
    );
    await expect(
      readRoomParticipant(client, MEMBERS_TABLE, OTHER_ROOM_ID, 'user-1'),
    ).rejects.toThrow('membership: no seat in this room');
  });
});

describe('supabase runtime RPC decoders', () => {
  it('reads the text challenge shape returned by the deployed RPCs', () => {
    expect(rpcChallenge('a'.repeat(64))).toBe('a'.repeat(64));
    expect(() => rpcChallenge({ challenge: 'challenge-1' })).toThrow(
      'verification challenge failed: server returned no challenge',
    );
    expect(() => rpcChallenge('')).toThrow(
      'verification challenge failed: server returned no challenge',
    );
  });

  it('keeps the live legacy command rejection_code fallback', () => {
    expect(rpcCommandResult({ accepted: false, rejectionCode: 'phase' }).rejectionCode).toBe(
      'phase',
    );
    expect(rpcCommandResult({ accepted: false, rejection_code: 'phase' }).rejectionCode).toBe(
      'phase',
    );
  });

  it('decodes the deployed accepted timeout receipt fields only', async () => {
    const { harness, client } = setup();
    harness.setRpc('demo_timeout_resolve', () => ({
      accepted: true,
      commandId: 'timeout-t1-0',
      ordinal: 4,
      revision: 6,
    }));
    const resolved = await resolveRoomTimeout({
      client,
      rpc: 'demo_timeout_resolve',
      roomId: ROOM_ID,
    });
    expect(resolved).not.toBeNull();
    expect(String(resolved?.roomId)).toBe(ROOM_ID);
    expect(String(resolved?.commandId)).toBe('timeout-t1-0');
    expect(resolved?.ordinal).toBe(4);
    expect(resolved?.revision).toBe(6);
  });

  it('treats timeout refusal and obsolete resolved/command_id responses as unresolved', async () => {
    const { harness, client } = setup();
    harness.setRpc('demo_timeout_resolve', () => ({
      accepted: false,
      rejectionCode: 'not-due',
      revision: 6,
    }));
    await expect(
      resolveRoomTimeout({ client, rpc: 'demo_timeout_resolve', roomId: ROOM_ID }),
    ).resolves.toBeNull();
    harness.setRpc('demo_timeout_resolve', () => ({
      resolved: true,
      command_id: 'timeout-cmd',
    }));
    await expect(
      resolveRoomTimeout({ client, rpc: 'demo_timeout_resolve', roomId: ROOM_ID }),
    ).resolves.toBeNull();
  });

  it('rejects an accepted timeout response missing current receipt fields', async () => {
    const { harness, client } = setup();
    harness.setRpc('demo_timeout_resolve', () => ({
      accepted: true,
      commandId: 'timeout-t1-0',
    }));
    await expect(
      resolveRoomTimeout({ client, rpc: 'demo_timeout_resolve', roomId: ROOM_ID }),
    ).rejects.toThrow('timeout resolve failed: malformed response');
    harness.setRpc('demo_timeout_resolve', () => ({
      accepted: true,
      ordinal: 4,
      revision: 6,
    }));
    await expect(
      resolveRoomTimeout({ client, rpc: 'demo_timeout_resolve', roomId: ROOM_ID }),
    ).rejects.toThrow();
  });
});

describe('realtime room registry (authorized private broadcast)', () => {
  it('syncs auth, opens a private room-changed channel, and hints subscribers', async () => {
    const { harness, client } = setup();
    const registry = createRealtimeRoomRegistry({
      label: 'Demo',
      topic: (roomId) => `demo:${roomId}`,
      getClient: () => Promise.resolve(client),
    });

    // A hint with no subscribed channel is a silent no-op, never an error.
    registry.notify(ROOM_ID, { revision: 1 });
    expect(harness.broadcastSends).toEqual([]);

    let changes = 0;
    const errors: Error[] = [];
    const subscription = registry.subscribe(
      ROOM_ID,
      () => {
        changes += 1;
      },
      (error) => errors.push(error),
    );
    await waitFor(() => {
      expect(harness.channels).toHaveLength(1);
    });
    const channel = harness.channels[0];
    expect(channel?.topic).toBe(`demo:${ROOM_ID}`);
    expect(channel?.options).toEqual({
      config: { private: true, broadcast: { self: false, ack: false } },
    });
    expect(harness.authCalls.indexOf('setAuth')).toBeGreaterThan(
      harness.authCalls.indexOf('getSession'),
    );
    expect(channel?.postgresHandlers).toEqual([]);
    expect(channel?.broadcastHandlers.map((handler) => handler.event)).toEqual(['room-changed']);
    // The initial SUBSCRIBED must not double-fire: attach already syncs.
    expect(changes).toBe(0);

    channel?.triggerBroadcast({ revision: 2 });
    expect(changes).toBe(1);

    registry.notify(ROOM_ID, { revision: 3 });
    expect(harness.broadcastSends).toEqual([
      {
        topic: `demo:${ROOM_ID}`,
        message: { type: 'broadcast', event: 'room-changed', payload: { revision: 3 } },
      },
    ]);
    registry.notify(OTHER_ROOM_ID, { revision: 9 });
    expect(harness.broadcastSends).toHaveLength(1);

    channel?.triggerStatus('CHANNEL_ERROR');
    expect(errors).toHaveLength(1);
    channel?.triggerStatus('SUBSCRIBED');
    expect(changes).toBe(2);

    subscription.unsubscribe();
    await waitFor(() => {
      expect(channel?.unsubscribed).toBe(true);
      expect(harness.removedChannels).toContain(`demo:${ROOM_ID}`);
    });
  });
});

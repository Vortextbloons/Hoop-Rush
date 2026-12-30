/* eslint-disable @typescript-eslint/no-confusing-void-expression -- bun-types@1.4.4 declares .resolves/.rejects matchers as void; Bun docs require awaiting them */
import { describe, expect, it, mock } from 'bun:test';
import {
  commandIdSchema,
  defaultFixedFiveVersionLocks,
  fixedFiveVerificationReceiptSchema,
  idSchema,
  type CommandId,
  type FixedFiveMultiplayerTransport,
  type Id,
} from '@hoop-rush/data-contracts';
import {
  createFakeSupabaseHarness,
  type FakeSupabaseHarness,
} from '#lib/testing/fake-supabase-client.js';
import { waitFor } from '#lib/testing/wait-for.js';
import { createFixedFiveTransport } from './fixed-five-transport';

const mockState: { harness: FakeSupabaseHarness | null } = { harness: null };
(globalThis as { __hoopRushFakeSupabase?: typeof mockState }).__hoopRushFakeSupabase = mockState;

void mock.module('@supabase/supabase-js', () => ({
  createClient: (url: string, key: string, options?: unknown) => {
    const state = (
      globalThis as { __hoopRushFakeSupabase?: { harness: FakeSupabaseHarness | null } }
    ).__hoopRushFakeSupabase;
    if (!state?.harness) throw new Error('fake supabase harness not installed');
    return state.harness.createClient(url, key, options);
  },
  REALTIME_SUBSCRIBE_STATES: {
    SUBSCRIBED: 'SUBSCRIBED',
    TIMED_OUT: 'TIMED_OUT',
    CLOSED: 'CLOSED',
    CHANNEL_ERROR: 'CHANNEL_ERROR',
  },
}));

const ROOM_ID = 'room-1';
const roomId = idSchema.parse(ROOM_ID);
const ROOM_COLUMNS =
  'id, code, code_active, mode, source_mode, variant, versions, phase, revision, command_count, digest, result_digest, confirmed_digest, successor_room_id, series, broadcast, game_state, root_seed, deadline_at, deadline_cursor, deadline_participant, deadline_fallback, deadline_pick_ordinal, expires_at, created_at';
const versions = defaultFixedFiveVersionLocks({ dataVersion: 'data-v1' });

let transportCounter = 0;

function setupTransport(): {
  harness: FakeSupabaseHarness;
  transport: FixedFiveMultiplayerTransport;
} {
  transportCounter += 1;
  const harness = createFakeSupabaseHarness();
  mockState.harness = harness;
  const transport = createFixedFiveTransport({
    url: `https://fixed-five-conformance-${String(transportCounter)}.supabase.co`,
    publishableKey: `sb_publishable_fixed_five_conformance_${String(transportCounter)}`,
    storageKey: `fixed-five-conformance-${String(transportCounter)}`,
  });
  return { harness, transport };
}

function roomRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ROOM_ID,
    code: '1234',
    code_active: true,
    mode: 'classic-shared-82',
    source_mode: 'classic',
    variant: 'ratings',
    versions,
    phase: 'lobby',
    revision: 3,
    command_count: 2,
    digest: null,
    result_digest: null,
    confirmed_digest: null,
    successor_room_id: null,
    root_seed: 'a'.repeat(32),
    deadline_at: null,
    deadline_cursor: null,
    deadline_participant: null,
    deadline_fallback: null,
    deadline_pick_ordinal: null,
    expires_at: '2026-10-12T12:00:00.000Z',
    created_at: '2026-10-12T11:00:00.000Z',
    ...overrides,
  };
}

function memberRow(participantId: string, overrides: Record<string, unknown> = {}) {
  return {
    room_id: ROOM_ID,
    uid: participantId === 'p1' ? 'user-1' : 'user-2',
    participant_id: participantId,
    online: true,
    ready: false,
    picks_committed: 0,
    locked: false,
    last_seen_at: null,
    ...overrides,
  };
}

function seedRoom(harness: FakeSupabaseHarness, overrides: Record<string, unknown> = {}): void {
  harness.setRows('fixed_five_rooms', [roomRow(overrides)]);
  harness.setRows('fixed_five_room_members', [memberRow('p1'), memberRow('p2')]);
}

describe('fixed-five supabase transport protocol pins', () => {
  it('create sends the deployed RPC shape and maps the room snapshot', async () => {
    const { harness, transport } = setupTransport();
    harness.setRpc('fixed_five_room_create', () => ({ room_id: ROOM_ID, code: '1234' }));
    seedRoom(harness);

    const created = await transport.create({
      mode: 'classic-shared-82',
      sourceMode: 'classic',
      variant: 'ratings',
      versions,
    });

    expect(harness.rpcCalls).toEqual([
      {
        name: 'fixed_five_room_create',
        args: {
          p_mode: 'classic-shared-82',
          p_source_mode: 'classic',
          p_variant: 'ratings',
          p_versions: versions,
        },
      },
    ]);
    expect(harness.selectQueries[0]).toMatchObject({
      table: 'fixed_five_rooms',
      columns: ROOM_COLUMNS,
      filters: [{ op: 'eq', column: 'id', value: ROOM_ID }],
      single: true,
    });
    expect(harness.selectQueries[1]).toMatchObject({
      table: 'fixed_five_room_members',
      columns:
        'participant_id, online, ready, picks_committed, locked, next_game_ready, last_seen_at',
      filters: [{ op: 'eq', column: 'room_id', value: ROOM_ID }],
      single: false,
    });
    expect(created.code).toBe('1234');
    expect(created.membership).toEqual({
      roomId: ROOM_ID as Id,
      participantId: 'p1',
      code: '1234',
    });
    expect(created.snapshot).toMatchObject({
      roomId: ROOM_ID,
      code: '1234',
      codeActive: true,
      phase: 'lobby',
      revision: 3,
      commandCount: 2,
      rootSeed: 'a'.repeat(32),
      createdAt: '2026-10-12T11:00:00.000Z',
    });
    expect(created.snapshot.settings.versions.dataVersion).toBe('data-v1');
    expect(created.snapshot.members.map((member) => member.participantId)).toEqual(['p1', 'p2']);
  });

  it('preview, join, rematch, leave, complete, and fail keep their RPC names and args', async () => {
    const { harness, transport } = setupTransport();
    harness.setRpc('fixed_five_room_preview', () => ({
      room_id: ROOM_ID,
      code: '1234',
      mode: 'classic-shared-82',
      source_mode: 'classic',
      variant: 'ratings',
      versions,
      phase: 'lobby',
      revision: 1,
      expires_at: '2026-10-12T12:00:00.000Z',
      created_at: '2026-10-12T11:00:00.000Z',
    }));
    harness.setRpc('fixed_five_room_join', () => ({
      room_id: ROOM_ID,
      code: '1234',
      participant_id: 'p2',
    }));
    harness.setRpc('fixed_five_rematch', () => ({ room_id: ROOM_ID, code: '5678' }));
    harness.setRpc('fixed_five_leave', () => true);
    harness.setRpc('fixed_five_complete', () => ({ completed: true, phase: 'completed' }));
    harness.setRpc('fixed_five_fail', () => ({ failed: true, phase: 'integrity-failed' }));
    seedRoom(harness);

    const preview = await transport.preview('1234');
    expect(preview.code).toBe('1234');
    expect(preview.members).toHaveLength(2);
    const joined = await transport.join('1234');
    expect(joined.membership.participantId).toBe('p2');
    const rematch = await transport.rematch(ROOM_ID);
    expect(rematch.code).toBe('5678');
    await transport.leave(ROOM_ID, 'p1');
    const completed = await transport.complete(ROOM_ID, 'receipt-1');
    expect(completed).toEqual({ completed: true, phase: 'completed' });
    const failed = await transport.fail(ROOM_ID);
    expect(failed).toEqual({ failed: true, phase: 'integrity-failed' });

    expect(harness.rpcCalls.map((call) => [call.name, call.args])).toEqual([
      ['fixed_five_room_preview', { p_code: '1234' }],
      ['fixed_five_room_join', { p_code: '1234' }],
      ['fixed_five_rematch', { p_room_id: ROOM_ID }],
      ['fixed_five_leave', { p_room_id: ROOM_ID }],
      ['fixed_five_complete', { p_room_id: ROOM_ID, p_receipt_id: 'receipt-1' }],
      ['fixed_five_fail', { p_room_id: ROOM_ID }],
    ]);
  });

  it('resume resolves the caller seat from membership without a second auth round trip', async () => {
    const { harness, transport } = setupTransport();
    seedRoom(harness);

    const resumed = await transport.resume(ROOM_ID);

    expect(resumed.membership.participantId).toBe('p1');
    expect(resumed.snapshot.revision).toBe(3);
    expect(harness.selectQueries).toContainEqual({
      table: 'fixed_five_room_members',
      columns: 'participant_id',
      filters: [
        { op: 'eq', column: 'room_id', value: ROOM_ID },
        { op: 'eq', column: 'uid', value: 'user-1' },
      ],
      order: null,
      single: true,
    });
    expect(harness.authCalls).not.toContain('getUser');
  });

  it('reports a missing seat for a caller with no member row', async () => {
    const { harness, transport } = setupTransport();
    harness.setRows('fixed_five_rooms', [roomRow()]);
    harness.setRows('fixed_five_room_members', [
      memberRow('p1', { uid: 'someone-else' }),
      memberRow('p2', { uid: 'another-user' }),
    ]);

    await expect(transport.resume(ROOM_ID)).rejects.toThrow('membership: no seat in this room');
  });

  it('rejects a malformed room code with the invalid-code prefix', async () => {
    const { transport } = setupTransport();
    await expect(transport.preview('12ab')).rejects.toThrow(/invalid-code:/);
  });

  it('submitCommand pins p_expected_revision and maps accepted and rejected receipts', async () => {
    const { harness, transport } = setupTransport();
    harness.setRpc('fixed_five_command_submit', () => ({
      accepted: true,
      ordinal: 5,
      revision: 6,
    }));

    const accepted = await transport.submitCommand({
      schemaVersion: 1,
      roomId,
      commandId: commandIdSchema.parse('cmd-1'),
      actorParticipantId: 'p1',
      payload: { kind: 'ready', ready: true },
      expectedRevision: 5,
    });

    expect(harness.rpcCalls[0]).toEqual({
      name: 'fixed_five_command_submit',
      args: {
        p_room_id: ROOM_ID,
        p_command_id: 'cmd-1',
        p_expected_revision: 5,
        p_actor: 'p1',
        p_payload: { kind: 'ready', ready: true },
      },
    });
    expect(accepted).toEqual({
      roomId: ROOM_ID as Id,
      commandId: 'cmd-1' as CommandId,
      ordinal: 5,
      accepted: true,
      rejectionCode: null,
      revision: 6,
    });

    harness.setRpc('fixed_five_command_submit', () => ({
      accepted: false,
      rejection_code: 'stale-revision',
      revision: 7,
    }));
    const rejected = await transport.submitCommand({
      schemaVersion: 1,
      roomId,
      commandId: commandIdSchema.parse('cmd-2'),
      actorParticipantId: 'p2',
      payload: { kind: 'ready', ready: false },
    });
    expect(rejected.rejectionCode).toBe('stale-revision');
    expect(rejected.revision).toBe(7);
    expect(harness.rpcCalls[1]?.args['p_expected_revision']).toBeNull();
  });

  it('refetch reads the ordered command tail and rejects malformed rows', async () => {
    const { harness, transport } = setupTransport();
    harness.setRows('fixed_five_room_commands', [
      {
        room_id: ROOM_ID,
        command_id: 'cmd-1',
        ordinal: 1,
        actor_participant_id: 'p1',
        payload: { kind: 'ready', ready: true },
      },
      {
        room_id: ROOM_ID,
        command_id: 'cmd-2',
        ordinal: 2,
        actor_participant_id: 'p2',
        payload: { kind: 'ready', ready: false },
      },
    ]);

    const commands = await transport.refetch(ROOM_ID, 0);
    expect(harness.selectQueries[0]).toMatchObject({
      table: 'fixed_five_room_commands',
      columns: 'command_id, ordinal, actor_participant_id, payload',
      filters: [
        { op: 'eq', column: 'room_id', value: ROOM_ID },
        { op: 'gt', column: 'ordinal', value: 0 },
      ],
      order: { column: 'ordinal', ascending: true },
    });
    expect(commands.map((command) => command.commandId)).toEqual([
      'cmd-1' as CommandId,
      'cmd-2' as CommandId,
    ]);

    harness.setRows('fixed_five_room_commands', [
      {
        room_id: ROOM_ID,
        command_id: 'cmd-3',
        ordinal: 3,
        actor_participant_id: 'p3',
        payload: { kind: 'ready', ready: true },
      },
    ]);
    await expect(transport.refetch(ROOM_ID, 2)).rejects.toThrow();
  });

  it('sync reads one coherent RPC without repeated membership lookups', async () => {
    const { harness, transport } = setupTransport();
    harness.setRpc('multiplayer_room_sync', () => ({
      room: roomRow(),
      members: [memberRow('p1'), memberRow('p2')],
      commands: [
        {
          command_id: 'cmd-sync',
          ordinal: 0,
          actor_participant_id: 'p1',
          payload: { kind: 'ready', ready: true },
        },
      ],
    }));
    const result = await transport.sync(ROOM_ID, -1);
    expect(result.snapshot.roomId).toBe(roomId);
    expect(result.commands.map((command) => command.commandId)).toEqual([
      commandIdSchema.parse('cmd-sync'),
    ]);
    expect(harness.rpcCalls).toEqual([
      {
        name: 'multiplayer_room_sync',
        args: {
          p_mode: 'fixed-five',
          p_room_id: ROOM_ID,
          p_after_ordinal: -1,
          p_protocol_version: 2,
        },
      },
    ]);
    expect(harness.selectQueries).toHaveLength(0);
    expect(harness.authCalls).not.toContain('getUser');
    harness.setRpc('multiplayer_room_sync', () => ({ room: roomRow(), members: [], commands: [] }));
    await expect(transport.sync(ROOM_ID, 0)).rejects.toThrow();
  });

  it('subscribe opens one realtime channel and tears it down with the last handler', async () => {
    const { harness, transport } = setupTransport();
    seedRoom(harness);
    const invalidations: boolean[] = [];
    const subscription = transport.subscribe(ROOM_ID, () => {
      invalidations.push(true);
    });

    await waitFor(() => {
      expect(harness.channels).toHaveLength(1);
    });
    const channel = harness.channels[0];
    expect(channel?.topic).toBe(`fixed-five:${ROOM_ID}`);
    expect(channel?.options).toEqual({
      config: { private: true, broadcast: { self: false, ack: false } },
    });
    expect(harness.authCalls).toContain('setAuth');
    expect(channel?.subscribed).toBe(true);
    expect(channel?.postgresHandlers).toEqual([]);
    expect(channel?.broadcastHandlers.map((handler) => handler.event)).toEqual(['room-changed']);
    // The initial SUBSCRIBED must not double-fire: attach already syncs.
    expect(invalidations).toHaveLength(0);

    channel?.triggerBroadcast({ revision: 4 });
    await waitFor(() => {
      expect(invalidations.length).toBeGreaterThan(0);
    });

    subscription.unsubscribe();
    await waitFor(() => {
      expect(channel?.unsubscribed).toBe(true);
      expect(harness.removedChannels).toContain(`fixed-five:${ROOM_ID}`);
    });
  });

  it('broadcasts a room-changed hint only after accepted mutations', async () => {
    const { harness, transport } = setupTransport();
    const subscription = transport.subscribe(ROOM_ID, () => {});
    await waitFor(() => {
      expect(harness.channels).toHaveLength(1);
    });

    harness.setRpc('fixed_five_command_submit', () => ({
      accepted: true,
      ordinal: 5,
      revision: 6,
    }));
    await transport.submitCommand({
      schemaVersion: 1,
      roomId,
      commandId: commandIdSchema.parse('cmd-hint-1'),
      actorParticipantId: 'p1',
      payload: { kind: 'ready', ready: true },
      expectedRevision: 5,
    });
    expect(harness.broadcastSends).toEqual([
      {
        topic: `fixed-five:${ROOM_ID}`,
        message: {
          type: 'broadcast',
          event: 'room-changed',
          payload: { revision: 6, ordinal: 5 },
        },
      },
    ]);

    harness.setRpc('fixed_five_command_submit', () => ({
      accepted: false,
      rejection_code: 'stale-revision',
      revision: 7,
    }));
    await transport.submitCommand({
      schemaVersion: 1,
      roomId,
      commandId: commandIdSchema.parse('cmd-hint-2'),
      actorParticipantId: 'p2',
      payload: { kind: 'ready', ready: false },
    });
    expect(harness.broadcastSends).toHaveLength(1);

    harness.setRpc('fixed_five_leave', () => true);
    await transport.leave(ROOM_ID, 'p1');
    expect(harness.broadcastSends).toHaveLength(2);
    expect(harness.broadcastSends[1]).toEqual({
      topic: `fixed-five:${ROOM_ID}`,
      message: { type: 'broadcast', event: 'room-changed', payload: {} },
    });
    subscription.unsubscribe();
  });

  it('reports realtime failures and refreshes after a successful rejoin', async () => {
    const { harness, transport } = setupTransport();
    const changed = mock(() => {});
    const failed = mock<(error: Error) => void>(() => {});
    const subscription = transport.subscribe(ROOM_ID, changed, failed);
    await waitFor(() => expect(harness.channels).toHaveLength(1));
    const channel = harness.channels[0];
    channel?.triggerStatus('CHANNEL_ERROR');
    expect(failed).toHaveBeenCalledTimes(1);
    expect(failed.mock.calls[0]?.[0].message).toContain('channel_error');
    changed.mockClear();
    channel?.triggerStatus('SUBSCRIBED');
    expect(changed).toHaveBeenCalledTimes(1);
    subscription.unsubscribe();
  });

  it('invalidates without reading snapshots before session reconciliation', async () => {
    const { harness, transport } = setupTransport();
    const invalidated = mock(() => {});
    const subscription = transport.subscribe(ROOM_ID, invalidated);
    await waitFor(() => expect(harness.channels).toHaveLength(1));
    harness.channels[0]?.triggerBroadcast({});
    harness.channels[0]?.triggerBroadcast({});
    expect(invalidated.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(harness.selectQueries).toHaveLength(0);
    subscription.unsubscribe();
  });

  it('verification, fallback, timeout, and guest removal keep their RPC shapes', async () => {
    const { harness, transport } = setupTransport();
    harness.setRpc('fixed_five_verification_challenge', () => 'challenge-1');
    harness.setRpc('fixed_five_verification_submit', () => ({
      accepted: true,
      receiptId: 'receipt-1',
      revision: 4,
    }));
    harness.setRpc('fixed_five_commit_fallback', () => ({ stored: true, revision: 2 }));
    harness.setRpc('fixed_five_timeout_resolve', () => ({
      accepted: true,
      commandId: 'timeout-cmd',
      ordinal: 7,
      revision: 3,
    }));
    harness.setRpc('fixed_five_guest_remove', () => true);
    seedRoom(harness);

    const challenge = await transport.verificationChallenge(ROOM_ID);
    expect(challenge).toBe('challenge-1');

    const receipt = fixedFiveVerificationReceiptSchema.parse({
      schemaVersion: 1,
      roomId: ROOM_ID,
      rootSeed: 'b'.repeat(32),
      versions,
      challenge,
      participantIds: ['p1', 'p2'],
      commandIds: [],
      gameSeeds: [],
      resultDigest: 'c'.repeat(64),
      receiptDigest: 'd'.repeat(64),
    });
    const submitted = await transport.submitVerification(ROOM_ID, receipt, 3);
    expect(submitted).toEqual({ receiptId: 'receipt-1', revision: 4 });

    const fallback = await transport.commitFallback(
      ROOM_ID,
      'cursor-1',
      { kind: 'ready', ready: true },
      2,
    );
    expect(fallback).toEqual({ stored: true, revision: 2 });

    const timeout = await transport.resolveTimeout(ROOM_ID);
    expect(timeout).toEqual({
      roomId: ROOM_ID as Id,
      commandId: 'timeout-cmd' as CommandId,
      ordinal: 7,
      accepted: true,
      rejectionCode: null,
      revision: 3,
    });

    const snapshot = await transport.removeGuest(ROOM_ID, 'p2');
    expect(snapshot.roomId).toBe(ROOM_ID as Id);

    expect(harness.rpcCalls.map((call) => [call.name, call.args])).toEqual([
      ['fixed_five_verification_challenge', { p_room_id: ROOM_ID }],
      [
        'fixed_five_verification_submit',
        {
          p_room_id: ROOM_ID,
          p_receipt_id: receipt.receiptDigest,
          p_receipt: receipt,
          p_expected_revision: 3,
        },
      ],
      [
        'fixed_five_commit_fallback',
        {
          p_room_id: ROOM_ID,
          p_cursor: 'cursor-1',
          p_payload: { kind: 'ready', ready: true },
          p_expected_revision: 2,
        },
      ],
      ['fixed_five_timeout_resolve', { p_room_id: ROOM_ID }],
      ['fixed_five_guest_remove', { p_room_id: ROOM_ID, p_target: 'p2' }],
    ]);
  });

  it('throws the deployed verification rejection shape when the server rejects a receipt', async () => {
    const { harness, transport } = setupTransport();
    harness.setRpc('fixed_five_verification_submit', () => ({
      accepted: false,
      rejectionCode: 'stale-revision',
      revision: 9,
    }));
    const receipt = fixedFiveVerificationReceiptSchema.parse({
      schemaVersion: 1,
      roomId: ROOM_ID,
      rootSeed: 'b'.repeat(32),
      versions,
      challenge: 'challenge-1',
      participantIds: ['p1', 'p2'],
      commandIds: [],
      gameSeeds: [],
      resultDigest: 'c'.repeat(64),
      receiptDigest: 'd'.repeat(64),
    });
    await expect(transport.submitVerification(ROOM_ID, receipt)).rejects.toMatchObject({
      rejectionCode: 'stale-revision',
      revision: 9,
    });
  });
});

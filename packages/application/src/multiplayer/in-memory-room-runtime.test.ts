import { describe, expect, it } from 'bun:test';
import type { SafeParsedSchema } from './command-admission.ts';
import type { InMemoryRandomSource } from './in-memory-room-store.ts';
import {
  createInMemoryRoomRuntime,
  type InMemoryRoomRuntimeContext,
  type InMemoryRuntimeRecord,
} from './in-memory-room-runtime.ts';

type TestPhase = 'lobby' | 'active' | 'completed' | 'integrity-failed' | 'expired';

interface TestDeadline {
  cursor: string;
  deadlineAt: string;
  participantId: 'p1' | 'p2';
  fallback: null;
  pickOrdinal: number;
}

interface TestSnapshot {
  roomId: string;
  code: string | null;
  phase: TestPhase;
  revision: number;
  deadline: TestDeadline | null;
  members: Array<{ participantId: 'p1' | 'p2'; online: boolean }>;
  successorRoomId: string | null;
  marker: string;
  expiresAt: string;
  createdAt: string;
}

interface TestEvent {
  kind: 'ping';
}

interface TestReceipt {
  challenge: string;
  receiptDigest: string;
  resultDigest: string;
}

interface TestFallback {
  cursor: string;
}

type TestPayload = { kind: 'mark'; marker: string } | { kind: 'spawn' };

interface TestCommand {
  schemaVersion: 1;
  roomId: string;
  commandId: string;
  ordinal: number;
  actorParticipantId: 'p1' | 'p2';
  payload: TestPayload;
}

interface TestCommandReceipt {
  accepted: boolean;
  commandId: string;
  ordinal: number;
  rejectionCode: string | null;
  revision: number;
}

interface TestFields {
  notes: string[];
}

type TestRecord = InMemoryRuntimeRecord<
  TestSnapshot,
  TestEvent,
  TestReceipt,
  TestFallback,
  TestCommand,
  TestFields
>;

interface TestCreateInput {
  marker?: string;
  reject?: boolean;
}

interface TestPrepared {
  marker: string;
}

type TestContext = InMemoryRoomRuntimeContext<
  TestSnapshot,
  TestEvent,
  TestReceipt,
  TestFallback,
  TestCommand,
  TestCommandReceipt,
  TestFields,
  TestCreateInput,
  undefined
>;

const testCodeSchema = {
  parse(value: unknown): string {
    if (typeof value === 'string' && /^[0-9]{4}$/.test(value)) return value;
    throw new Error('invalid test room code');
  },
};

const commandIdSchema: SafeParsedSchema<string> = {
  safeParse: (value) =>
    typeof value === 'string' && value.length > 0
      ? { success: true, data: value }
      : { success: false },
};

const payloadSchema: SafeParsedSchema<TestPayload> = {
  safeParse: (value) => {
    if (typeof value !== 'object' || value === null || !('kind' in value)) {
      return { success: false };
    }
    const kind = (value as { kind: unknown }).kind;
    if (kind === 'mark' || kind === 'spawn') {
      return { success: true, data: value as TestPayload };
    }
    return { success: false };
  },
};

const receiptSchema: SafeParsedSchema<TestReceipt> = {
  safeParse: (value) => {
    if (typeof value !== 'object' || value === null) return { success: false };
    const candidate = value as Partial<TestReceipt>;
    if (
      typeof candidate.challenge === 'string' &&
      typeof candidate.receiptDigest === 'string' &&
      typeof candidate.resultDigest === 'string'
    ) {
      return { success: true, data: candidate as TestReceipt };
    }
    return { success: false };
  },
};

function createTestRuntime(options: {
  clock: () => number;
  random: InMemoryRandomSource;
  retentionMs?: number;
  prepareCreate?: (input: TestCreateInput) => TestPrepared;
  onPrepare?: (input: TestCreateInput) => void;
  onContext?: (context: TestContext) => void;
  complete?: (record: TestRecord, receiptId: string) => { completed: boolean; phase: TestPhase };
  fail?: (record: TestRecord) => { failed: boolean; phase: TestPhase };
  expire?: (record: TestRecord, now: number) => void;
}) {
  return createInMemoryRoomRuntime<
    TestSnapshot,
    TestEvent,
    TestReceipt,
    TestFallback,
    TestCommand,
    TestCommandReceipt,
    TestFields,
    TestCreateInput,
    undefined,
    TestPrepared,
    string
  >({
    clock: options.clock,
    random: options.random,
    profile: {
      roomIdPrefix: 'rt-',
      codeTtlMs: 1_000,
      codeSchema: testCodeSchema,
      challengePrefix: 'test-challenge-',
      challengeBytes: 8,
      codeExhaustedMessage: 'in-memory test: code space exhausted',
      retentionMs: options.retentionMs ?? 10_000,
    },
    prepareCreate: (input) => {
      options.onPrepare?.(input);
      if (input.reject) throw new Error('prepare-create: rejected');
      return options.prepareCreate?.(input) ?? { marker: input.marker ?? 'created' };
    },
    buildRoom: ({ prepared, allocation }) => ({
      snapshot: {
        roomId: allocation.roomId,
        code: allocation.code,
        phase: 'lobby',
        revision: 0,
        deadline: null,
        members: [
          { participantId: 'p1', online: true },
          { participantId: 'p2', online: false },
        ],
        successorRoomId: null,
        marker: prepared.marker,
        expiresAt: allocation.expiresAt,
        createdAt: allocation.createdAt,
      },
      fields: { notes: [] },
    }),
    commands: (ctx) => {
      options.onContext?.(ctx);
      return {
        commandIdSchema,
        accepted: (record) =>
          record.commands.map((entry) => ({
            commandId: entry.commandId,
            actor: entry.actorParticipantId,
            ordinal: entry.ordinal,
          })),
        admissionOrdinal: (command) => command.ordinal,
        payloadSchema: () => payloadSchema,
        codes: {
          'invalid-command-id': 'illegal-move',
          'actor-mismatch': 'membership',
          'payload-mismatch': 'duplicate-command',
          'stale-revision': 'stale-revision',
          'illegal-payload': 'illegal-move',
        },
        rejectionReceipt: (record, commandId, rejectionCode) => ({
          accepted: false,
          commandId,
          ordinal: -1,
          rejectionCode,
          revision: record.snapshot.revision,
        }),
        acceptedReceipt: (record, commandId, ordinal, revision) => ({
          accepted: true,
          commandId,
          ordinal: ordinal ?? -1,
          rejectionCode: null,
          revision,
        }),
        buildCommand: ({ record, commandId, actor, payload, ordinal }) => ({
          schemaVersion: 1,
          roomId: record.snapshot.roomId,
          commandId,
          ordinal,
          actorParticipantId: actor,
          payload,
        }),
        updateSnapshot: ({ record, revision }) => ({ ...record.snapshot, revision }),
        applyPayload: ({ record, payload }) => {
          if (payload.kind === 'spawn') {
            ctx.createRoom({ marker: 'successor' });
            return null;
          }
          record.snapshot = { ...record.snapshot, marker: payload.marker };
          return null;
        },
      };
    },
    mechanics: (ctx) => ({
      markOnline: (snapshot, participantId, online) => ({
        ...snapshot,
        members: snapshot.members.map((member) =>
          member.participantId === participantId ? { ...member, online } : member,
        ),
      }),
      removeGuest: (snapshot, nextCode) => ({ ...snapshot, code: nextCode }),
      syncCommands: (record, afterOrdinal) =>
        record.commands.filter((command) => command.ordinal > afterOrdinal),
      receiptSchema,
      buildFallback: ({ cursor }) => ({ cursor }),
      deadlineAt: (deadline) => deadline.deadlineAt,
      timeoutCommandId: (deadline) => `timeout-${deadline.cursor}`,
      submitTimeout: () => null,
      rematch: {
        phase: 'completed',
        reuseSuccessor: false,
        touch: false,
        create: (record) => {
          const created = ctx.createRoom({ marker: `rematch-${record.snapshot.marker}` });
          return { snapshot: created.snapshot, code: created.code };
        },
      },
    }),
    complete:
      options.complete ??
      ((record) => {
        if (record.snapshot.phase !== 'active') {
          return { completed: false, phase: record.snapshot.phase };
        }
        record.snapshot = { ...record.snapshot, phase: 'completed' };
        return { completed: true, phase: record.snapshot.phase };
      }),
    fail:
      options.fail ??
      ((record) => {
        const phase = record.snapshot.phase;
        if (phase === 'integrity-failed') return { failed: true, phase };
        if (phase === 'completed' || phase === 'expired') return { failed: false, phase };
        record.snapshot = { ...record.snapshot, phase: 'integrity-failed' };
        return { failed: true, phase: record.snapshot.phase };
      }),
    expire:
      options.expire ??
      ((record) => {
        if (record.snapshot.phase === 'expired') return;
        record.snapshot = { ...record.snapshot, phase: 'expired' };
      }),
  });
}

async function submitMark(
  runtime: ReturnType<typeof createTestRuntime>,
  roomId: string,
  commandId: string,
  marker: string,
) {
  return runtime.submitCommand({
    schemaVersion: 1,
    roomId,
    commandId,
    ordinal: 0,
    actorParticipantId: 'p1',
    payload: { kind: 'mark', marker },
  });
}

describe('in-memory room runtime', () => {
  it('validates before claiming a slot and does not consume quota on invalid input', async () => {
    const now = 1_000_000;
    const runtime = createTestRuntime({
      clock: () => now,
      random: { seed: 'runtime-rate-limit' },
      onPrepare: () => undefined,
    });

    for (let index = 0; index < 59; index += 1) {
      await runtime.create({ marker: `room-${String(index)}` });
    }
    await expect(runtime.create({ reject: true })).rejects.toThrow('prepare-create: rejected');
    await expect(runtime.create({ marker: 'last-valid' })).resolves.toBeDefined();
    await expect(runtime.create({ reject: true })).rejects.toThrow('prepare-create: rejected');
    await expect(runtime.create({ marker: 'over-quota' })).rejects.toThrow(
      'rate-limit: too many rooms',
    );
  });

  it('preserves seeded determinism and the room id, code, then seed RNG order', async () => {
    let rngCalls = 0;
    const order: string[] = [];
    const runtime = createTestRuntime({
      clock: () => 2_000_000,
      random: {
        rng: () => {
          rngCalls += 1;
          return 0.5;
        },
      },
      onPrepare: () => order.push('prepare'),
    });
    const created = await runtime.create({ marker: 'rng-order' });
    expect(order).toEqual(['prepare']);
    expect(rngCalls).toBe(29);
    expect(created.code).toBe('5000');
    expect(created.snapshot.roomId).toBe('rt-3k3k3k3k3k3k');
    expect(created.snapshot.createdAt).toBe(new Date(2_000_000).toISOString());
    expect(created.snapshot.expiresAt).toBe(new Date(2_010_000).toISOString());

    async function script() {
      const transport = createTestRuntime({
        clock: () => 5_000_000,
        random: { seed: 'deterministic-runtime' },
      });
      const room = await transport.create({ marker: 'deterministic' });
      const receipt = await submitMark(transport, room.snapshot.roomId, 'mark-1', 'marked');
      return { room, receipt, snapshot: await transport.snapshot(room.snapshot.roomId) };
    }
    expect(await script()).toEqual(await script());
  });

  it('registers the base record fields and merged mode fields in the store', async () => {
    const now = 3_000_000;
    let ctx: TestContext | undefined;
    const runtime = createTestRuntime({
      clock: () => now,
      random: { seed: 'runtime-record' },
      onContext: (context) => {
        ctx = context;
      },
    });
    const created = await runtime.create({ marker: 'record-shape' });
    const context = ctx;
    if (!context) throw new Error('runtime context was not captured');
    const record = context.store.require(created.snapshot.roomId);
    expect(context.store.find(created.snapshot.roomId)).toBe(record);
    expect(record.snapshot).toBe(created.snapshot);
    expect(record.code).toBe(created.code);
    expect(record.codeExpiresAt).toBe(now + 1_000);
    expect(record.updatedAt).toBe(now);
    expect(record.commandIds).toEqual(new Set());
    expect(record.commands).toEqual([]);
    expect(record.commandRevisions).toEqual([]);
    expect(record.payloadHashes).toEqual(new Map());
    expect(record.subscribers).toEqual(new Set());
    expect(record.transientSubscribers).toEqual(new Set());
    expect(record.verificationChallenge).toBeNull();
    expect(record.receipts).toEqual(new Map());
    expect(record.fallback).toBeNull();
    expect(record.notes).toEqual([]);
    expect(record).not.toHaveProperty('expiresAt');
    expect((await runtime.preview(created.code)).roomId).toBe(created.snapshot.roomId);
    const resumed = await runtime.resume(created.snapshot.roomId);
    expect(resumed.membership).toEqual({
      roomId: created.snapshot.roomId,
      participantId: 'p1',
      code: created.code,
    });
  });

  it('emits lifecycle changes only when the snapshot changes', async () => {
    let now = 4_000_000;
    const runtime = createTestRuntime({
      clock: () => now,
      random: { seed: 'runtime-lifecycle' },
      complete: (record, receiptId) => {
        const phase = record.snapshot.phase;
        if (receiptId === 'touch-only') {
          record.updatedAt = now;
          return { completed: true, phase };
        }
        record.snapshot = { ...record.snapshot, phase: 'completed' };
        return { completed: true, phase: record.snapshot.phase };
      },
    });
    const created = await runtime.create({ marker: 'lifecycle' });
    const roomId = created.snapshot.roomId;
    const phases: string[] = [];
    const subscription = runtime.subscribe(roomId, (snapshot: TestSnapshot) => {
      phases.push(snapshot.phase);
    });

    now += 10;
    expect(await runtime.complete(roomId, 'touch-only')).toEqual({
      completed: true,
      phase: 'lobby',
    });
    expect(phases).toEqual([]);
    expect((await runtime.snapshot(roomId)).revision).toBe(0);

    expect(await runtime.fail(roomId)).toEqual({ failed: true, phase: 'integrity-failed' });
    expect(phases).toEqual(['integrity-failed']);
    expect(await runtime.fail(roomId)).toEqual({ failed: true, phase: 'integrity-failed' });
    expect(phases).toEqual(['integrity-failed']);

    expect(await runtime.complete(roomId, 'real-change')).toEqual({
      completed: true,
      phase: 'completed',
    });
    expect(phases).toEqual(['integrity-failed', 'completed']);
    subscription.unsubscribe();
  });

  it('prunes codes and expires each due room exactly once', async () => {
    let now = 5_000_000;
    const runtime = createTestRuntime({
      clock: () => now,
      random: { seed: 'runtime-expiry' },
    });
    const created = await runtime.create({ marker: 'expiry' });
    const roomId = created.snapshot.roomId;
    const emissions: string[] = [];
    runtime.subscribe(roomId, (snapshot: TestSnapshot) => {
      emissions.push(snapshot.phase);
    });

    now += 1_001;
    expect(await runtime.expireRooms()).toEqual([]);
    await expect(runtime.preview(created.code)).rejects.toThrow('invalid-code');
    expect(emissions).toEqual([]);

    now = Date.parse(created.snapshot.expiresAt);
    const expired = await runtime.expireRooms();
    expect(expired).toHaveLength(1);
    expect(expired[0]?.roomId).toBe(roomId);
    expect(expired[0]?.phase).toBe('expired');
    const record = (await runtime.resume(roomId)).snapshot;
    expect(record.phase).toBe('expired');
    expect(emissions).toEqual(['expired']);
    expect(await runtime.expireRooms()).toEqual([]);
    now += 1_000;
    expect(await runtime.expireRooms()).toEqual([]);
    expect(emissions).toEqual(['expired']);
  });

  it('registers a successor created synchronously through createRoom', async () => {
    let now = 6_000_000;
    let ctx: TestContext | undefined;
    const runtime = createTestRuntime({
      clock: () => now,
      random: { seed: 'runtime-successor' },
      onContext: (context) => {
        ctx = context;
      },
    });
    const parent = await runtime.create({ marker: 'parent' });
    const context = ctx;
    if (!context) throw new Error('runtime context was not captured');

    const receipt = await runtime.submitCommand({
      schemaVersion: 1,
      roomId: parent.snapshot.roomId,
      commandId: 'spawn-successor',
      ordinal: 0,
      actorParticipantId: 'p1',
      payload: { kind: 'spawn' },
    });
    expect(receipt.accepted).toBe(true);

    const records = [...context.store.all()];
    expect(records).toHaveLength(2);
    const successor = records.find((record) => record.snapshot.roomId !== parent.snapshot.roomId);
    if (!successor) throw new Error('successor room was not registered');
    const successorId = successor.snapshot.roomId;
    expect(successor.snapshot.marker).toBe('successor');
    expect(successor.snapshot.phase).toBe('lobby');
    expect(context.store.find(successorId)).toBe(successor);
    expect(successor.snapshot.code).not.toBeNull();
    if (successor.snapshot.code === null) throw new Error('successor room has no code');
    expect((await runtime.preview(successor.snapshot.code)).roomId).toBe(successorId);

    now = Date.parse(successor.snapshot.expiresAt);
    const expired = await runtime.expireRooms();
    expect(expired.map((snapshot) => snapshot.roomId).sort()).toEqual(
      [parent.snapshot.roomId, successorId].sort(),
    );
  });
});

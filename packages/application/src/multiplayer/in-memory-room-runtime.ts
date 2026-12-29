import type {
  AcceptedCommandIdentity,
  CommandAdmissionReason,
  CommandRejectionCodes,
  SafeParsedSchema,
} from './command-admission.ts';
import { decideCommandAdmission, rememberAcceptedCommand } from './command-admission.ts';
import type {
  InMemoryRandomSource,
  InMemoryRoomRecord,
  InMemoryRoomSnapshot,
  InMemoryRoomStore,
} from './in-memory-room-store.ts';
import { createInMemoryRoomStore } from './in-memory-room-store.ts';
import {
  allocateInMemoryRoom,
  baseRoomRecord,
  createRoomTransportMechanics,
  type InMemoryTransportMechanicsOptions,
  type RoomParticipantId,
} from './in-memory-transport-support.ts';

export interface InMemoryCommandRoom<
  TSnapshot extends { roomId: string; revision: number },
  TCommand,
> {
  snapshot: TSnapshot;
  commands: TCommand[];
  commandRevisions: number[];
  commandIds: Set<string>;
  payloadHashes: Map<string, string>;
  updatedAt: number;
}

export type InMemoryOutboundCommand<TCommandId extends string, TParticipantId extends string> = {
  schemaVersion?: number;
  roomId: string;
  commandId: TCommandId;
  actorParticipantId: TParticipantId;
  payload: unknown;
  ordinal?: number;
  expectedRevision?: number;
};

export interface InMemoryCommandRouterOptions<
  TSnapshot extends { roomId: string; revision: number },
  TParticipantId extends string,
  TCommandId extends string,
  TCommand extends { commandId: string },
  TPayload,
  TOutReceipt,
  TRejectionCode extends string,
  TRecord extends InMemoryCommandRoom<TSnapshot, TCommand>,
> {
  store: { require(roomId: string): TRecord; emit(record: TRecord): void };
  clock: () => number;
  commandIdSchema: SafeParsedSchema<TCommandId>;
  accepted: (record: TRecord) => readonly AcceptedCommandIdentity[];
  admissionOrdinal?: (
    command: InMemoryOutboundCommand<TCommandId, TParticipantId>,
  ) => number | undefined;
  payloadSchema: (
    record: TRecord,
    command: InMemoryOutboundCommand<TCommandId, TParticipantId>,
  ) => SafeParsedSchema<TPayload>;
  codes: CommandRejectionCodes<TRejectionCode>;
  maxPayloadBytes?: number;
  rejectionReceipt: (record: TRecord, commandId: TCommandId, code: TRejectionCode) => TOutReceipt;
  acceptedReceipt: (
    record: TRecord,
    commandId: TCommandId,
    ordinal: number | undefined,
    revision: number,
  ) => TOutReceipt;
  onAdmissionRejected?: (input: {
    record: TRecord;
    command: InMemoryOutboundCommand<TCommandId, TParticipantId>;
    reason: CommandAdmissionReason;
    code: TRejectionCode;
  }) => TOutReceipt | null;
  applyPayload: (input: {
    record: TRecord;
    command: InMemoryOutboundCommand<TCommandId, TParticipantId>;
    commandId: TCommandId;
    actor: TParticipantId;
    payload: TPayload;
    payloadHash: string;
    ordinal: number;
  }) => TRejectionCode | null;
  buildCommand: (input: {
    record: TRecord;
    command: InMemoryOutboundCommand<TCommandId, TParticipantId>;
    commandId: TCommandId;
    actor: TParticipantId;
    payload: TPayload;
    ordinal: number;
  }) => TCommand;
  updateSnapshot: (input: { record: TRecord; command: TCommand; revision: number }) => TSnapshot;
  afterSnapshot?: (input: { record: TRecord; command: TCommand; revision: number }) => void;
  afterAccepted?: (input: { record: TRecord; command: TCommand; revision: number }) => void;
}

export function createRoomCommandRouter<
  TSnapshot extends { roomId: string; revision: number },
  TParticipantId extends string,
  TCommandId extends string,
  TCommand extends { commandId: string },
  TPayload,
  TOutReceipt,
  TRejectionCode extends string,
  TRecord extends InMemoryCommandRoom<TSnapshot, TCommand>,
>(
  options: InMemoryCommandRouterOptions<
    TSnapshot,
    TParticipantId,
    TCommandId,
    TCommand,
    TPayload,
    TOutReceipt,
    TRejectionCode,
    TRecord
  >,
): (command: InMemoryOutboundCommand<TCommandId, TParticipantId>) => TOutReceipt {
  return (command) => {
    const record = options.store.require(command.roomId);
    const admission = decideCommandAdmission({
      commandId: command.commandId,
      actor: command.actorParticipantId,
      payload: command.payload,
      expectedRevision: command.expectedRevision,
      revision: record.snapshot.revision,
      ordinal: options.admissionOrdinal?.(command),
      accepted: options.accepted(record),
      payloadHashOf: (id) => record.payloadHashes.get(id),
      payloadSchema: options.payloadSchema(record, command),
      commandIdSchema: options.commandIdSchema,
      codes: options.codes,
      ...(options.maxPayloadBytes === undefined
        ? {}
        : { maxPayloadBytes: options.maxPayloadBytes }),
    });
    if (admission.kind === 'rejected') {
      const special = options.onAdmissionRejected?.({
        record,
        command,
        reason: admission.reason,
        code: admission.code,
      });
      if (special !== null && special !== undefined) return special;
      return options.rejectionReceipt(record, command.commandId, admission.code);
    }
    if (admission.kind === 'replayed') {
      return options.acceptedReceipt(
        record,
        admission.commandId,
        admission.ordinal ?? -1,
        record.snapshot.revision,
      );
    }
    const ordinal = record.commands.length;
    const rejection = options.applyPayload({
      record,
      command,
      commandId: admission.commandId,
      actor: command.actorParticipantId,
      payload: admission.payload,
      payloadHash: admission.payloadHash,
      ordinal,
    });
    if (rejection !== null) {
      return options.rejectionReceipt(record, admission.commandId, rejection);
    }
    const stored = options.buildCommand({
      record,
      command,
      commandId: admission.commandId,
      actor: command.actorParticipantId,
      payload: admission.payload,
      ordinal,
    });
    const revision = record.snapshot.revision + 1;
    record.commands.push(stored);
    record.commandRevisions.push(revision);
    rememberAcceptedCommand(record, admission.commandId, admission.payloadHash);
    record.snapshot = options.updateSnapshot({ record, command: stored, revision });
    options.afterSnapshot?.({ record, command: stored, revision });
    record.updatedAt = options.clock();
    options.afterAccepted?.({ record, command: stored, revision });
    options.store.emit(record);
    return options.acceptedReceipt(record, admission.commandId, ordinal, revision);
  };
}

export type InMemoryRuntimeSnapshot = InMemoryRoomSnapshot & {
  members: Array<{ participantId: RoomParticipantId; online: boolean }>;
  successorRoomId: string | null;
};

export type InMemoryRuntimeRecord<
  Snapshot extends InMemoryRoomSnapshot,
  Event,
  Receipt extends { challenge: string; receiptDigest: string },
  Fallback extends { cursor: string },
  Command,
  Fields extends object,
> = InMemoryRoomRecord<Snapshot, Event, Receipt, Fallback> &
  InMemoryCommandRoom<Snapshot, Command> &
  Fields;

export type InMemoryRoomAllocation = ReturnType<typeof allocateInMemoryRoom>;

export interface InMemoryRoomCreateResult<Snapshot extends InMemoryRoomSnapshot> {
  snapshot: Snapshot;
  code: string;
  membership: { roomId: Snapshot['roomId']; participantId: 'p1'; code: string };
}

export interface InMemoryRoomRuntimeProfile<Snapshot> {
  roomIdPrefix: string;
  codeTtlMs: number;
  codeSchema: { parse(value: unknown): string };
  challengePrefix: string;
  challengeBytes: number;
  codeExhaustedMessage: string;
  retentionMs: number;
  clearCode?: (snapshot: Snapshot) => Snapshot;
}

type CommandPayloadOf<Command> = Command extends { payload: infer Payload } ? Payload : never;
type CommandIdOf<Command> = Command extends { commandId: infer CommandId extends string }
  ? CommandId
  : string;

export interface InMemoryRoomRuntimeContext<
  Snapshot extends InMemoryRuntimeSnapshot,
  Event,
  Receipt extends { challenge: string; receiptDigest: string },
  Fallback extends { cursor: string },
  Command extends { commandId: string; payload: unknown },
  CommandReceipt,
  Fields extends object,
  CreateInput,
  CreateContext,
> {
  store: InMemoryRoomStore<
    Snapshot,
    Event,
    Receipt,
    Fallback,
    InMemoryRuntimeRecord<Snapshot, Event, Receipt, Fallback, Command, Fields>
  >;
  clock: () => number;
  createRoom: (input: CreateInput, context?: CreateContext) => InMemoryRoomCreateResult<Snapshot>;
  submitCommand: (
    command: InMemoryOutboundCommand<CommandIdOf<Command>, RoomParticipantId>,
  ) => CommandReceipt;
}

export interface InMemoryRoomRuntimeDefinitions<
  Snapshot extends InMemoryRuntimeSnapshot,
  Event,
  Receipt extends { challenge: string; receiptDigest: string },
  Fallback extends { cursor: string },
  Command extends { commandId: string; payload: unknown },
  CommandReceipt,
  Fields extends object,
  CreateInput,
  CreateContext,
  Prepared,
  RejectionCode extends string,
> {
  clock: () => number;
  random: InMemoryRandomSource;
  profile: InMemoryRoomRuntimeProfile<Snapshot>;
  prepareCreate: (input: CreateInput, context?: CreateContext) => Prepared;
  buildRoom: (input: {
    prepared: Prepared;
    allocation: InMemoryRoomAllocation;
    context?: CreateContext;
  }) => { snapshot: Snapshot; fields: Fields };
  commands: (
    ctx: InMemoryRoomRuntimeContext<
      Snapshot,
      Event,
      Receipt,
      Fallback,
      Command,
      CommandReceipt,
      Fields,
      CreateInput,
      CreateContext
    >,
  ) => Omit<
    InMemoryCommandRouterOptions<
      Snapshot,
      RoomParticipantId,
      CommandIdOf<Command>,
      Command,
      CommandPayloadOf<Command>,
      CommandReceipt,
      RejectionCode,
      InMemoryRuntimeRecord<Snapshot, Event, Receipt, Fallback, Command, Fields>
    >,
    'store' | 'clock'
  >;
  mechanics: (
    ctx: InMemoryRoomRuntimeContext<
      Snapshot,
      Event,
      Receipt,
      Fallback,
      Command,
      CommandReceipt,
      Fields,
      CreateInput,
      CreateContext
    >,
  ) => Omit<
    InMemoryTransportMechanicsOptions<
      Snapshot,
      Event,
      Receipt,
      Fallback,
      InMemoryRuntimeRecord<Snapshot, Event, Receipt, Fallback, Command, Fields>,
      Command,
      CommandPayloadOf<Command>,
      CommandReceipt,
      string
    >,
    'store' | 'clock'
  >;
  complete?: (
    record: InMemoryRuntimeRecord<Snapshot, Event, Receipt, Fallback, Command, Fields>,
    receiptId: string,
  ) => { completed: boolean; phase: Snapshot['phase'] };
  fail?: (record: InMemoryRuntimeRecord<Snapshot, Event, Receipt, Fallback, Command, Fields>) => {
    failed: boolean;
    phase: Snapshot['phase'];
  };
  expire?: (
    record: InMemoryRuntimeRecord<Snapshot, Event, Receipt, Fallback, Command, Fields>,
    now: number,
  ) => void;
}

export function createInMemoryRoomRuntime<
  Snapshot extends InMemoryRuntimeSnapshot,
  Event,
  Receipt extends { challenge: string; receiptDigest: string },
  Fallback extends { cursor: string },
  Command extends { commandId: string; payload: unknown },
  CommandReceipt,
  Fields extends object,
  CreateInput,
  CreateContext,
  Prepared,
  RejectionCode extends string,
>(
  definitions: InMemoryRoomRuntimeDefinitions<
    Snapshot,
    Event,
    Receipt,
    Fallback,
    Command,
    CommandReceipt,
    Fields,
    CreateInput,
    CreateContext,
    Prepared,
    RejectionCode
  >,
) {
  type RecordType = InMemoryRuntimeRecord<Snapshot, Event, Receipt, Fallback, Command, Fields>;
  type OutboundCommand = InMemoryOutboundCommand<CommandIdOf<Command>, RoomParticipantId>;
  type RuntimeContext = InMemoryRoomRuntimeContext<
    Snapshot,
    Event,
    Receipt,
    Fallback,
    Command,
    CommandReceipt,
    Fields,
    CreateInput,
    CreateContext
  >;

  const clock = definitions.clock;
  const { profile } = definitions;
  const store = createInMemoryRoomStore<Snapshot, Event, Receipt, Fallback, RecordType>({
    clock,
    random: definitions.random,
    roomIdPrefix: profile.roomIdPrefix,
    codeTtlMs: profile.codeTtlMs,
    codeSchema: profile.codeSchema,
    challengePrefix: profile.challengePrefix,
    challengeBytes: profile.challengeBytes,
    codeExhaustedMessage: profile.codeExhaustedMessage,
    ...(profile.clearCode ? { clearCode: profile.clearCode } : {}),
  });
  const expiresAtByRoom = new Map<string, number>();

  const createRoom = (
    input: CreateInput,
    context?: CreateContext,
  ): InMemoryRoomCreateResult<Snapshot> => {
    const prepared = definitions.prepareCreate(input, context);
    const claimedNow = store.claimCreateSlot();
    const allocation = allocateInMemoryRoom(store, profile.retentionMs, claimedNow);
    const { snapshot, fields } = definitions.buildRoom({ prepared, allocation, context });
    const record = {
      ...baseRoomRecord<Snapshot, Event, Receipt, Fallback>({
        snapshot,
        code: allocation.code,
        codeExpiresAt: allocation.codeExpiresAt,
        now: allocation.now,
      }),
      commands: [] as Command[],
      commandRevisions: [] as number[],
      payloadHashes: new Map<string, string>(),
      ...fields,
    } as RecordType;
    store.add(allocation.roomId, record);
    expiresAtByRoom.set(allocation.roomId, Date.parse(allocation.expiresAt));
    return {
      snapshot,
      code: allocation.code,
      membership: {
        roomId: allocation.roomId as Snapshot['roomId'],
        participantId: 'p1',
        code: allocation.code,
      },
    };
  };

  let applyCommand: (command: OutboundCommand) => CommandReceipt = () => {
    throw new Error('in-memory room runtime: command router is not initialized');
  };
  const runtimeContext: RuntimeContext = {
    store,
    clock,
    createRoom,
    submitCommand: (command) => applyCommand(command),
  };
  applyCommand = createRoomCommandRouter<
    Snapshot,
    RoomParticipantId,
    CommandIdOf<Command>,
    Command,
    CommandPayloadOf<Command>,
    CommandReceipt,
    RejectionCode,
    RecordType
  >({
    ...definitions.commands(runtimeContext),
    store,
    clock,
  });
  const mechanics = createRoomTransportMechanics<
    Snapshot,
    Event,
    Receipt,
    Fallback,
    RecordType,
    Command,
    CommandPayloadOf<Command>,
    CommandReceipt,
    string
  >({
    ...definitions.mechanics(runtimeContext),
    store,
    clock,
  });

  return {
    ...mechanics,
    async create(input: CreateInput, context?: CreateContext) {
      await Promise.resolve();
      return createRoom(input, context);
    },
    async submitCommand(command: OutboundCommand) {
      await Promise.resolve();
      return applyCommand(command);
    },
    async snapshot(roomId: string) {
      await Promise.resolve();
      return store.require(roomId).snapshot;
    },
    async complete(
      roomId: string,
      receiptId: string,
    ): Promise<{ completed: boolean; phase: Snapshot['phase'] }> {
      await Promise.resolve();
      const record = store.require(roomId);
      const previous = record.snapshot;
      const result: { completed: boolean; phase: Snapshot['phase'] } = definitions.complete
        ? definitions.complete(record, receiptId)
        : { completed: false, phase: record.snapshot.phase };
      if (record.snapshot !== previous) store.emit(record);
      return result;
    },
    async fail(roomId: string): Promise<{ failed: boolean; phase: Snapshot['phase'] }> {
      await Promise.resolve();
      const record = store.require(roomId);
      const previous = record.snapshot;
      const result: { failed: boolean; phase: Snapshot['phase'] } = definitions.fail
        ? definitions.fail(record)
        : { failed: false, phase: record.snapshot.phase };
      if (record.snapshot !== previous) store.emit(record);
      return result;
    },
    async expireRooms() {
      await Promise.resolve();
      const now = clock();
      const expired: Snapshot[] = [];
      store.pruneExpiredCodes();
      for (const [roomId, expiresAt] of [...expiresAtByRoom.entries()]) {
        if (expiresAt > now) continue;
        expiresAtByRoom.delete(roomId);
        const record = store.find(roomId);
        if (!record) continue;
        const previous = record.snapshot;
        definitions.expire?.(record, now);
        if (record.snapshot !== previous) {
          record.updatedAt = now;
          store.emit(record);
          expired.push(record.snapshot);
        }
      }
      return expired;
    },
  };
}

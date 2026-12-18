import {
  FIXED_FIVE_CODE_TTL_MS,
  FIXED_FIVE_DUEL_BROADCAST_MS,
  FIXED_FIVE_ENVELOPE_MAX_BYTES,
  FIXED_FIVE_MULTIPLAYER_VERSION,
  FIXED_FIVE_ROOM_SCHEMA_VERSION,
  fixedFiveCommandPayloadSchema,
  fixedFiveCommandSchema,
  fixedFiveRoomCodeSchema,
  fixedFiveTimeoutMsForMode,
  fixedFiveVerificationReceiptSchema,
  type FixedFiveCommand,
  type FixedFiveCommandPayload,
  type FixedFiveCommandReceipt,
  type FixedFiveMultiplayerTransport,
  type FixedFiveParticipantId,
  type FixedFiveRoomMembership,
  type FixedFiveRoomSettings,
  type FixedFiveRoomSnapshot,
  type FixedFiveVerificationReceipt,
  commandIdSchema,
  contentHashSchema,
} from '@hoop-rush/data-contracts';
import {
  createInMemoryRoomStore,
  type InMemoryRoomRecord,
} from '../multiplayer/in-memory-room-store.ts';
import {
  allocateInMemoryRoom,
  baseRoomRecord,
  commandReceipt,
  createRoomTransportMechanics,
  nowIso,
  otherParticipantId,
  patchMember,
} from '../multiplayer/in-memory-transport-support.ts';
import {
  type CommandRejectionCodes,
  type SafeParsedSchema,
} from '../multiplayer/command-admission.ts';
import { isDuelBroadcastRoom, isShared82BroadcastRoom } from './room-capabilities.ts';
import {
  autopickFallback,
  createRoomCommandRouter,
  emptyGameVotes,
  recordGameConfirmation,
  recordGameProposal,
  verifiedGameResult,
  type InMemoryCommandRoom,
  type InMemoryFallbackCommitment,
  type InMemoryGameVotes,
} from '../multiplayer/in-memory-series-room.ts';

/**
 * Fixed Five's published rejection codes, mapped from the shared admission
 * reasons. The 'invalid-command-id', 'actor-mismatch', and 'payload-mismatch'
 * spellings exist in Fixed Five's error-code enum but are unreachable today:
 * invalid identities fail the full-envelope check as 'illegal-move', and a
 * duplicate command ID replays the original receipt regardless of actor or
 * payload (see `applyCommand`). Milestone 3 owns normalizing those
 * divergences deliberately.
 */
const FIXED_FIVE_REJECTION_CODES: CommandRejectionCodes = {
  'invalid-command-id': 'illegal-move',
  'payload-too-large': 'payload-too-large',
  'actor-mismatch': 'membership',
  'payload-mismatch': 'duplicate-command',
  'stale-revision': 'stale-revision',
  'illegal-payload': 'illegal-move',
};

/**
 * Fixed Five validates command identity inside its full-envelope schema, after
 * the size, duplicate, and revision checks; that precedence is its published
 * order. Identity admission is therefore pass-through here, and the envelope
 * adapter in `applyCommand` rejects invalid identities at the payload step,
 * exactly as the hand-rolled checks did.
 */
const fixedFiveCommandIdSchema: SafeParsedSchema<FixedFiveCommand['commandId']> = {
  safeParse: (value) => ({ success: true, data: value as FixedFiveCommand['commandId'] }),
};

function isSandboxSnakeRoom(settings: FixedFiveRoomSettings): boolean {
  return (
    settings.mode === 'sandbox-shared-82' ||
    (settings.mode === 'duel' && settings.sourceMode === 'sandbox')
  );
}
function isRepositionAwareRoom(settings: FixedFiveRoomSettings): boolean {
  return settings.versions.multiplayerVersion === FIXED_FIVE_MULTIPLAYER_VERSION;
}
function shared82DraftReady(record: RoomRecord): boolean {
  if (record.snapshot.phase === 'simulating') return true;
  if (record.snapshot.settings.mode === 'classic-shared-82') {
    return (
      record.commands.filter((command) =>
        ['classic-pick', 'timeout-autopick'].includes(command.payload.kind),
      ).length >= 10
    );
  }
  const locked = new Set(
    record.commands
      .filter((command) => command.payload.kind === 'sandbox-lock')
      .map((command) => command.actorParticipantId),
  );
  return locked.size === 2;
}
function duelHomeForGame(gameNumber: number): FixedFiveParticipantId {
  return gameNumber % 2 === 1 ? 'p1' : 'p2';
}
function sandboxPicker(rootSeed: string, pickOrdinal: number): FixedFiveParticipantId {
  const first = Number.parseInt(rootSeed.slice(0, 2), 16) % 2 === 0 ? 'p1' : 'p2';
  const other = first === 'p1' ? 'p2' : 'p1';
  const roundFirst = Math.floor(pickOrdinal / 2) % 2 === 0 ? first : other;
  return pickOrdinal % 2 === 0 ? roundFirst : roundFirst === 'p1' ? 'p2' : 'p1';
}
function sandboxPickerForSnapshot(
  snapshot: FixedFiveRoomSnapshot,
  pickOrdinal: number,
): FixedFiveParticipantId {
  if (!snapshot.rootSeed) throw new Error('sandbox snake room is missing a root seed');
  return sandboxPicker(snapshot.rootSeed, pickOrdinal);
}
type FixedFiveOutboundCommand = Omit<FixedFiveCommand, 'ordinal'> & {
  ordinal?: number;
  expectedRevision?: number;
};

interface RoomRecord
  extends
    InMemoryRoomRecord<
      FixedFiveRoomSnapshot,
      never,
      FixedFiveVerificationReceipt,
      InMemoryFallbackCommitment<FixedFiveCommandPayload>
    >,
    InMemoryCommandRoom<FixedFiveRoomSnapshot, FixedFiveCommand> {
  gameState: InMemoryGameVotes;
}
export function createInMemoryFixedFiveTransport(options: {
  clock: () => number;
  random: { seed: string } | { rng: () => number } | { bytes: (length: number) => Uint8Array };
}): FixedFiveMultiplayerTransport {
  const clock = options.clock;
  const store = createInMemoryRoomStore<
    FixedFiveRoomSnapshot,
    never,
    FixedFiveVerificationReceipt,
    InMemoryFallbackCommitment<FixedFiveCommandPayload>,
    RoomRecord
  >({
    clock,
    random: options.random,
    roomIdPrefix: 'ff-',
    codeTtlMs: FIXED_FIVE_CODE_TTL_MS,
    codeSchema: fixedFiveRoomCodeSchema,
    challengePrefix: 'ff-challenge-',
    challengeBytes: 24,
    codeExhaustedMessage: 'in-memory fixed-five: code space exhausted',
    clearCode: (snapshot) =>
      snapshot.codeActive ? { ...snapshot, codeActive: false, code: null } : snapshot,
  });
  function touchDeadline(record: RoomRecord, payload: FixedFiveCommandPayload): void {
    const { snapshot } = record;
    const sandboxSnake = isSandboxSnakeRoom(snapshot.settings);
    const current = snapshot.deadline;
    if (payload.kind === 'start') {
      const participant = sandboxSnake ? sandboxPickerForSnapshot(snapshot, 0) : 'p1';
      record.snapshot = {
        ...snapshot,
        phase: 'drafting',
        deadline: {
          roomId: snapshot.roomId,
          cursor: 't0',
          participantId: participant,
          deadlineAt: new Date(
            clock() + fixedFiveTimeoutMsForMode(snapshot.settings.mode),
          ).toISOString(),
          fallback: null,
          pickOrdinal: 0,
        },
      };
      return;
    }
    if (
      current &&
      (payload.kind === 'timeout-autopick' || (sandboxSnake && payload.kind === 'sandbox-place'))
    ) {
      const nextOrdinal = current.pickOrdinal + 1;
      record.snapshot = {
        ...snapshot,
        deadline:
          nextOrdinal >= 10
            ? null
            : {
                roomId: snapshot.roomId,
                cursor: `t${String(nextOrdinal)}`,
                participantId: sandboxSnake
                  ? sandboxPickerForSnapshot(snapshot, nextOrdinal)
                  : current.participantId === 'p1'
                    ? 'p2'
                    : 'p1',
                deadlineAt: new Date(
                  clock() + fixedFiveTimeoutMsForMode(snapshot.settings.mode),
                ).toISOString(),
                fallback: null,
                pickOrdinal: nextOrdinal,
              },
      };
      return;
    }
  }
  function isDuelPickPayload(payload: FixedFiveCommandPayload): boolean {
    return (
      payload.kind === 'duel-claim' ||
      payload.kind === 'classic-pick' ||
      payload.kind === 'sandbox-place' ||
      payload.kind === 'timeout-autopick'
    );
  }
  function duelDraftPickCount(commands: FixedFiveCommand[]): number {
    return commands.filter((command) => isDuelPickPayload(command.payload)).length;
  }
  function initializeDuelSeries(record: RoomRecord): void {
    record.snapshot = {
      ...record.snapshot,
      phase: 'preparing-game',
      series: { games: [], p1Wins: 0, p2Wins: 0, currentGameNumber: 1, champion: null },
      broadcast: null,
      deadline: null,
      members: record.snapshot.members.map((member) => ({ ...member, nextGameReady: null })),
    };
    record.gameState = emptyGameVotes();
  }
  let pendingBroadcast: ((record: RoomRecord, command: FixedFiveCommand) => void) | null = null;

  function planBroadcastCommand(
    record: RoomRecord,
    command: {
      actorParticipantId: FixedFiveParticipantId;
      payload: FixedFiveCommandPayload;
    },
  ): string | null {
    pendingBroadcast = null;
    const payload = command.payload;
    const broadcastKind =
      payload.kind === 'ready-next-game' ||
      payload.kind === 'broadcast-start' ||
      payload.kind === 'propose-game-result' ||
      payload.kind === 'confirm-game-result';
    if (!broadcastKind) return null;
    const phase = record.snapshot.phase;
    if (isShared82BroadcastRoom(record.snapshot.settings)) {
      if (payload.kind === 'ready-next-game') return 'illegal-move';
      const progress = record.snapshot.seasonBroadcast;
      if (payload.kind === 'broadcast-start') {
        if (record.snapshot.broadcast?.gameNumber === payload.gameNumber) return null;
        if (!shared82DraftReady(record)) return 'phase';
        const eligible = payload.eligibleGameNumbers;
        if (!eligible) return 'illegal-move';
        for (let index = 1; index < eligible.length; index += 1) {
          const previous = eligible[index - 1];
          const current = eligible[index];
          if (previous === undefined || current === undefined || previous >= current) {
            return 'illegal-move';
          }
        }
        if (eligible.length === 0) return 'illegal-move';
        if (
          progress &&
          (progress.eligibleGameNumbers.length !== eligible.length ||
            progress.eligibleGameNumbers.some((number, index) => number !== eligible[index]))
        ) {
          return 'illegal-move';
        }
        const lastCompleted = progress?.lastCompletedGameNumber ?? null;
        const next = eligible.find((number) => lastCompleted === null || number > lastCompleted);
        if (next !== payload.gameNumber) return 'turn';
        const gameNumber = payload.gameNumber;
        pendingBroadcast = (current) => {
          const eligibleGameNumbers =
            current.snapshot.seasonBroadcast?.eligibleGameNumbers ?? eligible;
          current.snapshot = {
            ...current.snapshot,
            phase: 'broadcasting',
            broadcast: {
              gameNumber,
              startedAtIso: nowIso(clock),
              durationMs: FIXED_FIVE_DUEL_BROADCAST_MS,
            },
            seasonBroadcast: {
              eligibleGameNumbers,
              lastCompletedGameNumber:
                current.snapshot.seasonBroadcast?.lastCompletedGameNumber ?? null,
            },
          };
        };
        return null;
      }
      if (
        (phase !== 'broadcasting' && phase !== 'game-results') ||
        record.snapshot.broadcast?.gameNumber !== payload.gameNumber ||
        progress === null
      ) {
        return 'phase';
      }
      const actor = command.actorParticipantId;
      if (payload.kind === 'propose-game-result') {
        pendingBroadcast = (current) => {
          recordGameProposal(current.gameState, actor, payload);
          current.snapshot = { ...current.snapshot, phase: 'game-results' };
        };
        return null;
      }
      const matching = Object.values(record.gameState.proposals).some(
        (proposal) =>
          proposal.gameNumber === payload.gameNumber &&
          proposal.resultDigest === payload.resultDigest,
      );
      if (!matching) return 'illegal-move';
      pendingBroadcast = (current) => {
        recordGameConfirmation(current.gameState, actor, payload);
        const confirmed = verifiedGameResult(current.gameState);
        if (!confirmed) return;
        const seasonBroadcast = current.snapshot.seasonBroadcast;
        if (!seasonBroadcast) return;
        current.snapshot = {
          ...current.snapshot,
          phase: 'simulating',
          broadcast: null,
          seasonBroadcast: {
            ...seasonBroadcast,
            lastCompletedGameNumber: confirmed.gameNumber,
          },
        };
        current.gameState = emptyGameVotes();
      };
      return null;
    }
    if (!isDuelBroadcastRoom(record.snapshot.settings)) return 'illegal-move';
    const series = record.snapshot.series;
    if (!series) return 'phase';
    const actor = command.actorParticipantId;
    if (payload.kind === 'ready-next-game') {
      if (phase !== 'preparing-game') return 'phase';
      if (payload.gameNumber !== series.currentGameNumber) return 'turn';
      pendingBroadcast = (current) => {
        current.snapshot = {
          ...current.snapshot,
          members: current.snapshot.members.map((member) =>
            member.participantId === actor
              ? { ...member, nextGameReady: payload.ready ? payload.gameNumber : null }
              : member,
          ),
        };
      };
      return null;
    }
    if (payload.kind === 'broadcast-start') {
      if (
        record.snapshot.broadcast?.gameNumber === payload.gameNumber &&
        (phase === 'broadcasting' || phase === 'game-results')
      ) {
        return null;
      }
      if (phase !== 'preparing-game') return 'phase';
      if (payload.gameNumber !== series.currentGameNumber) return 'turn';
      const readyCount = record.snapshot.members.filter(
        (member) => member.nextGameReady === payload.gameNumber,
      ).length;
      if (readyCount < 2) {
        if (payload.auto !== true || clock() - record.updatedAt < 60_000) return 'not-ready';
      }
      const gameNumber = payload.gameNumber;
      pendingBroadcast = (current) => {
        if (current.snapshot.broadcast?.gameNumber === gameNumber) return;
        let members = current.snapshot.members;
        const ready = members.filter((member) => member.nextGameReady === gameNumber).length;
        if (ready < 2) {
          members = members.map((member) => ({ ...member, nextGameReady: gameNumber }));
        }
        current.snapshot = {
          ...current.snapshot,
          phase: 'broadcasting',
          broadcast: {
            gameNumber,
            startedAtIso: nowIso(clock),
            durationMs: FIXED_FIVE_DUEL_BROADCAST_MS,
          },
          members: members.map((member) => ({ ...member, nextGameReady: null })),
        };
      };
      return null;
    }
    if (payload.kind === 'propose-game-result') {
      if (phase !== 'broadcasting' && phase !== 'game-results') return 'phase';
      if (payload.gameNumber !== series.currentGameNumber) return 'turn';
      const home = duelHomeForGame(payload.gameNumber);
      if (payload.winner !== home && payload.winner !== otherParticipantId(home)) {
        return 'illegal-move';
      }
      pendingBroadcast = (current) => {
        recordGameProposal(current.gameState, actor, payload);
        current.snapshot = { ...current.snapshot, phase: 'game-results' };
      };
      return null;
    }
    if (phase !== 'broadcasting' && phase !== 'game-results') return 'phase';
    if (payload.gameNumber !== series.currentGameNumber) return 'turn';
    const matching = Object.values(record.gameState.proposals).some(
      (proposal) =>
        proposal.gameNumber === payload.gameNumber &&
        proposal.resultDigest === payload.resultDigest,
    );
    if (!matching) return 'illegal-move';
    pendingBroadcast = (current) => {
      recordGameConfirmation(current.gameState, actor, payload);
      const confirmed = verifiedGameResult(current.gameState);
      if (!confirmed) return;
      const { gameNumber, resultDigest } = confirmed;
      const winner = Object.values(current.gameState.proposals).find(
        (proposal) => proposal.gameNumber === gameNumber && proposal.resultDigest === resultDigest,
      )?.winner;
      const currentSeries = current.snapshot.series;
      if (!winner || !currentSeries) return;
      const home = duelHomeForGame(gameNumber);
      const away = otherParticipantId(home);
      const p1Wins = currentSeries.p1Wins + (winner === 'p1' ? 1 : 0);
      const p2Wins = currentSeries.p2Wins + (winner === 'p2' ? 1 : 0);
      const champion = p1Wins >= 4 ? 'p1' : p2Wins >= 4 ? 'p2' : null;
      current.snapshot = {
        ...current.snapshot,
        phase: champion ? 'awaiting-confirmation' : 'preparing-game',
        series: {
          games: [
            ...currentSeries.games,
            { gameNumber, homeParticipantId: home, awayParticipantId: away, winner },
          ],
          p1Wins,
          p2Wins,
          currentGameNumber: champion ? null : gameNumber + 1,
          champion,
        },
        broadcast: null,
        members: current.snapshot.members.map((member) => ({
          ...member,
          nextGameReady: null,
        })),
      };
      current.gameState = emptyGameVotes();
    };
    return null;
  }
  type CreateInput = Omit<FixedFiveRoomSettings, 'schemaVersion' | 'timerPolicyVersion'> &
    Partial<Pick<FixedFiveRoomSettings, 'schemaVersion' | 'timerPolicyVersion'>>;

  async function createRoom(settingsInput: CreateInput): Promise<{
    snapshot: FixedFiveRoomSnapshot;
    code: string;
    membership: FixedFiveRoomMembership;
  }> {
    await Promise.resolve();
    const now = store.claimCreateSlot();
    const settings: FixedFiveRoomSettings = {
      schemaVersion: FIXED_FIVE_ROOM_SCHEMA_VERSION,
      timerPolicyVersion: 'fixed-five-autopick-v1',
      ...settingsInput,
      versions: settingsInput.versions,
    };
    const { roomId, code, rootSeed, codeExpiresAt, createdAt, expiresAt } = allocateInMemoryRoom(
      store,
      24 * 60 * 60 * 1000,
      now,
    );
    const timeoutMs = fixedFiveTimeoutMsForMode(settings.mode);
    const deadlineAt = new Date(now + timeoutMs).toISOString();
    const snapshot: FixedFiveRoomSnapshot = {
      roomId,
      code,
      codeActive: true,
      settings,
      phase: 'lobby',
      revision: 0,
      commandCount: 0,
      digest: null,
      members: [
        {
          participantId: 'p1',
          online: true,
          ready: false,
          picksCommitted: 0,
          locked: false,
          nextGameReady: null,
          lastSeenAt: createdAt,
        },
        {
          participantId: 'p2',
          online: false,
          ready: false,
          picksCommitted: 0,
          locked: false,
          nextGameReady: null,
          lastSeenAt: null,
        },
      ],
      rootSeed,
      deadline: {
        roomId,
        cursor: 'lobby',
        participantId: 'p1',
        deadlineAt,
        fallback: { kind: 'ready', ready: true },
        pickOrdinal: 0,
      },
      series: null,
      broadcast: null,
      seasonBroadcast: null,
      resultDigest: null,
      confirmedDigest: null,
      successorRoomId: null,
      expiresAt,
      createdAt,
    };
    const record: RoomRecord = {
      ...baseRoomRecord({ snapshot, code, codeExpiresAt, now }),
      commands: [],
      commandRevisions: [],
      payloadHashes: new Map(),
      gameState: emptyGameVotes(),
    };
    store.add(roomId, record);
    const membership: FixedFiveRoomMembership = { roomId, participantId: 'p1', code };
    return { snapshot, code, membership };
  }

  const applyCommandCore = createRoomCommandRouter<
    FixedFiveRoomSnapshot,
    FixedFiveParticipantId,
    FixedFiveCommand['commandId'],
    FixedFiveCommand,
    FixedFiveCommandPayload,
    FixedFiveCommandReceipt,
    string,
    RoomRecord
  >({
    store,
    clock,
    commandIdSchema: fixedFiveCommandIdSchema,
    accepted: (record) =>
      record.commands.map((entry) => ({
        commandId: entry.commandId,
        actor: entry.actorParticipantId,
        ordinal: entry.ordinal,
      })),
    admissionOrdinal: (command) => command.ordinal,
    payloadSchema: (record, command): SafeParsedSchema<FixedFiveCommandPayload> => ({
      safeParse: (value: unknown) => {
        const parsed = fixedFiveCommandSchema.safeParse({
          ...command,
          payload: value,
          ordinal: command.ordinal ?? record.commands.length,
          schemaVersion: 1 as const,
        });
        return parsed.success ? { success: true, data: parsed.data.payload } : { success: false };
      },
    }),
    codes: FIXED_FIVE_REJECTION_CODES,
    maxPayloadBytes: FIXED_FIVE_ENVELOPE_MAX_BYTES,
    rejectionReceipt: (record, commandId, rejectionCode) =>
      commandReceipt(
        record.snapshot.roomId,
        commandId,
        -1,
        rejectionCode,
        record.snapshot.revision,
      ),
    acceptedReceipt: (record, commandId, ordinal, revision) =>
      commandReceipt(record.snapshot.roomId, commandId, ordinal ?? -1, null, revision),
    onAdmissionRejected: ({ record, command, reason }) => {
      if (reason === 'actor-mismatch' || reason === 'payload-mismatch') {
        const existing = record.commands.find((c) => c.commandId === command.commandId);
        return commandReceipt(
          record.snapshot.roomId,
          command.commandId,
          existing?.ordinal ?? -1,
          null,
          record.snapshot.revision,
        );
      }
      return null;
    },
    buildCommand: ({ record, commandId, actor, payload, ordinal }) => ({
      schemaVersion: 1,
      roomId: record.snapshot.roomId,
      commandId,
      ordinal,
      actorParticipantId: actor,
      payload,
    }),
    updateSnapshot: ({ record, revision }) => ({
      ...record.snapshot,
      commandCount: record.commands.length,
      revision,
      digest: null,
    }),
    applyPayload: ({ record, actor, payload }) => {
      const sandboxSnake = isSandboxSnakeRoom(record.snapshot.settings);
      const repositionAware = isRepositionAwareRoom(record.snapshot.settings);
      if (
        payload.kind === 'duel-reposition' &&
        (record.snapshot.settings.mode !== 'duel' || !repositionAware)
      ) {
        return 'illegal-move';
      }
      if (payload.kind === 'sandbox-reposition' && sandboxSnake && !repositionAware) {
        return 'illegal-move';
      }
      const pickedPayload =
        payload.kind === 'sandbox-place' || payload.kind === 'timeout-autopick' ? payload : null;
      if (sandboxSnake && pickedPayload) {
        const priorPicks = record.commands.filter(
          (entry) =>
            entry.payload.kind === 'sandbox-place' || entry.payload.kind === 'timeout-autopick',
        );
        if (
          priorPicks.some((entry) => {
            if (
              entry.payload.kind !== 'sandbox-place' &&
              entry.payload.kind !== 'timeout-autopick'
            ) {
              return false;
            }
            if (entry.payload.playerId === pickedPayload.playerId) return true;
            return (
              !repositionAware &&
              entry.actorParticipantId === actor &&
              entry.payload.slotIndex === pickedPayload.slotIndex
            );
          })
        ) {
          return 'illegal-move';
        }
      }
      if (
        sandboxSnake &&
        pickedPayload?.kind === 'sandbox-place' &&
        record.snapshot.deadline &&
        record.snapshot.deadline.participantId !== actor
      ) {
        return 'turn';
      }
      return planBroadcastCommand(record, { actorParticipantId: actor, payload });
    },
    afterSnapshot: ({ record, command }) => {
      touchDeadline(record, command.payload);
    },
    afterAccepted: ({ record, command }) => {
      if (
        isDuelBroadcastRoom(record.snapshot.settings) &&
        record.snapshot.series === null &&
        duelDraftPickCount(record.commands) >= 10
      ) {
        initializeDuelSeries(record);
      }
      if (pendingBroadcast) {
        const apply = pendingBroadcast;
        pendingBroadcast = null;
        apply(record, command);
      }
    },
  });

  async function applyCommand(command: FixedFiveOutboundCommand): Promise<FixedFiveCommandReceipt> {
    await Promise.resolve();
    return applyCommandCore(command);
  }
  const mechanics = createRoomTransportMechanics<
    FixedFiveRoomSnapshot,
    never,
    FixedFiveVerificationReceipt,
    InMemoryFallbackCommitment<FixedFiveCommandPayload>,
    RoomRecord,
    FixedFiveCommand,
    FixedFiveCommandPayload,
    FixedFiveCommandReceipt,
    string
  >({
    store,
    clock,
    markOnline: (snapshot, participantId, online, atIso) => ({
      ...snapshot,
      members: patchMember(
        snapshot.members,
        participantId,
        online ? { online, lastSeenAt: atIso } : { online },
      ),
    }),
    removeGuest: (snapshot, nextCode) => ({
      ...snapshot,
      code: nextCode,
      codeActive: true,
    }),
    touchOnRemoveGuest: false,
    findForSync: (roomId) => store.find(roomId),
    syncCommands: (record, afterOrdinal) =>
      record.commands.filter((command) => command.ordinal > afterOrdinal),
    receiptSchema: fixedFiveVerificationReceiptSchema,
    verificationOptions: {
      foreignReceiptMessage: 'verification: receipt does not belong to the room',
    },
    buildFallback: ({ cursor, payload, deadline }) =>
      autopickFallback({
        cursor,
        payload,
        deadline,
        payloadSchema: fixedFiveCommandPayloadSchema,
      }),
    deadlineAt: (deadline) => deadline.deadlineAt,
    timeoutCommandId: (deadline, commitment) =>
      `timeout-${deadline.cursor}-${String(commitment.pickOrdinal)}`,
    submitTimeout: (record, commitment, commandId) =>
      applyCommand({
        schemaVersion: 1,
        roomId: record.snapshot.roomId,
        commandId: commandIdSchema.parse(commandId),
        actorParticipantId: commitment.participantId,
        payload: commitment.payload,
      }),
    rematch: {
      phase: 'completed',
      reuseSuccessor: false,
      touch: false,
      create: async (record) => {
        const created = await createRoom({
          mode: record.snapshot.settings.mode,
          sourceMode: record.snapshot.settings.sourceMode,
          variant: record.snapshot.settings.variant,
          versions: record.snapshot.settings.versions,
        });
        return { snapshot: created.snapshot, code: created.code };
      },
    },
  });

  return {
    ...mechanics,
    create: createRoom,
    async snapshot(roomId) {
      await Promise.resolve();
      return store.require(roomId).snapshot;
    },
    submitCommand: applyCommand,
    async complete(roomId, receiptId) {
      await Promise.resolve();
      const record = store.require(roomId);
      if (record.snapshot.phase === 'completed')
        return { completed: true, phase: record.snapshot.phase };
      if (record.snapshot.phase === 'integrity-failed' || record.snapshot.phase === 'expired')
        return { completed: false, phase: record.snapshot.phase };
      const receipt = record.receipts.get(receiptId);
      if (!receipt) return { completed: false, phase: record.snapshot.phase };
      const confirmedSeats = new Set(
        record.commands
          .filter(
            (c) =>
              c.payload.kind === 'confirm-result' &&
              c.payload.verified &&
              c.payload.resultDigest === receipt.resultDigest,
          )
          .map((c) => c.actorParticipantId),
      );
      if (confirmedSeats.size < 2) return { completed: false, phase: record.snapshot.phase };
      const digest = contentHashSchema.parse(receipt.resultDigest);
      record.snapshot = {
        ...record.snapshot,
        phase: 'completed',
        resultDigest: digest,
        confirmedDigest: digest,
        code: null,
        codeActive: false,
        revision: record.snapshot.revision + 1,
      };
      store.emit(record);
      return { completed: true, phase: record.snapshot.phase };
    },
    async fail(roomId) {
      await Promise.resolve();
      const record = store.require(roomId);
      if (record.snapshot.phase === 'integrity-failed')
        return { failed: true, phase: record.snapshot.phase };
      if (record.snapshot.phase === 'completed' || record.snapshot.phase === 'expired')
        return { failed: false, phase: record.snapshot.phase };
      const digests = new Set(
        record.commands
          .filter((c) => c.payload.kind === 'propose-result')
          .map((c) => (c.payload.kind === 'propose-result' ? c.payload.resultDigest : '')),
      );
      const denied = record.commands.some(
        (c) => c.payload.kind === 'confirm-result' && !c.payload.verified,
      );
      const gameDigests = new Set(
        record.commands
          .filter((c) => c.payload.kind === 'propose-game-result')
          .map((c) => (c.payload.kind === 'propose-game-result' ? c.payload.resultDigest : '')),
      );
      const gameDenied = record.commands.some(
        (c) => c.payload.kind === 'confirm-game-result' && !c.payload.verified,
      );
      if ((digests.size < 2 || !denied) && (gameDigests.size < 2 || !gameDenied)) {
        return { failed: false, phase: record.snapshot.phase };
      }
      record.snapshot = {
        ...record.snapshot,
        phase: 'integrity-failed',
        code: null,
        codeActive: false,
        revision: record.snapshot.revision + 1,
      };
      store.emit(record);
      return { failed: true, phase: record.snapshot.phase };
    },
  };
}

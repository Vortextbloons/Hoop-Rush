import {
  DRAFT_DUEL_AUTOPICK_VERSION,
  DRAFT_DUEL_BROADCAST_MS,
  DRAFT_DUEL_CODE_TTL_MS,
  DRAFT_DUEL_ENVELOPE_MAX_BYTES,
  DRAFT_DUEL_MULTIPLAYER_VERSION,
  DRAFT_DUEL_PICK_TIMEOUT_MS,
  DRAFT_DUEL_ROOM_RETENTION_MS,
  DRAFT_DUEL_ROOM_SCHEMA_VERSION,
  draftDuelCommandPayloadSchema,
  draftDuelRoomCodeSchema,
  draftDuelRoomSettingsSchema,
  draftDuelTransientEventSchema,
  draftDuelVerificationReceiptSchema,
  type DraftDuelCommand,
  type DraftDuelCommandPayload,
  type DraftDuelCommandReceipt,
  type DraftDuelMemberSnapshot,
  type DraftDuelMultiplayerTransport,
  type DraftDuelParticipantId,
  type DraftDuelRoomCode,
  type DraftDuelRoomMembership,
  type DraftDuelRoomSettings,
  type DraftDuelRoomSnapshot,
  type DraftDuelSeriesSnapshot,
  type DraftDuelTransientEvent,
  type DraftDuelVerificationReceipt,
  commandIdSchema,
  contentHashSchema,
  idSchema,
  canonicalJson,
} from '@hoop-rush/data-contracts';
import {
  createInMemoryRoomStore,
  roomError,
  type InMemoryRoomRecord,
} from '../multiplayer/in-memory-room-store.ts';
import {
  allocateInMemoryRoom,
  baseRoomRecord,
  commandReceipt,
  createRoomTransportMechanics,
  homeGameFor,
  nowIso,
  otherParticipantId,
  patchMember,
  pickerFor,
  seedByteParity,
} from '../multiplayer/in-memory-transport-support.ts';
import type { CommandRejectionCodes } from '../multiplayer/command-admission.ts';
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
 * Draft Duel's published rejection codes, mapped from the shared admission
 * reasons. Milestone 3 owns normalizing these across modes; until then this
 * table is the only place Draft Duel's spelling lives.
 */
const DRAFT_DUEL_REJECTION_CODES: CommandRejectionCodes = {
  'invalid-command-id': 'illegal-move',
  'payload-too-large': 'payload-too-large',
  'actor-mismatch': 'membership',
  'payload-mismatch': 'duplicate-command',
  'stale-revision': 'stale-revision',
  'illegal-payload': 'illegal-move',
};

export function draftDuelFirstPickerFor(rootSeed: string): DraftDuelParticipantId {
  return seedByteParity(rootSeed, 0) ? 'p1' : 'p2';
}

export function draftDuelHomeWinnerFor(rootSeed: string): DraftDuelParticipantId {
  return seedByteParity(rootSeed, 2) ? 'p1' : 'p2';
}

export function draftDuelHomeForGameFor(
  homeWinner: DraftDuelParticipantId,
  gameNumber: number,
): DraftDuelParticipantId {
  return homeGameFor(homeWinner, gameNumber, 7, 'draft duel');
}

function idleMember(participantId: DraftDuelParticipantId): DraftDuelMemberSnapshot {
  return {
    participantId,
    online: false,
    ready: false,
    nextGameReady: null,
    locked: false,
    lastSeenAt: null,
  };
}

function memberWith(
  snapshot: DraftDuelRoomSnapshot,
  participantId: DraftDuelParticipantId,
  patch: Partial<DraftDuelMemberSnapshot>,
): DraftDuelRoomSnapshot {
  return { ...snapshot, members: patchMember(snapshot.members, participantId, patch) };
}

interface DraftState {
  pickOrdinal: number;
  firstPicker: DraftDuelParticipantId;
  claimedPlayers: string[];
}

interface RoomRecord
  extends
    InMemoryRoomRecord<
      DraftDuelRoomSnapshot,
      DraftDuelTransientEvent,
      DraftDuelVerificationReceipt,
      InMemoryFallbackCommitment<DraftDuelCommandPayload>
    >,
    InMemoryCommandRoom<DraftDuelRoomSnapshot, DraftDuelCommand> {
  draftState: DraftState | null;
  gameVotes: InMemoryGameVotes;
  rematchRequests: Set<DraftDuelParticipantId>;
}

export interface InMemoryDraftDuelTransport extends DraftDuelMultiplayerTransport {
  publishTransient(roomId: string, event: DraftDuelTransientEvent): Promise<boolean>;
}

export function createInMemoryDraftDuelTransport(options: {
  clock: () => number;
  random: { seed: string } | { rng: () => number } | { bytes: (length: number) => Uint8Array };
}): InMemoryDraftDuelTransport {
  const clock = options.clock;
  const store = createInMemoryRoomStore<
    DraftDuelRoomSnapshot,
    DraftDuelTransientEvent,
    DraftDuelVerificationReceipt,
    InMemoryFallbackCommitment<DraftDuelCommandPayload>,
    RoomRecord
  >({
    clock,
    random: options.random,
    roomIdPrefix: 'dd-',
    codeTtlMs: DRAFT_DUEL_CODE_TTL_MS,
    codeSchema: draftDuelRoomCodeSchema,
    challengePrefix: 'dd-challenge-',
    challengeBytes: 24,
    codeExhaustedMessage: 'in-memory draft-duel: code space exhausted',
    clearCode: (snapshot) =>
      snapshot.codeActive ? { ...snapshot, codeActive: false, code: null } : snapshot,
  });

  function rejection(
    roomId: string,
    commandId: DraftDuelCommand['commandId'],
    rejectionCode: string,
    revision: number,
  ): DraftDuelCommandReceipt {
    return commandReceipt(
      idSchema.parse(roomId),
      commandIdSchema.parse(commandId),
      -1,
      rejectionCode,
      revision,
    );
  }

  function stagePickDeadline(record: RoomRecord, pickOrdinal: number): void {
    if (!record.draftState) return;
    record.snapshot = {
      ...record.snapshot,
      deadline: {
        roomId: record.snapshot.roomId,
        cursor: `t${String(pickOrdinal)}`,
        participantId: pickerFor(record.draftState.firstPicker, pickOrdinal),
        deadlineAt: new Date(clock() + DRAFT_DUEL_PICK_TIMEOUT_MS).toISOString(),
        fallback: null,
        pickOrdinal,
      },
    };
  }

  function advancePick(record: RoomRecord): void {
    const draftState = record.draftState;
    if (!draftState) return;
    const next = draftState.pickOrdinal + 1;
    record.draftState = { ...draftState, pickOrdinal: next };
    if (next >= 10) {
      record.snapshot = { ...record.snapshot, phase: 'lineup-showdown', deadline: null };
      record.fallback = null;
      return;
    }
    stagePickDeadline(record, next);
  }

  function completeGame(record: RoomRecord, resultDigest: string): void {
    const series = record.snapshot.series;
    const confirmed = verifiedGameResult(record.gameVotes);
    if (!series || !confirmed) return;
    const digest = contentHashSchema.parse(resultDigest);
    const { gameNumber } = confirmed;
    const winner =
      record.gameVotes.proposals['p1']?.winner ?? record.gameVotes.proposals['p2']?.winner ?? null;
    record.gameVotes = emptyGameVotes();
    record.snapshot = { ...record.snapshot, broadcast: null };
    if (winner === null) {
      const nextGameNumber = gameNumber >= 7 ? null : gameNumber + 1;
      record.snapshot = {
        ...record.snapshot,
        series: { ...series, currentGameNumber: nextGameNumber },
        phase: 'preparing-game',
        confirmedDigest: digest,
      };
      return;
    }
    const home = draftDuelHomeForGameFor(series.homeWinner, gameNumber);
    const away = otherParticipantId(home);
    const p1Wins = series.p1Wins + (winner === 'p1' ? 1 : 0);
    const p2Wins = series.p2Wins + (winner === 'p2' ? 1 : 0);
    const champion = p1Wins >= 4 ? 'p1' : p2Wins >= 4 ? 'p2' : null;
    const games = [
      ...series.games,
      { gameNumber, homeParticipantId: home, awayParticipantId: away, winner },
    ];
    const nextSeries: DraftDuelSeriesSnapshot = {
      homeWinner: series.homeWinner,
      games,
      p1Wins,
      p2Wins,
      currentGameNumber: champion ? null : gameNumber + 1,
      champion,
    };
    record.snapshot = {
      ...record.snapshot,
      series: nextSeries,
      phase: champion ? 'championship' : 'preparing-game',
      resultDigest: digest,
      confirmedDigest: digest,
      code: champion ? null : record.snapshot.code,
      codeActive: champion ? false : record.snapshot.codeActive,
    };
    if (champion) {
      store.retireCode(record);
    }
  }

  const applyCommand = createRoomCommandRouter<
    DraftDuelRoomSnapshot,
    DraftDuelParticipantId,
    DraftDuelCommand['commandId'],
    DraftDuelCommand,
    DraftDuelCommandPayload,
    DraftDuelCommandReceipt,
    string,
    RoomRecord
  >({
    store,
    clock,
    commandIdSchema,
    accepted: (record) =>
      record.commands.map((entry) => ({
        commandId: entry.commandId,
        actor: entry.actorParticipantId,
        ordinal: entry.ordinal,
      })),
    admissionOrdinal: (command) => command.ordinal,
    payloadSchema: () => draftDuelCommandPayloadSchema,
    codes: DRAFT_DUEL_REJECTION_CODES,
    maxPayloadBytes: DRAFT_DUEL_ENVELOPE_MAX_BYTES,
    rejectionReceipt: (record, commandId, rejectionCode) =>
      rejection(record.snapshot.roomId, commandId, rejectionCode, record.snapshot.revision),
    acceptedReceipt: (record, commandId, ordinal, revision) =>
      commandReceipt(record.snapshot.roomId, commandId, ordinal ?? -1, null, revision),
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
    }),
    applyPayload: ({ record, commandId, actor, payload, payloadHash }) => {
      const phase = record.snapshot.phase;
      if (phase === 'integrity-failed' || phase === 'expired') return 'phase';
      if (payload.kind === 'ready') {
        if (phase !== 'lobby') return 'phase';
        record.snapshot = memberWith(record.snapshot, actor, {
          ready: payload.ready,
          lastSeenAt: nowIso(clock),
        });
      } else if (payload.kind === 'settings') {
        if (phase !== 'lobby') return 'phase';
        if (actor !== 'p1') return 'membership';
        record.snapshot = {
          ...record.snapshot,
          settings: {
            ...record.snapshot.settings,
            fairness: payload.fairness,
            presentation: payload.presentation,
          },
          members: record.snapshot.members.map((member) => ({ ...member, ready: false })),
        };
      } else if (payload.kind === 'start') {
        if (phase !== 'lobby') return 'phase';
        if (actor !== 'p1') return 'membership';
        if (
          record.snapshot.members.length !== 2 ||
          !record.snapshot.members.every((member) => member.online)
        ) {
          return 'not-ready';
        }
        const firstPicker = draftDuelFirstPickerFor(record.snapshot.rootSeed ?? '');
        record.draftState = { pickOrdinal: 0, firstPicker, claimedPlayers: [] };
        record.snapshot = {
          ...record.snapshot,
          phase: 'drafting',
          series: {
            homeWinner: draftDuelHomeWinnerFor(record.snapshot.rootSeed ?? ''),
            games: [],
            p1Wins: 0,
            p2Wins: 0,
            currentGameNumber: 1,
            champion: null,
          },
          members: record.snapshot.members.map((member) => ({
            ...member,
            nextGameReady: null,
            locked: false,
          })),
        };
        stagePickDeadline(record, 0);
      } else if (payload.kind === 'pick') {
        const draftState = record.draftState;
        if (phase !== 'drafting' || !draftState) return 'phase';
        if (
          actor !== pickerFor(draftState.firstPicker, draftState.pickOrdinal) ||
          payload.pickOrdinal !== draftState.pickOrdinal
        ) {
          return 'turn';
        }
        if (draftState.claimedPlayers.includes(payload.playerId)) {
          return 'claim-taken';
        }
        record.draftState = {
          ...draftState,
          claimedPlayers: [...draftState.claimedPlayers, payload.playerId],
        };
        advancePick(record);
      } else if (payload.kind === 'reposition') {
        const draftState = record.draftState;
        if (phase !== 'drafting' || !draftState) return 'phase';
        if (!draftState.claimedPlayers.includes(payload.playerId)) return 'illegal-move';
      } else if (payload.kind === 'timeout-autopick') {
        const draftState = record.draftState;
        const deadline = record.snapshot.deadline;
        if (phase !== 'drafting' || !draftState) return 'phase';
        if (!deadline || clock() < Date.parse(deadline.deadlineAt)) return 'turn';
        if (
          deadline.participantId !== actor ||
          actor !== pickerFor(draftState.firstPicker, draftState.pickOrdinal) ||
          payload.pickOrdinal !== draftState.pickOrdinal
        ) {
          return 'turn';
        }
        if (
          !record.fallback ||
          record.fallback.cursor !== deadline.cursor ||
          record.fallback.pickOrdinal !== payload.pickOrdinal ||
          canonicalJson(record.fallback.payload) !== payloadHash
        ) {
          return 'illegal-move';
        }
        const timeoutCommandId = `timeout-${deadline.cursor}-${String(deadline.pickOrdinal)}`;
        if (commandId !== timeoutCommandId) return 'illegal-move';
        if (draftState.claimedPlayers.includes(payload.playerId)) {
          return 'claim-taken';
        }
        record.draftState = {
          ...draftState,
          claimedPlayers: [...draftState.claimedPlayers, payload.playerId],
        };
        advancePick(record);
      } else if (payload.kind === 'ready-next-game') {
        const series = record.snapshot.series;
        if (
          (phase !== 'lineup-showdown' && phase !== 'preparing-game' && phase !== 'game-results') ||
          !series
        ) {
          return 'phase';
        }
        if (payload.gameNumber !== series.currentGameNumber) return 'turn';
        record.snapshot = memberWith(record.snapshot, actor, {
          nextGameReady: payload.ready ? payload.gameNumber : null,
          lastSeenAt: nowIso(clock),
        });
        if (payload.ready && phase !== 'preparing-game') {
          record.snapshot = { ...record.snapshot, phase: 'preparing-game' };
        }
      } else if (payload.kind === 'broadcast-start') {
        const series = record.snapshot.series;
        if (phase !== 'preparing-game' || !series) return 'phase';
        if (payload.gameNumber !== series.currentGameNumber) return 'turn';
        const readyCount = record.snapshot.members.filter(
          (member) => member.nextGameReady === payload.gameNumber,
        ).length;
        if (readyCount < 2) {
          const autoStart = payload.auto === true && clock() - record.updatedAt >= 60_000;
          if (!autoStart) return 'not-ready';
          record.snapshot = {
            ...record.snapshot,
            members: record.snapshot.members.map((member) => ({
              ...member,
              nextGameReady: payload.gameNumber,
            })),
          };
        }
        record.snapshot = {
          ...record.snapshot,
          phase: 'broadcasting',
          broadcast: {
            gameNumber: payload.gameNumber,
            startedAtIso: nowIso(clock),
            durationMs: DRAFT_DUEL_BROADCAST_MS,
          },
          members: record.snapshot.members.map((member) => ({ ...member, nextGameReady: null })),
        };
      } else if (payload.kind === 'propose-result') {
        const series = record.snapshot.series;
        if ((phase !== 'broadcasting' && phase !== 'game-results') || !series) return 'phase';
        if (payload.gameNumber !== series.currentGameNumber) return 'turn';
        const home = draftDuelHomeForGameFor(series.homeWinner, payload.gameNumber);
        if (payload.winner !== home && payload.winner !== otherParticipantId(home)) {
          return 'illegal-move';
        }
        recordGameProposal(record.gameVotes, actor, payload);
        record.snapshot = {
          ...record.snapshot,
          phase: phase === 'broadcasting' ? 'game-results' : phase,
          resultDigest: payload.resultDigest,
        };
      } else if (payload.kind === 'confirm-result') {
        const series = record.snapshot.series;
        if ((phase !== 'broadcasting' && phase !== 'game-results') || !series) return 'phase';
        if (payload.gameNumber !== series.currentGameNumber) return 'turn';
        const hasProposal = record.commands.some(
          (entry) =>
            entry.payload.kind === 'propose-result' &&
            entry.payload.gameNumber === payload.gameNumber &&
            entry.payload.resultDigest === payload.resultDigest,
        );
        if (!hasProposal) return 'illegal-move';
        recordGameConfirmation(record.gameVotes, actor, payload);
        record.snapshot = {
          ...record.snapshot,
          phase: phase === 'broadcasting' ? 'game-results' : phase,
        };
        completeGame(record, payload.resultDigest);
      } else if (payload.kind === 'rematch-request') {
        if (phase !== 'championship') return 'phase';
        record.rematchRequests.add(actor);
      } else if (payload.kind === 'rematch-confirm') {
        if (phase !== 'championship') return 'phase';
        if (![...record.rematchRequests].some((requester) => requester !== actor)) {
          return 'not-ready';
        }
      } else if (payload.kind === 'leave') {
        record.snapshot = memberWith(record.snapshot, actor, { online: false });
      } else {
        if (phase !== 'lobby') return 'phase';
        if (actor !== 'p1') return 'membership';
        const nextCode = store.rotateCode(record);
        record.snapshot = memberWith(record.snapshot, 'p2', idleMember('p2'));
        record.snapshot = {
          ...record.snapshot,
          code: nextCode,
          codeActive: true,
        };
      }
      return null;
    },
  });

  async function createRoom(
    settingsInput: Omit<DraftDuelRoomSettings, 'schemaVersion' | 'timerPolicyVersion'> &
      Partial<Pick<DraftDuelRoomSettings, 'schemaVersion' | 'timerPolicyVersion'>>,
  ): Promise<{
    snapshot: DraftDuelRoomSnapshot;
    code: DraftDuelRoomCode;
    membership: DraftDuelRoomMembership;
  }> {
    await Promise.resolve();
    const settings: DraftDuelRoomSettings = draftDuelRoomSettingsSchema.parse({
      ...settingsInput,
      schemaVersion: settingsInput.schemaVersion ?? DRAFT_DUEL_ROOM_SCHEMA_VERSION,
      timerPolicyVersion: settingsInput.timerPolicyVersion ?? DRAFT_DUEL_AUTOPICK_VERSION,
      versions: settingsInput.versions,
    });
    if (
      settings.versions.multiplayerVersion !== DRAFT_DUEL_MULTIPLAYER_VERSION ||
      settings.versions.autopickVersion !== DRAFT_DUEL_AUTOPICK_VERSION
    ) {
      throw roomError('invalid versions', 'illegal-move', false);
    }
    const { now, roomId, code, rootSeed, codeExpiresAt, createdAt, expiresAt } =
      allocateInMemoryRoom(store, DRAFT_DUEL_ROOM_RETENTION_MS);
    const snapshot: DraftDuelRoomSnapshot = {
      roomId,
      code,
      codeActive: true,
      settings,
      phase: 'lobby',
      revision: 0,
      commandCount: 0,
      members: [
        {
          participantId: 'p1',
          online: true,
          ready: false,
          nextGameReady: null,
          locked: false,
          lastSeenAt: createdAt,
        },
        idleMember('p2'),
      ],
      rootSeed,
      deadline: null,
      series: null,
      broadcast: null,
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
      draftState: null,
      gameVotes: emptyGameVotes(),
      rematchRequests: new Set(),
    };
    store.add(roomId, record);
    const membership: DraftDuelRoomMembership = { roomId, participantId: 'p1', code };
    return { snapshot, code, membership };
  }

  function recordFor(roomId: string): RoomRecord {
    return store.require(roomId);
  }

  const mechanics = createRoomTransportMechanics<
    DraftDuelRoomSnapshot,
    DraftDuelTransientEvent,
    DraftDuelVerificationReceipt,
    InMemoryFallbackCommitment<DraftDuelCommandPayload>,
    RoomRecord,
    DraftDuelCommand,
    DraftDuelCommandPayload,
    DraftDuelCommandReceipt,
    DraftDuelRoomCode
  >({
    store,
    clock,
    markOnline: (snapshot, participantId, online, atIso) =>
      memberWith(snapshot, participantId, online ? { online, lastSeenAt: atIso } : { online }),
    removeGuest: (snapshot, nextCode) => ({
      ...memberWith(snapshot, 'p2', idleMember('p2')),
      code: nextCode,
      codeActive: true,
    }),
    syncCommands: (record, afterOrdinal) =>
      record.commands.filter((command) => command.ordinal > afterOrdinal),
    parseTransient: (event, roomId) => {
      const parsed = draftDuelTransientEventSchema.safeParse(event);
      return parsed.success && parsed.data.roomId === roomId ? parsed.data : null;
    },
    receiptSchema: draftDuelVerificationReceiptSchema,
    verificationOptions: { touch: true },
    buildFallback: ({ record, cursor, payload, deadline }) => {
      const fallback = autopickFallback({
        cursor,
        payload,
        deadline,
        payloadSchema: draftDuelCommandPayloadSchema,
      });
      record.snapshot = {
        ...record.snapshot,
        deadline: { ...deadline, fallback: fallback.payload },
      };
      record.updatedAt = clock();
      return fallback;
    },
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
      phase: 'championship',
      reuseSuccessor: true,
      touch: true,
      create: async (record) => {
        const created = await createRoom({
          fairness: record.snapshot.settings.fairness,
          presentation: record.snapshot.settings.presentation,
          versions: record.snapshot.settings.versions,
        });
        return { snapshot: created.snapshot, code: created.code };
      },
    },
  });

  return {
    ...mechanics,
    async create(settingsInput) {
      const created = await createRoom(settingsInput);
      const record = recordFor(created.snapshot.roomId);
      return { ...created, snapshot: record.snapshot };
    },
    async submitCommand(command) {
      await Promise.resolve();
      return applyCommand(command);
    },
    async complete(roomId, receiptId) {
      await Promise.resolve();
      const record = recordFor(roomId);
      const phase = record.snapshot.phase;
      if (phase === 'integrity-failed' || phase === 'expired') {
        return { completed: false, phase };
      }
      if (phase !== 'championship') return { completed: false, phase };
      const receipt = record.receipts.get(receiptId);
      if (!receipt) return { completed: false, phase };
      const matching = [...record.receipts.values()].filter(
        (entry) => entry.resultDigest === receipt.resultDigest,
      );
      const digestCount = new Set(matching.map((entry) => entry.receiptDigest)).size;
      if (digestCount < 2) return { completed: false, phase };
      record.snapshot = {
        ...record.snapshot,
        confirmedDigest: contentHashSchema.parse(receipt.resultDigest),
        members: record.snapshot.members.map((member) => ({ ...member, locked: true })),
      };
      record.updatedAt = clock();
      store.emit(record);
      return { completed: true, phase: record.snapshot.phase };
    },
    async fail(roomId) {
      await Promise.resolve();
      const record = recordFor(roomId);
      const phase = record.snapshot.phase;
      if (phase === 'integrity-failed') return { failed: true, phase };
      if (phase === 'expired') return { failed: false, phase };
      const receiptDigests = new Set(
        [...record.receipts.values()].map((entry) => entry.receiptDigest),
      );
      const mismatch =
        receiptDigests.size >= 2 ||
        (() => {
          const byGame = new Map<number, Set<string>>();
          for (const command of record.commands) {
            if (command.payload.kind !== 'propose-result') continue;
            const digests = byGame.get(command.payload.gameNumber) ?? new Set<string>();
            digests.add(command.payload.resultDigest);
            byGame.set(command.payload.gameNumber, digests);
          }
          const denied = record.commands.some(
            (command) => command.payload.kind === 'confirm-result' && !command.payload.verified,
          );
          return denied && [...byGame.values()].some((digests) => digests.size >= 2);
        })();
      if (!mismatch) return { failed: false, phase };
      record.snapshot = {
        ...record.snapshot,
        phase: 'integrity-failed',
        code: null,
        codeActive: false,
      };
      record.updatedAt = clock();
      store.emit(record);
      return { failed: true, phase: record.snapshot.phase };
    },
  };
}

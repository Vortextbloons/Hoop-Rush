import {
  HAVOC_MULTIPLAYER_BROADCAST_MS,
  HAVOC_MULTIPLAYER_CODE_TTL_MS,
  HAVOC_MULTIPLAYER_GAME_READY_TIMEOUT_MS,
  HAVOC_MULTIPLAYER_PICK_TIMEOUT_MS,
  HAVOC_MULTIPLAYER_REROLLS_PER_PARTICIPANT,
  HAVOC_MULTIPLAYER_ROOM_RETENTION_MS,
  HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
  HAVOC_MULTIPLAYER_SERIES_GAMES,
  HAVOC_MULTIPLAYER_SERIES_WINS,
  HAVOC_MULTIPLAYER_TURNS,
  havocMultiplayerCommandPayloadSchema,
  havocMultiplayerDraftStateSchema,
  havocMultiplayerRoomCodeSchema,
  havocMultiplayerRoomSettingsSchema,
  havocMultiplayerRoomSnapshotSchema,
  havocMultiplayerSeriesSnapshotSchema,
  havocMultiplayerTransientEventSchema,
  havocMultiplayerVerificationReceiptSchema,
  type HavocMultiplayerCommand,
  type HavocMultiplayerCommandPayload,
  type HavocMultiplayerCommandReceipt,
  type HavocMultiplayerCommandRejectionCode,
  type HavocMultiplayerDeadline,
  type HavocMultiplayerDraftPick,
  type HavocMultiplayerDraftState,
  type HavocMultiplayerMemberSnapshot,
  type HavocMultiplayerParticipantId,
  type HavocMultiplayerRoomCode,
  type HavocMultiplayerRoomMembership,
  type HavocMultiplayerRoomSettingsInput,
  type HavocMultiplayerRoomSnapshot,
  type HavocMultiplayerSeriesGame,
  type HavocMultiplayerSeriesSnapshot,
  type HavocMultiplayerTransientEvent,
  type HavocMultiplayerTransport,
  type HavocMultiplayerVerificationReceipt,
  havocCardIdSchema,
  havocDraftOfferSchema,
  havocOfferIdSchema,
  type HavocDraftCard,
  type HavocDraftOffer,
  HAVOC_TENDENCY_FIELDS,
  POSITIONS,
  type Position,
  REQUIRED_RATING_KEYS,
  type SimulationRatings,
  type SimulationTendencies,
  commandIdSchema,
  idSchema,
  playerIdSchema,
  seasonKeySchema,
  seedSchema,
  canonicalJson,
  seasonDigestHex,
} from '@hoop-rush/data-contracts';
import {
  createInMemoryRoomStore,
  roomError,
  type InMemoryRoomRecord,
} from '../multiplayer/in-memory-room-store.ts';
import {
  allocateInMemoryRoom,
  baseRoomRecord,
  commandReceiptWithoutOrdinal,
  createRoomTransportMechanics,
  homeGameFor,
  nowIso,
  otherParticipantId,
  patchMember,
  pickerFor,
  seedByteParity,
} from '../multiplayer/in-memory-transport-support.ts';
import { type CommandRejectionCodes } from '../multiplayer/command-admission.ts';
import {
  createRoomCommandRouter,
  emptyGameVotes,
  recordGameConfirmation,
  recordGameProposal,
  type InMemoryCommandRoom,
  type InMemoryGameConfirmation,
  type InMemoryGameVotes,
} from '../multiplayer/in-memory-series-room.ts';

/**
 * Havoc multiplayer's published rejection codes, mapped from the shared
 * admission reasons. Codes not listed here belong to mode rules and stay
 * inline in `applyCommand`.
 */
const HAVOC_MULTIPLAYER_REJECTION_CODES: CommandRejectionCodes<HavocMultiplayerCommandRejectionCode> =
  {
    'invalid-command-id': 'unknown-command',
    'actor-mismatch': 'not-a-member',
    'payload-mismatch': 'command-conflict',
    'stale-revision': 'stale-revision',
    'illegal-payload': 'unknown-command',
  };

export function havocMultiplayerFirstPickerFor(rootSeed: string): HavocMultiplayerParticipantId {
  return seedByteParity(rootSeed, 0) ? 'p1' : 'p2';
}

export function havocMultiplayerHomeWinnerFor(rootSeed: string): HavocMultiplayerParticipantId {
  return seedByteParity(rootSeed, 2) ? 'p1' : 'p2';
}

export function havocMultiplayerHomeForGame(
  homeWinner: HavocMultiplayerParticipantId,
  gameNumber: number,
): HavocMultiplayerParticipantId {
  return homeGameFor(homeWinner, gameNumber, HAVOC_MULTIPLAYER_SERIES_GAMES, 'havoc multiplayer');
}

const SYNTHETIC_RATING = 70;
const SYNTHETIC_TENDENCY = 50;
const SYNTHETIC_SEASONS = ['1999-00', '2000-01', '2001-02'] as const;
const SYNTHETIC_PLAYER_POOL_SIZE = 12;

function syntheticRatings(): SimulationRatings {
  return Object.fromEntries(
    REQUIRED_RATING_KEYS.map((key) => [key, SYNTHETIC_RATING]),
  ) as SimulationRatings;
}

function syntheticTendencies(): SimulationTendencies {
  return Object.fromEntries(
    HAVOC_TENDENCY_FIELDS.map((key) => [key, SYNTHETIC_TENDENCY]),
  ) as SimulationTendencies;
}

function syntheticHavocCard(input: {
  rootSeed: string;
  participantId: HavocMultiplayerParticipantId;
  turnOrdinal: number;
  offerIndex: number;
  cardIndex: number;
  offerId: string;
  slot: Position;
}): HavocDraftCard {
  const namespace = input.offerIndex === 0 ? 'a' : 'b';
  const playerId = playerIdSchema.parse(
    `player-${namespace}-${String((input.turnOrdinal + input.cardIndex) % SYNTHETIC_PLAYER_POOL_SIZE)}`,
  );
  const seasonKey = seasonKeySchema.parse(SYNTHETIC_SEASONS[input.cardIndex] ?? '1999-00');
  const ratings = syntheticRatings();
  const tendencies = syntheticTendencies();
  const tier = (((input.cardIndex + input.offerIndex) % 3) + 1) as HavocDraftCard['tier'];
  const cardId = havocCardIdSchema.parse(
    `hvc-${seasonDigestHex(
      canonicalJson({
        rootSeed: input.rootSeed,
        participantId: input.participantId,
        turnOrdinal: input.turnOrdinal,
        offerIndex: input.offerIndex,
        cardIndex: input.cardIndex,
        playerId,
        seasonKey,
      }),
    )}`,
  );
  return {
    cardId,
    offerId: input.offerId,
    cardIndex: input.cardIndex,
    slot: input.slot,
    tier,
    source: {
      playerId,
      playerVersionId: null,
      displayName: `Player ${playerId}`,
      franchiseId: null,
      eraId: null,
      seasonKey,
      positions: [input.slot],
      originalOverall: 70 + input.cardIndex,
      overallSource: 'catalog',
      profile: { ratings, tendencies },
      physical: { heightInches: 78, weightLbs: 200 },
    },
    mutations: [{ mutationId: 'sniper-gene' }],
    effective: {
      ratings,
      tendencies,
      physical: {
        baselineHeightInches: 78,
        baselineHeightSource: 'source',
        heightInches: 78,
        weightLbs: 200,
        wingspanDeltaInches: 0,
        reachUnits: 0,
      },
      authoritativeChannels: [],
    },
    nickname: `${playerId} ${input.slot}`,
  };
}

function syntheticHavocOffer(input: {
  rootSeed: string;
  participantId: HavocMultiplayerParticipantId;
  turnOrdinal: number;
  offerIndex: number;
}): HavocDraftOffer {
  const roundIndex = Math.floor(input.turnOrdinal / 2);
  const slot = POSITIONS[roundIndex];
  if (slot === undefined) {
    throw new Error(`in-memory havoc multiplayer: turn ${String(input.turnOrdinal)} has no slot`);
  }
  const offerId = havocOfferIdSchema.parse(`hvo-${seasonDigestHex(canonicalJson({ ...input }))}`);
  return havocDraftOfferSchema.parse({
    offerId,
    offerIndex: input.offerIndex,
    round: roundIndex + 1,
    slot,
    cards: [0, 1, 2].map((cardIndex) => syntheticHavocCard({ ...input, cardIndex, offerId, slot })),
  });
}

function idleMember(participantId: HavocMultiplayerParticipantId): HavocMultiplayerMemberSnapshot {
  return {
    participantId,
    displayName: participantId === 'p1' ? 'Host' : 'Guest',
    online: false,
    ready: false,
    nextGameReady: null,
  };
}

function memberWith(
  snapshot: HavocMultiplayerRoomSnapshot,
  participantId: HavocMultiplayerParticipantId,
  patch: Partial<HavocMultiplayerMemberSnapshot>,
): HavocMultiplayerRoomSnapshot {
  return { ...snapshot, members: patchMember(snapshot.members, participantId, patch) };
}

function withSeriesGame(
  snapshot: HavocMultiplayerRoomSnapshot,
  gameNumber: number,
  update: (game: HavocMultiplayerSeriesGame) => HavocMultiplayerSeriesGame,
): HavocMultiplayerRoomSnapshot {
  const series = snapshot.series;
  if (!series) return snapshot;
  return {
    ...snapshot,
    series: havocMultiplayerSeriesSnapshotSchema.parse({
      ...series,
      games: series.games.map((game) => (game.gameNumber === gameNumber ? update(game) : game)),
    }),
  };
}

function currentGameNumberOf(series: HavocMultiplayerSeriesSnapshot): number | null {
  return series.games.find((game) => game.status !== 'verified')?.gameNumber ?? null;
}

function createHavocSeries(rootSeed: string): HavocMultiplayerSeriesSnapshot {
  const homeWinner = havocMultiplayerHomeWinnerFor(rootSeed);
  return havocMultiplayerSeriesSnapshotSchema.parse({
    wins: { p1: 0, p2: 0 },
    games: Array.from({ length: HAVOC_MULTIPLAYER_SERIES_GAMES }, (_, index) => {
      const gameNumber = index + 1;
      const homeParticipantId = havocMultiplayerHomeForGame(homeWinner, gameNumber);
      return {
        gameNumber,
        homeParticipantId,
        awayParticipantId: otherParticipantId(homeParticipantId),
        status: 'scheduled',
        winner: null,
        inputDigest: null,
        resultDigest: null,
        tapeDigest: null,
      };
    }),
    champion: null,
  });
}

interface FallbackCommitment {
  cursor: string;
  participantId: HavocMultiplayerParticipantId;
  turnOrdinal: number;
  payload: HavocMultiplayerCommandPayload;
}

interface RoomRecord
  extends
    InMemoryRoomRecord<
      HavocMultiplayerRoomSnapshot,
      HavocMultiplayerTransientEvent,
      HavocMultiplayerVerificationReceipt,
      FallbackCommitment
    >,
    InMemoryCommandRoom<HavocMultiplayerRoomSnapshot, HavocMultiplayerCommand> {
  rootSeed: string;
  expiresAt: number;
  gameVotes: InMemoryGameVotes;
  rematchRequests: Set<HavocMultiplayerParticipantId>;
}

type CreateInput = HavocMultiplayerRoomSettingsInput;

export interface InMemoryHavocMultiplayerTransport extends HavocMultiplayerTransport {
  expireRooms(): Promise<HavocMultiplayerRoomSnapshot[]>;
}

export function createInMemoryHavocMultiplayerTransport(options: {
  clock: () => number;
  random: { seed: string } | { rng: () => number } | { bytes: (length: number) => Uint8Array };
}): InMemoryHavocMultiplayerTransport {
  const clock = options.clock;
  const store = createInMemoryRoomStore<
    HavocMultiplayerRoomSnapshot,
    HavocMultiplayerTransientEvent,
    HavocMultiplayerVerificationReceipt,
    FallbackCommitment,
    RoomRecord
  >({
    clock,
    random: options.random,
    roomIdPrefix: 'hm-',
    codeTtlMs: HAVOC_MULTIPLAYER_CODE_TTL_MS,
    codeSchema: havocMultiplayerRoomCodeSchema,
    challengePrefix: '',
    challengeBytes: 32,
    codeExhaustedMessage: 'in-memory havoc multiplayer: code space exhausted',
  });

  function rejection(
    roomId: string,
    commandId: string,
    rejectionCode: HavocMultiplayerCommandRejectionCode,
    revision: number,
  ): HavocMultiplayerCommandReceipt {
    return commandReceiptWithoutOrdinal(
      idSchema.parse(roomId),
      commandIdSchema.parse(commandId),
      rejectionCode,
      revision,
    );
  }

  function stageDraftDeadline(record: RoomRecord): void {
    const draft = record.snapshot.draft;
    if (!draft || draft.activeParticipantId === null) return;
    const deadline: HavocMultiplayerDeadline = {
      at: new Date(clock() + HAVOC_MULTIPLAYER_PICK_TIMEOUT_MS).toISOString(),
      cursor: `t${String(draft.turnOrdinal)}`,
      participantId: draft.activeParticipantId,
      fallback: null,
    };
    record.snapshot = { ...record.snapshot, deadline };
  }

  function applyDraftPick(record: RoomRecord, card: HavocDraftCard): void {
    const draft = record.snapshot.draft;
    if (!draft || draft.activeParticipantId === null || draft.offer === null) return;
    const seasonKey = card.source.seasonKey;
    if (seasonKey === null) return;
    const pick: HavocMultiplayerDraftPick = {
      turnOrdinal: draft.turnOrdinal,
      participantId: draft.activeParticipantId,
      slot: draft.offer.slot,
      claimKey: { playerId: card.source.playerId, seasonKey },
      card,
    };
    const picks = [...draft.picks, pick];
    const claimedPlayerIds = [...draft.claimedPlayerIds, card.source.playerId];
    record.fallback = null;
    if (picks.length >= HAVOC_MULTIPLAYER_TURNS) {
      record.snapshot = {
        ...record.snapshot,
        draft: havocMultiplayerDraftStateSchema.parse({
          ...draft,
          revision: draft.revision + 1,
          turnOrdinal: HAVOC_MULTIPLAYER_TURNS,
          activeParticipantId: null,
          offer: null,
          picks,
          claimedPlayerIds,
          status: 'complete',
        }),
        phase: 'lineup-showdown',
        deadline: null,
      };
      return;
    }
    const turnOrdinal = draft.turnOrdinal + 1;
    const activeParticipantId = pickerFor(draft.firstPicker, turnOrdinal);
    record.snapshot = {
      ...record.snapshot,
      draft: havocMultiplayerDraftStateSchema.parse({
        ...draft,
        revision: draft.revision + 1,
        turnOrdinal,
        activeParticipantId,
        offer: syntheticHavocOffer({
          rootSeed: record.rootSeed,
          participantId: activeParticipantId,
          turnOrdinal,
          offerIndex: 0,
        }),
        picks,
        claimedPlayerIds,
      }),
      deadline: null,
    };
    stageDraftDeadline(record);
  }

  function failRoom(record: RoomRecord): void {
    record.snapshot = {
      ...record.snapshot,
      phase: 'integrity-failed',
      deadline: null,
      broadcast: null,
    };
  }

  function verifySeriesGame(
    record: RoomRecord,
    gameNumber: number,
    confirmation: InMemoryGameConfirmation,
  ): void {
    const series = record.snapshot.series;
    if (!series) return;
    const index = series.games.findIndex((game) => game.gameNumber === gameNumber);
    const game = series.games[index];
    if (!game || game.winner === null) return;
    const winner = game.winner;
    const recorded: HavocMultiplayerSeriesGame = {
      ...game,
      status: 'verified',
      winner,
      inputDigest: confirmation.inputDigest ?? null,
      resultDigest: confirmation.resultDigest,
      tapeDigest: confirmation.tapeDigest ?? null,
    };
    const wins =
      winner === 'p1'
        ? { p1: series.wins.p1 + 1, p2: series.wins.p2 }
        : { p1: series.wins.p1, p2: series.wins.p2 + 1 };
    const champion =
      wins.p1 >= HAVOC_MULTIPLAYER_SERIES_WINS
        ? 'p1'
        : wins.p2 >= HAVOC_MULTIPLAYER_SERIES_WINS
          ? 'p2'
          : null;
    const games = series.games.map((entry, entryIndex) =>
      entryIndex === index ? recorded : entry,
    );
    record.gameVotes = emptyGameVotes();
    record.snapshot = {
      ...record.snapshot,
      series: havocMultiplayerSeriesSnapshotSchema.parse({
        wins,
        games: champion === null ? games : games.slice(0, index + 1),
        champion,
      }),
      broadcast: null,
      phase: champion === null ? 'preparing-game' : 'championship',
    };
  }

  function resolveConfirmations(record: RoomRecord, gameNumber: number): void {
    const p1 = record.gameVotes.confirmations['p1'];
    const p2 = record.gameVotes.confirmations['p2'];
    if (!p1 || !p2 || p1.gameNumber !== gameNumber || p2.gameNumber !== gameNumber) return;
    if (
      p1.resultDigest === p2.resultDigest &&
      p1.inputDigest === p2.inputDigest &&
      p1.tapeDigest === p2.tapeDigest &&
      p1.verified &&
      p2.verified
    ) {
      verifySeriesGame(record, gameNumber, p1);
      return;
    }
    record.snapshot = withSeriesGame(record.snapshot, gameNumber, (game) => ({
      ...game,
      status: 'mismatch',
      inputDigest: p1.inputDigest ?? null,
      resultDigest: p1.resultDigest,
      tapeDigest: p1.tapeDigest ?? null,
    }));
    failRoom(record);
  }

  function hasIntegrityMismatch(record: RoomRecord): boolean {
    const receiptDigests = new Set(
      [...record.receipts.values()].map((receipt) => receipt.receiptDigest),
    );
    if (receiptDigests.size >= 2) return true;
    const p1 = record.gameVotes.confirmations['p1'];
    const p2 = record.gameVotes.confirmations['p2'];
    if (
      p1 &&
      p2 &&
      p1.gameNumber === p2.gameNumber &&
      (p1.resultDigest !== p2.resultDigest ||
        p1.inputDigest !== p2.inputDigest ||
        p1.tapeDigest !== p2.tapeDigest ||
        !p1.verified ||
        !p2.verified)
    ) {
      return true;
    }
    const byGame = new Map<number, Set<string>>();
    let denied = false;
    for (const command of record.commands) {
      const payload = command.payload;
      if (payload.kind !== 'propose-result' && payload.kind !== 'confirm-result') continue;
      const digests = byGame.get(payload.gameNumber) ?? new Set<string>();
      digests.add(payload.resultDigest);
      byGame.set(payload.gameNumber, digests);
      if (payload.kind === 'confirm-result' && !payload.verified) denied = true;
    }
    return denied && [...byGame.values()].some((digests) => digests.size >= 2);
  }

  function createRoomRecord(
    settingsInput: CreateInput,
    memberOnline?: { p1: boolean; p2: boolean },
  ): {
    snapshot: HavocMultiplayerRoomSnapshot;
    code: HavocMultiplayerRoomCode;
    membership: HavocMultiplayerRoomMembership;
  } {
    const now = store.claimCreateSlot();
    const settings = havocMultiplayerRoomSettingsSchema.parse({
      schemaVersion: settingsInput.schemaVersion ?? HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      variant: settingsInput.variant,
      versions: settingsInput.versions,
    });
    const { roomId, code, rootSeed, codeExpiresAt } = allocateInMemoryRoom(
      store,
      HAVOC_MULTIPLAYER_ROOM_RETENTION_MS,
      now,
    );
    const snapshot = havocMultiplayerRoomSnapshotSchema.parse({
      roomId,
      code,
      phase: 'lobby',
      revision: 0,
      settings,
      members: [
        { ...idleMember('p1'), online: memberOnline?.p1 ?? true },
        { ...idleMember('p2'), online: memberOnline?.p2 ?? false },
      ],
      draft: null,
      series: null,
      broadcast: null,
      deadline: null,
      successorRoomId: null,
    });
    const record: RoomRecord = {
      ...baseRoomRecord({ snapshot, code, codeExpiresAt, now }),
      commands: [],
      commandRevisions: [],
      payloadHashes: new Map(),
      rootSeed,
      expiresAt: now + HAVOC_MULTIPLAYER_ROOM_RETENTION_MS,
      gameVotes: emptyGameVotes(),
      rematchRequests: new Set(),
    };
    store.add(roomId, record);
    return { snapshot, code, membership: { roomId, participantId: 'p1', code } };
  }

  function recordFor(roomId: string): RoomRecord {
    return store.require(roomId);
  }

  const applyCommand = createRoomCommandRouter<
    HavocMultiplayerRoomSnapshot,
    HavocMultiplayerParticipantId,
    HavocMultiplayerCommand['commandId'],
    HavocMultiplayerCommand,
    HavocMultiplayerCommandPayload,
    HavocMultiplayerCommandReceipt,
    HavocMultiplayerCommandRejectionCode,
    RoomRecord
  >({
    store,
    clock,
    commandIdSchema,
    accepted: (record) =>
      record.commands.map((entry) => ({
        commandId: entry.commandId,
        actor: entry.actorParticipantId,
        ordinal: null,
      })),
    payloadSchema: () => havocMultiplayerCommandPayloadSchema,
    codes: HAVOC_MULTIPLAYER_REJECTION_CODES,
    rejectionReceipt: (record, commandId, rejectionCode) =>
      rejection(record.snapshot.roomId, commandId, rejectionCode, record.snapshot.revision),
    acceptedReceipt: (record, commandId, _ordinal, revision) =>
      commandReceiptWithoutOrdinal(record.snapshot.roomId, commandId, null, revision),
    buildCommand: ({ record, commandId, actor, payload }) => ({
      schemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
      roomId: record.snapshot.roomId,
      commandId,
      actorParticipantId: actor,
      payload,
    }),
    updateSnapshot: ({ record, revision }) => ({ ...record.snapshot, revision }),
    applyPayload: ({ record, commandId, actor, payload, payloadHash }) => {
      const phase = record.snapshot.phase;
      if (phase === 'expired') return 'expired';
      if (phase === 'integrity-failed') return 'invalid-phase';
      if (payload.kind === 'ready') {
        if (phase !== 'lobby') return 'invalid-phase';
        record.snapshot = memberWith(record.snapshot, actor, { ready: true });
      } else if (payload.kind === 'start') {
        if (phase !== 'lobby') return 'invalid-phase';
        if (actor !== 'p1') return 'not-a-member';
        if (!record.snapshot.members.every((member) => member.online)) {
          return 'invalid-phase';
        }
        const firstPicker = havocMultiplayerFirstPickerFor(record.rootSeed);
        record.snapshot = {
          ...record.snapshot,
          phase: 'drafting',
          draft: havocMultiplayerDraftStateSchema.parse({
            schemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
            revision: 0,
            rootSeed: seedSchema.parse(record.rootSeed),
            firstPicker,
            turnOrdinal: 0,
            activeParticipantId: firstPicker,
            offer: syntheticHavocOffer({
              rootSeed: record.rootSeed,
              participantId: firstPicker,
              turnOrdinal: 0,
              offerIndex: 0,
            }),
            rerollsUsed: { p1: 0, p2: 0 },
            picks: [],
            claimedPlayerIds: [],
            status: 'drafting',
          }),
          series: createHavocSeries(record.rootSeed),
          deadline: null,
        };
        stageDraftDeadline(record);
      } else if (payload.kind === 'pick') {
        const draft = record.snapshot.draft;
        if (phase !== 'drafting' || !draft || draft.status !== 'drafting' || draft.offer === null) {
          return 'invalid-phase';
        }
        if (payload.turnOrdinal !== draft.turnOrdinal || actor !== draft.activeParticipantId) {
          return 'wrong-turn';
        }
        if (payload.offerId !== draft.offer.offerId) return 'offer-mismatch';
        const card = draft.offer.cards.find((candidate) => candidate.cardId === payload.cardId);
        if (card === undefined) return 'card-unavailable';
        if (
          payload.claimKey.playerId !== card.source.playerId ||
          payload.claimKey.seasonKey !== card.source.seasonKey
        ) {
          return 'offer-mismatch';
        }
        if (draft.claimedPlayerIds.includes(card.source.playerId)) return 'claim-taken';
        applyDraftPick(record, card);
      } else if (payload.kind === 'reroll') {
        const draft = record.snapshot.draft;
        if (phase !== 'drafting' || !draft || draft.status !== 'drafting' || draft.offer === null) {
          return 'invalid-phase';
        }
        if (payload.turnOrdinal !== draft.turnOrdinal || actor !== draft.activeParticipantId) {
          return 'wrong-turn';
        }
        if (payload.offerId !== draft.offer.offerId) return 'offer-mismatch';
        if (draft.rerollsUsed[actor] >= HAVOC_MULTIPLAYER_REROLLS_PER_PARTICIPANT) {
          return 'reroll-unavailable';
        }
        const rerollsUsed: HavocMultiplayerDraftState['rerollsUsed'] =
          actor === 'p1'
            ? { p1: 1, p2: draft.rerollsUsed.p2 }
            : { p1: draft.rerollsUsed.p1, p2: 1 };
        record.fallback = null;
        record.snapshot = {
          ...record.snapshot,
          draft: havocMultiplayerDraftStateSchema.parse({
            ...draft,
            revision: draft.revision + 1,
            offer: syntheticHavocOffer({
              rootSeed: record.rootSeed,
              participantId: actor,
              turnOrdinal: draft.turnOrdinal,
              offerIndex: 1,
            }),
            rerollsUsed,
          }),
          deadline: record.snapshot.deadline
            ? { ...record.snapshot.deadline, fallback: null }
            : null,
        };
      } else if (payload.kind === 'timeout-pick') {
        const draft = record.snapshot.draft;
        const deadline = record.snapshot.deadline;
        if (phase !== 'drafting' || !draft || draft.status !== 'drafting' || draft.offer === null) {
          return 'invalid-phase';
        }
        if (!deadline || clock() < Date.parse(deadline.at)) return 'deadline-passed';
        if (
          payload.turnOrdinal !== draft.turnOrdinal ||
          actor !== deadline.participantId ||
          actor !== draft.activeParticipantId
        ) {
          return 'wrong-turn';
        }
        const commitment = record.fallback;
        if (
          !commitment ||
          commitment.cursor !== deadline.cursor ||
          commitment.turnOrdinal !== payload.turnOrdinal ||
          commandId !== `timeout-${deadline.cursor}`
        ) {
          return 'command-conflict';
        }
        if (payload.offerId !== draft.offer.offerId) return 'offer-mismatch';
        const card = draft.offer.cards.find((candidate) => candidate.cardId === payload.cardId);
        if (card === undefined || canonicalJson(commitment.payload) !== payloadHash) {
          return 'command-conflict';
        }
        if (draft.claimedPlayerIds.includes(card.source.playerId)) return 'claim-taken';
        if (card.source.seasonKey === null) return 'card-unavailable';
        applyDraftPick(record, card);
      } else if (payload.kind === 'ready-next-game') {
        const series = record.snapshot.series;
        const current = series ? currentGameNumberOf(series) : null;
        if (
          !series ||
          current === null ||
          (phase !== 'lineup-showdown' && phase !== 'preparing-game' && phase !== 'game-results')
        ) {
          return 'invalid-phase';
        }
        if (payload.gameNumber !== current) return 'wrong-turn';
        record.snapshot = memberWith(record.snapshot, actor, {
          nextGameReady: payload.gameNumber,
        });
        if (phase !== 'preparing-game') {
          record.snapshot = { ...record.snapshot, phase: 'preparing-game' };
        }
        record.snapshot = withSeriesGame(record.snapshot, payload.gameNumber, (game) =>
          game.status === 'scheduled' ? { ...game, status: 'ready' } : game,
        );
      } else if (payload.kind === 'broadcast-start') {
        const series = record.snapshot.series;
        const current = series ? currentGameNumberOf(series) : null;
        if (!series || current === null || phase !== 'preparing-game') return 'invalid-phase';
        if (payload.gameNumber !== current) return 'wrong-turn';
        const readyCount = record.snapshot.members.filter(
          (member) => member.nextGameReady === payload.gameNumber,
        ).length;
        if (readyCount < 2) {
          const autoStart =
            payload.auto === true &&
            clock() - record.updatedAt >= HAVOC_MULTIPLAYER_GAME_READY_TIMEOUT_MS;
          if (!autoStart) return 'deadline-passed';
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
            durationMs: HAVOC_MULTIPLAYER_BROADCAST_MS,
            startedAt: nowIso(clock),
          },
          members: record.snapshot.members.map((member) => ({
            ...member,
            nextGameReady: null,
          })),
        };
        record.snapshot = withSeriesGame(record.snapshot, payload.gameNumber, (game) => ({
          ...game,
          status: 'broadcast',
        }));
      } else if (payload.kind === 'propose-result') {
        const series = record.snapshot.series;
        const current = series ? currentGameNumberOf(series) : null;
        if (!series || current === null || (phase !== 'broadcasting' && phase !== 'game-results')) {
          return 'invalid-phase';
        }
        if (payload.gameNumber !== current) return 'wrong-turn';
        recordGameProposal(record.gameVotes, actor, payload);
        record.snapshot = {
          ...record.snapshot,
          phase: phase === 'broadcasting' ? 'game-results' : phase,
        };
        record.snapshot = withSeriesGame(record.snapshot, payload.gameNumber, (game) => ({
          ...game,
          status: 'proposed',
          winner: payload.winner,
          inputDigest: payload.inputDigest,
          resultDigest: payload.resultDigest,
          tapeDigest: payload.tapeDigest,
        }));
      } else if (payload.kind === 'confirm-result') {
        const series = record.snapshot.series;
        const current = series ? currentGameNumberOf(series) : null;
        if (!series || current === null || (phase !== 'broadcasting' && phase !== 'game-results')) {
          return 'invalid-phase';
        }
        if (payload.gameNumber !== current) return 'wrong-turn';
        const hasProposal = record.commands.some(
          (entry) =>
            entry.payload.kind === 'propose-result' &&
            entry.payload.gameNumber === payload.gameNumber &&
            entry.payload.resultDigest === payload.resultDigest,
        );
        if (!hasProposal) return 'command-conflict';
        recordGameConfirmation(record.gameVotes, actor, payload);
        record.snapshot = {
          ...record.snapshot,
          phase: phase === 'broadcasting' ? 'game-results' : phase,
        };
        resolveConfirmations(record, payload.gameNumber);
      } else if (payload.kind === 'rematch-request') {
        if (phase !== 'championship') return 'invalid-phase';
        record.rematchRequests.add(actor);
      } else if (payload.kind === 'rematch-confirm') {
        if (phase !== 'championship') return 'invalid-phase';
        if (
          record.snapshot.successorRoomId === null &&
          ![...record.rematchRequests].some((requester) => requester !== actor)
        ) {
          return 'command-conflict';
        }
        if (record.snapshot.successorRoomId === null) {
          const successor = createRoomRecord(
            {
              variant: record.snapshot.settings.variant,
              versions: record.snapshot.settings.versions,
            },
            {
              p1:
                record.snapshot.members.find((member) => member.participantId === 'p1')?.online ??
                true,
              p2:
                record.snapshot.members.find((member) => member.participantId === 'p2')?.online ??
                false,
            },
          );
          record.snapshot = {
            ...record.snapshot,
            successorRoomId: successor.snapshot.roomId,
          };
        }
      } else {
        record.snapshot = memberWith(record.snapshot, actor, { online: false });
      }
      return null;
    },
  });
  const mechanics = createRoomTransportMechanics<
    HavocMultiplayerRoomSnapshot,
    HavocMultiplayerTransientEvent,
    HavocMultiplayerVerificationReceipt,
    FallbackCommitment,
    RoomRecord,
    HavocMultiplayerCommand,
    HavocMultiplayerCommandPayload,
    HavocMultiplayerCommandReceipt,
    HavocMultiplayerRoomCode
  >({
    store,
    clock,
    markOnline: (snapshot, participantId, online) =>
      memberWith(snapshot, participantId, { online }),
    removeGuest: (snapshot, nextCode) => ({
      ...memberWith(snapshot, 'p2', idleMember('p2')),
      code: nextCode,
    }),
    beforeJoin: (record) => {
      if (
        record.snapshot.phase === 'championship' ||
        record.snapshot.phase === 'integrity-failed'
      ) {
        throw roomError('room-full', 'room-full', false);
      }
    },
    syncCommands: (record, afterOrdinal) => record.commands.slice(afterOrdinal + 1),
    syncCommandCount: (record) => record.commands.length,
    refetchCommands: (record, afterRevision) =>
      record.commands.filter((_, index) => {
        const revision = record.commandRevisions[index];
        return revision !== undefined && revision > afterRevision;
      }),
    parseTransient: (event) => {
      const parsed = havocMultiplayerTransientEventSchema.safeParse(event);
      return parsed.success ? parsed.data : null;
    },
    receiptSchema: havocMultiplayerVerificationReceiptSchema,
    verificationOptions: { touch: true },
    buildFallback: ({ record, cursor, payload, deadline }) => {
      const parsed = havocMultiplayerCommandPayloadSchema.safeParse(payload);
      const draft = record.snapshot.draft;
      const timeoutPick =
        parsed.success && parsed.data.kind === 'timeout-pick' ? parsed.data : null;
      if (
        !timeoutPick ||
        !draft ||
        draft.offer === null ||
        timeoutPick.turnOrdinal !== draft.turnOrdinal ||
        timeoutPick.offerId !== draft.offer.offerId ||
        !draft.offer.cards.some((card) => card.cardId === timeoutPick.cardId)
      ) {
        throw roomError(
          'commit-fallback: payload must match the deadline timeout-pick',
          'illegal-move',
          false,
        );
      }
      record.snapshot = {
        ...record.snapshot,
        deadline: { ...deadline, fallback: timeoutPick },
      };
      record.updatedAt = clock();
      return {
        cursor,
        participantId: deadline.participantId,
        turnOrdinal: timeoutPick.turnOrdinal,
        payload: timeoutPick,
      };
    },
    deadlineAt: (deadline) => deadline.at,
    timeoutCommandId: (deadline) => `timeout-${deadline.cursor}`,
    submitTimeout: (record, commitment, commandId) =>
      applyCommand({
        schemaVersion: HAVOC_MULTIPLAYER_SAVE_SCHEMA_VERSION,
        roomId: record.snapshot.roomId,
        commandId: commandIdSchema.parse(commandId),
        actorParticipantId: commitment.participantId,
        payload: commitment.payload,
      }),
    rematch: {
      phase: 'championship',
      reuseSuccessor: true,
      touch: true,
      create: (record) => {
        const created = createRoomRecord(
          {
            variant: record.snapshot.settings.variant,
            versions: record.snapshot.settings.versions,
          },
          {
            p1:
              record.snapshot.members.find((member) => member.participantId === 'p1')?.online ??
              true,
            p2:
              record.snapshot.members.find((member) => member.participantId === 'p2')?.online ??
              false,
          },
        );
        return { snapshot: created.snapshot, code: created.code };
      },
    },
  });

  return {
    ...mechanics,
    async create(settingsInput) {
      await Promise.resolve();
      return createRoomRecord(settingsInput);
    },
    async sync(roomId, afterOrdinal = -1) {
      const synced = await mechanics.sync(roomId, afterOrdinal);
      return { ...synced, commandCount: synced.commandCount ?? 0 };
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
      record.updatedAt = clock();
      return { completed: true, phase: record.snapshot.phase };
    },
    async fail(roomId) {
      await Promise.resolve();
      const record = recordFor(roomId);
      const phase = record.snapshot.phase;
      if (phase === 'integrity-failed') return { failed: true, phase };
      if (phase === 'expired') return { failed: false, phase };
      if (!hasIntegrityMismatch(record)) return { failed: false, phase };
      failRoom(record);
      record.updatedAt = clock();
      store.emit(record);
      return { failed: true, phase: record.snapshot.phase };
    },
    async expireRooms() {
      await Promise.resolve();
      const now = clock();
      const expired: HavocMultiplayerRoomSnapshot[] = [];
      store.pruneExpiredCodes();
      for (const record of store.all()) {
        if (record.expiresAt <= now && record.snapshot.phase !== 'expired') {
          record.snapshot = { ...record.snapshot, phase: 'expired', deadline: null };
          record.updatedAt = now;
          store.emit(record);
          expired.push(record.snapshot);
        }
      }
      return expired;
    },
  };
}

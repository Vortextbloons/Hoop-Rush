import { FixedFiveCheckpointWriter } from './checkpoint-writer.ts';
import {
  FIXED_FIVE_DUEL_GAME_READY_TIMEOUT_MS,
  FIXED_FIVE_DUEL_GAME_RESULTS_HOLD_MS,
  commandIdSchema,
  idSchema,
  playerVersionId,
  type ClassicDraftCatalog,
  type CommandId,
  type ContentHash,
  type EraSimulationProfile,
  type FixedFiveBroadcast,
  type FixedFiveCommand,
  type FixedFiveCommandPayload,
  type FixedFiveCompetitionResult,
  type FixedFiveCompetitionRun,
  type FixedFiveDuelGameOutput,
  type FixedFiveShared82H2HGameOutput,
  type FixedFiveMultiplayerTransport,
  type FixedFiveParticipantId,
  type FixedFiveRoomMembership,
  type FixedFiveRoomPhase,
  type FixedFiveRoomSnapshot,
  type FixedFiveVerificationReceipt,
  type FixedFiveWorkerResultEntry,
  type FixedFiveWorkerTeam,
  type HoopRushManifest,
  type Id,
  type OpponentBracket,
  type OpponentBracketCore,
  type PlayersIndex,
  type PlayersIndexEntry,
  type Seed,
  type SimulationPlayer,
  type SlotIndex,
} from '@hoop-rush/data-contracts';
import {
  computeDueAutopick,
  deriveEffectivePhase,
  findWeakestOpponent,
  h2hGameNumbersFor,
  isFixedFiveDraftTurn,
  mergeFixedFiveCommands,
  replayFixedFiveLog,
  replayFixedFiveLogTail,
  restoreFixedFiveCommandSyncState,
  roomLogFacts,
  type DraftReplay,
  type EngineContext,
  type FixedFiveCandidate,
  type FixedFivePickRef,
  type FixedFiveVerificationInput,
  type RoomLogFacts,
} from '@hoop-rush/engine';
import { otherSeriesParticipant, SeriesCoordinator } from '../multiplayer/series-coordinator.ts';
import { PendingReadyCoordinator } from '../multiplayer/pending-ready.ts';
import { CoalescedTask, intervalTickScheduler, type TickScheduler } from '../runtime/index.ts';
import { ordinalTimeoutCommandId } from '../multiplayer/in-memory-transport-support.ts';
import { RoomLifecycle, type RoomAttachment } from '../multiplayer/room-lifecycle.ts';
import { isDuelBroadcastRoom, isShared82BroadcastRoom } from './room-capabilities.ts';
import { submitFixedFiveCommand } from './command-submit.ts';
import { FixedFiveSimulationFlow } from './competition-flow.ts';
import { FixedFiveVerificationFlow, isMissingFunctionError } from './verification-flow.ts';
export { refsForParticipant } from './pick-refs.ts';

const RESYNC_INTERVAL_MS = 15_000;
const CLOCK_INTERVAL_MS = 1_000;
const REVEAL_INTERVAL_MS = 240;
const DUEL_AUTO_START_RETRY_MS = 5000;
const NOTICE_TTL_MS = 6_000;

export type DuelGameVerification = 'pending' | 'verified' | 'mismatch';

export interface FixedFiveLocalResult {
  result: FixedFiveCompetitionResult;
  digest: ContentHash;
  p1: {
    refs: FixedFivePickRef[];
    players: SimulationPlayer[];
  };
  p2: {
    refs: FixedFivePickRef[];
    players: SimulationPlayer[];
  };
  weakestReplacedOpponentId: string | null;
}

export interface FixedFiveRoomSessionSnapshot {
  roomId: string;
  loading: boolean;
  error: string | null;
  notice: string | null;
  draftError: string | null;
  reconnecting: boolean;
  syncing: boolean;
  room: FixedFiveRoomSnapshot | null;
  commands: FixedFiveCommand[];
  replay: DraftReplay | null;
  assets: FixedFiveSessionAssets | null;
  assetsError: string | null;
  selfId: FixedFiveParticipantId;
  lobbyId: string | null;
  phase: FixedFiveRoomPhase;
  canRematch: boolean;
  simStarted: boolean;
  simDone: boolean;
  simError: string | null;
  progress: {
    completed: number;
    total: number;
  } | null;
  simEntries: FixedFiveWorkerResultEntry[];
  revealedEntries: FixedFiveWorkerResultEntry[];
  revealedThroughGameNumber: number;
  statsEntries: FixedFiveWorkerResultEntry[];
  statsBuilding: boolean;
  localResult: FixedFiveLocalResult | null;
  duelBroadcast: boolean;
  duelOutputs: Record<number, FixedFiveDuelGameOutput>;
  shared82Broadcast: boolean;
  shared82H2HOutputs: Record<number, FixedFiveShared82H2HGameOutput>;
  shared82H2HPendingGame: number | null;
  shared82H2HError: string | null;
  shared82H2HSimulatingGame: number | null;
  duelSimError: string | null;
  duelSimulatingGame: number | null;
  broadcastProgress: number;
  duelVerification: DuelGameVerification;
  localReady: boolean;
  opponentReady: boolean;
  readyCountdownMs: number | null;
  awaitingContinue: boolean;
  duelRecapGame: number | null;
  receiptsUnsupported: boolean;
  verificationReceipt: FixedFiveVerificationReceipt | null;
  verificationError: string | null;
  verificationInFlight: boolean;
  submittedReceipt: string | null;
  submittedPropose: ContentHash | null;
  confirmedFor: ContentHash | null;
  reranMismatch: boolean;
  mismatchReported: boolean;
  completeNotReady: boolean;
  busyAction: string | null;
  leaveBusy: boolean;
  rematchBusy: boolean;
}

export type FixedFiveRunnerEvent =
  | {
      kind: 'progress';
      completedGames: number;
      totalGames: number;
    }
  | {
      kind: 'results';
      entries: FixedFiveWorkerResultEntry[];
    }
  | {
      kind: 'duel-game';
      output: FixedFiveDuelGameOutput;
    }
  | {
      kind: 'shared82-h2h-game';
      output: FixedFiveShared82H2HGameOutput;
    }
  | {
      kind: 'complete';
      gamesDelivered: number;
    }
  | {
      kind: 'verified';
      receipt: FixedFiveVerificationReceipt;
    }
  | {
      kind: 'verification-failed';
      failures: string[];
    }
  | {
      kind: 'error';
      message: string;
    };

export interface FixedFiveRunnerPort {
  runShared82(input: {
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    bracket: OpponentBracketCore;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
    startGameNumber?: number;
    recordH2H?: boolean;
  }): void;
  runDuel(input: {
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
  }): void;
  runDuelGame(input: {
    roomId: string;
    gameNumber: number;
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
  }): void;
  runShared82H2HGame(input: {
    roomId: string;
    gameNumber: number;
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    bracket: OpponentBracket;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
  }): void;
  verify(input: FixedFiveVerificationInput): void;
  dispose(): void;
}

export interface FixedFiveSessionAssets {
  catalog: ClassicDraftCatalog;
  pool: FixedFiveCandidate[];
  poolById: Map<string, FixedFiveCandidate>;
  context: EngineContext;
  manifest: HoopRushManifest;
  profile: EraSimulationProfile;
  bracket: OpponentBracket;
  index: PlayersIndex;
}

interface FixedFiveReplayCache {
  replay: DraftReplay;
  commands: FixedFiveCommand[];
  commandCount: number;
  lastOrdinal: number;
  assets: FixedFiveSessionAssets;
  roomId: string;
  rootSeed: Seed;
  mode: FixedFiveRoomSnapshot['settings']['mode'];
  variant: FixedFiveRoomSnapshot['settings']['variant'];
  dataVersion: string;
  sourceMode: FixedFiveRoomSnapshot['settings']['sourceMode'];
  multiplayerVersion: string;
}

export interface FixedFiveRoomRepositoryPort {
  listCommands(roomId: string): Promise<FixedFiveCommand[]>;
  appendCommand(command: FixedFiveCommand): Promise<void>;
  saveActiveSnapshot(snapshot: FixedFiveRoomSnapshot, commandCursor: number): Promise<void>;
  loadPendingResult(roomId: string): Promise<{ run: FixedFiveCompetitionRun } | null>;
  savePendingResult(
    roomId: string,
    run: FixedFiveCompetitionRun,
    proposer: FixedFiveParticipantId,
  ): Promise<void>;
  clearPendingResult(roomId: string): Promise<void>;
}

export interface FixedFiveRoomSessionDeps {
  scheduleTick?: TickScheduler;
  roomId: string;
  transport: FixedFiveMultiplayerTransport;
  repository: FixedFiveRoomRepositoryPort;
  createRunner: (onEvent: (event: FixedFiveRunnerEvent) => void) => FixedFiveRunnerPort;
  loadAssets: () => Promise<FixedFiveSessionAssets | null>;
  buildTeam: (
    manifest: HoopRushManifest,
    teamId: string,
    displayName: string,
    refs: FixedFivePickRef[],
  ) => Promise<FixedFiveWorkerTeam>;
  loadMembership: (roomId: string) => FixedFiveRoomMembership | null;
  saveMembership: (membership: FixedFiveRoomMembership) => void;
  loadLobbyId: (roomId: string) => string | null;
  removeLobbyGuest: (lobbyId: string) => Promise<unknown>;
  now: () => number;
  newCommandId: () => string;
  friendlyError: (error: unknown) => string;
  loadActivityAt: (roomId: string) => number | null;
  saveActivityNow: (roomId: string) => void;
  prefersReducedMotion: () => boolean;
  guardStorage: {
    load(key: string): string | null;
    save(key: string, value: string): void;
  };
}

export type FixedFiveFlowContext = Pick<
  FixedFiveRoomSessionSnapshot,
  'room' | 'assets' | 'replay' | 'commands' | 'selfId' | 'phase'
>;

export class FixedFiveRoomSession {
  private readonly simulation: FixedFiveSimulationFlow;
  private readonly verification: FixedFiveVerificationFlow;
  private readonly deps: FixedFiveRoomSessionDeps;
  private readonly roomId: string;
  private readonly listeners = new Set<(snapshot: FixedFiveRoomSessionSnapshot) => void>();
  private readonly submittedTimeouts = new Set<string>();

  private disposed = false;
  private loading = true;
  private error: string | null = null;
  private notice: string | null = null;
  private noticeAtMs = 0;
  private draftError: string | null = null;
  private reconnecting = false;
  private syncing = false;
  private submissionsInFlight = 0;
  private autoFlowsDeferred = false;
  private room: FixedFiveRoomSnapshot | null = null;
  private commands: FixedFiveCommand[] = [];
  private replay: DraftReplay | null = null;
  private replayCache: FixedFiveReplayCache | null = null;
  private facts: RoomLogFacts = roomLogFacts([]);
  private assets: FixedFiveSessionAssets | null = null;
  private assetsError: string | null = null;
  private selfId: FixedFiveParticipantId = 'p1';
  private lobbyId: string | null = null;
  private phase: FixedFiveRoomPhase = 'lobby';
  private lastOrdinal = -1;

  private shared82H2HPendingGame: number | null = null;
  private shared82H2HConfirmedGame: number | null = null;
  private broadcastStartPending: number | null = null;
  private readonly seriesFlow: SeriesCoordinator;
  private readonly lifecycle = new RoomLifecycle();
  private attachment: RoomAttachment | null = null;
  private broadcastProgress = 0;
  private duelRecapGame: number | null = null;

  private busyAction: string | null = null;
  private leaveBusy = false;
  private rematchBusy = false;

  private unsubscribeTransport: (() => void) | null = null;
  private readonly timers: Array<() => void> = [];
  private readonly checkpoint: FixedFiveCheckpointWriter;
  private readonly reconcileTask = new CoalescedTask(() => this.reconcile());
  private readonly pendingReady = new PendingReadyCoordinator(DUEL_AUTO_START_RETRY_MS, () => {
    void this.readyForNextGame();
  });
  private readonly wakeHandler = (): void => {
    this.wake();
  };

  constructor(deps: FixedFiveRoomSessionDeps) {
    this.deps = deps;
    this.checkpoint = new FixedFiveCheckpointWriter(deps.repository);
    this.seriesFlow = new SeriesCoordinator(deps.now, DUEL_AUTO_START_RETRY_MS);
    this.seriesFlow.holdMs = FIXED_FIVE_DUEL_GAME_RESULTS_HOLD_MS;
    this.roomId = deps.roomId;
    this.simulation = new FixedFiveSimulationFlow(deps, this);
    this.verification = new FixedFiveVerificationFlow(deps, this);
  }

  getSnapshot(): FixedFiveRoomSessionSnapshot {
    return {
      ...this.simulation.getSnapshot(),
      ...this.verification.getSnapshot(),
      roomId: this.roomId,
      loading: this.loading,
      error: this.error ?? this.checkpoint.getError(),
      notice: this.notice,
      draftError: this.draftError,
      reconnecting: this.reconnecting,
      syncing: this.syncing,
      room: this.room,
      commands: this.commands,
      replay: this.replay,
      assets: this.assets,
      assetsError: this.assetsError,
      selfId: this.selfId,
      lobbyId: this.lobbyId,
      phase: this.phase,
      canRematch: this.canRematchNow(),
      duelBroadcast: this.isDuelBroadcast(),
      duelOutputs: this.simulation.duelOutputs,
      shared82Broadcast: this.isShared82Broadcast(),
      shared82H2HOutputs: this.simulation.shared82Outputs,
      shared82H2HPendingGame: this.shared82H2HPendingGame,
      shared82H2HError: this.isShared82Broadcast() ? this.simulation.singleGameError : null,
      shared82H2HSimulatingGame: this.isShared82Broadcast()
        ? this.simulation.simulatingGameNumber
        : null,
      duelSimError: this.isDuelBroadcast() ? this.simulation.singleGameError : null,
      duelSimulatingGame: this.isDuelBroadcast() ? this.simulation.simulatingGameNumber : null,
      broadcastProgress: this.broadcastProgress,
      duelVerification: this.duelVerification(),
      localReady: this.duelLocalReady(),
      opponentReady: this.duelOpponentReady(),
      readyCountdownMs: this.duelReadyCountdownMs(),
      awaitingContinue: this.duelAwaitingContinue(),
      duelRecapGame: this.duelRecapGame,
      busyAction: this.busyAction,
      leaveBusy: this.leaveBusy,
      rematchBusy: this.rematchBusy,
    };
  }

  subscribe(listener: (snapshot: FixedFiveRoomSessionSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async start(): Promise<void> {
    if (this.isDisposed() || this.attachment?.current()) return;
    this.attachment = this.lifecycle.begin(this.roomId);
    this.lobbyId = this.deps.loadLobbyId(this.roomId);
    this.verification.restore();
    const membership = this.deps.loadMembership(this.roomId);
    if (membership) this.selfId = membership.participantId;
    this.attachWakeHandlers();
    const schedule = this.deps.scheduleTick ?? intervalTickScheduler;
    this.timers.push(
      schedule(() => {
        void this.deps.transport
          .resolveTimeout(this.roomId)
          .catch(() => null)
          .then(() => this.sync())
          .catch(() => {});
      }, RESYNC_INTERVAL_MS),
      schedule(() => {
        this.maybeExpireNotice();
        this.tickDuel();
        void this.resolveOverdue();
      }, CLOCK_INTERVAL_MS),
      schedule(() => {
        this.tickShared82Reveal();
      }, REVEAL_INTERVAL_MS),
    );
    await this.boot();
  }

  dispose(): void {
    if (this.isDisposed()) return;
    this.disposed = true;
    this.lifecycle.dispose();
    this.unsubscribeTransport?.();
    this.unsubscribeTransport = null;
    this.simulation.dispose();
    this.verification.dispose();
    this.detachWakeHandlers();
    for (const stop of this.timers.splice(0)) stop();
    this.listeners.clear();
  }

  retrySimulation(): void {
    this.simulation.retry();
  }

  /**
   * Retry a failed room boot (transport or asset load) in place.
   *
   * The caller has already cleared any cached rejected asset load. The timers
   * registered by `start()` stay in place; only the transport subscription is
   * rebuilt so a retry never doubles polling or presence.
   */
  async retryStart(): Promise<void> {
    if (this.isDisposed() || this.loading) return;
    this.error = null;
    this.assetsError = null;
    this.unsubscribeTransport?.();
    this.unsubscribeTransport = null;
    await this.boot();
  }

  requestStatsRebuild(): void {
    this.simulation.requestStatsRebuild();
  }

  retryVerification(): void {
    this.verification.retry();
  }

  retryFinishing(): Promise<void> {
    return this.verification.retryFinishing();
  }

  context(): FixedFiveFlowContext {
    return {
      room: this.room,
      assets: this.assets,
      replay: this.replay,
      commands: this.commands,
      selfId: this.selfId,
      phase: this.phase,
    };
  }

  factsOf(): RoomLogFacts {
    return this.facts;
  }

  localResultOf(): FixedFiveLocalResult | null {
    return this.simulation.getSnapshot().localResult;
  }

  resetVerification(): void {
    this.verification.resetResult();
  }

  tickReveal(): void {
    this.tickShared82Reveal();
  }

  rerunSimulation(): Promise<void> {
    return this.simulation.rerun();
  }

  setBusyAction(action: string | null): void {
    this.busyAction = action;
  }

  setError(message: string): void {
    this.error = message;
  }

  advanceRevision(revision: number): void {
    if (this.room && revision > this.room.revision) this.room = { ...this.room, revision };
  }

  async refresh(): Promise<void> {
    await this.sync();
  }

  private async withBusyAction<T>(action: string, run: () => Promise<T>): Promise<T | null> {
    if (this.busyAction !== null) return null;
    this.busyAction = action;
    this.publish();
    try {
      return await run();
    } finally {
      if (!this.isDisposed()) {
        this.busyAction = null;
        this.publish();
      }
    }
  }

  async startDraft(): Promise<void> {
    if (this.selfId !== 'p1') return;
    await this.withBusyAction('start', () => this.sendCommand({ kind: 'start' }));
  }

  async pickPlayer(player: PlayersIndexEntry, slot: SlotIndex): Promise<void> {
    this.draftError = null;
    this.publish();
    const room = this.room;
    const replay = this.replay;
    if (!room || !replay) return;
    try {
      const playerId = player.playerId;
      const playerVersion = playerVersionId(
        player.playerId,
        player.franchiseId,
        player.eraId,
        player.seasonKey,
      );
      const mode = room.settings.mode;
      const hasOwn = (
        picks: readonly { participantId: FixedFiveParticipantId; playerId: string }[],
      ) => picks.some((pick) => pick.participantId === this.selfId && pick.playerId === playerId);
      const turnReady = (): boolean => {
        if (isFixedFiveDraftTurn(replay, this.selfId)) return true;
        this.draftError = 'Wait for your opponent to finish this pick.';
        this.publish();
        return false;
      };
      if (mode === 'sandbox-shared-82') {
        if (replay.mode !== 'sandbox-shared-82') {
          this.draftError = 'The draft is still syncing — try again in a moment.';
          this.publish();
          return;
        }
        if (hasOwn(replay.state.picks)) {
          await this.sendCommand({ kind: 'sandbox-reposition', playerId, slotIndex: slot });
          return;
        }
        if (!turnReady()) return;
        await this.sendCommand({
          kind: 'sandbox-place',
          playerId,
          playerVersionId: playerVersion,
          slotIndex: slot,
        });
        return;
      }
      if (mode === 'duel') {
        if (replay.mode === 'duel') {
          const roll = replay.state.currentRoll;
          if (!roll) {
            this.draftError = 'No active duel roll.';
            this.publish();
            return;
          }
          if (hasOwn(replay.state.picks)) {
            await this.sendCommand({ kind: 'duel-reposition', playerId, slotIndex: slot });
            return;
          }
          if (!turnReady()) return;
          await this.sendCommand({
            kind: 'duel-claim',
            playerId,
            slotIndex: slot,
            franchiseId: roll.franchiseId,
            eraId: roll.eraId,
          });
          return;
        }
        if (replay.mode === 'sandbox-duel') {
          if (hasOwn(replay.state.picks)) {
            await this.sendCommand({ kind: 'duel-reposition', playerId, slotIndex: slot });
            return;
          }
          if (!turnReady()) return;
          await this.sendCommand({
            kind: 'sandbox-place',
            playerId,
            playerVersionId: playerVersion,
            slotIndex: slot,
          });
          return;
        }
        this.draftError = 'No active duel roll.';
        this.publish();
        return;
      }
      if (replay.mode !== 'classic-shared-82') {
        await this.sendCommand({ kind: 'classic-pick', playerId, slotIndex: slot });
        return;
      }
      const draft = this.selfId === 'p1' ? replay.p1 : replay.p2;
      const kind = draft.picks.some((pick) => pick.playerId === playerId)
        ? 'classic-reposition'
        : 'classic-pick';
      await this.sendCommand({ kind, playerId, slotIndex: slot });
    } catch (e) {
      this.draftError = e instanceof Error ? e.message : String(e);
      this.publish();
    }
  }

  async reroll(axis: 'franchise' | 'era'): Promise<void> {
    this.draftError = null;
    this.publish();
    const ok = await this.sendCommand({ kind: 'reroll', axis });
    if (!ok && !this.isDisposed()) {
      this.draftError = 'Reroll was rejected — it may already be spent.';
      this.publish();
    }
  }

  async removeSlot(slot: SlotIndex): Promise<void> {
    await this.sendCommand({ kind: 'sandbox-remove', slotIndex: slot });
  }

  async lockLineup(): Promise<void> {
    await this.sendCommand({ kind: 'sandbox-lock' }, { retry: false });
  }

  retryDuelGame(): void {
    this.simulation.retryDuel();
  }

  retryShared82H2HGame(): void {
    if (!this.isShared82Broadcast()) return;
    const gameNumber = this.room?.broadcast?.gameNumber ?? this.simulation.advanceSeasonReveal();
    if (gameNumber === null) return;
    this.shared82H2HConfirmedGame = gameNumber;
    this.shared82H2HPendingGame = null;
    this.simulation.resetShared82Game(gameNumber);
    this.simulation.startShared82Game(gameNumber);
  }

  continueShared82H2HGame(): void {
    if (!this.isShared82Broadcast()) return;
    const gameNumber = this.shared82H2HPendingGame;
    if (gameNumber === null || this.room?.broadcast) return;
    this.shared82H2HConfirmedGame = gameNumber;
    this.shared82H2HPendingGame = null;
    this.publish();
    if (this.simulation.shared82Outputs[gameNumber]) void this.startBroadcast();
    else this.simulation.startShared82Game(gameNumber);
  }

  async readyForNextGame(): Promise<void> {
    if (!this.isDuelBroadcast() || this.room?.phase !== 'preparing-game') return;
    const gameNumber = this.duelCurrentGameNumber();
    if (gameNumber === null) return;
    await this.sendCommand({ kind: 'ready-next-game', gameNumber, ready: true }, { quiet: true });
  }

  async startBroadcast(auto = false): Promise<void> {
    if (this.isDuelBroadcast()) {
      const gameNumber = this.duelCurrentGameNumber();
      if (gameNumber === null) return;
      await this.sendCommand(
        {
          kind: 'broadcast-start',
          gameNumber,
          ...(auto ? { auto: true } : {}),
        },
        { quiet: true },
      );
      return;
    }
    if (!this.isShared82Broadcast() || this.broadcastStartPending !== null) return;
    const gameNumber = this.simulation.advanceSeasonReveal();
    const room = this.room;
    if (gameNumber === null || !room || room.broadcast) return;
    if (!this.simulation.shared82Outputs[gameNumber]) {
      this.simulation.startShared82Game(gameNumber);
      return;
    }
    const eligibleGameNumbers = this.shared82H2HGameNumbers();
    if (eligibleGameNumbers.length === 0 || this.shared82H2HConfirmedGame !== gameNumber) return;
    this.broadcastStartPending = gameNumber;
    try {
      const accepted = await this.sendCommand({
        kind: 'broadcast-start',
        gameNumber,
        eligibleGameNumbers,
      });
      if (!accepted && !this.isDisposed() && this.room?.broadcast?.gameNumber !== gameNumber) {
        this.simulation.setSingleGameError('The head-to-head broadcast could not be started.');
        this.publish();
      }
    } finally {
      if (this.broadcastStartPending === gameNumber) this.broadcastStartPending = null;
    }
  }

  beginPlayback(): void {
    if (this.isDisposed()) return;
    const broadcast = this.duelBroadcastOf();
    if (!broadcast) return;
    this.broadcastProgress = this.seriesFlow.beginBroadcast(
      broadcast.startedAtIso,
      broadcast.durationMs,
    );
    this.publish();
  }

  advancePlayback(deltaMs: number): void {
    if (this.isDisposed()) return;
    const broadcast = this.duelBroadcastOf();
    if (!broadcast) return;
    const outcome = this.seriesFlow.advanceBroadcast(deltaMs, broadcast.durationMs);
    this.broadcastProgress = outcome.progress;
    if (outcome.completed) this.duelRecapGame = broadcast.gameNumber;
    this.publish();
    if (this.broadcastProgress >= 1) this.maybeProposeOrConfirmGame();
  }

  continueAfterGame(): void {
    if (this.isDisposed()) return;
    const gameNumber = this.duelRecapGame ?? this.duelCurrentGameNumber();
    if (gameNumber === null) return;
    this.seriesFlow.playback.approve(gameNumber);
    this.pendingReady.schedule(gameNumber + 1);
    this.publish();
    this.maybeProposeOrConfirmGame();
  }

  async leaveRoom(): Promise<boolean> {
    if (this.isDisposed()) return false;
    this.leaveBusy = true;
    this.publish();
    try {
      this.simulation.stopSimulation();
      this.simulation.stopDuel();
      await this.deps.transport.leave(this.roomId, this.selfId);
      return true;
    } catch (e) {
      if (!this.isDisposed()) this.error = this.deps.friendlyError(e);
      return false;
    } finally {
      if (!this.isDisposed()) {
        this.leaveBusy = false;
        this.publish();
      }
    }
  }

  async removeGuest(): Promise<void> {
    if (this.busyAction !== null || this.selfId !== 'p1' || this.phase !== 'lobby') return;
    this.error = null;
    await this.withBusyAction('remove', async () => {
      try {
        const snapshot = this.lobbyId
          ? (await this.deps.removeLobbyGuest(this.lobbyId),
            (await this.deps.transport.resume(this.roomId)).snapshot)
          : await this.deps.transport.removeGuest(this.roomId, 'p2');
        if (this.isDisposed()) return;
        this.applyRoomSnapshot(snapshot);
        this.recomputePhase();
        this.publish();
      } catch (e) {
        if (!this.isDisposed()) this.error = this.deps.friendlyError(e);
      }
    });
  }

  async rematchAction(): Promise<{ roomId: string } | null> {
    if (this.rematchBusy) return null;
    this.rematchBusy = true;
    this.error = null;
    this.publish();
    try {
      const other = this.selfId === 'p1' ? 'p2' : 'p1';
      if (!this.facts.rematchRequested[this.selfId]) {
        await this.sendCommand({ kind: 'rematch-request' });
      }
      if (this.facts.rematchRequested[other] && !this.facts.rematchConfirmed[this.selfId]) {
        await this.sendCommand({ kind: 'rematch-confirm' });
      }
      if (this.canRematchNow()) {
        return await this.createRematch();
      }
      this.setNotice('Rematch requested — it starts once your opponent hits rematch too.');
      this.publish();
      return null;
    } catch (e) {
      if (!this.isDisposed()) this.error = this.deps.friendlyError(e);
      this.publish();
      return null;
    } finally {
      if (!this.isDisposed()) {
        this.rematchBusy = false;
        this.publish();
      }
    }
  }

  private async createRematch(): Promise<{ roomId: string } | null> {
    try {
      const { snapshot: next, code } = await this.deps.transport.rematch(this.roomId);
      this.deps.saveMembership({ roomId: next.roomId, participantId: this.selfId, code });
      return { roomId: next.roomId };
    } catch (e) {
      if (!this.isDisposed()) this.error = this.deps.friendlyError(e);
      this.publish();
      return null;
    }
  }

  private canRematchNow(): boolean {
    return (
      this.facts.rematchRequested.p1 &&
      this.facts.rematchRequested.p2 &&
      this.facts.rematchConfirmed.p1 &&
      this.facts.rematchConfirmed.p2 &&
      this.room?.phase === 'completed'
    );
  }

  private attachWakeHandlers(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('focus', this.wakeHandler);
    window.addEventListener('online', this.wakeHandler);
  }

  private detachWakeHandlers(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('focus', this.wakeHandler);
    window.removeEventListener('online', this.wakeHandler);
  }

  private wake(): void {
    if (this.isDisposed()) return;
    this.reconnecting = true;
    this.publish();
    void this.sync()
      .then(() => {
        if (this.isDisposed()) return;
        if (this.error === null) this.setNotice('Back in sync with the room.');
      })
      .finally(() => {
        if (this.isDisposed()) return;
        this.reconnecting = false;
        this.publish();
      });
  }

  private async boot(): Promise<void> {
    if (this.isDisposed()) return;
    this.loading = true;
    this.publish();
    try {
      const transport = this.deps.transport;
      const resumed = await transport.resume(this.roomId);
      if (this.isDisposed()) return;
      const room = resumed.snapshot;
      this.applyRoomSnapshot(room);
      this.selfId = resumed.membership.participantId;
      this.deps.saveMembership({
        ...resumed.membership,
        code: room.code ?? resumed.membership.code,
      });
      const [storedCommands, loadedAssets] = await Promise.all([
        this.deps.repository.listCommands(this.roomId).catch(() => []),
        this.deps.loadAssets().catch((e: unknown) => {
          this.assetsError = e instanceof Error ? e.message : String(e);
          return null;
        }),
      ]);
      if (this.isDisposed()) return;
      this.assets = loadedAssets;
      const restored = restoreFixedFiveCommandSyncState(storedCommands);
      this.commands = restored.commands;
      this.lastOrdinal = restored.lastOrdinal;
      this.checkpoint.restore(restored.lastOrdinal);
      this.refreshDerived();
      if (!room.rootSeed) {
        this.error = 'Room is missing its server seed — it cannot be simulated.';
      }
      if (this.isDisposed()) return;
      this.publish();
      this.unsubscribeTransport = transport.subscribe(
        this.roomId,
        () => {
          if (this.isDisposed()) return;
          this.reconnecting = false;
          void this.sync();
        },
        (error) => {
          if (this.isDisposed()) return;
          this.error = this.deps.friendlyError(error);
          this.publish();
        },
      ).unsubscribe;
      await this.sync();
      if (this.verification.getSnapshot().receiptsUnsupported) {
        try {
          await transport.verificationChallenge(this.roomId);
          if (this.isDisposed()) return;
          this.verification.enableReceipts();
          await this.sync();
        } catch (e) {
          if (!isMissingFunctionError(e) && !this.isDisposed()) {
            this.error = this.deps.friendlyError(e);
          }
        }
      }
    } catch (e) {
      if (!this.isDisposed()) this.error = this.deps.friendlyError(e);
    } finally {
      if (!this.isDisposed()) {
        this.loading = false;
        this.publish();
      }
    }
  }

  publish(): void {
    if (this.isDisposed()) return;
    const snapshot = this.getSnapshot();
    for (const listener of [...this.listeners]) listener(snapshot);
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  private refreshDerived(): void {
    this.replay = this.computeReplay();
    this.facts = roomLogFacts(this.commands);
    this.recomputePhase();
  }

  private computeReplay(): DraftReplay | null {
    const room = this.room;
    const assets = this.assets;
    if (!room || !assets || !room.rootSeed) return null;
    const { mode, variant, versions, sourceMode } = room.settings;
    const cache = this.replayCache;
    if (
      cache &&
      cache.assets === assets &&
      cache.roomId === room.roomId &&
      cache.rootSeed === room.rootSeed &&
      cache.mode === mode &&
      cache.variant === variant &&
      cache.dataVersion === versions.dataVersion &&
      cache.sourceMode === sourceMode &&
      cache.multiplayerVersion === versions.multiplayerVersion &&
      this.canAppendToReplayCache(cache)
    ) {
      try {
        const replay = replayFixedFiveLogTail(
          cache.replay,
          assets,
          this.commands.slice(cache.commandCount),
        );
        this.replayCache = {
          ...cache,
          replay,
          commands: this.commands,
          commandCount: this.commands.length,
          lastOrdinal: this.lastOrdinal,
        };
        return replay;
      } catch {
        // A failed tail application falls back to a full replay.
      }
    }
    try {
      const replay = replayFixedFiveLog(
        mode,
        room.roomId,
        room.rootSeed,
        versions.dataVersion,
        variant,
        assets,
        this.commands,
        sourceMode,
      );
      this.replayCache = {
        replay,
        commands: this.commands,
        commandCount: this.commands.length,
        lastOrdinal: this.lastOrdinal,
        assets,
        roomId: room.roomId,
        rootSeed: room.rootSeed,
        mode,
        variant,
        dataVersion: versions.dataVersion,
        sourceMode,
        multiplayerVersion: versions.multiplayerVersion,
      };
      return replay;
    } catch {
      this.replayCache = null;
      return null;
    }
  }

  private canAppendToReplayCache(cache: FixedFiveReplayCache): boolean {
    if (this.commands.length < cache.commandCount) return false;
    for (let index = 0; index < cache.commandCount; index += 1) {
      const cached = cache.commands[index];
      const current = this.commands[index];
      if (!cached || !current) return false;
      if (cached.commandId !== current.commandId || cached.ordinal !== current.ordinal) {
        return false;
      }
    }
    for (let index = cache.commandCount; index < this.commands.length; index += 1) {
      if ((this.commands[index]?.ordinal ?? -1) <= cache.lastOrdinal) return false;
    }
    return true;
  }

  recomputePhase(): void {
    this.phase =
      this.room && this.replay
        ? deriveEffectivePhase(this.room.phase, this.replay, this.simulation.getSnapshot().simDone)
        : (this.room?.phase ?? 'lobby');
  }

  setNotice(message: string | null): void {
    this.notice = message;
    this.noticeAtMs = message === null ? 0 : this.deps.now();
  }

  private maybeExpireNotice(): void {
    if (this.notice === null || this.noticeAtMs === 0) return;
    if (this.deps.now() - this.noticeAtMs < NOTICE_TTL_MS) return;
    this.setNotice(null);
    this.publish();
  }

  sync(): Promise<void> {
    return this.reconcileTask.request();
  }

  private async reconcile(): Promise<void> {
    if (this.isDisposed() || !this.room) return;
    this.syncing = true;
    this.publish();
    try {
      const { snapshot, commands: fresh } = await this.deps.transport.sync(
        this.roomId,
        this.lastOrdinal,
      );
      if (this.isDisposed()) return;
      const merged = mergeFixedFiveCommands(this.commands, fresh);
      if (merged.length > snapshot.commandCount) {
        void this.sync();
        return;
      }
      this.applyRoomSnapshot(snapshot);
      if (fresh.length > 0) {
        this.commands = merged;
        const byOrdinal = new Map(merged.map((c) => [c.ordinal, c] as const));
        let contiguous = this.lastOrdinal;
        while (byOrdinal.has(contiguous + 1)) contiguous += 1;
        this.lastOrdinal = contiguous;
        this.deps.saveActivityNow(this.roomId);
        this.refreshDerived();
      } else {
        this.recomputePhase();
      }
      const room = this.room;
      await this.checkpoint.save(room, this.commands, this.lastOrdinal, () => !this.isDisposed());
    } catch (e) {
      if (!this.isDisposed()) this.error = this.deps.friendlyError(e);
    } finally {
      if (!this.isDisposed()) {
        this.syncing = false;
      }
    }
    if (this.isDisposed()) return;
    this.publish();
    if (this.checkpoint.getError() === null) this.runAutoFlows();
  }

  runAutoFlows(): void {
    if (this.isDisposed() || this.checkpoint.getError() !== null) return;
    if (this.submissionsInFlight > 0) {
      this.autoFlowsDeferred = true;
      return;
    }
    this.autoFlowsDeferred = false;
    this.simulation.startDuel();
    this.simulation.finalizeDuelIfReady();
    this.maybeProposeOrConfirmGame();
    this.maybeReadyNextGame();
    this.simulation.maybeStart();
    this.simulation.maybeRebuildStats();
    this.verification.tick();
  }

  isDuelBroadcast(): boolean {
    const room = this.room;
    return room !== null && isDuelBroadcastRoom(room.settings);
  }

  isShared82Broadcast(): boolean {
    const room = this.room;
    return room !== null && isShared82BroadcastRoom(room.settings);
  }

  private isGamecastBroadcast(): boolean {
    return this.isDuelBroadcast() || this.isShared82Broadcast();
  }

  private shared82H2HGameNumbers(): number[] {
    if (!this.assets) return [];
    const weakest = findWeakestOpponent(this.assets.bracket);
    return h2hGameNumbersFor(this.assets.bracket, weakest.opponentId);
  }

  private tickShared82Reveal(): void {
    if (this.isDisposed() || !this.isShared82Broadcast()) return;
    const target = this.simulation.advanceSeasonReveal();
    this.maybeProposeOrConfirmGame();
    if (target === null) {
      if (this.shared82H2HPendingGame !== null) {
        this.shared82H2HPendingGame = null;
        this.publish();
      }
      return;
    }
    if (this.room?.broadcast?.gameNumber === target) {
      this.shared82H2HPendingGame = null;
      this.shared82H2HConfirmedGame = target;
      this.simulation.startShared82Game(target);
      return;
    }
    if (this.room?.broadcast) return;
    if (this.simulation.singleGameError !== null) return;
    if (this.shared82H2HConfirmedGame !== target) {
      if (this.shared82H2HPendingGame !== target) {
        this.shared82H2HPendingGame = target;
        this.publish();
      }
      return;
    }
    this.shared82H2HPendingGame = null;
    if (this.simulation.shared82Outputs[target]) void this.startBroadcast();
    else this.simulation.startShared82Game(target);
  }

  private duelCurrentGameNumber(): number | null {
    return this.room?.series?.currentGameNumber ?? null;
  }

  private duelBroadcastOf(): FixedFiveBroadcast | null {
    return this.room?.broadcast ?? null;
  }

  private duelMemberReady(participantId: FixedFiveParticipantId): boolean {
    return this.seriesFlow.memberReady(
      this.room?.members ?? [],
      participantId,
      this.duelCurrentGameNumber(),
    );
  }

  private duelLocalReady(): boolean {
    return this.duelMemberReady(this.selfId);
  }
  private duelOpponentReady(): boolean {
    return this.duelMemberReady(otherSeriesParticipant(this.selfId));
  }

  private duelReadyCountdownMs(): number | null {
    if (!this.isDuelBroadcast()) return null;
    return this.seriesFlow.readyCountdown(
      this.duelOpponentReady(),
      FIXED_FIVE_DUEL_GAME_READY_TIMEOUT_MS,
    );
  }

  private duelAwaitingContinue(): boolean {
    const game = this.duelRecapGame;
    return game !== null && !this.duelContinueApproved(game);
  }

  private duelContinueApproved(gameNumber: number): boolean {
    return this.seriesFlow.continueApproved(gameNumber, FIXED_FIVE_DUEL_GAME_RESULTS_HOLD_MS);
  }

  private duelVerification(): DuelGameVerification {
    const gameNumber =
      this.room?.broadcast?.gameNumber ?? this.duelRecapGame ?? this.duelCurrentGameNumber();
    if (gameNumber === null) return 'pending';
    const confirms = this.facts.gameConfirms.filter((entry) => entry.gameNumber === gameNumber);
    if (confirms.some((entry) => !entry.verified)) return 'mismatch';
    const verified = confirms.filter((entry) => entry.verified);
    const actors = new Set(verified.map((entry) => entry.actor));
    if (
      verified.length >= 2 &&
      actors.size >= 2 &&
      new Set(verified.map((entry) => entry.digest)).size === 1
    ) {
      return 'verified';
    }
    return 'pending';
  }

  private duelWinnerOf(
    output: FixedFiveDuelGameOutput | FixedFiveShared82H2HGameOutput,
  ): FixedFiveParticipantId {
    return output.result.winner === 'home'
      ? output.homeParticipantId
      : otherSeriesParticipant(output.homeParticipantId);
  }

  private maybeProposeOrConfirmGame(): void {
    if (this.isDisposed() || !this.isGamecastBroadcast()) return;
    const room = this.room;
    const gameNumber = this.isDuelBroadcast()
      ? (room?.series?.currentGameNumber ?? null)
      : (room?.broadcast?.gameNumber ?? null);
    if (!room || gameNumber === null) return;
    if (room.phase !== 'broadcasting' && room.phase !== 'game-results') return;
    const output = this.isDuelBroadcast()
      ? this.simulation.duelOutputs[gameNumber]
      : this.simulation.shared82Outputs[gameNumber];
    this.seriesFlow.holdMs = this.isDuelBroadcast() ? FIXED_FIVE_DUEL_GAME_RESULTS_HOLD_MS : 0;
    const better = otherSeriesParticipant(this.selfId);
    this.seriesFlow.coordinateGame({
      phase: room.phase,
      progress: this.broadcastProgress,
      busy: this.busyAction !== null,
      selfId: this.selfId,
      output: output ?? null,
      proposals: {
        [this.selfId]: this.facts.gameProposals.find(
          (proposal) => proposal.actor === this.selfId && proposal.gameNumber === gameNumber,
        )?.digest,
        [better]: this.facts.gameProposals.find(
          (proposal) => proposal.actor === better && proposal.gameNumber === gameNumber,
        )?.digest,
      },
      current: () => !this.isDisposed(),
      propose: (gameOutput) =>
        this.sendCommand({
          kind: 'propose-game-result',
          gameNumber: gameOutput.gameNumber,
          winner: this.duelWinnerOf(gameOutput),
          resultDigest: gameOutput.resultDigest,
          tapeDigest: gameOutput.tapeDigest,
          inputDigest: gameOutput.inputDigest,
        }),
      confirm: (gameOutput, verified) =>
        this.sendCommand({
          kind: 'confirm-game-result',
          gameNumber: gameOutput.gameNumber,
          resultDigest: gameOutput.resultDigest,
          verified,
        }),
      mismatch: () => {
        void this.deps.transport.fail(this.roomId).catch(() => {});
      },
    });
  }

  private tickDuel(): void {
    if (this.isDisposed() || !this.isDuelBroadcast()) return;
    this.maybeProposeOrConfirmGame();
    this.maybeReadyNextGame();
    if (this.room?.phase !== 'preparing-game') return;
    if (
      this.seriesFlow.shouldAutoStart(
        this.duelLocalReady(),
        this.duelOpponentReady(),
        FIXED_FIVE_DUEL_GAME_READY_TIMEOUT_MS,
      )
    ) {
      void this.startBroadcast(!(this.duelLocalReady() && this.duelOpponentReady()));
    }
  }

  private applyRoomSnapshot(snapshot: FixedFiveRoomSnapshot): void {
    if (this.isDisposed()) return;
    const previous = this.room;
    if (previous && snapshot.revision < previous.revision) return;
    this.room = snapshot;
    if (this.seriesFlow.observe(snapshot.phase, snapshot.broadcast?.gameNumber ?? null)) {
      this.broadcastProgress = 0;
      this.duelRecapGame = null;
      const game = snapshot.broadcast?.gameNumber;
      if (game !== undefined) {
        this.seriesFlow.proposals.delete(game);
        this.seriesFlow.confirmations.delete(game);
      }
    }
    if (snapshot.phase === 'preparing-game' && this.duelRecapGame !== null) {
      this.duelRecapGame = null;
    }
    if (
      this.isDuelBroadcast() &&
      snapshot.phase === 'game-results' &&
      snapshot.broadcast !== null &&
      previous?.broadcast?.gameNumber !== snapshot.broadcast.gameNumber
    ) {
      this.seriesFlow.playback.resumeReview(this.deps.now());
      if (this.duelRecapGame === null) {
        this.duelRecapGame = snapshot.broadcast.gameNumber;
        this.broadcastProgress = 1;
      }
    }
    if (
      this.isShared82Broadcast() &&
      snapshot.seasonBroadcast?.lastCompletedGameNumber !== null &&
      snapshot.seasonBroadcast?.lastCompletedGameNumber !== undefined &&
      previous?.seasonBroadcast?.lastCompletedGameNumber !==
        snapshot.seasonBroadcast.lastCompletedGameNumber
    ) {
      this.simulation.revealSeasonBroadcast(snapshot.seasonBroadcast.lastCompletedGameNumber);
    }
    this.completeElapsedBroadcast();
  }

  private maybeReadyNextGame(): void {
    this.pendingReady.tick({
      disposed: this.isDisposed(),
      busy: this.submissionsInFlight > 0,
      phase: this.phase,
      currentGameNumber: this.duelCurrentGameNumber(),
      localReady: this.duelLocalReady(),
      now: this.deps.now(),
      terminalPhases: ['awaiting-confirmation', 'completed', 'integrity-failed', 'expired'],
    });
  }

  private completeElapsedBroadcast(): void {
    const room = this.room;
    const broadcast = room?.broadcast;
    if (!broadcast || !this.isGamecastBroadcast()) return;
    if (room.phase !== 'broadcasting' && room.phase !== 'game-results') return;
    if (this.duelRecapGame === broadcast.gameNumber) return;
    const startedAt = Date.parse(broadcast.startedAtIso);
    if (!Number.isFinite(startedAt)) return;
    const now = this.deps.now();
    if (now < startedAt + broadcast.durationMs) return;
    this.seriesFlow.beginBroadcast(broadcast.startedAtIso, broadcast.durationMs);
    this.seriesFlow.advanceBroadcast(0, broadcast.durationMs);
    this.broadcastProgress = 1;
    this.duelRecapGame = broadcast.gameNumber;
    this.maybeProposeOrConfirmGame();
  }

  async sendCommand(
    payload: FixedFiveCommandPayload,
    options?: {
      actor?: FixedFiveParticipantId;
      commandId?: string;
      retry?: boolean;
      quiet?: boolean;
    },
  ): Promise<boolean> {
    this.error = null;
    const commandId = this.newCommandId(options?.commandId);
    this.submissionsInFlight += 1;
    try {
      const result = await submitFixedFiveCommand({
        submitCommand: (command) => this.deps.transport.submitCommand(command),
        roomId: this.brandedRoomId(),
        commandId,
        actorParticipantId: options?.actor ?? this.selfId,
        payload,
        expectedRevision: this.room?.revision,
        resync: async () => {
          try {
            const fresh = await this.deps.transport.snapshot(this.roomId);
            if (!this.isDisposed()) this.applyRoomSnapshot(fresh);
          } catch {}
          await this.sync();
          return this.room?.revision;
        },
        retry: options?.retry,
        retryAfterResync: () => this.verification.canRetry(payload),
      });
      if (this.isDisposed()) return false;
      const receipt = result.receipt;
      if (this.room && receipt.revision > this.room.revision) {
        this.room = { ...this.room, revision: receipt.revision };
      }
      if (result.retried && receipt.accepted) {
        this.setNotice('Room changed while sending — resynced and recovered.');
      }
      if (!receipt.accepted && receipt.rejectionCode === 'stale-revision') {
        if (!options?.quiet) {
          this.setNotice('Stale command — resyncing before a retry.');
          this.error = result.retried
            ? 'The room changed again during the retry. The command was not applied.'
            : 'The room changed and invalidated this command. It was not applied.';
          this.publish();
        }
        return false;
      }
      if (!receipt.accepted) {
        if (!options?.quiet) {
          this.error = `Command rejected: ${receipt.rejectionCode ?? 'unknown'}`;
          this.publish();
        }
        return false;
      }
      this.deps.saveActivityNow(this.roomId);
      await this.sync();
      return true;
    } catch (e) {
      if (!this.isDisposed()) {
        if (!options?.quiet) this.error = this.deps.friendlyError(e);
        this.publish();
      }
      return false;
    } finally {
      this.submissionsInFlight -= 1;
      if (this.submissionsInFlight === 0 && this.autoFlowsDeferred) {
        this.autoFlowsDeferred = false;
        this.runAutoFlows();
      }
    }
  }

  private async resolveOverdue(): Promise<void> {
    const room = this.room;
    const assets = this.assets;
    const replay = this.replay;
    if (
      this.isDisposed() ||
      !room ||
      !assets ||
      !room.rootSeed ||
      !replay ||
      this.phase !== 'drafting'
    ) {
      return;
    }
    const deadline = room.deadline;
    if (!deadline || this.deps.now() < Date.parse(deadline.deadlineAt)) return;
    const { participantId: participant, pickOrdinal: ordinal } = deadline;
    if (participant !== this.selfId) return;
    const key = `${participant}:${String(ordinal)}`;
    if (this.submittedTimeouts.has(key)) return;
    if (
      this.commands.some(
        (command) =>
          command.actorParticipantId === participant &&
          command.payload.kind === 'timeout-autopick' &&
          command.payload.pickOrdinal === ordinal,
      )
    ) {
      return;
    }
    const pick = computeDueAutopick(room.settings.mode, room.rootSeed, replay, assets, participant);
    if (!pick) return;
    const payload = {
      kind: 'timeout-autopick' as const,
      playerId: pick.playerId,
      playerVersionId: pick.playerVersionId,
      slotIndex: pick.slotIndex,
      pickOrdinal: ordinal,
      seedPath: pick.seedPath,
    };
    this.submittedTimeouts.add(key);
    try {
      const stored = await this.deps.transport.commitFallback(
        this.roomId,
        deadline.cursor,
        payload,
        room.revision,
      );
      const currentRoom = this.room;
      if (this.isDisposed() || !currentRoom) return;
      if (stored.revision > currentRoom.revision) {
        this.room = { ...currentRoom, revision: stored.revision };
      }
      if (!stored.stored) {
        this.submittedTimeouts.delete(key);
        this.publish();
        return;
      }
      await this.deps.transport.resolveTimeout(this.roomId);
      await this.sync();
    } catch (e) {
      this.submittedTimeouts.delete(key);
      if (isMissingFunctionError(e)) {
        this.verification.markReceiptsUnsupported();
        this.submittedTimeouts.add(key);
        void this.sendCommand(payload, {
          actor: participant,
          commandId: ordinalTimeoutCommandId(deadline.cursor, ordinal),
        });
        return;
      }
      if (!this.isDisposed()) {
        this.error = this.deps.friendlyError(e);
        this.publish();
      }
    }
  }

  private newCommandId(provided?: string): CommandId {
    return provided
      ? commandIdSchema.parse(provided)
      : commandIdSchema.parse(this.deps.newCommandId());
  }

  private brandedRoomId(): Id {
    return idSchema.parse(this.roomId);
  }
}

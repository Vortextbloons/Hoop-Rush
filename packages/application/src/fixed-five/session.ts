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
  type FixedFiveCommand,
  type FixedFiveCommandPayload,
  type FixedFiveCompetitionResult,
  type FixedFiveCompetitionRun,
  type FixedFiveDuelGameOutput,
  type FixedFiveMultiplayerTransport,
  type FixedFiveParticipantId,
  type FixedFiveRoomMembership,
  type FixedFiveRoomPhase,
  type FixedFiveRoomSnapshot,
  type FixedFiveShared82H2HGameOutput,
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
import { otherSeriesParticipant } from '../multiplayer/series-coordinator.ts';
import type { TickScheduler } from '../runtime/index.ts';
import { ordinalTimeoutCommandId } from '../multiplayer/in-memory-transport-support.ts';
import type { RoomSessionRepository } from '../multiplayer/room-lifecycle.ts';
import {
  SeriesRoomSession,
  type SeriesRoomSessionDeps,
} from '../multiplayer/series-room-session.ts';
import { isDuelBroadcastRoom, isShared82BroadcastRoom } from './room-capabilities.ts';
import { submitFixedFiveCommand } from './command-submit.ts';
import { FixedFiveSimulationFlow } from './competition-flow.ts';
import { FixedFiveVerificationFlow, isMissingFunctionError } from './verification-flow.ts';
export { refsForParticipant } from './pick-refs.ts';

const DUEL_AUTO_START_RETRY_MS = 5000;
const NOTICE_TTL_MS = 6_000;
const PERIODIC_RESOLVE_TIMEOUT_MS = 15_000;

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

interface FixedFiveRestoreState {
  commands: FixedFiveCommand[];
}

type FixedFiveSeriesDeps = SeriesRoomSessionDeps<
  FixedFiveRoomMembership,
  FixedFiveRoomSnapshot,
  never,
  FixedFiveCommandPayload,
  FixedFiveCommand,
  FixedFiveRestoreState,
  never,
  never
>;

export class FixedFiveRoomSession extends SeriesRoomSession<
  {
    snapshot: FixedFiveRoomSnapshot;
    phase: FixedFiveRoomPhase;
    output: FixedFiveDuelGameOutput | FixedFiveShared82H2HGameOutput;
    resultRow: never;
    payload: FixedFiveCommandPayload;
    command: FixedFiveCommand;
    verification: { gameNumber: number };
    storedVerification: FixedFiveRestoreState;
    completed: never;
    membership: FixedFiveRoomMembership;
    transient: never;
  },
  FixedFiveSeriesDeps
> {
  private readonly simulation: FixedFiveSimulationFlow;
  private readonly verificationFlow: FixedFiveVerificationFlow;
  private readonly sessionDeps: FixedFiveRoomSessionDeps;
  private readonly roomIdValue: string;
  private readonly submittedTimeouts = new Set<string>();

  private loading = true;
  private noticeAtMs = 0;
  private draftError: string | null = null;
  private reconnecting = false;
  private syncing = false;
  private submissionsInFlight = 0;
  private autoFlowsDeferred = false;
  private replay: DraftReplay | null = null;
  private replayCache: FixedFiveReplayCache | null = null;
  private facts: RoomLogFacts = roomLogFacts([]);
  private assets: FixedFiveSessionAssets | null = null;
  private assetsError: string | null = null;
  private selfId: FixedFiveParticipantId = 'p1';
  private lobbyId: string | null = null;
  private effectivePhase: FixedFiveRoomPhase = 'lobby';
  private lastOrdinal = -1;

  private shared82H2HPendingGame: number | null = null;
  private shared82H2HConfirmedGame: number | null = null;
  private broadcastStartPending: number | null = null;
  private broadcastProgress = 0;
  private duelRecapGame: number | null = null;

  private busyAction: string | null = null;
  private leaveBusy = false;
  private rematchBusy = false;
  private readonly checkpoint: FixedFiveCheckpointWriter;
  private prevSnapshot: FixedFiveRoomSnapshot | null = null;
  private receiptProbeDone = false;
  private lastPeriodicResolveAtMs = 0;
  private readonly wakeHandler = (): void => {
    this.wake();
  };

  constructor(deps: FixedFiveRoomSessionDeps) {
    const repository: RoomSessionRepository<FixedFiveRestoreState, never, never> = {
      loadActive: async (roomId) => ({
        commands: await deps.repository.listCommands(roomId).catch(() => []),
      }),
      loadCompleted: () => Promise.resolve(null),
      loadResults: () => Promise.resolve([]),
      complete: () =>
        Promise.reject(
          new Error('Fixed Five completion is server-side; repository.complete is unused.'),
        ),
    };
    super(
      {
        now: deps.now,
        newCommandId: deps.newCommandId,
        friendlyError: deps.friendlyError,
        loadMembership: deps.loadMembership,
        saveMembership: deps.saveMembership,
        scheduleTick: deps.scheduleTick,
        transport: {
          resume: (roomId) => deps.transport.resume(roomId),
          subscribe: (roomId, onSnapshot, onError) =>
            deps.transport.subscribe(roomId, onSnapshot, (error) => {
              onError(error);
            }),
          subscribeTransient: () => ({ unsubscribe: () => {} }),
          sync: (roomId, afterOrdinal) => deps.transport.sync(roomId, afterOrdinal ?? -1),
          submitCommand: (command) => deps.transport.submitCommand(command),
          commitFallback: (roomId, cursor, payload, revision) =>
            deps.transport.commitFallback(roomId, cursor, payload, revision),
          resolveTimeout: (roomId) => deps.transport.resolveTimeout(roomId),
          rematch: (roomId) => deps.transport.rematch(roomId),
          join: (code) => deps.transport.join(code),
          leave: (roomId, participantId) => deps.transport.leave(roomId, participantId),
          removeGuest: (roomId, participantId) => deps.transport.removeGuest(roomId, participantId),
          fail: (roomId) => deps.transport.fail(roomId),
        },
        repository,
      },
      {
        retryMs: DUEL_AUTO_START_RETRY_MS,
        holdMs: FIXED_FIVE_DUEL_GAME_RESULTS_HOLD_MS,
        readyWindowMs: FIXED_FIVE_DUEL_GAME_READY_TIMEOUT_MS,
        // Shared-82 reveal pacing (the pre-migration 240ms reveal timer).
        tickMs: 240,
      },
    );
    this.sessionDeps = deps;
    this.roomIdValue = deps.roomId;
    this.checkpoint = new FixedFiveCheckpointWriter(deps.repository);
    this.simulation = new FixedFiveSimulationFlow(deps, this);
    this.verificationFlow = new FixedFiveVerificationFlow(deps, this);
    this.onSnapshot = (snapshot) => {
      this.handleSnapshot(snapshot);
    };
  }

  protected readonly missingMembershipMessage =
    'You are not a member of this room. Join from the Fixed Five lobby.';
  protected readonly rejectedLabel = 'Fixed Five command rejected';

  protected ordinalOf = (command: FixedFiveCommand): number => command.ordinal;

  protected membershipRequired(): boolean {
    return false;
  }

  protected tolerateIncompleteSync(): boolean {
    // The pre-migration reconcile applied authoritative snapshots even when
    // the local command log lagged them; the log catches up on a later sync.
    return true;
  }

  protected hasAssets(): boolean {
    // Fixed Five boots and syncs without assets; the simulation flows gate
    // on assets internally, so the base sync gate must not block syncing.
    return true;
  }

  protected async loadAssets(): Promise<void> {
    if (this.assets) return;
    try {
      this.assets = await this.sessionDeps.loadAssets();
      if (this.assets) this.assetsError = null;
    } catch (e) {
      this.assetsError = e instanceof Error ? e.message : String(e);
      this.assets = null;
    }
    this.publish();
  }

  protected resetModeState(): void {
    this.replay = null;
    this.replayCache = null;
    this.facts = roomLogFacts([]);
    this.effectivePhase = 'lobby';
    this.lastOrdinal = -1;
    this.broadcastProgress = 0;
    this.duelRecapGame = null;
    this.shared82H2HPendingGame = null;
    this.shared82H2HConfirmedGame = null;
    this.broadcastStartPending = null;
    this.prevSnapshot = null;
    this.receiptProbeDone = false;
    this.submittedTimeouts.clear();
  }

  protected afterResume(): boolean {
    if (this.participantId) this.selfId = this.participantId;
    return true;
  }

  protected setVerification(restored: FixedFiveRestoreState): void {
    const state = restoreFixedFiveCommandSyncState(restored.commands);
    this.seedSynchronization(state.commands, state.commands.length);
    this.checkpoint.restore(state.lastOrdinal);
    this.lastOrdinal = state.lastOrdinal;
    this.refreshDerived();
  }

  protected mergeOutputs(_rows: readonly never[]): void {
    // Duel outputs are re-simulated deterministically on resume.
    void _rows;
  }

  protected currentGameNumber(): number | null {
    return this.duelCurrentGameNumber();
  }

  protected async simulateGame(gameNumber: number) {
    return this.simulation.simulateDuelGame(gameNumber);
  }

  protected persistOutput(
    output: FixedFiveDuelGameOutput | FixedFiveShared82H2HGameOutput,
  ): Promise<void> {
    if ('roomId' in output) this.simulation.acceptDuelOutput(output);
    return Promise.resolve();
  }

  protected async runGamePipeline(): Promise<void> {
    if (this.disposed || !this.snapshot) return;
    await this.persistActive();
    this.runAutoFlows();
  }

  protected buildCommand(
    commandId: CommandId,
    payload: FixedFiveCommandPayload,
    roomId: Id,
    participantId: FixedFiveParticipantId,
  ): FixedFiveCommand {
    // Only reachable via the base submitPayload, which Fixed Five overrides
    // (sendCommand owns stale-revision retries); kept for the abstract contract.
    return {
      schemaVersion: 1,
      roomId,
      commandId,
      actorParticipantId: participantId,
      payload,
      ordinal: 0,
    };
  }

  protected shouldRebuildDraft(): boolean {
    // Tail replay is cached; always recomputing also refreshes the derived
    // phase when only the snapshot changed.
    return true;
  }

  protected async appendCommands(
    _roomId: string,
    commands: readonly FixedFiveCommand[],
  ): Promise<void> {
    const ok = await this.checkpoint.append(commands, () => this.attachment?.current() ?? false);
    if (!ok) throw new Error(this.checkpoint.getError() ?? 'Could not save room progress.');
  }

  protected async persistActive(): Promise<void> {
    const snapshot = this.snapshot;
    if (!snapshot) return;
    const ok = await this.checkpoint.saveSnapshot(
      snapshot,
      this.lastOrdinal + 1,
      () => this.attachment?.current() ?? false,
    );
    if (!ok) throw new Error(this.checkpoint.getError() ?? 'Could not save room progress.');
  }

  protected rebuildDraft(): void {
    this.refreshDerived();
  }

  protected saveVerification(_entries: readonly { gameNumber: number }[]): void {
    // Whole-run verification lives in the verification flow; per-game duel
    // verification is derived from the command log (duelVerification).
    void _entries;
  }

  protected readyNextPayload(gameNumber: number): FixedFiveCommandPayload {
    return { kind: 'ready-next-game', gameNumber, ready: true };
  }

  protected confirmPayload(
    output: FixedFiveDuelGameOutput | FixedFiveShared82H2HGameOutput,
    verified: boolean,
  ): FixedFiveCommandPayload {
    return {
      kind: 'confirm-game-result',
      gameNumber: output.gameNumber,
      resultDigest: output.resultDigest,
      verified,
    };
  }

  protected proposeWinner(
    output: FixedFiveDuelGameOutput | FixedFiveShared82H2HGameOutput,
  ): FixedFiveParticipantId {
    return this.duelWinnerOf(output);
  }

  protected proposePayload(
    output: FixedFiveDuelGameOutput | FixedFiveShared82H2HGameOutput,
  ): FixedFiveCommandPayload {
    return {
      kind: 'propose-game-result',
      gameNumber: output.gameNumber,
      winner: this.duelWinnerOf(output),
      resultDigest: output.resultDigest,
      tapeDigest: output.tapeDigest,
      inputDigest: output.inputDigest,
    };
  }

  protected submitPayload(payload: FixedFiveCommandPayload): Promise<boolean> {
    return this.sendCommand(payload, { quiet: true });
  }

  protected maybeProposeOrConfirm(): void {
    this.maybeProposeOrConfirmGame();
  }

  protected shouldCreateRematchNow(): boolean {
    // Fixed Five rematches are explicit (rematchAction), never automatic.
    return false;
  }

  protected dueDeadline(): { cursor: string } | null {
    // Fixed Five resolves overdue draft picks in tick() (resolveOverdue),
    // which also handles the legacy missing-RPC fallback.
    return null;
  }

  protected deadlineFallback(): FixedFiveCommandPayload | null {
    return null;
  }

  protected tick(): void {
    super.tick();
    if (this.disposed) return;
    this.maybeExpireNotice();
    this.tickShared82Reveal();
    void this.resolveOverdue();
    this.maybePeriodicResolveTimeout();
  }

  protected onBeforeSync(): void {
    this.syncing = true;
    this.publish();
  }

  protected onAfterSync(): void {
    const wasSyncing = this.syncing;
    this.syncing = false;
    if (wasSyncing && !this.disposed) this.publish();
    this.probeReceiptSupport();
  }

  private probeReceiptSupport(): void {
    if (this.receiptProbeDone || !this.verificationFlow.getSnapshot().receiptsUnsupported) return;
    this.receiptProbeDone = true;
    void (async () => {
      try {
        await this.sessionDeps.transport.verificationChallenge(this.roomIdValue);
        if (this.disposed) return;
        this.verificationFlow.enableReceipts();
        await this.syncFromServer();
      } catch (e) {
        if (!isMissingFunctionError(e) && !this.disposed) {
          this.error = this.sessionDeps.friendlyError(e);
        }
      }
      this.publish();
    })();
  }

  private maybePeriodicResolveTimeout(): void {
    const now = this.sessionDeps.now();
    if (now - this.lastPeriodicResolveAtMs < PERIODIC_RESOLVE_TIMEOUT_MS) return;
    this.lastPeriodicResolveAtMs = now;
    void this.sessionDeps.transport
      .resolveTimeout(this.roomIdValue)
      .catch(() => null)
      .then(() => this.syncFromServer())
      .catch(() => {});
  }

  private handleSnapshot(snapshot: FixedFiveRoomSnapshot): void {
    const previous = this.prevSnapshot;
    const broadcastGame = snapshot.broadcast?.gameNumber ?? null;
    const previousBroadcastGame = previous?.broadcast?.gameNumber ?? null;
    if (broadcastGame !== null && broadcastGame !== previousBroadcastGame) {
      this.broadcastProgress = 0;
      this.duelRecapGame = null;
      this.seriesFlow.proposals.delete(broadcastGame);
      this.seriesFlow.confirmations.delete(broadcastGame);
    }
    if (snapshot.phase === 'preparing-game' && this.duelRecapGame !== null) {
      this.duelRecapGame = null;
    }
    if (
      this.isDuelBroadcast() &&
      snapshot.phase === 'game-results' &&
      snapshot.broadcast !== null &&
      previousBroadcastGame !== snapshot.broadcast.gameNumber
    ) {
      this.seriesFlow.playback.resumeReview(this.sessionDeps.now());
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
    this.prevSnapshot = snapshot;
    this.completeElapsedBroadcast();
  }

  getSnapshot(): FixedFiveRoomSessionSnapshot {
    return {
      ...this.simulation.getSnapshot(),
      ...this.verificationFlow.getSnapshot(),
      roomId: this.roomIdValue,
      loading: this.loading,
      error:
        this.error ??
        this.checkpoint.getError() ??
        (this.snapshot && !this.snapshot.rootSeed
          ? 'Room is missing its server seed \u2014 it cannot be simulated.'
          : null),
      notice: this.notice,
      draftError: this.draftError,
      reconnecting: this.reconnecting || this.lifecycle.getConnection() === 'reconnecting',
      syncing: this.syncing,
      room: this.snapshot,
      commands: this.commands,
      replay: this.replay,
      assets: this.assets,
      assetsError: this.assetsError,
      selfId: this.selfId,
      lobbyId: this.lobbyId,
      phase: this.effectivePhase,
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
    return this.events.subscribe(() => {
      listener(this.getSnapshot());
    });
  }

  async start(): Promise<void> {
    if (this.disposed || this.attachment?.current()) return;
    this.lobbyId = this.sessionDeps.loadLobbyId(this.roomIdValue);
    this.verificationFlow.restore();
    const membership = this.sessionDeps.loadMembership(this.roomIdValue);
    if (membership) this.selfId = membership.participantId;
    this.attachWakeHandlers();
    this.lastPeriodicResolveAtMs = this.sessionDeps.now();
    this.loading = true;
    await this.attach(this.roomIdValue);
    if (!this.isDisposed()) {
      this.loading = false;
      this.publish();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.simulation.dispose();
    this.verificationFlow.dispose();
    this.detachWakeHandlers();
    super.dispose();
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
    if (this.disposed || this.loading) return;
    this.error = null;
    this.assetsError = null;
    this.assets = null;
    this.receiptProbeDone = false;
    this.loading = true;
    this.publish();
    await this.retryAttach();
    if (!this.isDisposed()) {
      this.loading = false;
      this.publish();
    }
  }

  requestStatsRebuild(): void {
    this.simulation.requestStatsRebuild();
  }

  retryVerification(): void {
    this.verificationFlow.retry();
  }

  retryFinishing(): Promise<void> {
    return this.verificationFlow.retryFinishing();
  }

  context(): FixedFiveFlowContext {
    return {
      room: this.snapshot,
      assets: this.assets,
      replay: this.replay,
      commands: this.commands,
      selfId: this.selfId,
      phase: this.effectivePhase,
    };
  }

  factsOf(): RoomLogFacts {
    return this.facts;
  }

  localResultOf(): FixedFiveLocalResult | null {
    return this.simulation.getSnapshot().localResult;
  }

  resetVerification(): void {
    this.verificationFlow.resetResult();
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

  setError(message: string | null): void {
    this.error = message;
  }

  advanceRevision(revision: number): void {
    if (this.snapshot && revision > this.snapshot.revision)
      this.snapshot = { ...this.snapshot, revision };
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
    const room = this.snapshot;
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
    const gameNumber =
      this.snapshot?.broadcast?.gameNumber ?? this.simulation.advanceSeasonReveal();
    if (gameNumber === null) return;
    this.shared82H2HConfirmedGame = gameNumber;
    this.shared82H2HPendingGame = null;
    this.simulation.resetShared82Game(gameNumber);
    this.simulation.startShared82Game(gameNumber);
  }

  continueShared82H2HGame(): void {
    if (!this.isShared82Broadcast()) return;
    const gameNumber = this.shared82H2HPendingGame;
    if (gameNumber === null || this.snapshot?.broadcast) return;
    this.shared82H2HConfirmedGame = gameNumber;
    this.shared82H2HPendingGame = null;
    this.publish();
    if (this.simulation.shared82Outputs[gameNumber]) void this.startBroadcast();
    else this.simulation.startShared82Game(gameNumber);
  }

  async readyForNextGame(): Promise<void> {
    if (!this.isDuelBroadcast() || this.snapshot?.phase !== 'preparing-game') return;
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
    const room = this.snapshot;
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
      if (!accepted && !this.isDisposed() && this.snapshot?.broadcast?.gameNumber !== gameNumber) {
        this.simulation.setSingleGameError('The head-to-head broadcast could not be started.');
        this.publish();
      }
    } finally {
      if (this.broadcastStartPending === gameNumber) this.broadcastStartPending = null;
    }
  }

  beginPlayback(): void {
    if (this.isDisposed()) return;
    const broadcast = this.currentBroadcast();
    if (!broadcast) return;
    this.broadcastProgress = this.seriesFlow.beginBroadcast(
      broadcast.startedAtIso,
      broadcast.durationMs,
    );
    this.publish();
  }

  advancePlayback(deltaMs: number): void {
    if (this.isDisposed()) return;
    const broadcast = this.currentBroadcast();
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
      await this.sessionDeps.transport.leave(this.roomIdValue, this.selfId);
      return true;
    } catch (e) {
      if (!this.isDisposed()) this.error = this.sessionDeps.friendlyError(e);
      return false;
    } finally {
      if (!this.isDisposed()) {
        this.leaveBusy = false;
        this.publish();
      }
    }
  }

  async removeGuest(): Promise<void> {
    if (this.busyAction !== null || this.selfId !== 'p1' || this.effectivePhase !== 'lobby') return;
    this.error = null;
    await this.withBusyAction('remove', async () => {
      try {
        const snapshot = this.lobbyId
          ? (await this.sessionDeps.removeLobbyGuest(this.lobbyId),
            (await this.sessionDeps.transport.resume(this.roomIdValue)).snapshot)
          : await this.sessionDeps.transport.removeGuest(this.roomIdValue, 'p2');
        if (this.isDisposed()) return;
        this.applySnapshot(snapshot);
        this.recomputePhase();
        this.publish();
      } catch (e) {
        if (!this.isDisposed()) this.error = this.sessionDeps.friendlyError(e);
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
      if (!this.isDisposed()) this.error = this.sessionDeps.friendlyError(e);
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
      const { snapshot: next, code } = await this.sessionDeps.transport.rematch(this.roomIdValue);
      this.sessionDeps.saveMembership({ roomId: next.roomId, participantId: this.selfId, code });
      return { roomId: next.roomId };
    } catch (e) {
      if (!this.isDisposed()) this.error = this.sessionDeps.friendlyError(e);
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
      this.snapshot?.phase === 'completed'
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

  publish(): void {
    if (!this.disposed) this.events.publish();
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  private refreshDerived(): void {
    this.replay = this.computeReplay();
    this.facts = roomLogFacts(this.commands);
    const byOrdinal = new Map(this.commands.map((c) => [c.ordinal, c] as const));
    let contiguous = this.lastOrdinal;
    while (byOrdinal.has(contiguous + 1)) contiguous += 1;
    this.lastOrdinal = contiguous;
    this.recomputePhase();
  }

  private computeReplay(): DraftReplay | null {
    const room = this.snapshot;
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
    this.effectivePhase =
      this.snapshot && this.replay
        ? deriveEffectivePhase(
            this.snapshot.phase,
            this.replay,
            this.simulation.getSnapshot().simDone,
          )
        : (this.snapshot?.phase ?? 'lobby');
  }

  setNotice(message: string | null): void {
    this.notice = message;
    this.noticeAtMs = message === null ? 0 : this.sessionDeps.now();
  }

  private maybeExpireNotice(): void {
    if (this.notice === null || this.noticeAtMs === 0) return;
    if (this.sessionDeps.now() - this.noticeAtMs < NOTICE_TTL_MS) return;
    this.setNotice(null);
    this.publish();
  }

  sync(): Promise<void> {
    return this.syncFromServer();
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
    this.verificationFlow.tick();
  }

  isDuelBroadcast(): boolean {
    const room = this.snapshot;
    return room !== null && isDuelBroadcastRoom(room.settings);
  }

  isShared82Broadcast(): boolean {
    const room = this.snapshot;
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
    if (this.snapshot?.broadcast?.gameNumber === target) {
      this.shared82H2HPendingGame = null;
      this.shared82H2HConfirmedGame = target;
      this.simulation.startShared82Game(target);
      return;
    }
    if (this.snapshot?.broadcast) return;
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
    return this.snapshot?.series?.currentGameNumber ?? null;
  }

  private duelMemberReady(participantId: FixedFiveParticipantId): boolean {
    return this.seriesFlow.memberReady(
      this.snapshot?.members ?? [],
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
      this.snapshot?.broadcast?.gameNumber ?? this.duelRecapGame ?? this.duelCurrentGameNumber();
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
    const room = this.snapshot;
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
        void this.sessionDeps.transport.fail(this.roomIdValue).catch(() => {});
      },
    });
  }

  protected maybeReadyNextGame(): void {
    this.pendingReady.tick({
      disposed: this.isDisposed(),
      busy: this.submissionsInFlight > 0,
      phase: this.effectivePhase,
      currentGameNumber: this.duelCurrentGameNumber(),
      localReady: this.duelLocalReady(),
      now: this.sessionDeps.now(),
      terminalPhases: ['awaiting-confirmation', 'completed', 'integrity-failed', 'expired'],
    });
  }

  private completeElapsedBroadcast(): void {
    const room = this.snapshot;
    const broadcast = room?.broadcast;
    if (!broadcast || !this.isGamecastBroadcast()) return;
    if (room.phase !== 'broadcasting' && room.phase !== 'game-results') return;
    if (this.duelRecapGame === broadcast.gameNumber) return;
    const startedAt = Date.parse(broadcast.startedAtIso);
    if (!Number.isFinite(startedAt)) return;
    const now = this.sessionDeps.now();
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
        submitCommand: (command) => this.sessionDeps.transport.submitCommand(command),
        roomId: this.brandedRoomId(),
        commandId,
        actorParticipantId: options?.actor ?? this.selfId,
        payload,
        expectedRevision: this.snapshot?.revision,
        resync: async () => {
          try {
            const fresh = await this.sessionDeps.transport.snapshot(this.roomIdValue);
            if (!this.isDisposed()) this.applySnapshot(fresh);
          } catch {}
          await this.sync();
          return this.snapshot?.revision;
        },
        retry: options?.retry,
        retryAfterResync: () => this.verificationFlow.canRetry(payload),
      });
      if (this.isDisposed()) return false;
      const receipt = result.receipt;
      if (this.snapshot && receipt.revision > this.snapshot.revision) {
        this.snapshot = { ...this.snapshot, revision: receipt.revision };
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
      this.sessionDeps.saveActivityNow(this.roomIdValue);
      await this.sync();
      return true;
    } catch (e) {
      if (!this.isDisposed()) {
        if (!options?.quiet) this.error = this.sessionDeps.friendlyError(e);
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
    const room = this.snapshot;
    const assets = this.assets;
    const replay = this.replay;
    if (
      this.isDisposed() ||
      !room ||
      !assets ||
      !room.rootSeed ||
      !replay ||
      this.effectivePhase !== 'drafting'
    ) {
      return;
    }
    const deadline = room.deadline;
    if (!deadline || this.sessionDeps.now() < Date.parse(deadline.deadlineAt)) return;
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
      const stored = await this.sessionDeps.transport.commitFallback(
        this.roomIdValue,
        deadline.cursor,
        payload,
        room.revision,
      );
      const currentRoom = this.snapshot;
      if (this.isDisposed() || !currentRoom) return;
      if (stored.revision > currentRoom.revision) {
        this.snapshot = { ...currentRoom, revision: stored.revision };
      }
      if (!stored.stored) {
        this.submittedTimeouts.delete(key);
        this.publish();
        return;
      }
      await this.sessionDeps.transport.resolveTimeout(this.roomIdValue);
      await this.sync();
    } catch (e) {
      this.submittedTimeouts.delete(key);
      if (isMissingFunctionError(e)) {
        this.verificationFlow.markReceiptsUnsupported();
        this.submittedTimeouts.add(key);
        void this.sendCommand(payload, {
          actor: participant,
          commandId: ordinalTimeoutCommandId(deadline.cursor, ordinal),
        });
        return;
      }
      if (!this.isDisposed()) {
        this.error = this.sessionDeps.friendlyError(e);
        this.publish();
      }
    }
  }

  private newCommandId(provided?: string): CommandId {
    return provided
      ? commandIdSchema.parse(provided)
      : commandIdSchema.parse(this.sessionDeps.newCommandId());
  }

  private brandedRoomId(): Id {
    return idSchema.parse(this.roomIdValue);
  }
}

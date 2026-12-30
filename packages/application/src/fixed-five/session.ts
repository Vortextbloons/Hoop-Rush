import { FixedFiveCheckpointWriter } from './checkpoint-writer.ts';
import {
  FIXED_FIVE_DUEL_GAME_READY_TIMEOUT_MS,
  commandIdSchema,
  idSchema,
  type CommandId,
  type FixedFiveCommand,
  type FixedFiveCommandPayload,
  type FixedFiveParticipantId,
  type FixedFiveRoomMembership,
  type FixedFiveRoomPhase,
  type FixedFiveRoomSnapshot,
  type Id,
  type PlayersIndexEntry,
  type SlotIndex,
} from '@hoop-rush/data-contracts';
import {
  findWeakestOpponent,
  h2hGameNumbersFor,
  restoreFixedFiveCommandSyncState,
  roomLogFacts,
  type DraftReplay,
  type RoomLogFacts,
} from '@hoop-rush/engine';
import { otherSeriesParticipant } from '../multiplayer/series-coordinator.ts';
import { CommandRecovery } from '../multiplayer/command-execution.ts';
import { DeadlineRecovery } from '../multiplayer/deadline-recovery.ts';
import { RoomSession } from '../multiplayer/room-session.ts';
import { isDuelBroadcastRoom, isShared82BroadcastRoom } from './room-capabilities.ts';
import { submitFixedFiveCommand } from './command-submit.ts';
import { FixedFiveSimulationFlow } from './competition-flow.ts';
import { FixedFiveVerificationFlow, isMissingFunctionError } from './verification-flow.ts';
import {
  createFixedFiveRoomDeps,
  DUEL_AUTO_START_RETRY_MS,
  NOTICE_TTL_MS,
  PERIODIC_RESOLVE_TIMEOUT_MS,
  type DuelGameVerification,
  type FixedFiveFlowContext,
  type FixedFiveLocalResult,
  type FixedFiveRestoreState,
  type FixedFiveRoomDeps,
  type FixedFiveRoomSessionDeps,
  type FixedFiveRoomSessionSnapshot,
  type FixedFiveSessionAssets,
} from './session-types.ts';
import {
  broadcastSnapshotTracking,
  canRematchNow as canRematchFacts,
  computeFixedFiveReplay,
  contiguousLastOrdinal,
  deriveDuelVerification,
  deriveSessionPhase,
  duelGameNumberFor,
  elapsedBroadcastGame,
  shared82RevealAction,
  type FixedFiveReplayCache,
} from './session-projection.ts';
import {
  commandRejection,
  confirmGameResultPayload,
  proposeGameResultPayload,
  resolveOverdueAutopick,
  resolvePickCommand,
} from './command-payloads.ts';
export { refsForParticipant } from './pick-refs.ts';
export type {
  DuelGameVerification,
  FixedFiveFlowContext,
  FixedFiveLocalResult,
  FixedFiveRoomRepositoryPort,
  FixedFiveRoomSessionDeps,
  FixedFiveRoomSessionSnapshot,
  FixedFiveRunnerEvent,
  FixedFiveRunnerPort,
  FixedFiveSessionAssets,
} from './session-types.ts';

/**
 * Fixed Five composes its competition/verification execution on the shared
 * synchronization base directly: stale-revision retries, whole-run
 * verification receipts, and broadcast reveal pacing diverge from the series
 * pipeline, so it implements only the synchronization hooks below.
 */
export class FixedFiveRoomSession extends RoomSession<
  {
    snapshot: FixedFiveRoomSnapshot;
    phase: FixedFiveRoomPhase;
    command: FixedFiveCommand;
    storedVerification: FixedFiveRestoreState;
    completed: never;
    resultRow: never;
    membership: FixedFiveRoomMembership;
    transient: never;
  },
  FixedFiveRoomDeps
> {
  private readonly simulation: FixedFiveSimulationFlow;
  private readonly verificationFlow: FixedFiveVerificationFlow;
  private readonly sessionDeps: FixedFiveRoomSessionDeps;
  private readonly roomIdValue: string;
  private readonly commandRecovery = new CommandRecovery();
  private readonly deadlineRecovery = new DeadlineRecovery();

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
    super(createFixedFiveRoomDeps(deps), {
      retryMs: DUEL_AUTO_START_RETRY_MS,
      readyWindowMs: FIXED_FIVE_DUEL_GAME_READY_TIMEOUT_MS,
      // Shared-82 reveal pacing (the pre-migration 240ms reveal timer).
      tickMs: 240,
    });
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
  protected ordinalOf = (command: FixedFiveCommand): number => command.ordinal;

  protected membershipRequired(): boolean {
    return false;
  }

  protected tolerateIncompleteSync(): boolean {
    // The pre-migration reconcile applied authoritative snapshots even when
    // the local command log lagged them; the log catches up on a later sync.
    return true;
  }

  // Fixed Five boots and syncs without assets; the simulation flows gate on
  // assets internally, so the base sync gate (hasAssets) stays open.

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
    this.commandRecovery.reset();
    this.deadlineRecovery.reset();
  }

  protected afterResume(): boolean {
    if (this.participantId) this.selfId = this.participantId;
    return true;
  }

  protected restoreStoredState(restored: FixedFiveRestoreState): void {
    const state = restoreFixedFiveCommandSyncState(restored.commands);
    this.seedSynchronization(state.commands, state.commands.length);
    this.checkpoint.restore(state.lastOrdinal);
    this.lastOrdinal = state.lastOrdinal;
    this.refreshDerived();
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

  protected afterSynchronized(): void {
    this.runAutoFlows();
  }

  // Idle ticks still run every duty in `tick()`, but mirroring the full
  // snapshot four-plus times a second is wasted work: the simulation,
  // verification, reveal, and notice flows publish themselves when they
  // change state, and the pick clock runs on the web controller's own clock.
  // Only time-derived mirrors that nothing else publishes — an active
  // broadcast window and the duel ready countdown — need tick publishes.
  protected shouldPublishTick(): boolean {
    if (this.snapshot?.broadcast) return true;
    return this.duelReadyCountdownMs() !== null;
  }

  protected tick(): void {
    if (this.disposed) return;
    // The series-tick duties that apply to Fixed Five (propose/confirm,
    // pending-ready, duel broadcast autostart); rematch creation and deadline
    // recovery are series-only and handled by Fixed Five's own flows below.
    this.maybeProposeOrConfirmGame();
    this.maybeReadyNextGame();
    if (
      this.seriesFlow.shouldAutoStart(
        this.duelLocalReady(),
        this.duelOpponentReady(),
        this.readyWindowMs,
        this.now,
      )
    ) {
      void this.startBroadcast(!(this.duelLocalReady() && this.duelOpponentReady()));
    }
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
    const room = this.snapshot;
    if (!room) return;
    const deadline = room.deadline;
    if (deadline && now < Date.parse(deadline.deadlineAt)) {
      void this.syncFromServer().catch(() => {});
      return;
    }
    void this.deadlineRecovery.resolve({
      cursor: deadline?.cursor ?? 'periodic',
      current: () => !this.isDisposed(),
      now: this.sessionDeps.now,
      retryMs: this.retryMs,
      commit: () => Promise.resolve(),
      resolveTimeout: () => this.sessionDeps.transport.resolveTimeout(this.roomIdValue),
      sync: () => this.syncFromServer(),
    });
  }

  private handleSnapshot(snapshot: FixedFiveRoomSnapshot): void {
    const tracking = broadcastSnapshotTracking(
      this.prevSnapshot,
      snapshot,
      this.isDuelBroadcast(),
      this.isShared82Broadcast(),
    );
    if (tracking.resetProgress) {
      this.broadcastProgress = 0;
      if (tracking.forgetGame !== null) this.seriesFlow.forget(tracking.forgetGame);
    }
    if (tracking.recapGame !== null) this.duelRecapGame = tracking.recapGame;
    if (tracking.revealSeasonGame !== null) {
      this.simulation.revealSeasonBroadcast(tracking.revealSeasonGame);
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
      const resolution = resolvePickCommand({
        selfId: this.selfId,
        mode: room.settings.mode,
        replay,
        player,
        slot,
      });
      if (resolution.kind === 'error') {
        this.draftError = resolution.message;
        this.publish();
        return;
      }
      await this.sendCommand(resolution.payload);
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
      this.draftError = 'Reroll rejected. It may already be spent.';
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
    if (this.isDisposed() || !this.isDuelBroadcast()) return;
    if (this.effectivePhase === 'preparing-game') {
      if (!this.duelLocalReady()) void this.readyForNextGame();
      return;
    }
    if (this.effectivePhase !== 'broadcasting' && this.effectivePhase !== 'game-results') return;
    const gameNumber = this.duelCurrentGameNumber();
    if (gameNumber === null) return;
    this.seriesFlow.approve(gameNumber);
    this.pendingReady.schedule(gameNumber + 1);
    this.maybeReadyNextGame();
    this.maybeProposeOrConfirmGame();
    this.publish();
  }

  async leaveRoom(): Promise<boolean> {
    if (this.isDisposed()) return false;
    this.leaveBusy = true;
    this.publish();
    try {
      this.simulation.stopSimulation();
      this.simulation.stopDuel();
      await this.sessionDeps.transport.leave(this.roomIdValue, this.selfId);
      this.commandRecovery.reset();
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
        const snapshot = await this.sessionDeps.transport.removeGuest(this.roomIdValue, 'p2');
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
      this.setNotice('Rematch requested. It starts once your opponent accepts.');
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
    return canRematchFacts(this.facts, this.snapshot?.phase ?? null);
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

  private refreshDerived(): void {
    this.replay = this.computeReplay();
    this.facts = roomLogFacts(this.commands);
    this.lastOrdinal = contiguousLastOrdinal(this.commands, this.lastOrdinal);
    this.recomputePhase();
  }

  private computeReplay(): DraftReplay | null {
    const computed = computeFixedFiveReplay({
      room: this.snapshot,
      assets: this.assets,
      commands: this.commands,
      lastOrdinal: this.lastOrdinal,
      cache: this.replayCache,
    });
    this.replayCache = computed.cache;
    return computed.replay;
  }

  recomputePhase(): void {
    this.effectivePhase = deriveSessionPhase(
      this.snapshot,
      this.replay,
      this.simulation.getSnapshot().simDone,
    );
    if (
      this.effectivePhase === 'awaiting-confirmation' ||
      this.effectivePhase === 'completed' ||
      this.effectivePhase === 'integrity-failed' ||
      this.effectivePhase === 'expired'
    ) {
      this.duelRecapGame = null;
    }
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
    const action = shared82RevealAction({
      target,
      broadcastGameNumber: this.snapshot?.broadcast?.gameNumber ?? null,
      hasBroadcast: Boolean(this.snapshot?.broadcast),
      pendingGame: this.shared82H2HPendingGame,
      confirmedGame: this.shared82H2HConfirmedGame,
      singleGameError: this.simulation.singleGameError,
      hasOutput: target !== null && Boolean(this.simulation.shared82Outputs[target]),
    });
    if (action === 'clear-pending') {
      this.shared82H2HPendingGame = null;
      this.publish();
      return;
    }
    if (target === null) return;
    switch (action) {
      case 'confirm-and-start':
        this.shared82H2HPendingGame = null;
        this.shared82H2HConfirmedGame = target;
        this.simulation.startShared82Game(target);
        break;
      case 'await-confirmation':
        if (this.shared82H2HPendingGame !== target) {
          this.shared82H2HPendingGame = target;
          this.publish();
        }
        break;
      case 'start-broadcast':
        this.shared82H2HPendingGame = null;
        void this.startBroadcast();
        break;
      case 'start-game':
        this.shared82H2HPendingGame = null;
        this.simulation.startShared82Game(target);
        break;
      default:
        break;
    }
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
    if (!this.isDuelBroadcast()) return false;
    const room = this.snapshot;
    const gameNumber = duelGameNumberFor(room, this.duelRecapGame);
    return this.seriesFlow.awaitingContinue({
      phase: this.effectivePhase,
      gameNumber,
    });
  }

  private duelVerification(): DuelGameVerification {
    return deriveDuelVerification(this.facts, duelGameNumberFor(this.snapshot, this.duelRecapGame));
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
    if (this.isShared82Broadcast()) this.seriesFlow.approve(gameNumber);
    const better = otherSeriesParticipant(this.selfId);
    this.seriesFlow.coordinateGame({
      phase: room.phase,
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
      propose: (gameOutput) => this.sendCommand(proposeGameResultPayload(gameOutput)),
      confirm: (gameOutput, verified) =>
        this.sendCommand(confirmGameResultPayload(gameOutput, verified)),
      mismatch: () => {
        void this.sessionDeps.transport.fail(this.roomIdValue).catch(() => {});
      },
    });
  }

  private maybeReadyNextGame(): void {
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
    const broadcast = this.snapshot?.broadcast;
    const gameNumber = elapsedBroadcastGame(
      this.snapshot,
      this.sessionDeps.now(),
      this.duelRecapGame,
      this.isGamecastBroadcast(),
    );
    if (!broadcast || gameNumber === null) return;
    this.seriesFlow.beginBroadcast(broadcast.startedAtIso, broadcast.durationMs);
    this.seriesFlow.advanceBroadcast(0, broadcast.durationMs);
    this.broadcastProgress = 1;
    this.duelRecapGame = gameNumber;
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
    const commandId = options?.commandId
      ? this.newCommandId(options.commandId)
      : commandIdSchema.parse(this.commandRecovery.id(payload, () => this.newCommandId()));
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
          await this.sync();
          return this.snapshot?.revision;
        },
        retry: options?.retry,
        retryAfterResync: () => this.verificationFlow.canRetry(payload),
      });
      this.commandRecovery.settled(payload);
      if (this.isDisposed()) return false;
      const receipt = result.receipt;
      if (this.snapshot && receipt.revision > this.snapshot.revision) {
        this.snapshot = { ...this.snapshot, revision: receipt.revision };
      }
      if (result.retried && receipt.accepted) {
        this.setNotice('Room changed while sending. Resynced.');
      }
      const rejection = commandRejection(receipt, result.retried);
      if (rejection) {
        if (!options?.quiet) {
          if (rejection.notice) this.setNotice(rejection.notice);
          this.error = rejection.error;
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
    await resolveOverdueAutopick({
      isDisposed: () => this.isDisposed(),
      room: () => this.snapshot,
      assets: () => this.assets,
      replay: () => this.replay,
      commands: () => this.commands,
      selfId: () => this.selfId,
      effectivePhase: () => this.effectivePhase,
      now: () => this.sessionDeps.now(),
      retryMs: this.retryMs,
      deadlineDue: (cursor, now) => this.deadlineRecovery.due(cursor, now),
      deadlineResolve: (input) => this.deadlineRecovery.resolve(input),
      commitFallback: (payload, cursor, revision) =>
        this.sessionDeps.transport.commitFallback(this.roomIdValue, cursor, payload, revision),
      resolveTimeout: () => this.sessionDeps.transport.resolveTimeout(this.roomIdValue),
      advanceRevision: (revision) => {
        if (this.isDisposed() || !this.snapshot) return false;
        this.advanceRevision(revision);
        return true;
      },
      markReceiptsUnsupported: () => {
        this.verificationFlow.markReceiptsUnsupported();
      },
      sendCommand: (payload, options) => this.sendCommand(payload, options),
      sync: () => this.sync(),
      setError: (message) => {
        this.error = message;
      },
      friendlyError: (error) => this.sessionDeps.friendlyError(error),
      publish: () => {
        this.publish();
      },
    });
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

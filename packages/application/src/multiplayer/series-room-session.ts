import { canonicalJson, idSchema, type CommandId, type Id } from '@hoop-rush/data-contracts';
import { GameExecution } from './game-execution.ts';
import {
  otherSeriesParticipant,
  proposalsForGame,
  withVerificationEntry,
  type SeriesParticipantId,
} from './series-coordinator.ts';
import { type RecoveredCommandReceipt } from './command-execution.ts';
import { DeadlineRecovery } from './deadline-recovery.ts';
import { RoomActions } from './room-actions.ts';
import { shouldCreateRematch } from './room-lifecycle.ts';
import {
  RoomSession,
  type RoomSessionConfig,
  type RoomSessionDeps,
  type RoomSessionModel,
  type RoomSyncTransport,
  type SeriesGameOutput,
  type SeriesVerification,
} from './room-session.ts';

export type {
  RoomSessionConfig,
  RoomSessionDeps,
  RoomSessionModel,
  RoomSyncTransport,
  SeriesBroadcast,
  SeriesDeadline,
  SeriesGameOutput,
  SeriesRoomSnapshotBase,
  SeriesSessionCommand,
  SeriesSyncResult,
  SeriesVerification,
} from './room-session.ts';

export interface SeriesRoomTransport<
  TSnapshot,
  TMembership,
  TPayload,
  TCommand,
> extends RoomSyncTransport<TSnapshot, TMembership, never, TCommand> {
  submitCommand(command: TCommand): Promise<RecoveredCommandReceipt>;
  commitFallback(
    roomId: string,
    cursor: string,
    payload: TPayload,
    revision?: number,
  ): Promise<unknown>;
  resolveTimeout(roomId: string): Promise<{ accepted?: boolean } | null>;
  rematch(roomId: string): Promise<{ snapshot: TSnapshot; code: string }>;
  join(code: string): Promise<{ snapshot: TSnapshot; membership: TMembership }>;
  leave(roomId: string, participantId: SeriesParticipantId): Promise<void>;
  removeGuest(roomId: string, participantId: SeriesParticipantId): Promise<TSnapshot>;
  fail(roomId: string): Promise<unknown>;
}

export interface SeriesRoomSessionDeps<
  TMembership extends { participantId: SeriesParticipantId },
  TSnapshot,
  TPayload,
  TCommand,
  TStoredVerification,
  TCompleted,
  TResultRow,
> extends RoomSessionDeps<
  TMembership,
  TSnapshot,
  never,
  TCommand,
  TStoredVerification,
  TCompleted,
  TResultRow
> {
  transport: SeriesRoomTransport<TSnapshot, TMembership, TPayload, TCommand>;
  rememberRematch?: (previousRoomId: string, membership: TMembership) => Promise<void>;
}

/**
 * Series execution on top of the shared synchronization base: game simulation
 * pipeline, negotiate-and-confirm, readiness, deadline recovery, and
 * automatic rematch creation. Draft Duel and Havoc own only their draft rules
 * and command payloads; modes whose execution diverges (Fixed Five) build on
 * `RoomSession` directly instead of implementing these hooks as no-ops.
 */
export interface SeriesRoomModel extends RoomSessionModel {
  output: SeriesGameOutput;
  payload: unknown;
  verification: SeriesVerification;
}

export abstract class SeriesRoomSession<
  TMode extends SeriesRoomModel,
  TDeps extends SeriesRoomSessionDeps<
    TMode['membership'],
    TMode['snapshot'],
    TMode['payload'],
    TMode['command'],
    TMode['storedVerification'],
    TMode['completed'],
    TMode['resultRow']
  >,
> extends RoomSession<TMode, TDeps> {
  private readonly actions = new RoomActions();
  protected readonly games = new GameExecution<TMode['output']>();
  protected get outputs(): Record<number, TMode['output']> {
    return this.games.getOutputs();
  }
  protected verification: TMode['verification'][] = [];
  protected completed: TMode['completed'] | null = null;
  protected get busy(): boolean {
    return this.actions.busy;
  }
  protected integrityFailed = false;
  protected readonly deadlineRecovery = new DeadlineRecovery();
  protected rematchRetryAtMs = 0;
  protected completedPersisted = false;
  protected savedActiveKey: string | null = null;

  protected constructor(deps: TDeps, config: RoomSessionConfig) {
    super(deps, config);
  }

  protected abstract hasAssets(): boolean;
  protected abstract shouldRebuildDraft(commandsChanged: boolean): boolean;
  protected abstract mergeOutputs(rows: readonly TMode['resultRow'][]): void;
  protected abstract setVerification(verification: TMode['storedVerification']): void;
  protected abstract currentGameNumber(): number | null;
  protected abstract dueDeadline(): { cursor: string } | null;
  protected abstract deadlineFallback(cursor: string): TMode['payload'] | null;

  protected abstract buildCommand(
    commandId: CommandId,
    payload: TMode['payload'],
    roomId: Id,
    participantId: SeriesParticipantId,
  ): TMode['command'];
  protected abstract saveVerification(entries: readonly TMode['verification'][]): void;
  protected abstract readyNextPayload(gameNumber: number): TMode['payload'];
  protected abstract confirmPayload(output: TMode['output'], verified: boolean): TMode['payload'];
  protected abstract proposeWinner(output: TMode['output']): SeriesParticipantId;

  protected retryStaleCommands(): boolean {
    return false;
  }

  /**
   * Produce one game's output for a game number.
   *
   * This is the only part of the simulation pipeline that differs between
   * series modes. Draft Duel resolves home court from the series and
   * simulates from rosters; Havoc builds both teams from the draft. Everything
   * around it — attachment checks, phase gating, job de-duplication, persistence
   * before publication, cancellation, and error reporting — is identical and
   * is composed here through `GameExecution`.
   */
  protected abstract simulateGame(gameNumber: number): Promise<TMode['output']>;

  /** Persist a freshly simulated output before it may be published. */
  protected abstract persistOutput(output: TMode['output']): Promise<void>;

  protected override applySnapshot(snapshot: TMode['snapshot'], publish = true): void {
    super.applySnapshot(snapshot, publish);
    if (this.snapshot?.phase === 'integrity-failed') this.integrityFailed = true;
  }

  protected override restoreStoredState(stored: TMode['storedVerification']): void {
    this.setVerification(stored);
  }

  protected override onCompletedRestored(completed: TMode['completed']): void {
    this.setCompleted(completed);
  }

  protected setCompleted(completed: TMode['completed']): void {
    this.completed = completed;
    this.completedPersisted = true;
  }

  protected currentOutput(): TMode['output'] | null {
    const gameNumber = this.currentGameNumber();
    if (gameNumber === null) return null;
    return this.outputs[gameNumber] ?? null;
  }

  protected async createRoomWith<TCode>(
    create: () => Promise<{
      snapshot: { roomId: Id };
      code: TCode;
      membership: TMode['membership'];
    }>,
  ): Promise<{ roomId: Id; code: TCode } | null> {
    return this.runBusy(async () => {
      await this.loadAssets();
      const created = await create();
      this.deps.saveMembership(created.membership);
      return { roomId: created.snapshot.roomId, code: created.code };
    });
  }

  protected async joinRoomWith<
    TCode,
    TJoined extends { membership: TMode['membership']; snapshot: { roomId: Id } },
  >(
    join: () => Promise<TJoined>,
    codeOf: (joined: TJoined) => TCode,
  ): Promise<{ roomId: Id; code: TCode } | null> {
    return this.runBusy(async () => {
      await this.loadAssets();
      const joined = await join();
      this.deps.saveMembership(joined.membership);
      return { roomId: joined.snapshot.roomId, code: codeOf(joined) };
    });
  }

  protected async versionLocksWith<T>(build: () => T): Promise<T> {
    await this.loadAssets();
    return build();
  }

  protected async saveActiveOnce(state: unknown, save: () => Promise<void>): Promise<boolean> {
    const key = canonicalJson(state);
    if (key === this.savedActiveKey) return true;
    const attachment = this.attachment;
    await save();
    if (!attachment?.current()) return false;
    this.savedActiveKey = key;
    return true;
  }

  protected async persistCompleted(recap: TMode['completed']): Promise<void> {
    const attachment = this.attachment;
    await this.deps.repository.complete(recap);
    if (attachment?.current()) this.completedPersisted = true;
  }

  /**
   * Run, persist, and publish the current game exactly once.
   *
   * `GameExecution` enforces the order for both modes: output is
   * persisted before publication, publication is gated on the attachment still
   * being current, and a failure never publishes a partial result. Cancellation
   * (`attachment.current()` becoming false) abandons the job without undoing an
   * already committed game — resume re-reads the durable cursor to decide
   * whether another job is needed.
   */
  protected override async runGamePipeline(): Promise<void> {
    const attachment = this.attachment;
    if (!attachment?.current()) return;
    const snapshot = this.snapshot;
    if (!snapshot || !this.roomId) return;
    // `currentGameNumber` already encodes the series check for each mode.
    const gameNumber = this.currentGameNumber();
    if (gameNumber === null) return;
    if (
      snapshot.phase !== 'preparing-game' &&
      snapshot.phase !== 'broadcasting' &&
      snapshot.phase !== 'game-results'
    ) {
      return;
    }
    try {
      const outcome = await this.games.run({
        gameNumber,
        current: attachment.current,
        simulate: () => this.simulateGame(gameNumber),
        persist: (output) => this.persistOutput(output),
      });
      if (outcome === 'saved') this.publish();
    } catch (error) {
      if (!attachment.current()) return;
      this.error =
        error instanceof Error
          ? `Game simulation failed: ${error.message.slice(0, 200)}`
          : 'Game simulation failed.';
      this.publish();
    }
  }

  protected async runBusy<T>(action: () => Promise<T>): Promise<T | null> {
    if (this.disposed || this.busy) return null;
    const isDisposed = () => this.disposed;
    this.error = null;
    const pending = this.actions.run(action);
    this.publish();
    const outcome = await pending;
    if (isDisposed() || outcome.kind === 'abandoned') return null;
    if (outcome.kind === 'failed') this.error = this.deps.friendlyError(outcome.error);
    this.publish();
    return outcome.kind === 'succeeded' ? outcome.value : null;
  }

  protected broadcastStartPayload(gameNumber: number, auto: boolean): TMode['payload'] {
    return {
      kind: 'broadcast-start',
      gameNumber,
      ...(auto ? { auto: true } : {}),
    };
  }

  protected rematchRequestPayload(): TMode['payload'] {
    return { kind: 'rematch-request' };
  }

  protected rematchConfirmPayload(): TMode['payload'] {
    return { kind: 'rematch-confirm' };
  }

  protected proposePayload(output: TMode['output']): TMode['payload'] {
    return {
      kind: 'propose-result',
      gameNumber: output.gameNumber,
      winner: this.proposeWinner(output),
      resultDigest: output.resultDigest,
      tapeDigest: output.tapeDigest,
      inputDigest: output.inputDigest,
    };
  }

  protected async rematchAndResume(roomId: string): Promise<void> {
    await this.deps.transport.rematch(roomId);
    const rematched = await this.deps.transport.resume(roomId);
    if (this.attachment?.current()) this.applySnapshot(rematched.snapshot);
  }

  protected override afterRebuild(): Promise<void> {
    if (!this.shouldCreateRematchNow()) return Promise.resolve();
    this.rematchRetryAtMs = this.deps.now() + this.retryMs;
    const roomId = this.attachment?.roomId;
    if (roomId === undefined) return Promise.resolve();
    return this.rematchAndResume(roomId);
  }

  protected override afterSynchronized(): void {
    this.maybeProposeOrConfirm();
    this.maybeReadyNextGame();
  }

  override async readyForNextGame(): Promise<void> {
    if (this.phase() !== 'lineup-showdown' && this.phase() !== 'preparing-game') return;
    const gameNumber = this.currentGameNumber();
    if (gameNumber === null) return;
    await this.submitPayload(this.readyNextPayload(gameNumber));
  }

  async startBroadcast(auto = false): Promise<void> {
    const gameNumber = this.currentGameNumber();
    if (gameNumber === null) return;
    await this.submitPayload(this.broadcastStartPayload(gameNumber, auto));
  }

  async requestRematch(): Promise<void> {
    await this.submitPayload(this.rematchRequestPayload());
  }

  async confirmRematch(): Promise<void> {
    await this.submitPayload(this.rematchConfirmPayload());
  }

  async followRematch(): Promise<Id | null> {
    const previousRoomId = this.roomId;
    if (!previousRoomId) return null;
    try {
      const rematch = await this.deps.transport.rematch(previousRoomId);
      const joined = await this.deps.transport.join(rematch.code);
      this.deps.saveMembership(joined.membership);
      await this.deps.rememberRematch?.(previousRoomId, joined.membership).catch(() => {});
      return idSchema.parse(joined.snapshot.roomId);
    } catch (error) {
      this.error = this.deps.friendlyError(error);
      this.publish();
      return null;
    }
  }

  async removeGuest(): Promise<void> {
    if (!this.roomId || this.participantId !== 'p1') return;
    try {
      const next = await this.deps.transport.removeGuest(
        this.roomId,
        otherSeriesParticipant(this.participantId),
      );
      this.applySnapshot(next);
      await this.syncFromServer();
    } catch (error) {
      this.error = this.deps.friendlyError(error);
      this.publish();
    }
  }

  async leaveRoom(): Promise<boolean> {
    if (!this.roomId || !this.participantId) return false;
    try {
      await this.deps.transport.leave(this.roomId, this.participantId);
    } catch {}
    this.dispose();
    return true;
  }

  beginPlayback(): void {
    if (this.disposed) return;
    const broadcast = this.currentBroadcast();
    if (!broadcast) return;
    this.progress = this.seriesFlow.beginBroadcast(broadcast.startedAtIso, broadcast.durationMs);
  }

  advancePlayback(deltaMs: number): void {
    if (this.disposed) return;
    const broadcast = this.currentBroadcast();
    if (!broadcast) return;
    const outcome = this.seriesFlow.advanceBroadcast(deltaMs, broadcast.durationMs);
    this.progress = outcome.progress;
    this.publish();
    if (outcome.completed) this.maybeProposeOrConfirm();
  }

  continueAfterGame(): void {
    if (this.disposed) return;
    const phase = this.phase();
    if (phase === 'preparing-game' || phase === 'lineup-showdown') {
      if (!this.localReady()) void this.readyForNextGame();
      return;
    }
    if (phase !== 'broadcasting' && phase !== 'game-results') return;
    const gameNumber = this.currentGameNumber();
    if (gameNumber === null) return;
    this.seriesFlow.approve(gameNumber);
    this.pendingReady.schedule(gameNumber + 1);
    this.maybeReadyNextGame();
    this.maybeProposeOrConfirm();
    this.publish();
  }

  protected phase(): TMode['phase'] {
    return this.snapshot?.phase ?? 'lobby';
  }

  protected viewBase() {
    return {
      connection: this.lifecycle.getConnection(),
      snapshot: this.snapshot,
      commands: this.commands,
      verification: this.verification,
      busy: this.busy,
      error: this.error,
      notice: this.notice,
      integrityFailed: this.integrityFailed,
      progress: this.progress,
      awaitingContinue: this.awaitingContinue(),
      localReady: this.localReady(),
      opponentReady: this.opponentReady(),
      readyCountdownMs: this.readyCountdownMs(),
      deadlineMsLeft: this.deadlineMsLeft(),
    };
  }

  protected deadlineMsLeft(): number | null {
    const deadline = this.snapshot?.deadline;
    const at = deadline?.deadlineAt ?? deadline?.at;
    if (!at) return null;
    return Math.max(0, Date.parse(at) - this.now);
  }

  protected localReady(): boolean {
    return this.seriesFlow.memberReady(
      this.snapshot?.members ?? [],
      this.participantId,
      this.currentGameNumber(),
    );
  }

  protected opponentReady(): boolean {
    return this.seriesFlow.memberReady(
      this.snapshot?.members ?? [],
      this.participantId ? otherSeriesParticipant(this.participantId) : null,
      this.currentGameNumber(),
    );
  }

  protected readyCountdownMs(): number | null {
    return this.seriesFlow.readyCountdown(this.opponentReady(), this.readyWindowMs, this.now);
  }

  protected awaitingContinue(): boolean {
    const output = this.currentOutput();
    return this.seriesFlow.awaitingContinue({
      phase: this.phase(),
      gameNumber: output?.gameNumber ?? null,
    });
  }

  protected recordVerification(
    gameNumber: number,
    localDigest: string,
    peerDigest: string | null,
    status: 'verified' | 'mismatch',
  ): void {
    this.verification = withVerificationEntry(this.verification, {
      gameNumber,
      localResultDigest: localDigest,
      peerResultDigest: peerDigest,
      status,
    } as unknown as TMode['verification']);
    this.publish();
    this.saveVerification(this.verification);
  }

  protected maybeReadyNextGame(): void {
    this.pendingReady.tick({
      disposed: this.disposed,
      busy: this.busy,
      phase: this.phase(),
      currentGameNumber: this.currentGameNumber(),
      localReady: this.localReady(),
      now: this.deps.now(),
    });
  }

  protected maybeProposeOrConfirm(): void {
    const attachment = this.attachment;
    const output = this.currentOutput();
    if (!attachment?.current() || !this.participantId) return;
    const gameNumber = output?.gameNumber ?? null;
    this.seriesFlow.coordinateGame({
      phase: this.phase(),
      busy: this.busy,
      selfId: this.participantId,
      output,
      proposals: gameNumber === null ? {} : proposalsForGame(this.commands, gameNumber),
      current: attachment.current,
      propose: (gameOutput) => this.submitPayload(this.proposePayload(gameOutput)),
      confirm: (gameOutput, verified) =>
        this.submitPayload(this.confirmPayload(gameOutput, verified)),
      verification: (gameOutput, verified, peerDigest) => {
        this.recordVerification(
          gameOutput.gameNumber,
          gameOutput.resultDigest,
          peerDigest,
          verified ? 'verified' : 'mismatch',
        );
        if (!verified) {
          this.integrityFailed = true;
          this.publish();
        }
      },
      mismatch: () => {
        if (this.roomId) void this.deps.transport.fail(this.roomId).catch(() => {});
      },
    });
  }

  protected shouldCreateRematchNow(): boolean {
    return shouldCreateRematch({
      participantId: this.participantId,
      phase: this.phase(),
      successorRoomId: this.snapshot?.successorRoomId,
      now: this.deps.now(),
      retryAtMs: this.rematchRetryAtMs,
      commands: this.commands,
    });
  }

  protected async submitPayload(payload: TMode['payload']): Promise<boolean> {
    const attachment = this.attachment;
    if (!attachment?.current() || !this.roomId || !this.participantId) return false;
    if (this.busy) return false;
    this.error = null;
    const roomId = this.roomId;
    const participantId = this.participantId;
    try {
      const pending = this.actions.submit({
        payload,
        current: attachment.current,
        newCommandId: this.deps.newCommandId,
        build: (id) => this.buildCommand(id, payload, roomId, participantId),
        submit: (command) => this.deps.transport.submitCommand(command),
        sync: () => this.syncFromServer(),
        rejectedLabel: this.rejectedLabel,
        retryStale: this.retryStaleCommands(),
      });
      this.publish();
      return (await pending) === 'accepted';
    } catch (error) {
      if (!attachment.current()) return false;
      this.error = this.deps.friendlyError(error);
      return false;
    } finally {
      if (attachment.current()) {
        this.maybeProposeOrConfirm();
        this.maybeReadyNextGame();
        this.publish();
      }
    }
  }

  protected abstract readonly rejectedLabel: string;

  protected override resetForAttach(): void {
    super.resetForAttach();
    this.games.reset();
    this.actions.reset();
    this.verification = [];
    this.completed = null;
    this.savedActiveKey = null;
    this.completedPersisted = false;
    this.integrityFailed = false;
    this.deadlineRecovery.reset();
    this.rematchRetryAtMs = 0;
  }

  protected override tick(): void {
    if (this.disposed || this.busy) return;
    if (this.shouldCreateRematchNow()) void this.syncFromServer();
    this.maybeProposeOrConfirm();
    this.maybeReadyNextGame();
    const due = this.dueDeadline();
    if (due) void this.resolveDeadline(due.cursor);
    if (
      this.seriesFlow.shouldAutoStart(
        this.localReady(),
        this.opponentReady(),
        this.readyWindowMs,
        this.now,
      )
    ) {
      void this.startBroadcast(!(this.localReady() && this.opponentReady()));
    }
  }

  private async resolveDeadline(cursor: string): Promise<void> {
    if (!this.roomId || !this.participantId) return;
    const payload = this.deadlineFallback(cursor);
    const attachment = this.attachment;
    if (payload === null || !attachment?.current()) return;
    await this.deadlineRecovery.resolve({
      cursor,
      current: attachment.current,
      now: this.deps.now,
      retryMs: this.retryMs,
      commit: () => this.deps.transport.commitFallback(attachment.roomId, cursor, payload),
      resolveTimeout: () => this.deps.transport.resolveTimeout(attachment.roomId),
      sync: () => this.syncFromServer(),
    });
  }
}

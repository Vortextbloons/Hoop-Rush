import { idSchema, type Id } from '@hoop-rush/data-contracts';
import {
  CoalescedTask,
  SessionEvents,
  TickLoop,
  intervalTickScheduler,
  type TickScheduler,
} from '../runtime/index.ts';
import {
  RoomLifecycle,
  type RoomAttachment,
  type RoomSessionRepository,
  type RoomSessionTransport,
} from './room-lifecycle.ts';
import { SeriesCoordinator, type SeriesParticipantId } from './series-coordinator.ts';
import { PendingReadyCoordinator } from './pending-ready.ts';
import { RoomSynchronization } from './room-synchronization.ts';

export interface SeriesGameOutput {
  gameNumber: number;
  resultDigest: string;
  tapeDigest: string;
  inputDigest: string;
}

export interface SeriesBroadcast {
  gameNumber: number;
  durationMs: number;
  startedAtIso: string;
}

export interface SeriesDeadline {
  cursor: string;
  participantId: SeriesParticipantId;
}

export interface SeriesRoomSnapshotBase {
  roomId: string;
  revision: number;
  commandCount?: number;
  phase: string;
  members: readonly { participantId: SeriesParticipantId; nextGameReady?: number | null }[];
  deadline: (SeriesDeadline & { deadlineAt?: string; at?: string }) | null;
  broadcast?: {
    gameNumber: number;
    durationMs: number;
    startedAtIso?: string;
    startedAt?: string;
  } | null;
  series?: unknown;
  successorRoomId?: string | null;
}

export interface SeriesSessionCommand {
  commandId: string;
  actorParticipantId: SeriesParticipantId;
  payload: { kind: string };
  ordinal?: number;
}

export interface SeriesVerification {
  gameNumber: number;
}

export interface SeriesSyncResult<TSnapshot, TCommand> {
  snapshot: TSnapshot;
  commands: TCommand[];
  commandCount?: number;
}

export interface RoomSyncTransport<
  TSnapshot,
  TMembership,
  TTransient,
  TCommand,
> extends RoomSessionTransport<TSnapshot, TMembership, TTransient> {
  sync(roomId: string, afterOrdinal?: number): Promise<SeriesSyncResult<TSnapshot, TCommand>>;
}

export interface RoomSessionDeps<
  TMembership extends { participantId: SeriesParticipantId },
  TSnapshot,
  TTransient,
  TCommand,
  TStoredVerification,
  TCompleted,
  TResultRow,
> {
  now: () => number;
  newCommandId: () => string;
  friendlyError: (error: unknown) => string;
  loadMembership: (roomId: string) => TMembership | null;
  saveMembership: (membership: TMembership) => void;
  scheduleTick?: TickScheduler;
  transport: RoomSyncTransport<TSnapshot, TMembership, TTransient, TCommand>;
  repository: RoomSessionRepository<TStoredVerification, TCompleted, TResultRow>;
  runner?: { dispose(): void };
}

export interface RoomSessionConfig {
  retryMs: number;
  readyWindowMs: number;
  tickMs?: number;
}

/**
 * Synchronization only: attach, coalesced sync, snapshot application, command
 * log persistence, and the shared broadcast coordinator. Series-specific
 * execution (game simulation, negotiate-and-confirm, deadlines, automatic
 * rematches) lives in `SeriesRoomSession`; modes whose execution diverges
 * (Fixed Five) compose their own flows on top of this base instead of being
 * forced to implement unreachable series hooks.
 */
export interface RoomSessionModel {
  snapshot: SeriesRoomSnapshotBase;
  phase: string;
  command: SeriesSessionCommand;
  storedVerification: unknown;
  completed: unknown;
  resultRow: unknown;
  membership: { participantId: SeriesParticipantId };
}

export abstract class RoomSession<
  TMode extends RoomSessionModel,
  TDeps extends RoomSessionDeps<
    TMode['membership'],
    TMode['snapshot'],
    never,
    TMode['command'],
    TMode['storedVerification'],
    TMode['completed'],
    TMode['resultRow']
  >,
> {
  protected readonly deps: TDeps;
  protected readonly events: SessionEvents<never>;
  protected readonly lifecycle: RoomLifecycle;
  protected attachment: RoomAttachment | null = null;
  private readonly synchronization = new RoomSynchronization<TMode['snapshot'], TMode['command']>();
  protected readonly syncTask: CoalescedTask;
  protected readonly tickLoop: TickLoop;
  protected readonly seriesFlow: SeriesCoordinator;
  protected readonly pendingReady: PendingReadyCoordinator;
  protected snapshot: TMode['snapshot'] | null = null;
  protected participantId: SeriesParticipantId | null = null;
  protected get commands(): TMode['command'][] {
    return this.synchronization.commands;
  }
  protected get persistedCommandCount(): number {
    return this.synchronization.persistedCount;
  }
  protected error: string | null = null;
  protected notice: string | null = null;
  protected progress = 0;
  protected now: number;
  protected disposed = false;
  protected roomId: Id | null = null;
  protected readonly retryMs: number;
  protected readonly readyWindowMs: number;

  protected constructor(deps: TDeps, config: RoomSessionConfig) {
    this.deps = deps;
    this.retryMs = config.retryMs;
    this.readyWindowMs = config.readyWindowMs;
    this.events = new SessionEvents<never>();
    this.lifecycle = new RoomLifecycle(() => {
      this.publish();
    });
    this.seriesFlow = new SeriesCoordinator(deps.now, config.retryMs);
    this.now = deps.now();
    this.pendingReady = new PendingReadyCoordinator(config.retryMs, () => {
      void this.readyForNextGame();
    });
    this.syncTask = new CoalescedTask(() => this.runSync());
    this.tickLoop = new TickLoop(
      deps.scheduleTick ?? intervalTickScheduler,
      config.tickMs ?? 250,
      () => {
        this.now = this.deps.now();
        if (this.shouldPublishTick()) this.publish();
        this.tick();
      },
    );
  }

  protected abstract loadAssets(): Promise<void>;
  protected abstract resetModeState(): void;
  /** Restore durable local state (command log and/or verification) before the first sync. */
  protected abstract restoreStoredState(stored: TMode['storedVerification']): void;
  protected abstract appendCommands(
    roomId: string,
    commands: readonly TMode['command'][],
  ): Promise<void>;
  protected abstract persistActive(): Promise<void>;
  protected abstract rebuildDraft(): void;

  protected hasAssets(): boolean {
    return true;
  }

  protected shouldRebuildDraft(_commandsChanged: boolean): boolean {
    void _commandsChanged;
    return true;
  }

  protected mergeOutputs(_rows: readonly TMode['resultRow'][]): void {
    void _rows;
  }

  /** Hook run with a restored completed recap, if the mode keeps one. */
  protected onCompletedRestored(_completed: TMode['completed']): void {
    void _completed;
  }

  /**
   * Whether attach refuses to resume without a locally stored membership.
   * Fixed Five historically resumes from the server membership alone.
   */
  protected membershipRequired(): boolean {
    return true;
  }

  /**
   * Whether a sync whose snapshot is ahead of the fetched command log may
   * still apply the snapshot (the log catches up on a later sync). Fixed Five
   * historically reconciled that way; series modes stay strict.
   */
  protected tolerateIncompleteSync(): boolean {
    return false;
  }

  protected afterResume(): boolean {
    return true;
  }

  protected afterSnapshotCompatible(): boolean {
    return true;
  }

  protected shouldPersistActive(): boolean {
    return true;
  }

  /** Series execution between command persistence and active-state persistence. */
  protected runGamePipeline(): Promise<void> {
    return Promise.resolve();
  }

  /** Runs after a sync settles its persistence steps, before publishing. */
  protected afterSynchronized(): void | Promise<void> {}

  /** Runs after the draft rebuild, before persistence (series rematch creation). */
  protected afterRebuild(): Promise<void> {
    return Promise.resolve();
  }

  protected tick(): void {}

  /**
   * Whether a tick should mirror the full snapshot before `tick()` runs.
   * Defaults to publishing on every tick because series modes derive visible
   * countdowns and progress from `now`; modes whose tick duties publish only
   * on real changes override this to skip idle mirrors.
   */
  protected shouldPublishTick(): boolean {
    return true;
  }

  /** Fired by the pending-ready coordinator; series and duel modes override. */
  readyForNextGame(): Promise<void> {
    return Promise.resolve();
  }

  protected abstract readonly missingMembershipMessage: string;

  protected ordinalOf?: (command: TMode['command']) => number;
  protected onSnapshot?: (snapshot: TMode['snapshot']) => void;

  subscribe(listener: () => void): () => void {
    return this.events.subscribe(listener);
  }

  refresh(): Promise<void> {
    return this.lifecycle.reconnect();
  }

  /**
   * Retry opening the room after attach failed (for example a rejected asset
   * load). The cached failure is forgotten by the asset loader itself, so this
   * reruns resume, assets, and the initial sync without a page reload.
   */
  async retryAttach(): Promise<void> {
    const roomId = this.roomId;
    if (this.disposed || roomId === null) return;
    this.attachment = null;
    await this.attach(roomId);
  }

  async attach(roomId: string): Promise<void> {
    if (this.disposed) return;
    if (this.attachment?.roomId === roomId && this.attachment.current()) return;
    const attachment = this.lifecycle.begin(roomId);
    this.attachment = attachment;
    this.resetForAttach();
    this.roomId = idSchema.parse(roomId);
    const transport = this.deps.transport;
    const repository = this.deps.repository;
    try {
      if (this.membershipRequired() && !this.deps.loadMembership(roomId)) {
        this.error = this.missingMembershipMessage;
        this.publish();
        return;
      }
      // Assets and resume are independent reads; run them together and keep
      // the historical error precedence (assets before resume) by surfacing
      // settled rejections in that order.
      const [assetsResult, resumeResult] = await Promise.allSettled([
        (async () => this.loadAssets())(),
        (async () => transport.resume(roomId))(),
      ]);
      if (!attachment.current()) return;
      if (assetsResult.status === 'rejected') throw assetsResult.reason;
      if (resumeResult.status === 'rejected') throw resumeResult.reason;
      const resumed = resumeResult.value;
      this.participantId = resumed.membership.participantId;
      this.deps.saveMembership(resumed.membership);
      this.applySnapshot(resumed.snapshot);
      if (!this.afterResume()) {
        this.publish();
        return;
      }
      const [restored, completed, rows] = await Promise.all([
        (async () => repository.loadActive(roomId))(),
        (async () => repository.loadCompleted(roomId))(),
        (async () => repository.loadResults(roomId))(),
      ]);
      if (!attachment.current()) return;
      if (restored) this.restoreStoredState(restored);
      if (completed) this.onCompletedRestored(completed);
      if (rows.length > 0) this.mergeOutputs(rows);
      this.lifecycle.track(
        attachment,
        transport.subscribe(
          roomId,
          () => {
            if (!attachment.current()) return;
            void this.syncFromServer();
          },
          (error) => {
            if (!attachment.current()) return;
            this.lifecycle.failed(attachment);
            this.error = this.deps.friendlyError(error);
            this.publish();
          },
        ).unsubscribe,
      );
      await this.syncFromServer();
      if (!attachment.current()) return;
      this.lifecycle.connected(attachment);
      this.lifecycle.configureRefresh(
        attachment,
        () => this.syncFromServer(),
        this.deps.scheduleTick ?? intervalTickScheduler,
        15_000,
      );
      this.startTimers();
      this.publish();
    } catch (error) {
      if (!attachment.current()) return;
      this.lifecycle.failed(attachment);
      this.error = this.deps.friendlyError(error);
      this.publish();
    }
  }

  setError(message: string | null): void {
    this.error = message;
    this.publish();
  }

  protected onDispose(): void {
    this.deps.runner?.dispose();
  }

  dispose(): void {
    this.disposed = true;
    this.lifecycle.dispose();
    this.tickLoop.dispose();
    this.events.dispose();
    this.onDispose();
  }

  publish(): void {
    if (!this.disposed) this.events.publish();
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  protected currentBroadcast(): SeriesBroadcast | null {
    const broadcast = this.snapshot?.broadcast;
    if (!broadcast) return null;
    const startedAtIso = broadcast.startedAtIso ?? broadcast.startedAt;
    if (startedAtIso === undefined) return null;
    return {
      gameNumber: broadcast.gameNumber,
      durationMs: broadcast.durationMs,
      startedAtIso,
    };
  }

  protected applySnapshot(snapshot: TMode['snapshot'], publish = true): void {
    if (
      this.disposed ||
      snapshot.roomId !== this.roomId ||
      (this.snapshot && snapshot.revision < this.snapshot.revision)
    ) {
      return;
    }
    const broadcastGame = snapshot.broadcast?.gameNumber ?? null;
    const previous = this.snapshot;
    // Keep the previous series object while the server version is unchanged
    // so downstream reference-keyed memos survive identical re-reads without
    // serializing the series on every snapshot.
    this.snapshot =
      previous !== null &&
      previous.series !== undefined &&
      previous.series !== snapshot.series &&
      snapshot.revision === previous.revision &&
      snapshot.commandCount === previous.commandCount
        ? { ...snapshot, series: previous.series }
        : snapshot;
    if (this.seriesFlow.observe(snapshot.phase, broadcastGame)) {
      this.progress = 0;
    }
    this.onSnapshot?.(snapshot);
    if (publish) this.publish();
  }

  protected startTimers(): void {
    this.tickLoop.start();
  }

  protected syncFromServer(): Promise<void> {
    if (this.disposed || !this.roomId || !this.hasAssets()) return Promise.resolve();
    return this.syncTask.request();
  }

  /** Request a room sync through the coalesced sync task. */
  sync(): Promise<void> {
    return this.syncFromServer();
  }

  protected resetForAttach(): void {
    this.tickLoop.dispose();
    this.seriesFlow.reset();
    this.synchronization.reset();
    this.snapshot = null;
    this.participantId = null;
    this.progress = 0;
    this.error = null;
    this.notice = null;
    this.pendingReady.reset();
    this.resetModeState();
  }

  private async runSync(): Promise<void> {
    if (this.disposed || !this.roomId || !this.hasAssets()) return;
    const attachment = this.attachment;
    if (!attachment?.current()) return;
    this.onBeforeSync();
    const roomId = attachment.roomId;
    const isDisposed = () => !attachment.current();
    try {
      const resumed = await this.synchronization.fetch({
        current: attachment.current,
        revision: () => this.snapshot?.revision ?? -1,
        ordinalOf: this.ordinalOf,
        tolerateIncomplete: this.tolerateIncompleteSync(),
        sync: (ordinal) => this.deps.transport.sync(roomId, ordinal),
      });
      if (isDisposed()) return;
      if (resumed === null) {
        void this.syncFromServer();
        return;
      }
      this.lifecycle.connected(attachment);
      this.error = null;
      const commandsChanged = resumed.commandsChanged;
      this.applySnapshot(resumed.snapshot, false);
      if (!this.afterSnapshotCompatible()) return;
      if (this.shouldRebuildDraft(commandsChanged)) this.rebuildDraft();
      await this.afterRebuild();
      if (isDisposed()) return;
      if (this.shouldPersistActive()) {
        if (
          !(await this.synchronization.persist(attachment.current, (commands) =>
            this.appendCommands(roomId, commands),
          ))
        )
          return;
        await this.runGamePipeline();
        if (isDisposed()) return;
        await this.persistActive();
      }
      if (isDisposed()) return;
      await this.afterSynchronized();
      this.publish();
    } catch (error) {
      if (isDisposed()) return;
      this.lifecycle.failed(attachment);
      this.error = this.deps.friendlyError(error);
      this.publish();
    } finally {
      this.onAfterSync();
    }
  }

  /** Seed the command log from durable storage before the first sync. */
  protected seedSynchronization(
    commands: readonly TMode['command'][],
    persistedCount: number,
  ): void {
    this.synchronization.seed(commands, persistedCount);
  }

  /** Hook run when a sync attempt starts (after disposal/asset guards). */
  protected onBeforeSync(): void {}

  /** Hook run when a sync attempt settles, on success or failure. */
  protected onAfterSync(): void {}
}

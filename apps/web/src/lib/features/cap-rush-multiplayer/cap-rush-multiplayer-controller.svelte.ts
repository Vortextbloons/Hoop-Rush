import type {
  CapRushLeagueScheduleEntry,
  CapRushMultiplayerPhase,
  CapRushMultiplayerSeatId,
  CapRushMultiplayerState,
  CapRushPlayoffGamePlan,
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleTape,
} from '@hoop-rush/data-contracts';
import {
  CapRushMultiplayerSession,
  type CapRushMultiplayerSessionView,
} from '@hoop-rush/application/cap-rush-multiplayer';
import {
  capRushMultiplayerHumanFinals,
  capRushMultiplayerCurrentRound,
  capRushMultiplayerPlayoffPlans,
} from '@hoop-rush/engine';
import { newSeasonId } from '#lib/ids.js';
import { loadCapRushArt, type CapRushArt } from '../cap-rush/cap-rush-art.js';
import { getCapRushMultiplayerData } from './cap-rush-multiplayer-assets.js';
import {
  capRushPlaybackResolved,
  commandErrorLabel,
  type CapRushBidAttempt,
} from './cap-rush-multiplayer-presentation.js';
import { getCapRushMultiplayerTransport } from './cap-rush-multiplayer-transport.js';
import { CapRushMultiplayerRunner } from './cap-rush-multiplayer-runner.js';
import {
  awardCapRushMultiplayerAchievement,
  bindCapRushMultiplayerProfile,
  capRushMultiplayerAchievementAwards,
} from './cap-rush-multiplayer-achievements.js';
import { visibilityTickScheduler } from '../multiplayer/visibility-tick-scheduler.js';

const POLL_MS = 10_000;
const HIDDEN_POLL_MS = 30_000;
const CLOCK_MS = 1_000;
const RECOVERY_POLL_MS = 10_000;

type Scheduler = (tick: () => void, intervalMs: number) => () => void;

export interface CapRushMultiplayerControllerDeps {
  scheduleTick?: Scheduler;
}

export interface CapRushBroadcastState {
  readonly gameId: string;
  readonly speed: 2 | 4;
  readonly kind: 'h2h' | 'playoff' | 'review';
  readonly slot: number | null;
  readonly input: HavocBattleInput;
  readonly result: HavocBattleResult;
  readonly tape: HavocBattleTape;
}

export type { CapRushBidAttempt };

export class CapRushMultiplayerController {
  view = $state.raw<CapRushMultiplayerSessionView | null>(null);
  busy = $state(false);
  error = $state<string | null>(null);
  nowMs = $state(Date.now());
  loading = $state(true);
  art = $state.raw<CapRushArt | null>(null);
  bidAttempt = $state.raw<CapRushBidAttempt | null>(null);
  franchiseReveal = $state(false);
  broadcast = $state.raw<CapRushBroadcastState | null>(null);
  broadcastLoading = $state(false);

  private session: CapRushMultiplayerSession | null = null;
  private readonly runner = new CapRushMultiplayerRunner();
  private readonly verifier = new CapRushMultiplayerRunner();
  private profileBinding: Promise<boolean> | null = null;
  private readonly awardedAchievements = new Set<string>();
  private clockTimer: ReturnType<typeof setInterval> | null = null;
  private stopNetworkTick: (() => void) | null = null;
  private followUpTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly scheduleTick: Scheduler;
  private disposed = false;
  private loadInFlight = false;
  private roomId: string;
  private lastPhase: CapRushMultiplayerPhase | null = null;
  private lastAchievementState: CapRushMultiplayerState | null = null;
  private suppressedError: string | null = null;
  private lastSignalAt = 0;
  private pendingSignal = false;
  private lastFollowUpSignalKey: string | null = null;

  constructor(roomId: string, deps: CapRushMultiplayerControllerDeps = {}) {
    this.roomId = roomId;
    this.scheduleTick =
      deps.scheduleTick ??
      ((tick, intervalMs) => visibilityTickScheduler(tick, intervalMs, HIDDEN_POLL_MS));
  }

  get state(): CapRushMultiplayerState | null {
    return this.view?.state ?? null;
  }

  get seat(): CapRushMultiplayerSeatId {
    return this.view?.seat ?? 'p1';
  }

  get isHost(): boolean {
    return this.seat === 'p1';
  }

  async load(): Promise<void> {
    if (this.isDisposed() || this.loadInFlight) return;
    this.loadInFlight = true;
    this.loading = true;
    this.error = null;
    try {
      const dataPromise = getCapRushMultiplayerData();
      void dataPromise.catch(() => {});
      void loadCapRushArt()
        .then((art) => {
          if (!this.isDisposed()) this.art = art;
        })
        .catch(() => {});
      const transport = getCapRushMultiplayerTransport();
      const membership = await transport.resume(this.roomId);
      if (this.isDisposed()) return;
      this.bindProfile(membership.participantId);
      const [data, initialSync] = await Promise.all([
        dataPromise,
        transport.sync(this.roomId, 2_147_483_647),
      ]);
      if (this.isDisposed()) return;
      this.session = new CapRushMultiplayerSession({
        transport,
        environment: data.environment,
        verifyLog: (input) => this.verifier.verifyLog({ ...input, environment: data.environment }),
        roomId: this.roomId,
        seat: membership.participantId,
        newCommandId: () => newSeasonId('cap-rush-mp-cmd'),
      });
      this.session.subscribe(() => {
        this.lastSignalAt = Date.now();
        this.sync();
        if (this.busy) this.pendingSignal = true;
        else this.scheduleFollowUp();
      });
      await this.session.attach({ resume: false, initialSync });
      if (this.isDisposed()) return;
      this.sync();
      void this.tick();
    } catch (error) {
      if (this.isDisposed()) return;
      this.error = error instanceof Error ? error.message : 'Could not open the room.';
    } finally {
      if (!this.isDisposed()) this.loading = false;
      this.loadInFlight = false;
    }
  }

  async retryLoad(): Promise<void> {
    if (this.isDisposed() || this.loadInFlight) return;
    this.session?.dispose();
    this.session = null;
    this.view = null;
    await this.load();
  }

  start(): void {
    if (this.disposed || this.clockTimer !== null) return;
    this.clockTimer = setInterval(() => {
      this.nowMs = Date.now();
      if (!this.disposed && !this.busy && this.state?.phase === 'recruiting') {
        const deadlineAt = this.deadlineAtIso();
        if (deadlineAt !== null && Date.parse(deadlineAt) <= this.nowMs) {
          void this.tick(false);
        }
      }
    }, CLOCK_MS);
    this.stopNetworkTick = this.scheduleTick(() => {
      if (Date.now() - this.lastSignalAt >= RECOVERY_POLL_MS) void this.tick(true);
    }, POLL_MS);
  }

  dispose(): void {
    this.disposed = true;
    if (this.clockTimer !== null) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    this.stopNetworkTick?.();
    this.stopNetworkTick = null;
    if (this.followUpTimer !== null) {
      clearTimeout(this.followUpTimer);
      this.followUpTimer = null;
    }
    this.runner.dispose();
    this.verifier.dispose();
    this.session?.dispose();
  }

  private isDisposed(): boolean {
    return this.disposed;
  }

  async reconnect(): Promise<void> {
    if (this.isDisposed() || this.session === null) return;
    this.error = null;
    await this.session.reconnect();
    if (!this.isDisposed()) this.sync();
  }

  async startLeague(): Promise<void> {
    await this.run(() => this.session?.start());
  }

  async placeBid(input: {
    readonly round: number;
    readonly playerId: string;
    readonly totalDollars: number;
  }): Promise<boolean> {
    if (this.busy || this.isDisposed() || this.session === null) return false;
    this.suppressedError = null;
    this.bidAttempt = { ...input, state: 'pending', code: null };
    this.busy = true;
    this.error = null;
    try {
      const receipt = await this.session.bid(input.round, input.playerId, input.totalDollars);
      if (receipt.accepted) {
        this.bidAttempt = null;
        return true;
      }
      this.bidAttempt = { ...input, state: 'rejected', code: receipt.rejectionCode };
      return false;
    } catch (error) {
      this.bidAttempt = { ...input, state: 'rejected', code: 'connection' };
      if (!this.isDisposed()) {
        this.error = error instanceof Error ? error.message : 'Could not place the bid. Try again.';
      }
      return false;
    } finally {
      if (!this.isDisposed()) {
        this.busy = false;
        this.sync();
      }
    }
  }

  async endAuctionEarly(round: number, agree: boolean): Promise<void> {
    await this.run(() => this.session?.endAuctionEarly(round, agree));
  }

  async chooseBlock(choice: 'sim' | 'simcast'): Promise<void> {
    const state = this.state;
    if (state?.season === null || state?.season === undefined) return;
    await this.run(() => this.session?.chooseBlockPlan(state.season?.block.index ?? 0, choice));
  }

  async skipMutation(): Promise<void> {
    await this.run(() => this.session?.skipMutation());
  }

  async purchaseMutation(purchase: 'standard' | 'surge', targetPlayerId: string): Promise<void> {
    await this.run(() => this.session?.purchaseMutation(purchase, targetPlayerId));
  }

  async confirmLock(): Promise<void> {
    await this.run(() => this.session?.confirmLock());
  }

  async simulateNextSlot(): Promise<void> {
    await this.run(async () => {
      const session = this.session;
      const state = this.state;
      if (session === null || state === null || state.locked === null || state.season === null) {
        return;
      }
      if (!this.isHost) return;
      const slot = session.nextSlot();
      if (slot === null) return;
      const nextH2H = state.season.h2hSlots.find((entry) => entry >= slot);
      const throughSlot = Math.min(
        state.season.block.endpoint,
        nextH2H === slot ? slot : (nextH2H ?? 83) - 1,
      );
      await session.simulateRange(slot, throughSlot);
    });
  }

  async ackSlot(): Promise<void> {
    await this.run(async () => {
      const session = this.session;
      const state = this.state;
      if (session === null || state?.season === null || state?.season === undefined) return;
      const accepted = state.season.games.reduce(
        (highest, game) => Math.max(highest, game.slot),
        0,
      );
      if (state.season.slotAcks[this.seat] < accepted) {
        await session.ackSlot(accepted);
      }
    });
  }

  async cancelBid(round: number, playerId: string): Promise<void> {
    await this.run(() => this.session?.cancelBid(round, playerId));
  }

  async choosePlayoffPlan(choice: 'sim' | 'simcast'): Promise<void> {
    const state = this.state;
    if (state?.postseason === null || state?.postseason === undefined) return;
    await this.run(() =>
      this.session?.choosePlayoffPlan(
        capRushMultiplayerCurrentRound(state.postseason as NonNullable<typeof state.postseason>),
        choice,
      ),
    );
  }

  async simulatePlayoffStep(): Promise<void> {
    await this.run(async () => {
      const session = this.session;
      const state = this.state;
      if (session === null || state?.postseason === null || state?.postseason === undefined) {
        return;
      }
      if (state.locked === null || !this.isHost) return;
      const plans = capRushMultiplayerPlayoffPlans({
        locked: state.locked,
        state: state.postseason,
      });
      if (plans.length === 0) return;
      const round = capRushMultiplayerCurrentRound(state.postseason);
      let postseason = state.postseason;
      do {
        const receipt = await session.simulatePlayoffRound(round);
        if (!receipt.accepted || this.isDisposed()) return;
        const next = session.view().state.postseason;
        if (next === null || next === postseason) return;
        postseason = next;
      } while (
        postseason.championTeamId === null &&
        capRushMultiplayerCurrentRound(postseason) === round &&
        postseason.plans.p1 === 'sim' &&
        postseason.plans.p2 === 'sim'
      );
    });
  }

  async watchHeadToHead(gameId: string): Promise<void> {
    const state = this.state;
    const entry = state?.locked?.leagueSchedule.find((candidate) => candidate.gameId === gameId);
    const game = state?.season?.games.find((candidate) => candidate.gameId === gameId);
    if (entry === undefined || game === undefined) return;
    await this.loadTape({
      gameId,
      kind: 'h2h',
      speed: 2,
      slot: game.slot,
      entry,
    });
  }

  async reviewGame(gameId: string): Promise<void> {
    const state = this.state;
    const entry = state?.locked?.leagueSchedule.find((candidate) => candidate.gameId === gameId);
    const game = state?.season?.games.find((candidate) => candidate.gameId === gameId);
    if (entry === undefined || game === undefined) return;
    await this.loadTape({ gameId, kind: 'review', speed: 4, entry });
  }

  async watchPlayoffGame(): Promise<void> {
    const state = this.state;
    if (state === null || state.locked === null || state.postseason === null) {
      return;
    }
    const finals = capRushMultiplayerHumanFinals(state.locked, state.postseason);
    if (finals !== null) {
      const pending = finals.games.find(
        (game) => !capRushPlaybackResolved(state.season, game.gameId, this.seat),
      );
      if (pending !== undefined)
        await this.loadTape({
          gameId: pending.gameId,
          kind: 'playoff',
          speed: 2,
          plan: { ...pending, isFinals: true },
        });
      return;
    }
    const plans = capRushMultiplayerPlayoffPlans({
      locked: state.locked,
      state: state.postseason,
    });
    const entry = plans.find((candidate) => candidate.seat === this.seat) ?? plans[0];
    if (entry === undefined) return;
    await this.loadTape({
      gameId: `crp-${String(entry.plan.round)}-${String(entry.plan.seriesSlot)}-${String(entry.plan.gameOrdinal)}`,
      kind: 'playoff',
      speed: entry.plan.round === 4 && entry.seat !== null ? 2 : 4,
      plan: entry.plan,
    });
  }

  async completeBroadcast(): Promise<void> {
    const broadcast = this.broadcast;
    if (broadcast === null) return;
    if (broadcast.kind === 'review') {
      this.broadcast = null;
      return;
    }
    const total = broadcast.tape.events.length + broadcast.tape.scoring.length;
    await this.run(async () => {
      const session = this.session;
      if (session === null) return;
      if (broadcast.kind === 'h2h') {
        await session.ackBroadcast({
          gameId: broadcast.gameId,
          cursor: total,
          total,
          resolved: true,
        });
        return;
      }
      await session.ackPlayoffPlayback({
        gameId: broadcast.gameId,
        cursor: total,
        total,
        resolved: true,
      });
    });
    this.broadcast = null;
  }

  closeBroadcast(): void {
    this.broadcast = null;
  }

  dismissBidAttempt(): void {
    this.suppressedError = this.session?.error ?? null;
    this.bidAttempt = null;
    this.error = null;
  }

  private async loadTape(input: {
    readonly gameId: string;
    readonly kind: CapRushBroadcastState['kind'];
    readonly speed: 2 | 4;
    readonly slot?: number;
    readonly entry?: CapRushLeagueScheduleEntry;
    readonly plan?: CapRushPlayoffGamePlan;
  }): Promise<void> {
    const locked = this.state?.locked;
    if (
      this.isDisposed() ||
      this.busy ||
      this.broadcastLoading ||
      locked === null ||
      locked === undefined
    )
      return;
    this.broadcastLoading = true;
    this.error = null;
    try {
      const output = await this.runner.tapeForGame({
        roomId: this.roomId,
        locked,
        ...(input.entry === undefined ? {} : { entry: input.entry }),
        ...(input.plan === undefined ? {} : { plan: input.plan }),
      });
      if (this.isDisposed()) return;
      this.broadcast = {
        gameId: output.gameId,
        speed: input.speed,
        kind: input.kind,
        slot: input.slot ?? null,
        input: output.input,
        result: output.result,
        tape: output.tape,
      };
    } catch (error) {
      if (this.isDisposed()) return;
      this.error = error instanceof Error ? error.message : 'Could not load the broadcast.';
    } finally {
      if (!this.isDisposed()) this.broadcastLoading = false;
    }
  }

  async completeLeague(): Promise<void> {
    await this.run(() => this.session?.completeLeague());
  }

  private async tick(allowRefresh = true): Promise<void> {
    if (this.disposed || this.busy || this.session === null) return;
    const progressed = await this.advance(allowRefresh);
    if (progressed && !this.isDisposed()) this.scheduleFollowUp();
  }

  private scheduleFollowUp(options: { readonly force?: boolean } = {}): void {
    if (this.disposed || this.followUpTimer !== null) return;
    const key = this.signalKey();
    if (!options.force && key === this.lastFollowUpSignalKey) return;
    this.lastFollowUpSignalKey = key;
    this.followUpTimer = setTimeout(() => {
      this.followUpTimer = null;
      void this.tick(false);
    }, 0);
  }

  private signalKey(): string {
    const phase = this.view?.state.phase ?? this.state?.phase ?? '';
    return `${String(this.revision())}|${phase}|${this.deadlineAtIso() ?? ''}`;
  }

  private deadlineAtIso(): string | null {
    try {
      const deadline =
        typeof this.session?.deadline === 'function' ? this.session.deadline() : null;
      return deadline?.atIso ?? null;
    } catch {
      return null;
    }
  }

  private async advance(allowRefresh: boolean): Promise<boolean> {
    const state = this.state;
    if (state?.phase === 'postseason' && state.locked != null && state.postseason !== null) {
      const finals = capRushMultiplayerHumanFinals(state.locked, state.postseason);
      if (finals !== null) {
        const pending = finals.games.find(
          (game) => !capRushPlaybackResolved(state.season, game.gameId, this.seat),
        );
        if (pending !== undefined) {
          if (allowRefresh) await this.refreshRoom();
          return false;
        }
        const waiting = finals.games.some((game) =>
          (['p1', 'p2'] as const).some(
            (seat) => !capRushPlaybackResolved(state.season, game.gameId, seat),
          ),
        );
        if (waiting) {
          if (allowRefresh) await this.refreshRoom();
          return false;
        }
        if (
          state.postseason.championTeamId === null &&
          state.postseason.plans.p1 !== null &&
          state.postseason.plans.p2 !== null &&
          this.isHost
        ) {
          return this.progressed(() => this.simulatePlayoffStep());
        }
      }
    }
    if (state?.phase === 'recruiting') {
      const deadlineAt = this.deadlineAtIso();
      if (deadlineAt !== null && Date.parse(deadlineAt) <= this.nowMs) {
        const before = this.revision();
        await this.run(() => this.session?.closeDueAuctions());
        return this.revision() > before;
      }
    }
    if (state?.phase === 'season' && state.season !== null) {
      const season = state.season;
      if (season.block.status === 'choosing' && season.block.plans[this.seat] === null) {
        return this.progressed(() => this.chooseBlock('sim'));
      }
      const pending = this.session?.pendingH2H() ?? null;
      if (pending !== null) {
        if (allowRefresh) await this.refreshRoom();
        return false;
      }
      const accepted = season.games.reduce((highest, game) => Math.max(highest, game.slot), 0);
      if (season.slotAcks[this.seat] < accepted) {
        return this.progressed(() => this.ackSlot());
      }
      if (this.isHost && season.block.status === 'running' && this.session?.nextSlot() !== null) {
        return this.progressed(() => this.simulateNextSlot());
      }
    }
    if (
      state?.phase === 'postseason' &&
      state.postseason !== null &&
      state.postseason.championTeamId === null &&
      state.postseason.plans.p1 === 'sim' &&
      state.postseason.plans.p2 === 'sim' &&
      this.isHost
    ) {
      return this.progressed(() => this.simulatePlayoffStep());
    }
    if (allowRefresh) await this.refreshRoom();
    return false;
  }

  private async refreshRoom(): Promise<void> {
    try {
      await this.session?.refresh(false);
    } catch {
      // Session.fetch already publishes the connection failure before rethrowing.
    }
  }

  private revision(): number {
    return this.session?.room?.revision ?? -1;
  }

  private async progressed(action: () => Promise<void>): Promise<boolean> {
    const before = this.revision();
    await action();
    if (this.disposed) return false;
    return this.revision() > before;
  }

  private async run(action: () => Promise<unknown> | undefined): Promise<void> {
    if (this.busy || this.isDisposed()) return;
    this.busy = true;
    this.bidAttempt = null;
    this.suppressedError = null;
    this.error = null;
    try {
      await action();
    } catch (error) {
      if (this.isDisposed()) return;
      this.error = error instanceof Error ? error.message : 'The room rejected that action.';
    } finally {
      if (!this.isDisposed()) {
        this.busy = false;
        this.sync();
        if (this.pendingSignal) {
          this.pendingSignal = false;
          this.scheduleFollowUp({ force: true });
        }
      }
    }
  }

  private bindProfile(seat: CapRushMultiplayerSeatId): void {
    if (this.profileBinding !== null) return;
    this.awardedAchievements.clear();
    const binding = bindCapRushMultiplayerProfile(this.roomId, seat)
      .then(() => true)
      .catch(() => {
        if (this.profileBinding === binding) this.profileBinding = null;
        return false;
      });
    this.profileBinding = binding;
  }

  private awardAchievements(): void {
    const view = this.view;
    const binding = this.profileBinding;
    if (view === null || binding === null || this.isDisposed()) return;
    if (view.state === this.lastAchievementState) return;
    this.lastAchievementState = view.state;
    for (const award of capRushMultiplayerAchievementAwards(view.state, view.seat)) {
      if (this.awardedAchievements.has(award.eventId)) continue;
      this.awardedAchievements.add(award.eventId);
      void binding.then((bound) => {
        if (!bound || this.isDisposed()) return;
        return awardCapRushMultiplayerAchievement(this.roomId, award).catch(() => {});
      });
    }
  }

  private sync(): void {
    if (this.disposed) return;
    this.view = this.session?.view() ?? null;
    this.awardAchievements();
    const phase = this.view?.state.phase ?? null;
    if (phase !== null) {
      if (phase === 'recruiting' && this.lastPhase === 'lobby') this.franchiseReveal = true;
      else if (phase !== 'recruiting') this.franchiseReveal = false;
      this.lastPhase = phase;
    }
    const viewError = this.view?.error ?? null;
    if (viewError === null) return;
    if (this.bidAttempt !== null || viewError === this.suppressedError) {
      this.error = null;
      return;
    }
    this.error = commandErrorLabel(viewError);
  }
}

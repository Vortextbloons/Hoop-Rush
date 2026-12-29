import type {
  FixedFiveCompetitionRun,
  FixedFiveDuelGameOutput,
  FixedFiveShared82H2HGameOutput,
  FixedFiveWorkerResultEntry,
  FixedFiveWorkerTeam,
  Seed,
} from '@hoop-rush/data-contracts';
import {
  assembleCompetitionRun,
  computeCompetitionDigest,
  findWeakestOpponent,
  h2hGameNumbersFor,
  summarizeWorkerEntries,
  type DraftReplay,
  type FixedFivePickRef,
} from '@hoop-rush/engine';
import { FixedFiveFlowBase } from './flow-base.ts';
import { FixedFiveSimulationGate, type FixedFiveSimulationReason } from './simulation-gate.ts';
import { refsForParticipant } from './pick-refs.ts';
import type {
  FixedFiveFlowContext,
  FixedFiveLocalResult,
  FixedFiveRoomSession,
  FixedFiveRoomSessionDeps,
  FixedFiveRoomSessionSnapshot,
  FixedFiveRunnerPort,
} from './session.ts';

type CompetitionSnapshot = Pick<
  FixedFiveRoomSessionSnapshot,
  | 'simStarted'
  | 'simDone'
  | 'simError'
  | 'progress'
  | 'simEntries'
  | 'revealedEntries'
  | 'revealedThroughGameNumber'
  | 'statsEntries'
  | 'statsBuilding'
  | 'localResult'
>;

interface SimulationContext {
  p1Refs: FixedFivePickRef[];
  p2Refs: FixedFivePickRef[];
  p1Team: FixedFiveWorkerTeam;
  p2Team: FixedFiveWorkerTeam;
}

function h2hNumbers(assets: NonNullable<FixedFiveFlowContext['assets']>): number[] {
  return h2hGameNumbersFor(assets.bracket, findWeakestOpponent(assets.bracket).opponentId);
}

function localResultOf(
  teams: SimulationContext,
  result: FixedFiveLocalResult['result'],
  digest: FixedFiveLocalResult['digest'],
  weakestReplacedOpponentId: string | null,
): FixedFiveLocalResult {
  return {
    result,
    digest,
    p1: { refs: teams.p1Refs, players: [...teams.p1Team.players] },
    p2: { refs: teams.p2Refs, players: [...teams.p2Team.players] },
    weakestReplacedOpponentId,
  };
}

export class FixedFiveSimulationFlow extends FixedFiveFlowBase<
  Pick<FixedFiveRoomSessionDeps, 'roomId' | 'repository' | 'createRunner' | 'buildTeam' | 'now'>,
  FixedFiveRoomSession
> {
  private readonly simulationGate = new FixedFiveSimulationGate();
  private simulationReason: FixedFiveSimulationReason = 'initial';
  private simStarted = false;
  private simDone = false;
  private simError: string | null = null;
  private progress: { completed: number; total: number } | null = null;
  private simEntries: FixedFiveWorkerResultEntry[] = [];
  private revealedThroughGameNumber = 0;
  private pendingRun: FixedFiveCompetitionRun | null = null;
  private seasonResult: FixedFiveLocalResult | null = null;
  private seasonWorkerComplete = false;
  private statsEntries: FixedFiveWorkerResultEntry[] = [];
  private statsState: 'idle' | 'requested' | 'running' | 'settled' = 'idle';
  private localResult: FixedFiveLocalResult | null = null;
  private runner: FixedFiveRunnerPort | null = null;
  private statsRunner: FixedFiveRunnerPort | null = null;
  private singleRunner: FixedFiveRunnerPort | null = null;
  private singleKind: 'duel' | 'shared82' | null = null;
  private simulatingGame: number | null = null;
  private singleError: string | null = null;
  duelOutputs: Record<number, FixedFiveDuelGameOutput> = {};
  shared82Outputs: Record<number, FixedFiveShared82H2HGameOutput> = {};

  private get replay() {
    return this.host.context().replay;
  }

  get simulatingGameNumber(): number | null {
    return this.simulatingGame;
  }

  get singleGameError(): string | null {
    return this.singleError;
  }

  setSingleGameError(message: string | null): void {
    this.singleError = message;
  }

  getSnapshot(): CompetitionSnapshot {
    return {
      simStarted: this.simStarted,
      simDone: this.simDone,
      simError: this.simError,
      progress: this.progress,
      simEntries: this.simEntries,
      revealedEntries: this.simEntries.filter(
        (entry) => entry.game.gameNumber <= this.revealedThroughGameNumber,
      ),
      revealedThroughGameNumber: this.revealedThroughGameNumber,
      statsEntries: this.statsEntries,
      statsBuilding: this.statsState === 'running',
      localResult: this.localResult,
    };
  }

  dispose(): void {
    this.stopSimulation();
    this.statsRunner?.dispose();
    this.statsRunner = null;
    this.stopSingle();
  }

  stopSimulation(): void {
    this.runner?.dispose();
    this.runner = null;
  }

  stopDuel(): void {
    if (this.singleKind === 'duel') {
      this.singleRunner?.dispose();
      this.singleRunner = null;
    }
  }

  private stopSingle(): void {
    this.singleRunner?.dispose();
    this.singleRunner = null;
    this.simulatingGame = null;
    this.singleKind = null;
  }

  setDuelEntries(entries: FixedFiveWorkerResultEntry[]): void {
    this.simEntries = entries;
    this.progress = { completed: entries.length, total: 7 };
  }

  acceptDuelResult(result: FixedFiveLocalResult): void {
    this.localResult = result;
    this.simDone = true;
  }

  setError(message: string): void {
    this.simError = message;
  }

  retry(): void {
    if (this.host.isDisposed()) return;
    this.simStarted = false;
    this.simError = null;
    this.host.publish();
    this.maybeStart();
  }

  requestStatsRebuild(): void {
    if (this.statsState !== 'running') this.statsState = 'requested';
    void this.rebuildStatsEntries();
  }

  maybeStart(): void {
    if (this.host.isDisposed()) return;
    const shared82 = this.room?.settings.mode !== 'duel';
    const canSimulate =
      this.phase === 'simulating' ||
      (shared82 && (this.phase === 'broadcasting' || this.phase === 'game-results'));
    if (canSimulate && !this.simStarted && !this.simError && this.room?.rootSeed) {
      void this.startSimulation(this.simulationReason);
    }
  }

  advanceSeasonReveal(): number | null {
    const room = this.room;
    const assets = this.assets;
    if (!room || room.settings.mode === 'duel' || !assets) return null;
    const gameNumbers = h2hNumbers(assets);
    const lastCompleted = room.seasonBroadcast?.lastCompletedGameNumber ?? 0;
    const activeGameNumber = room.broadcast?.gameNumber ?? null;
    const before = this.revealedThroughGameNumber;
    if (activeGameNumber !== null) {
      this.advanceRevealThrough(activeGameNumber - 1, gameNumbers);
      if (before !== this.revealedThroughGameNumber) this.host.publish();
      return activeGameNumber;
    }
    this.advanceRevealThrough(lastCompleted, gameNumbers);
    let h2hTarget: number | null = null;
    for (let count = 0; count < 4 && this.revealedThroughGameNumber < 82; count += 1) {
      const gameNumber = this.revealedThroughGameNumber + 1;
      if (gameNumbers.includes(gameNumber) && gameNumber > lastCompleted) {
        h2hTarget = gameNumber;
        break;
      }
      if (!this.hasCompleteEntry(gameNumber, gameNumbers)) break;
      this.revealedThroughGameNumber = gameNumber;
    }
    if (before !== this.revealedThroughGameNumber) {
      this.finishShared82IfReady();
      this.host.publish();
    }
    return h2hTarget;
  }

  revealSeasonBroadcast(gameNumber: number): void {
    if (this.host.isDisposed()) return;
    const room = this.room;
    const assets = this.assets;
    if (!room || room.settings.mode === 'duel' || !assets) return;
    const gameNumbers = h2hNumbers(assets);
    this.advanceRevealThrough(gameNumber, gameNumbers);
    this.finishShared82IfReady();
    this.host.publish();
  }

  private advanceRevealThrough(targetGameNumber: number, h2hGameNumbers: number[]): void {
    while (this.revealedThroughGameNumber < targetGameNumber) {
      const gameNumber = this.revealedThroughGameNumber + 1;
      if (!this.hasCompleteEntry(gameNumber, h2hGameNumbers)) return;
      this.revealedThroughGameNumber = gameNumber;
    }
  }

  private hasCompleteEntry(gameNumber: number, h2hGameNumbers: number[]): boolean {
    const entryCount = this.simEntries.filter(
      (entry) => entry.game.gameNumber === gameNumber,
    ).length;
    return entryCount >= (h2hGameNumbers.includes(gameNumber) ? 1 : 2);
  }

  maybeRebuildStats(): void {
    if (!this.localResult || !this.room) return;
    if (this.phase !== 'awaiting-confirmation' && this.phase !== 'completed') return;
    if (this.statsSource().length > 0 || this.statsState !== 'idle') return;
    this.statsState = 'requested';
    void this.rebuildStatsEntries();
  }

  private statsSource(): FixedFiveWorkerResultEntry[] {
    return this.statsEntries.length > 0 ? this.statsEntries : this.simEntries;
  }

  private async buildTeams(
    assets: NonNullable<FixedFiveFlowContext['assets']>,
    replay: DraftReplay,
    afterRefs?: () => Promise<void>,
  ): Promise<SimulationContext | null> {
    const p1Refs = refsForParticipant(replay, assets, 'p1');
    const p2Refs = refsForParticipant(replay, assets, 'p2');
    if (p1Refs.length !== 5 || p2Refs.length !== 5) {
      throw new Error('both lineups must be complete before simulating');
    }
    await afterRefs?.();
    const p1Team = await this.deps.buildTeam(assets.manifest, 'p1', 'Player 1', p1Refs);
    if (this.host.isDisposed()) return null;
    const p2Team = await this.deps.buildTeam(assets.manifest, 'p2', 'Player 2', p2Refs);
    if (this.host.isDisposed()) return null;
    return { p1Refs, p2Refs, p1Team, p2Team };
  }

  private assembleResult(
    room: NonNullable<FixedFiveFlowContext['room']>,
    assets: NonNullable<FixedFiveFlowContext['assets']>,
    teams: SimulationContext,
    entries: readonly FixedFiveWorkerResultEntry[],
  ): { run: FixedFiveCompetitionRun; localResult: FixedFiveLocalResult } {
    const rootSeed: Seed | null = room.rootSeed;
    if (!rootSeed) throw new Error('the room is not ready to simulate');
    const summary = summarizeWorkerEntries({
      mode: room.settings.mode,
      bracket: assets.bracket,
      rootSeed,
      p1TeamId: 'p1',
      p2TeamId: 'p2',
      p1PlayerIds: teams.p1Team.players.map((player) => player.playerId),
      p2PlayerIds: teams.p2Team.players.map((player) => player.playerId),
      entries: [...entries],
    });
    const digest = computeCompetitionDigest({
      rootSeed,
      versions: room.settings.versions,
      p1: { refs: teams.p1Refs, players: [...teams.p1Team.players] },
      p2: { refs: teams.p2Refs, players: [...teams.p2Team.players] },
      commands: this.commands,
      result: summary.result,
    });
    const run = assembleCompetitionRun({
      roomId: this.roomId,
      sourceMode: room.settings.sourceMode,
      competition: room.settings.mode === 'duel' ? 'duel' : 'shared-82',
      rootSeed,
      versions: room.settings.versions,
      commands: this.commands,
      p1: { refs: teams.p1Refs, players: [...teams.p1Team.players] },
      p2: { refs: teams.p2Refs, players: [...teams.p2Team.players] },
      result: summary.result,
      resultDigest: digest,
      weakestReplacedOpponentId: summary.weakestReplacedOpponentId,
    });
    return {
      run,
      localResult: localResultOf(teams, summary.result, digest, summary.weakestReplacedOpponentId),
    };
  }

  private async startSimulation(reason: FixedFiveSimulationReason): Promise<void> {
    if (this.host.isDisposed()) return;
    if (this.simStarted || !this.room || !this.assets || !this.room.rootSeed || !this.replay)
      return;
    if (!this.simulationGate.tryStart(reason)) return;
    this.simStarted = true;
    this.simError = null;
    this.host.publish();
    try {
      const room = this.room;
      const assets = this.assets;
      const replay = this.replay;
      const rootSeed = room.rootSeed;
      if (!rootSeed) throw new Error('the room is not ready to simulate');
      const loaded: { pending: { run: FixedFiveCompetitionRun } | null } = { pending: null };
      const teams = await this.buildTeams(assets, replay, async () => {
        loaded.pending = await this.deps.repository
          .loadPendingResult(this.roomId)
          .catch(() => null);
      });
      if (!teams) return;
      const pending = loaded.pending;
      if (pending !== null) {
        this.pendingRun = pending.run;
        const pendingResult = localResultOf(
          teams,
          pending.run.result,
          pending.run.resultDigest,
          pending.run.authorityFacts.weakestReplacedOpponentId,
        );
        const h2hGameNumbers = room.settings.mode === 'duel' ? [] : h2hNumbers(assets);
        const broadcastsComplete =
          h2hGameNumbers.length > 0 &&
          h2hGameNumbers.every(
            (gameNumber) => gameNumber <= (room.seasonBroadcast?.lastCompletedGameNumber ?? 0),
          );
        if (room.settings.mode === 'duel' || (room.broadcast === null && broadcastsComplete)) {
          this.localResult = pendingResult;
          if (room.settings.mode !== 'duel') this.revealedThroughGameNumber = 82;
          this.simulationGate.finish();
          this.simDone = true;
          this.host.recomputePhase();
          this.host.publish();
          this.host.runAutoFlows();
          return;
        }
      }
      this.simEntries = [];
      this.seasonResult = null;
      this.seasonWorkerComplete = false;
      this.revealedThroughGameNumber = Math.max(
        this.revealedThroughGameNumber,
        room.seasonBroadcast?.lastCompletedGameNumber ?? 0,
      );
      this.progress = { completed: 0, total: room.settings.mode === 'duel' ? 7 : 161 };
      this.host.publish();
      const active = this.deps.createRunner((event) => {
        if (this.host.isDisposed()) return;
        if (event.kind === 'progress') {
          this.progress = { completed: event.completedGames, total: event.totalGames };
          this.host.publish();
        } else if (event.kind === 'results') {
          this.simEntries = [...this.simEntries, ...event.entries];
          this.progress = {
            completed: this.simEntries.length,
            total: this.progress?.total ?? this.simEntries.length,
          };
          this.host.publish();
        } else if (event.kind === 'shared82-h2h-game') {
          this.acceptShared82Output(event.output);
          this.host.publish();
          this.host.tickReveal();
        } else if (event.kind === 'complete') {
          void this.finalizeSimulation(teams);
        } else if (event.kind === 'error') {
          this.simulationGate.fail();
          this.simError = event.message;
          this.host.publish();
        }
      });
      this.runner = active;
      const versions = room.settings.versions;
      if (room.settings.mode === 'duel') {
        active.runDuel({
          rootSeed,
          p1Team: teams.p1Team,
          p2Team: teams.p2Team,
          profile: assets.profile,
          dataVersion: versions.dataVersion,
          engineVersion: versions.engineVersion,
        });
      } else {
        active.runShared82({
          rootSeed,
          p1Team: teams.p1Team,
          p2Team: teams.p2Team,
          bracket: assets.bracket,
          profile: assets.profile,
          dataVersion: versions.dataVersion,
          engineVersion: versions.engineVersion,
          recordH2H: true,
        });
      }
    } catch (e) {
      this.simulationGate.fail();
      if (this.host.isDisposed()) return;
      this.simError = e instanceof Error ? e.message : String(e);
      this.simStarted = false;
      this.host.publish();
    }
  }

  private async finalizeSimulation(teams: SimulationContext): Promise<void> {
    if (this.host.isDisposed()) return;
    const room = this.room;
    const assets = this.assets;
    if (!room || !assets || !room.rootSeed) return;
    try {
      const { run, localResult } = this.assembleResult(room, assets, teams, this.simEntries);
      if (this.pendingRun && this.pendingRun.resultDigest !== localResult.digest) {
        throw new Error('the saved season result does not match the reconstructed games');
      }
      if (!this.pendingRun)
        await this.deps.repository.savePendingResult(this.roomId, run, this.selfId);
      if (this.host.isDisposed()) return;
      this.simulationGate.finish();
      if (room.settings.mode === 'duel') {
        this.localResult = localResult;
        this.simDone = true;
        this.host.recomputePhase();
        this.host.publish();
        this.host.runAutoFlows();
      } else {
        this.seasonResult = localResult;
        this.seasonWorkerComplete = true;
        this.finishShared82IfReady();
        this.host.publish();
      }
    } catch (e) {
      this.simulationGate.fail();
      if (this.host.isDisposed()) return;
      this.simError = e instanceof Error ? e.message : String(e);
      this.host.publish();
    }
  }

  private finishShared82IfReady(): void {
    if (!this.seasonWorkerComplete || this.revealedThroughGameNumber < 82 || !this.seasonResult) {
      return;
    }
    const room = this.room;
    const assets = this.assets;
    if (!room || !assets) return;
    const lastCompleted = room.seasonBroadcast?.lastCompletedGameNumber ?? 0;
    if (h2hNumbers(assets).some((gameNumber) => gameNumber > lastCompleted)) return;
    this.localResult = this.seasonResult;
    this.simDone = true;
    this.host.recomputePhase();
    this.host.runAutoFlows();
  }

  async rerun(): Promise<void> {
    try {
      this.simulationReason = 'mismatch-rerun';
      if (!this.simulationGate.canStart(this.simulationReason)) return;
      this.runner?.dispose();
      this.runner = null;
      this.statsRunner?.dispose();
      this.statsRunner = null;
      await this.deps.repository.clearPendingResult(this.roomId).catch(() => {});
      if (this.host.isDisposed()) return;
      this.host.resetVerification();
      this.simStarted = false;
      this.simDone = false;
      this.localResult = null;
      this.simEntries = [];
      this.pendingRun = null;
      this.seasonResult = null;
      this.seasonWorkerComplete = false;
      this.statsEntries = [];
      this.statsState = 'idle';
      this.progress = null;
      this.simError = null;
      this.host.recomputePhase();
      this.host.publish();
      await this.host.sync();
      if (this.host.isDisposed()) return;
      void this.startSimulation(this.simulationReason);
    } catch (e) {
      if (!this.host.isDisposed()) {
        this.simError = e instanceof Error ? e.message : String(e);
        this.host.publish();
      }
    }
  }

  private async rebuildStatsEntries(): Promise<void> {
    const room = this.room;
    const assets = this.assets;
    const localResult = this.localResult;
    if (
      this.statsState === 'running' ||
      !room ||
      !assets ||
      !room.rootSeed ||
      !this.replay ||
      !localResult
    ) {
      return;
    }
    this.statsState = 'running';
    this.host.publish();
    try {
      const rootSeed = room.rootSeed;
      if (!rootSeed) return;
      const p1Team = await this.deps.buildTeam(
        assets.manifest,
        'p1',
        'Player 1',
        localResult.p1.refs,
      );
      const p2Team = await this.deps.buildTeam(
        assets.manifest,
        'p2',
        'Player 2',
        localResult.p2.refs,
      );
      if (this.host.isDisposed()) {
        this.statsState = 'settled';
        return;
      }
      this.statsRunner?.dispose();
      const collected: FixedFiveWorkerResultEntry[] = [];
      const active = this.deps.createRunner((event) => {
        if (this.host.isDisposed()) return;
        if (event.kind === 'results') {
          for (const entry of event.entries) collected.push(entry);
        } else if (event.kind === 'complete') {
          this.statsEntries = collected;
          this.statsState = 'settled';
          this.statsRunner?.dispose();
          this.statsRunner = null;
          this.host.publish();
        } else if (event.kind === 'error') {
          this.statsState = 'settled';
          this.statsRunner?.dispose();
          this.statsRunner = null;
          this.host.publish();
        }
      });
      this.statsRunner = active;
      const versions = room.settings.versions;
      if (room.settings.mode === 'duel') {
        active.runDuel({
          rootSeed,
          p1Team,
          p2Team,
          profile: assets.profile,
          dataVersion: versions.dataVersion,
          engineVersion: versions.engineVersion,
        });
      } else {
        active.runShared82({
          rootSeed,
          p1Team,
          p2Team,
          bracket: assets.bracket,
          profile: assets.profile,
          dataVersion: versions.dataVersion,
          engineVersion: versions.engineVersion,
        });
      }
    } catch {
      if (!this.host.isDisposed()) {
        this.statsState = 'settled';
        this.host.publish();
      }
    }
  }

  private duelPipelineTarget(): number | null {
    const room = this.room;
    const series = room?.series;
    if (!room || !series) return null;
    if (
      room.phase === 'preparing-game' ||
      room.phase === 'broadcasting' ||
      room.phase === 'game-results'
    ) {
      const current = series.currentGameNumber;
      if (current !== null && !this.duelOutputs[current]) return current;
      return null;
    }
    if (room.phase === 'awaiting-confirmation') {
      const missing = series.games.find((game) => !this.duelOutputs[game.gameNumber]);
      if (missing) return missing.gameNumber;
    }
    return null;
  }

  private refreshDuelEntries(): void {
    const entries = Object.values(this.duelOutputs)
      .sort((a, b) => a.gameNumber - b.gameNumber)
      .map((output) => ({ tag: 'duel' as const, game: output.result }));
    if (entries.length === 0) return;
    this.setDuelEntries(entries);
  }

  startDuel(): void {
    if (this.host.isDisposed() || !this.host.isDuelBroadcast()) return;
    if (this.simulatingGame !== null) return;
    if (!this.room?.rootSeed || !this.assets || !this.replay) return;
    const target = this.duelPipelineTarget();
    if (target === null) return;
    this.simulatingGame = target;
    this.singleError = null;
    this.host.publish();
    void (async () => {
      try {
        const output = await this.simulateDuelGame(target);
        if (this.host.isDisposed()) return;
        this.acceptDuelOutput(output);
      } catch (error) {
        if (this.host.isDisposed()) return;
        this.singleError = error instanceof Error ? error.message : String(error);
      } finally {
        if (this.host.isDisposed()) return;
        this.simulatingGame = null;
        this.host.publish();
        if (this.singleError === null) this.host.runAutoFlows();
      }
    })();
  }

  retryDuel(): void {
    if (this.host.isDisposed()) return;
    this.singleError = null;
    this.host.publish();
    this.startDuel();
  }

  async simulateDuelGame(gameNumber: number): Promise<FixedFiveDuelGameOutput> {
    const room = this.room;
    const assets = this.assets;
    const replay = this.replay;
    if (!room || !assets || !replay || !room.rootSeed) {
      throw new Error('Duel game inputs are incomplete.');
    }
    const rootSeed = room.rootSeed;
    const teams = await this.buildTeams(assets, replay);
    if (!teams) throw new Error('the room session was disposed');
    const versions = room.settings.versions;
    return await new Promise<FixedFiveDuelGameOutput>((resolve, reject) => {
      const active = this.deps.createRunner((event) => {
        if (this.host.isDisposed()) return;
        if (event.kind === 'duel-game') {
          active.dispose();
          if (this.singleRunner === active) this.singleRunner = null;
          resolve(event.output);
        } else if (event.kind === 'error') {
          active.dispose();
          if (this.singleRunner === active) this.singleRunner = null;
          reject(new Error(event.message));
        }
      });
      this.singleRunner = active;
      this.singleKind = 'duel';
      active.runDuelGame({
        roomId: this.deps.roomId,
        gameNumber,
        rootSeed,
        p1Team: teams.p1Team,
        p2Team: teams.p2Team,
        profile: assets.profile,
        dataVersion: versions.dataVersion,
        engineVersion: versions.engineVersion,
      });
    });
  }

  finalizeDuelIfReady(): void {
    if (this.host.isDisposed() || !this.host.isDuelBroadcast()) return;
    const room = this.room;
    const series = room?.series;
    if (!room || !series || !series.champion) return;
    if (room.phase !== 'awaiting-confirmation') return;
    if (this.localResult) return;
    if (this.duelPipelineTarget() !== null) return;
    const played: FixedFiveDuelGameOutput[] = [];
    for (const game of series.games) {
      const output = this.duelOutputs[game.gameNumber];
      if (output === undefined) return;
      played.push(output);
    }
    void this.finalizeDuelSeries(played);
  }

  private async finalizeDuelSeries(outputs: FixedFiveDuelGameOutput[]): Promise<void> {
    const room = this.room;
    const assets = this.assets;
    const replay = this.replay;
    if (!room || !assets || !replay || !room.rootSeed) return;
    try {
      const teams = await this.buildTeams(assets, replay);
      if (!teams) return;
      const entries = outputs.map((output) => ({ tag: 'duel' as const, game: output.result }));
      const { run, localResult } = this.assembleResult(room, assets, teams, entries);
      await this.deps.repository.savePendingResult(this.roomId, run, this.selfId);
      if (this.host.isDisposed()) return;
      this.acceptDuelResult(localResult);
      this.host.recomputePhase();
      this.host.publish();
      this.host.runAutoFlows();
    } catch (error) {
      if (this.host.isDisposed()) return;
      this.setError(error instanceof Error ? error.message : String(error));
      this.host.publish();
    }
  }

  acceptDuelOutput(output: FixedFiveDuelGameOutput): void {
    this.duelOutputs = { ...this.duelOutputs, [output.gameNumber]: output };
    this.refreshDuelEntries();
  }

  acceptShared82Output(output: FixedFiveShared82H2HGameOutput): void {
    this.shared82Outputs = { ...this.shared82Outputs, [output.gameNumber]: output };
    if (this.simulatingGame === output.gameNumber) this.stopSingle();
    this.singleError = null;
  }

  resetShared82Game(gameNumber: number): void {
    this.shared82Outputs = Object.fromEntries(
      Object.entries(this.shared82Outputs).filter(([key]) => Number(key) !== gameNumber),
    );
    this.singleError = null;
    this.stopSingle();
  }

  stopShared82Game(): void {
    this.stopSingle();
  }

  startShared82Game(gameNumber: number): void {
    if (
      this.host.isDisposed() ||
      !this.host.isShared82Broadcast() ||
      this.shared82Outputs[gameNumber] ||
      this.simulatingGame !== null
    ) {
      return;
    }
    const room = this.room;
    const assets = this.assets;
    const replay = this.replay;
    if (!room?.rootSeed || !assets || !replay) return;
    const rootSeed = room.rootSeed;
    this.simulatingGame = gameNumber;
    this.singleError = null;
    this.host.publish();
    void (async () => {
      try {
        const teams = await this.buildTeams(assets, replay);
        if (!teams) return;
        const active = this.deps.createRunner((event) => {
          if (this.host.isDisposed() || this.simulatingGame !== gameNumber) return;
          if (event.kind === 'shared82-h2h-game') {
            this.shared82Outputs = { ...this.shared82Outputs, [gameNumber]: event.output };
            this.singleError = null;
            this.singleRunner?.dispose();
            this.singleRunner = null;
            this.simulatingGame = null;
            this.singleKind = null;
            this.host.publish();
            this.host.tickReveal();
          } else if (event.kind === 'error') {
            this.singleError = event.message;
            this.singleRunner?.dispose();
            this.singleRunner = null;
            this.simulatingGame = null;
            this.singleKind = null;
            this.host.publish();
          }
        });
        this.singleRunner = active;
        this.singleKind = 'shared82';
        active.runShared82H2HGame({
          roomId: this.deps.roomId,
          gameNumber,
          rootSeed,
          p1Team: teams.p1Team,
          p2Team: teams.p2Team,
          bracket: assets.bracket,
          profile: assets.profile,
          dataVersion: room.settings.versions.dataVersion,
          engineVersion: room.settings.versions.engineVersion,
        });
      } catch (error) {
        if (this.host.isDisposed()) return;
        this.singleError = error instanceof Error ? error.message : String(error);
        this.simulatingGame = null;
        this.singleRunner?.dispose();
        this.singleRunner = null;
        this.singleKind = null;
        this.host.publish();
      }
    })();
  }
}

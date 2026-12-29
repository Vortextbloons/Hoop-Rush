import {
  CAP_RUSH_GAME_COUNT,
  type CapRushBoxScore,
  type CapRushLeagueGame,
  type CapRushLeagueResult,
  type CapRushPlayoffGamePlan,
  type CapRushReport,
  type CapRushStandingsGame,
  type CapRushStoredGame,
  type CapRushStoredPlayoffGame,
  type CapRushWorkerGameMessage,
  type CapRushWorkerLeagueGamesMessage,
  type CapRushPlayback,
  type HavocGameResult,
} from '@hoop-rush/data-contracts';
import {
  CapRushServiceError,
  type CapRushDraftView,
  type CapRushService,
} from '@hoop-rush/application/cap-rush';
import {
  buildCapRushConferenceStandings,
  capRushBoxOf,
  capRushLeagueFieldOfLocked,
  capRushNextLeagueSlot,
  capRushUserLeagueGameOf,
  soloToBattleInput,
  soloToBattleTape,
} from '@hoop-rush/engine';
import { newRequestId } from '#lib/ids.js';
import type { CapRushRunner } from './cap-rush-runner.ts';

import { errorMessageOf } from '#lib/errors.js';

/**
 * The broadcast cursor only exists to resume an interrupted game, so it is
 * flushed on a coarse cadence instead of on every animation tick.
 */
const PLAYBACK_PERSIST_INTERVAL_MS = 750;

export interface CapRushSeasonProgress {
  readonly completed: number;
  readonly total: number;
}

export interface CapRushSelectedBox {
  readonly label: string;
  readonly box: CapRushBoxScore;
}

export class CapRushSeasonController {
  draft = $state.raw<CapRushDraftView | null>(null);
  games = $state.raw<CapRushStoredGame[]>([]);
  playoffGames = $state.raw<CapRushStoredPlayoffGame[]>([]);
  leagueGames = $state.raw<CapRushLeagueResult[]>([]);
  report = $state.raw<CapRushReport | null>(null);
  progress = $state.raw<CapRushSeasonProgress | null>(null);
  loading = $state(true);
  busy = $state(false);
  cancelling = $state(false);
  error = $state<string | null>(null);
  notice = $state<string | null>(null);
  unsupported = $state(false);
  playback = $state.raw<{
    game: number | string;
    evidence: CapRushPlayback;
    result: HavocGameResult;
  } | null>(null);
  playbackSaving = $state(false);

  private readonly service: CapRushService;
  private readonly runner: CapRushRunner;
  private aiLeagueGames: CapRushLeagueResult[] = [];
  private aiLeagueGameIds = new Set<string>();
  private userLeagueGames = new Map<string, CapRushLeagueResult>();
  private suppressLeaguePublish = false;
  private playbackPersistTimer: ReturnType<typeof setTimeout> | null = null;
  private playbackPersistPromise: Promise<void> | null = null;
  private playbackPersistedAtMs = 0;
  private destroyed = false;

  constructor(service: CapRushService, runner: CapRushRunner) {
    this.service = service;
    this.runner = runner;
  }

  private hasPendingPlayback(): boolean {
    return this.playback !== null;
  }

  private isDestroyed(): boolean {
    return this.destroyed;
  }

  async load(): Promise<void> {
    this.error = null;
    try {
      const snapshot = await this.service.loadActive();
      if (this.isDestroyed()) return;
      this.draft = snapshot.draft;
      const runId = snapshot.draft?.draft.runId;
      if (runId !== undefined && (snapshot.draft?.season?.games.length ?? 0) > 0) {
        const stored = await this.service.listRunGames(runId);
        if (this.isDestroyed()) return;
        this.games = [...stored].sort((left, right) => left.gameNumber - right.gameNumber);
      } else {
        this.games = [];
      }
      if (runId !== undefined && (snapshot.draft?.postseason?.series.length ?? 0) > 0) {
        const stored = await this.service.listPlayoffGames(runId);
        if (this.isDestroyed()) return;
        this.playoffGames = [...stored];
      } else {
        this.playoffGames = [];
      }
      if (runId !== undefined && (snapshot.draft?.season?.leagueGamesAccepted ?? 0) > 0) {
        const stored = await this.service.listLeagueResults(runId);
        if (this.isDestroyed()) return;
        this.aiLeagueGames = [...stored];
        this.aiLeagueGameIds = new Set(stored.map((game) => game.gameId));
        this.userLeagueGames = new Map(
          this.userLeagueResultsOf(snapshot.draft).map((game) => [game.gameId, game]),
        );
        this.publishLeagueGames();
      } else {
        this.aiLeagueGames = [];
        this.aiLeagueGameIds = new Set();
        this.userLeagueGames = new Map();
        this.leagueGames = [];
      }
      const regular = this.games.find((game) => game.playback !== undefined);
      const playoff = this.playoffGames.find((game) => game.playback !== undefined);
      if (regular?.playback !== undefined) {
        this.playback = {
          game: regular.gameNumber,
          evidence: regular.playback,
          result: regular.result,
        };
      } else if (playoff?.playback !== undefined && playoff.result !== null) {
        this.playback = {
          game: playoff.gameId,
          evidence: playoff.playback,
          result: playoff.result,
        };
      } else {
        this.playback = null;
      }
    } catch (error) {
      if (!this.isDestroyed()) {
        this.error = errorMessageOf(error);
        this.unsupported =
          error instanceof CapRushServiceError && error.code === 'unsupported-version';
      }
    } finally {
      if (!this.isDestroyed()) this.loading = false;
    }
  }

  async playSeason(): Promise<boolean> {
    const view = this.draft;
    if (this.hasPendingPlayback() || this.busy || this.isDestroyed()) return false;
    if (view === null || view.draft.locked === null || view.draft.stage !== 'locked') return false;
    if (view.season !== null && view.season.completedAt !== null) {
      this.notice = 'The season is already complete.';
      return true;
    }
    const start = view.season?.nextGameNumber ?? 1;
    if (start > CAP_RUSH_GAME_COUNT) {
      if (!(await this.ensureLeagueGames())) return false;
      const report = await this.service.finalizeSeason();
      if (this.isDestroyed()) return false;
      await this.load();
      if (report === null) return false;
      this.report = report;
      return true;
    }
    this.busy = true;
    this.cancelling = false;
    this.error = null;
    this.notice = null;
    this.suppressLeaguePublish = true;
    try {
      const backfill = this.leagueBackfill(view, start);
      const complete = await this.runner.simulate({
        requestId: newRequestId('cap-rush-season'),
        locked: view.draft.locked,
        startGame: start,
        count: CAP_RUSH_GAME_COUNT - start + 1,
        ...(backfill === null
          ? {}
          : { backfillLeagueFrom: backfill.from, backfillLeagueTo: backfill.to }),
        handlers: {
          onGame: (message) => this.acceptUserGame(message),
          onLeagueGames: (message) => this.acceptLeagueGames(message),
          onProgress: (message) => {
            if (!this.isDestroyed()) {
              this.progress = { completed: message.gamesCompleted, total: message.gamesTotal };
            }
          },
          onError: (message) => {
            if (!this.isDestroyed()) this.error = message.message;
          },
        },
      });
      if (this.isDestroyed()) return false;
      this.suppressLeaguePublish = false;
      await this.load();
      if (this.isDestroyed()) return false;
      if (complete.cancelled) {
        this.notice = `Season paused after game ${String(complete.lastCursor)}. Accepted games are saved.`;
        return false;
      }
      const report = await this.service.finalizeSeason();
      if (this.isDestroyed()) return false;
      this.suppressLeaguePublish = false;
      await this.load();
      if (this.isDestroyed()) return false;
      if (report === null) return false;
      this.report = report;
      return true;
    } catch (error) {
      if (!this.isDestroyed()) this.error = errorMessageOf(error);
      return false;
    } finally {
      this.suppressLeaguePublish = false;
      if (!this.isDestroyed()) {
        this.busy = false;
        this.cancelling = false;
        this.progress = null;
      }
    }
  }

  async playNextGame(): Promise<boolean> {
    const view = this.draft;
    if (
      this.playback !== null ||
      this.busy ||
      this.isDestroyed() ||
      view === null ||
      view.draft.locked === null
    )
      return false;
    if (view.draft.stage === 'postseason') {
      return this.simulatePostseasonBatch(true);
    }
    if (view.draft.stage !== 'locked') return false;
    if (view.season !== null && view.season.completedAt !== null) {
      this.notice = 'The regular season is complete.';
      return false;
    }
    const start = view.season?.nextGameNumber ?? 1;
    if (start > CAP_RUSH_GAME_COUNT) {
      if (!(await this.ensureLeagueGames())) return false;
      const report = await this.service.finalizeSeason();
      if (this.isDestroyed()) return false;
      await this.load();
      if (report === null) return false;
      this.report = report;
      return true;
    }
    this.busy = true;
    this.cancelling = false;
    this.error = null;
    this.notice = null;
    try {
      const backfill = this.leagueBackfill(view, start);
      const complete = await this.runner.simulate({
        requestId: newRequestId('cap-rush-game'),
        includeTape: true,
        locked: view.draft.locked,
        startGame: start,
        count: 1,
        ...(backfill === null
          ? {}
          : { backfillLeagueFrom: backfill.from, backfillLeagueTo: backfill.to }),
        handlers: {
          onGame: (message) => {
            if (message.playback === undefined)
              throw new Error('The game has no recorded broadcast. Retry the game.');
            return this.acceptUserGame(message);
          },
          onLeagueGames: (message) => this.acceptLeagueGames(message),
          onError: (message) => {
            if (!this.isDestroyed()) this.error = message.message;
          },
        },
      });
      if (this.isDestroyed()) return false;
      if (complete.cancelled) {
        await this.load();
        if (this.isDestroyed()) return false;
        this.notice = 'The game did not finish. Accepted results are saved.';
        return false;
      }
      if (
        !this.hasPendingPlayback() &&
        this.draft?.season !== null &&
        this.draft?.season.completedAt === null
      ) {
        const played = this.draft.season.games.length;
        if (played === CAP_RUSH_GAME_COUNT) {
          if (!(await this.ensureLeagueGames())) return false;
          await this.service.finalizeSeason();
          if (this.isDestroyed()) return false;
          await this.load();
        }
      }
      return !this.isDestroyed();
    } catch (error) {
      if (!this.isDestroyed()) this.error = errorMessageOf(error);
      return false;
    } finally {
      if (!this.isDestroyed()) {
        this.busy = false;
        this.cancelling = false;
      }
    }
  }

  async simSeries(): Promise<boolean> {
    if (this.hasPendingPlayback() || this.busy || this.isDestroyed() || this.draft === null)
      return false;
    if (this.draft.draft.stage !== 'postseason') return false;
    this.busy = true;
    this.cancelling = false;
    this.error = null;
    this.notice = null;
    try {
      if (this.draft.postseason === null) return false;
      const userTeamId = this.draft.draft.locked?.human.teamId;
      if (userTeamId === undefined) return false;
      const round = this.currentUserRound();
      if (round === null) return false;
      for (let iteration = 0; iteration < 16; iteration += 1) {
        if (this.isDestroyed()) return false;
        const step = this.service.postseasonStep();
        if (step.kind === 'standings') {
          await this.completeStandings();
          return false;
        }
        if (step.kind === 'finalize') {
          this.report = await this.service.finalizePostseason();
          await this.load();
          return !this.isDestroyed();
        }
        if (step.kind === 'complete') {
          await this.load();
          return false;
        }
        if (!step.games.some((game) => game.userSide !== null)) {
          this.notice = 'Your series is complete.';
          await this.load();
          return false;
        }
        await this.simulatePlayoffBatch(step.games, { stopWhenUserSeriesComplete: true });
        if (this.isDestroyed()) return false;
        const after = this.currentUserRound();
        if (after === null || after !== round) {
          await this.load();
          return true;
        }
      }
      this.notice = 'The series paused. Reopen the run to resume.';
      return false;
    } catch (error) {
      if (!this.isDestroyed()) this.error = errorMessageOf(error);
      return false;
    } finally {
      if (!this.isDestroyed()) {
        this.busy = false;
        this.cancelling = false;
        this.progress = null;
      }
    }
  }

  async advancePostseason(): Promise<boolean> {
    if (this.hasPendingPlayback() || this.busy || this.isDestroyed() || this.draft === null)
      return false;
    if (this.draft.draft.stage === 'locked') {
      if (this.draft.season === null || this.draft.season.games.length !== CAP_RUSH_GAME_COUNT) {
        return false;
      }
      this.busy = true;
      try {
        if (!(await this.ensureLeagueGames())) return false;
        const report = await this.service.finalizeSeason();
        if (this.isDestroyed()) return false;
        if (report !== null) {
          this.report = report;
          return true;
        }
        await this.load();
      } catch (error) {
        if (!this.isDestroyed()) this.error = errorMessageOf(error);
        return false;
      } finally {
        if (!this.isDestroyed()) this.busy = false;
      }
      return !this.isDestroyed();
    }
    return this.simulatePostseasonBatch();
  }

  private async simulatePostseasonBatch(broadcast = false): Promise<boolean> {
    if (this.hasPendingPlayback() || this.busy || this.isDestroyed() || this.draft === null)
      return false;
    this.busy = true;
    this.cancelling = false;
    this.error = null;
    this.notice = null;
    try {
      for (let iteration = 0; iteration < 200; iteration += 1) {
        if (this.isDestroyed()) return false;
        const step = this.service.postseasonStep();
        if (step.kind === 'standings') {
          await this.completeStandings();
          return false;
        }
        if (step.kind === 'finalize') {
          this.report = await this.service.finalizePostseason();
          if (this.isDestroyed()) return false;
          await this.load();
          return !this.isDestroyed();
        }
        if (step.kind === 'complete') {
          if (this.report !== null) return true;
          await this.load();
          return false;
        }
        if (step.games.length === 0) {
          this.notice = 'The bracket is waiting on an accepted result. Reopen the run to resume.';
          return false;
        }
        const userPlan = broadcast ? step.games.find((game) => game.userSide !== null) : undefined;
        const userGames = await this.simulatePlayoffBatch(
          userPlan === undefined ? step.games : [userPlan],
          { broadcast: userPlan !== undefined },
        );
        if (this.playback !== null) return false;
        if (this.isDestroyed() || userGames === null) return false;
        const outcome = this.draft.postseason?.userOutcome.status ?? 'pending';
        if (userGames > 0 && outcome !== 'eliminated' && outcome !== 'not-qualified') {
          return false;
        }
        const next = this.service.postseasonStep();
        if (next.kind === 'games' && next.games.some((game) => game.userSide !== null)) {
          return false;
        }
      }
      this.notice = 'The postseason paused before completion. Reopen the run to resume.';
      return false;
    } catch (error) {
      if (!this.isDestroyed()) this.error = errorMessageOf(error);
      return false;
    } finally {
      if (!this.isDestroyed()) {
        this.busy = false;
        this.cancelling = false;
        this.progress = null;
      }
    }
  }

  private currentUserRound(): number | null {
    const postseason = this.draft?.postseason;
    const userTeamId = this.draft?.draft.locked?.human.teamId;
    if (postseason === null || postseason === undefined || userTeamId === undefined) return null;
    if (postseason.series.length === 0) return null;
    const round = Math.max(...postseason.series.map((series) => series.round));
    const series = postseason.series.find(
      (entry) =>
        entry.round === round &&
        (entry.highTeamId === userTeamId || entry.lowTeamId === userTeamId),
    );
    if (series === undefined) return null;
    const wins = series.games.filter((game) => game.winnerTeamId === userTeamId).length;
    const losses = series.games.filter((game) => game.winnerTeamId !== userTeamId).length;
    if (wins >= 4 || losses >= 4) return null;
    return round;
  }

  private async completeStandings(): Promise<boolean> {
    const view = this.draft;
    if (view === null || view.draft.locked === null) {
      throw new Error('there is no locked cap rush run');
    }
    if (!(await this.ensureLeagueGames())) return false;
    const locked = view.draft.locked;
    if (locked.leagueSchedule === undefined)
      throw new Error('This legacy season is no longer supported.');
    {
      const leagueById = new Map(this.leagueGames.map((game) => [game.gameId, game]));
      const results: CapRushStandingsGame[] = this.leagueGames.map((game) => ({
        gameId: game.gameId,
        homeTeamId: game.homeTeamId,
        awayTeamId: game.awayTeamId,
        homePoints: game.homePoints,
        awayPoints: game.awayPoints,
      }));
      for (const game of this.games) {
        const entry = capRushUserLeagueGameOf(locked, game.gameNumber);
        if (leagueById.has(entry.gameId)) continue;
        const humanHome = entry.homeTeamId === locked.human.teamId;
        const humanPoints = game.summary.humanPoints;
        const opponentPoints = game.summary.opponentPoints;
        results.push({
          gameId: entry.gameId,
          homeTeamId: entry.homeTeamId,
          awayTeamId: entry.awayTeamId,
          homePoints: humanHome ? humanPoints : opponentPoints,
          awayPoints: humanHome ? opponentPoints : humanPoints,
        });
      }
      const standings = buildCapRushConferenceStandings({
        teams: capRushLeagueFieldOfLocked(locked),
        games: results,
      });
      await this.service.acceptConferenceStandings(standings);
      if (this.isDestroyed()) return false;
      await this.load();
      return true;
    }
  }

  private async acceptUserGame(message: CapRushWorkerGameMessage): Promise<void> {
    const playback =
      message.playback === undefined
        ? undefined
        : {
            input: soloToBattleInput(message.playback.input),
            tape: soloToBattleTape(message.playback.tape, message.result.humanSide),
            facts: message.playback.facts,
            cursor: 0,
          };
    const stored: CapRushStoredGame = {
      gameNumber: message.cursor,
      summary: message.summary,
      audit: message.audit,
      result: message.result,
      ...(playback === undefined ? {} : { playback }),
    };
    await this.service.acceptGame({
      cursor: message.cursor,
      inputDigest: message.inputDigest,
      resultDigest: message.resultDigest,
      isolations: message.isolations,
      strikes: message.strikes,
      summary: message.summary,
      stored,
      ...(message.leagueGames === undefined ? {} : { leagueGames: message.leagueGames }),
    });
    if (this.isDestroyed()) return;
    this.draft = this.service.getSnapshot().draft;
    this.upsertGame(stored);
    if (message.leagueGames !== undefined) this.addAiLeagueGames(message.leagueGames);
    this.publishLeagueGames();
    if (playback !== undefined) {
      this.playback = { game: message.cursor, result: message.result, evidence: playback };
    }
  }

  private async acceptLeagueGames(message: CapRushWorkerLeagueGamesMessage): Promise<void> {
    const locked = this.draft?.draft.locked;
    const accepted = this.draft?.season?.leagueGamesAccepted ?? 0;
    if (locked !== null && locked !== undefined && locked.leagueSchedule !== undefined) {
      const next = capRushNextLeagueSlot(locked, accepted);
      if (next === null || message.slot < next) return;
    }
    if (message.leagueGames.every((game) => this.aiLeagueGameIds.has(game.gameId))) {
      return;
    }
    await this.service.acceptLeagueGames(message.slot, message.leagueGames);
    if (this.isDestroyed()) return;
    this.addAiLeagueGames(message.leagueGames);
    this.draft = this.service.getSnapshot().draft;
    this.publishLeagueGames();
  }

  private addAiLeagueGames(games: readonly CapRushLeagueGame[]): void {
    const added: CapRushLeagueGame[] = [];
    for (const game of games) {
      if (this.aiLeagueGameIds.has(game.gameId)) continue;
      this.aiLeagueGameIds.add(game.gameId);
      added.push(game);
    }
    if (added.length > 0) this.aiLeagueGames = [...this.aiLeagueGames, ...added];
  }

  private upsertGame(game: CapRushStoredGame): void {
    const index = this.games.findIndex((entry) => entry.gameNumber === game.gameNumber);
    if (index < 0) {
      this.games = [...this.games, game];
    } else {
      const games = [...this.games];
      games[index] = game;
      this.games = games;
    }
    const locked = this.draft?.draft.locked;
    if (locked === null || locked === undefined || locked.leagueSchedule === undefined) return;
    const leagueGame = this.userLeagueResultOf(locked, game);
    this.userLeagueGames.set(leagueGame.gameId, leagueGame);
  }

  private publishLeagueGames(): void {
    if (this.suppressLeaguePublish) return;
    this.leagueGames = [...this.aiLeagueGames, ...this.userLeagueGames.values()];
  }

  private leagueBackfill(
    view: CapRushDraftView,
    startGame: number,
  ): { from: number; to: number } | null {
    const locked = view.draft.locked;
    if (locked === null || locked.leagueSchedule === undefined) return null;
    const next = capRushNextLeagueSlot(locked, view.season?.leagueGamesAccepted ?? 0);
    if (next === null || next >= startGame) return null;
    return { from: next, to: startGame - 1 };
  }

  private async ensureLeagueGames(): Promise<boolean> {
    const view = this.draft;
    if (view === null || view.draft.locked === null) return true;
    const locked = view.draft.locked;
    if (locked.leagueSchedule === undefined) return true;
    const played = view.season?.games.length ?? 0;
    const next = capRushNextLeagueSlot(locked, view.season?.leagueGamesAccepted ?? 0);
    if (next === null) return true;
    if (next > played) {
      this.error = 'The background league results are incomplete.';
      return false;
    }
    const count = played - next + 1;
    if (count <= 0) return true;
    const wasBusy = this.busy;
    if (!wasBusy) this.busy = true;
    try {
      const complete = await this.runner.simulate({
        requestId: newRequestId('cap-rush-league-backfill'),
        locked,
        startGame: next,
        count,
        leagueOnly: true,
        handlers: {
          onGame: () => {},
          onLeagueGames: (message) => this.acceptLeagueGames(message),
        },
      });
      if (this.isDestroyed()) return false;
      await this.load();
      return !complete.cancelled;
    } catch (error) {
      if (!this.isDestroyed()) this.error = errorMessageOf(error);
      return false;
    } finally {
      if (!wasBusy && !this.isDestroyed()) this.busy = false;
    }
  }

  private userLeagueResultsOf(view: CapRushDraftView | null): CapRushLeagueResult[] {
    const locked = view?.draft.locked;
    if (locked === null || locked === undefined || locked.leagueSchedule === undefined) return [];
    return this.games.map((game) => this.userLeagueResultOf(locked, game));
  }

  private userLeagueResultOf(
    locked: NonNullable<CapRushDraftView['draft']['locked']>,
    game: CapRushStoredGame,
  ): CapRushLeagueResult {
    const entry = capRushUserLeagueGameOf(locked, game.gameNumber);
    const humanHome = entry.homeTeamId === locked.human.teamId;
    const homePoints = humanHome ? game.summary.humanPoints : game.summary.opponentPoints;
    const awayPoints = humanHome ? game.summary.opponentPoints : game.summary.humanPoints;
    return {
      gameId: entry.gameId,
      slot: entry.slot,
      homeTeamId: entry.homeTeamId,
      awayTeamId: entry.awayTeamId,
      homePoints,
      awayPoints,
      winnerTeamId: homePoints > awayPoints ? entry.homeTeamId : entry.awayTeamId,
      inputDigest: game.summary.inputDigest,
      resultDigest: game.summary.resultDigest,
    };
  }

  private async simulatePlayoffBatch(
    games: readonly CapRushPlayoffGamePlan[],
    options: { stopWhenUserSeriesComplete?: boolean; broadcast?: boolean } = {},
  ): Promise<number | null> {
    const view = this.draft;
    if (view === null || view.draft.locked === null) {
      throw new Error('there is no locked cap rush run');
    }
    let userGames = 0;
    const complete = await this.runner.simulatePlayoffs({
      requestId: newRequestId('cap-rush-playoffs'),
      includeTape: options.broadcast === true,
      locked: view.draft.locked,
      games,
      handlers: {
        onGame: async (message) => {
          if (
            options.broadcast === true &&
            (message.playback === undefined || message.game.result === null)
          ) {
            throw new Error('The playoff game has no recorded broadcast. Retry the game.');
          }
          const stored =
            message.playback === undefined
              ? message.game
              : {
                  ...message.game,
                  playback: { ...message.playback, cursor: 0 },
                };
          await this.service.acceptPlayoffGame({ summary: stored.summary, stored });
          if (stored.playback !== undefined && stored.result !== null) {
            this.playback = {
              game: stored.gameId,
              evidence: stored.playback,
              result: stored.result,
            };
            return;
          }
          if (this.isDestroyed()) return;
          if (message.game.summary.userSide !== null) userGames += 1;
          this.playoffGames = [
            ...this.playoffGames.filter((entry) => entry.gameId !== message.game.gameId),
            message.game,
          ];
          this.draft = this.service.getSnapshot().draft;
        },
        onError: (message) => {
          if (!this.isDestroyed()) this.error = message.message;
        },
      },
    });
    if (this.isDestroyed()) return null;
    if (complete.cancelled) {
      this.notice = 'The postseason paused. Accepted games are saved.';
      return null;
    }
    this.draft = this.service.getSnapshot().draft;
    if (options.stopWhenUserSeriesComplete === true && this.currentUserRound() === null) {
      return userGames;
    }
    return userGames;
  }

  async finalizeSeason(): Promise<boolean> {
    if (this.hasPendingPlayback() || this.draft === null || this.isDestroyed()) return false;
    if (!(await this.ensureLeagueGames())) return false;
    try {
      const report = await this.service.finalizeSeason();
      if (this.isDestroyed()) return false;
      await this.load();
      if (report === null) return false;
      this.report = report;
      return true;
    } catch (error) {
      if (!this.isDestroyed()) this.error = errorMessageOf(error);
      return false;
    }
  }

  regularSeasonBoxOf(gameNumber: number): CapRushSelectedBox | null {
    const stored = this.games.find((game) => game.gameNumber === gameNumber);
    if (stored === undefined) return null;
    return {
      label: `Regular season · Game ${String(gameNumber)}`,
      box: capRushBoxOf(stored.result.home, stored.result.away, stored.result.overtimePeriods),
    };
  }

  async readLeagueBox(
    runId: string,
    game: CapRushLeagueResult,
  ): Promise<CapRushSelectedBox | null> {
    const userTeamId = this.draft?.draft.locked?.human.teamId ?? null;
    // In-memory games belong to the active draft, so only reuse them for that run.
    if (
      this.draft?.draft.runId === runId &&
      userTeamId !== null &&
      (game.homeTeamId === userTeamId || game.awayTeamId === userTeamId)
    ) {
      const regular = this.regularSeasonBoxOf(game.slot);
      if (regular !== null) return regular;
    }
    const storedLeague = await this.service.readLeagueGame(runId, game.gameId);
    return storedLeague === null
      ? null
      : { label: `League game · Slot ${String(game.slot)}`, box: storedLeague.box };
  }

  /**
   * Advances the broadcast cursor in memory immediately so playback cadence is
   * never bounded by storage latency, then persists at a coarse cadence.
   */
  seekPlayback(cursor: number): void {
    const playback = this.playback;
    if (playback === null || this.isDestroyed()) return;
    const total = playback.evidence.tape.events.length + playback.evidence.tape.scoring.length;
    const next = Math.min(cursor, total);
    if (next <= playback.evidence.cursor) return;
    this.playback = { ...playback, evidence: { ...playback.evidence, cursor: next } };
    this.schedulePlaybackPersist();
  }

  private schedulePlaybackPersist(): void {
    if (this.isDestroyed() || this.playbackPersistTimer !== null) return;
    const delay = Math.max(
      0,
      PLAYBACK_PERSIST_INTERVAL_MS - (Date.now() - this.playbackPersistedAtMs),
    );
    this.playbackPersistTimer = setTimeout(() => {
      this.playbackPersistTimer = null;
      this.playbackPersistPromise = this.persistPlaybackCursor();
    }, delay);
  }

  private async persistPlaybackCursor(): Promise<void> {
    const playback = this.playback;
    if (playback === null || this.isDestroyed()) return;
    const cursor = playback.evidence.cursor;
    this.playbackSaving = true;
    this.playbackPersistedAtMs = Date.now();
    try {
      await this.service.updatePlayback(playback.game, cursor, false);
    } catch (error) {
      if (!this.isDestroyed()) this.error = errorMessageOf(error);
    } finally {
      this.playbackPersistPromise = null;
      if (!this.isDestroyed()) this.playbackSaving = false;
    }
  }

  async finishPlayback(): Promise<void> {
    if (this.playbackPersistTimer !== null) {
      clearTimeout(this.playbackPersistTimer);
      this.playbackPersistTimer = null;
    }
    if (this.playbackPersistPromise !== null) await this.playbackPersistPromise;
    const playback = this.playback;
    if (playback === null || this.playbackSaving || this.busy || this.isDestroyed()) return;
    const total = playback.evidence.tape.events.length + playback.evidence.tape.scoring.length;
    if (playback.evidence.cursor !== total) return;
    this.playbackSaving = true;
    this.error = null;
    try {
      await this.service.updatePlayback(playback.game, total, true);
      if (this.isDestroyed()) return;
      this.playback = null;
      if (
        this.draft?.draft.stage === 'locked' &&
        this.draft.season?.games.length === CAP_RUSH_GAME_COUNT
      ) {
        if (!(await this.ensureLeagueGames())) return;
        await this.service.finalizeSeason();
        if (this.isDestroyed()) return;
        await this.load();
      }
      const outcome = this.draft?.postseason?.userOutcome.status;
      if (!this.isDestroyed() && (outcome === 'eliminated' || outcome === 'not-qualified')) {
        await this.simulatePostseasonBatch();
      }
    } catch (error) {
      if (!this.isDestroyed()) this.error = errorMessageOf(error);
    } finally {
      if (!this.isDestroyed()) this.playbackSaving = false;
    }
  }

  cancel(): void {
    if (!this.busy) return;
    this.cancelling = true;
    this.runner.cancel();
  }

  destroy(): void {
    this.destroyed = true;
    if (this.playbackPersistTimer !== null) {
      clearTimeout(this.playbackPersistTimer);
      this.playbackPersistTimer = null;
    }
    this.runner.destroy();
  }
}

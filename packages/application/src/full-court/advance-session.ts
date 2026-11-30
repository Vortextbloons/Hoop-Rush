import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  capRushPlayoffSeriesId,
  capRushSeriesWinner,
  capRushSeriesWins,
  type FullCourtPlayoffCheckpoint,
  type FullCourtSeasonCheckpoint,
  type FullCourtSeasonScore,
} from '@hoop-rush/data-contracts';
import {
  fullCourtPlayoffAdaptationForTeam,
  type FullCourtPerkEffects,
  type FullCourtPlayoffLock,
  type FullCourtSeasonLock,
  type FullCourtSeasonSlotOptions,
} from '@hoop-rush/engine';
import type { FullCourtPlayoffAdvanceResult } from './playoffs.ts';
import {
  fullCourtFixtureOpponent,
  fullCourtNextReviewSlot,
  fullCourtPlayoffAdjustmentChanged,
  fullCourtRegularSeasonInjuryStop,
  fullCourtSlotOptions,
  fullCourtUserSeries,
  type FullCourtAdvanceOptions,
  type FullCourtAdvancePlayoffState,
  type FullCourtAdvanceSeasonState,
  type FullCourtPinnedGamePlan,
  type FullCourtPlayedGame,
  type FullCourtSimulationStop,
} from './progression.ts';
import type { FullCourtSeasonAdvanceResult } from './season.ts';

export interface FullCourtAdvanceSeasonCommandInput {
  readonly lock: FullCourtSeasonLock;
  readonly expectedThroughSlot: number;
  readonly previouslyCommitted?: FullCourtSeasonCheckpoint;
  readonly overlapAiGames?: boolean;
  readonly options?: FullCourtSeasonSlotOptions;
}

export interface FullCourtAdvancePlayoffCommandInput {
  readonly lock: FullCourtPlayoffLock;
  readonly expectedGames: number;
  readonly options?: FullCourtSeasonSlotOptions;
}

export type FullCourtPlayoffProgressionResult = FullCourtPlayoffAdvanceResult;

export interface FullCourtSeasonCommit {
  readonly checkpoint: FullCourtSeasonCheckpoint;
  readonly scores: readonly FullCourtSeasonScore[];
}

export interface FullCourtGamePlanClear {
  readonly runId: string;
  readonly gameId: string | null;
  readonly pinned: FullCourtPinnedGamePlan;
}

/**
 * Narrow host port for the browser controller. It receives committed states
 * and publishes them, but the advancement, accounting, and stop policy stays
 * here.
 */
export interface FullCourtAdvanceObserver {
  readonly isActive: () => boolean;
  readonly stopRequested: () => boolean;
  readonly progress: (completed: number, total: number, score?: FullCourtSeasonScore) => void;
  readonly seasonCommitted: (commit: FullCourtSeasonCommit) => void;
  readonly playoffsCommitted: (state: FullCourtAdvancePlayoffState) => void;
  readonly publishedGame: (game: FullCourtPlayedGame | null) => void;
  readonly clearGamePlan: (input: FullCourtGamePlanClear) => Promise<void>;
  readonly archiveRun: (
    lock: FullCourtPlayoffLock,
    checkpoint: FullCourtPlayoffCheckpoint,
  ) => Promise<void>;
}

export interface FullCourtAdvanceSessionDependencies {
  readonly advanceSeasonSlot: (
    input: FullCourtAdvanceSeasonCommandInput,
  ) => Promise<FullCourtSeasonAdvanceResult>;
  readonly advancePlayoffGame: (
    input: FullCourtAdvancePlayoffCommandInput,
  ) => Promise<FullCourtPlayoffProgressionResult>;
  readonly observer: FullCourtAdvanceObserver;
}

export interface FullCourtAdvanceRequest {
  readonly count: number;
  readonly acceptForfeit: boolean;
  readonly record: boolean;
  readonly options: FullCourtAdvanceOptions;
  readonly season: FullCourtAdvanceSeasonState;
  readonly playoffs: FullCourtAdvancePlayoffState | null;
  readonly pinned: FullCourtPinnedGamePlan;
  /** Purchased run perks projected onto each user game in this batch. */
  readonly perkEffects?: FullCourtPerkEffects;
}

export type FullCourtAdvanceOutcome =
  | { readonly kind: 'finished'; readonly stop: FullCourtSimulationStop | null }
  | { readonly kind: 'decision'; readonly reason: 'rest-conflict' | 'confirm-forfeit' }
  | { readonly kind: 'stale' };

/**
 * Browser-free regular-season and playoff batch coordinator. Existing
 * application commands own per-step persistence; this session owns the batch
 * loop, user/bracket accounting, pinned plan scope, and stop policy.
 */
export class FullCourtAdvanceSession {
  readonly #dependencies: FullCourtAdvanceSessionDependencies;
  /**
   * The next-round series whose opponent change was already surfaced. It lets
   * the next sim play that series instead of stopping on the same boundary.
   */
  #controlReturnedForSeriesId: string | null = null;

  constructor(dependencies: FullCourtAdvanceSessionDependencies) {
    this.#dependencies = dependencies;
  }

  reset(): void {
    this.#controlReturnedForSeriesId = null;
  }

  advance(request: FullCourtAdvanceRequest): Promise<FullCourtAdvanceOutcome> {
    return request.playoffs === null
      ? this.#advanceRegularSeason(request)
      : this.#advancePlayoffs(request);
  }

  async #advanceRegularSeason(request: FullCourtAdvanceRequest): Promise<FullCourtAdvanceOutcome> {
    const { observer } = this.#dependencies;
    const { lock, coaching } = request.season;
    const userTeamId = lock.season.userTeamId;
    let checkpoint = request.season.checkpoint;
    let acceptNextForfeit = request.acceptForfeit;
    let played = 0;
    const total = Math.min(
      request.count,
      Math.max(0, NBA_REGULAR_SEASON_GAMES_PER_TEAM - checkpoint.completedThroughSlot),
    );
    if (total > 0) observer.progress(0, total);

    let pendingScores: FullCourtSeasonScore[] = [];
    let latestGame: FullCourtPlayedGame | null = null;
    const publish = () => {
      if (pendingScores.length === 0 || !observer.isActive()) return;
      const scores = pendingScores;
      pendingScores = [];
      observer.publishedGame(latestGame);
      observer.seasonCommitted({ checkpoint, scores });
    };
    try {
      while (observer.isActive()) {
        if (observer.stopRequested()) {
          return {
            kind: 'finished',
            stop: { kind: 'stopped', userGames: played, bracketGames: 0 },
          };
        }
        const completedBefore = checkpoint.completedThroughSlot;
        if (completedBefore >= NBA_REGULAR_SEASON_GAMES_PER_TEAM || played >= request.count) break;
        const slot = completedBefore + 1;
        const userFixture = lock.season.games.find(
          (game) =>
            game.slot === slot &&
            (game.homeTeamId === userTeamId || game.awayTeamId === userTeamId),
        );
        const userGameId = userFixture?.gameId ?? null;
        const outcome = await this.#dependencies.advanceSeasonSlot({
          lock,
          expectedThroughSlot: completedBefore,
          ...(request.count > 1 ? { overlapAiGames: true } : {}),
          ...(played > 0 ? { previouslyCommitted: checkpoint } : {}),
          options: fullCourtSlotOptions({
            coaching,
            pinned: request.pinned,
            userGameId,
            acceptForfeit: acceptNextForfeit,
            record: request.record && request.count === 1,
            ...(request.perkEffects === undefined ? {} : { perkEffects: request.perkEffects }),
          }),
        });
        if (!observer.isActive()) return { kind: 'finished', stop: null };
        if (outcome.kind === 'decision') {
          return { kind: 'decision', reason: outcome.reason };
        }
        if (outcome.kind === 'stale') return { kind: 'stale' };
        if (outcome.kind === 'season-complete') return { kind: 'finished', stop: null };

        acceptNextForfeit = false;
        played += 1;
        observer.progress(
          played,
          Math.max(total, played),
          outcome.scores.find((score) => score.gameId === userGameId),
        );
        checkpoint = outcome.checkpoint;
        latestGame = outcome.userGame.kind === 'played' ? outcome.userGame : null;
        pendingScores.push(...outcome.scores);
        if (played % 4 === 0 || total === 1) publish();
        await observer.clearGamePlan({
          runId: lock.season.runId,
          gameId: userGameId,
          pinned: request.pinned,
        });

        const completed = outcome.checkpoint.completedThroughSlot;
        if (completed >= NBA_REGULAR_SEASON_GAMES_PER_TEAM) {
          if (request.options.stopAtReview === true) {
            return { kind: 'finished', stop: { kind: 'review', slot: completed } };
          }
          break;
        }
        if (request.options.stopAtInjury === true) {
          const injury = fullCourtRegularSeasonInjuryStop(outcome, lock);
          if (injury !== null) return { kind: 'finished', stop: injury };
        }
        if (
          request.options.stopAtReview === true &&
          fullCourtNextReviewSlot(completedBefore) === completed
        ) {
          return { kind: 'finished', stop: { kind: 'review', slot: completed } };
        }
      }
      return {
        kind: 'finished',
        stop:
          request.count > 1 && played > 0
            ? { kind: 'game-limit', userGames: played, bracketGames: 0 }
            : null,
      };
    } finally {
      publish();
    }
  }

  async #advancePlayoffs(request: FullCourtAdvanceRequest): Promise<FullCourtAdvanceOutcome> {
    const { observer } = this.#dependencies;
    const playoffs = request.playoffs;
    if (playoffs === null) return { kind: 'finished', stop: null };
    const { lock, coaching } = request.season;
    const userTeamId = lock.season.userTeamId;
    let current = playoffs;
    let acceptNextForfeit = request.acceptForfeit;
    let userGames = 0;
    let bracketGames = 0;
    const total = Math.max(1, request.count);
    observer.progress(0, total);

    while (observer.isActive()) {
      if (observer.stopRequested()) {
        return {
          kind: 'finished',
          stop: { kind: 'stopped', userGames, bracketGames },
        };
      }
      const view = current.view;
      if (view.nextGame === null) {
        await observer.archiveRun(current.lock, current.checkpoint);
        return {
          kind: 'finished',
          stop: {
            kind: 'playoffs-complete',
            championTeamId: view.championTeamId ?? '',
            userTeamId,
          },
        };
      }
      const userAlive = view.userOutcome.status === 'pending';
      if (userAlive ? userGames >= request.count : bracketGames >= request.count) {
        return {
          kind: 'finished',
          stop: request.count > 1 ? { kind: 'game-limit', userGames, bracketGames } : null,
        };
      }
      const fixture = view.nextGame;
      const nextIsUser = fixture.userSide !== null;
      const nextUserGame = view.nextUserGame;
      const nextOpponentTeamId =
        nextUserGame === null ? null : fullCourtFixtureOpponent(nextUserGame);
      if (
        userAlive &&
        nextIsUser &&
        !request.record &&
        nextUserGame !== null &&
        nextOpponentTeamId !== null
      ) {
        const lastDecided = view.series
          .filter(
            (series) =>
              (series.highTeamId === userTeamId || series.lowTeamId === userTeamId) &&
              capRushSeriesWinner(series) !== null,
          )
          .at(-1);
        const nextSeriesId = capRushPlayoffSeriesId(nextUserGame.round, nextUserGame.seriesSlot);
        if (
          nextUserGame.gameOrdinal === 1 &&
          lastDecided !== undefined &&
          lastDecided.seriesId !== nextSeriesId &&
          this.#controlReturnedForSeriesId !== nextSeriesId
        ) {
          this.#controlReturnedForSeriesId = nextSeriesId;
          return {
            kind: 'finished',
            stop: {
              kind: 'opponent-change',
              round: nextUserGame.round,
              opponentTeamId: nextOpponentTeamId,
              gameOrdinal: nextUserGame.gameOrdinal,
            },
          };
        }
      }
      const userGameId = nextIsUser ? fixture.gameId : null;
      const outcome = await this.#dependencies.advancePlayoffGame({
        lock: current.lock,
        expectedGames: current.checkpoint.games.length,
        options: fullCourtSlotOptions({
          coaching,
          pinned: request.pinned,
          userGameId,
          acceptForfeit: acceptNextForfeit && nextIsUser,
          record: request.record && request.count === 1 && nextIsUser,
          ...(request.perkEffects === undefined ? {} : { perkEffects: request.perkEffects }),
        }),
      });
      if (!observer.isActive()) return { kind: 'finished', stop: null };
      if (outcome.kind === 'decision') {
        return { kind: 'decision', reason: outcome.reason };
      }
      if (outcome.kind === 'stale') return { kind: 'stale' };
      if (outcome.kind === 'playoffs-complete') {
        return {
          kind: 'finished',
          stop: {
            kind: 'playoffs-complete',
            championTeamId: view.championTeamId ?? '',
            userTeamId,
          },
        };
      }

      bracketGames += 1;
      if (!userAlive) {
        observer.progress(bracketGames, Math.max(total, bracketGames));
      }
      current = {
        lock: current.lock,
        checkpoint: outcome.checkpoint,
        view: outcome.view,
      };
      observer.playoffsCommitted(current);
      if (nextIsUser) {
        userGames += 1;
        observer.progress(userGames, Math.max(total, userGames));
        acceptNextForfeit = false;
        this.#controlReturnedForSeriesId = null;
        observer.publishedGame(outcome.game.kind === 'played' ? outcome.game : null);
        await observer.clearGamePlan({
          runId: lock.season.runId,
          gameId: userGameId,
          pinned: request.pinned,
        });
      }
      const nextView = current.view;
      if (nextView.nextGame === null) {
        await observer.archiveRun(current.lock, current.checkpoint);
        return {
          kind: 'finished',
          stop: {
            kind: 'playoffs-complete',
            championTeamId: nextView.championTeamId ?? '',
            userTeamId,
          },
        };
      }
      if (!nextIsUser) continue;

      const series = fullCourtUserSeries(nextView.series, userTeamId);
      if (
        series !== null &&
        series.games.at(-1)?.gameId === fixture.gameId &&
        capRushSeriesWinner(series) !== null
      ) {
        const opponentTeamId =
          series.highTeamId === userTeamId ? series.lowTeamId : series.highTeamId;
        return {
          kind: 'finished',
          stop: {
            kind: 'series-complete',
            round: series.round,
            opponentTeamId,
            won: capRushSeriesWinner(series) === userTeamId,
            userWins: capRushSeriesWins(series, userTeamId),
            opponentWins: capRushSeriesWins(series, opponentTeamId),
          },
        };
      }

      const followingUserGame = nextView.nextUserGame;
      const followingOpponentId =
        followingUserGame === null ? null : fullCourtFixtureOpponent(followingUserGame);
      const adaptation =
        series === null || followingOpponentId === null
          ? null
          : (fullCourtPlayoffAdaptationForTeam({
              seriesGames: series.games,
              adaptingTeamId: followingOpponentId,
              opponentTeamId: userTeamId,
              userTeamId,
            }) ?? null);
      const opponentSide = fixture.userSide === 'home' ? 'away' : 'home';
      const applied = outcome.checkpoint.games.at(-1)?.adaptations?.[opponentSide];
      if (
        request.options.ignoreOpponentAdjustment !== true &&
        adaptation !== null &&
        followingUserGame !== null &&
        followingOpponentId !== null &&
        fullCourtPlayoffAdjustmentChanged(applied, adaptation)
      ) {
        return {
          kind: 'finished',
          stop: {
            kind: 'opponent-adjustment',
            round: followingUserGame.round,
            opponentTeamId: followingOpponentId,
            gameOrdinal: followingUserGame.gameOrdinal,
            adaptation,
          },
        };
      }

      if (userGames >= request.count && request.count > 1) {
        return {
          kind: 'finished',
          stop: { kind: 'game-limit', userGames, bracketGames },
        };
      }
    }
    return {
      kind: 'finished',
      stop: { kind: 'stopped', userGames, bracketGames },
    };
  }
}

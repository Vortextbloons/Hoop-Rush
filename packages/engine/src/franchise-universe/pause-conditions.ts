import type { UniverseState } from '@hoop-rush/data-contracts';
import { ROLE_PROMISE_TEMPLATES } from '../offseason/motivation.ts';
import { computeUniverseStandings, playoffTeamsPerConferenceFor } from './projections.ts';

/**
 * Simulation pause conditions, engine-owned (the review's consolidation
 * fix): one evaluator judges before/after snapshots, used inside the
 * regular-season loop (so quick sim keeps ten-game chunks) and by the
 * web controller to label a stopped batch. Incoming-offer pauses are
 * deliberately NOT here — the automation setting `pauseOnLiveOffer` is
 * the single owner for those, in both the engine loop and the client.
 */

export const UNIVERSE_PAUSE_CONDITION_IDS = [
  'major-injury',
  'trade-demand',
  'deadline-approaching',
  'player-returns',
  'promise-at-risk',
  'losing-streak',
  'clinch-elimination',
  'watched-available',
  'rival-trade',
  'milestone',
] as const;
export type UniversePauseConditionId = (typeof UNIVERSE_PAUSE_CONDITION_IDS)[number];

export interface UniversePausePolicy {
  readonly conditions: Partial<Record<UniversePauseConditionId, boolean>>;
  readonly watchedPlayerIds?: readonly string[];
}

export interface UniversePauseHit {
  readonly id: UniversePauseConditionId;
  readonly label: string;
  readonly detail: string;
}

export type UniversePlayoffPicture = 'clinched' | 'eliminated' | 'none';

export interface PlayoffPictureRow {
  readonly teamId: string;
  readonly wins: number;
  readonly losses: number;
  readonly gamesPlayed: number;
}

/**
 * Mathematical playoff picture from standings rows (one conference):
 * - clinched: even losing out, at most `cutoff - 1` rivals can finish
 *   ahead of or tied with this team (ties assumed against us).
 * - eliminated: at least `cutoff` rivals are guaranteed ahead even if
 *   this team wins out (strictly more wins than our maximum).
 * Merely occupying a seed is neither — ordinary movement never fires.
 */
export function playoffPictureForRows(
  rows: readonly PlayoffPictureRow[],
  userTeamId: string,
  cutoff: number,
  totalGames: number,
): UniversePlayoffPicture {
  const mine = rows.find((row) => row.teamId === userTeamId);
  if (mine === undefined) return 'none';
  const remainingOf = (row: PlayoffPictureRow): number => Math.max(0, totalGames - row.gamesPlayed);
  const userMinWins = mine.wins;
  const userMaxWins = mine.wins + remainingOf(mine);
  const canFinishAheadOrTied = rows.filter((row) => row.teamId !== userTeamId && row.wins + remainingOf(row) >= userMinWins).length;
  if (canFinishAheadOrTied <= Math.max(0, cutoff - 1)) return 'clinched';
  const guaranteedAhead = rows.filter((row) => row.teamId !== userTeamId && row.wins > userMaxWins).length;
  if (guaranteedAhead >= cutoff) return 'eliminated';
  return 'none';
}

export function playoffPictureOf(state: UniverseState, totalGames = 82): UniversePlayoffPicture {
  const standings = computeUniverseStandings(state);
  const userTeam = state.teams.find((team) => team.teamId === state.userTeamId);
  if (userTeam === undefined) return 'none';
  const rows = (userTeam.conference === 'east' ? standings.east : standings.west).map((row) => ({
    teamId: row.teamId,
    wins: row.wins,
    losses: row.losses,
    gamesPlayed: row.wins + row.losses,
  }));
  return playoffPictureForRows(rows, state.userTeamId, playoffTeamsPerConferenceFor(state.teams), totalGames);
}

export interface UniversePauseSnapshot {
  readonly slots: number;
  readonly userInjuryEventIds: ReadonlySet<string>;
  readonly transactionIds: ReadonlySet<string>;
  readonly userHealthOut: ReadonlyMap<string, number>;
  readonly demandStages: ReadonlyMap<string, string | null>;
  readonly promiseRiskyPlayerIds: ReadonlySet<string> | null;
  readonly picture: UniversePlayoffPicture | null;
  readonly losingStreak: number;
  readonly seasonPoints: ReadonlyMap<string, number> | null;
  readonly openRumorIds: ReadonlySet<string> | null;
}

const MAJOR_INJURY_GAMES = 10;
const PROMISE_PAUSE_SAMPLE_GAMES = 10;
const PROMISE_PAUSE_GAP = 4;
const MILESTONE_POINTS = 500;

function userLosingStreakOf(state: UniverseState): number {
  let streak = 0;
  for (let index = state.season.games.length - 1; index >= 0; index -= 1) {
    const game = state.season.games[index];
    if (game === undefined || game.phase !== 'regular') continue;
    const isHome = game.homeTeamId === state.userTeamId;
    if (!isHome && game.awayTeamId !== state.userTeamId) continue;
    const won = isHome ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    if (!won) streak += 1;
    else break;
  }
  return streak;
}

function promiseRiskyPlayerIdsOf(state: UniverseState): Set<string> {
  const risky = new Set<string>();
  const promises = state.rolePromises ?? {};
  for (const player of state.players) {
    if (player.teamId !== state.userTeamId) continue;
    const promise = promises[player.playerId];
    if (promise === undefined || promise.teamId !== state.userTeamId) continue;
    if (promise.expiresSeasonYear !== undefined && state.seasonYear > promise.expiresSeasonYear) continue;
    const promised = promise.minutes ?? ROLE_PROMISE_TEMPLATES[promise.role].projectedMinutes;
    const row = state.season.playerStats.find((entry) => entry.playerId === player.playerId);
    if (row === undefined || row.gamesPlayed < PROMISE_PAUSE_SAMPLE_GAMES) continue;
    const mpg = row.seconds / 60 / row.gamesPlayed;
    if (mpg < promised - PROMISE_PAUSE_GAP) risky.add(player.playerId);
  }
  return risky;
}

/** Lightweight pre-slot snapshot the per-slot evaluator diffs against. */
export function snapshotUniversePauseState(state: UniverseState, policy: UniversePausePolicy): UniversePauseSnapshot {
  const on = (id: UniversePauseConditionId): boolean => policy.conditions[id] === true;
  const userHealth = state.season.health[state.userTeamId]?.players ?? {};
  const userHealthOut = new Map<string, number>();
  for (const player of state.players) {
    if (player.teamId !== state.userTeamId) continue;
    userHealthOut.set(player.playerId, userHealth[player.playerId]?.injuryGamesRemaining ?? 0);
  }
  return {
    slots: state.season.completedRegularSlots,
    userInjuryEventIds: new Set(state.injuryEvents.filter((event) => event.teamId === state.userTeamId).map((event) => event.eventId)),
    transactionIds: new Set(state.leagueTransactions.map((tx) => tx.transactionId)),
    userHealthOut,
    demandStages: new Map(
      state.players.filter((player) => player.teamId === state.userTeamId).map((player) => [player.playerId, player.demandStage ?? null]),
    ),
    promiseRiskyPlayerIds: on('promise-at-risk') ? promiseRiskyPlayerIdsOf(state) : null,
    picture: on('clinch-elimination') ? playoffPictureOf(state) : null,
    losingStreak: userLosingStreakOf(state),
    seasonPoints: on('milestone')
      ? new Map(state.season.playerStats.filter((row) => row.teamId === state.userTeamId).map((row) => [row.playerId, row.points]))
      : null,
    openRumorIds: on('watched-available') ? new Set(state.tradeRumors.filter((r) => r.status === 'open').map((r) => r.rumorId)) : null,
  };
}

/** First triggered condition for a pre-slot snapshot → current state step. */
export function universePauseHit(
  before: UniversePauseSnapshot,
  after: UniverseState,
  policy: UniversePausePolicy,
): UniversePauseHit | null {
  const on = (id: UniversePauseConditionId): boolean => policy.conditions[id] === true;

  if (on('major-injury')) {
    const hit = after.injuryEvents.find(
      (event) =>
        event.teamId === after.userTeamId &&
        !before.userInjuryEventIds.has(event.eventId) &&
        (event.gamesOut >= MAJOR_INJURY_GAMES || event.seasonEnding === true),
    );
    if (hit !== undefined) {
      return {
        id: 'major-injury',
        label: 'Major injury',
        detail: `${hit.displayName} is out ~${String(hit.gamesOut)} games (${hit.injuryLabel}) — simulation paused.`,
      };
    }
  }

  if (on('trade-demand')) {
    const hit = after.players.find(
      (player) =>
        player.teamId === after.userTeamId &&
        player.demandStage === 'formal-demand' &&
        before.demandStages.get(player.playerId) !== 'formal-demand',
    );
    if (hit !== undefined) {
      return { id: 'trade-demand', label: 'Player demands a trade', detail: `${hit.displayName} has made it public — simulation paused.` };
    }
  }

  if (on('deadline-approaching')) {
    const mark = after.header.tradeDeadlineSlot - 3;
    if (before.slots < mark && after.season.completedRegularSlots >= mark) {
      return {
        id: 'deadline-approaching',
        label: 'Deadline approaching',
        detail: 'Three slots to the trade deadline — simulation paused.',
      };
    }
  }

  if (on('player-returns')) {
    const health = after.season.health[after.userTeamId]?.players ?? {};
    const hit = after.players.find(
      (player) =>
        player.teamId === after.userTeamId &&
        (before.userHealthOut.get(player.playerId) ?? 0) > 0 &&
        (health[player.playerId]?.injuryGamesRemaining ?? 0) === 0,
    );
    if (hit !== undefined) {
      return { id: 'player-returns', label: 'Player returns', detail: `${hit.displayName} is available again — simulation paused.` };
    }
  }

  if (on('promise-at-risk') && before.promiseRiskyPlayerIds !== null) {
    const nowRisky = promiseRiskyPlayerIdsOf(after);
    const hitId = [...nowRisky].find((playerId) => !before.promiseRiskyPlayerIds!.has(playerId));
    if (hitId !== undefined) {
      const player = after.players.find((entry) => entry.playerId === hitId);
      return {
        id: 'promise-at-risk',
        label: 'Role promise at risk',
        detail: `${player?.displayName ?? 'A player'}'s promised minutes are slipping — simulation paused.`,
      };
    }
  }

  if (on('losing-streak')) {
    const now = userLosingStreakOf(after);
    if (before.losingStreak < 5 && now >= 5) {
      return { id: 'losing-streak', label: 'Losing streak', detail: 'Five straight losses — simulation paused.' };
    }
  }

  if (on('clinch-elimination') && before.picture !== null) {
    const now = playoffPictureOf(after);
    if (before.picture !== now && now !== 'none') {
      return now === 'clinched'
        ? {
            id: 'clinch-elimination',
            label: 'Playoff berth clinched',
            detail: 'You have mathematically punched your ticket — simulation paused.',
          }
        : {
            id: 'clinch-elimination',
            label: 'Playoff elimination',
            detail: 'The playoffs are mathematically out of reach — simulation paused.',
          };
    }
  }

  if (on('watched-available') && before.openRumorIds !== null) {
    const watched = new Set(policy.watchedPlayerIds ?? []);
    if (watched.size > 0) {
      const hit = after.tradeRumors.find(
        (rumor) =>
          rumor.status === 'open' && !before.openRumorIds!.has(rumor.rumorId) && rumor.playerId !== null && watched.has(rumor.playerId),
      );
      if (hit !== undefined) {
        return {
          id: 'watched-available',
          label: 'Watched player in rumors',
          detail: `${hit.playerName ?? 'A watched player'} is in fresh trade talk — simulation paused.`,
        };
      }
    }
  }

  if (on('rival-trade')) {
    const hit = after.leagueTransactions.find((tx) => !before.transactionIds.has(tx.transactionId));
    if (hit !== undefined) {
      return { id: 'rival-trade', label: 'Rival trade', detail: `${hit.summary} — simulation paused.` };
    }
  }

  if (on('milestone') && before.seasonPoints !== null) {
    const hit = after.season.playerStats.find((row) => {
      if (row.teamId !== after.userTeamId) return false;
      const was = before.seasonPoints!.get(row.playerId) ?? 0;
      return Math.floor(was / MILESTONE_POINTS) < Math.floor(row.points / MILESTONE_POINTS);
    });
    if (hit !== undefined) {
      const player = after.players.find((entry) => entry.playerId === hit.playerId);
      return {
        id: 'milestone',
        label: 'Milestone',
        detail: `${player?.displayName ?? 'Your player'} crossed ${String(Math.floor(hit.points / MILESTONE_POINTS) * MILESTONE_POINTS)} season points — simulation paused.`,
      };
    }
  }

  return null;
}

/** Convenience wrapper for whole-state diffs (controller labeling, tests). */
export function universePauseHitBetween(before: UniverseState, after: UniverseState, policy: UniversePausePolicy): UniversePauseHit | null {
  if (before.runId !== after.runId || before.seasonYear !== after.seasonYear) return null;
  return universePauseHit(snapshotUniversePauseState(before, policy), after, policy);
}

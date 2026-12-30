import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  NBA_PLAYOFF_TEAM_COUNT,
  NBA_PLAYOFF_SERIES_MAX_GAMES,
  capRushConferenceRoundName,
  franchiseAbbreviation,
  type FullCourtAvailabilityReason,
  type FullCourtSeasonCheckpoint,
  type FullCourtSeasonScore,
  type FullCourtSeasonTeam,
  type FullCourtTeamHealth,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  FULL_COURT_HEAVY_LOAD_BASIS_POINTS,
  fullCourtUserGameView,
  type FullCourtPerkHealth,
  type FullCourtPlayoffSeries,
  type FullCourtSeasonLock,
  type FullCourtStandings,
  type FullCourtStandingsRow,
} from '@hoop-rush/engine';

import {
  fullCourtNextReviewSlot,
  type FullCourtAdvanceOptions,
  type FullCourtPlayoffView,
  type FullCourtSimulationStop,
  type FullCourtUserFixture,
} from '@hoop-rush/application/full-court';
import { projectFullCourtHealth } from './full-court-coaching-presenter.ts';

export {
  FULL_COURT_REVIEW_SLOTS,
  fullCourtNextReviewSlot,
  fullCourtNextUserFixture,
  fullCourtUserSeries,
  type FullCourtAdvanceOptions,
  type FullCourtPlayoffView,
  type FullCourtSimulationStop,
  type FullCourtUserFixture,
} from '@hoop-rush/application/full-court';

/**
 * Parent-owned tab selection. `home` is the matchup-led overview, `team` holds
 * the roster stats and lineup analysis, `awards` holds the award
 * races and All-League teams, `league` holds the schedule and standings, and
 * `playoffs` holds the series and bracket.
 */
export type FullCourtSeasonSection = 'home' | 'team' | 'awards' | 'league' | 'playoffs';

export interface FullCourtResultView {
  readonly won: boolean;
  readonly forfeit: boolean;
  readonly doubleForfeit: boolean;
  readonly userPoints: number | null;
  readonly opponentPoints: number | null;
  readonly scoreLabel: string;
  readonly compactLabel: string;
}

export interface FullCourtScheduleCell {
  readonly slot: number;
  readonly gameId: string;
  /** Display-only day offset from the locked season games. */
  readonly dayOffset: number;
  readonly opponentId: string;
  readonly opponentName: string;
  readonly opponentAbbreviation: string;
  readonly userHome: boolean;
  readonly result: FullCourtResultView | null;
}

export interface FullCourtSeriesGameView extends FullCourtResultView {
  readonly gameId: string;
  readonly gameOrdinal: number;
  readonly userHome: boolean;
}

export type FullCourtHomeActionKind = 'sim' | 'start-playoffs';

/** Optional interruptions for a regular-season or playoff batch. */
export interface FullCourtHomeAction extends FullCourtAdvanceOptions {
  readonly kind: FullCourtHomeActionKind;
  readonly label: string;
  readonly count: number;
}

export interface FullCourtHomeControls {
  readonly primary: FullCourtHomeAction | null;
  readonly secondary: readonly FullCourtHomeAction[];
  readonly status: string;
}

/**
 * Adapts a presented simulation action back into the typed advance options
 * the controller forwards, so batch behavior like a whole-series sim survives.
 */
export function fullCourtHomeActionOptions(action: FullCourtHomeAction): FullCourtAdvanceOptions {
  return {
    stopAtInjury: action.stopAtInjury,
    stopAtReview: action.stopAtReview,
  };
}

type ScoreWithOutcome = Pick<FullCourtSeasonScore, 'homeTeamId' | 'awayTeamId' | 'outcome'>;

/** Indexes the locked field by team id for the season and postseason screens. */
export function fullCourtTeamsById(
  teams: readonly FullCourtSeasonTeam[],
): Map<string, FullCourtSeasonTeam> {
  return new Map(teams.map((team) => [team.teamId, team]));
}

/** Display name for a locked team, falling back to the id when unknown. */
export function fullCourtTeamNameOf(
  teamsById: ReadonlyMap<string, FullCourtSeasonTeam>,
  teamId: string,
): string {
  return teamsById.get(teamId)?.displayName ?? teamId;
}

/** Indexes both conference tables by team id for the season and postseason screens. */
export function fullCourtStandingsByTeam(
  standings: FullCourtStandings,
): Map<string, FullCourtStandingsRow> {
  return new Map([...standings.west, ...standings.east].map((row) => [row.teamId, row]));
}

/**
 * Orients a score for the user team through the engine view. The engine treats
 * a non-home team as away, so participation is rejected here first. Forfeits
 * keep null points for the UI (the engine reports zero), and a double forfeit
 * is a regular-season loss (`won: null` from the engine becomes false).
 */
export function fullCourtResultOf(
  score: ScoreWithOutcome,
  userTeamId: string,
): FullCourtResultView {
  if (score.homeTeamId !== userTeamId && score.awayTeamId !== userTeamId) {
    throw new Error('Full Court result does not include the user team');
  }
  const view = fullCourtUserGameView(score, userTeamId);
  if (score.outcome.kind === 'played') {
    const { userPoints, opponentPoints } = view;
    const label = `${String(userPoints)}–${String(opponentPoints)}`;
    return {
      won: view.won ?? false,
      forfeit: false,
      doubleForfeit: false,
      userPoints,
      opponentPoints,
      scoreLabel: label,
      compactLabel: label,
    };
  }
  const doubleForfeit = view.won === null;
  const won = view.won ?? false;
  return {
    won,
    forfeit: true,
    doubleForfeit,
    userPoints: null,
    opponentPoints: null,
    scoreLabel: doubleForfeit ? 'Double forfeit' : won ? 'Opponent forfeit' : 'Forfeit',
    compactLabel: doubleForfeit ? 'DF' : 'FF',
  };
}

export function fullCourtUserSchedule(
  lock: FullCourtSeasonLock,
  scores: readonly FullCourtSeasonScore[],
): FullCourtScheduleCell[] {
  const { userTeamId, teams, games } = lock.season;
  const teamById = fullCourtTeamsById(teams);
  const fixtureBySlot = new Map(
    games
      .filter((game) => game.homeTeamId === userTeamId || game.awayTeamId === userTeamId)
      .map((game) => [game.slot, game]),
  );
  const scoreByGame = new Map(
    scores
      .filter((score) => score.homeTeamId === userTeamId || score.awayTeamId === userTeamId)
      .map((score) => [score.gameId, score]),
  );

  return Array.from({ length: NBA_REGULAR_SEASON_GAMES_PER_TEAM }, (_, index) => {
    const slot = index + 1;
    const fixture = fixtureBySlot.get(slot);
    if (fixture === undefined) {
      throw new Error(`Full Court schedule is missing user slot ${String(slot)}`);
    }
    const userHome = fixture.homeTeamId === userTeamId;
    const opponentId = userHome ? fixture.awayTeamId : fixture.homeTeamId;
    const opponent = teamById.get(opponentId);
    const score = scoreByGame.get(fixture.gameId) ?? null;
    return {
      slot,
      gameId: fixture.gameId,
      dayOffset: fixture.dayOffset,
      opponentId,
      opponentName: opponent?.displayName ?? opponentId,
      opponentAbbreviation: franchiseAbbreviation(opponentId),
      userHome,
      result: score === null ? null : fullCourtResultOf(score, userTeamId),
    };
  });
}

export function fullCourtSeriesGames(
  series: FullCourtPlayoffSeries,
  userTeamId: string,
): FullCourtSeriesGameView[] {
  return series.games.map((game, index) => {
    const result = fullCourtResultOf(game, userTeamId);
    const userHome = game.homeTeamId === userTeamId;
    return {
      gameId: game.gameId,
      gameOrdinal: index + 1,
      ...result,
      userHome,
      won: game.winnerTeamId === userTeamId,
      compactLabel: result.doubleForfeit ? 'Double forfeit' : result.compactLabel,
    };
  });
}

export type FullCourtGameDayPlayerStatus =
  'ready' | 'fatigued' | 'injured' | 'unavailable' | 'resting';

export interface FullCourtGameDayPlayerView {
  readonly playerId: string;
  readonly playerVersionId?: string | undefined;
  readonly displayName: string;
  readonly positions: readonly string[];
  readonly status: FullCourtGameDayPlayerStatus;
  readonly statusLabel: string;
  readonly detail: string | null;
  readonly loadPercent: number;
  readonly resting: boolean;
  readonly canRest: boolean;
}

export interface FullCourtGameDayReadiness {
  readonly fixture: FullCourtUserFixture | null;
  readonly players: readonly FullCourtGameDayPlayerView[];
  /** Healthy players before voluntary rest. */
  readonly eligibleCount: number;
  /** Healthy players after voluntary rest. */
  readonly availableCount: number;
  readonly restingCount: number;
  readonly requiredPlayers: number;
  readonly canRest: boolean;
  readonly restConflict: boolean;
  readonly forfeitLikely: boolean;
  readonly warnings: readonly string[];
}

export interface FullCourtGameDayAvailabilityEntry {
  readonly playerId: string;
  readonly available: boolean;
  readonly reason?: FullCourtAvailabilityReason;
}

const FULL_COURT_GAME_DAY_MIN_PLAYERS = 5;

function fullCourtGameDayLoad(loadBasisPoints: number): number {
  return Math.round((loadBasisPoints / 100) * 10) / 10;
}

/**
 * Reads the engine health projection at the next user fixture's day. Recovery,
 * injury returns, and availability thresholds come from the engine (including
 * perk recovery bonuses/scales); this presenter only layers voluntary rest
 * and display labels on top.
 */
export function fullCourtGameDayReadiness(input: {
  readonly roster: readonly SimulationPlayer[];
  readonly availability?: readonly FullCourtGameDayAvailabilityEntry[];
  readonly health: FullCourtTeamHealth | null;
  readonly fixture: FullCourtUserFixture | null;
  readonly restingPlayerIds: readonly string[];
  readonly perkHealth?: FullCourtPerkHealth;
}): FullCourtGameDayReadiness {
  const { roster, availability = [], health, fixture, restingPlayerIds, perkHealth } = input;
  const resting = new Set(restingPlayerIds);
  const fixtureDay = fixture?.dayOffset ?? health?.throughDay ?? 0;
  const projection =
    roster.length === 0
      ? null
      : projectFullCourtHealth(
          {
            teamId: health?.teamId ?? 'projection',
            displayName: 'Projection',
            roster,
            availability,
          },
          fixtureDay,
          health ?? undefined,
          fixture === null ? undefined : perkHealth,
        );
  const projectedAvailability = new Map(
    (projection?.availability ?? availability).map((entry) => [entry.playerId, entry]),
  );

  const baseRows = roster.map((player) => {
    const playerHealth = (projection?.health ?? health)?.players[player.playerId];
    const projected = projectedAvailability.get(player.playerId);
    const returnDay = playerHealth?.availableFromDay ?? null;
    const injured = returnDay !== null;
    const eligible = !injured && (projected?.available ?? true);
    const loadBasisPoints = playerHealth?.loadBasisPoints ?? 0;
    return {
      player,
      baseReason: projected?.reason ?? null,
      returnDay,
      injured,
      resting: resting.has(player.playerId) && eligible,
      loadBasisPoints,
      loadPercent: fullCourtGameDayLoad(loadBasisPoints),
      eligible,
    };
  });

  const eligibleCount = baseRows.filter((row) => row.eligible).length;
  const restingCount = baseRows.filter((row) => row.resting).length;
  const availableCount = eligibleCount - restingCount;
  const canRest = eligibleCount > FULL_COURT_GAME_DAY_MIN_PLAYERS;
  const restConflict =
    restingCount > 0 &&
    availableCount < FULL_COURT_GAME_DAY_MIN_PLAYERS &&
    eligibleCount >= FULL_COURT_GAME_DAY_MIN_PLAYERS;
  const forfeitLikely = fixture !== null && eligibleCount < FULL_COURT_GAME_DAY_MIN_PLAYERS;

  const players = baseRows.map((row): FullCourtGameDayPlayerView => {
    const common = {
      playerId: row.player.playerId,
      playerVersionId: row.player.playerVersionId,
      displayName: row.player.displayName,
      positions: row.player.positions,
      loadPercent: row.loadPercent,
      resting: row.resting,
      canRest: row.eligible && (row.resting || availableCount > FULL_COURT_GAME_DAY_MIN_PLAYERS),
    };
    if (row.injured) {
      return {
        ...common,
        status: 'injured',
        statusLabel: 'Out',
        detail: row.returnDay === null ? null : `Back on day ${String(row.returnDay)}`,
      };
    }
    if (!row.eligible) {
      return {
        ...common,
        status: 'unavailable',
        statusLabel: 'Unavailable',
        detail: row.baseReason,
      };
    }
    if (row.resting) {
      return {
        ...common,
        status: 'resting',
        statusLabel: 'Resting',
        detail: 'Clears after this game',
      };
    }
    if (row.loadBasisPoints >= FULL_COURT_HEAVY_LOAD_BASIS_POINTS) {
      return {
        ...common,
        status: 'fatigued',
        statusLabel: 'Heavy load',
        detail: `${String(row.loadPercent)}% carried into this game`,
      };
    }
    return {
      ...common,
      status: 'ready',
      statusLabel: 'Ready',
      detail: row.loadPercent > 0 ? `${String(row.loadPercent)}% carried into this game` : null,
    };
  });

  const warnings: string[] = [];
  if (projection === null && roster.length > 0) {
    warnings.push('Health preview unavailable. Showing the last saved workload and injuries.');
  }
  if (fixture === null) {
    warnings.push(
      'No upcoming Full Court game. Availability appears when your next fixture is set.',
    );
  } else if (forfeitLikely) {
    warnings.push(
      `Only ${String(eligibleCount)} healthy ${eligibleCount === 1 ? 'player is' : 'players are'} available for ${fixture.label}. A forfeit is unavoidable; confirm it when the game is simulated.`,
    );
  } else if (restConflict) {
    warnings.push(
      `Resting ${String(restingCount)} ${restingCount === 1 ? 'player' : 'players'} leaves ${String(availableCount)} available. Uncheck rest until at least five players can play.`,
    );
  } else if (eligibleCount === FULL_COURT_GAME_DAY_MIN_PLAYERS && restingCount === 0) {
    warnings.push(
      `All five healthy players are needed for ${fixture.label}. Voluntary rest is unavailable.`,
    );
  }

  return {
    fixture,
    players,
    eligibleCount,
    availableCount,
    restingCount,
    requiredPlayers: FULL_COURT_GAME_DAY_MIN_PLAYERS,
    canRest,
    restConflict,
    forfeitLikely,
    warnings,
  };
}

/** Roughly quarterly season reviews use the same committed-game stop path. */
export function fullCourtGamesToNextBackToBack(
  lock: FullCourtSeasonLock,
  completedThroughSlot: number,
): number | null {
  const { userTeamId, games } = lock.season;
  const userGames = games
    .filter((game) => game.homeTeamId === userTeamId || game.awayTeamId === userTeamId)
    .sort((a, b) => a.slot - b.slot);
  for (let i = 1; i < userGames.length; i += 1) {
    const prev = userGames[i - 1];
    const curr = userGames[i];
    if (
      prev !== undefined &&
      curr !== undefined &&
      curr.slot > completedThroughSlot &&
      curr.dayOffset - prev.dayOffset === 1
    ) {
      return curr.slot - completedThroughSlot;
    }
  }
  return null;
}

/**
 * The home screen owns the one primary action for the current season state.
 * Regular season sims, the playoff seeding step, forfeit confirmation, and
 * terminal recap are mutually exclusive so the card never offers a stale action.
 */
export function fullCourtHomeControls(input: {
  readonly lock?: FullCourtSeasonLock;
  readonly checkpoint: FullCourtSeasonCheckpoint;
  readonly playoff: FullCourtPlayoffView | null;
  readonly pendingForfeit: boolean;
  readonly busy: boolean;
  readonly restConflict?: boolean;
}): FullCourtHomeControls {
  const { lock, checkpoint, playoff, pendingForfeit, busy, restConflict = false } = input;
  const played = Math.min(NBA_REGULAR_SEASON_GAMES_PER_TEAM, checkpoint.completedThroughSlot);
  const remaining = NBA_REGULAR_SEASON_GAMES_PER_TEAM - played;
  const regularComplete = remaining === 0;
  const sim = (
    label: string,
    count: number,
    options: FullCourtAdvanceOptions = {},
  ): FullCourtHomeAction => ({
    kind: 'sim',
    label,
    count,
    ...options,
  });
  const withStatus = (controls: Omit<FullCourtHomeControls, 'status'>, status: string) =>
    busy ? { ...controls, status: 'Simulation in progress…' } : { ...controls, status };
  if (pendingForfeit) {
    return withStatus({ primary: null, secondary: [] }, '');
  }
  if (restConflict) {
    return withStatus(
      { primary: null, secondary: [] },
      'Your rest plan leaves fewer than five available. Uncheck rest to continue.',
    );
  }
  if (playoff !== null) {
    if (playoff.championTeamId !== null || playoff.nextGame === null) {
      return withStatus({ primary: null, secondary: [] }, '');
    }
    const userAlive = playoff.userOutcome.status === 'pending';
    return withStatus(
      {
        primary: sim('Sim next game', 1),
        secondary: [
          userAlive
            ? sim('Sim series', NBA_PLAYOFF_SERIES_MAX_GAMES)
            : sim(
                'Sim rest of bracket',
                (NBA_PLAYOFF_TEAM_COUNT - 1) * NBA_PLAYOFF_SERIES_MAX_GAMES,
              ),
        ],
      },
      '',
    );
  }
  if (regularComplete) {
    return withStatus(
      {
        primary: {
          kind: 'start-playoffs',
          label: 'Start playoffs',
          count: 0,
        },
        secondary: [],
      },
      '',
    );
  }
  const reviewSlot = fullCourtNextReviewSlot(played);
  const reviewCount = reviewSlot === null ? null : reviewSlot - played;
  const backToBackCount = lock === undefined ? null : fullCourtGamesToNextBackToBack(lock, played);
  const shortCount = Math.min(5, remaining);
  const interrupted: FullCourtAdvanceOptions = { stopAtInjury: true, stopAtReview: true };
  const secondary: FullCourtHomeAction[] = [];
  if (reviewCount !== null && reviewCount === shortCount) {
    secondary.push(sim('Sim to next review', reviewCount, interrupted));
  } else {
    secondary.push(sim(`Sim ${String(shortCount)}`, shortCount, interrupted));
    if (reviewCount !== null) secondary.push(sim('Sim to next review', reviewCount, interrupted));
  }
  if (
    backToBackCount !== null &&
    backToBackCount > 1 &&
    backToBackCount !== shortCount &&
    backToBackCount !== reviewCount &&
    backToBackCount !== remaining
  ) {
    secondary.push(sim('Sim to back-to-back', backToBackCount - 1, interrupted));
  }
  if (remaining !== shortCount && remaining !== reviewCount) {
    secondary.push(sim('Sim remaining', remaining));
  }
  return withStatus(
    {
      primary: sim('Sim next game', 1, interrupted),
      secondary,
    },
    '',
  );
}

export interface FullCourtSimulationNotice {
  readonly stop: FullCourtSimulationStop;
  readonly tone: 'info' | 'success' | 'warning';
  readonly title: string;
  readonly message: string;
}

function gamesLabel(count: number): string {
  return `${String(count)} ${count === 1 ? 'game' : 'games'}`;
}

export function fullCourtSimulationNotice(
  stop: FullCourtSimulationStop,
  teamNameOf: (teamId: string) => string,
  playerNameOf: (playerId: string) => string,
): FullCourtSimulationNotice {
  switch (stop.kind) {
    case 'review':
      return {
        stop,
        tone: 'info',
        title: `Scheduled review · ${gamesLabel(stop.slot)} played`,
        message:
          'Review injuries, rest choices, and tactics before simulating the next block of games.',
      };
    case 'injury': {
      const names = stop.playerIds.map(playerNameOf);
      const playerList = names.join(', ');
      return {
        stop,
        tone: 'warning',
        title: names.length === 1 ? `${playerList} is out` : `${playerList} are out`,
        message: `Out until day ${String(stop.availableFromDay)}. Adjust rest or rotation before continuing.`,
      };
    }
    case 'series-complete': {
      const opponent = teamNameOf(stop.opponentTeamId);
      return {
        stop,
        tone: stop.won ? 'success' : 'warning',
        title: stop.won ? 'Series won' : 'Series lost',
        message: stop.won
          ? `You beat ${opponent} ${String(stop.userWins)}–${String(stop.opponentWins)} in the ${capRushConferenceRoundName(stop.round)}. Return when the next opponent is ready.`
          : `Your run ended against ${opponent} ${String(stop.userWins)}–${String(stop.opponentWins)} in the ${capRushConferenceRoundName(stop.round)}. Sim the remaining bracket when ready.`,
      };
    }
    case 'opponent-change': {
      const opponent = teamNameOf(stop.opponentTeamId);
      return {
        stop,
        tone: 'info',
        title: `Next opponent: ${opponent}`,
        message: `${capRushConferenceRoundName(stop.round)}. Set rest and tactics before Game ${String(stop.gameOrdinal)}.`,
      };
    }
    case 'game-limit':
      return {
        stop,
        tone: 'info',
        title: 'Simulation complete',
        message:
          stop.userGames > 0
            ? `${gamesLabel(stop.userGames)} played for your team.`
            : `${gamesLabel(stop.bracketGames)} of the bracket played.`,
      };
    case 'playoffs-complete': {
      const champion = teamNameOf(stop.championTeamId);
      return {
        stop,
        tone: stop.championTeamId === stop.userTeamId ? 'success' : 'info',
        title: 'Bracket complete',
        message:
          stop.championTeamId === stop.userTeamId
            ? 'You are the Full Court champion.'
            : `${champion} take the title. Your run is complete.`,
      };
    }
    case 'stopped':
      return {
        stop,
        tone: 'info',
        title: 'Simulation stopped',
        message:
          stop.userGames > 0
            ? `Saved after ${gamesLabel(stop.userGames)} for your team.`
            : `Saved after ${gamesLabel(stop.bracketGames)} of the bracket.`,
      };
  }
}

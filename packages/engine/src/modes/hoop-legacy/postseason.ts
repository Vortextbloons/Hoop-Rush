import {
  CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS,
  CAP_RUSH_CONFERENCE_SIZE,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  NBA_PLAYOFF_ROUNDS,
  NBA_PLAYOFF_SERIES_WINS,
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  capRushSeriesWinner,
  havocInstanceSeed,
  type HoopLegacyGameFacts,
  type SeasonKey,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  finalsHomeCourtOf,
  nextPlayoffGamePlan,
  openingSeries,
  playoffSeriesFields,
  type PlayoffGamePlan,
  type PlayoffSeriesLike,
} from '../../league/playoffs.ts';
import type { LeagueFieldTeam } from '../../league/schedule.ts';
import { assertHoopLegacyPlayoffGameFactAccounted } from './results.ts';
import {
  hoopLegacyStandings,
  type HoopLegacyStandings,
  type HoopLegacyStandingsRow,
} from './standings.ts';

export const HOOP_LEGACY_PLAYOFF_GAME_SEED_PURPOSE = 'hoop-legacy-playoff-game-v1';

export interface HoopLegacyPlayoffGameFact {
  readonly gameId: string;
  readonly seasonKey: HoopLegacyGameFacts['seasonKey'];
  readonly round: number;
  readonly seriesSlot: number;
  readonly gameOrdinal: number;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly winnerTeamId: string;
  readonly overtimePeriods: number;
  readonly teamStats: HoopLegacyGameFacts['teamStats'];
  readonly playerStats: HoopLegacyGameFacts['playerStats'];
}

export interface HoopLegacyPlayoffSeries extends PlayoffSeriesLike {
  readonly games: readonly HoopLegacyPlayoffGameFact[];
}

export interface HoopLegacyPlayoffFixture extends PlayoffGamePlan {
  readonly gameId: string;
}

export type HoopLegacyPostseasonUserOutcome =
  | { readonly status: 'not-qualified'; readonly round: null }
  | { readonly status: 'pending'; readonly round: null }
  | { readonly status: 'eliminated'; readonly round: number }
  | { readonly status: 'champion'; readonly round: typeof NBA_PLAYOFF_ROUNDS };

export interface HoopLegacyPostseason {
  readonly standings: HoopLegacyStandings;
  readonly series: readonly HoopLegacyPlayoffSeries[];
  readonly nextFixture: HoopLegacyPlayoffFixture | null;
  readonly championTeamId: string | null;
  readonly userOutcome: HoopLegacyPostseasonUserOutcome | null;
}

export function hoopLegacyPlayoffGameSeed(
  runSeed: Seed,
  round: number,
  seriesSlot: number,
  gameOrdinal: number,
  seasonKey?: SeasonKey,
): Seed {
  const slotCount = slotCountForRound(round);
  if (
    !Number.isSafeInteger(seriesSlot) ||
    seriesSlot < 0 ||
    seriesSlot >= slotCount ||
    !Number.isSafeInteger(gameOrdinal) ||
    gameOrdinal < 1 ||
    gameOrdinal > NBA_PLAYOFF_SERIES_WINS * 2 - 1
  ) {
    throw new Error('Hoop Legacy playoffs: invalid round, series slot, or game ordinal');
  }
  return havocInstanceSeed(
    runSeed,
    HOOP_LEGACY_PLAYOFF_GAME_SEED_PURPOSE,
    `${seasonKey === undefined ? '' : `${seasonKey}:`}${String(round)}:${String(seriesSlot)}:${String(gameOrdinal)}`,
  );
}

function seriesIdOf(round: number, seriesSlot: number): string {
  return `hlp-${String(round)}-${String(seriesSlot)}`;
}

function seriesOf(
  round: number,
  seriesSlot: number,
  high: HoopLegacyStandingsRow,
  low: HoopLegacyStandingsRow,
): HoopLegacyPlayoffSeries {
  return {
    seriesId: seriesIdOf(round, seriesSlot),
    ...playoffSeriesFields(round, seriesSlot, high, low),
    games: [],
  };
}

function slotCountForRound(round: number): number {
  if (!Number.isSafeInteger(round) || round < 1 || round > NBA_PLAYOFF_ROUNDS) {
    throw new Error(`Hoop Legacy playoffs: invalid round ${String(round)}`);
  }
  if (round === 1) return CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS;
  return CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS / 2 ** (round - 1);
}

export function hoopLegacyPlayoffGameId(
  round: number,
  seriesSlot: number,
  gameOrdinal: number,
  seasonKey?: SeasonKey,
): string {
  const slotCount = slotCountForRound(round);
  if (
    !Number.isSafeInteger(seriesSlot) ||
    seriesSlot < 0 ||
    seriesSlot >= slotCount ||
    !Number.isSafeInteger(gameOrdinal) ||
    gameOrdinal < 1 ||
    gameOrdinal > NBA_PLAYOFF_SERIES_WINS * 2 - 1
  ) {
    throw new Error('Hoop Legacy playoffs: invalid game identity');
  }
  return seasonKey === undefined
    ? `hlpg-${String(round)}-${String(seriesSlot)}-${String(gameOrdinal)}`
    : `hlpg-${seasonKey}-${String(round)}-${String(seriesSlot)}-${String(gameOrdinal)}`;
}

function checkedGame(raw: HoopLegacyPlayoffGameFact): HoopLegacyPlayoffGameFact {
  const game = assertHoopLegacyPlayoffGameFactAccounted(raw);
  const slotCount = slotCountForRound(game.round);
  if (
    !Number.isSafeInteger(game.seriesSlot) ||
    game.seriesSlot < 0 ||
    game.seriesSlot >= slotCount ||
    (game.gameId !== hoopLegacyPlayoffGameId(game.round, game.seriesSlot, game.gameOrdinal) &&
      game.gameId !==
        hoopLegacyPlayoffGameId(game.round, game.seriesSlot, game.gameOrdinal, game.seasonKey))
  ) {
    throw new Error(`Hoop Legacy playoffs: invalid game identity for ${game.gameId}`);
  }
  return game;
}

function headToHeadWins(
  games: readonly HoopLegacyGameFacts[],
  leftTeamId: string,
  rightTeamId: string,
): readonly [number, number] {
  let leftWins = 0;
  let rightWins = 0;
  for (const raw of games) {
    const pair =
      (raw.homeFranchiseId === leftTeamId && raw.awayFranchiseId === rightTeamId) ||
      (raw.homeFranchiseId === rightTeamId && raw.awayFranchiseId === leftTeamId);
    if (!pair) continue;
    if (raw.winnerFranchiseId === leftTeamId) leftWins += 1;
    else rightWins += 1;
  }
  return [leftWins, rightWins];
}

function rowsOf(standings: HoopLegacyStandings): Map<string, HoopLegacyStandingsRow> {
  return new Map([...standings.west, ...standings.east].map((row) => [row.teamId, row]));
}

function nextRoundOf(input: {
  readonly round: number;
  readonly previous: readonly HoopLegacyPlayoffSeries[];
  readonly rows: ReadonlyMap<string, HoopLegacyStandingsRow>;
  readonly regularSeasonGames: readonly HoopLegacyGameFacts[];
}): HoopLegacyPlayoffSeries[] {
  const winners = input.previous.map((series) => {
    const winnerId = capRushSeriesWinner(series);
    if (winnerId === null)
      throw new Error('Hoop Legacy playoffs: cannot advance an incomplete series');
    const row = input.rows.get(winnerId);
    if (row === undefined)
      throw new Error(`Hoop Legacy playoffs: unknown series winner ${winnerId}`);
    return row;
  });
  const next: HoopLegacyPlayoffSeries[] = [];
  for (let index = 0; index < winners.length; index += 2) {
    const left = winners[index];
    const right = winners[index + 1];
    if (left === undefined || right === undefined) {
      throw new Error('Hoop Legacy playoffs: incomplete previous round');
    }
    let high = left.seed <= right.seed ? left : right;
    if (input.round === NBA_PLAYOFF_ROUNDS) {
      const [leftWins, rightWins] = headToHeadWins(
        input.regularSeasonGames,
        left.teamId,
        right.teamId,
      );
      high = finalsHomeCourtOf(left, right, leftWins, rightWins) === left.teamId ? left : right;
    }
    next.push(seriesOf(input.round, index / 2, high, high === left ? right : left));
  }
  return next;
}

function attachGames(
  series: HoopLegacyPlayoffSeries,
  rawGames: readonly HoopLegacyPlayoffGameFact[],
  runSeed: Seed,
  userTeamId: string | undefined,
): HoopLegacyPlayoffSeries {
  const games = [...rawGames].sort((left, right) => left.gameOrdinal - right.gameOrdinal);
  const accumulated: HoopLegacyPlayoffGameFact[] = [];
  for (const [index, raw] of games.entries()) {
    const game = checkedGame(raw);
    if (game.gameOrdinal !== index + 1) {
      throw new Error(`Hoop Legacy playoffs: ${game.gameId} is out of series order`);
    }
    if (capRushSeriesWinner({ ...series, games: accumulated }) !== null) {
      throw new Error(`Hoop Legacy playoffs: ${series.seriesId} has a game after its clincher`);
    }
    const plan = nextPlayoffGamePlan({
      series: { ...series, games: accumulated },
      seed: hoopLegacyPlayoffGameSeed(
        runSeed,
        series.round,
        series.seriesSlot,
        game.gameOrdinal,
        game.seasonKey,
      ),
      userTeamId: userTeamId ?? '',
      finalsRound: NBA_PLAYOFF_ROUNDS,
    });
    if (game.homeTeamId !== plan.homeTeamId || game.awayTeamId !== plan.awayTeamId) {
      throw new Error(`Hoop Legacy playoffs: ${game.gameId} has the wrong home-court order`);
    }
    accumulated.push(game);
  }
  return { ...series, games: accumulated };
}

/**
 * Rebuilds the NBA 16-team direct-qualification bracket and its current fixture
 * from regular-season standings plus settled playoff game facts.
 */
export function deriveHoopLegacyPostseason(input: {
  readonly field: readonly LeagueFieldTeam[];
  readonly regularSeasonGames: readonly HoopLegacyGameFacts[];
  readonly playoffGames: readonly HoopLegacyPlayoffGameFact[];
  readonly runSeed: Seed;
  readonly userTeamId?: string;
  /** When supplied, playoff game keys and seeds stay scoped to this season. */
  readonly seasonKey?: SeasonKey;
}): HoopLegacyPostseason {
  if (input.regularSeasonGames.length !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
    throw new Error('Hoop Legacy playoffs require a complete regular season');
  }
  const standings = hoopLegacyStandings(input.field, input.regularSeasonGames);
  const scheduleOrders = new Set<number>();
  const appearances = new Map(input.field.map((team) => [team.teamId, 0]));
  let seasonKey = input.regularSeasonGames[0]?.seasonKey;
  for (const game of input.regularSeasonGames) {
    if (scheduleOrders.has(game.scheduleOrder)) {
      throw new Error(
        `Hoop Legacy playoffs: duplicate regular-season schedule order ${String(game.scheduleOrder)}`,
      );
    }
    scheduleOrders.add(game.scheduleOrder);
    if (seasonKey !== game.seasonKey) {
      throw new Error('Hoop Legacy playoffs: regular-season facts span multiple seasons');
    }
    for (const teamId of [game.homeFranchiseId, game.awayFranchiseId]) {
      const gamesPlayed = appearances.get(teamId);
      if (gamesPlayed === undefined) {
        throw new Error(
          `Hoop Legacy playoffs: regular-season game references unknown franchise ${teamId}`,
        );
      }
      appearances.set(teamId, gamesPlayed + 1);
    }
  }
  for (const [teamId, gamesPlayed] of appearances) {
    if (gamesPlayed !== NBA_REGULAR_SEASON_GAMES_PER_TEAM) {
      throw new Error(
        `Hoop Legacy playoffs: ${teamId} has ${String(gamesPlayed)} regular-season games`,
      );
    }
  }
  if (scheduleOrders.size !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
    throw new Error('Hoop Legacy playoffs: regular-season schedule is incomplete');
  }
  for (const rows of [standings.west, standings.east]) {
    if (
      rows.length !== CAP_RUSH_CONFERENCE_SIZE ||
      rows.some((row, index) => row.seed !== index + 1)
    ) {
      throw new Error(
        'Hoop Legacy playoffs: standings must contain fifteen ordered teams per conference',
      );
    }
    if (rows.some((row, index) => row.qualified !== index < CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS)) {
      throw new Error(
        'Hoop Legacy playoffs: standings qualification flags do not match direct entry',
      );
    }
  }
  const expectedQualifiedIds = [...standings.west, ...standings.east]
    .filter((row) => row.qualified)
    .map((row) => row.teamId);
  if (
    standings.qualifiedTeamIds.length !== expectedQualifiedIds.length ||
    standings.qualifiedTeamIds.some((teamId, index) => teamId !== expectedQualifiedIds[index])
  ) {
    throw new Error('Hoop Legacy playoffs: qualified team ids do not match standings');
  }
  const rows = rowsOf(standings);
  const qualified = new Set(standings.qualifiedTeamIds);
  if (qualified.size !== CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS * 2) {
    throw new Error('Hoop Legacy playoffs: standings must directly qualify 16 teams');
  }
  if (rows.size !== CAP_RUSH_CONFERENCE_SIZE * 2) {
    throw new Error('Hoop Legacy playoffs: standings contain duplicate teams');
  }
  const rawByRoundAndSlot = new Map<string, HoopLegacyPlayoffGameFact[]>();
  const seenGameIds = new Set<string>();
  const seenOrdinals = new Set<string>();
  for (const raw of input.playoffGames) {
    const game = checkedGame(raw);
    if (seasonKey === undefined) seasonKey = game.seasonKey;
    else if (seasonKey !== game.seasonKey) {
      throw new Error('Hoop Legacy playoffs: playoff facts do not match the regular season');
    }
    if (seenGameIds.has(game.gameId)) {
      throw new Error(`Hoop Legacy playoffs: duplicate game ${game.gameId}`);
    }
    seenGameIds.add(game.gameId);
    const ordinalKey = `${String(game.round)}:${String(game.seriesSlot)}:${String(game.gameOrdinal)}`;
    if (seenOrdinals.has(ordinalKey)) {
      throw new Error(`Hoop Legacy playoffs: duplicate series game ${ordinalKey}`);
    }
    seenOrdinals.add(ordinalKey);
    const key = `${String(game.round)}:${String(game.seriesSlot)}`;
    const games = rawByRoundAndSlot.get(key) ?? [];
    games.push(game);
    rawByRoundAndSlot.set(key, games);
  }

  let current = openingSeries(
    [standings.west, standings.east],
    (slot, high, low) => seriesOf(1, slot, high, low),
    'Hoop Legacy playoffs: missing direct-qualification seed',
  );
  const allSeries: HoopLegacyPlayoffSeries[] = [];
  let activeRound = 1;
  while (activeRound <= NBA_PLAYOFF_ROUNDS) {
    if (
      current.some(
        (series) => !qualified.has(series.highTeamId) || !qualified.has(series.lowTeamId),
      )
    ) {
      throw new Error('Hoop Legacy playoffs: opening series includes a non-qualifier');
    }
    const roundSeries = current.map((series) =>
      attachGames(
        series,
        rawByRoundAndSlot.get(`${String(series.round)}:${String(series.seriesSlot)}`) ?? [],
        input.runSeed,
        input.userTeamId,
      ),
    );
    allSeries.push(...roundSeries);
    const roundComplete = roundSeries.every((series) => capRushSeriesWinner(series) !== null);
    if (!roundComplete || activeRound === NBA_PLAYOFF_ROUNDS) break;
    activeRound += 1;
    current = nextRoundOf({
      round: activeRound,
      previous: roundSeries,
      rows,
      regularSeasonGames: input.regularSeasonGames,
    });
  }

  const highestMaterializedRound = Math.max(...allSeries.map((series) => series.round));
  for (const game of input.playoffGames) {
    if (game.round > highestMaterializedRound) {
      throw new Error(`Hoop Legacy playoffs: round ${String(game.round)} is not ready to play`);
    }
  }

  const finals = allSeries.find((series) => series.round === NBA_PLAYOFF_ROUNDS);
  const championTeamId = finals === undefined ? null : capRushSeriesWinner(finals);
  const unfinished = allSeries
    .filter(
      (series) => series.round === highestMaterializedRound && capRushSeriesWinner(series) === null,
    )
    .sort(
      (left, right) => left.games.length - right.games.length || left.seriesSlot - right.seriesSlot,
    );
  const nextSeries = unfinished[0];
  const nextFixture =
    nextSeries === undefined
      ? null
      : (() => {
          const ordinal = nextSeries.games.length + 1;
          const plan = nextPlayoffGamePlan({
            series: nextSeries,
            seed: hoopLegacyPlayoffGameSeed(
              input.runSeed,
              nextSeries.round,
              nextSeries.seriesSlot,
              ordinal,
              input.seasonKey,
            ),
            userTeamId: input.userTeamId ?? '',
            finalsRound: NBA_PLAYOFF_ROUNDS,
          });
          return {
            ...plan,
            gameId: hoopLegacyPlayoffGameId(
              plan.round,
              plan.seriesSlot,
              plan.gameOrdinal,
              input.seasonKey,
            ),
          };
        })();

  let userOutcome: HoopLegacyPostseasonUserOutcome | null = null;
  if (input.userTeamId !== undefined) {
    if (!qualified.has(input.userTeamId)) {
      userOutcome = { status: 'not-qualified', round: null };
    } else if (championTeamId === input.userTeamId) {
      userOutcome = { status: 'champion', round: NBA_PLAYOFF_ROUNDS };
    } else {
      const userSeries = allSeries
        .filter(
          (series) =>
            series.highTeamId === input.userTeamId || series.lowTeamId === input.userTeamId,
        )
        .at(-1);
      const winner = userSeries === undefined ? null : capRushSeriesWinner(userSeries);
      userOutcome =
        userSeries !== undefined && winner !== null && winner !== input.userTeamId
          ? { status: 'eliminated', round: userSeries.round }
          : { status: 'pending', round: null };
    }
  }
  return { standings, series: allSeries, nextFixture, championTeamId, userOutcome };
}

/**
 * Appends one settled playoff game to an already-derived bracket without
 * re-reading the 1,230 regular-season boxes. The application uses it to walk a
 * best-of-seven postseason in bounded batches while keeping the shared
 * round-advance, home-court, and user-outcome rules in one place.
 */
export function appendHoopLegacyPlayoffGame(input: {
  readonly postseason: HoopLegacyPostseason;
  readonly game: HoopLegacyPlayoffGameFact;
  readonly regularSeasonGames: readonly HoopLegacyGameFacts[];
  readonly runSeed: Seed;
  readonly userTeamId?: string;
  /** When supplied, the next fixture keeps season-scoped game keys. */
  readonly seasonKey?: SeasonKey;
}): HoopLegacyPostseason {
  const next = input.postseason.nextFixture;
  if (next === null) {
    throw new Error('Hoop Legacy playoffs: the postseason is already complete');
  }
  const game = checkedGame(input.game);
  if (
    game.gameId !== next.gameId ||
    game.round !== next.round ||
    game.seriesSlot !== next.seriesSlot ||
    game.gameOrdinal !== next.gameOrdinal ||
    game.homeTeamId !== next.homeTeamId ||
    game.awayTeamId !== next.awayTeamId
  ) {
    throw new Error(`Hoop Legacy playoffs: ${game.gameId} is not the next playoff game`);
  }

  const series = [...input.postseason.series];
  const targetIndex = series.findIndex(
    (entry) => entry.round === game.round && entry.seriesSlot === game.seriesSlot,
  );
  if (targetIndex < 0) {
    throw new Error(`Hoop Legacy playoffs: ${game.gameId} has no materialized series`);
  }
  const target = series[targetIndex];
  if (target === undefined) {
    throw new Error(`Hoop Legacy playoffs: ${game.gameId} has no materialized series`);
  }
  if (capRushSeriesWinner(target) !== null) {
    throw new Error(`Hoop Legacy playoffs: ${target.seriesId} is already complete`);
  }
  series[targetIndex] = {
    ...target,
    games: [...target.games, game].sort((left, right) => left.gameOrdinal - right.gameOrdinal),
  };

  const roundSeries = series.filter((entry) => entry.round === game.round);
  const roundComplete = roundSeries.every((entry) => capRushSeriesWinner(entry) !== null);
  if (roundComplete && game.round < NBA_PLAYOFF_ROUNDS) {
    series.push(
      ...nextRoundOf({
        round: game.round + 1,
        previous: roundSeries,
        rows: rowsOf(input.postseason.standings),
        regularSeasonGames: input.regularSeasonGames,
      }),
    );
  }

  const highestRound = Math.max(...series.map((entry) => entry.round));
  const unfinished = series
    .filter((entry) => entry.round === highestRound && capRushSeriesWinner(entry) === null)
    .sort(
      (left, right) => left.games.length - right.games.length || left.seriesSlot - right.seriesSlot,
    );
  const nextSeries = unfinished[0];
  const nextFixture =
    nextSeries === undefined
      ? null
      : (() => {
          const ordinal = nextSeries.games.length + 1;
          const plan = nextPlayoffGamePlan({
            series: nextSeries,
            seed: hoopLegacyPlayoffGameSeed(
              input.runSeed,
              nextSeries.round,
              nextSeries.seriesSlot,
              ordinal,
              input.seasonKey,
            ),
            userTeamId: input.userTeamId ?? '',
            finalsRound: NBA_PLAYOFF_ROUNDS,
          });
          return {
            ...plan,
            gameId: hoopLegacyPlayoffGameId(
              plan.round,
              plan.seriesSlot,
              plan.gameOrdinal,
              input.seasonKey,
            ),
          };
        })();

  const finals = series.find((entry) => entry.round === NBA_PLAYOFF_ROUNDS);
  const championTeamId = finals === undefined ? null : capRushSeriesWinner(finals);
  const qualified = new Set(input.postseason.standings.qualifiedTeamIds);
  const userOutcome =
    input.userTeamId === undefined
      ? input.postseason.userOutcome
      : userOutcomeOf({
          series,
          qualified,
          championTeamId,
          userTeamId: input.userTeamId,
        });
  return {
    standings: input.postseason.standings,
    series,
    nextFixture,
    championTeamId,
    userOutcome,
  };
}

function userOutcomeOf(input: {
  readonly series: readonly HoopLegacyPlayoffSeries[];
  readonly qualified: ReadonlySet<string>;
  readonly championTeamId: string | null;
  readonly userTeamId: string;
}): HoopLegacyPostseason['userOutcome'] {
  const { userTeamId } = input;
  if (!input.qualified.has(userTeamId)) {
    return { status: 'not-qualified', round: null };
  }
  if (input.championTeamId === userTeamId) {
    return { status: 'champion', round: NBA_PLAYOFF_ROUNDS };
  }
  const userSeries = input.series
    .filter((series) => series.highTeamId === userTeamId || series.lowTeamId === userTeamId)
    .at(-1);
  const winner = userSeries === undefined ? null : capRushSeriesWinner(userSeries);
  return userSeries !== undefined && winner !== null && winner !== userTeamId
    ? { status: 'eliminated', round: userSeries.round }
    : { status: 'pending', round: null };
}

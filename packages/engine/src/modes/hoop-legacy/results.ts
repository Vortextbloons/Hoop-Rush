import { hoopLegacyGameFactsSchema, type HoopLegacyGameFacts } from '@hoop-rush/data-contracts';
import type { HoopLegacyPlayoffGameFact } from './postseason.ts';

type PlayerLine = HoopLegacyGameFacts['playerStats']['home'][number];

export interface HoopLegacyPlayerTotals {
  readonly gamesPlayed: number;
  readonly gamesStarted: number;
  readonly seconds: number;
  readonly points: number;
  readonly rebounds: number;
  readonly offRebounds: number;
  readonly defRebounds: number;
  readonly assists: number;
  readonly steals: number;
  readonly blocks: number;
  readonly turnovers: number;
  readonly fouls: number;
  readonly fgm: number;
  readonly fga: number;
  readonly tpm: number;
  readonly tpa: number;
  readonly ftm: number;
  readonly fta: number;
}

export interface HoopLegacyPlayerSeasonSummary {
  readonly seasonKey: HoopLegacyGameFacts['seasonKey'];
  readonly regularSeason: HoopLegacyPlayerTotals;
  readonly playoffs: HoopLegacyPlayerTotals;
  readonly totals: HoopLegacyPlayerTotals;
}

export interface HoopLegacyPlayerCareerSummary {
  readonly playerId: string;
  readonly seasons: readonly HoopLegacyPlayerSeasonSummary[];
  readonly regularSeason: HoopLegacyPlayerTotals;
  readonly playoffs: HoopLegacyPlayerTotals;
  readonly totals: HoopLegacyPlayerTotals;
}

const TOTAL_FIELDS = [
  'gamesPlayed',
  'gamesStarted',
  'seconds',
  'points',
  'rebounds',
  'offRebounds',
  'defRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
  'fgm',
  'fga',
  'tpm',
  'tpa',
  'ftm',
  'fta',
] as const satisfies readonly (keyof HoopLegacyPlayerTotals)[];

/** Zeroed counting totals, the starting point for any season or career split. */
export function emptyHoopLegacyPlayerTotals(): HoopLegacyPlayerTotals {
  return {
    gamesPlayed: 0,
    gamesStarted: 0,
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
    defRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  };
}

/** Adds two counting splits field by field. */
export function addHoopLegacyPlayerTotals(
  left: HoopLegacyPlayerTotals,
  right: HoopLegacyPlayerTotals,
): HoopLegacyPlayerTotals {
  return Object.fromEntries(
    TOTAL_FIELDS.map((field) => [field, left[field] + right[field]]),
  ) as unknown as HoopLegacyPlayerTotals;
}

function playerLineTotals(line: PlayerLine): HoopLegacyPlayerTotals {
  return {
    gamesPlayed: line.seconds > 0 ? 1 : 0,
    gamesStarted: line.started && line.seconds > 0 ? 1 : 0,
    seconds: line.seconds,
    points: line.points,
    rebounds: line.rebounds,
    offRebounds: line.offRebounds,
    defRebounds: line.defRebounds,
    assists: line.assists,
    steals: line.steals,
    blocks: line.blocks,
    turnovers: line.turnovers,
    fouls: line.fouls,
    fgm: line.fgm,
    fga: line.fga,
    tpm: line.tpm,
    tpa: line.tpa,
    ftm: line.ftm,
    fta: line.fta,
  };
}

/**
 * Folds one committed box into a player's counting totals. The player ID is the
 * only key, so a franchise change inside a season keeps one stat line. A player
 * with no recorded line contributes zeroes.
 */
export function hoopLegacyGamePlayerTotals(
  game: { readonly playerStats: HoopLegacyGameFacts['playerStats'] },
  playerId: string,
): HoopLegacyPlayerTotals {
  const line = sidePlayerLine(game.playerStats, playerId);
  return line === undefined ? emptyHoopLegacyPlayerTotals() : playerLineTotals(line);
}

function sidePlayerLine(
  playerStats: HoopLegacyGameFacts['playerStats'],
  playerId: string,
): PlayerLine | undefined {
  return [...playerStats.home, ...playerStats.away].find((line) => line.playerId === playerId);
}

function assertPlayerSideReconciles(
  gameId: string,
  side: 'home' | 'away',
  teamPoints: number,
  players: HoopLegacyGameFacts['playerStats']['home'],
): void {
  const playerPoints = players.reduce((sum, player) => sum + player.points, 0);
  for (const player of players) {
    const numericValues = [
      player.seconds,
      player.points,
      player.rebounds,
      player.offRebounds,
      player.defRebounds,
      player.assists,
      player.steals,
      player.blocks,
      player.turnovers,
      player.fouls,
      player.fgm,
      player.fga,
      player.tpm,
      player.tpa,
      player.ftm,
      player.fta,
    ];
    if (
      numericValues.some((value) => !Number.isSafeInteger(value) || value < 0) ||
      (player.started && player.seconds === 0) ||
      player.points !== 2 * player.fgm + player.tpm + player.ftm ||
      player.rebounds !== player.offRebounds + player.defRebounds ||
      player.tpm > player.fgm ||
      player.tpa > player.fga ||
      player.fgm > player.fga ||
      player.ftm > player.fta
    ) {
      throw new Error(
        `Hoop Legacy results: ${gameId} has inconsistent ${side} player totals for ${player.playerId}`,
      );
    }
  }
  if (playerPoints !== teamPoints) {
    throw new Error(`Hoop Legacy results: ${gameId} ${side} player points do not reconcile`);
  }
}

function checkedLegacyGameFacts(raw: HoopLegacyGameFacts): HoopLegacyGameFacts {
  const facts = hoopLegacyGameFactsSchema.parse(raw);
  if (
    facts.teamStats.home.periods.length !== 4 + facts.overtimePeriods ||
    facts.teamStats.away.periods.length !== 4 + facts.overtimePeriods
  ) {
    throw new Error(`Hoop Legacy results: ${facts.fixtureId} has inconsistent period counts`);
  }

  for (const side of ['home', 'away'] as const) {
    const team = facts.teamStats[side];
    const periodPoints = team.periods.reduce((sum, points) => sum + points, 0);
    if (periodPoints !== team.points) {
      throw new Error(
        `Hoop Legacy results: ${facts.fixtureId} ${side} period points do not reconcile with team score`,
      );
    }
    if (facts.outcome === 'forfeit') {
      if (facts.playerStats[side].length > 0) {
        throw new Error(`Hoop Legacy results: ${facts.fixtureId} forfeit has player box stats`);
      }
    } else {
      assertPlayerSideReconciles(facts.fixtureId, side, team.points, facts.playerStats[side]);
    }
  }
  return facts;
}

function checkedPlayoffGame(raw: HoopLegacyPlayoffGameFact): HoopLegacyPlayoffGameFact {
  if (
    raw.gameId.trim().length === 0 ||
    !Number.isSafeInteger(raw.round) ||
    !Number.isSafeInteger(raw.seriesSlot) ||
    !Number.isSafeInteger(raw.gameOrdinal) ||
    raw.gameOrdinal < 1 ||
    raw.gameOrdinal > 7 ||
    raw.homeTeamId === raw.awayTeamId ||
    !Number.isSafeInteger(raw.homePoints) ||
    raw.homePoints < 0 ||
    !Number.isSafeInteger(raw.awayPoints) ||
    raw.awayPoints < 0 ||
    raw.homePoints === raw.awayPoints ||
    !Number.isSafeInteger(raw.overtimePeriods) ||
    raw.overtimePeriods < 0 ||
    raw.overtimePeriods > 8 ||
    raw.winnerTeamId !== (raw.homePoints > raw.awayPoints ? raw.homeTeamId : raw.awayTeamId)
  ) {
    throw new Error(`Hoop Legacy results: invalid playoff game ${raw.gameId}`);
  }
  const allPlayerIds = [...raw.playerStats.home, ...raw.playerStats.away].map(
    (player) => player.playerId,
  );
  const forfeit = raw.playerStats.home.length === 0 && raw.playerStats.away.length === 0;
  if (
    (!forfeit &&
      (raw.playerStats.home.length < 5 ||
        raw.playerStats.home.length > 20 ||
        raw.playerStats.away.length < 5 ||
        raw.playerStats.away.length > 20)) ||
    (forfeit && (raw.playerStats.home.length > 0 || raw.playerStats.away.length > 0)) ||
    new Set(allPlayerIds).size !== allPlayerIds.length
  ) {
    throw new Error(`Hoop Legacy results: ${raw.gameId} has invalid playoff player identities`);
  }
  if (
    raw.teamStats.home.franchiseId !== raw.homeTeamId ||
    raw.teamStats.away.franchiseId !== raw.awayTeamId ||
    raw.teamStats.home.points !== raw.homePoints ||
    raw.teamStats.away.points !== raw.awayPoints
  ) {
    throw new Error(`Hoop Legacy results: ${raw.gameId} playoff team facts do not match the score`);
  }
  for (const side of ['home', 'away'] as const) {
    const team = raw.teamStats[side];
    const periodPoints = team.periods.reduce((sum, points) => sum + points, 0);
    if (
      !Number.isSafeInteger(team.points) ||
      team.points < 0 ||
      !Number.isSafeInteger(team.possessions) ||
      team.possessions < 0 ||
      team.periods.length !== 4 + raw.overtimePeriods ||
      team.periods.some((points) => !Number.isSafeInteger(points) || points < 0) ||
      periodPoints !== team.points
    ) {
      throw new Error(`Hoop Legacy results: ${raw.gameId} playoff periods do not reconcile`);
    }
    if (!forfeit) {
      assertPlayerSideReconciles(raw.gameId, side, team.points, raw.playerStats[side]);
    }
  }
  return raw;
}

/**
 * Checks the compact, committed regular-season facts before deriving any record
 * or career totals. Box totals must reconcile with the recorded team score.
 */
export function assertHoopLegacyGameFactsAccounted(
  facts: HoopLegacyGameFacts,
): HoopLegacyGameFacts {
  return checkedLegacyGameFacts(facts);
}

/** Checks a compact playoff box before it contributes to a series or career summary. */
export function assertHoopLegacyPlayoffGameFactAccounted(
  facts: HoopLegacyPlayoffGameFact,
): HoopLegacyPlayoffGameFact {
  return checkedPlayoffGame(facts);
}

/** Builds regular-season and playoff counting totals from the durable game boxes. */
export function buildHoopLegacyPlayerCareerSummary(input: {
  readonly playerId: string;
  readonly regularSeasonGames: readonly HoopLegacyGameFacts[];
  readonly playoffGames?: readonly HoopLegacyPlayoffGameFact[];
}): HoopLegacyPlayerCareerSummary {
  if (input.playerId.trim().length === 0) {
    throw new Error('Hoop Legacy results: player id must not be empty');
  }

  const seasonTotals = new Map<
    HoopLegacyGameFacts['seasonKey'],
    { regularSeason: HoopLegacyPlayerTotals; playoffs: HoopLegacyPlayerTotals }
  >();
  const getSeason = (seasonKey: HoopLegacyGameFacts['seasonKey']) => {
    let totals = seasonTotals.get(seasonKey);
    if (totals === undefined) {
      totals = {
        regularSeason: emptyHoopLegacyPlayerTotals(),
        playoffs: emptyHoopLegacyPlayerTotals(),
      };
      seasonTotals.set(seasonKey, totals);
    }
    return totals;
  };

  const regularIds = new Set<string>();
  for (const raw of input.regularSeasonGames) {
    const game = checkedLegacyGameFacts(raw);
    if (regularIds.has(game.fixtureId)) {
      throw new Error(`Hoop Legacy results: duplicate regular-season game ${game.fixtureId}`);
    }
    regularIds.add(game.fixtureId);
    if (sidePlayerLine(game.playerStats, input.playerId) !== undefined) {
      const totals = getSeason(game.seasonKey);
      totals.regularSeason = addHoopLegacyPlayerTotals(
        totals.regularSeason,
        hoopLegacyGamePlayerTotals(game, input.playerId),
      );
    }
  }
  const playoffIds = new Set<string>();
  for (const raw of input.playoffGames ?? []) {
    const game = checkedPlayoffGame(raw);
    if (playoffIds.has(game.gameId)) {
      throw new Error(`Hoop Legacy results: duplicate playoff game ${game.gameId}`);
    }
    playoffIds.add(game.gameId);
    if (sidePlayerLine(game.playerStats, input.playerId) !== undefined) {
      const totals = getSeason(game.seasonKey);
      totals.playoffs = addHoopLegacyPlayerTotals(
        totals.playoffs,
        hoopLegacyGamePlayerTotals(game, input.playerId),
      );
    }
  }

  const seasons = [...seasonTotals.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([seasonKey, split]) => ({
      seasonKey,
      regularSeason: split.regularSeason,
      playoffs: split.playoffs,
      totals: addHoopLegacyPlayerTotals(split.regularSeason, split.playoffs),
    }));
  const regularSeason = seasons.reduce(
    (totals, season) => addHoopLegacyPlayerTotals(totals, season.regularSeason),
    emptyHoopLegacyPlayerTotals(),
  );
  const playoffs = seasons.reduce(
    (totals, season) => addHoopLegacyPlayerTotals(totals, season.playoffs),
    emptyHoopLegacyPlayerTotals(),
  );
  return {
    playerId: input.playerId,
    seasons,
    regularSeason,
    playoffs,
    totals: addHoopLegacyPlayerTotals(regularSeason, playoffs),
  };
}

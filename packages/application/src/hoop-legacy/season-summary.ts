import {
  HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
  franchiseIdSchema,
  hoopLegacySeasonSummarySchema,
  idSchema,
  seasonDigestHex,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayerSeasonSummary,
  type HoopLegacyPlayerTotals,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacySeasonSummary,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  buildHoopLegacyPlayerCareerSummary,
  buildHoopLegacySeasonAwards,
  type HoopLegacyPlayerTotals as EnginePlayerTotals,
  type HoopLegacyPlayoffGameFact,
  type HoopLegacyPostseason,
} from '@hoop-rush/engine';
import { hoopLegacyLeagueFieldOf, hoopLegacyLiveRosterPlayers } from './game.ts';
import { hoopLegacyControlledPlacement } from './season-game.ts';

function zeroTotals(): HoopLegacyPlayerTotals {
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

function totalsOf(totals: EnginePlayerTotals | undefined): HoopLegacyPlayerTotals {
  return totals === undefined ? zeroTotals() : { ...totals };
}

function runnerUpOf(postseason: HoopLegacyPostseason): string {
  const finals = postseason.series.find((series) => series.round === 4);
  if (finals === undefined) throw new Error('hoop legacy: the postseason has no Finals series');
  const champion = postseason.championTeamId;
  if (champion === null) throw new Error('hoop legacy: the postseason has no champion');
  return finals.highTeamId === champion ? finals.lowTeamId : finals.highTeamId;
}

function playoffRecordOf(
  franchiseId: string,
  playoffGames: readonly HoopLegacyPlayoffGameFacts[],
): { readonly playoffWins: number; readonly playoffLosses: number } {
  let playoffWins = 0;
  let playoffLosses = 0;
  for (const game of playoffGames) {
    if (game.homeFranchiseId !== franchiseId && game.awayFranchiseId !== franchiseId) continue;
    if (game.winnerFranchiseId === franchiseId) playoffWins += 1;
    else playoffLosses += 1;
  }
  return { playoffWins, playoffLosses };
}

function toEnginePlayoffFact(facts: HoopLegacyPlayoffGameFacts): HoopLegacyPlayoffGameFact {
  return {
    gameId: facts.gameId,
    seasonKey: facts.seasonKey,
    round: facts.round,
    seriesSlot: facts.seriesSlot,
    gameOrdinal: facts.gameOrdinal,
    homeTeamId: facts.homeFranchiseId,
    awayTeamId: facts.awayFranchiseId,
    homePoints: facts.homePoints,
    awayPoints: facts.awayPoints,
    winnerTeamId: facts.winnerFranchiseId,
    overtimePeriods: facts.overtimePeriods,
    teamStats: facts.teamStats,
    playerStats: facts.playerStats,
  };
}

function controlledPlayerSummaryOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly regularSeasonGames: readonly HoopLegacyGameFacts[];
  readonly playoffGames: readonly HoopLegacyPlayoffGameFacts[];
}): HoopLegacyPlayerSeasonSummary | null {
  const controlled = hoopLegacyControlledPlacement(input.universe);
  if (controlled === null) return null;
  const roster = hoopLegacyLiveRosterPlayers(input.universe, controlled.franchiseId);
  const player = roster.find((candidate) => candidate.playerId === controlled.playerId);
  if (player === undefined) {
    throw new Error('hoop legacy: the controlled player is missing from the live roster');
  }
  const career = buildHoopLegacyPlayerCareerSummary({
    playerId: controlled.playerId,
    regularSeasonGames: input.regularSeasonGames,
    playoffGames: input.playoffGames.map(toEnginePlayoffFact),
  });
  const season = career.seasons.find((entry) => entry.seasonKey === input.universe.seasonKey);
  return {
    playerId: controlled.playerId,
    displayName: player.displayName,
    franchiseId: franchiseIdSchema.parse(controlled.franchiseId),
    role: controlled.role,
    seasonKey: input.universe.seasonKey,
    regularSeason: totalsOf(season?.regularSeason),
    playoffs: totalsOf(season?.playoffs),
    totals: totalsOf(season?.totals),
    career: {
      regularSeason: totalsOf(career.regularSeason),
      playoffs: totalsOf(career.playoffs),
      totals: totalsOf(career.totals),
    },
  };
}

function controlledPlayerSummaryOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly regularSeasonGames: readonly HoopLegacyGameFacts[];
  readonly playoffGames: readonly HoopLegacyPlayoffGameFacts[];
}): HoopLegacyPlayerSeasonSummary | null {
  const controlled = hoopLegacyControlledPlacement(input.universe);
  if (controlled === null) return null;
  const roster = hoopLegacyLiveRosterPlayers(input.universe, controlled.franchiseId);
  const player = roster.find((candidate) => candidate.playerId === controlled.playerId);
  if (player === undefined) {
    throw new Error('hoop legacy: the controlled player is missing from the live roster');
  }
  const career = buildHoopLegacyPlayerCareerSummary({
    playerId: controlled.playerId,
    regularSeasonGames: input.regularSeasonGames,
    playoffGames: input.playoffGames.map(toEnginePlayoffFact),
  });
  const season = career.seasons.find((entry) => entry.seasonKey === input.universe.seasonKey);
  return {
    playerId: controlled.playerId,
    displayName: player.displayName,
    franchiseId: franchiseIdSchema.parse(controlled.franchiseId),
    role: controlled.role,
    seasonKey: input.universe.seasonKey,
    regularSeason: totalsOf(season?.regularSeason),
    playoffs: totalsOf(season?.playoffs),
    totals: totalsOf(season?.totals),
    career: {
      regularSeason: totalsOf(career.regularSeason),
      playoffs: totalsOf(career.playoffs),
      totals: totalsOf(career.totals),
    },
  };
}

/**
 * Derives the controlled athlete's current-season stat line from committed
 * boxes. The season summary and the career home share this one calculation, so
 * both read the same totals. The caller scopes the facts: the durable recap
 * reads the whole league, while the career home reads only the controlled
 * franchise's committed games in the saved season.
 *
 * The player ID is the only accumulator key, so a franchise change inside the
 * season keeps one line, and the regular-season and playoff splits stay
 * separate. A new season starts at zero because the caller only supplies the
 * saved season's facts.
 */
export function buildHoopLegacySeasonStatLine(input: {
  readonly universe: HoopLegacyUniverse;
  readonly regularSeasonGames: readonly HoopLegacyGameFacts[];
  readonly playoffGames: readonly HoopLegacyPlayoffGameFacts[];
}): HoopLegacyPlayerSeasonSummary | null {
  return controlledPlayerSummaryOf(input);
}

/**
 * Builds the durable season recap from committed facts only: standings,
 * awards, the controlled athlete's season and career totals, and the
 * controlled franchise's record. Derived interpretations stay in this record
 * so later seasons can recompute them without touching historical facts.
 */
export function buildHoopLegacySeasonSummary(input: {
  readonly universe: HoopLegacyUniverse;
  readonly regularSeasonGames: readonly HoopLegacyGameFacts[];
  readonly playoffGames: readonly HoopLegacyPlayoffGameFacts[];
  readonly postseason: HoopLegacyPostseason;
  readonly completedAtIso: string;
}): HoopLegacySeasonSummary {
  const championFranchiseId = input.postseason.championTeamId;
  if (championFranchiseId === null) {
    throw new Error('hoop legacy: cannot summarize a season without a champion');
  }
  const runnerUpFranchiseId = runnerUpOf(input.postseason);
  const field = hoopLegacyLeagueFieldOf(input.universe.pinnedRoster);
  const teams = field.map((team) => ({
    teamId: team.teamId,
    displayName: team.displayName,
    roster: hoopLegacyLiveRosterPlayers(input.universe, team.teamId),
  }));
  const controlled = hoopLegacyControlledPlacement(input.universe);
  const standingsRow =
    controlled === null
      ? null
      : ([...input.postseason.standings.west, ...input.postseason.standings.east].find(
          (row) => row.teamId === controlled.franchiseId,
        ) ?? null);
  const teamRecord =
    controlled === null || standingsRow === null
      ? null
      : {
          franchiseId: franchiseIdSchema.parse(controlled.franchiseId),
          wins: standingsRow.wins,
          losses: standingsRow.losses,
          seed: standingsRow.seed,
          qualified: standingsRow.qualified,
          ...playoffRecordOf(controlled.franchiseId, input.playoffGames),
        };
  const summaryId = idSchema.parse(
    `hl-season-summary-${seasonDigestHex(
      `hoop-legacy-season-summary-v1\u0000${input.universe.universeId}\u0000${input.universe.seasonKey}`,
    )}`,
  );
  return hoopLegacySeasonSummarySchema.parse({
    schemaVersion: HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
    summaryId,
    universeId: input.universe.universeId,
    seasonKey: input.universe.seasonKey,
    completedAtIso: input.completedAtIso,
    championFranchiseId,
    runnerUpFranchiseId,
    standings: input.postseason.standings,
    awards: buildHoopLegacySeasonAwards({
      teams,
      regularSeasonGames: input.regularSeasonGames,
      playoffSeries: input.postseason.series,
      standings: input.postseason.standings,
      championTeamId: championFranchiseId,
    }),
    controlledPlayer: controlledPlayerSummaryOf({
      universe: input.universe,
      regularSeasonGames: input.regularSeasonGames,
      playoffGames: input.playoffGames,
    }),
    teamRecord,
  });
}

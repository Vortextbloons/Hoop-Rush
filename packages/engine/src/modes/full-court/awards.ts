import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  NBA_PLAYOFF_ROUNDS,
  type FullCourtHistorySeasonFacts,
  type FullCourtPlayerGameStats,
  type FullCourtPlayoffScore,
  type FullCourtSeasonScore,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  addCountingStats,
  countingStatsOf,
  emptyCountingStats,
  trueShootingPct as canonicalTrueShootingPct,
  type CountingStats,
  type MutableCountingStats,
} from '../../league/player-stats.ts';
import { gameScore } from '../../challenge/league-value.ts';
import { round1 } from '../../domain/math.ts';
import { forEachFullCourtPlayerStatLine } from './report.ts';
import type { FullCourtStandings } from './standings.ts';

export interface FullCourtAwardsTeamInput {
  readonly teamId: string;
  readonly displayName: string;
  readonly roster: readonly SimulationPlayer[];
}

export interface FullCourtPlayerSeasonRow extends CountingStats {
  readonly playerId: string;
  readonly playerVersionId?: string;
  readonly displayName: string;
  readonly positions: readonly string[];
  readonly teamId: string;
  readonly teamName: string;
  readonly games: number;
  readonly starts: number;
  readonly minutes: number;
  readonly mpg: number;
  readonly ppg: number;
  readonly rpg: number;
  readonly apg: number;
  readonly spg: number;
  readonly bpg: number;
  readonly topg: number;
  readonly tpmPg: number;
  readonly fgPct: number | null;
  readonly tpPct: number | null;
  readonly ftPct: number | null;
  readonly tsPct: number | null;
  /** Hollinger-style per-game Game Score average for deterministic ranking. */
  readonly gameScorePg: number;
}

export interface FullCourtAwardCandidate {
  readonly player: FullCourtPlayerSeasonRow;
  readonly score: number;
  readonly summary: string;
}

export interface FullCourtAwardResult {
  readonly id: 'mvp' | 'dpoy' | 'sixth-man' | 'scoring-champ' | 'finals-mvp';
  readonly title: string;
  readonly subtitle: string;
  readonly winner: FullCourtAwardCandidate | null;
  readonly finalists: readonly FullCourtAwardCandidate[];
}

export interface FullCourtLeagueLeaders {
  readonly scoring: readonly FullCourtPlayerSeasonRow[];
  readonly rebounding: readonly FullCourtPlayerSeasonRow[];
  readonly assists: readonly FullCourtPlayerSeasonRow[];
  readonly steals: readonly FullCourtPlayerSeasonRow[];
  readonly blocks: readonly FullCourtPlayerSeasonRow[];
  readonly threes: readonly FullCourtPlayerSeasonRow[];
}

export interface FullCourtAwardsBoard {
  readonly regularComplete: boolean;
  readonly hasPlayerStats: boolean;
  readonly playerRows: readonly FullCourtPlayerSeasonRow[];
  readonly mvp: FullCourtAwardResult;
  readonly dpoy: FullCourtAwardResult;
  readonly sixthMan: FullCourtAwardResult;
  readonly scoringChamp: FullCourtAwardResult;
  readonly finalsMvp: FullCourtAwardResult;
  readonly allLeagueFirst: readonly FullCourtPlayerSeasonRow[];
  readonly allLeagueSecond: readonly FullCourtPlayerSeasonRow[];
  readonly leaders: FullCourtLeagueLeaders;
}

interface PlayerAccumulator extends MutableCountingStats {
  readonly player: SimulationPlayer;
  readonly teamId: string;
  readonly teamName: string;
  games: number;
  starts: number;
  seconds: number;
}

function keyOf(teamId: string, playerId: string): string {
  return `${teamId}::${playerId}`;
}

function roundTenth(value: number): number {
  const rounded = round1(value);
  return Object.is(rounded, -0) ? 0 : rounded;
}

function pctOf(made: number, attempted: number): number | null {
  if (attempted <= 0) return null;
  return roundTenth((made / attempted) * 100);
}

function trueShootingPct(points: number, fga: number, fta: number): number | null {
  const denom = 2 * (fga + 0.44 * fta);
  if (denom <= 0) return null;
  return roundTenth(canonicalTrueShootingPct(points, fga, fta) * 100);
}

function toRow(acc: PlayerAccumulator): FullCourtPlayerSeasonRow {
  const gp = Math.max(1, acc.games);
  const minutes = acc.seconds / 60;
  const totalGameScore = gameScore({
    points: acc.points,
    fieldGoals: { made: acc.fgm, attempted: acc.fga },
    freeThrows: { made: acc.ftm, attempted: acc.fta },
    rebounds: { offensive: acc.offRebounds, defensive: acc.defRebounds },
    steals: acc.steals,
    assists: acc.assists,
    blocks: acc.blocks,
    fouls: acc.fouls,
    turnovers: acc.turnovers,
  });
  return {
    playerId: acc.player.playerId,
    ...(acc.player.playerVersionId === undefined
      ? {}
      : { playerVersionId: acc.player.playerVersionId }),
    displayName: acc.player.displayName,
    positions: acc.player.positions,
    teamId: acc.teamId,
    teamName: acc.teamName,
    games: acc.games,
    starts: acc.starts,
    minutes: roundTenth(minutes),
    mpg: acc.games === 0 ? 0 : roundTenth(minutes / gp),
    ppg: acc.games === 0 ? 0 : roundTenth(acc.points / gp),
    rpg: acc.games === 0 ? 0 : roundTenth(acc.rebounds / gp),
    apg: acc.games === 0 ? 0 : roundTenth(acc.assists / gp),
    spg: acc.games === 0 ? 0 : roundTenth(acc.steals / gp),
    bpg: acc.games === 0 ? 0 : roundTenth(acc.blocks / gp),
    topg: acc.games === 0 ? 0 : roundTenth(acc.turnovers / gp),
    tpmPg: acc.games === 0 ? 0 : roundTenth(acc.tpm / gp),
    fgPct: pctOf(acc.fgm, acc.fga),
    tpPct: pctOf(acc.tpm, acc.tpa),
    ftPct: pctOf(acc.ftm, acc.fta),
    tsPct: trueShootingPct(acc.points, acc.fga, acc.fta),
    ...countingStatsOf(acc),
    gameScorePg: acc.games === 0 ? 0 : roundTenth(totalGameScore / gp),
  };
}

function addStatLine(acc: PlayerAccumulator, line: FullCourtPlayerGameStats): void {
  if (line.seconds <= 0 && line.points === 0) return;
  acc.games += 1;
  if (line.started) acc.starts += 1;
  acc.seconds += line.seconds;
  addCountingStats(acc, line);
}

type ScoreLike = Pick<FullCourtSeasonScore, 'homeTeamId' | 'awayTeamId' | 'outcome'>;

export function buildFullCourtPlayerSeasonStats(input: {
  readonly teams: readonly FullCourtAwardsTeamInput[];
  readonly scores: readonly ScoreLike[];
}): FullCourtPlayerSeasonRow[] {
  const accumulators = new Map<string, PlayerAccumulator>();

  for (const team of input.teams) {
    for (const player of team.roster) {
      accumulators.set(keyOf(team.teamId, player.playerId), {
        player,
        teamId: team.teamId,
        teamName: team.displayName,
        games: 0,
        starts: 0,
        seconds: 0,
        ...emptyCountingStats(),
      });
    }
  }

  const recordLine = (teamId: string, line: FullCourtPlayerGameStats): void => {
    const acc = accumulators.get(keyOf(teamId, line.playerId));
    if (acc === undefined) return;
    addStatLine(acc, line);
  };

  for (const score of input.scores) {
    forEachFullCourtPlayerStatLine(score, recordLine);
  }

  return [...accumulators.values()]
    .map(toRow)
    .sort(
      (a, b) =>
        b.ppg - a.ppg || b.gameScorePg - a.gameScorePg || a.playerId.localeCompare(b.playerId),
    );
}

function rankCandidates(
  rows: readonly FullCourtPlayerSeasonRow[],
  scoreOf: (row: FullCourtPlayerSeasonRow) => number,
  summaryOf: (row: FullCourtPlayerSeasonRow) => string,
  limit = 3,
): FullCourtAwardCandidate[] {
  return [...rows]
    .map((player) => ({
      player,
      score: roundTenth(scoreOf(player)),
      summary: summaryOf(player),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.player.gameScorePg - a.player.gameScorePg ||
        a.player.playerId.localeCompare(b.player.playerId),
    )
    .slice(0, limit);
}

function topLeaders(
  rows: readonly FullCourtPlayerSeasonRow[],
  metric: (row: FullCourtPlayerSeasonRow) => number,
  limit = 5,
): FullCourtPlayerSeasonRow[] {
  return [...rows]
    .sort(
      (a, b) => metric(b) - metric(a) || b.games - a.games || a.playerId.localeCompare(b.playerId),
    )
    .slice(0, limit);
}

interface SeasonAwardInput {
  readonly teams: readonly FullCourtAwardsTeamInput[];
  readonly regularScores: readonly FullCourtSeasonScore[];
  readonly standings: FullCourtStandings;
}

function seasonAwardStats(input: SeasonAwardInput) {
  const rows = buildFullCourtPlayerSeasonStats({
    teams: input.teams,
    scores: input.regularScores,
  });
  const activeRows = rows.filter((row) => row.games > 0);
  const hasPlayerStats = activeRows.length > 0;

  const standingsByTeam = new Map(
    [...input.standings.west, ...input.standings.east].map((row) => [row.teamId, row]),
  );
  const maxGames = Math.max(1, ...activeRows.map((row) => row.games));
  const minQualifiedGames = Math.max(1, Math.floor(maxGames * 0.55));
  const qualified = activeRows.filter((row) => row.games >= minQualifiedGames && row.mpg >= 14);
  const pool = qualified.length > 0 ? qualified : activeRows;

  const stats = {
    hasPlayerStats,
    playerRows: rows,
    leaders: {
      scoring: topLeaders(pool, (row) => row.ppg),
      rebounding: topLeaders(pool, (row) => row.rpg),
      assists: topLeaders(pool, (row) => row.apg),
      steals: topLeaders(pool, (row) => row.spg),
      blocks: topLeaders(pool, (row) => row.bpg),
      threes: topLeaders(pool, (row) => row.tpmPg),
    },
  };
  return { stats, pool, activeRows, standingsByTeam };
}

function allLeagueTeams({ pool, standingsByTeam }: ReturnType<typeof seasonAwardStats>) {
  const allLeagueRanked = rankCandidates(
    pool,
    (row) => {
      const team = standingsByTeam.get(row.teamId);
      const winPct = team === undefined ? 0.5 : team.wins / Math.max(1, team.wins + team.losses);
      return row.gameScorePg * 1.4 + winPct * 12;
    },
    (row) => `${row.ppg.toFixed(1)} PPG`,
    10,
  ).map((candidate) => candidate.player);
  return {
    allLeagueFirst: allLeagueRanked.slice(0, 5),
    allLeagueSecond: allLeagueRanked.slice(5, 10),
  };
}

export function restoreFullCourtAwards(
  { teams, standings, awards }: Pick<FullCourtHistorySeasonFacts, 'teams' | 'standings' | 'awards'>,
  regularScores: readonly FullCourtSeasonScore[],
): FullCourtAwardsBoard {
  const season = seasonAwardStats({ teams, standings, regularScores });
  const { allLeagueFirst, allLeagueSecond } = awards;
  // Earlier archives saved the five individual ballots only.
  const selections =
    allLeagueFirst === undefined || allLeagueSecond === undefined
      ? allLeagueTeams(season)
      : { allLeagueFirst, allLeagueSecond };
  return { ...season.stats, ...awards, ...selections, regularComplete: true };
}

export function buildFullCourtAwards(
  input: SeasonAwardInput & {
    readonly completedSlots: number;
    readonly playoffGames?: readonly FullCourtPlayoffScore[];
    readonly championTeamId?: string | null;
  },
): FullCourtAwardsBoard {
  const regularComplete = input.completedSlots >= NBA_REGULAR_SEASON_GAMES_PER_TEAM;
  const season = seasonAwardStats(input);
  const { pool, activeRows, standingsByTeam } = season;
  const playerByTeamAndId = new Map<string, SimulationPlayer>();
  for (const team of input.teams) {
    for (const player of team.roster) {
      playerByTeamAndId.set(keyOf(team.teamId, player.playerId), player);
    }
  }

  const mvpCandidates = rankCandidates(
    pool,
    (row) => {
      const team = standingsByTeam.get(row.teamId);
      const winPct = team === undefined ? 0.5 : team.wins / Math.max(1, team.wins + team.losses);
      const tsBonus = row.tsPct === null ? 0 : (row.tsPct - 54) * 0.25;
      return row.gameScorePg * 1.45 + winPct * 18 + tsBonus;
    },
    (row) => `${row.ppg.toFixed(1)} PPG · ${row.rpg.toFixed(1)} RPG · ${row.apg.toFixed(1)} APG`,
  );

  const dpoyCandidates = rankCandidates(
    pool,
    (row) => {
      const team = standingsByTeam.get(row.teamId);
      const winPct = team === undefined ? 0.5 : team.wins / Math.max(1, team.wins + team.losses);
      const simPlayer = playerByTeamAndId.get(keyOf(row.teamId, row.playerId));
      const defRating =
        simPlayer === undefined
          ? 70
          : (simPlayer.ratings.perimeterDefense + simPlayer.ratings.interiorDefense) / 2;
      const defRebPg = row.defRebounds / Math.max(1, row.games);
      return row.spg * 4.5 + row.bpg * 4.5 + defRebPg * 0.8 + defRating * 0.14 + winPct * 6;
    },
    (row) => `${row.spg.toFixed(1)} SPG · ${row.bpg.toFixed(1)} BPG · ${row.rpg.toFixed(1)} RPG`,
  );

  /**
   * Sixth Man honors a bench role, so a candidate must start fewer than half his games.
   * The stored start flag can drift from the rotation that produced it (a mis-flagged or
   * legacy season reports starts: false for everyone), which let a team's best player win
   * the award. A candidate therefore also has to sit outside his own team's two heaviest
   * minute loads: those are the franchise cornerstones, never bench sparks.
   */
  const minutesByTeam = new Map<string, number[]>();
  for (const row of activeRows) {
    const minutes = minutesByTeam.get(row.teamId);
    if (minutes === undefined) minutesByTeam.set(row.teamId, [row.mpg]);
    else minutes.push(row.mpg);
  }
  const benchEligible = (row: FullCourtPlayerSeasonRow): boolean => {
    if (row.starts / Math.max(1, row.games) >= 0.5) return false;
    const teammates = minutesByTeam.get(row.teamId) ?? [];
    // A roster shorter than a starting five has no bench to speak of.
    if (teammates.length < 5) return true;
    const secondHeaviest = [...teammates].sort((left, right) => right - left)[1];
    return secondHeaviest === undefined || row.mpg < secondHeaviest;
  };
  const sixthManStartsOnly = pool.filter((row) => row.starts / Math.max(1, row.games) < 0.5);
  const sixthManGuarded = pool.filter(benchEligible);
  // Keep the award populated if a season's minutes are too flat to separate a top two.
  const sixthManPool = sixthManGuarded.length > 0 ? sixthManGuarded : sixthManStartsOnly;
  const sixthManCandidates = rankCandidates(
    sixthManPool,
    (row) => {
      const team = standingsByTeam.get(row.teamId);
      const winPct = team === undefined ? 0.5 : team.wins / Math.max(1, team.wins + team.losses);
      return row.ppg * 1.15 + row.apg * 0.8 + row.rpg * 0.5 + row.gameScorePg * 0.6 + winPct * 5;
    },
    (row) => `${row.ppg.toFixed(1)} PPG · ${row.apg.toFixed(1)} APG off the bench`,
  );

  const scoringChampCandidates = rankCandidates(
    pool,
    (row) => row.ppg,
    (row) => `${row.ppg.toFixed(1)} PPG (${row.tsPct?.toFixed(1) ?? '—'}% TS)`,
  );

  let finalsMvpCandidates: FullCourtAwardCandidate[] = [];
  if (input.championTeamId && input.playoffGames && input.playoffGames.length > 0) {
    const finalsPrefix = `fcp-${String(NBA_PLAYOFF_ROUNDS)}-`;
    const finalsGames = input.playoffGames.filter((game) => game.gameId.startsWith(finalsPrefix));
    const championTeam = input.teams.find((team) => team.teamId === input.championTeamId);
    if (championTeam !== undefined && finalsGames.length > 0) {
      const finalsRows = buildFullCourtPlayerSeasonStats({
        teams: [championTeam],
        scores: finalsGames,
      }).filter((row) => row.games > 0);
      finalsMvpCandidates = rankCandidates(
        finalsRows,
        (row) => row.gameScorePg * 1.5 + row.ppg * 0.35,
        (row) =>
          `${row.ppg.toFixed(1)} PPG · ${row.rpg.toFixed(1)} RPG · ${row.apg.toFixed(1)} APG in Finals`,
      );
    }
  }

  return {
    regularComplete,
    ...season.stats,
    mvp: {
      id: 'mvp',
      title: 'Most Valuable Player',
      subtitle: regularComplete ? 'Regular season MVP' : 'Live MVP race',
      winner: mvpCandidates[0] ?? null,
      finalists: mvpCandidates,
    },
    dpoy: {
      id: 'dpoy',
      title: 'Defensive Player of the Year',
      subtitle: regularComplete ? 'Top two-way stopper' : 'Live DPOY race',
      winner: dpoyCandidates[0] ?? null,
      finalists: dpoyCandidates,
    },
    sixthMan: {
      id: 'sixth-man',
      title: 'Sixth Man of the Year',
      subtitle: regularComplete ? 'Top bench spark' : 'Live Sixth Man race',
      winner: sixthManCandidates[0] ?? null,
      finalists: sixthManCandidates,
    },
    scoringChamp: {
      id: 'scoring-champ',
      title: 'Scoring Champion',
      subtitle: regularComplete ? 'Points per game leader' : 'Scoring race',
      winner: scoringChampCandidates[0] ?? null,
      finalists: scoringChampCandidates,
    },
    finalsMvp: {
      id: 'finals-mvp',
      title: 'Finals MVP',
      subtitle: input.championTeamId ? 'Championship series MVP' : 'Awarded after the Finals',
      winner: finalsMvpCandidates[0] ?? null,
      finalists: finalsMvpCandidates,
    },
    ...allLeagueTeams(season),
  };
}

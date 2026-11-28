import {
  CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
  CAP_RUSH_PLAYOFF_ROUNDS,
  CAP_RUSH_SERIES_WINS,
  FULL_COURT_ACHIEVEMENT_IDS,
  FULL_COURT_CAP_LINE_DOLLARS,
  FULL_COURT_FIRST_APRON_DOLLARS,
  type FullCourtAchievementFacts,
  type FullCourtAchievementId,
  type FullCourtAchievementUnlock,
  type FullCourtCoachingPlan,
  type FullCourtDraftState,
  type FullCourtGameLineups,
  type FullCourtPlayerGameStats,
  type FullCourtSeasonScore,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import type { FullCourtAwardsBoard, FullCourtPlayerSeasonRow } from './awards.ts';
import { fullCourtLineupKey } from './report.ts';
import type {
  FullCourtPostseasonUserOutcome,
  FullCourtSeasonBenchSummary,
  FullCourtSeasonRegularSummary,
  FullCourtSeasonStatsSummary,
  FullCourtSeriesFacts,
} from './report-season.ts';
import type { FullCourtPlayoffSeeds, FullCourtStandings } from './standings.ts';

/**
 * Pure Full Court achievement evaluation.
 *
 * Every fact comes from a completed run's saved scores, draft, coaching plan,
 * standings, awards, or the compact achievement facts stored beside a score.
 * The evaluator never simulates, reads storage, or uses clocks.
 *
 * Pinned definitions:
 * - A regular-season average uses players with at least 41 games played.
 * - The starting five is the saved coaching rotation, or the five players with
 *   the most starts when a legacy plan has no rotation.
 * - Rotation players are the top eight by regular-season minutes.
 * - "Custom unit" means a unit explicitly named in the coaching plan.
 * - Forfeits count for records and series outcomes, but never for per-game
 *   stats, lineups, injuries, or "played game" conditions.
 * - Injury achievements require the run to have injury profiles enabled.
 * - The Grand Slam is team-level: the user's team owns all four award winners.
 */

const MIN_REGULAR_GAMES = Math.floor(CAP_RUSH_CONFERENCE_GAMES_PER_TEAM / 2);
const MINUTES_FOR_SECONDS = 60;
const CENTERLESS_SECONDS = 12 * MINUTES_FOR_SECONDS;
const SECOND_UNIT_POINTS = 45;
const THIRTY_MILLION_DOLLARS = 30_000_000;

type Side = 'home' | 'away';

export interface FullCourtAchievementTeam {
  readonly teamId: string;
  readonly displayName: string;
  readonly roster: readonly SimulationPlayer[];
}

export interface FullCourtAchievementInput {
  readonly draft: FullCourtDraftState;
  readonly coaching: FullCourtCoachingPlan;
  readonly teams: readonly FullCourtAchievementTeam[];
  readonly userTeamId: string;
  readonly regularScores: readonly FullCourtSeasonScore[];
  readonly series: readonly FullCourtSeriesFacts[];
  readonly standings: FullCourtStandings;
  readonly seeds: FullCourtPlayoffSeeds;
  readonly awards: FullCourtAwardsBoard;
  readonly seasonStats: FullCourtSeasonStatsSummary;
  readonly regularSeason: FullCourtSeasonRegularSummary;
  readonly bench: FullCourtSeasonBenchSummary | null;
  readonly championTeamId: string | null;
  readonly userOutcome: FullCourtPostseasonUserOutcome;
  readonly injuriesEnabled: boolean;
}

interface UserGame {
  readonly gameId: string;
  readonly gameNumber: number;
  readonly slot: number | null;
  readonly phase: 'regular' | 'playoffs';
  readonly round: number | null;
  readonly seriesId: string | null;
  readonly seriesOrdinal: number | null;
  readonly side: Side;
  readonly won: boolean;
  readonly played: boolean;
  readonly teamPoints: number;
  readonly opponentPoints: number;
  readonly playerStats: readonly FullCourtPlayerGameStats[];
  readonly benchPoints: number | null;
  readonly facts: FullCourtAchievementFacts | undefined;
  readonly lineups: FullCourtGameLineups | undefined;
}

interface UserSeries {
  readonly seriesId: string;
  readonly round: number;
  readonly highTeamId: string;
  readonly lowTeamId: string;
  readonly opponentTeamId: string;
  readonly games: readonly UserGame[];
  readonly userWins: number;
  readonly opponentWins: number;
  readonly won: boolean;
  readonly finals: boolean;
}

interface LeagueTeamTotals {
  games: number;
  pointsFor: number;
  pointsAgainst: number;
  assists: number;
  blocks: number;
  possessionsFor: number;
  possessionsAgainst: number;
  possessionsComplete: boolean;
  statsComplete: boolean;
}

function userSideOf(homeTeamId: string, awayTeamId: string, userTeamId: string): Side | null {
  if (homeTeamId === userTeamId) return 'home';
  if (awayTeamId === userTeamId) return 'away';
  return null;
}

function winnerOf(outcome: FullCourtSeasonScore['outcome']) {
  if (outcome.kind === 'played') {
    return outcome.homePoints > outcome.awayPoints ? 'home' : 'away';
  }
  if (outcome.losingSides.length === 2) return null;
  return outcome.losingSides[0] === 'home' ? 'away' : 'home';
}

function teamPointsOf(outcome: FullCourtSeasonScore['outcome'], side: Side): number {
  if (outcome.kind !== 'played') return 0;
  return side === 'home' ? outcome.homePoints : outcome.awayPoints;
}

function opponentPointsOf(outcome: FullCourtSeasonScore['outcome'], side: Side): number {
  if (outcome.kind !== 'played') return 0;
  return side === 'home' ? outcome.awayPoints : outcome.homePoints;
}

function playerStatsOf(
  outcome: FullCourtSeasonScore['outcome'],
  side: Side,
): readonly FullCourtPlayerGameStats[] {
  if (outcome.kind !== 'played' || outcome.playerStats === undefined) return [];
  return outcome.playerStats[side];
}

function benchPointsOf(outcome: FullCourtSeasonScore['outcome'], side: Side): number | null {
  if (outcome.kind !== 'played' || outcome.benchPoints === undefined) return null;
  return outcome.benchPoints[side];
}

function factsOf(outcome: FullCourtSeasonScore['outcome']): FullCourtAchievementFacts | undefined {
  return outcome.kind === 'played' ? outcome.achievementFacts : undefined;
}

function lineupsOf(outcome: FullCourtSeasonScore['outcome']): FullCourtGameLineups | undefined {
  return outcome.kind === 'played' ? outcome.lineups : undefined;
}

function toUserGame(
  gameId: string,
  gameNumber: number,
  slot: number | null,
  phase: 'regular' | 'playoffs',
  round: number | null,
  seriesId: string | null,
  seriesOrdinal: number | null,
  homeTeamId: string,
  awayTeamId: string,
  outcome: FullCourtSeasonScore['outcome'],
  userTeamId: string,
): UserGame | null {
  const side = userSideOf(homeTeamId, awayTeamId, userTeamId);
  if (side === null) return null;
  return {
    gameId,
    gameNumber,
    slot,
    phase,
    round,
    seriesId,
    seriesOrdinal,
    side,
    won: winnerOf(outcome) === side,
    played: outcome.kind === 'played',
    teamPoints: teamPointsOf(outcome, side),
    opponentPoints: opponentPointsOf(outcome, side),
    playerStats: playerStatsOf(outcome, side),
    benchPoints: benchPointsOf(outcome, side),
    facts: factsOf(outcome),
    lineups: lineupsOf(outcome),
  };
}

function sumAssists(lines: readonly FullCourtPlayerGameStats[]): number {
  return lines.reduce((total, line) => total + line.assists, 0);
}

function sumBlocks(lines: readonly FullCourtPlayerGameStats[]): number {
  return lines.reduce((total, line) => total + line.blocks, 0);
}

function seasonKeyYear(seasonKey: string): number {
  return Number(seasonKey.slice(0, 4));
}

function perGame(total: number, games: number): number {
  return games > 0 ? total / games : 0;
}

function lowestValue(values: readonly number[]): number {
  return Math.min(...values);
}

function highestValue(values: readonly number[]): number {
  return Math.max(...values);
}

function isHighest(value: number, values: readonly number[]): boolean {
  return values.length > 0 && value >= highestValue(values) - 1e-6;
}

function isLowest(value: number, values: readonly number[]): boolean {
  return values.length > 0 && value <= lowestValue(values) + 1e-6;
}

export function evaluateFullCourtAchievements(
  input: FullCourtAchievementInput,
): FullCourtAchievementUnlock[] {
  const { draft, coaching, teams, userTeamId, regularScores, series, standings, seeds, awards } =
    input;
  const userTeam = teams.find((team) => team.teamId === userTeamId);
  if (userTeam === undefined) return [];
  const champion = input.championTeamId === userTeamId && input.userOutcome === 'champion';
  const unlocks = new Map<FullCourtAchievementId, string>();
  const add = (id: FullCourtAchievementId, evidence: string): void => {
    if (!unlocks.has(id)) unlocks.set(id, evidence);
  };

  const regularGames: UserGame[] = regularScores
    .map((score) =>
      toUserGame(
        score.gameId,
        score.slot,
        score.slot,
        'regular',
        null,
        null,
        null,
        score.homeTeamId,
        score.awayTeamId,
        score.outcome,
        userTeamId,
      ),
    )
    .filter((game): game is UserGame => game !== null)
    .sort((left, right) => (left.slot ?? 0) - (right.slot ?? 0));

  const playoffGames: UserGame[] = [];
  let playoffGameNumber = CAP_RUSH_CONFERENCE_GAMES_PER_TEAM;
  for (const entry of [...series].sort(
    (left, right) => left.round - right.round || left.seriesId.localeCompare(right.seriesId),
  )) {
    let ordinal = 0;
    for (const game of entry.games) {
      ordinal += 1;
      playoffGameNumber += 1;
      const mapped = toUserGame(
        game.gameId,
        playoffGameNumber,
        null,
        'playoffs',
        entry.round,
        entry.seriesId,
        ordinal,
        game.homeTeamId,
        game.awayTeamId,
        game.outcome,
        userTeamId,
      );
      if (mapped !== null) playoffGames.push(mapped);
    }
  }

  const userSeries: UserSeries[] = [];
  for (const entry of series) {
    const games = playoffGames
      .filter((game) => game.seriesId === entry.seriesId)
      .sort((left, right) => (left.seriesOrdinal ?? 0) - (right.seriesOrdinal ?? 0));
    if (games.length === 0) continue;
    const userWins = games.filter((game) => game.won).length;
    const opponentWins = games.length - userWins;
    userSeries.push({
      seriesId: entry.seriesId,
      round: entry.round,
      highTeamId: entry.highTeamId,
      lowTeamId: entry.lowTeamId,
      opponentTeamId: entry.highTeamId === userTeamId ? entry.lowTeamId : entry.highTeamId,
      games,
      userWins,
      opponentWins,
      won: userWins >= CAP_RUSH_SERIES_WINS,
      finals: entry.round === CAP_RUSH_PLAYOFF_ROUNDS,
    });
  }
  userSeries.sort(
    (left, right) => left.round - right.round || left.seriesId.localeCompare(right.seriesId),
  );

  const allUserGames = [...regularGames, ...playoffGames];
  const regularRows = awards.playerRows.filter((row) => row.teamId === userTeamId);
  const regularRowById = new Map<string, FullCourtPlayerSeasonRow>(
    regularRows.map((row) => [row.playerId, row]),
  );
  const pickById = new Map<string, (typeof draft.picks)[number]>(
    draft.picks.map((pick) => [pick.player.playerId, pick]),
  );
  const payrollDollars = draft.picks.reduce((total, pick) => total + pick.salaryDollars, 0);
  const regularPlayedGames = regularGames.filter((game) => game.played).length;
  const regularStatsGames = regularGames.filter(
    (game) => game.played && game.playerStats.length > 0,
  );
  const highestRatedPick = [...draft.picks].sort(
    (left, right) =>
      right.player.originalOverall - left.player.originalOverall ||
      left.pickOrdinal - right.pickOrdinal,
  )[0];
  const cheapestPick = [...draft.picks].sort(
    (left, right) =>
      left.salaryDollars - right.salaryDollars || left.pickOrdinal - right.pickOrdinal,
  )[0];

  const startingFive = new Set<string>(
    coaching.rotation?.startingFive ??
      [...regularRows]
        .sort(
          (left, right) =>
            right.starts - left.starts ||
            right.minutes - left.minutes ||
            left.playerId.localeCompare(right.playerId),
        )
        .slice(0, 5)
        .map((row) => row.playerId),
  );
  const benchPicks = draft.picks.filter((pick) => !startingFive.has(pick.player.playerId));
  const benchSalaryDollars = benchPicks.reduce((total, pick) => total + pick.salaryDollars, 0);

  const regularBenchGames = regularGames.filter((game) => game.played);
  const benchFactsComplete =
    regularBenchGames.length > 0 && regularBenchGames.every((game) => game.benchPoints !== null);
  const regularBenchPoints = benchFactsComplete
    ? regularBenchGames.reduce((total, game) => total + (game.benchPoints ?? 0), 0)
    : 0;
  const regularBenchAverage = perGame(regularBenchPoints, regularBenchGames.length);

  const injuryGames = new Map<string, number>();
  for (const game of regularGames) {
    if (!game.played || game.facts === undefined) continue;
    for (const playerId of game.facts.injuredPlayerIds[game.side]) {
      injuryGames.set(playerId, (injuryGames.get(playerId) ?? 0) + 1);
    }
  }

  const playoffTotals = new Map<
    string,
    {
      games: number;
      seconds: number;
      points: number;
      rebounds: number;
      blocks: number;
    }
  >();
  for (const game of playoffGames) {
    if (!game.played) continue;
    for (const line of game.playerStats) {
      const current = playoffTotals.get(line.playerId) ?? {
        games: 0,
        seconds: 0,
        points: 0,
        rebounds: 0,
        blocks: 0,
      };
      current.games += 1;
      current.seconds += line.seconds;
      current.points += line.points;
      current.rebounds += line.rebounds;
      current.blocks += line.blocks;
      playoffTotals.set(line.playerId, current);
    }
  }

  const leagueTotals = new Map<string, LeagueTeamTotals>(
    teams.map((team) => [
      team.teamId,
      {
        games: 0,
        pointsFor: 0,
        pointsAgainst: 0,
        assists: 0,
        blocks: 0,
        possessionsFor: 0,
        possessionsAgainst: 0,
        possessionsComplete: true,
        statsComplete: true,
      },
    ]),
  );
  for (const score of regularScores) {
    if (score.outcome.kind !== 'played') continue;
    const home = leagueTotals.get(score.homeTeamId);
    const away = leagueTotals.get(score.awayTeamId);
    if (home === undefined || away === undefined) continue;
    const facts = score.outcome.achievementFacts;
    const homeStats = score.outcome.playerStats?.home;
    const awayStats = score.outcome.playerStats?.away;
    home.games += 1;
    away.games += 1;
    home.pointsFor += score.outcome.homePoints;
    home.pointsAgainst += score.outcome.awayPoints;
    away.pointsFor += score.outcome.awayPoints;
    away.pointsAgainst += score.outcome.homePoints;
    if (homeStats === undefined || awayStats === undefined) {
      home.statsComplete = false;
      away.statsComplete = false;
    } else {
      home.assists += sumAssists(homeStats);
      home.blocks += sumBlocks(homeStats);
      away.assists += sumAssists(awayStats);
      away.blocks += sumBlocks(awayStats);
    }
    if (facts === undefined) {
      home.possessionsComplete = false;
      away.possessionsComplete = false;
    } else {
      home.possessionsFor += facts.possessions.home;
      home.possessionsAgainst += facts.possessions.away;
      away.possessionsFor += facts.possessions.away;
      away.possessionsAgainst += facts.possessions.home;
    }
  }
  const userTotals = leagueTotals.get(userTeamId);
  const leagueTeams = teams
    .map((team) => leagueTotals.get(team.teamId))
    .filter((totals): totals is LeagueTeamTotals => totals !== undefined && totals.games > 0);
  const pacedTeams = leagueTeams.filter((totals) => totals.possessionsComplete);
  const statTeams = leagueTeams.filter((totals) => totals.statsComplete);
  const paceOf = (totals: LeagueTeamTotals): number =>
    perGame((totals.possessionsFor + totals.possessionsAgainst) / 2, totals.games);
  const offRatingOf = (totals: LeagueTeamTotals): number =>
    totals.possessionsFor > 0 ? (totals.pointsFor * 100) / totals.possessionsFor : 0;
  const defRatingOf = (totals: LeagueTeamTotals): number =>
    totals.possessionsAgainst > 0 ? (totals.pointsAgainst * 100) / totals.possessionsAgainst : 0;
  const paces = pacedTeams.map(paceOf).sort((left, right) => left - right);
  const offRatings = pacedTeams.map(offRatingOf);
  const defRatings = pacedTeams.map(defRatingOf);
  const blockTotals = statTeams.map((totals) => totals.blocks);
  const userSeed = (() => {
    const west = seeds.west.indexOf(userTeamId);
    if (west >= 0) return west + 1;
    const east = seeds.east.indexOf(userTeamId);
    return east >= 0 ? east + 1 : null;
  })();

  if (regularPlayedGames > 0 && highestRatedPick !== undefined) {
    let streak = 0;
    for (const game of regularGames) {
      const injured = game.facts?.injuredPlayerIds[game.side] ?? [];
      if (game.won && injured.includes(highestRatedPick.player.playerId)) streak += 1;
      else streak = 0;
      if (streak >= 5) break;
    }
    if (input.injuriesEnabled && streak >= 5) {
      add(
        'next-man-up',
        `Won five straight while ${highestRatedPick.player.displayName} was injured`,
      );
    }
  }

  if (input.injuriesEnabled && champion) {
    const rotationIds = [...regularRows]
      .sort(
        (left, right) =>
          right.minutes - left.minutes || left.playerId.localeCompare(right.playerId),
      )
      .slice(0, 8)
      .map((row) => row.playerId);
    const hospital = rotationIds.filter((playerId) => (injuryGames.get(playerId) ?? 0) >= 15);
    if (hospital.length >= 3) {
      add(
        'the-hospital-ring',
        `Won the title while ${String(hospital.length)} rotation players missed 15+ games`,
      );
    }
  }

  if (
    input.injuriesEnabled &&
    input.regularSeason.wins >= 65 &&
    draft.picks.every((pick) => (injuryGames.get(pick.player.playerId) ?? 0) === 0)
  ) {
    add(
      'load-managed-to-perfection',
      `Won ${String(input.regularSeason.wins)} games without an injury absence`,
    );
  }

  const runningOnFumes = allUserGames.find((game) => {
    if (!game.played || !game.won) return false;
    if ((game.facts?.overtimePeriods ?? 0) < 2) return false;
    const injured = game.facts?.injuredPlayerIds[game.side] ?? [];
    const fouledOut = game.playerStats
      .filter((line) => line.fouls >= 6)
      .map((line) => line.playerId);
    return userTeam.roster.length - new Set([...injured, ...fouledOut]).size <= 5;
  });
  if (runningOnFumes !== undefined) {
    add('running-on-fumes', `Won a double-overtime game with five available players`);
  }

  if (input.injuriesEnabled) {
    const injuredEarlier = new Set<string>();
    for (const game of playoffGames.filter(
      (entry) => entry.round === CAP_RUSH_PLAYOFF_ROUNDS && entry.played,
    )) {
      const injuredNow = new Set(game.facts?.injuredPlayerIds[game.side] ?? []);
      for (const line of game.playerStats) {
        if (!injuredEarlier.has(line.playerId) || injuredNow.has(line.playerId)) continue;
        if (game.won && line.points >= 25) {
          const name = pickById.get(line.playerId)?.player.displayName ?? line.playerId;
          add(
            'the-willis-reed-moment',
            `${name} returned from injury for ${String(line.points)} Finals points`,
          );
        }
      }
      for (const playerId of injuredNow) injuredEarlier.add(playerId);
    }
  }

  const leadingScorer = [...regularRows].sort(
    (left, right) =>
      right.points - left.points ||
      right.ppg - left.ppg ||
      left.playerId.localeCompare(right.playerId),
  )[0];
  if (input.injuriesEnabled && leadingScorer !== undefined) {
    const showGoesOn = userSeries.some((record) => {
      if (!record.won) return false;
      const played = record.games.filter((game) => game.played);
      return (
        played.length > 0 &&
        played.every((game) =>
          (game.facts?.injuredPlayerIds[game.side] ?? []).includes(leadingScorer.playerId),
        )
      );
    });
    if (showGoesOn) {
      add('the-show-goes-on', `Won a series without ${leadingScorer.displayName} (injury)`);
    }
  }

  const sixFouls = allUserGames.some(
    (game) =>
      game.played &&
      game.won &&
      game.playerStats.filter((line) => line.started && line.fouls >= 6).length >= 2,
  );
  if (sixFouls) add('six-fouls-zero-problems', 'Won after two starters fouled out');

  const openingGame = regularGames[0];
  const openingStarters = openingGame?.playerStats.filter((line) => line.started) ?? [];
  if (
    input.regularSeason.wins >= 60 &&
    openingStarters.length === 5 &&
    openingStarters.every(
      (line) =>
        (regularRowById.get(line.playerId)?.games ?? 0) >= CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
    )
  ) {
    add('the-iron-curtain', 'All five opening-night starters played all 82 games');
  }

  if (input.regularSeason.wins >= 60) {
    if (regularPlayedGames >= MIN_REGULAR_GAMES && regularStatsGames.length >= MIN_REGULAR_GAMES) {
      const teamApg =
        regularStatsGames.reduce((total, game) => total + sumAssists(game.playerStats), 0) /
        regularStatsGames.length;
      if (teamApg >= 30) {
        add(
          'pass-the-rock',
          `Averaged ${teamApg.toFixed(1)} team assists in ${String(input.regularSeason.wins)} wins`,
        );
      }
    }
    const triangle = regularRows.filter((row) => row.games >= MIN_REGULAR_GAMES && row.ppg >= 20);
    if (triangle.length >= 3) {
      add('the-triangle-offense', `${String(triangle.length)} players averaged 20+ PPG`);
    }
  }

  if (pacedTeams.length > 0 && userTotals !== undefined && userTotals.possessionsComplete) {
    const userPace = paceOf(userTotals);
    const userOff = offRatingOf(userTotals);
    const userDef = defRatingOf(userTotals);
    if (isHighest(userPace, paces) && isHighest(userOff, offRatings)) {
      add('seven-seconds-or-less', 'Led the league in pace and offensive rating');
    }
    const fifthSlowestPace = paces[4];
    if (
      champion &&
      isLowest(userDef, defRatings) &&
      fifthSlowestPace !== undefined &&
      userPace <= fifthSlowestPace + 1e-6
    ) {
      add(
        'welcome-to-the-grindhouse',
        'Won the title with the best defense and a bottom-five pace',
      );
    }
    if (isLowest(userDef, defRatings) && userTotals.statsComplete) {
      const userBlocks = userTotals.blocks;
      if (isHighest(userBlocks, blockTotals)) {
        add('no-fly-zone', 'Led the league in blocks and defensive rating');
      }
    }
  }

  const playoffScoringLeaders = new Set<string>();
  for (const game of playoffGames) {
    if (!game.played || game.playerStats.length === 0) continue;
    const leader = [...game.playerStats].sort(
      (left, right) => right.points - left.points || left.playerId.localeCompare(right.playerId),
    )[0];
    if (leader !== undefined) playoffScoringLeaders.add(leader.playerId);
  }
  if (playoffScoringLeaders.size >= 6) {
    add(
      'pick-your-poison',
      `${String(playoffScoringLeaders.size)} players led the team in playoff scoring`,
    );
  }

  const draftPositions = new Map<string, (typeof draft.picks)[number]['player']['positions']>(
    draft.picks.map((pick) => [String(pick.player.playerId), pick.player.positions]),
  );
  const deathLineup = playoffGames.find(
    (game) =>
      game.played &&
      game.won &&
      game.lineups !== undefined &&
      game.lineups.side === game.side &&
      game.lineups.lineups.some(
        (lineup) =>
          lineup.seconds >= CENTERLESS_SECONDS &&
          lineup.playerIds.every((playerId) => {
            const positions = draftPositions.get(playerId);
            return positions !== undefined && !positions.includes('C');
          }),
      ),
  );
  if (deathLineup !== undefined) add('death-lineup', 'Won a playoff game with a centerless lineup');

  const namedUnits = coaching.units ?? [];
  const unitWins = new Map<string, number>();
  for (const game of allUserGames) {
    if (!game.played || !game.won || game.lineups === undefined) continue;
    if (game.lineups.side !== game.side) continue;
    for (const lineup of game.lineups.lineups) {
      if (lineup.seconds <= 0) continue;
      const key = fullCourtLineupKey(lineup.playerIds);
      unitWins.set(key, (unitWins.get(key) ?? 0) + 1);
    }
  }
  const laboratory = namedUnits.find((unit) => {
    const key = fullCourtLineupKey(unit.playerIds);
    const row = input.seasonStats.lineups.rows.find((entry) => entry.key === key);
    return (
      row !== undefined &&
      row.minutes >= 200 &&
      row.netRatingPer100 !== null &&
      row.netRatingPer100 >= 10 &&
      (unitWins.get(key) ?? 0) >= 20
    );
  });
  if (laboratory !== undefined) {
    add('out-of-the-laboratory', `${laboratory.name} cleared +10 net rating over 200+ minutes`);
  }

  const usedMatchups = allUserGames.some((game) => game.facts?.usedDefensiveMatchups === true);
  if (
    champion &&
    coaching.interfaceLevel === 'mastermind' &&
    coaching.rotation !== undefined &&
    namedUnits.length > 0 &&
    (coaching.rules?.length ?? 0) > 0 &&
    usedMatchups
  ) {
    add('the-mastermind', 'Won the title with every Mastermind planning tool in use');
  }

  const secondUnit =
    benchFactsComplete &&
    regularBenchGames.length === CAP_RUSH_CONFERENCE_GAMES_PER_TEAM &&
    regularBenchAverage >= SECOND_UNIT_POINTS;
  if (secondUnit) {
    add('the-second-unit', `Bench averaged ${regularBenchAverage.toFixed(1)} points over 82 games`);
  }

  const everybodyEats = regularRows.filter(
    (row) => row.games >= MIN_REGULAR_GAMES && row.ppg >= 10,
  );
  if (everybodyEats.length >= 8) {
    add('everybody-eats', `${String(everybodyEats.length)} players averaged double-digit points`);
  }

  if (champion) {
    const depth = regularRows.filter((row) => row.games >= MIN_REGULAR_GAMES && row.mpg >= 10);
    if (depth.length >= 10) {
      add('strength-in-numbers', `${String(depth.length)} players averaged 10+ minutes`);
    }
    const playersUnder85 = draft.picks.every((pick) => pick.player.originalOverall < 85);
    if (playersUnder85) {
      add('the-peoples-champion', 'Won the title without an 85+ OVR player');
    }
    if (draft.picks.length === 6) {
      add('the-skeleton-crew', 'Won the title with only six drafted players');
    }
    const nineties = draft.picks.filter((pick) => {
      const year = seasonKeyYear(pick.player.seasonKey);
      return year >= 1990 && year <= 1999;
    });
    if (nineties.length >= 8) {
      add('the-last-dance', `${String(nineties.length)} drafted versions came from the 1990s`);
    }
    if (payrollDollars > FULL_COURT_FIRST_APRON_DOLLARS) {
      add(
        'the-salary-cap-is-a-suggestion',
        `Won the title on a $${String(payrollDollars)} payroll`,
      );
    }
    if (draft.picks.length >= 10 && payrollDollars < FULL_COURT_CAP_LINE_DOLLARS) {
      add(
        'champagne-on-a-budget',
        `Won the title with ${String(draft.picks.length)} players under the cap`,
      );
    }
    if (
      benchFactsComplete &&
      regularBenchGames.length >= MIN_REGULAR_GAMES &&
      benchSalaryDollars <= THIRTY_MILLION_DOLLARS &&
      regularBenchAverage >= 30
    ) {
      add(
        'the-30-million-bench',
        `Bench cost $${String(benchSalaryDollars)} and averaged ${regularBenchAverage.toFixed(1)} points`,
      );
    }
    const noVipSection = draft.picks.every((pick) => {
      const total = playoffTotals.get(pick.player.playerId);
      if (total === undefined) return false;
      return total.games > 0 && total.seconds / total.games >= 12 * MINUTES_FOR_SECONDS;
    });
    if (noVipSection) add('no-vip-section', 'Every drafted player averaged 12+ playoff minutes');

    const twinTowers = regularRows.filter(
      (row) => row.games >= MIN_REGULAR_GAMES && row.rpg >= 10 && row.bpg >= 2,
    );
    if (twinTowers.length >= 2) {
      add(
        'twin-towers',
        `${String(twinTowers.length)} players averaged 10+ rebounds and 2+ blocks`,
      );
    }

    const sixthMan = awards.sixthMan.winner;
    const finalsMvp = awards.finalsMvp.winner;
    if (
      sixthMan !== null &&
      finalsMvp !== null &&
      sixthMan.player.playerId === finalsMvp.player.playerId &&
      sixthMan.player.teamId === userTeamId &&
      finalsMvp.player.teamId === userTeamId
    ) {
      add('the-sixth-sense', `${sixthMan.player.displayName} won Sixth Man and Finals MVP`);
    }
    const slamWinners = [
      awards.mvp.winner,
      awards.dpoy.winner,
      awards.sixthMan.winner,
      awards.finalsMvp.winner,
    ];
    if (
      awards.regularComplete &&
      slamWinners.every((winner) => winner !== null && winner.player.teamId === userTeamId)
    ) {
      add('the-grand-slam', 'Your team swept MVP, DPOY, Sixth Man, Finals MVP, and the title');
    }

    if (
      userSeed !== null &&
      userSeed >= 6 &&
      userSeries.length > 0 &&
      userSeries.every((record) => record.highTeamId !== userTeamId)
    ) {
      add('the-1995-rockets', `Won the title as the ${String(userSeed)} seed without home court`);
    }

    const awayPlayed = playoffGames.filter((game) => game.played && game.side === 'away');
    if (awayPlayed.length >= 6 && awayPlayed.every((game) => game.won)) {
      add('road-warriors', `Won all ${String(awayPlayed.length)} playoff road games`);
    }

    const first20 = regularGames.slice(0, 20);
    if (first20.length >= 20 && first20.filter((game) => game.won).length <= 5) {
      add('nobody-believed', 'Started 5-15 or worse and won the title');
    }

    const standingsByTeam = new Map(
      [...standings.west, ...standings.east].map((row) => [row.teamId, row]),
    );
    const giantKill = userSeries.some(
      (record) => record.won && (standingsByTeam.get(record.opponentTeamId)?.wins ?? 0) >= 70,
    );
    if (giantKill) add('not-today-history', 'Eliminated a 70+ win team');

    let eliminationWins = 0;
    for (const record of userSeries) {
      let seriesWins = 0;
      let seriesLosses = 0;
      for (const game of record.games) {
        if (
          game.played &&
          seriesLosses === CAP_RUSH_SERIES_WINS - 1 &&
          seriesWins < CAP_RUSH_SERIES_WINS &&
          game.won
        ) {
          eliminationWins += 1;
        }
        if (game.won) seriesWins += 1;
        else seriesLosses += 1;
        if (seriesWins >= CAP_RUSH_SERIES_WINS || seriesLosses >= CAP_RUSH_SERIES_WINS) break;
      }
    }
    if (eliminationWins >= 6) {
      add('never-say-die', `Survived ${String(eliminationWins)} elimination games`);
    }

    const playoffWins = playoffGames.filter((game) => game.won).length;
    const playoffLosses = playoffGames.length - playoffWins;
    if (
      input.regularSeason.wins === CAP_RUSH_CONFERENCE_GAMES_PER_TEAM &&
      input.regularSeason.losses === 0 &&
      playoffWins === CAP_RUSH_PLAYOFF_ROUNDS * CAP_RUSH_SERIES_WINS &&
      playoffLosses === 0
    ) {
      add('98-0-the-untouchables', 'Went undefeated in the regular season and playoffs');
    }
  }

  const resurrection = playoffGames.some(
    (game) => game.played && game.won && (game.facts?.largestDeficit[game.side] ?? 0) >= 25,
  );
  if (resurrection) add('the-resurrection', 'Overcame a 25+ point playoff deficit');

  const lightsOut = playoffGames.some(
    (game) =>
      game.played &&
      game.won &&
      game.round === CAP_RUSH_PLAYOFF_ROUNDS &&
      game.teamPoints - game.opponentPoints >= 40,
  );
  if (lightsOut) add('lights-out', 'Won a Finals game by 40+ points');

  const qualifiedRegularRows = regularRows.filter((row) => row.games >= MIN_REGULAR_GAMES);
  if (
    input.regularSeason.wins >= 60 &&
    qualifiedRegularRows.length > 0 &&
    qualifiedRegularRows.every((row) => row.mpg <= 30)
  ) {
    add(
      'the-48-minute-problem',
      `Won ${String(input.regularSeason.wins)} games without a 30-minute player`,
    );
  }

  if (input.regularSeason.wins >= 55) {
    const overachievers = regularRows.filter((row) => {
      const pick = pickById.get(row.playerId);
      return (
        pick !== undefined &&
        pick.player.originalOverall < 75 &&
        row.games >= MIN_REGULAR_GAMES &&
        row.mpg >= 10
      );
    });
    if (overachievers.length >= 5) {
      add(
        'the-expendables',
        `${String(overachievers.length)} sub-75 OVR players averaged 10+ minutes`,
      );
    }
  }

  if (leadingScorer !== undefined && leadingScorer.games >= MIN_REGULAR_GAMES) {
    if (leadingScorer.starts / Math.max(1, leadingScorer.games) < 0.5) {
      add('not-in-the-starting-five', `${leadingScorer.displayName} led the team off the bench`);
    }
  }

  if (cheapestPick !== undefined) {
    const diamond = playoffGames.some(
      (game) =>
        game.played &&
        game.playerStats.some(
          (line) => line.playerId === cheapestPick.player.playerId && line.points >= 30,
        ),
    );
    if (diamond) {
      add(
        'the-diamond-in-the-rough',
        `${cheapestPick.player.displayName} scored 30+ in a playoff game`,
      );
    }
  }

  return FULL_COURT_ACHIEVEMENT_IDS.filter((id) => unlocks.has(id)).map((id) => ({
    id,
    evidence: unlocks.get(id) ?? 'Unlocked',
  }));
}

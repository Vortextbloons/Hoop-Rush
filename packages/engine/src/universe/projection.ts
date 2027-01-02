import type {
  FranchiseId,
  UniverseEditionConference,
  UniverseGameResult,
  UniverseLeagueAward,
  UniverseLeagueLeaderboard,
  UniverseLeagueLeaderCategory,
  UniverseLeagueLock,
  UniverseLeaguePlayerStats,
  UniverseLeagueProjection,
  UniverseLeagueSeasonHistory,
  UniverseLeagueStandingRow,
  UniverseLeagueTeam,
  UniverseLeagueTeamStats,
  UniversePlayoffBracket,
  UniversePlayoffSeries,
  UniversePlayoffSeriesGameSummary,
} from '@hoop-rush/data-contracts';
import {
  UNIVERSE_PROJECTION_VERSION,
  UNIVERSE_PLAYOFF_ROUNDS,
  UNIVERSE_REGULAR_SEASON_ROUNDS,
  canonicalJson,
  universeLeagueProjectionSchema,
  universePlayoffSeriesSchema,
} from '@hoop-rush/data-contracts';
import { resolveConferenceTieGroup } from '../league/tiebreak.ts';
import { universeDigest } from './digest.ts';
import { PLAYOFF_OPENING_PAIRS } from '../league/playoffs.ts';

interface TeamAccumulator {
  readonly team: UniverseLeagueTeam;
  wins: number;
  losses: number;
  gamesPlayed: number;
  conferenceWins: number;
  conferenceLosses: number;
  pointsFor: number;
  pointsAgainst: number;
  readonly headToHead: Map<string, { wins: number; losses: number }>;
  fieldGoals: { made: number; attempted: number };
  threes: { made: number; attempted: number };
  freeThrows: { made: number; attempted: number };
  rebounds: { total: number; offensive: number; defensive: number; team: number };
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fouls: number;
  possessions: number;
}

interface PlayerAccumulator {
  readonly participantId: string;
  readonly sourcePlayerId: string;
  readonly playerVersionId: string;
  readonly franchiseId: string;
  readonly eraId: string;
  readonly seasonKey: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamDisplayName: string;
  gamesPlayed: number;
  minutes: number;
  points: number;
  fieldGoals: { made: number; attempted: number };
  threes: { made: number; attempted: number };
  freeThrows: { made: number; attempted: number };
  rebounds: { total: number; offensive: number; defensive: number };
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fouls: number;
}

interface PlayerTeamInfo {
  readonly team: UniverseLeagueTeam;
  readonly participant: UniverseLeagueTeam['participants'][number];
  readonly displayName: string;
}

function indexPlayers(lock: UniverseLeagueLock): Map<string, PlayerTeamInfo> {
  const players = new Map<string, PlayerTeamInfo>();
  for (const team of lock.teams) {
    for (const participant of team.participants) {
      players.set(participant.participantId, { team, participant, displayName: participant.displayName });
    }
  }
  return players;
}

function emptyPlayer(participantId: string, info: PlayerTeamInfo): PlayerAccumulator {
  const { participant, team } = info;
  return {
    participantId,
    sourcePlayerId: participant.sourcePlayerId,
    playerVersionId: participant.playerVersionId,
    franchiseId: participant.franchiseId,
    eraId: participant.eraId,
    seasonKey: participant.seasonKey,
    displayName: participant.displayName,
    teamId: team.teamId,
    teamDisplayName: team.displayName,
    gamesPlayed: 0,
    minutes: 0,
    points: 0,
    fieldGoals: { made: 0, attempted: 0 },
    threes: { made: 0, attempted: 0 },
    freeThrows: { made: 0, attempted: 0 },
    rebounds: { total: 0, offensive: 0, defensive: 0 },
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
  };
}

function emptyTeam(team: UniverseLeagueTeam): TeamAccumulator {
  return {
    team,
    wins: 0,
    losses: 0,
    gamesPlayed: 0,
    conferenceWins: 0,
    conferenceLosses: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    headToHead: new Map(),
    fieldGoals: { made: 0, attempted: 0 },
    threes: { made: 0, attempted: 0 },
    freeThrows: { made: 0, attempted: 0 },
    rebounds: { total: 0, offensive: 0, defensive: 0, team: 0 },
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    possessions: 0,
  };
}

interface LeagueAccumulation {
  readonly teams: Map<string, TeamAccumulator>;
  readonly players: Map<string, PlayerAccumulator>;
}

function accumulateRegularGames(lock: UniverseLeagueLock, games: readonly UniverseGameResult[]): LeagueAccumulation {
  const playerIndex = indexPlayers(lock);
  const teams = new Map<string, TeamAccumulator>();
  for (const team of lock.teams) teams.set(team.teamId, emptyTeam(team));
  const players = new Map<string, PlayerAccumulator>();
  for (const [participantId, info] of playerIndex) players.set(participantId, emptyPlayer(participantId, info));
  const gameIds = new Set<string>();
  for (const game of games) {
    if (game.phase !== 'regular') continue;
    if (gameIds.has(game.gameId)) throw new Error(`universe projection: duplicate regular game ${game.gameId}`);
    gameIds.add(game.gameId);
    const home = teams.get(game.homeTeamId);
    const away = teams.get(game.awayTeamId);
    if (home === undefined || away === undefined) {
      throw new Error(`universe projection: game ${game.gameId} references a team outside the lock`);
    }
    const homeWon = game.homeScore > game.awayScore;
    const winner = homeWon ? home : away;
    const loser = homeWon ? away : home;
    winner.wins += 1;
    loser.losses += 1;
    winner.gamesPlayed += 1;
    loser.gamesPlayed += 1;
    if (winner.team.conference === loser.team.conference) {
      winner.conferenceWins += 1;
      loser.conferenceLosses += 1;
    }
    const winnerH2H = winner.headToHead.get(loser.team.teamId) ?? { wins: 0, losses: 0 };
    winnerH2H.wins += 1;
    winner.headToHead.set(loser.team.teamId, winnerH2H);
    const loserH2H = loser.headToHead.get(winner.team.teamId) ?? { wins: 0, losses: 0 };
    loserH2H.losses += 1;
    loser.headToHead.set(winner.team.teamId, loserH2H);
    home.pointsFor += game.homeScore;
    home.pointsAgainst += game.awayScore;
    away.pointsFor += game.awayScore;
    away.pointsAgainst += game.homeScore;
    for (const [side, acc, box] of [['home', home, game.home] as const, ['away', away, game.away] as const]) {
      void side;
      acc.fieldGoals.made += box.fieldGoals.made;
      acc.fieldGoals.attempted += box.fieldGoals.attempted;
      acc.threes.made += box.threes.made;
      acc.threes.attempted += box.threes.attempted;
      acc.freeThrows.made += box.freeThrows.made;
      acc.freeThrows.attempted += box.freeThrows.attempted;
      acc.rebounds.total += box.rebounds.total;
      acc.rebounds.offensive += box.rebounds.offensive;
      acc.rebounds.defensive += box.rebounds.defensive;
      acc.rebounds.team += box.rebounds.team;
      acc.assists += box.assists;
      acc.steals += box.steals;
      acc.blocks += box.blocks;
      acc.turnovers += box.turnovers;
      acc.fouls += box.fouls;
      acc.possessions += box.possessions;
      for (const line of box.players) {
        if (!playerIndex.has(line.participantId)) {
          throw new Error(`universe projection: box participant ${line.participantId} is not in the locked league`);
        }
        if (!players.has(line.participantId)) throw new Error(`universe projection: missing player accumulator ${line.participantId}`);
        const player = players.get(line.participantId);
        if (player === undefined) continue;
        if (player.teamId !== acc.team.teamId) {
          throw new Error(`universe projection: participant ${line.participantId} appears for the wrong team`);
        }
        player.gamesPlayed += 1;
        player.minutes += line.minutes;
        player.points += line.points;
        player.fieldGoals.made += line.fieldGoals.made;
        player.fieldGoals.attempted += line.fieldGoals.attempted;
        player.threes.made += line.threes.made;
        player.threes.attempted += line.threes.attempted;
        player.freeThrows.made += line.freeThrows.made;
        player.freeThrows.attempted += line.freeThrows.attempted;
        player.rebounds.total += line.rebounds.total;
        player.rebounds.offensive += line.rebounds.offensive;
        player.rebounds.defensive += line.rebounds.defensive;
        player.assists += line.assists;
        player.steals += line.steals;
        player.blocks += line.blocks;
        player.turnovers += line.turnovers;
        player.fouls += line.fouls;
      }
    }
  }
  return { teams, players };
}

function winPct(wins: number, gamesPlayed: number): number {
  return gamesPlayed <= 0 ? 0 : Math.round((wins / gamesPlayed) * 1000) / 1000;
}

export function computeUniverseStandingsFromResults(
  lock: UniverseLeagueLock,
  regularResults: readonly UniverseGameResult[],
): { east: UniverseLeagueStandingRow[]; west: UniverseLeagueStandingRow[] } {
  const accumulation = accumulateRegularGames(lock, regularResults);
  const playoffTeams = lock.rules.rules.league.playoffTeamsPerConference;
  const sortConference = (conference: UniverseEditionConference): UniverseLeagueStandingRow[] => {
    const teams = [...accumulation.teams.values()].filter((entry) => entry.team.conference === conference);
    const byWins = new Map<number, TeamAccumulator[]>();
    for (const team of teams) {
      const group = byWins.get(team.wins) ?? [];
      group.push(team);
      byWins.set(team.wins, group);
    }
    const orderedWins = [...byWins.keys()].sort((left, right) => right - left);
    const ordered: TeamAccumulator[] = [];
    for (const wins of orderedWins) {
      const group = byWins.get(wins) ?? [];
      ordered.push(
        ...resolveConferenceTieGroup(
          group.map((entry) => ({
            teamId: entry.team.teamId,
            conferenceWins: entry.conferenceWins,
            conferenceLosses: entry.conferenceLosses,
            pointsFor: entry.pointsFor,
            pointsAgainst: entry.pointsAgainst,
            headToHead: entry.headToHead,
            accumulator: entry,
          })),
          'pairwise',
        ).map((entry) => entry.accumulator),
      );
    }
    return ordered.map((entry, index) => ({
      teamId: entry.team.teamId,
      displayName: entry.team.displayName,
      abbreviation: entry.team.abbreviation,
      conference,
      isUserTeam: entry.team.isUserTeam,
      seed: index + 1,
      gamesPlayed: entry.gamesPlayed,
      wins: entry.wins,
      losses: entry.losses,
      winPct: winPct(entry.wins, entry.gamesPlayed),
      conferenceWins: entry.conferenceWins,
      conferenceLosses: entry.conferenceLosses,
      pointsFor: entry.pointsFor,
      pointsAgainst: entry.pointsAgainst,
      pointDifferential: entry.pointsFor - entry.pointsAgainst,
      qualified: index + 1 <= playoffTeams,
    }));
  };
  return { east: sortConference('east'), west: sortConference('west') };
}

function teamStatsFromAccumulation(accumulation: LeagueAccumulation): UniverseLeagueTeamStats[] {
  return [...accumulation.teams.values()].map((entry) => ({
    teamId: entry.team.teamId,
    displayName: entry.team.displayName,
    abbreviation: entry.team.abbreviation,
    conference: entry.team.conference,
    isUserTeam: entry.team.isUserTeam,
    gamesPlayed: entry.gamesPlayed,
    wins: entry.wins,
    losses: entry.losses,
    pointsFor: entry.pointsFor,
    pointsAgainst: entry.pointsAgainst,
    pointDifferential: entry.pointsFor - entry.pointsAgainst,
    fieldGoals: { ...entry.fieldGoals },
    threes: { ...entry.threes },
    freeThrows: { ...entry.freeThrows },
    rebounds: { ...entry.rebounds },
    assists: entry.assists,
    steals: entry.steals,
    blocks: entry.blocks,
    turnovers: entry.turnovers,
    fouls: entry.fouls,
    possessions: entry.possessions,
  }));
}

function playerStatsFromAccumulation(accumulation: LeagueAccumulation): UniverseLeaguePlayerStats[] {
  return [...accumulation.players.values()].map((entry) => ({
    participantId: entry.participantId as UniverseLeaguePlayerStats['participantId'],
    sourcePlayerId: entry.sourcePlayerId as UniverseLeaguePlayerStats['sourcePlayerId'],
    playerVersionId: entry.playerVersionId,
    franchiseId: entry.franchiseId as UniverseLeaguePlayerStats['franchiseId'],
    eraId: entry.eraId as UniverseLeaguePlayerStats['eraId'],
    seasonKey: entry.seasonKey as UniverseLeaguePlayerStats['seasonKey'],
    displayName: entry.displayName,
    teamId: entry.teamId as UniverseLeaguePlayerStats['teamId'],
    teamDisplayName: entry.teamDisplayName,
    gamesPlayed: entry.gamesPlayed,
    minutes: entry.minutes,
    points: entry.points,
    fieldGoals: { ...entry.fieldGoals },
    threes: { ...entry.threes },
    freeThrows: { ...entry.freeThrows },
    rebounds: { ...entry.rebounds },
    assists: entry.assists,
    steals: entry.steals,
    blocks: entry.blocks,
    turnovers: entry.turnovers,
    fouls: entry.fouls,
  }));
}

const LEADER_CATEGORIES: readonly UniverseLeagueLeaderCategory[] = ['points', 'rebounds', 'assists', 'steals', 'blocks', 'threes'];

function leaderTotal(player: UniverseLeaguePlayerStats, category: UniverseLeagueLeaderCategory): number {
  switch (category) {
    case 'points':
      return player.points;
    case 'rebounds':
      return player.rebounds.total;
    case 'assists':
      return player.assists;
    case 'steals':
      return player.steals;
    case 'blocks':
      return player.blocks;
    case 'threes':
      return player.threes.made;
  }
}

function buildLeaders(players: readonly UniverseLeaguePlayerStats[]): UniverseLeagueLeaderboard[] {
  return LEADER_CATEGORIES.map((category) => {
    const eligible = players.filter((player) => player.gamesPlayed > 0);
    const sorted = [...eligible].sort((left, right) => {
      const leftTotal = leaderTotal(left, category);
      const rightTotal = leaderTotal(right, category);
      const leftPer = leftTotal / left.gamesPlayed;
      const rightPer = rightTotal / right.gamesPlayed;
      if (rightPer !== leftPer) return rightPer - leftPer;
      if (rightTotal !== leftTotal) return rightTotal - leftTotal;
      return left.participantId < right.participantId ? -1 : left.participantId > right.participantId ? 1 : 0;
    });
    return {
      category,
      entries: sorted.slice(0, 10).map((player, index) => {
        const total = leaderTotal(player, category);
        return {
          rank: index + 1,
          participantId: player.participantId as never,
          displayName: player.displayName,
          teamId: player.teamId as never,
          teamDisplayName: player.teamDisplayName,
          gamesPlayed: player.gamesPlayed,
          total,
          perGame: player.gamesPlayed > 0 ? total / player.gamesPlayed : 0,
        };
      }),
    };
  });
}

function playerGameScore(p: UniverseLeaguePlayerStats): number {
  return (
    p.points +
    0.4 * p.fieldGoals.made -
    0.7 * p.fieldGoals.attempted -
    0.4 * (p.freeThrows.attempted - p.freeThrows.made) +
    0.7 * p.rebounds.offensive +
    0.3 * p.rebounds.defensive +
    p.steals +
    0.7 * p.assists +
    0.7 * p.blocks -
    0.4 * p.fouls -
    p.turnovers
  );
}

function awardOf(
  awardId: UniverseLeagueAward['awardId'],
  title: string,
  player: UniverseLeaguePlayerStats | undefined,
  statLine: string,
): UniverseLeagueAward {
  if (player === undefined) {
    return { awardId, title, participantId: null, displayName: null, teamId: null, teamDisplayName: null, statLine: 'No qualifiers' };
  }
  return {
    awardId,
    title,
    participantId: player.participantId as never,
    displayName: player.displayName,
    teamId: player.teamId as never,
    teamDisplayName: player.teamDisplayName,
    statLine,
  };
}

function formatLine(player: UniverseLeaguePlayerStats): string {
  const games = Math.max(1, player.gamesPlayed);
  return `${(player.points / games).toFixed(1)} PPG, ${(player.rebounds.total / games).toFixed(1)} RPG, ${(player.assists / games).toFixed(1)} APG`;
}

function buildAwards(
  lock: UniverseLeagueLock,
  players: readonly UniverseLeaguePlayerStats[],
  standings: { east: UniverseLeagueStandingRow[]; west: UniverseLeagueStandingRow[] },
): UniverseLeagueAward[] {
  if (players.length === 0 || players.every((player) => player.gamesPlayed === 0)) return [];
  const teamWins = new Map<string, number>();
  for (const row of [...standings.east, ...standings.west]) teamWins.set(row.teamId, row.wins);
  const eligible = players.filter((player) => player.gamesPlayed > 0);
  const mvpScore = (player: UniverseLeaguePlayerStats): number => {
    const games = Math.max(1, player.gamesPlayed);
    const wins = teamWins.get(player.teamId) ?? 0;
    return playerGameScore(player) / games + (wins / 82) * 18;
  };
  const dpoyScore = (player: UniverseLeaguePlayerStats): number => {
    const games = Math.max(1, player.gamesPlayed);
    const wins = teamWins.get(player.teamId) ?? 0;
    return (player.steals * 3 + player.blocks * 3 + player.rebounds.defensive * 0.6) / games + (wins / 82) * 8;
  };
  const score = (player: UniverseLeaguePlayerStats): number => player.points / Math.max(1, player.gamesPlayed);
  const pick = (valueOf: (player: UniverseLeaguePlayerStats) => number): UniverseLeaguePlayerStats | undefined =>
    [...eligible].sort((left, right) => {
      const diff = valueOf(right) - valueOf(left);
      if (diff !== 0) return diff;
      return left.participantId < right.participantId ? -1 : left.participantId > right.participantId ? 1 : 0;
    })[0];
  const mvp = pick(mvpScore);
  const dpoy = pick(dpoyScore);
  const scorer = pick(score);
  return [
    awardOf('mvp', 'League MVP', mvp, mvp === undefined ? 'No qualifiers' : formatLine(mvp)),
    awardOf('defensive-player', 'Defensive Player of the Year', dpoy, dpoy === undefined ? 'No qualifiers' : formatLine(dpoy)),
    awardOf('scoring-champion', 'Scoring Champion', scorer, scorer === undefined ? 'No qualifiers' : formatLine(scorer)),
  ];
}

interface PlayoffPlayerTotals {
  participantId: string;
  displayName: string;
  teamId: string;
  teamDisplayName: string;
  gamesPlayed: number;
  points: number;
  rebounds: number;
  offensiveRebounds: number;
  defensiveRebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fouls: number;
  fieldGoals: { made: number; attempted: number };
  threes: { made: number; attempted: number };
  freeThrows: { made: number; attempted: number };
}

function accumulatePlayoffPlayers(
  lock: UniverseLeagueLock,
  playoffResults: readonly UniverseGameResult[],
): Map<string, PlayoffPlayerTotals> {
  const playerIndex = indexPlayers(lock);
  const totals = new Map<string, PlayoffPlayerTotals>();
  for (const game of playoffResults) {
    if (game.phase !== 'playoff') continue;
    for (const box of [game.home, game.away]) {
      for (const line of box.players) {
        const info = playerIndex.get(line.participantId);
        if (info === undefined) continue;
        let total = totals.get(line.participantId);
        if (total === undefined) {
          total = {
            participantId: line.participantId,
            displayName: line.displayName,
            teamId: info.team.teamId,
            teamDisplayName: info.team.displayName,
            gamesPlayed: 0,
            points: 0,
            rebounds: 0,
            offensiveRebounds: 0,
            defensiveRebounds: 0,
            assists: 0,
            steals: 0,
            blocks: 0,
            turnovers: 0,
            fouls: 0,
            fieldGoals: { made: 0, attempted: 0 },
            threes: { made: 0, attempted: 0 },
            freeThrows: { made: 0, attempted: 0 },
          };
          totals.set(line.participantId, total);
        }
        total.gamesPlayed += 1;
        total.points += line.points;
        total.rebounds += line.rebounds.total;
        total.offensiveRebounds += line.rebounds.offensive;
        total.defensiveRebounds += line.rebounds.defensive;
        total.assists += line.assists;
        total.steals += line.steals;
        total.blocks += line.blocks;
        total.turnovers += line.turnovers;
        total.fouls += line.fouls;
        total.fieldGoals.made += line.fieldGoals.made;
        total.fieldGoals.attempted += line.fieldGoals.attempted;
        total.threes.made += line.threes.made;
        total.threes.attempted += line.threes.attempted;
        total.freeThrows.made += line.freeThrows.made;
        total.freeThrows.attempted += line.freeThrows.attempted;
      }
    }
  }
  return totals;
}

export interface FinalsMvpSelection {
  readonly participantId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamDisplayName: string;
  readonly totals: PlayoffPlayerTotals;
}

/** Finals-only totals: round `UNIVERSE_PLAYOFF_ROUNDS` (the Finals series) games only. */
export function finalsPlayerTotalsOf(
  lock: UniverseLeagueLock,
  playoffResults: readonly UniverseGameResult[],
): Map<string, PlayoffPlayerTotals> {
  return accumulatePlayoffPlayers(
    lock,
    playoffResults.filter((result) => result.phase === 'playoff' && result.round >= UNIVERSE_PLAYOFF_ROUNDS),
  );
}

export function formatFinalsLine(totals: PlayoffPlayerTotals): string {
  const games = Math.max(1, totals.gamesPlayed);
  return `${(totals.points / games).toFixed(1)} PPG, ${(totals.rebounds / games).toFixed(1)} RPG, ${(totals.assists / games).toFixed(1)} APG`;
}

function finalsMvpOf(
  lock: UniverseLeagueLock,
  championTeamId: FranchiseId,
  playoffResults: readonly UniverseGameResult[],
): FinalsMvpSelection | null {
  const totals = finalsPlayerTotalsOf(lock, playoffResults);
  const championPlayers = [...totals.values()].filter((entry) => entry.teamId === championTeamId);
  if (championPlayers.length === 0) return null;
  const score = (player: PlayoffPlayerTotals): number =>
    player.points +
    0.4 * player.fieldGoals.made -
    0.7 * player.fieldGoals.attempted -
    0.4 * (player.freeThrows.attempted - player.freeThrows.made) +
    0.7 * player.offensiveRebounds +
    0.3 * player.defensiveRebounds +
    player.steals +
    0.7 * player.assists +
    0.7 * player.blocks -
    0.4 * player.fouls -
    player.turnovers;
  const best = [...championPlayers].sort((left, right) => {
    const diff = score(right) - score(left);
    if (diff !== 0) return diff;
    return left.participantId < right.participantId ? -1 : left.participantId > right.participantId ? 1 : 0;
  })[0];
  return best === undefined
    ? null
    : {
        participantId: best.participantId,
        displayName: best.displayName,
        teamId: best.teamId,
        teamDisplayName: best.teamDisplayName,
        totals: best,
      };
}

function seriesFromResults(input: {
  readonly seriesId: string;
  readonly round: number;
  readonly seriesSlot: number;
  readonly conference: UniverseEditionConference | null;
  readonly highSeed: number;
  readonly lowSeed: number;
  readonly highTeamId: FranchiseId;
  readonly lowTeamId: FranchiseId;
  readonly results: readonly UniverseGameResult[];
  readonly bestOf: number;
}): UniversePlayoffSeries {
  const neededWins = Math.floor(input.bestOf / 2) + 1;
  const games = input.results
    .filter((result) => result.seriesId === input.seriesId || (result.round === input.round && result.seriesSlot === input.seriesSlot))
    .sort((left, right) => (left.gameOrdinal ?? 0) - (right.gameOrdinal ?? 0))
    .slice(0, input.bestOf);
  const summaries: UniversePlayoffSeriesGameSummary[] = games.map((game) => ({
    gameId: game.gameId,
    seed: game.seed,
    gameOrdinal: game.gameOrdinal ?? 1,
    homeTeamId: game.homeTeamId,
    awayTeamId: game.awayTeamId,
    homePoints: game.homeScore,
    awayPoints: game.awayScore,
    winnerTeamId: game.winnerTeamId,
    overtimePeriods: game.overtimePeriods,
  }));
  const highWins = summaries.filter((game) => game.winnerTeamId === input.highTeamId).length;
  const lowWins = summaries.filter((game) => game.winnerTeamId === input.lowTeamId).length;
  const complete = highWins >= neededWins || lowWins >= neededWins;
  const winnerTeamId = complete ? (highWins >= neededWins ? input.highTeamId : input.lowTeamId) : null;
  return universePlayoffSeriesSchema.parse({
    seriesId: input.seriesId,
    round: input.round,
    seriesSlot: input.seriesSlot,
    conference: input.conference,
    highSeed: input.highSeed,
    lowSeed: input.lowSeed,
    highTeamId: input.highTeamId,
    lowTeamId: input.lowTeamId,
    highWins,
    lowWins,
    winnerTeamId,
    complete,
    games: summaries,
  });
}

export function projectUniversePlayoffBracket(input: {
  readonly lock: UniverseLeagueLock;
  readonly standings: { readonly east: readonly UniverseLeagueStandingRow[]; readonly west: readonly UniverseLeagueStandingRow[] };
  readonly playoffResults: readonly UniverseGameResult[];
  readonly revealedThroughPlayoffRound: number;
  readonly regularComplete: boolean;
}): UniversePlayoffBracket {
  const reveal = Math.max(0, Math.min(UNIVERSE_PLAYOFF_ROUNDS, input.revealedThroughPlayoffRound));
  if (!input.regularComplete) {
    return {
      version: UNIVERSE_PROJECTION_VERSION,
      revealedThroughRound: 0,
      series: [],
      championTeamId: null,
      runnerUpTeamId: null,
      finalsMvpParticipantId: null,
      complete: false,
    };
  }
  const bestOf = input.lock.rules.rules.league.playoffSeriesBestOf;
  const visibleResults = input.playoffResults.filter((result) => result.phase === 'playoff' && result.round <= reveal);
  const rowById = new Map<string, UniverseLeagueStandingRow>();
  for (const row of [...input.standings.east, ...input.standings.west]) rowById.set(row.teamId, row);
  const seriesByRound: UniversePlayoffSeries[][] = [];
  const firstRound: UniversePlayoffSeries[] = [];
  const conferences = ['east', 'west'] as const;
  for (let conferenceIndex = 0; conferenceIndex < conferences.length; conferenceIndex += 1) {
    const conference = conferences[conferenceIndex] ?? 'east';
    const rows = conference === 'east' ? input.standings.east : input.standings.west;
    for (const [pairIndex, [highSeed, lowSeed]] of PLAYOFF_OPENING_PAIRS.entries()) {
      const high = rows[highSeed - 1];
      const low = rows[lowSeed - 1];
      if (high === undefined || low === undefined) throw new Error('universe playoffs: missing opening seed');
      const seriesSlot = conferenceIndex * 4 + pairIndex;
      firstRound.push(
        seriesFromResults({
          seriesId: `po-r1-s${String(seriesSlot)}`,
          round: 1,
          seriesSlot,
          conference,
          highSeed,
          lowSeed,
          highTeamId: high.teamId,
          lowTeamId: low.teamId,
          results: visibleResults,
          bestOf,
        }),
      );
    }
  }
  // Only revealed rounds appear: reveal 0 shows no series, reveal 1 only round 1, etc.
  if (reveal >= 1) seriesByRound.push(firstRound);
  for (let round = 2; round <= UNIVERSE_PLAYOFF_ROUNDS; round += 1) {
    const previous = seriesByRound[round - 2] ?? [];
    if (previous.length === 0 || previous.some((series) => !series.complete)) break;
    if (reveal < round) break;
    const next: UniversePlayoffSeries[] = [];
    for (let index = 0; index < previous.length; index += 2) {
      const left = previous[index];
      const right = previous[index + 1];
      if (left === undefined || right === undefined) break;
      const leftWinner = left.winnerTeamId;
      const rightWinner = right.winnerTeamId;
      if (leftWinner === null || rightWinner === null) break;
      const leftRow = rowById.get(leftWinner);
      const rightRow = rowById.get(rightWinner);
      if (leftRow === undefined || rightRow === undefined) throw new Error('universe playoffs: missing advancing team');
      let highRow = leftRow;
      let lowRow = rightRow;
      if (round === 4) {
        const compare =
          rightRow.wins - leftRow.wins ||
          rightRow.pointDifferential - leftRow.pointDifferential ||
          rightRow.pointsFor - leftRow.pointsFor ||
          (leftRow.teamId < rightRow.teamId ? -1 : 1);
        if (compare > 0) {
          highRow = rightRow;
          lowRow = leftRow;
        }
      } else if (rightRow.seed < leftRow.seed) {
        highRow = rightRow;
        lowRow = leftRow;
      }
      const seriesSlot = index / 2;
      const conference = round === 4 ? null : round === 3 ? (seriesSlot === 0 ? 'east' : 'west') : seriesSlot < 2 ? 'east' : 'west';
      next.push(
        seriesFromResults({
          seriesId: `po-r${String(round)}-s${String(seriesSlot)}`,
          round,
          seriesSlot,
          conference,
          highSeed: highRow.seed,
          lowSeed: lowRow.seed,
          highTeamId: highRow.teamId,
          lowTeamId: lowRow.teamId,
          results: visibleResults,
          bestOf,
        }),
      );
    }
    if (next.length === 0) break;
    seriesByRound.push(next);
  }
  const allSeries = seriesByRound.flat();
  const finals = seriesByRound[3]?.[0];
  const championTeamId = finals?.complete === true ? finals.winnerTeamId : null;
  const runnerUpTeamId =
    finals?.complete === true ? (finals.winnerTeamId === finals.highTeamId ? finals.lowTeamId : finals.highTeamId) : null;
  const complete = championTeamId !== null && reveal >= 4;
  const finalsMvp = complete && championTeamId !== null ? finalsMvpOf(input.lock, championTeamId, visibleResults) : null;
  return {
    version: UNIVERSE_PROJECTION_VERSION,
    revealedThroughRound: reveal,
    series: allSeries,
    championTeamId: complete ? championTeamId : null,
    runnerUpTeamId: complete ? runnerUpTeamId : null,
    finalsMvpParticipantId: complete && finalsMvp !== null ? (finalsMvp.participantId as never) : null,
    complete,
  };
}

function userPlayoffFinishOf(
  userTeamId: FranchiseId,
  standings: { east: UniverseLeagueStandingRow[]; west: UniverseLeagueStandingRow[] },
  bracket: UniversePlayoffBracket,
  regularComplete: boolean,
): UniverseLeagueSeasonHistory['userPlayoffFinish'] {
  if (!regularComplete) return 'in-progress';
  const row = [...standings.east, ...standings.west].find((entry) => entry.teamId === userTeamId);
  if (row === undefined || !row.qualified) return 'missed';
  if (bracket.championTeamId === userTeamId) return 'champion';
  const userSeries = bracket.series.filter((series) => series.highTeamId === userTeamId || series.lowTeamId === userTeamId);
  const lost = userSeries.find((series) => series.complete && series.winnerTeamId !== userTeamId);
  const roundToFinish = (round: number): UniverseLeagueSeasonHistory['userPlayoffFinish'] =>
    round >= 4 ? 'finals' : round === 3 ? 'conference-finals' : round === 2 ? 'semifinals' : 'first-round';
  if (lost !== undefined) return roundToFinish(lost.round);
  // Qualified but not eliminated in a revealed completed series: still alive.
  return 'in-progress';
}

export function projectUniverseLeague(input: {
  readonly lock: UniverseLeagueLock;
  readonly results: readonly UniverseGameResult[];
  readonly revealedThroughRound: number;
  readonly revealedThroughPlayoffRound?: number;
}): UniverseLeagueProjection {
  const through = Math.max(0, Math.min(UNIVERSE_REGULAR_SEASON_ROUNDS, input.revealedThroughRound));
  const throughPlayoffs = Math.max(0, Math.min(UNIVERSE_PLAYOFF_ROUNDS, input.revealedThroughPlayoffRound ?? 0));
  const regularAll = input.results.filter((result) => result.phase === 'regular');
  const visibleRegular = regularAll
    .filter((result) => result.round <= through && result.slot <= through)
    .sort((left, right) => left.round - right.round || (left.gameId < right.gameId ? -1 : left.gameId > right.gameId ? 1 : 0));
  const accumulation = accumulateRegularGames(input.lock, visibleRegular);
  const standings = computeUniverseStandingsFromResults(input.lock, visibleRegular);
  const teamStats = teamStatsFromAccumulation(accumulation);
  const playerStats = playerStatsFromAccumulation(accumulation);
  const leaders = buildLeaders(playerStats);
  const regularComplete = through === UNIVERSE_REGULAR_SEASON_ROUNDS && visibleRegular.length === 1230;
  const awards = regularComplete ? buildAwards(input.lock, playerStats, standings) : [];
  const playoffs = projectUniversePlayoffBracket({
    lock: input.lock,
    standings,
    playoffResults: input.results,
    revealedThroughPlayoffRound: throughPlayoffs,
    regularComplete,
  });
  const championRow =
    playoffs.championTeamId === null
      ? undefined
      : [...standings.east, ...standings.west].find((row) => row.teamId === playoffs.championTeamId);
  const finalsSelection =
    playoffs.complete && playoffs.championTeamId !== null
      ? finalsMvpOf(
          input.lock,
          playoffs.championTeamId,
          input.results.filter(
            (result) => result.phase === 'playoff' && result.round >= UNIVERSE_PLAYOFF_ROUNDS && result.round <= throughPlayoffs,
          ),
        )
      : null;
  const allAwards = [...awards];
  if (playoffs.complete) {
    allAwards.push(
      finalsSelection === null
        ? awardOf('finals-mvp', 'Finals MVP', undefined, 'No qualifiers')
        : {
            awardId: 'finals-mvp' as const,
            title: 'Finals MVP',
            participantId: finalsSelection.participantId as never,
            displayName: finalsSelection.displayName,
            teamId: finalsSelection.teamId as never,
            teamDisplayName: finalsSelection.teamDisplayName,
            statLine: formatFinalsLine(finalsSelection.totals),
          },
    );
  }
  const userRow = [...standings.east, ...standings.west].find((row) => row.teamId === input.lock.userTeamId);
  const history: UniverseLeagueSeasonHistory = {
    seasonKey: input.lock.seasonKey,
    presetId: input.lock.presetId,
    rulesDigest: input.lock.rules.digest,
    userTeamId: input.lock.userTeamId,
    userWins: userRow?.wins ?? 0,
    userLosses: userRow?.losses ?? 0,
    userPlayoffFinish: userPlayoffFinishOf(input.lock.userTeamId, standings, playoffs, regularComplete),
    championTeamId: playoffs.championTeamId,
    championDisplayName: championRow?.displayName ?? null,
    runnerUpTeamId: playoffs.runnerUpTeamId,
    finalsMvpParticipantId: playoffs.finalsMvpParticipantId,
    finalsMvpDisplayName: finalsSelection?.displayName ?? null,
    awards: allAwards,
  };
  const base = {
    version: UNIVERSE_PROJECTION_VERSION,
    presetId: input.lock.presetId,
    runId: input.lock.runId,
    seasonKey: input.lock.seasonKey,
    userTeamId: input.lock.userTeamId,
    revealedThroughRound: through,
    revealedThroughPlayoffRound: throughPlayoffs,
    standings,
    teamStats,
    playerStats,
    leaders,
    awards: allAwards,
    playoffs,
    history,
  };
  const projectionDigest = universeDigest(canonicalJson(base));
  return universeLeagueProjectionSchema.parse({ ...base, projectionDigest });
}

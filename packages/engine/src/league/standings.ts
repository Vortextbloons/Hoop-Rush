import {
  CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS,
  CAP_RUSH_CONFERENCE_SIZE,
  capRushAlignmentOf,
  type CapRushConference,
  type CapRushDivision,
} from '@hoop-rush/data-contracts';
import { compareCodeUnits, resolveConferenceTieGroup } from './tiebreak.ts';
import type { LeagueAlignment, LeagueFieldTeam } from './types.ts';

interface HeadToHeadRecord {
  wins: number;
  losses: number;
}

export interface TeamTotals<Conference extends string = string, Division extends string = string> {
  readonly teamId: string;
  readonly displayName: string;
  readonly conference: Conference;
  readonly division: Division;
  wins: number;
  losses: number;
  conferenceWins: number;
  conferenceLosses: number;
  pointsFor: number;
  pointsAgainst: number;
  readonly headToHead: Map<string, HeadToHeadRecord>;
}

export function createTeamTotals<Conference extends string, Division extends string>(
  team: LeagueFieldTeam,
  alignment: LeagueAlignment<Conference, Division>,
): TeamTotals<Conference, Division> {
  return {
    teamId: team.teamId,
    displayName: team.displayName,
    conference: alignment.conference,
    division: alignment.division,
    wins: 0,
    losses: 0,
    conferenceWins: 0,
    conferenceLosses: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    headToHead: new Map(),
  };
}

export function recordHeadToHead(winner: TeamTotals, loser: TeamTotals): void {
  winner.wins += 1;
  loser.losses += 1;
  if (winner.conference === loser.conference) {
    winner.conferenceWins += 1;
    loser.conferenceLosses += 1;
  }
  const winnerRecord = winner.headToHead.get(loser.teamId) ?? { wins: 0, losses: 0 };
  winnerRecord.wins += 1;
  winner.headToHead.set(loser.teamId, winnerRecord);
  const loserRecord = loser.headToHead.get(winner.teamId) ?? { wins: 0, losses: 0 };
  loserRecord.losses += 1;
  loser.headToHead.set(winner.teamId, loserRecord);
}

export function recordForfeit(
  home: TeamTotals,
  away: TeamTotals,
  losingSides: readonly ('home' | 'away')[],
): void {
  const homeLost = losingSides.includes('home');
  const awayLost = losingSides.includes('away');
  if (homeLost && awayLost) {
    home.losses += 1;
    away.losses += 1;
    if (home.conference === away.conference) {
      home.conferenceLosses += 1;
      away.conferenceLosses += 1;
    }
    return;
  }
  if (homeLost) {
    recordHeadToHead(away, home);
    return;
  }
  recordHeadToHead(home, away);
}

export function recordPlayed(
  home: TeamTotals,
  away: TeamTotals,
  homePoints: number,
  awayPoints: number,
): void {
  const homeWon = homePoints > awayPoints;
  recordHeadToHead(homeWon ? home : away, homeWon ? away : home);
  home.pointsFor += homePoints;
  home.pointsAgainst += awayPoints;
  away.pointsFor += awayPoints;
  away.pointsAgainst += homePoints;
}

export function rankConferenceTeams<T extends TeamTotals>(
  teams: readonly T[],
  headToHead: Parameters<typeof resolveConferenceTieGroup>[1],
): T[] {
  const byWins = new Map<number, T[]>();
  for (const team of teams) {
    const group = byWins.get(team.wins) ?? [];
    group.push(team);
    byWins.set(team.wins, group);
  }
  const orderedWins = [...byWins.keys()].sort((left, right) => right - left);
  const ordered: T[] = [];
  for (const wins of orderedWins) {
    const group = byWins.get(wins) ?? [];
    ordered.push(...resolveConferenceTieGroup(group, headToHead));
  }
  return ordered;
}

export interface LeagueStanding<
  Conference extends string = string,
  Division extends string = string,
> {
  readonly teamId: string;
  readonly displayName: string;
  readonly conference: Conference;
  readonly division: Division;
  readonly wins: number;
  readonly losses: number;
  readonly conferenceWins: number;
  readonly conferenceLosses: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
  readonly pointDifferential: number;
  readonly seed: number;
  readonly qualified: boolean;
}

export function conferenceStandingOf<Conference extends string, Division extends string>(
  team: TeamTotals<Conference, Division>,
  seed: number,
  playoffTeams: number,
): LeagueStanding<Conference, Division> {
  return {
    teamId: team.teamId,
    displayName: team.displayName,
    conference: team.conference,
    division: team.division,
    wins: team.wins,
    losses: team.losses,
    conferenceWins: team.conferenceWins,
    conferenceLosses: team.conferenceLosses,
    pointsFor: team.pointsFor,
    pointsAgainst: team.pointsAgainst,
    pointDifferential: team.pointsFor - team.pointsAgainst,
    seed,
    qualified: seed <= playoffTeams,
  };
}

/** Win percentage rounded to three decimals; 0 with no games played. */
export function winPctRounded(wins: number, gamesPlayed: number): number {
  return gamesPlayed === 0 ? 0 : Math.round((wins / gamesPlayed) * 1000) / 1000;
}

/**
 * Signed current streak after one result: same sign extends the run, the
 * opposite sign restarts it at ±1, and zero starts at ±1.
 */
export function nextStreakValue(streak: number, result: 1 | -1): number {
  if (streak === 0) return result;
  return Math.sign(streak) === result ? streak + result : result;
}

export interface SimpleStandingLine {
  readonly teamId: string;
  readonly winPct: number;
  readonly pointDifferential: number;
  readonly pointsFor: number;
}

/**
 * Plain standings order used by modes without head-to-head tiebreaks:
 * win percentage, then point differential, then points scored, then team id.
 */
export function compareSimpleStandings(
  left: SimpleStandingLine,
  right: SimpleStandingLine,
): number {
  return (
    right.winPct - left.winPct ||
    right.pointDifferential - left.pointDifferential ||
    right.pointsFor - left.pointsFor ||
    compareCodeUnits(left.teamId, right.teamId)
  );
}

export interface TeamGameLine {
  readonly phase: string;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homePoints: number;
  readonly awayPoints: number;
}

export interface TeamRecord {
  readonly wins: number;
  readonly losses: number;
  readonly gamesPlayed: number;
  readonly pointDifferential: number;
}

/**
 * One team's record over completed games, optionally restricted to a phase
 * and to its most recent `last` matching games. A tied score counts as a
 * loss for the home side (and a win for the away side), matching the
 * historical tally in every mode that completed games cannot tie.
 */
export function teamRecordOfGames(
  games: readonly TeamGameLine[],
  teamId: string,
  options?: { readonly phase?: string; readonly last?: number },
): TeamRecord {
  let wins = 0;
  let losses = 0;
  let pointDifferential = 0;
  const matching = games.filter(
    (game) =>
      (options?.phase === undefined || game.phase === options.phase) &&
      (game.homeTeamId === teamId || game.awayTeamId === teamId),
  );
  const selected =
    options?.last === undefined ? matching : matching.slice(-Math.max(0, options.last));
  for (const game of selected) {
    const isHome = game.homeTeamId === teamId;
    const teamPoints = isHome ? game.homePoints : game.awayPoints;
    const opponentPoints = isHome ? game.awayPoints : game.homePoints;
    pointDifferential += teamPoints - opponentPoints;
    if (teamPoints > opponentPoints) wins += 1;
    else losses += 1;
  }
  return { wins, losses, gamesPlayed: wins + losses, pointDifferential };
}

export function playoffSeedsOf(
  rows: readonly { readonly teamId: string; readonly qualified: boolean }[],
): string[] {
  return rows.filter((row) => row.qualified).map((row) => row.teamId);
}

type StandingTeamTotals = TeamTotals<CapRushConference, CapRushDivision>;
type StandingRow = LeagueStanding<CapRushConference, CapRushDivision>;

export interface LeagueStandingGame {
  readonly id: string;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly outcome:
    | { readonly kind: 'played'; readonly homePoints: number; readonly awayPoints: number }
    | { readonly kind: 'forfeit'; readonly losingSides: readonly ('home' | 'away')[] };
}

export function buildNbaConferenceStandings<Raw>(input: {
  readonly field: readonly LeagueFieldTeam[];
  readonly label: string;
  readonly rawGames: readonly Raw[];
  readonly parseGame: (raw: Raw) => LeagueStandingGame;
  readonly tiebreak: 'pairwise' | 'tied-group';
  readonly duplicateGameMessage?: (id: string) => string;
  readonly unknownTeamMessage?: (id: string) => string;
  readonly conferenceSizeMessage?: (conference: CapRushConference, size: number) => string;
  readonly validateTotals?: (totals: ReadonlyMap<string, StandingTeamTotals>) => void;
}): {
  readonly west: StandingRow[];
  readonly east: StandingRow[];
  readonly qualifiedTeamIds: string[];
  readonly totals: ReadonlyMap<string, StandingTeamTotals>;
} {
  const totals = new Map<string, StandingTeamTotals>();
  for (const team of input.field) {
    totals.set(team.teamId, createTeamTotals(team, capRushAlignmentOf(team.teamId)));
  }
  const seen = new Set<string>();
  for (const raw of input.rawGames) {
    const game = input.parseGame(raw);
    if (seen.has(game.id)) {
      throw new Error(
        input.duplicateGameMessage?.(game.id) ??
          `${input.label} standings: duplicate game ${game.id}`,
      );
    }
    seen.add(game.id);
    const home = totals.get(game.homeTeamId);
    const away = totals.get(game.awayTeamId);
    if (home === undefined || away === undefined) {
      throw new Error(
        input.unknownTeamMessage?.(game.id) ??
          `${input.label} standings: ${game.id} references an unknown team`,
      );
    }
    if (game.outcome.kind === 'played') {
      recordPlayed(home, away, game.outcome.homePoints, game.outcome.awayPoints);
    } else {
      recordForfeit(home, away, game.outcome.losingSides);
    }
  }
  input.validateTotals?.(totals);
  const byConference: Record<CapRushConference, StandingRow[]> = { west: [], east: [] };
  const qualifiedTeamIds: string[] = [];
  for (const conference of ['west', 'east'] as const) {
    const teams = [...totals.values()].filter((team) => team.conference === conference);
    if (teams.length !== CAP_RUSH_CONFERENCE_SIZE) {
      throw new Error(
        input.conferenceSizeMessage?.(conference, teams.length) ??
          `${input.label} standings: ${conference} holds ${String(teams.length)} teams`,
      );
    }
    const ordered = rankConferenceTeams(teams, input.tiebreak);
    byConference[conference] = ordered.map((team, index) =>
      conferenceStandingOf(team, index + 1, CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS),
    );
    for (const team of ordered.slice(0, CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS)) {
      qualifiedTeamIds.push(team.teamId);
    }
  }
  return { ...byConference, qualifiedTeamIds, totals };
}

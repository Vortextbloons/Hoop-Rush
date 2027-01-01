import type { UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';
import { formatPositions } from '#lib/player-positions.js';
import { perGameOf, seasonLineOf, type PlayerPerGame } from './universe-league.ts';
import { normalizeSearchText } from './universe-search.ts';

/**
 * League player directory presenter: one row per active or unsigned player
 * with the facts discovery filters need. Pure aggregation over the run —
 * season lines merge across team stints, traded players rank once.
 */

export interface LeagueDirectoryRow {
  readonly player: UniversePlayer;
  readonly teamName: string;
  readonly teamAbbreviation: string;
  readonly positionsLabel: string;
  readonly primaryPosition: string;
  readonly age: number;
  readonly overall: number;
  readonly potential: number;
  readonly salaryDollars: number;
  readonly yearsRemaining: number;
  readonly isFreeAgent: boolean;
  readonly isRookie: boolean;
  readonly injuredGamesRemaining: number;
  readonly onTradeBlock: boolean;
  readonly isUserPlayer: boolean;
  readonly formerUserTeam: boolean;
  readonly improvement: number | null;
  readonly perGame: PlayerPerGame | null;
}

export type LeagueDirectoryPreset =
  'under-23-stars' | 'expiring-contracts' | 'available-centers' | 'top-scorers' | 'trade-block' | 'highest-paid' | 'former-players';

export const LEAGUE_DIRECTORY_PRESETS: readonly { readonly id: LeagueDirectoryPreset; readonly label: string }[] = [
  { id: 'under-23-stars', label: 'Best under 23' },
  { id: 'expiring-contracts', label: 'Expiring contracts' },
  { id: 'available-centers', label: 'Available centers' },
  { id: 'top-scorers', label: 'Top scorers' },
  { id: 'trade-block', label: 'Trade block' },
  { id: 'highest-paid', label: 'Highest paid' },
  { id: 'former-players', label: 'Former players' },
];

export interface LeagueDirectoryFilters {
  readonly query: string;
  readonly teamId: string | null;
  readonly position: string | null;
  readonly freeAgentsOnly: boolean;
  readonly rookiesOnly: boolean;
  readonly injuredOnly: boolean;
  readonly preset: LeagueDirectoryPreset | null;
}

export const EMPTY_LEAGUE_DIRECTORY_FILTERS: LeagueDirectoryFilters = {
  query: '',
  teamId: null,
  position: null,
  freeAgentsOnly: false,
  rookiesOnly: false,
  injuredOnly: false,
  preset: null,
};

export function leagueDirectoryRows(run: UniverseState): readonly LeagueDirectoryRow[] {
  const teamById = new Map(run.teams.map((team) => [team.teamId, team]));
  const tradeBlockIds = new Set((run.tradeRumors ?? []).filter((rumor) => rumor.status === 'open').map((rumor) => rumor.playerId));
  const rows: LeagueDirectoryRow[] = [];
  const consider = (player: UniversePlayer, isFreeAgent: boolean): void => {
    const team = teamById.get(player.teamId);
    const positions = formatPositions(player.positions.playable);
    const health = run.season.health[player.teamId]?.players[player.playerId];
    const history = player.developmentHistory ?? [];
    const first = history[0];
    const last = history.at(-1);
    rows.push({
      player,
      teamName: isFreeAgent ? 'Free agent' : (team?.displayName ?? player.teamId),
      teamAbbreviation: isFreeAgent ? 'FA' : (team?.abbreviation ?? player.teamId.slice(0, 3).toUpperCase()),
      positionsLabel: positions,
      primaryPosition: player.positions.playable[0] ?? '',
      age: player.age,
      overall: Math.round(player.summaryRatings.overallRating),
      potential: Math.round(player.potentialOverall),
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      isFreeAgent,
      isRookie: player.isRookie,
      injuredGamesRemaining: health?.injuryGamesRemaining ?? 0,
      onTradeBlock: tradeBlockIds.has(player.playerId),
      isUserPlayer: !isFreeAgent && player.teamId === run.userTeamId,
      formerUserTeam:
        !isFreeAgent &&
        player.teamId !== run.userTeamId &&
        ((player.careerTotals?.seasons.some((season) => season.teamId === run.userTeamId) ?? false) ||
          (player.careerEvents ?? []).some(
            (event) => event.teamId === run.userTeamId && (event.kind === 'traded' || event.kind === 'signed' || event.kind === 'drafted'),
          )),
      improvement: first !== undefined && last !== undefined && history.length > 1 ? last.overall - first.overall : null,
      perGame: perGameOf(seasonLineOf(run.season.playerStats, player.playerId)),
    });
  };
  for (const player of run.players) consider(player, false);
  for (const player of run.freeAgentPlayers) consider(player, true);
  return rows;
}

function matchesPreset(row: LeagueDirectoryRow, preset: LeagueDirectoryPreset): boolean {
  switch (preset) {
    case 'under-23-stars':
      return row.age <= 23 && row.overall >= 80;
    case 'expiring-contracts':
      return row.yearsRemaining <= 1 && row.overall >= 75;
    case 'available-centers':
      return row.primaryPosition === 'C';
    case 'top-scorers':
      return (row.perGame?.pointsPerGame ?? 0) >= 20;
    case 'trade-block':
      return row.onTradeBlock;
    case 'highest-paid':
      // Era-relative: handled in filterLeagueDirectory against the pool max.
      return true;
    case 'former-players':
      return row.formerUserTeam;
  }
}

export function filterLeagueDirectory(rows: readonly LeagueDirectoryRow[], filters: LeagueDirectoryFilters): readonly LeagueDirectoryRow[] {
  const query = normalizeSearchText(filters.query);
  const maxSalary = rows.reduce((max, row) => Math.max(max, row.salaryDollars), 0);
  return rows.filter((row) => {
    if (filters.preset === 'highest-paid' && row.salaryDollars < maxSalary * 0.6) return false;
    if (filters.preset !== null && !matchesPreset(row, filters.preset)) return false;
    if (filters.teamId !== null && row.player.teamId !== filters.teamId) return false;
    if (filters.position !== null && !row.player.positions.playable.includes(filters.position as never)) return false;
    if (filters.freeAgentsOnly && !row.isFreeAgent) return false;
    if (filters.rookiesOnly && !row.isRookie) return false;
    if (filters.injuredOnly && row.injuredGamesRemaining <= 0) return false;
    if (query !== '' && !normalizeSearchText(row.player.displayName).includes(query)) return false;
    return true;
  });
}

export type LeagueDirectorySort = 'overall' | 'points' | 'salary' | 'age' | 'improvement';

export function sortLeagueDirectory(rows: readonly LeagueDirectoryRow[], sort: LeagueDirectorySort): readonly LeagueDirectoryRow[] {
  const sorted = [...rows];
  switch (sort) {
    case 'points':
      sorted.sort((a, b) => (b.perGame?.pointsPerGame ?? -1) - (a.perGame?.pointsPerGame ?? -1) || b.overall - a.overall);
      break;
    case 'salary':
      sorted.sort((a, b) => b.salaryDollars - a.salaryDollars || b.overall - a.overall);
      break;
    case 'age':
      sorted.sort((a, b) => a.age - b.age || b.overall - a.overall);
      break;
    case 'improvement':
      sorted.sort((a, b) => (b.improvement ?? -999) - (a.improvement ?? -999) || b.overall - a.overall);
      break;
    case 'overall':
      sorted.sort((a, b) => b.overall - a.overall || (b.perGame?.pointsPerGame ?? 0) - (a.perGame?.pointsPerGame ?? 0));
      break;
  }
  return sorted;
}

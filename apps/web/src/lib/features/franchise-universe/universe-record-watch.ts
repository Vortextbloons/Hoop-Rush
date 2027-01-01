import type { FranchiseId, UniverseCareerStatLine, UniverseState } from '@hoop-rush/data-contracts';
import { perGameOf, seasonLineOf } from './universe-league.ts';
import { playerCareerTotalsOf } from './universe-player-profile-presenter.ts';

/**
 * Career accounting read-models for the record book: all-time leaderboards
 * over exact folded totals (active, unsigned, and retired players), the
 * franchise's own legends, and live record chases. Totals are recorded in
 * this save — pre-save baselines are never manufactured from rounded rates.
 */

export type CareerLeaderCategory = 'points' | 'rebounds' | 'assists' | 'steals' | 'blocks' | 'threes' | 'games';

export interface CareerLeaderEntry {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamAbbreviation: string;
  readonly value: number;
  readonly isRetired: boolean;
  readonly isUserPlayer: boolean;
}

const CATEGORY_FIELDS: Readonly<Record<CareerLeaderCategory, keyof UniverseCareerStatLine>> = {
  points: 'points',
  rebounds: 'rebounds',
  assists: 'assists',
  steals: 'steals',
  blocks: 'blocks',
  threes: 'tpm',
  games: 'gamesPlayed',
};

export const CAREER_LEADER_CATEGORIES = Object.keys(CATEGORY_FIELDS) as CareerLeaderCategory[];

interface CareerPoolEntry {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: FranchiseId;
  readonly regular: UniverseCareerStatLine;
  readonly championships: number;
  readonly honorsCount: number;
  readonly userSeasons: number;
  readonly isRetired: boolean;
  readonly isUserPlayer: boolean;
}

function careerPoolOf(state: UniverseState): readonly CareerPoolEntry[] {
  const entries: CareerPoolEntry[] = [];
  for (const player of [...state.players, ...state.freeAgentPlayers]) {
    const totals = playerCareerTotalsOf(state, player);
    entries.push({
      playerId: player.playerId,
      displayName: player.displayName,
      teamId: player.teamId,
      regular: totals.regular,
      championships: totals.championships,
      honorsCount: player.careerTotals?.honors.length ?? 0,
      userSeasons: (player.careerTotals?.seasons ?? []).filter((season) => season.teamId === state.userTeamId).length,
      isRetired: false,
      isUserPlayer: player.teamId === state.userTeamId,
    });
  }
  for (const record of state.retiredPlayers ?? []) {
    entries.push({
      playerId: record.playerId,
      displayName: record.displayName,
      teamId: record.teamId,
      regular: record.careerTotals.regular,
      championships: record.careerTotals.championships,
      honorsCount: record.careerTotals.honors.length,
      userSeasons: record.careerTotals.seasons.filter((season) => season.teamId === state.userTeamId).length,
      isRetired: true,
      isUserPlayer: record.teamId === state.userTeamId,
    });
  }
  return entries;
}

/** All-time (recorded-in-this-save) leaderboards, top 10 per category. */
export function buildUniverseCareerLeaders(state: UniverseState): Readonly<Record<CareerLeaderCategory, readonly CareerLeaderEntry[]>> {
  const teamById = new Map(state.teams.map((team) => [team.teamId, team]));
  const pool = careerPoolOf(state);
  const toEntry = (entry: CareerPoolEntry, category: CareerLeaderCategory): CareerLeaderEntry => ({
    playerId: entry.playerId,
    displayName: entry.displayName,
    teamId: entry.teamId,
    teamAbbreviation: teamById.get(entry.teamId)?.abbreviation ?? entry.teamId.slice(0, 3).toUpperCase(),
    value: entry.regular[CATEGORY_FIELDS[category]],
    isRetired: entry.isRetired,
    isUserPlayer: entry.isUserPlayer,
  });
  const result = {} as Record<CareerLeaderCategory, readonly CareerLeaderEntry[]>;
  for (const category of CAREER_LEADER_CATEGORIES) {
    result[category] = pool
      .map((entry) => toEntry(entry, category))
      .filter((entry) => entry.value > 0)
      .sort((a, b) => b.value - a.value || a.displayName.localeCompare(b.displayName))
      .slice(0, 10);
  }
  return result;
}

export interface FranchiseLegend {
  readonly title: string;
  readonly playerId: string | null;
  readonly playerName: string;
  readonly detail: string;
}

/** Automatic franchise distinctions from recorded career accounting. */
export function buildFranchiseLegends(state: UniverseState): readonly FranchiseLegend[] {
  const pool = careerPoolOf(state).filter((entry) => entry.isUserPlayer || entry.userSeasons > 0);
  if (pool.length === 0) return [];
  const userTeam = state.teams.find((team) => team.teamId === state.userTeamId);
  const teamName = userTeam?.displayName ?? 'the franchise';
  const legends: FranchiseLegend[] = [];
  const best = (pick: (entry: CareerPoolEntry) => number): CareerPoolEntry | null =>
    pool.reduce<CareerPoolEntry | null>((top, entry) => (top === null || pick(entry) > pick(top) ? entry : top), null);
  const scorer = best((entry) => entry.regular.points);
  if (scorer !== null && scorer.regular.points > 0) {
    legends.push({
      title: 'All-time leading scorer',
      playerId: scorer.isRetired ? null : scorer.playerId,
      playerName: scorer.displayName,
      detail: `${scorer.regular.points.toLocaleString()} recorded points for ${teamName}`,
    });
  }
  const games = best((entry) => entry.regular.gamesPlayed);
  if (games !== null && games.regular.gamesPlayed > 0) {
    legends.push({
      title: 'Most games played',
      playerId: games.isRetired ? null : games.playerId,
      playerName: games.displayName,
      detail: `${games.regular.gamesPlayed.toLocaleString()} recorded games`,
    });
  }
  const assists = best((entry) => entry.regular.assists);
  if (assists !== null && assists.regular.assists > 0) {
    legends.push({
      title: 'All-time assist leader',
      playerId: assists.isRetired ? null : assists.playerId,
      playerName: assists.displayName,
      detail: `${assists.regular.assists.toLocaleString()} recorded assists`,
    });
  }
  const decorated = best((entry) => entry.championships * 10 + entry.honorsCount);
  if (decorated !== null && (decorated.championships > 0 || decorated.honorsCount > 0)) {
    legends.push({
      title: 'Most decorated',
      playerId: decorated.isRetired ? null : decorated.playerId,
      playerName: decorated.displayName,
      detail: `${String(decorated.championships)} title${decorated.championships === 1 ? '' : 's'} · ${String(decorated.honorsCount)} recorded honors`,
    });
  }
  const longevity = best((entry) => entry.userSeasons * 1000 + entry.regular.gamesPlayed);
  if (longevity !== null && longevity.userSeasons > 1) {
    legends.push({
      title: 'Longest-serving player',
      playerId: longevity.isRetired ? null : longevity.playerId,
      playerName: longevity.displayName,
      detail: `${String(longevity.userSeasons)} recorded seasons with ${teamName}`,
    });
  }
  return legends;
}

export interface RecordChase {
  readonly playerId: string;
  readonly playerName: string;
  readonly teamAbbreviation: string;
  readonly category: CareerLeaderCategory;
  readonly categoryLabel: string;
  readonly value: number;
  readonly gap: number;
  readonly aheadName: string;
  readonly isUserPlayer: boolean;
  readonly gamesEstimate: number | null;
}

const CHASE_CATEGORIES: readonly { readonly category: CareerLeaderCategory; readonly label: string; readonly unit: string }[] = [
  { category: 'points', label: 'Scoring', unit: 'points' },
  { category: 'assists', label: 'Playmaking', unit: 'assists' },
  { category: 'rebounds', label: 'Rebounding', unit: 'rebounds' },
];

/**
 * Who is closing on whom: entries within reach of the next rung (or any of
 * your players in the top 10), with an honest games-to-catch estimate from
 * the current season's rate when one exists.
 */
export function buildRecordChases(
  state: UniverseState,
  leaders: Readonly<Record<CareerLeaderCategory, readonly CareerLeaderEntry[]>>,
  limit = 3,
): readonly RecordChase[] {
  const chases: RecordChase[] = [];
  const perGameByPlayer = new Map<string, ReturnType<typeof perGameOf>>();
  const rateOf = (playerId: string, category: CareerLeaderCategory): number | null => {
    if (!perGameByPlayer.has(playerId)) {
      perGameByPlayer.set(playerId, perGameOf(seasonLineOf(state.season.playerStats, playerId)));
    }
    const line = perGameByPlayer.get(playerId);
    if (line === null || line === undefined) return null;
    return category === 'points' ? line.pointsPerGame : category === 'assists' ? line.assistsPerGame : line.reboundsPerGame;
  };
  for (const { category, label, unit } of CHASE_CATEGORIES) {
    const board = leaders[category];
    for (let index = 1; index < board.length; index += 1) {
      const entry = board[index];
      const ahead = board[index - 1];
      if (entry === undefined || ahead === undefined) continue;
      const gap = ahead.value - entry.value;
      if (gap <= 0) continue;
      const withinReach = ahead.value > 0 && gap / ahead.value <= 0.1;
      if (!entry.isUserPlayer && !withinReach) continue;
      const rate = entry.isRetired ? null : rateOf(entry.playerId, category);
      chases.push({
        playerId: entry.playerId,
        playerName: entry.displayName,
        teamAbbreviation: entry.teamAbbreviation,
        category,
        categoryLabel: `${label} · ${unit}`,
        value: entry.value,
        gap,
        aheadName: ahead.displayName,
        isUserPlayer: entry.isUserPlayer,
        gamesEstimate: rate !== null && rate > 0 ? Math.ceil(gap / rate) : null,
      });
    }
  }
  chases.sort((a, b) => a.gap / Math.max(1, a.value) - b.gap / Math.max(1, b.value));
  const seen = new Set<string>();
  return chases
    .filter((chase) => {
      if (seen.has(chase.playerId)) return false;
      seen.add(chase.playerId);
      return true;
    })
    .slice(0, limit);
}

/**
 * Pure presentation helpers for the Universe edition.
 *
 * No locale, clock, RNG, storage, or engine access: every function is a
 * deterministic function of its arguments so league screens render the same
 * numbers in tests, SSR, and the browser.
 */
import type {
  UniverseGameResult,
  UniverseLeagueLeaderCategory,
  UniverseLeaguePlayerStats,
  UniverseLeagueStandingRow,
  UniversePlayoffSeries,
  UniverseRegularGamePlan,
} from '@hoop-rush/data-contracts';

export type StatViewMode = 'perGame' | 'totals';
export type TeamNameMap = ReadonlyMap<string, string>;

const EMPTY = '—';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function finite(value: number): boolean {
  return Number.isFinite(value);
}

/** 1 -> "1st", 2 -> "2nd", 11 -> "11th", 23 -> "23rd". */
export function ordinal(n: number): string {
  if (!finite(n)) return EMPTY;
  const abs = Math.abs(Math.trunc(n));
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}${'th'}`;
  switch (abs % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function seedLabel(seed: number): string {
  return ordinal(seed);
}

/** Win percentage in conventional form: 0.650, 1.000, .000 stays "0.000" when 0 games? No: guarded. */
export function formatWinPct(winPct: number, gamesPlayed?: number): string {
  if (!finite(winPct)) return EMPTY;
  if (gamesPlayed !== undefined && gamesPlayed <= 0) return EMPTY;
  const clamped = Math.min(1, Math.max(0, winPct));
  return clamped.toFixed(3);
}

/** Fraction 0..1 -> "45.2%". Values already >1 are treated as percents. */
export function formatPercent(value: number, digits = 1): string {
  if (!finite(value)) return EMPTY;
  const pct = Math.abs(value) > 1 ? value : value * 100;
  return `${pct.toFixed(digits)}%`;
}

export function formatRecord(wins: number, losses: number): string {
  if (!finite(wins) || !finite(losses)) return EMPTY;
  return `${Math.trunc(wins)}-${Math.trunc(losses)}`;
}

/** Signed integer: +12, -3, 0. */
export function formatSigned(value: number): string {
  if (!finite(value)) return EMPTY;
  const n = Math.trunc(value);
  return n > 0 ? `+${n}` : `${n}`;
}

/** Games behind from the leader row of the same table. 0 -> "—". */
export function gamesBehind(
  row: Pick<UniverseLeagueStandingRow, 'wins' | 'losses'>,
  leader: Pick<UniverseLeagueStandingRow, 'wins' | 'losses'>,
): number {
  return Math.max(0, (leader.wins - row.wins + (row.losses - leader.losses)) / 2);
}

export function formatGamesBehind(gb: number): string {
  if (!finite(gb) || gb <= 0) return EMPTY;
  return Number.isInteger(gb) ? `${gb}` : gb.toFixed(1);
}

/** Per-game value rounded to one decimal: (27.24) -> "27.2", integers -> "27.0". */
export function perGameValue(total: number, games: number): number {
  if (!finite(total) || !finite(games) || games <= 0) return 0;
  return Math.round((total / games) * 10) / 10;
}

export function formatPerGame(total: number, games: number): string {
  if (!finite(total) || !finite(games) || games <= 0) return EMPTY;
  return perGameValue(total, games).toFixed(1);
}

/** Format a raw stat under the active view: totals stay integers, per-game gets one decimal. */
export function formatStatValue(total: number, games: number, mode: StatViewMode): string {
  if (!finite(total)) return EMPTY;
  if (mode === 'totals') return `${Math.trunc(total)}`;
  return formatPerGame(total, games);
}

export function formatMadeAttempted(box: { made: number; attempted: number }): string {
  return `${box.made}-${box.attempted}`;
}

/** Shooting split as a percent, or "—" with no attempts. */
export function formatShootingPct(box: { made: number; attempted: number }): string {
  if (box.attempted <= 0) return EMPTY;
  return formatPercent(box.made / box.attempted, 1);
}

/** Game minutes are recorded as whole minutes; keep them plain. */
export function formatMinutes(minutes: number): string {
  if (!finite(minutes)) return EMPTY;
  return `${Math.trunc(minutes)}`;
}

const PHASE_LABELS: Readonly<Record<string, string>> = {
  draft: 'Draft',
  'regular-season': 'Regular season',
  regular: 'Regular season',
  playoffs: 'Playoffs',
  playoff: 'Playoffs',
  complete: 'Season complete',
  finished: 'Season complete',
};

export function formatPhaseLabel(phase: string | null | undefined): string {
  if (phase === null || phase === undefined || phase.trim() === '') return EMPTY;
  const key = phase.trim().toLowerCase();
  const known = PHASE_LABELS[key];
  if (known !== undefined) return known;
  return key
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

const PLAYOFF_FINISH_LABELS: Readonly<Record<string, string>> = {
  'in-progress': 'Season in progress',
  missed: 'Missed playoffs',
  'first-round': 'First round',
  semifinals: 'Semifinals',
  'conference-finals': 'Conference finals',
  finals: 'Finals',
  champion: 'Champion',
};

export function formatPlayoffFinish(finish: string | null | undefined): string {
  if (!finish) return EMPTY;
  return PLAYOFF_FINISH_LABELS[finish] ?? formatPhaseLabel(finish);
}

const PLAYOFF_ROUND_LABELS: readonly string[] = ['First round', 'Semifinals', 'Conference finals', 'Finals'];

export function playoffRoundLabel(round: number): string {
  return PLAYOFF_ROUND_LABELS[round - 1] ?? `Round ${round}`;
}

/** Short round label for bracket column heads: R1..R4 with names on wide screens via title attr. */
export function playoffRoundShortLabel(round: number): string {
  return `Round ${round}`;
}

export const LEADER_CATEGORY_LABELS: Readonly<Record<UniverseLeagueLeaderCategory, string>> = {
  points: 'Points',
  rebounds: 'Rebounds',
  assists: 'Assists',
  steals: 'Steals',
  blocks: 'Blocks',
  threes: 'Threes',
};

export function leaderCategoryLabel(category: UniverseLeagueLeaderCategory): string {
  return LEADER_CATEGORY_LABELS[category];
}

/** Raw counting total behind a leaderboard category. */
export function categoryTotal(stats: UniverseLeaguePlayerStats, category: UniverseLeagueLeaderCategory): number {
  switch (category) {
    case 'points':
      return stats.points;
    case 'rebounds':
      return stats.rebounds.total;
    case 'assists':
      return stats.assists;
    case 'steals':
      return stats.steals;
    case 'blocks':
      return stats.blocks;
    case 'threes':
      return stats.threes.made;
  }
}

export function categoryValue(stats: UniverseLeaguePlayerStats, category: UniverseLeagueLeaderCategory, mode: StatViewMode): number {
  const total = categoryTotal(stats, category);
  return mode === 'perGame' ? perGameValue(total, stats.gamesPlayed) : total;
}

export function formatCategoryValue(stats: UniverseLeaguePlayerStats, category: UniverseLeagueLeaderCategory, mode: StatViewMode): string {
  return formatStatValue(categoryTotal(stats, category), stats.gamesPlayed, mode);
}

export interface PlayerStatsFilter {
  query?: string;
  teamId?: string | null;
  category?: UniverseLeagueLeaderCategory;
  mode?: StatViewMode;
}

/**
 * Sort (and optionally filter) player season stats for a table.
 * Primary: chosen category under the active view. Ties: more total
 * counting value, then name A-Z, then participant id — fully deterministic.
 */
export function sortPlayerStats(stats: readonly UniverseLeaguePlayerStats[], options: PlayerStatsFilter = {}): UniverseLeaguePlayerStats[] {
  const category = options.category ?? 'points';
  const mode = options.mode ?? 'perGame';
  const query = (options.query ?? '').trim().toLowerCase();
  const teamId = options.teamId ?? null;
  return stats
    .filter((row) => {
      if (teamId !== null && teamId !== '' && row.teamId !== teamId) return false;
      if (query !== '' && !row.displayName.toLowerCase().includes(query) && !row.teamDisplayName.toLowerCase().includes(query))
        return false;
      return true;
    })
    .slice()
    .sort((a, b) => {
      const byView = categoryValue(b, category, mode) - categoryValue(a, category, mode);
      if (byView !== 0) return byView;
      const byTotal = categoryTotal(b, category) - categoryTotal(a, category);
      if (byTotal !== 0) return byTotal;
      const byName = a.displayName.localeCompare(b.displayName);
      if (byName !== 0) return byName;
      return a.participantId.localeCompare(b.participantId);
    });
}

export interface LeaderRow {
  rank: number;
  participantId: string;
  displayName: string;
  teamId: string;
  teamDisplayName: string;
  gamesPlayed: number;
  total: number;
  value: number;
}

/** Derive a top-N leaderboard from season stats when no projection leaders are supplied. */
export function buildLeaders(
  stats: readonly UniverseLeaguePlayerStats[],
  category: UniverseLeagueLeaderCategory,
  mode: StatViewMode,
  limit = 10,
): LeaderRow[] {
  return sortPlayerStats(stats, { category, mode })
    .slice(0, Math.max(0, limit))
    .map((row, index) => ({
      rank: index + 1,
      participantId: row.participantId,
      displayName: row.displayName,
      teamId: row.teamId,
      teamDisplayName: row.teamDisplayName,
      gamesPlayed: row.gamesPlayed,
      total: categoryTotal(row, category),
      value: categoryValue(row, category, mode),
    }));
}

/* ------------------------------------------------------------------ */
/* Schedule reveal logic — future scores must never reach the screen.  */
/* ------------------------------------------------------------------ */

export type ResultsByGame = ReadonlyMap<string, UniverseGameResult>;

export function normalizeResults(results: ResultsByGame | readonly UniverseGameResult[] | null | undefined): ResultsByGame {
  if (results === null || results === undefined) return new Map();
  if (Array.isArray(results)) {
    const list: readonly UniverseGameResult[] = results;
    return new Map(list.map((result) => [result.gameId, result]));
  }
  return results as ResultsByGame;
}

/**
 * The only sanctioned way to read a score for a planned game: the result
 * exists in the map AND the game's round has been revealed. Any other
 * combination renders as unplayed, whatever the underlying data holds.
 */
export function revealedResultForGame(
  game: Pick<UniverseRegularGamePlan, 'gameId' | 'round'>,
  results: ResultsByGame | readonly UniverseGameResult[],
  revealedThroughRound: number,
): UniverseGameResult | undefined {
  if (game.round > revealedThroughRound) return undefined;
  return normalizeResults(results).get(game.gameId);
}

export interface ScheduleRoundGroup {
  round: number;
  games: UniverseRegularGamePlan[];
}

export function groupScheduleByRound(games: readonly UniverseRegularGamePlan[]): ScheduleRoundGroup[] {
  const byRound = new Map<number, UniverseRegularGamePlan[]>();
  for (const game of games) {
    const list = byRound.get(game.round) ?? [];
    list.push(game);
    byRound.set(game.round, list);
  }
  return [...byRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([round, roundGames]) => ({
      round,
      games: roundGames.slice().sort((a, b) => a.slot - b.slot || a.gameId.localeCompare(b.gameId)),
    }));
}

/** First unrevealed game (user games first when userTeamId is given), or null. */
export function findNextGame(
  games: readonly UniverseRegularGamePlan[],
  revealedThroughRound: number,
  userTeamId?: string | null,
): UniverseRegularGamePlan | null {
  const upcoming = games
    .filter((game) => game.round > revealedThroughRound)
    .slice()
    .sort((a, b) => a.round - b.round || a.slot - b.slot || a.gameId.localeCompare(b.gameId));
  if (userTeamId) {
    const userGame = upcoming.find((game) => game.isUserGame || game.homeTeamId === userTeamId || game.awayTeamId === userTeamId);
    if (userGame) return userGame;
  }
  return upcoming[0] ?? null;
}

/** Keep only rounds at/after the current round (compact schedule windows). */
export function scheduleWindow(
  games: readonly UniverseRegularGamePlan[],
  currentRound: number,
  maxRounds: number,
): UniverseRegularGamePlan[] {
  const start = Math.max(1, currentRound);
  const end = start + Math.max(1, maxRounds) - 1;
  return games.filter((game) => game.round >= start && game.round <= end);
}

/* ------------------------------------------------------------------ */
/* Standings helpers                                                   */
/* ------------------------------------------------------------------ */

/** Leader row (best seed) per conference for GB math. */
export function conferenceLeaders(rows: readonly UniverseLeagueStandingRow[]): Map<string, UniverseLeagueStandingRow> {
  const leaders = new Map<string, UniverseLeagueStandingRow>();
  for (const row of rows) {
    const current = leaders.get(row.conference);
    if (current === undefined || row.seed < current.seed) leaders.set(row.conference, row);
  }
  return leaders;
}

/* ------------------------------------------------------------------ */
/* Playoff bracket helpers                                             */
/* ------------------------------------------------------------------ */

export interface BracketRoundGroup {
  round: number;
  label: string;
  series: UniversePlayoffSeries[];
}

export function groupBracketByRound(series: readonly UniversePlayoffSeries[]): BracketRoundGroup[] {
  return [1, 2, 3, 4].map((round) => ({
    round,
    label: playoffRoundLabel(round),
    series: series
      .filter((entry) => entry.round === round)
      .slice()
      .sort((a, b) => a.seriesSlot - b.seriesSlot || a.seriesId.localeCompare(b.seriesId)),
  }));
}

/* ------------------------------------------------------------------ */
/* Dates (locale-neutral, UTC so SSR and browser agree)                */
/* ------------------------------------------------------------------ */

function parseDate(input: string | Date | number): Date | null {
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "Jan 5, 2026" — month abbreviations, UTC day. Invalid input -> "—". */
export function formatCompactDate(input: string | Date | number | null | undefined): string {
  if (input === null || input === undefined || input === '') return EMPTY;
  const date = parseDate(input);
  if (date === null) return EMPTY;
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

/** "Jan 5, 2026, 14:30" in UTC. */
export function formatCompactDateTime(input: string | Date | number | null | undefined): string {
  if (input === null || input === undefined || input === '') return EMPTY;
  const date = parseDate(input);
  if (date === null) return EMPTY;
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${formatCompactDate(date)}, ${hh}:${mm}`;
}

/** Season key like "2025-26" passes through; ISO stamps collapse to a compact date. */
export function formatSeasonLabel(seasonKey: string | null | undefined): string {
  if (!seasonKey) return EMPTY;
  return seasonKey;
}

/* ------------------------------------------------------------------ */
/* Team identity helpers                                               */
/* ------------------------------------------------------------------ */

/** Deterministic hue (0-359) from any id string — same team, same badge color. */
export function teamHue(franchiseId: string): number {
  let hash = 0;
  for (let i = 0; i < franchiseId.length; i += 1) {
    hash = (hash * 31 + franchiseId.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
}

/** CSS color for a team's badge derived from its franchise id. */
export function teamAccentColor(franchiseId: string): string {
  return `hsl(${teamHue(franchiseId)} 65% 55%)`;
}

/** Display name for a team id via an optional map, falling back to the id. */
export function teamDisplayName(teamId: string, names?: TeamNameMap | null): string {
  return names?.get(teamId) ?? teamId;
}

/** Clamp a 0..1 progress fraction (values >1 are read as percents). */
export function clampProgress(progress: number): number {
  if (!finite(progress)) return 0;
  const value = Math.abs(progress) > 1 ? progress / 100 : progress;
  return Math.min(1, Math.max(0, value));
}

/** "4 OT" / "OT" period note for a completed game. */
export function overtimeLabel(overtimePeriods: number): string {
  if (!finite(overtimePeriods) || overtimePeriods <= 0) return '';
  return overtimePeriods === 1 ? 'OT' : `${Math.trunc(overtimePeriods)}OT`;
}

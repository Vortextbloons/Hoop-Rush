import type {
  HotSeatGameBoxScoreLine,
  HotSeatGameSummary,
  HotSeatPlayer,
  HotSeatPlayerLeader,
  HotSeatPlayerSeasonStats,
  HotSeatState,
  HotSeatTeam,
} from '@hoop-rush/data-contracts';
import { buildHotSeatLeagueImpact, hotSeatRegularStatsRows } from '@hoop-rush/engine';
import { buildHotSeatClassBoards, isRookiePlayer, isSophomorePlayer } from './hot-seat-classes.ts';
import { buildHotSeatRecordBookView } from './hot-seat-record-book.ts';

export type LeaderScope = 'players' | 'teams' | 'games' | 'rookies' | 'sophomores' | 'records';

export type LeaderCategory =
  | 'points'
  | 'rebounds'
  | 'assists'
  | 'steals'
  | 'blocks'
  | 'threes'
  | 'fgPct'
  | 'tpPct'
  | 'ftPct'
  | 'efficiency'
  | 'impact'
  | 'oppPoints'
  | 'turnovers'
  | 'ladder'
  | 'leap'
  | 'seasonPoints'
  | 'seasonRebounds'
  | 'seasonAssists'
  | 'gamePoints'
  | 'gameRebounds'
  | 'gameAssists'
  | 'gameSteals'
  | 'gameBlocks'
  | 'gameThrees';

export type LeaderValueMode = 'per-game' | 'totals';

export interface LeaderCategoryMeta {
  readonly key: LeaderCategory;
  readonly label: string;
  readonly chipLabel: string;
  readonly perGameUnit: string;
  readonly totalsUnit: string | null;
  readonly percentage: boolean;
  readonly lowerIsBetter: boolean;
  readonly blurb: string;
}

export const LEADER_CATEGORY_META: Readonly<Record<LeaderCategory, LeaderCategoryMeta>> = {
  points: {
    key: 'points',
    label: 'Points',
    chipLabel: 'Points',
    perGameUnit: 'PPG',
    totalsUnit: 'PTS',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Scoring average across the regular season.',
  },
  rebounds: {
    key: 'rebounds',
    label: 'Rebounds',
    chipLabel: 'Rebounds',
    perGameUnit: 'RPG',
    totalsUnit: 'REB',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Total boards pulled down per game.',
  },
  assists: {
    key: 'assists',
    label: 'Assists',
    chipLabel: 'Assists',
    perGameUnit: 'APG',
    totalsUnit: 'AST',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Passing production per game.',
  },
  steals: {
    key: 'steals',
    label: 'Steals',
    chipLabel: 'Steals',
    perGameUnit: 'SPG',
    totalsUnit: 'STL',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Takeaways created per game.',
  },
  blocks: {
    key: 'blocks',
    label: 'Blocks',
    chipLabel: 'Blocks',
    perGameUnit: 'BPG',
    totalsUnit: 'BLK',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Shots rejected per game.',
  },
  threes: {
    key: 'threes',
    label: '3-Pointers',
    chipLabel: '3-Pointers',
    perGameUnit: '3PM/G',
    totalsUnit: '3PM',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Threes made per game.',
  },
  fgPct: {
    key: 'fgPct',
    label: 'Field Goal %',
    chipLabel: 'FG%',
    perGameUnit: 'FG%',
    totalsUnit: null,
    percentage: true,
    lowerIsBetter: false,
    blurb: 'Field-goal percentage with a minimum attempts qualifier.',
  },
  tpPct: {
    key: 'tpPct',
    label: '3-Point %',
    chipLabel: '3P%',
    perGameUnit: '3P%',
    totalsUnit: null,
    percentage: true,
    lowerIsBetter: false,
    blurb: 'Three-point percentage with a minimum attempts qualifier.',
  },
  ftPct: {
    key: 'ftPct',
    label: 'Free Throw %',
    chipLabel: 'FT%',
    perGameUnit: 'FT%',
    totalsUnit: null,
    percentage: true,
    lowerIsBetter: false,
    blurb: 'Free-throw percentage with a minimum attempts qualifier.',
  },
  efficiency: {
    key: 'efficiency',
    label: 'Efficiency',
    chipLabel: 'Efficiency',
    perGameUnit: 'EFF/G',
    totalsUnit: 'EFF',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Points + rebounds + assists + steals + blocks, minus missed shots and turnovers.',
  },
  impact: {
    key: 'impact',
    label: 'Impact',
    chipLabel: 'Impact',
    perGameUnit: 'IMPACT',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb:
      'Points added or lost per 100 possessions versus an average rotation player (EPM · LEBRON · DARKO).',
  },
  oppPoints: {
    key: 'oppPoints',
    label: 'Points Allowed',
    chipLabel: 'Points allowed',
    perGameUnit: 'OPP PPG',
    totalsUnit: 'OPP PTS',
    percentage: false,
    lowerIsBetter: true,
    blurb: 'Fewest points allowed per game; lower is better.',
  },
  turnovers: {
    key: 'turnovers',
    label: 'Turnovers',
    chipLabel: 'Turnovers',
    perGameUnit: 'TO/G',
    totalsUnit: 'TO',
    percentage: false,
    lowerIsBetter: true,
    blurb: 'Fewest giveaways per game; lower is better.',
  },
  ladder: {
    key: 'ladder',
    label: 'Rookie ladder',
    chipLabel: 'Ladder',
    perGameUnit: 'LADDER',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb:
      'Composite rookie ladder score built from efficiency, scoring, playmaking, defense, and minutes.',
  },
  leap: {
    key: 'leap',
    label: 'Sophomore leap',
    chipLabel: 'Leap',
    perGameUnit: 'EFF Δ',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Year-over-year efficiency improvement per game against last season.',
  },
  seasonPoints: {
    key: 'seasonPoints',
    label: 'Single-season scoring',
    chipLabel: 'Season PPG',
    perGameUnit: 'PPG',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Best single-season scoring averages in franchise record-book history.',
  },
  seasonRebounds: {
    key: 'seasonRebounds',
    label: 'Single-season rebounds',
    chipLabel: 'Season RPG',
    perGameUnit: 'RPG',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Best single-season rebounding averages in franchise record-book history.',
  },
  seasonAssists: {
    key: 'seasonAssists',
    label: 'Single-season assists',
    chipLabel: 'Season APG',
    perGameUnit: 'APG',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Best single-season assist averages in franchise record-book history.',
  },
  gamePoints: {
    key: 'gamePoints',
    label: 'Single-game points',
    chipLabel: 'Game PTS',
    perGameUnit: 'PTS',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Highest single-game scoring marks across recorded box scores.',
  },
  gameRebounds: {
    key: 'gameRebounds',
    label: 'Single-game rebounds',
    chipLabel: 'Game REB',
    perGameUnit: 'REB',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Highest single-game rebound totals across recorded box scores.',
  },
  gameAssists: {
    key: 'gameAssists',
    label: 'Single-game assists',
    chipLabel: 'Game AST',
    perGameUnit: 'AST',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Highest single-game assist totals across recorded box scores.',
  },
  gameSteals: {
    key: 'gameSteals',
    label: 'Single-game steals',
    chipLabel: 'Game STL',
    perGameUnit: 'STL',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Highest single-game steal totals across recorded box scores.',
  },
  gameBlocks: {
    key: 'gameBlocks',
    label: 'Single-game blocks',
    chipLabel: 'Game BLK',
    perGameUnit: 'BLK',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Highest single-game block totals across recorded box scores.',
  },
  gameThrees: {
    key: 'gameThrees',
    label: 'Single-game 3-pointers',
    chipLabel: 'Game 3PM',
    perGameUnit: '3PM',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Most threes made in a single recorded game.',
  },
};

const CLASS_STAT_CATEGORIES: readonly LeaderCategory[] = [
  'points',
  'rebounds',
  'assists',
  'steals',
  'blocks',
  'threes',
  'fgPct',
  'tpPct',
  'ftPct',
  'efficiency',
];

export const LEADER_CATEGORIES_BY_SCOPE: Readonly<Record<LeaderScope, readonly LeaderCategory[]>> =
  {
    players: [...CLASS_STAT_CATEGORIES, 'impact'],
    teams: [
      'points',
      'oppPoints',
      'rebounds',
      'assists',
      'steals',
      'blocks',
      'threes',
      'fgPct',
      'tpPct',
      'ftPct',
      'turnovers',
      'efficiency',
    ],
    games: ['points', 'rebounds', 'assists', 'steals', 'blocks', 'threes'],
    rookies: ['ladder', ...CLASS_STAT_CATEGORIES],
    sophomores: ['leap', ...CLASS_STAT_CATEGORIES],
    records: [
      'seasonPoints',
      'seasonRebounds',
      'seasonAssists',
      'gamePoints',
      'gameRebounds',
      'gameAssists',
      'gameSteals',
      'gameBlocks',
      'gameThrees',
    ],
  };

export interface LeaderBoardEntry {
  readonly key: string;
  readonly rank: number;
  readonly primaryId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamAbbreviation: string;
  readonly teamName: string;
  readonly gamesPlayed: number | null;
  readonly detail: string;
  readonly value: number;
  readonly displayValue: string;
  readonly barPercent: number;
  readonly isUserTeam: boolean;
  readonly player: HotSeatPlayer | null;
}

export interface LeaderBoardView {
  readonly scope: LeaderScope;
  readonly category: LeaderCategory;
  readonly mode: LeaderValueMode;
  readonly entries: readonly LeaderBoardEntry[];
  readonly userBest: LeaderBoardEntry | null;
  readonly note: string;
  readonly emptyMessage: string | null;
  readonly totalCount: number;
}

export interface ArchiveLeaderRow {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamName: string;
  readonly value: number;
  readonly displayValue: string;
}

export interface ArchiveLeaderGroup {
  readonly category: 'points' | 'rebounds' | 'assists';
  readonly label: string;
  readonly unit: string;
  readonly leaders: readonly ArchiveLeaderRow[];
}

const LEADER_BOARD_LIMIT = 10;
const QUALIFYING_GAMES_SHARE = 0.55;

export function categoriesForScope(scope: LeaderScope): readonly LeaderCategory[] {
  return LEADER_CATEGORIES_BY_SCOPE[scope];
}

export function resolveLeaderCategory(
  scope: LeaderScope,
  category: LeaderCategory,
): LeaderCategory {
  const options = LEADER_CATEGORIES_BY_SCOPE[scope];
  return options.includes(category) ? category : (options[0] ?? 'points');
}

export function buildLeaderBoard(
  state: HotSeatState,
  scope: LeaderScope,
  requestedCategory: LeaderCategory,
  requestedMode: LeaderValueMode,
): LeaderBoardView {
  const category = resolveLeaderCategory(scope, requestedCategory);
  const meta = LEADER_CATEGORY_META[category];
  const mode: LeaderValueMode =
    scope === 'games' || meta.percentage || meta.totalsUnit === null ? 'per-game' : requestedMode;
  if (scope === 'players' || scope === 'rookies' || scope === 'sophomores') {
    return buildPlayerLeaderBoard(state, scope, category, meta, mode);
  }
  if (scope === 'teams') return buildTeamLeaderBoard(state, category, meta, mode);
  if (scope === 'games') return buildGameHighLeaderBoard(state, category, meta);
  return buildRecordLeaderBoard(state, category, meta);
}

function fallbackAbbreviation(teamId: string): string {
  return teamId.slice(0, 3).toUpperCase();
}

function teamMaps(state: HotSeatState): {
  readonly playerById: ReadonlyMap<string, HotSeatPlayer>;
  readonly teamById: ReadonlyMap<string, HotSeatTeam>;
} {
  return {
    playerById: new Map(state.players.map((player) => [player.playerId, player])),
    teamById: new Map(state.teams.map((team) => [team.teamId, team])),
  };
}

function minimumAttemptsFor(category: LeaderCategory, maxGames: number): number | null {
  if (category === 'fgPct') return Math.max(10, Math.round(maxGames * 1.5));
  if (category === 'tpPct') return Math.max(5, Math.round(maxGames * 0.5));
  if (category === 'ftPct') return Math.max(5, Math.round(maxGames * 0.5));
  return null;
}

function attemptsLabel(category: LeaderCategory): string | null {
  if (category === 'fgPct') return 'FGA';
  if (category === 'tpPct') return '3PA';
  if (category === 'ftPct') return 'FTA';
  return null;
}

function meetsAttemptMinimum(
  row: HotSeatPlayerSeasonStats,
  category: LeaderCategory,
  minimum: number | null,
): boolean {
  if (minimum === null) return true;
  if (category === 'fgPct') return row.fga >= minimum;
  if (category === 'tpPct') return row.tpa >= minimum;
  if (category === 'ftPct') return row.fta >= minimum;
  return true;
}

function efficiencyOf(row: HotSeatPlayerSeasonStats): number {
  return (
    row.points +
    row.rebounds +
    row.assists +
    row.steals +
    row.blocks -
    (row.fga - row.fgm) -
    (row.fta - row.ftm) -
    row.turnovers
  );
}

function playerMetricTotal(row: HotSeatPlayerSeasonStats, category: LeaderCategory): number | null {
  switch (category) {
    case 'points':
      return row.points;
    case 'rebounds':
      return row.rebounds;
    case 'assists':
      return row.assists;
    case 'steals':
      return row.steals;
    case 'blocks':
      return row.blocks;
    case 'threes':
      return row.tpm;
    case 'fgPct':
      return row.fga > 0 ? row.fgm / row.fga : null;
    case 'tpPct':
      return row.tpa > 0 ? row.tpm / row.tpa : null;
    case 'ftPct':
      return row.fta > 0 ? row.ftm / row.fta : null;
    case 'efficiency':
      return efficiencyOf(row);
    default:
      return null;
  }
}

interface LeaderDraft {
  readonly key: string;
  readonly primaryId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamAbbreviation: string;
  readonly teamName: string;
  readonly gamesPlayed: number | null;
  readonly detail: string;
  readonly value: number;
  readonly displayValueOverride?: string;
  readonly isUserTeam: boolean;
  readonly player: HotSeatPlayer | null;
}

function sortLeaderDrafts(drafts: LeaderDraft[], meta: LeaderCategoryMeta): void {
  drafts.sort((left, right) => {
    if (left.value !== right.value) {
      return meta.lowerIsBetter ? left.value - right.value : right.value - left.value;
    }
    const gamesDiff = (right.gamesPlayed ?? 0) - (left.gamesPlayed ?? 0);
    if (gamesDiff !== 0) return gamesDiff;
    return left.key.localeCompare(right.key);
  });
}

function formatLeaderValue(
  value: number,
  meta: LeaderCategoryMeta,
  mode: LeaderValueMode,
  scope: LeaderScope,
): string {
  if (scope === 'games') return String(Math.max(0, Math.round(value)));
  if (meta.key.startsWith('game')) return String(Math.max(0, Math.round(value)));
  if (meta.key === 'impact' || meta.key === 'leap') {
    return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}`;
  }
  if (meta.percentage) return `${(value * 100).toFixed(1)}%`;
  if (mode === 'totals') return String(Math.round(value));
  return value.toFixed(1);
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function barPercentFor(value: number, leaderValue: number, meta: LeaderCategoryMeta): number {
  if (!Number.isFinite(value)) return 0;
  if (meta.percentage) return clampPercent(value * 100);
  if (meta.lowerIsBetter) {
    if (leaderValue <= 0 || value <= 0) return 100;
    return clampPercent((leaderValue / value) * 100);
  }
  if (leaderValue <= 0) return value > 0 ? 100 : 0;
  return clampPercent((value / leaderValue) * 100);
}

function finalizeEntries(
  drafts: readonly LeaderDraft[],
  meta: LeaderCategoryMeta,
  mode: LeaderValueMode,
  scope: LeaderScope,
): readonly LeaderBoardEntry[] {
  const leaderValue = drafts[0]?.value ?? 0;
  return drafts.map((draft, index) => ({
    ...draft,
    rank: index + 1,
    displayValue: draft.displayValueOverride ?? formatLeaderValue(draft.value, meta, mode, scope),
    barPercent: barPercentFor(draft.value, leaderValue, meta),
  }));
}

function classFilterForScope(
  state: HotSeatState,
  scope: LeaderScope,
): ((player: HotSeatPlayer) => boolean) | null {
  if (scope === 'rookies') return isRookiePlayer;
  if (scope === 'sophomores') return (player) => isSophomorePlayer(player, state.seasonYear);
  return null;
}

function buildPlayerImpactLeaderBoard(
  state: HotSeatState,
  meta: LeaderCategoryMeta,
  scope: LeaderScope,
): LeaderBoardView {
  const impact = buildHotSeatLeagueImpact(state);
  const note = `${String(impact.gamesRecorded)} of ${String(impact.regularGames)} games with lineup facts`;
  if (impact.rows.length === 0) {
    return {
      scope,
      category: 'impact',
      mode: 'per-game',
      entries: [],
      userBest: null,
      note,
      emptyMessage:
        'Impact needs lineup facts from simulated games. Sim a regular-season game to start collecting them.',
      totalCount: 0,
    };
  }

  const { playerById, teamById } = teamMaps(state);
  const classFilter = classFilterForScope(state, scope);
  const eligibleRows = impact.rows.filter((row) => {
    const player = playerById.get(row.player.playerId);
    return player !== undefined && (classFilter === null || classFilter(player));
  });
  const sampled = eligibleRows.filter((row) => row.sampleMet);
  const pool = eligibleRows;
  const drafts: LeaderDraft[] = [];
  for (const row of pool) {
    const player = playerById.get(row.player.playerId);
    if (player === undefined) continue;
    const team = teamById.get(player.teamId);
    const teamAbbreviation = team?.abbreviation ?? fallbackAbbreviation(player.teamId);
    drafts.push({
      key: row.player.playerId,
      primaryId: row.player.playerId,
      displayName: player.displayName,
      teamId: player.teamId,
      teamAbbreviation,
      teamName: team?.displayName ?? player.teamId,
      gamesPlayed: row.games,
      detail: `${teamAbbreviation} · ${String(row.games)} GP${row.sampleMet ? '' : ' · provisional'}`,
      value: row.index,
      isUserTeam: player.teamId === state.userTeamId,
      player,
    });
  }
  sortLeaderDrafts(drafts, meta);
  const entries = finalizeEntries(drafts, meta, 'per-game', scope);
  const sampleLabel =
    sampled.length === 0
      ? 'provisional sample'
      : sampled.length === pool.length
        ? 'qualified sample'
        : 'mixed sample';
  const qualifierNote = entries.length === 0 ? note : `${note} · ${sampleLabel}`;
  return {
    scope,
    category: 'impact',
    mode: 'per-game',
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note: qualifierNote,
    emptyMessage: entries.length === 0 ? 'No player impact rows available yet.' : null,
    totalCount: entries.length,
  };
}

function buildClassLeaderBoard(
  state: HotSeatState,
  scope: 'rookies' | 'sophomores',
  meta: LeaderCategoryMeta,
): LeaderBoardView {
  const boards = buildHotSeatClassBoards(state);
  const isRookieScope = scope === 'rookies';
  const sourceRows = isRookieScope ? boards.rookies : boards.sophomores;
  const pool = isRookieScope
    ? sourceRows
    : boards.sophomoreBaselineAvailable
      ? sourceRows.filter((entry) => entry.leap !== null)
      : sourceRows;
  const category: LeaderCategory = isRookieScope ? 'ladder' : 'leap';
  if (pool.length === 0) {
    return {
      scope,
      category,
      mode: 'per-game',
      entries: [],
      userBest: null,
      note: isRookieScope ? 'Rookie ladder' : 'Sophomore leap',
      emptyMessage: isRookieScope
        ? 'No rookie stats yet. Rookies appear once they log regular-season minutes.'
        : boards.sophomoreBaselineAvailable
          ? 'No sophomores with both a prior-season baseline and current-season minutes yet.'
          : 'No sophomore stats yet. Sophomore Leap needs players from the previous draft class.',
      totalCount: 0,
    };
  }

  const { playerById, teamById } = teamMaps(state);
  const priorSeasonKey = `${String(state.seasonYear - 1)}-${String(state.seasonYear % 100).padStart(2, '0')}`;
  const drafts: LeaderDraft[] = [];
  for (const entry of pool) {
    const player = playerById.get(entry.playerId) ?? null;
    const team = teamById.get(entry.teamId);
    const teamAbbreviation = team?.abbreviation ?? entry.teamAbbreviation;
    const value = isRookieScope
      ? entry.ladderScore
      : boards.sophomoreBaselineAvailable
        ? (entry.leap ?? 0)
        : entry.efficiencyPerGame;
    const displayValueOverride = isRookieScope
      ? entry.ladderScore.toFixed(1)
      : boards.sophomoreBaselineAvailable
        ? `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}`
        : entry.efficiencyPerGame.toFixed(1);
    const detail = isRookieScope
      ? `${teamAbbreviation} · ${String(entry.gamesPlayed)} GP · ${String(entry.age)} yrs`
      : boards.sophomoreBaselineAvailable
        ? `${teamAbbreviation} · ${String(entry.gamesPlayed)} GP · ${entry.priorEfficiencyPerGame?.toFixed(1) ?? '—'} → ${entry.efficiencyPerGame.toFixed(1)} EFF`
        : `${teamAbbreviation} · ${String(entry.gamesPlayed)} GP · ${entry.efficiencyPerGame.toFixed(1)} EFF/G`;
    drafts.push({
      key: entry.playerId,
      primaryId: entry.playerId,
      displayName: entry.displayName,
      teamId: entry.teamId,
      teamAbbreviation,
      teamName: team?.displayName ?? entry.teamName,
      gamesPlayed: entry.gamesPlayed,
      detail,
      value,
      displayValueOverride,
      isUserTeam: entry.teamId === state.userTeamId,
      player,
    });
  }
  sortLeaderDrafts(drafts, meta);
  const entries = finalizeEntries(drafts, meta, 'per-game', scope);
  const note = isRookieScope
    ? `${String(entries.length)} rookies · EFF/G with scoring, playmaking, defense, and minute bonuses`
    : boards.sophomoreBaselineAvailable
      ? `${String(entries.length)} sophomores · EFF/G change vs. ${priorSeasonKey}`
      : `${String(entries.length)} sophomores · no prior-season baseline · ranked by EFF/G`;
  return {
    scope,
    category,
    mode: 'per-game',
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note,
    emptyMessage: null,
    totalCount: entries.length,
  };
}

function buildRecordLeaderBoard(
  state: HotSeatState,
  category: LeaderCategory,
  meta: LeaderCategoryMeta,
): LeaderBoardView {
  const view = buildHotSeatRecordBookView(state);
  const { playerById, teamById } = teamMaps(state);
  const drafts: LeaderDraft[] = [];

  if (
    category === 'seasonPoints' ||
    category === 'seasonRebounds' ||
    category === 'seasonAssists'
  ) {
    const key =
      category === 'seasonPoints'
        ? 'points'
        : category === 'seasonRebounds'
          ? 'rebounds'
          : 'assists';
    for (const entry of view.seasonLeaders[key]) {
      const team = teamById.get(entry.teamId);
      drafts.push({
        key: `${entry.seasonKey}:${entry.playerId}`,
        primaryId: entry.playerId,
        displayName: entry.displayName,
        teamId: entry.teamId,
        teamAbbreviation: team?.abbreviation ?? fallbackAbbreviation(entry.teamId),
        teamName: entry.teamName,
        gamesPlayed: null,
        detail: `${entry.seasonKey}${entry.isCurrent ? ' · Current' : ''}`,
        value: entry.value,
        isUserTeam: entry.teamId === state.userTeamId,
        player: playerById.get(entry.playerId) ?? null,
      });
    }
  } else {
    const gameCategory =
      category === 'gamePoints'
        ? 'points'
        : category === 'gameRebounds'
          ? 'rebounds'
          : category === 'gameAssists'
            ? 'assists'
            : category === 'gameSteals'
              ? 'steals'
              : category === 'gameBlocks'
                ? 'blocks'
                : 'threes';
    for (const entry of view.leagueGameHighs[gameCategory]) {
      const record = entry.record;
      const team = teamById.get(record.teamId);
      drafts.push({
        key: `${entry.seasonKey}:${record.gameId}:${record.playerId}:${gameCategory}`,
        primaryId: record.playerId,
        displayName: record.displayName,
        teamId: record.teamId,
        teamAbbreviation: team?.abbreviation ?? fallbackAbbreviation(record.teamId),
        teamName: team?.displayName ?? record.teamId,
        gamesPlayed: null,
        detail: `${entry.seasonKey} · ${record.phase === 'playoff' ? 'Playoffs' : 'Regular season'} · vs ${record.opponentAbbreviation}`,
        value: entry.value,
        isUserTeam: record.teamId === state.userTeamId,
        player: playerById.get(record.playerId) ?? null,
      });
    }
  }

  const entries = finalizeEntries(drafts, meta, 'per-game', 'records');
  const hasArchive = view.archivedSeasons > 0;
  return {
    scope: 'records',
    category,
    mode: 'per-game',
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note: `${String(entries.length)} all-time marks · ${hasArchive ? `${String(view.archivedSeasons)} archived season${view.archivedSeasons === 1 ? '' : 's'}` : 'current season only'}`,
    emptyMessage:
      entries.length === 0
        ? 'No record book entries yet. Sim games and finish seasons to build the all-time record book.'
        : null,
    totalCount: entries.length,
  };
}

function buildPlayerLeaderBoard(
  state: HotSeatState,
  scope: LeaderScope,
  category: LeaderCategory,
  meta: LeaderCategoryMeta,
  mode: LeaderValueMode,
): LeaderBoardView {
  if (category === 'ladder') return buildClassLeaderBoard(state, 'rookies', meta);
  if (category === 'leap') return buildClassLeaderBoard(state, 'sophomores', meta);
  if (category === 'impact') return buildPlayerImpactLeaderBoard(state, meta, scope);
  const { playerById, teamById } = teamMaps(state);
  const classFilter = classFilterForScope(state, scope);
  const statsRows = hotSeatRegularStatsRows(state).filter((row) => {
    if (row.gamesPlayed <= 0) return false;
    if (classFilter === null) return true;
    const player = playerById.get(row.playerId);
    return player !== undefined && classFilter(player);
  });
  if (statsRows.length === 0) {
    return {
      scope,
      category,
      mode,
      entries: [],
      userBest: null,
      note: 'No games recorded',
      emptyMessage:
        scope === 'rookies'
          ? 'No rookie stats yet. Rookies appear once they log regular-season minutes.'
          : scope === 'sophomores'
            ? 'No sophomore stats yet. Sophomores need a prior draft class in this run.'
            : 'Sim regular-season games to populate player league leaders.',
      totalCount: 0,
    };
  }

  const maxGames = Math.max(...statsRows.map((row) => row.gamesPlayed));
  const minGames = Math.max(1, Math.floor(maxGames * QUALIFYING_GAMES_SHARE));
  const minAttempts = minimumAttemptsFor(category, maxGames);
  const attemptLabel = attemptsLabel(category);
  const qualified = statsRows.filter(
    (row) => row.gamesPlayed >= minGames && meetsAttemptMinimum(row, category, minAttempts),
  );
  const subject = scope === 'rookies' ? 'rookie' : scope === 'sophomores' ? 'sophomore' : 'player';
  const noteParts = [
    `${String(qualified.length)} qualified ${subject}${qualified.length === 1 ? '' : 's'}`,
    `min ${String(minGames)} GP`,
  ];
  if (minAttempts !== null && attemptLabel !== null) {
    noteParts.push(`min ${String(minAttempts)} ${attemptLabel}`);
  }
  const note = noteParts.join(' · ');

  if (qualified.length === 0) {
    const gamesPlayedLabel = `${String(minGames)} ${minGames === 1 ? 'game' : 'games'} played`;
    const qualifier =
      minAttempts !== null && attemptLabel !== null
        ? `${gamesPlayedLabel} and ${String(minAttempts)} ${attemptLabel}`
        : gamesPlayedLabel;
    return {
      scope,
      category,
      mode,
      entries: [],
      userBest: null,
      note,
      emptyMessage: `No qualified ${meta.label} leaders yet. ${subject[0]?.toUpperCase() ?? ''}${subject.slice(1)}s need ${qualifier}.`,
      totalCount: 0,
    };
  }

  const drafts: LeaderDraft[] = [];
  for (const row of qualified) {
    const total = playerMetricTotal(row, category);
    if (total === null) continue;
    const value = meta.percentage || mode === 'totals' ? total : total / row.gamesPlayed;
    const player = playerById.get(row.playerId) ?? null;
    const team = teamById.get(row.teamId);
    const teamAbbreviation = team?.abbreviation ?? fallbackAbbreviation(row.teamId);
    drafts.push({
      key: row.playerId,
      primaryId: row.playerId,
      displayName: player?.displayName ?? row.playerId,
      teamId: row.teamId,
      teamAbbreviation,
      teamName: team?.displayName ?? row.teamId,
      gamesPlayed: row.gamesPlayed,
      detail: `${teamAbbreviation} · ${String(row.gamesPlayed)} GP`,
      value,
      isUserTeam: row.teamId === state.userTeamId,
      player,
    });
  }

  sortLeaderDrafts(drafts, meta);
  const entries = finalizeEntries(drafts, meta, mode, scope);
  return {
    scope,
    category,
    mode,
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note,
    emptyMessage: entries.length === 0 ? `No qualified ${meta.label} leaders yet.` : null,
    totalCount: entries.length,
  };
}

interface TeamAggregate {
  gamesPlayed: number;
  pointsFor: number;
  pointsAgainst: number;
  rebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
}

function emptyTeamAggregate(): TeamAggregate {
  return {
    gamesPlayed: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    rebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  };
}

function teamMetricTotal(aggregate: TeamAggregate, category: LeaderCategory): number | null {
  switch (category) {
    case 'points':
      return aggregate.pointsFor;
    case 'oppPoints':
      return aggregate.pointsAgainst;
    case 'rebounds':
      return aggregate.rebounds;
    case 'assists':
      return aggregate.assists;
    case 'steals':
      return aggregate.steals;
    case 'blocks':
      return aggregate.blocks;
    case 'threes':
      return aggregate.tpm;
    case 'turnovers':
      return aggregate.turnovers;
    case 'fgPct':
      return aggregate.fga > 0 ? aggregate.fgm / aggregate.fga : null;
    case 'tpPct':
      return aggregate.tpa > 0 ? aggregate.tpm / aggregate.tpa : null;
    case 'ftPct':
      return aggregate.fta > 0 ? aggregate.ftm / aggregate.fta : null;
    case 'efficiency':
      return (
        aggregate.pointsFor +
        aggregate.rebounds +
        aggregate.assists +
        aggregate.steals +
        aggregate.blocks -
        (aggregate.fga - aggregate.fgm) -
        (aggregate.fta - aggregate.ftm) -
        aggregate.turnovers
      );
    default:
      return null;
  }
}

function buildTeamLeaderBoard(
  state: HotSeatState,
  category: LeaderCategory,
  meta: LeaderCategoryMeta,
  mode: LeaderValueMode,
): LeaderBoardView {
  const regularGames = state.season.games.filter((game) => game.phase === 'regular');
  const aggregates = new Map<string, TeamAggregate>();
  for (const game of regularGames) {
    const home = aggregates.get(game.homeTeamId) ?? emptyTeamAggregate();
    home.gamesPlayed += 1;
    home.pointsFor += game.homePoints;
    home.pointsAgainst += game.awayPoints;
    aggregates.set(game.homeTeamId, home);
    const away = aggregates.get(game.awayTeamId) ?? emptyTeamAggregate();
    away.gamesPlayed += 1;
    away.pointsFor += game.awayPoints;
    away.pointsAgainst += game.homePoints;
    aggregates.set(game.awayTeamId, away);
  }

  if (aggregates.size === 0) {
    return {
      scope: 'teams',
      category,
      mode,
      entries: [],
      userBest: null,
      note: 'No team games recorded',
      emptyMessage: 'Sim regular-season games to populate team rankings.',
      totalCount: 0,
    };
  }

  for (const row of hotSeatRegularStatsRows(state)) {
    const aggregate = aggregates.get(row.teamId);
    if (aggregate === undefined) continue;
    aggregate.rebounds += row.rebounds;
    aggregate.assists += row.assists;
    aggregate.steals += row.steals;
    aggregate.blocks += row.blocks;
    aggregate.turnovers += row.turnovers;
    aggregate.fgm += row.fgm;
    aggregate.fga += row.fga;
    aggregate.tpm += row.tpm;
    aggregate.tpa += row.tpa;
    aggregate.ftm += row.ftm;
    aggregate.fta += row.fta;
  }

  const teamById = new Map<string, HotSeatTeam>(state.teams.map((team) => [team.teamId, team]));
  const drafts: LeaderDraft[] = [];
  for (const [teamId, aggregate] of aggregates) {
    const total = teamMetricTotal(aggregate, category);
    if (total === null || aggregate.gamesPlayed <= 0) continue;
    const value = meta.percentage || mode === 'totals' ? total : total / aggregate.gamesPlayed;
    const team = teamById.get(teamId);
    const teamAbbreviation = team?.abbreviation ?? fallbackAbbreviation(teamId);
    const conference =
      team?.conference === 'east' ? 'East' : team?.conference === 'west' ? 'West' : '';
    drafts.push({
      key: teamId,
      primaryId: teamId,
      displayName: team?.displayName ?? teamId,
      teamId,
      teamAbbreviation,
      teamName: team?.displayName ?? teamId,
      gamesPlayed: aggregate.gamesPlayed,
      detail: [conference, `${String(aggregate.gamesPlayed)} GP`].filter(Boolean).join(' · '),
      value,
      isUserTeam: teamId === state.userTeamId,
      player: null,
    });
  }

  sortLeaderDrafts(drafts, meta);
  const entries = finalizeEntries(drafts, meta, mode, 'teams');
  const note = `${String(entries.length)} teams · ${
    meta.lowerIsBetter ? 'lower is better' : mode === 'totals' ? 'season totals' : 'per game'
  }`;
  return {
    scope: 'teams',
    category,
    mode,
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note,
    emptyMessage: entries.length === 0 ? `No qualified ${meta.label} team rankings yet.` : null,
    totalCount: entries.length,
  };
}

function gameHighValue(line: HotSeatGameBoxScoreLine, category: LeaderCategory): number | null {
  switch (category) {
    case 'points':
      return line.points;
    case 'rebounds':
      return line.rebounds;
    case 'assists':
      return line.assists;
    case 'steals':
      return line.steals;
    case 'blocks':
      return line.blocks;
    case 'threes':
      return line.tpm;
    default:
      return null;
  }
}

function buildGameHighLeaderBoard(
  state: HotSeatState,
  category: LeaderCategory,
  meta: LeaderCategoryMeta,
): LeaderBoardView {
  const gamesWithBox = state.season.games.filter(
    (
      game,
    ): game is HotSeatGameSummary & { readonly boxScore: readonly HotSeatGameBoxScoreLine[] } =>
      game.boxScore !== undefined && game.boxScore.length > 0,
  );
  if (gamesWithBox.length === 0) {
    return {
      scope: 'games',
      category,
      mode: 'per-game',
      entries: [],
      userBest: null,
      note: 'No recorded box scores',
      emptyMessage:
        'No recorded box scores yet. Sim a single game or a playoff game to store one — multi-game sims only keep team scores.',
      totalCount: 0,
    };
  }

  const { playerById, teamById } = teamMaps(state);
  const drafts: LeaderDraft[] = [];
  for (const game of gamesWithBox) {
    for (const line of game.boxScore) {
      const value = gameHighValue(line, category);
      if (value === null) continue;
      const isHome = game.homeTeamId === line.teamId;
      const opponentTeamId = isHome ? game.awayTeamId : game.homeTeamId;
      const teamScore = isHome ? game.homePoints : game.awayPoints;
      const opponentScore = isHome ? game.awayPoints : game.homePoints;
      const opponentAbbreviation =
        teamById.get(opponentTeamId)?.abbreviation ?? fallbackAbbreviation(opponentTeamId);
      const overtime =
        game.overtimePeriods <= 0
          ? ''
          : game.overtimePeriods === 1
            ? ' · OT'
            : ` · ${String(game.overtimePeriods)}OT`;
      const phase =
        game.phase === 'playoff'
          ? `Playoffs R${String(game.round ?? '?')} G${String(game.gameOrdinal ?? '?')}`
          : 'Regular season';
      const team = teamById.get(line.teamId);
      const teamAbbreviation = team?.abbreviation ?? fallbackAbbreviation(line.teamId);
      const player = playerById.get(line.playerId) ?? null;
      drafts.push({
        key: `${game.gameId}:${line.playerId}`,
        primaryId: line.playerId,
        displayName: line.displayName,
        teamId: line.teamId,
        teamAbbreviation,
        teamName: team?.displayName ?? line.teamId,
        gamesPlayed: null,
        detail: `${isHome ? 'vs' : '@'} ${opponentAbbreviation} · ${
          teamScore > opponentScore ? 'W' : 'L'
        } ${String(teamScore)}–${String(opponentScore)}${overtime} · ${phase}`,
        value,
        isUserTeam: line.teamId === state.userTeamId,
        player,
      });
    }
  }

  sortLeaderDrafts(drafts, meta);
  const entries = finalizeEntries(drafts, meta, 'per-game', 'games');
  const note = `${String(gamesWithBox.length)} recorded game${
    gamesWithBox.length === 1 ? '' : 's'
  } · single-game box scores`;
  return {
    scope: 'games',
    category,
    mode: 'per-game',
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note,
    emptyMessage: entries.length === 0 ? `No recorded single-game ${meta.label} yet.` : null,
    totalCount: entries.length,
  };
}

const ARCHIVE_LEADER_ORDER = [
  { category: 'points' as const, label: 'Points', unit: 'PPG' },
  { category: 'rebounds' as const, label: 'Rebounds', unit: 'RPG' },
  { category: 'assists' as const, label: 'Assists', unit: 'APG' },
];

export function archiveLeaderGroups(
  leaders: readonly HotSeatPlayerLeader[],
): readonly ArchiveLeaderGroup[] {
  const groups: ArchiveLeaderGroup[] = [];
  for (const spec of ARCHIVE_LEADER_ORDER) {
    const rows = leaders
      .filter((leader) => leader.category === spec.category)
      .sort(
        (left, right) => right.value - left.value || left.playerId.localeCompare(right.playerId),
      )
      .map((leader) => ({
        playerId: leader.playerId,
        displayName: leader.displayName,
        teamName: leader.teamName,
        value: leader.value,
        displayValue: leader.displayValue,
      }));
    if (rows.length > 0) {
      groups.push({
        category: spec.category,
        label: spec.label,
        unit: spec.unit,
        leaders: rows,
      });
    }
  }
  return groups;
}

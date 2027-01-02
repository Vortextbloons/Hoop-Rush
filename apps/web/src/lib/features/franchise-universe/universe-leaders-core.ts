import type { UniversePlayer, UniversePlayerSeasonStats, UniverseState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
import { efficiencyRating } from '@hoop-rush/engine';
import { isRookiePlayer, isSophomorePlayer } from './universe-classes.ts';
import {
  LEADER_CATEGORIES_BY_SCOPE,
  type LeaderBoardEntry,
  type LeaderBoardView,
  type LeaderCategory,
  type LeaderCategoryMeta,
  type LeaderScope,
  type LeaderValueMode,
} from './universe-leaders-meta.ts';

export const LEADER_BOARD_LIMIT = 10;
export const QUALIFYING_GAMES_SHARE = 0.55;

export function categoriesForScope(scope: LeaderScope): readonly LeaderCategory[] {
  return LEADER_CATEGORIES_BY_SCOPE[scope];
}

export function resolveLeaderCategory(scope: LeaderScope, category: LeaderCategory): LeaderCategory {
  const options = LEADER_CATEGORIES_BY_SCOPE[scope];
  return options.includes(category) ? category : (options[0] ?? 'points');
}

export function fallbackAbbreviation(teamId: string): string {
  return teamId.slice(0, 3).toUpperCase();
}

export function teamMaps(state: UniverseState): {
  readonly playerById: ReadonlyMap<string, UniversePlayer>;
  readonly teamById: ReadonlyMap<string, FranchiseUniverseTeam>;
} {
  return {
    playerById: new Map(state.players.map((player) => [player.playerId, player])),
    teamById: new Map(state.teams.map((team) => [team.teamId, team])),
  };
}

export function minimumAttemptsFor(category: LeaderCategory, maxGames: number): number | null {
  if (category === 'fgPct') return Math.max(10, Math.round(maxGames * 1.5));
  if (category === 'tpPct') return Math.max(5, Math.round(maxGames * 0.5));
  if (category === 'ftPct') return Math.max(5, Math.round(maxGames * 0.5));
  return null;
}

export function attemptsLabel(category: LeaderCategory): string | null {
  if (category === 'fgPct') return 'FGA';
  if (category === 'tpPct') return '3PA';
  if (category === 'ftPct') return 'FTA';
  return null;
}

export function meetsAttemptMinimum(row: UniversePlayerSeasonStats, category: LeaderCategory, minimum: number | null): boolean {
  if (minimum === null) return true;
  if (category === 'fgPct') return row.fga >= minimum;
  if (category === 'tpPct') return row.tpa >= minimum;
  if (category === 'ftPct') return row.fta >= minimum;
  return true;
}

function efficiencyOf(row: UniversePlayerSeasonStats): number {
  return efficiencyRating(row);
}

export function playerMetricTotal(row: UniversePlayerSeasonStats, category: LeaderCategory): number | null {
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

export interface LeaderDraft {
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
  readonly player: UniversePlayer | null;
}

export function sortLeaderDrafts(drafts: LeaderDraft[], meta: LeaderCategoryMeta): void {
  drafts.sort((left, right) => {
    if (left.value !== right.value) {
      return meta.lowerIsBetter ? left.value - right.value : right.value - left.value;
    }
    const gamesDiff = (right.gamesPlayed ?? 0) - (left.gamesPlayed ?? 0);
    if (gamesDiff !== 0) return gamesDiff;
    return left.key.localeCompare(right.key);
  });
}

function formatLeaderValue(value: number, meta: LeaderCategoryMeta, mode: LeaderValueMode, scope: LeaderScope): string {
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

export function finalizeEntries(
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

/** The empty board every scope returns before any qualifying rows exist. */
export function emptyLeaderBoard(input: {
  readonly scope: LeaderScope;
  readonly category: LeaderCategory;
  readonly mode: LeaderValueMode;
  readonly note: string;
  readonly emptyMessage: string;
}): LeaderBoardView {
  return {
    scope: input.scope,
    category: input.category,
    mode: input.mode,
    entries: [],
    userBest: null,
    note: input.note,
    emptyMessage: input.emptyMessage,
    totalCount: 0,
  };
}

/** Shared board tail: rank-sort the drafts, cap the page, surface the user's best row. */
export function finishLeaderBoard(input: {
  readonly scope: LeaderScope;
  readonly category: LeaderCategory;
  readonly mode: LeaderValueMode;
  readonly drafts: LeaderDraft[];
  readonly meta: LeaderCategoryMeta;
  readonly note: string;
  readonly emptyMessage: string | null;
}): LeaderBoardView {
  sortLeaderDrafts(input.drafts, input.meta);
  const entries = finalizeEntries(input.drafts, input.meta, input.mode, input.scope);
  return {
    scope: input.scope,
    category: input.category,
    mode: input.mode,
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note: input.note,
    emptyMessage: entries.length === 0 ? input.emptyMessage : null,
    totalCount: entries.length,
  };
}

export function classFilterForScope(state: UniverseState, scope: LeaderScope): ((player: UniversePlayer) => boolean) | null {
  if (scope === 'rookies') return isRookiePlayer;
  if (scope === 'sophomores') return (player) => isSophomorePlayer(player, state.seasonYear);
  return null;
}

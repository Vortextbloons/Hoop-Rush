import type { UniversePlayer } from '@hoop-rush/data-contracts';
import leadersMetaJson from './data/leaders-meta.json';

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

const leadersMetaData = leadersMetaJson as unknown as {
  readonly categoryMeta: Readonly<Record<LeaderCategory, LeaderCategoryMeta>>;
  readonly categoriesByScope: Readonly<Record<LeaderScope, readonly LeaderCategory[]>>;
};

export const LEADER_CATEGORY_META = leadersMetaData.categoryMeta;

export const LEADER_CATEGORIES_BY_SCOPE = leadersMetaData.categoriesByScope;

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
  readonly player: UniversePlayer | null;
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

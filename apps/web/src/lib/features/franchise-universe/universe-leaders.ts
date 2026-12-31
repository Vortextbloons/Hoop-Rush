import type { UniverseState } from '@hoop-rush/data-contracts';
import { resolveLeaderCategory } from './universe-leaders-core.ts';
import { buildGameHighLeaderBoard } from './universe-leaders-games.ts';
import {
  LEADER_CATEGORY_META,
  type LeaderBoardView,
  type LeaderCategory,
  type LeaderScope,
  type LeaderValueMode,
} from './universe-leaders-meta.ts';
import { buildPlayerLeaderBoard } from './universe-leaders-players.ts';
import { buildRecordLeaderBoard } from './universe-leaders-records.ts';
import { buildTeamLeaderBoard } from './universe-leaders-teams.ts';

export type {
  ArchiveLeaderGroup,
  ArchiveLeaderRow,
  LeaderBoardEntry,
  LeaderBoardView,
  LeaderCategory,
  LeaderCategoryMeta,
  LeaderScope,
  LeaderValueMode,
} from './universe-leaders-meta.ts';
export { LEADER_CATEGORY_META, LEADER_CATEGORIES_BY_SCOPE } from './universe-leaders-meta.ts';
export { categoriesForScope, resolveLeaderCategory } from './universe-leaders-core.ts';
export { archiveLeaderGroups } from './universe-leaders-archive.ts';

export function buildLeaderBoard(
  state: UniverseState,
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

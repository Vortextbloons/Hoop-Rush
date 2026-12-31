import type { UniverseState } from '@hoop-rush/data-contracts';
import { buildUniversePowerBoard } from '@hoop-rush/engine';

type PowerBoard = ReturnType<typeof buildUniversePowerBoard>;

interface PowerBoardCacheEntry {
  readonly revision: number;
  readonly seasonKey: string;
  readonly board: PowerBoard;
}

const powerBoardCache = new WeakMap<UniverseState, PowerBoardCacheEntry>();

/** Memoizes the power-board Monte Carlo for one immutable UI state snapshot. */
export function powerBoardOf(state: UniverseState): PowerBoard {
  const cached = powerBoardCache.get(state);
  if (cached !== undefined && cached.revision === state.revision && cached.seasonKey === state.seasonKey) {
    return cached.board;
  }
  const board = buildUniversePowerBoard(state);
  powerBoardCache.set(state, { revision: state.revision, seasonKey: state.seasonKey, board });
  return board;
}

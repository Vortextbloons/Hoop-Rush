import type {
  HavocBattleResult,
  HavocMultiplayerParticipantId,
  HavocMultiplayerSeriesSnapshot,
  HavocStatLine,
  Position,
} from '@hoop-rush/data-contracts';
import { POSITIONS } from '@hoop-rush/data-contracts';
import { havocProductionIndex } from '../comparison.ts';
import { addHavocStatLine, zeroHavocStatLine } from '../aggregate.ts';
export interface HavocMultiplayerSeriesMvpResult {
  readonly participantId: HavocMultiplayerParticipantId;
  readonly slot: Position;
  readonly index: number;
}

export function havocMultiplayerSeriesMvp(
  series: HavocMultiplayerSeriesSnapshot,
  results: readonly HavocBattleResult[],
): HavocMultiplayerSeriesMvpResult {
  const champion = series.champion;
  if (champion === null) {
    throw new Error('havoc multiplayer series MVP requires a decided champion');
  }
  const byNumber = new Map<number, HavocBattleResult>();
  for (const result of results) byNumber.set(result.gameNumber, result);
  const totals = new Map<Position, HavocStatLine>(POSITIONS.map((slot) => [slot, zeroHavocStatLine()]));
  let verifiedGames = 0;
  for (const game of series.games) {
    if (game.status !== 'verified') continue;
    const result = byNumber.get(game.gameNumber);
    if (result === undefined) {
      throw new Error(`havoc multiplayer series MVP is missing game ${String(game.gameNumber)}`);
    }
    const team = game.homeParticipantId === champion ? result.home : result.away;
    for (const line of team.participants) {
      const total = totals.get(line.slot);
      if (total !== undefined) addHavocStatLine(total, line);
    }
    verifiedGames += 1;
  }
  if (verifiedGames === 0) {
    throw new Error('havoc multiplayer series MVP requires at least one verified game');
  }
  let best: { slot: Position; index: number } | null = null;
  for (const slot of POSITIONS) {
    const total = totals.get(slot);
    if (total === undefined) continue;
    const index = havocProductionIndex(total);
    if (best === null || index > best.index) best = { slot, index };
  }
  if (best === null) {
    throw new Error('havoc multiplayer series MVP found no drafted slots');
  }
  return { participantId: champion, slot: best.slot, index: best.index };
}

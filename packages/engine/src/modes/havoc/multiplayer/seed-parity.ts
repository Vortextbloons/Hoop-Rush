import type { HavocMultiplayerParticipantId, Seed } from '@hoop-rush/data-contracts';

export function havocMultiplayerByteDraw(
  rootSeed: Seed,
  offset: number,
): HavocMultiplayerParticipantId {
  return Number.parseInt(rootSeed.slice(offset, offset + 2), 16) % 2 === 0 ? 'p1' : 'p2';
}

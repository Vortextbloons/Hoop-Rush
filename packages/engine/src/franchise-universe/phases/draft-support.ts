import type { GmPersonality, TradeGmPersonality } from '@hoop-rush/data-contracts';
import { createRng } from '../../../sim/rng.ts';

export function _mapGmPersonality(personality: TradeGmPersonality): GmPersonality {
  switch (personality) {
    case 'tank-commander':
      return 'youth-movement';
    case 'win-now-desperate':
      return 'win-now';
    case 'analytics-lab':
      return 'balanced';
    case 'chaos-gm':
      return 'chaos';
    case 'balanced':
      return 'balanced';
  }
}

export function _weightedDraw<T>(
  items: readonly T[],
  weights: readonly number[],
  rng: ReturnType<typeof createRng>,
): T {
  let total = 0;
  for (const weight of weights) total += weight;
  let roll = rng.next() * total;
  for (let index = 0; index < items.length; index += 1) {
    const weight = weights[index] ?? 0;
    if (roll < weight) {
      const item = items[index];
      if (item !== undefined) return item;
    }
    roll -= weight;
  }
  const last = items[items.length - 1];
  if (last === undefined) throw new Error('hot seat lottery: empty pool');
  return last;
}

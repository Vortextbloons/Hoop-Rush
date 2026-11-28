import { expect, test } from 'bun:test';
import { usageSharePct } from './format.ts';

test('usageSharePct computes on-court NBA usage across missed games and bench minutes', () => {
  const fullSeasonStarter = { minutes: 3200, fga: 1700, fta: 500, turnovers: 80 }; // 2000 poss, 0.625/min
  const halfSeasonStarter = { minutes: 1600, fga: 850, fta: 250, turnovers: 40 }; // 1000 poss, 0.625/min
  const benchScorer = { minutes: 1600, fga: 850, fta: 250, turnovers: 40 }; // 1000 poss, 0.625/min
  const supportingCast = { minutes: 12800, fga: 3200, fta: 1000, turnovers: 360 }; // 4000 poss, 0.3125/min
  const dnp = { minutes: 0, fga: 0, fta: 0, turnovers: 0 };
  const roster = [fullSeasonStarter, halfSeasonStarter, benchScorer, supportingCast, dnp];

  // Team: 19200 min (3840 per slot), 8000 usage poss -> 2.08333 team poss/min.
  expect(usageSharePct(fullSeasonStarter, roster)).toBe('30.0%');
  expect(usageSharePct(halfSeasonStarter, roster)).toBe('30.0%');
  expect(usageSharePct(benchScorer, roster)).toBe('30.0%');
  expect(usageSharePct(supportingCast, roster)).toBe('15.0%');
  expect(usageSharePct(dnp, roster)).toBe('—');
});

import { expect, test } from 'bun:test';
import { usageSharePct } from './format.ts';

test('usageSharePct computes on-court NBA usage across missed games and bench minutes', () => {
  const fullSeasonStarter = { minutes: 3200, fga: 1700, fta: 500, turnovers: 80 };
  const halfSeasonStarter = { minutes: 1600, fga: 850, fta: 250, turnovers: 40 };
  const benchScorer = { minutes: 1600, fga: 850, fta: 250, turnovers: 40 };
  const supportingCast = { minutes: 12800, fga: 3200, fta: 1000, turnovers: 360 };
  const dnp = { minutes: 0, fga: 0, fta: 0, turnovers: 0 };
  const roster = [fullSeasonStarter, halfSeasonStarter, benchScorer, supportingCast, dnp];

  expect(usageSharePct(fullSeasonStarter, roster)).toBe('30.0%');
  expect(usageSharePct(halfSeasonStarter, roster)).toBe('30.0%');
  expect(usageSharePct(benchScorer, roster)).toBe('30.0%');
  expect(usageSharePct(supportingCast, roster)).toBe('15.0%');
  expect(usageSharePct(dnp, roster)).toBe('—');
});

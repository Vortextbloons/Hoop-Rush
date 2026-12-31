import { expect, test } from 'bun:test';
import {
  formatCompact,
  formatCount,
  formatFixed,
  formatMillions,
  formatPercent,
  formatSigned,
  oneDecimal,
  percentOneDecimal,
  usageSharePct,
} from './format.ts';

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

test('shared Intl fixed/percent/count/compact helpers', () => {
  expect(formatFixed(1.25, 1)).toBe('1.3');
  expect(formatFixed(1234.5, 1)).toBe('1234.5');
  expect(oneDecimal(30)).toBe('30.0');
  expect(formatPercent(0.452)).toBe('45.2%');
  expect(percentOneDecimal(0.3)).toBe('30.0%');
  expect(formatCount(12345)).toBe('12,345');
  expect(formatCompact(999)).toBe('999');
  expect(formatCompact(1250)).toBe('1.3K');
  expect(formatCompact(185000)).toBe('185K');
  expect(formatCompact(1_250_000)).toBe('1.3M');
});

test('formatSigned preserves signed-zero variants and suppresses rounded-zero sign by default', () => {
  expect(formatSigned(2.5)).toBe('+2.5');
  expect(formatSigned(-2.5)).toBe('−2.5');
  expect(formatSigned(0)).toBe('0.0');
  expect(formatSigned(-0.0001, 2)).toBe('0.00');
  expect(formatSigned(0, 1, { zeroSign: '±' })).toBe('±0.0');
  expect(formatSigned(-1.5, 1, { asciiNegative: true })).toBe('-1.5');
});

test('formatMillions keeps approx/zero behavior and guards invalid amounts', () => {
  expect(formatMillions(1_250)).toBe('$1,250');
  expect(formatMillions(-0.5)).toBe('-<$1');
  expect(formatMillions(0)).toBe('$0M');
  expect(formatMillions(12_300_000)).toBe('$12.3M');
  expect(formatMillions(12_340_000)).toBe('~$12.3M');
  expect(formatMillions(-5_000_000)).toBe('-$5M');
  expect(formatMillions(Number.NaN)).toBe('—');
  expect(formatMillions(Number.POSITIVE_INFINITY)).toBe('—');
});

import { expect, test } from 'bun:test';
import {
  displayMillionsInputOf,
  formatMoneyForScenario,
  formatSignedMoneyForScenario,
  salaryFromMillions,
} from './universe-presentation-money.ts';

test('displayMillionsInputOf preserves era mapping', () => {
  expect(displayMillionsInputOf(10_000_000, undefined)).toBe('10.0');
  // okc-2012 display dollars scale sim dollars down (engine economics).
  expect(displayMillionsInputOf(10_000_000, 'okc-2012')).toBe('4.6');
});

test('displayMillionsInputOf guards tiny and invalid salaries', () => {
  expect(displayMillionsInputOf(0, undefined)).toBe('0.5');
  expect(displayMillionsInputOf(-5_000_000, undefined)).toBe('0.5');
  expect(displayMillionsInputOf(Number.NaN, undefined)).toBe('0.5');
  expect(displayMillionsInputOf(Number.POSITIVE_INFINITY, undefined)).toBe('0.5');
  // Below one input step at 1 decimal: never renders "0.0".
  expect(displayMillionsInputOf(10_000, undefined)).toBe('0.1');
  expect(displayMillionsInputOf(10_000, undefined, { minimumM: 0.5 })).toBe('0.5');
  expect(displayMillionsInputOf(0, undefined, { fallbackM: 2.5 })).toBe('2.5');
});

test('scenario money formatting guards non-finite amounts and keeps valid era dollars', () => {
  expect(formatMoneyForScenario(Number.NaN, undefined)).toBe('—');
  expect(formatMoneyForScenario(Number.POSITIVE_INFINITY, 'okc-2012')).toBe('—');
  expect(formatSignedMoneyForScenario(Number.NEGATIVE_INFINITY, undefined)).toBe('—');
  expect(formatMoneyForScenario(12_300_000, undefined)).toBe('$12.3M');
  expect(formatSignedMoneyForScenario(-5_000_000, undefined)).toBe('-$5M');
  expect(formatMoneyForScenario(10_000_000, 'okc-2012')).toBe('~$4.6M');
});

test('offer entry rejects invalid and sub-step salaries before submission', () => {
  for (const value of ['', '0', '-1', 'NaN', '0.001', '1e308']) {
    expect(salaryFromMillions(value, undefined)).toBeNull();
  }
  expect(salaryFromMillions('2.5', undefined)).toBe(2_500_000);
});

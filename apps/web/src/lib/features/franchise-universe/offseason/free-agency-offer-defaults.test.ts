import { describe, expect, test } from 'bun:test';
import type { FranchiseId, OffseasonSigningTool, UniverseOffseasonFreeAgentView } from '@hoop-rush/data-contracts';
import { salaryFromMillions } from '../universe-presentation-money.js';
import {
  bidFormForFreeAgent,
  bidSalaryInputForAsk,
  defaultBidSalaryDollars,
  maxedSalaryInputForTool,
  preferredFreeAgentTool,
  salaryAfterToolChange,
} from './free-agency-offer-defaults.js';

function toolOf(overrides: Partial<OffseasonSigningTool>): OffseasonSigningTool {
  return { tool: 'cap-space', available: true, maxSalaryDollars: 20_000_000, maxYears: 4, reason: 'test tool', ...overrides };
}

function freeAgentOf(overrides: Partial<UniverseOffseasonFreeAgentView>): UniverseOffseasonFreeAgentView {
  return {
    playerId: 'player-1',
    displayName: 'Test Player',
    age: 27,
    overall: 84,
    positions: ['SF'],
    motivation: 'bag-chaser',
    wave: 'wave-1-star',
    incumbentTeamId: 'team-other',
    incumbentTeamName: 'Other Club',
    birdRights: false,
    restricted: false,
    expectedSalaryDollars: 20_000_000,
    franchisePatience: 50,
    signed: false,
    userOffer: null,
    ...overrides,
  } as UniverseOffseasonFreeAgentView;
}

describe('free-agency offer defaults', () => {
  test('opens at the asking salary when the tool can cover it', () => {
    const capTool = toolOf({ maxSalaryDollars: 40_000_000 });
    expect(bidSalaryInputForAsk(18_000_000, capTool, undefined)).toBe('18.0');
    expect(defaultBidSalaryDollars(18_000_000, capTool)).toBe(18_000_000);
  });

  test('fills to the tool max when the ask is bigger than the tool (incl. thin cap room)', () => {
    const thinCap = toolOf({ maxSalaryDollars: 8_150_000 });
    const input = bidSalaryInputForAsk(20_000_000, thinCap, undefined);
    const converted = salaryFromMillions(input, undefined);
    expect(converted).not.toBeNull();
    expect(converted ?? 0).toBeLessThanOrEqual(8_150_000);
    expect(converted ?? 0).toBeGreaterThan(8_150_000 - 200_000);
    expect(maxedSalaryInputForTool(thinCap, undefined)).toBe(input);
  });

  test('historical-era asks convert through display dollars instead of collapsing to the floor', () => {
    const bigTool = toolOf({ maxSalaryDollars: 60_000_000 });
    const input = bidSalaryInputForAsk(48_000_000, bigTool, 'okc-2012');
    expect(Number(input)).toBeGreaterThan(10);
    const converted = salaryFromMillions(input, 'okc-2012');
    expect(Math.abs((converted ?? 0) - 48_000_000)).toBeLessThanOrEqual(100_000);
  });

  test('veteran minimums name the exact fixed salary in modern and historical eras', () => {
    const vetMin = toolOf({ tool: 'veteran-minimum', maxSalaryDollars: 2_500_000, maxYears: 2 });
    expect(salaryFromMillions(bidSalaryInputForAsk(20_000_000, vetMin, undefined), undefined)).toBe(2_500_000);
    expect(salaryFromMillions(bidSalaryInputForAsk(20_000_000, vetMin, 'okc-2012'), 'okc-2012')).toBe(2_500_000);
    expect(defaultBidSalaryDollars(20_000_000, vetMin)).toBe(2_500_000);
  });

  test('no usable ask against a real tool fills to that tool max', () => {
    const mle = toolOf({ tool: 'full-mle', maxSalaryDollars: 11_400_000 });
    expect(bidSalaryInputForAsk(0, mle, undefined)).toBe('11.4');
  });

  test('preferred tool is own Bird Rights, then cap space, then MLEs, then any available tool', () => {
    const tools = [
      toolOf({ tool: 'cap-space', maxSalaryDollars: 9_000_000 }),
      toolOf({ tool: 'full-mle', available: false }),
      toolOf({ tool: 'veteran-minimum', maxSalaryDollars: 2_500_000, maxYears: 2 }),
      toolOf({ tool: 'bird-rights', maxSalaryDollars: 35_000_000, maxYears: 5 }),
    ];
    const ownBird = freeAgentOf({ birdRights: true, incumbentTeamId: 'team-user' as FranchiseId });
    expect(preferredFreeAgentTool(tools, ownBird, 'team-user')?.tool).toBe('bird-rights');
    expect(preferredFreeAgentTool(tools, freeAgentOf({}), 'team-user')?.tool).toBe('cap-space');
    const noCapTools = tools.map((tool) => (tool.tool === 'cap-space' ? { ...tool, available: false, maxSalaryDollars: 0 } : tool));
    expect(preferredFreeAgentTool(noCapTools, freeAgentOf({}), 'team-user')?.tool).toBe('veteran-minimum');
    expect(
      preferredFreeAgentTool(
        noCapTools.map((tool) => ({ ...tool, available: false })),
        freeAgentOf({}),
        'team-user',
      ),
    ).toBeNull();
  });

  test('opening form: ask clamped to the preferred tool, shorter deals for veterans', () => {
    const tools = [toolOf({ tool: 'cap-space', maxSalaryDollars: 7_000_000 })];
    const form = bidFormForFreeAgent(freeAgentOf({ expectedSalaryDollars: 22_000_000 }), tools, 'team-user', undefined);
    expect(form).toMatchObject({ contractType: 'cap-space', salaryM: '7.0', years: '3', salaryEdited: false });
    const veteran = bidFormForFreeAgent(freeAgentOf({ age: 34, expectedSalaryDollars: 5_000_000 }), tools, 'team-user', undefined);
    expect(veteran.years).toBe('2');
    expect(veteran.salaryM).toBe('5.0');
  });

  test('opening form restores a live bid instead of resetting to the ask', () => {
    const tools = [toolOf({ tool: 'cap-space', maxSalaryDollars: 30_000_000 })];
    const fa = freeAgentOf({
      expectedSalaryDollars: 30_000_000,
      userOffer: { contractType: 'cap-space', firstYearSalaryDollars: 12_000_000, years: 4, option: 'team' },
    });
    expect(bidFormForFreeAgent(fa, tools, 'team-user', undefined)).toMatchObject({
      contractType: 'cap-space',
      salaryM: '12.0',
      years: '4',
      option: 'team',
      salaryEdited: true,
    });
  });

  test('switching tools re-fills an untouched salary, keeps a manual one, and clamps it to the new max', () => {
    const fa = freeAgentOf({ expectedSalaryDollars: 30_000_000 });
    const smallCap = toolOf({ maxSalaryDollars: 8_000_000 });
    expect(salaryAfterToolChange('14.0', false, fa, smallCap, undefined)).toBe('8.0');
    expect(salaryAfterToolChange('5.0', true, fa, smallCap, undefined)).toBe('5.0');
    expect(salaryAfterToolChange('25.0', true, fa, smallCap, undefined)).toBe('8.0');
    const vetMin = toolOf({ tool: 'veteran-minimum', maxSalaryDollars: 2_500_000, maxYears: 2 });
    expect(salaryAfterToolChange('9.0', true, fa, vetMin, undefined)).toBe('2.5');
  });
});

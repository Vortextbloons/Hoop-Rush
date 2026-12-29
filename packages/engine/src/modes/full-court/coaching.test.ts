import { describe, expect, it } from 'bun:test';
import {
  FULL_COURT_COACHING_SCHEMA_VERSION,
  type FullCourtCoachingPlan,
  type FullCourtCoachingRule,
} from '@hoop-rush/data-contracts';
import {
  assertFullCourtCoachingRoster,
  fullCourtCoachingRuleIdsUnique,
  fullCourtFoulTroubleReplacementValid,
  fullCourtIsRosterFive,
  fullCourtNamedUnitPlannedMinutes,
  fullCourtPlayerIdsOnRoster,
  fullCourtScoringOptionsConflict,
  withFullCourtCoaching,
} from './coaching.ts';
import { fullCourtTestRoster } from './game-test-support.ts';

const ROSTER = fullCourtTestRoster('coaching', 8);
const IDS = ROSTER.map((player) => player.playerId);

function planWithRules(rules: readonly FullCourtCoachingRule[]): FullCourtCoachingPlan {
  return {
    schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
    tactics: { pace: 'balanced', offense: 'balanced', defense: 'balanced' },
    rules: [...rules],
  };
}

describe('Full Court coaching rules', () => {
  it('rejects a rule that names a player outside the roster', () => {
    const plan = planWithRules([
      {
        ruleId: 'closing',
        kind: 'closing-lineup',
        secondsRemainingMax: 360,
        scoreMarginMax: 8,
        lineup: [...IDS.slice(0, 4), 'outside-player'],
      },
    ]);

    expect(() => assertFullCourtCoachingRoster(plan, ROSTER)).toThrow(
      'The saved coaching rule includes a player outside your roster.',
    );
  });

  it('ignores retired rules instead of merging them into the team rotation', () => {
    const team = {
      teamId: 'home',
      displayName: 'Home',
      roster: ROSTER,
      rotation: { startingFive: IDS.slice(0, 5) },
    };
    const rules = planWithRules([
      {
        ruleId: 'foul',
        kind: 'foul-trouble',
        playerId: IDS[0] ?? '',
        foulLimit: 4,
      },
    ]).rules;
    if (rules === undefined) throw new Error('expected rules');

    expect(withFullCourtCoaching(team, { rules })).toBe(team);
    expect(withFullCourtCoaching(team, { rules: [] })).toBe(team);
    const units = [{ name: 'Bench five', playerIds: IDS.slice(0, 5) }];
    const merged = withFullCourtCoaching(team, {
      rotation: { ...team.rotation, units, rules },
    });
    expect(merged.rotation?.startingFive).toEqual(IDS.slice(0, 5));
    expect(merged.rotation?.units).toEqual(units);
    expect(merged.rotation?.rules).toBeUndefined();
  });

  it('validates the scoring hierarchy against the roster', () => {
    const hierarchy = {
      primaryPlayerId: IDS[0] ?? '',
      secondaryPlayerId: IDS[1] ?? '',
      floorGeneralPlayerId: IDS[2] ?? '',
    };
    expect(() =>
      assertFullCourtCoachingRoster({ ...planWithRules([]), hierarchy }, ROSTER),
    ).not.toThrow();
    expect(() =>
      assertFullCourtCoachingRoster(
        {
          ...planWithRules([]),
          hierarchy: { primaryPlayerId: 'outside-player' },
        },
        ROSTER,
      ),
    ).toThrow('The saved scoring hierarchy includes a player outside your roster.');
  });

  it('exposes the shared coaching constraint predicates', () => {
    const rosterIds = new Set<string>(IDS);
    const [first, second] = [IDS[0] ?? '', IDS[1] ?? ''];
    expect(fullCourtPlayerIdsOnRoster(IDS.slice(0, 5), rosterIds)).toBe(true);
    expect(fullCourtPlayerIdsOnRoster(['outside-player'], rosterIds)).toBe(false);
    expect(fullCourtIsRosterFive(IDS.slice(0, 5), rosterIds)).toBe(true);
    expect(fullCourtIsRosterFive(IDS.slice(0, 4), rosterIds)).toBe(false);
    expect(fullCourtIsRosterFive([...IDS.slice(0, 4), first], rosterIds)).toBe(false);
    expect(fullCourtIsRosterFive([...IDS.slice(0, 4), 'outside-player'], rosterIds)).toBe(false);
    expect(
      fullCourtNamedUnitPlannedMinutes([{ plannedMinutes: 8 }, {}, { plannedMinutes: 4 }]),
    ).toBe(12);
    expect(
      fullCourtScoringOptionsConflict({ primaryPlayerId: first, secondaryPlayerId: first }),
    ).toBe(true);
    expect(
      fullCourtScoringOptionsConflict({ primaryPlayerId: first, secondaryPlayerId: null }),
    ).toBe(false);
    expect(fullCourtScoringOptionsConflict({})).toBe(false);
    expect(fullCourtCoachingRuleIdsUnique([{ ruleId: 'a' }, { ruleId: 'b' }])).toBe(true);
    expect(fullCourtCoachingRuleIdsUnique([{ ruleId: 'a' }, { ruleId: 'a' }])).toBe(false);
    expect(fullCourtFoulTroubleReplacementValid({ playerId: first }, rosterIds)).toBe(true);
    expect(
      fullCourtFoulTroubleReplacementValid(
        { playerId: first, replacementPlayerId: second },
        rosterIds,
      ),
    ).toBe(true);
    expect(
      fullCourtFoulTroubleReplacementValid(
        { playerId: first, replacementPlayerId: first },
        rosterIds,
      ),
    ).toBe(false);
    expect(
      fullCourtFoulTroubleReplacementValid(
        { playerId: first, replacementPlayerId: 'outside-player' },
        rosterIds,
      ),
    ).toBe(false);
  });

  it('carries a hierarchy without inventing a rotation', () => {
    const team = { teamId: 'home', displayName: 'Home', roster: ROSTER };
    const hierarchy = { primaryPlayerId: IDS[3] ?? '' };
    const merged = withFullCourtCoaching(team, { hierarchy });

    expect(merged.hierarchy).toEqual(hierarchy);
    expect(merged.rotation).toBeUndefined();
    expect(withFullCourtCoaching(team, {})).toBe(team);
  });

  it('rejects a hierarchy naming a player outside the team when applying options', () => {
    const team = { teamId: 'home', displayName: 'Home', roster: ROSTER };
    expect(() =>
      withFullCourtCoaching(team, { hierarchy: { primaryPlayerId: 'outside-player' } }),
    ).toThrow('The saved scoring hierarchy includes a player outside your roster.');
  });
});

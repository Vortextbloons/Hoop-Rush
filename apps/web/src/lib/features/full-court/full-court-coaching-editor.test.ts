import { describe, expect, test } from 'bun:test';
import {
  FULL_COURT_DEFAULT_COACHING_PLAN,
  playerIdSchema,
  type FullCourtCoachingPlan,
} from '@hoop-rush/data-contracts';
import { buildSimulationPlayer } from '@hoop-rush/test-fixtures';
import {
  addFullCourtRule,
  addFullCourtUnit,
  copyFullCourtStaffMinutes,
  defaultFullCourtCoachingEditorSnapshot,
  fullCourtCoachingEditorSnapshot,
  moveFullCourtRule,
  removeFullCourtRule,
  removeFullCourtUnit,
  renameFullCourtUnit,
  replaceFullCourtTactics,
  setFullCourtBallMovement,
  setFullCourtClosingFive,
  setFullCourtHierarchyRole,
  setFullCourtMinutes,
  setFullCourtPlaymakingRole,
  setFullCourtShotEmphasis,
  setFullCourtStarter,
  setFullCourtUnitLineup,
  setFullCourtUnitMinutes,
  setFullCourtUnitRole,
  toggleFullCourtClosingFive,
  toggleFullCourtMinuteLock,
  useFullCourtUnitAsClosingFive,
} from './full-court-coaching-editor.ts';
import {
  clampFullCourtPlayerMinutes,
  clampFullCourtUnitMinutes,
  firstFullCourtReadHandler,
  fullCourtCoachingDraft,
  fullCourtCoachingSignature,
  fullCourtConfiguredPassingReads,
  fullCourtLineupMatches,
  fullCourtMinuteGapMessage,
  fullCourtMinuteSummary,
  fullCourtRotationPreviewDraft,
  fullCourtTacticsSummary,
  replaceFullCourtLineupSlot,
} from './full-court-coaching-presenter.ts';

const ROSTER = Array.from({ length: 8 }, (_value, index) =>
  buildSimulationPlayer({
    playerId: playerIdSchema.parse(`p${String(index + 1)}`),
    displayName: `Player ${String(index + 1)}`,
    positions: [index < 3 ? 'PG' : index < 5 ? 'SF' : 'C'],
  }),
);
const ROSTER_IDS = ROSTER.map((player) => player.playerId);
const DEFAULT_ROTATION: NonNullable<FullCourtCoachingPlan['rotation']> = {
  startingFive: ['p1', 'p2', 'p3', 'p4', 'p5'],
  minuteTargets: { p1: 40, p2: 38, p3: 36, p4: 34, p5: 32, p6: 28, p7: 20, p8: 12 },
};
const CUSTOM_PLAN: FullCourtCoachingPlan = {
  schemaVersion: 1,
  tactics: { pace: 'fast', offense: 'perimeter', defense: 'pressure' },
  rotation: { ...DEFAULT_ROTATION },
};

function customDraft(plan: FullCourtCoachingPlan = CUSTOM_PLAN) {
  return fullCourtCoachingDraft(plan, DEFAULT_ROTATION, ROSTER_IDS);
}

describe('Full Court coaching editor lineups', () => {
  test('swaps a player already in the five instead of duplicating him', () => {
    expect(replaceFullCourtLineupSlot(['a', 'b', 'c', 'd', 'e'], 0, 'b')).toEqual([
      'b',
      'a',
      'c',
      'd',
      'e',
    ]);
    expect(replaceFullCourtLineupSlot(['a', 'b', 'c', 'd', 'e'], 4, 'f')).toEqual([
      'a',
      'b',
      'c',
      'd',
      'f',
    ]);
    expect(fullCourtLineupMatches(['a', 'b', 'c', 'd', 'e'], ['e', 'd', 'c', 'b', 'a'])).toBe(true);
    expect(fullCourtLineupMatches(['a', 'a', 'c', 'd', 'e'], ['a', 'b', 'c', 'd', 'e'])).toBe(
      false,
    );
  });

  test('swaps starters and replaces the closing five without leaving duplicates', () => {
    const starterDraft = setFullCourtStarter(customDraft(), 0, 'p2');
    expect(starterDraft.startingFive).toEqual(['p2', 'p1', 'p3', 'p4', 'p5']);

    const closingDraft = customDraft({
      ...CUSTOM_PLAN,
      rotation: { ...DEFAULT_ROTATION, closingFive: ['p1', 'p2', 'p3', 'p4', 'p5'] },
    });
    const next = setFullCourtClosingFive(
      closingDraft,
      replaceFullCourtLineupSlot(closingDraft.closingFive ?? [], 4, 'p6'),
    );
    expect(next.closingFive).toEqual(['p1', 'p2', 'p3', 'p4', 'p6']);
    expect(toggleFullCourtClosingFive(next, false).closingFive).toBeNull();
    expect(toggleFullCourtClosingFive(next, true).closingFive).toEqual(next.startingFive);
  });
});

describe('Full Court coaching editor units', () => {
  test('adds units from the starting five and clamps their planned minutes', () => {
    const first = addFullCourtUnit(customDraft(), ROSTER_IDS);
    expect(first.units).toEqual([{ name: 'Unit 1', playerIds: ['p1', 'p2', 'p3', 'p4', 'p5'] }]);

    const second = addFullCourtUnit(renameFullCourtUnit(first, 0, 'Closing group'), ROSTER_IDS);
    expect(second.units.map((unit) => unit.name)).toEqual(['Closing group', 'Unit 1']);

    expect(setFullCourtUnitMinutes(second, 0, 99).units[0]?.plannedMinutes).toBe(12);
    expect(setFullCourtUnitMinutes(second, 0, 0).units[0]).not.toHaveProperty('plannedMinutes');
    expect(removeFullCourtUnit(second, 1).units).toHaveLength(1);
  });

  test('keeps live unit roles and drops roles that leave the five', () => {
    let draft = addFullCourtUnit(customDraft(), ROSTER_IDS);
    draft = setFullCourtUnitRole(draft, 0, 'primaryPlayerId', 'p1');
    draft = setFullCourtUnitRole(draft, 0, 'floorGeneralPlayerId', 'p2');

    const swapped = setFullCourtUnitLineup(draft, 0, ['p1', 'p2', 'p3', 'p4', 'p6']);
    expect(swapped.unitRoles).toEqual([
      {
        playerIds: ['p1', 'p2', 'p3', 'p4', 'p6'],
        primaryPlayerId: 'p1',
        floorGeneralPlayerId: 'p2',
      },
    ]);

    const replacedPrimary = setFullCourtUnitLineup(swapped, 0, ['p7', 'p2', 'p3', 'p4', 'p6']);
    expect(replacedPrimary.unitRoles).toEqual([
      {
        playerIds: ['p7', 'p2', 'p3', 'p4', 'p6'],
        floorGeneralPlayerId: 'p2',
      },
    ]);
  });

  test('editing one unit role leaves another unit role intact', () => {
    let draft = addFullCourtUnit(customDraft(), ROSTER_IDS);
    draft = addFullCourtUnit(draft, ROSTER_IDS);
    draft = setFullCourtUnitLineup(draft, 0, ['p1', 'p2', 'p3', 'p4', 'p5']);
    draft = setFullCourtUnitLineup(draft, 1, ['p1', 'p2', 'p3', 'p6', 'p7']);
    draft = setFullCourtUnitRole(draft, 0, 'primaryPlayerId', 'p1');
    draft = setFullCourtUnitRole(draft, 1, 'floorGeneralPlayerId', 'p2');

    expect(draft.unitRoles).toEqual([
      { playerIds: ['p1', 'p2', 'p3', 'p4', 'p5'], primaryPlayerId: 'p1' },
      { playerIds: ['p1', 'p2', 'p3', 'p6', 'p7'], floorGeneralPlayerId: 'p2' },
    ]);

    const cleared = setFullCourtUnitRole(draft, 1, 'floorGeneralPlayerId', '');
    expect(cleared.unitRoles).toEqual([
      { playerIds: ['p1', 'p2', 'p3', 'p4', 'p5'], primaryPlayerId: 'p1' },
    ]);
  });

  test('copies a unit to the closing five and enables a custom rotation', () => {
    let draft = addFullCourtUnit(customDraft(), ROSTER_IDS);
    draft = setFullCourtUnitLineup(draft, 0, ['p1', 'p2', 'p3', 'p4', 'p6']);
    draft = { ...draft, rotationMode: 'automatic' };

    const next = useFullCourtUnitAsClosingFive(draft, 0);
    expect(next.rotationMode).toBe('custom');
    expect(next.closingFive).toEqual(['p1', 'p2', 'p3', 'p4', 'p6']);
  });
});

describe('Full Court coaching editor minutes and roles', () => {
  test('clamps player and unit minutes and clamps invalid input to zero', () => {
    expect(clampFullCourtPlayerMinutes(61.4)).toBe(48);
    expect(clampFullCourtPlayerMinutes(-3)).toBe(0);
    expect(clampFullCourtPlayerMinutes(Number.NaN)).toBe(0);
    expect(clampFullCourtUnitMinutes(99)).toBe(12);
    expect(clampFullCourtUnitMinutes(Number.POSITIVE_INFINITY)).toBe(0);

    expect(setFullCourtMinutes(customDraft(), 'p1', 50).minuteTargets.p1).toBe(48);
    expect(toggleFullCourtMinuteLock(['p1'], 'p2')).toEqual(['p1', 'p2']);
    expect(toggleFullCourtMinuteLock(['p1', 'p2'], 'p1')).toEqual(['p2']);
    expect(
      copyFullCourtStaffMinutes(customDraft(), DEFAULT_ROTATION.minuteTargets).minuteTargets,
    ).toEqual(DEFAULT_ROTATION.minuteTargets);
  });

  test('shares the minute summary and gap copy with validation', () => {
    expect(fullCourtMinuteSummary(240)).toBe('All 240 minutes assigned.');
    expect(fullCourtMinuteSummary(239)).toBe('1 minute left to assign.');
    expect(fullCourtMinuteSummary(242)).toBe('2 minutes over 240.');
    expect(fullCourtMinuteGapMessage(1)).toBe('Add 1 more minute to reach 240.');
    expect(fullCourtMinuteGapMessage(-2)).toBe('Remove 2 minutes to reach 240.');
    expect(fullCourtMinuteGapMessage(0)).toBeNull();
  });

  test('previews the staff rotation while the rotation is automatic', () => {
    const automatic = customDraft();
    automatic.rotationMode = 'automatic';
    automatic.startingFive = ['p8', 'p7', 'p6', 'p5', 'p4'];
    automatic.minuteTargets = { p8: 48 };
    automatic.closingFive = ['p8', 'p7', 'p6', 'p5', 'p4'];

    const preview = fullCourtRotationPreviewDraft(automatic, DEFAULT_ROTATION);
    expect(preview.startingFive).toEqual(DEFAULT_ROTATION.startingFive);
    expect(preview.minuteTargets).toEqual(DEFAULT_ROTATION.minuteTargets);
    expect(preview.closingFive).toBeNull();

    const custom = fullCourtRotationPreviewDraft(customDraft(), DEFAULT_ROTATION);
    expect(custom.startingFive).toEqual(DEFAULT_ROTATION.startingFive);
  });

  test('keeps hierarchy and passing-read selection in the editor operations', () => {
    let draft = customDraft();
    draft = setFullCourtHierarchyRole(draft, 'primaryPlayerId', 'p1');
    draft = setFullCourtHierarchyRole(draft, 'secondaryPlayerId', '');

    const handler = setFullCourtPlaymakingRole(draft, '', 'handler', 'p1');
    expect(handler.readHandler).toBe('p1');
    expect(handler.draft).toBe(draft);

    const withRead = setFullCourtPlaymakingRole(handler.draft, 'p1', 'target0', 'p2');
    expect(withRead.draft.passingReads).toEqual({ p1: ['p2'] });
    expect(firstFullCourtReadHandler(withRead.draft.passingReads, ROSTER_IDS)).toBe('p1');
    expect(
      fullCourtConfiguredPassingReads(
        withRead.draft.passingReads,
        new Map(ROSTER.map((player) => [player.playerId, player.displayName])),
      ),
    ).toEqual([{ handler: 'p1', handlerName: 'Player 1', targetNames: ['Player 2'] }]);

    const cleared = setFullCourtPlaymakingRole(withRead.draft, 'p1', 'target0', null);
    expect(cleared.draft.passingReads).toEqual({});
  });

  test('updates tactics without dropping the separate ball-movement flag', () => {
    let draft = customDraft();
    draft = setFullCourtBallMovement(draft, true);
    draft = setFullCourtShotEmphasis(draft, 'interior');
    expect(draft.tactics).toEqual({
      pace: 'fast',
      offense: 'interior',
      defense: 'pressure',
      ballMovement: true,
    });

    const preset = replaceFullCourtTactics(draft, {
      pace: 'slow',
      offense: 'balanced',
      defense: 'balanced',
    });
    expect(preset.tactics).toEqual({ pace: 'slow', offense: 'balanced', defense: 'balanced' });
    expect(fullCourtTacticsSummary(preset.tactics)).toBe('Slow · Balanced · Balanced');
    expect(fullCourtTacticsSummary(preset.tactics, true)).toBe(
      'Slow pace · Balanced offense · Balanced defense',
    );
  });
});

describe('Full Court coaching editor rules and baseline', () => {
  test('adds, moves, and removes ordered rules without marking no-op moves', () => {
    let draft = addFullCourtRule(customDraft(), 'closing-lineup', ROSTER_IDS);
    draft = addFullCourtRule(draft, 'foul-trouble', ROSTER_IDS);
    expect(draft.rules.map((rule) => rule.ruleId)).toEqual(['rule-1', 'rule-2']);

    const moved = moveFullCourtRule(draft, 1, -1);
    expect(moved.rules.map((rule) => rule.ruleId)).toEqual(['rule-2', 'rule-1']);
    expect(moveFullCourtRule(draft, 0, -1)).toBe(draft);
    expect(moveFullCourtRule(draft, 1, 1)).toBe(draft);
    expect(removeFullCourtRule(draft, 0).rules.map((rule) => rule.ruleId)).toEqual(['rule-2']);
  });

  test('seeds cancel and reset snapshots from one owner', () => {
    const plan: FullCourtCoachingPlan = {
      ...CUSTOM_PLAN,
      interfaceLevel: 'mastermind',
      hierarchy: { passingReads: { p1: ['p2'] } },
    };
    const snapshot = fullCourtCoachingEditorSnapshot(plan, DEFAULT_ROTATION, ROSTER_IDS);
    expect(snapshot.draft.hierarchy).toEqual({
      primaryPlayerId: null,
      secondaryPlayerId: null,
      floorGeneralPlayerId: null,
    });
    expect(snapshot.readHandler).toBe('p1');
    expect(snapshot.savedSignature).toBe(fullCourtCoachingSignature(plan));

    const reset = defaultFullCourtCoachingEditorSnapshot(
      plan,
      DEFAULT_ROTATION,
      ROSTER_IDS,
      snapshot.draft.interfaceLevel,
    );
    expect(reset.draft.interfaceLevel).toBe('mastermind');
    expect(reset.draft.tactics).toEqual(FULL_COURT_DEFAULT_COACHING_PLAN.tactics);
    expect(reset.draft.rotationMode).toBe('automatic');
    expect(reset.readHandler).toBe('');
  });
});

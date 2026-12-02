import { describe, expect, test } from 'bun:test';
import {
  FULL_COURT_HISTORICAL_PRESETS,
  type SaveFullCourtBlueprintOptions,
} from '@hoop-rush/application/full-court';
import {
  FULL_COURT_BLUEPRINT_SCHEMA_VERSION,
  FULL_COURT_COACHING_SCHEMA_VERSION,
  FULL_COURT_DEFAULT_COACHING_PLAN,
  FULL_COURT_HEALTH_VERSION,
  fullCourtTeamHealthSchema,
  playerIdSchema,
  type FullCourtBlueprint,
  type FullCourtCoachingPlan,
  type FullCourtTactics,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { buildSimulationPlayer } from '@hoop-rush/test-fixtures';
import { render } from 'svelte/server';
import FullCourtCoachingView from './FullCourtCoachingView.svelte';

const ROSTER: readonly SimulationPlayer[] = Array.from({ length: 8 }, (_, index) =>
  buildSimulationPlayer({
    playerId: playerIdSchema.parse(`p${String(index + 1)}`),
    displayName: `Player ${String(index + 1)}`,
    positions: [index < 3 ? 'PG' : index < 5 ? 'SF' : 'C'],
  }),
);
const DEFAULT_ROTATION: NonNullable<FullCourtCoachingPlan['rotation']> = {
  startingFive: ['p1', 'p2', 'p3', 'p4', 'p5'],
  minuteTargets: { p1: 40, p2: 38, p3: 36, p4: 34, p5: 32, p6: 28, p7: 20, p8: 12 },
};
const CUSTOM_PLAN: FullCourtCoachingPlan = {
  schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
  tactics: { pace: 'fast', offense: 'perimeter', defense: 'pressure' },
  rotation: {
    startingFive: ['p1', 'p2', 'p3', 'p4', 'p5'],
    minuteTargets: { p1: 40, p2: 38, p3: 36, p4: 34, p5: 32, p6: 28, p7: 20, p8: 12 },
    closingFive: ['p1', 'p2', 'p3', 'p4', 'p6'],
  },
};

function renderView(props: {
  plan: FullCourtCoachingPlan;
  readOnly?: boolean;
  busy?: boolean;
  health?: ReturnType<typeof fullCourtTeamHealthSchema.parse> | null;
  dayOffset?: number | null;
  onListBlueprints?: () => Promise<FullCourtBlueprint[]>;
  onSaveBlueprint?: (
    name: string,
    tactics: FullCourtTactics,
    options?: SaveFullCourtBlueprintOptions,
  ) => Promise<FullCourtBlueprint>;
  onOpenPlayer?: (playerId: string) => void;
  onRemoveBlueprint?: (name: string) => Promise<void>;
}): string {
  return render(FullCourtCoachingView, {
    props: {
      roster: ROSTER,
      defaultRotation: DEFAULT_ROTATION,
      plan: props.plan,
      busy: props.busy ?? false,
      ...(props.onOpenPlayer === undefined ? {} : { onOpenPlayer: props.onOpenPlayer }),
      onSave: () => Promise.resolve(true),
      ...(props.readOnly === undefined ? {} : { readOnly: props.readOnly }),
      ...(props.health === undefined ? {} : { health: props.health }),
      ...(props.dayOffset === undefined ? {} : { dayOffset: props.dayOffset }),
      ...(props.onListBlueprints === undefined ? {} : { onListBlueprints: props.onListBlueprints }),
      ...(props.onSaveBlueprint === undefined ? {} : { onSaveBlueprint: props.onSaveBlueprint }),
      ...(props.onRemoveBlueprint === undefined
        ? {}
        : { onRemoveBlueprint: props.onRemoveBlueprint }),
    },
  }).body;
}

describe('FullCourtCoachingView', () => {
  test('offers player profiles in both rotation lists when the team route enables them', () => {
    const body = renderView({
      plan: FULL_COURT_DEFAULT_COACHING_PLAN,
      onOpenPlayer: () => {},
    });

    expect(body.match(/aria-label="View profile for Player 1"/g)).toHaveLength(2);
    expect(renderView({ plan: FULL_COURT_DEFAULT_COACHING_PLAN })).not.toContain(
      'View profile for Player 1',
    );
  });

  test('shows tactics, automatic rotation, and the next-game note', () => {
    const body = renderView({ plan: FULL_COURT_DEFAULT_COACHING_PLAN });

    expect(body).toContain('aria-label="Pace"');
    expect(body).toContain('aria-label="Shot emphasis"');
    expect(body).toContain('Move the ball');
    expect(body).toContain('aria-label="Defense"');
    expect(body).toContain('aria-label="Rotation source"');
    expect(body).toContain('Discard');
    expect(body).toContain('Reset');
    expect(body).toContain('Coaching Board');
    expect(body).not.toContain('Staff starting five');
    expect(body).not.toContain('Custom starting five');
    expect(body).toContain('aria-label="Coaching workspace"');
    expect(body).toContain('No health flags');
    expect(body).toContain('Situations');
    expect(body).toContain('type="submit"');
    expect(body).toContain('Starter 1');
    expect(body).toContain('240 / 240 min');
    expect(body).toContain('Proj');
    expect(body).toContain('% energy');
    expect(body).not.toContain('Minutes for Player 1');
  });

  test('surfaces unavailable starters in the plan glance', () => {
    const health = fullCourtTeamHealthSchema.parse({
      version: FULL_COURT_HEALTH_VERSION,
      teamId: 'team',
      throughDay: 4,
      players: {
        p1: { loadBasisPoints: 0, availableFromDay: 10 },
      },
    });
    const body = renderView({ plan: CUSTOM_PLAN, health, dayOffset: 5 });
    expect(body).toContain('1 unavailable');
    expect(body).toContain('Player 1');
  });

  test('shows five starters, roster minute targets, and an optional closing five', () => {
    const body = renderView({ plan: CUSTOM_PLAN });

    expect(body).toContain('aria-label="Change Point Guard');
    expect(body).toContain('Autofill minutes');
    expect(body).toContain('Starter 1');
    expect(body).toContain('Starter 5');
    expect(body.split('Minutes for ').length - 1).toBe(ROSTER.length);
    expect(body).toContain('240 / 240 min');
    expect(body).toContain('All 240 minutes assigned.');
    expect(body).toContain('Starter');
    expect(body).toContain('Bench');
    expect(body).toContain('Closer 1');
    expect(body).toContain('Closer 5');
  });

  test('shows the court preview with starters, minutes, and the bench split', () => {
    const body = renderView({ plan: CUSTOM_PLAN });

    expect(body).toContain('aria-label="Starting five on the court"');
    expect(body).toContain('aria-label="Minutes"');
    expect(body).toContain('Point Guard: Player 1');
    expect(body).toContain('180 min');
    expect(body).toContain('60 min');
  });

  test('read-only browsing keeps the plan visible without save or discard controls', () => {
    const body = renderView({ plan: CUSTOM_PLAN, readOnly: true });

    expect(body).toContain('The plan used for this run.');
    expect(body).toContain('Starter 1');
    expect(body).toContain('aria-label="Starting five on the court"');
    expect(body).not.toContain('type="submit"');
    expect(body).not.toContain('Discard');
    expect(body).not.toContain('Rotation source');
  });

  test('does not mark a freshly loaded plan as unsaved', () => {
    const body = renderView({ plan: CUSTOM_PLAN });

    expect(body).toContain('Saved');
    expect(body).not.toContain('Unsaved changes');
  });

  test('shows team tactics before the rotation editor on legacy plans', () => {
    const body = renderView({ plan: { ...CUSTOM_PLAN, interfaceLevel: 'quick' } });
    expect(body).not.toContain('aria-label="Coaching interface"');
    expect(body.indexOf('aria-label="Style"')).toBeLessThan(
      body.indexOf('aria-label="Lineup and minutes"'),
    );
    expect(body).toContain('aria-label="Sit Player 7"');
    expect(body).toContain('data-testid="full-court-rule-editor"');
  });

  test('offers offensive roles and passing targets on every saved interface level', () => {
    expect(renderView({ plan: CUSTOM_PLAN })).toContain('Top passing target');
    expect(renderView({ plan: { ...CUSTOM_PLAN, interfaceLevel: 'quick' } })).toContain(
      'aria-label="Offensive roles"',
    );

    const mastermind = renderView({
      plan: {
        ...CUSTOM_PLAN,
        interfaceLevel: 'mastermind',
        hierarchy: { primaryPlayerId: 'p2', floorGeneralPlayerId: 'p1' },
        staggerStars: true,
      },
    });
    expect(mastermind).toContain('aria-label="Offensive roles"');
    expect(mastermind).toContain('aria-label="Ball handler"');
    expect(mastermind).toContain('Choose ball handler');
    expect(mastermind).toContain('aria-label="Top passing target"');
    expect(mastermind).toContain('aria-label="Second passing target"');
    expect(mastermind).toContain('Use player tendencies');
    expect(mastermind).not.toContain('aria-label="Ball handler" disabled');
    expect(mastermind).toContain('aria-label="Primary option"');
    expect(mastermind).toContain('aria-label="Second option"');
    expect(mastermind).toContain('aria-label="Floor general"');
    expect(mastermind).toContain('Choose a player');
    expect(mastermind).toContain('Change primary option');
    expect(mastermind).toContain('Change floor general');
    expect(mastermind).toContain('Gets the strongest boost to scoring opportunities');
    expect(mastermind).toContain('Stagger stars');
    expect(mastermind).toContain(
      'Foul-outs, injuries, exhaustion, and explicit rules still take priority.',
    );
  });

  test('shows named units and offers them to closing rules', () => {
    const withUnits: FullCourtCoachingPlan = {
      ...CUSTOM_PLAN,
      interfaceLevel: 'mastermind',
      units: [
        { name: 'Small Ball', plannedMinutes: 4, playerIds: ['p1', 'p2', 'p3', 'p4', 'p6'] },
        { name: 'Big Five', plannedMinutes: 6, playerIds: ['p1', 'p2', 'p3', 'p4', 'p5'] },
      ],
      rules: [
        {
          ruleId: 'closing-1',
          kind: 'closing-lineup',
          secondsRemainingMax: 360,
          scoreMarginMax: 6,
          lineup: ['p1', 'p2', 'p3', 'p4', 'p6'],
        },
      ],
    };
    expect(renderView({ plan: { ...withUnits, interfaceLevel: 'remix' } })).toContain(
      'aria-label="Named units"',
    );

    const body = renderView({ plan: withUnits });
    expect(body).toContain('aria-label="Named units"');
    expect(body).toContain('Small Ball');
    expect(body).toContain('Add named unit');
    expect(body).toContain('Planned minutes');
    expect(body).toContain('Use as closing five');
    expect(body).toContain('Current closing five');
    expect(body).toContain('Start from named unit');
    expect(body).toContain('value="Small Ball"');
    expect(body).toContain('maxlength="32"');
    expect(body).toContain('Compare two units');
    expect(body).toContain('Player minutes after swapping');
    expect(body).toContain('Swap planned minutes');
  });

  test('renders ordered rules with priority and editable fields in Mastermind', () => {
    const body = renderView({
      plan: {
        ...CUSTOM_PLAN,
        interfaceLevel: 'mastermind',
        rules: [
          {
            ruleId: 'closing-1',
            kind: 'closing-lineup',
            secondsRemainingMax: 360,
            scoreMarginMax: 6,
            lineup: ['p1', 'p2', 'p3', 'p4', 'p6'],
          },
          {
            ruleId: 'foul-1',
            kind: 'foul-trouble',
            playerId: 'p2',
            foulLimit: 4,
            replacementPlayerId: 'p7',
          },
        ],
      },
    });

    expect(body).toContain('Priority 1');
    expect(body).toContain('Priority 2');
    expect(body).toContain('Closing lineup');
    expect(body).toContain('Foul trouble');
    expect(body).toContain('Best available reserve');
    expect(body).toContain('Move up');
    expect(body).toContain('Move down');
  });

  test('renders strategy presets above the tactics controls in the shared form', () => {
    const body = renderView({ plan: FULL_COURT_DEFAULT_COACHING_PLAN });

    expect(body.split('<form').length - 1).toBe(1);
    expect(body).toContain('data-testid="full-court-strategy-presets"');
    expect(body).toContain('Strategy preset');
    for (const preset of FULL_COURT_HISTORICAL_PRESETS) {
      expect(body).toContain(preset.name);
    }
    expect(body).toContain(FULL_COURT_HISTORICAL_PRESETS[0].description);
    expect(body).toContain('Apply');

    const courtIndex = body.indexOf('aria-label="Starting five on the court"');
    const minutesIndex = body.indexOf('aria-label="Minutes"');
    const tacticsIndex = body.indexOf('aria-label="Style"');
    const presetsIndex = body.indexOf('data-testid="full-court-strategy-presets"');
    const saveBarIndex = body.indexOf('save-bar');
    expect(courtIndex).toBeGreaterThan(-1);
    expect(courtIndex).toBeLessThan(minutesIndex);
    expect(tacticsIndex).toBeLessThan(minutesIndex);
    expect(tacticsIndex).toBeLessThan(courtIndex);
    expect(presetsIndex).toBeLessThan(tacticsIndex);
    expect(saveBarIndex).toBeGreaterThan(-1);
    expect(saveBarIndex).toBeLessThan(courtIndex);
  });

  test('renders blueprint save controls when callbacks are provided and respects readOnly and busy', () => {
    const body = renderView({
      plan: CUSTOM_PLAN,
      onListBlueprints: () => Promise.resolve([]),
      onSaveBlueprint: (name, tactics) =>
        Promise.resolve({ schemaVersion: FULL_COURT_BLUEPRINT_SCHEMA_VERSION, name, tactics }),
      onRemoveBlueprint: () => Promise.resolve(),
    });

    expect(body).toContain('id="full-court-blueprint-name"');
    expect(body).toContain('maxlength="48"');
    expect(body).toContain('Save strategy');

    const readOnlyBody = renderView({
      plan: CUSTOM_PLAN,
      readOnly: true,
      onListBlueprints: () => Promise.resolve([]),
      onSaveBlueprint: (name, tactics) =>
        Promise.resolve({ schemaVersion: FULL_COURT_BLUEPRINT_SCHEMA_VERSION, name, tactics }),
      onRemoveBlueprint: () => Promise.resolve(),
    });
    expect(readOnlyBody).not.toContain('data-testid="full-court-strategy-presets"');
    expect(readOnlyBody).not.toContain('Save strategy');

    const busyBody = renderView({
      plan: CUSTOM_PLAN,
      busy: true,
      onSaveBlueprint: (name, tactics) =>
        Promise.resolve({ schemaVersion: FULL_COURT_BLUEPRINT_SCHEMA_VERSION, name, tactics }),
    });
    expect(busyBody).toContain('<fieldset class="m-0 min-w-0 border-0 p-0" disabled');
    expect(busyBody).not.toContain('Include portable scoring roles');

    const withHierarchyBody = renderView({
      plan: {
        ...CUSTOM_PLAN,
        interfaceLevel: 'mastermind',
        hierarchy: { primaryPlayerId: 'p1', floorGeneralPlayerId: 'p2' },
      },
      onListBlueprints: () => Promise.resolve([]),
      onSaveBlueprint: (name, tactics, options) =>
        Promise.resolve({
          schemaVersion: FULL_COURT_BLUEPRINT_SCHEMA_VERSION,
          name,
          tactics,
          ...(options?.hierarchy === undefined ? {} : { hierarchy: options.hierarchy }),
        }),
    });
    expect(withHierarchyBody).toContain('Include portable scoring roles');
    expect(withHierarchyBody).toContain('Primary option: Starter 1 (PG)');
    expect(withHierarchyBody).toContain('Floor general: Starter 2 (SG)');
  });

  test('keeps the coaching screen focused on the team', () => {
    const body = renderView({ plan: { ...CUSTOM_PLAN, interfaceLevel: 'mastermind' } });
    expect(body).not.toContain('Defensive matchups');
    expect(body).not.toContain('Opponent roster');
  });

  test('displays saved passing reads on load without re-selecting the ball handler', () => {
    const body = renderView({
      plan: {
        ...CUSTOM_PLAN,
        hierarchy: {
          passingReads: {
            p1: ['p2', 'p3'],
            p4: ['p5'],
          },
        },
      },
    });
    expect(body).toContain('aria-label="Saved passing reads"');
    expect(body).toContain('Player 1 → Player 2, Player 3');
    expect(body).toContain('Player 4 → Player 5');
    expect(body).toContain('Change ball handler');
    expect(body).toContain('Change top passing target');
    expect(body).toContain('Change second passing target');
  });
});

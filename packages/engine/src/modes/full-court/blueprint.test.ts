import { describe, expect, it } from 'bun:test';
import {
  FULL_COURT_BLUEPRINT_SCHEMA_VERSION,
  FULL_COURT_DEFAULT_TACTICS,
  fullCourtBlueprintSchema,
  playerIdSchema,
  type FullCourtBlueprint,
  type Position,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { buildSimulationPlayer } from '@hoop-rush/test-fixtures';
import {
  buildFullCourtBlueprintHierarchy,
  resolveFullCourtBlueprintHierarchy,
} from './blueprint.ts';

function makePlayer(options: {
  id: string;
  name: string;
  positions: Position[];
  overall?: number;
  usageRate?: number;
  passing?: number;
  ballHandling?: number;
}): SimulationPlayer {
  const base = buildSimulationPlayer({
    playerId: playerIdSchema.parse(options.id),
    displayName: options.name,
    positions: options.positions,
  });
  return {
    ...base,
    overall: options.overall ?? 75,
    ratings: {
      ...base.ratings,
      passing: options.passing ?? base.ratings.passing,
      ballHandling: options.ballHandling ?? base.ratings.ballHandling,
    },
    tendencies: { ...base.tendencies, usageRate: options.usageRate ?? base.tendencies.usageRate },
  };
}

function makeBlueprint(
  name: string,
  hierarchy?: FullCourtBlueprint['hierarchy'],
): FullCourtBlueprint {
  return fullCourtBlueprintSchema.parse({
    schemaVersion: FULL_COURT_BLUEPRINT_SCHEMA_VERSION,
    name,
    tactics: { ...FULL_COURT_DEFAULT_TACTICS, pace: 'fast' },
    ...(hierarchy === undefined ? {} : { hierarchy }),
  });
}

const POSITIONS: Position[][] = [
  ['PG'],
  ['SG'],
  ['SF'],
  ['PF'],
  ['C'],
  ['PG', 'SG'],
  ['SF', 'PF'],
  ['SG'],
  ['PF', 'C'],
  ['PG'],
  ['SF'],
  ['C'],
];

function rosterOfSize(size: number, idPrefix = 'p'): SimulationPlayer[] {
  return Array.from({ length: size }, (_v, index) =>
    makePlayer({
      id: `${idPrefix}${String(index + 1)}`,
      name: `Player ${String(index + 1).padStart(2, '0')}`,
      positions: POSITIONS[index] ?? ['SF'],
      overall: 85 - index,
      usageRate: 28 - index,
      passing: POSITIONS[index]?.includes('PG') ? 84 : 58,
      ballHandling: POSITIONS[index]?.includes('PG') ? 82 : 56,
    }),
  );
}

describe('Full Court blueprint scoring roles', () => {
  it('saves roles as starter/bench slots with positions, never player IDs', () => {
    const roster = rosterOfSize(10);
    const rotation = {
      startingFive: ['p1', 'p2', 'p3', 'p4', 'p5'],
      minuteTargets: {
        p1: 34,
        p2: 32,
        p3: 32,
        p4: 30,
        p5: 30,
        p6: 26,
        p7: 22,
        p8: 18,
        p9: 10,
        p10: 6,
      },
    };
    const hierarchy = buildFullCourtBlueprintHierarchy({
      hierarchy: { primaryPlayerId: 'p3', secondaryPlayerId: 'p7', floorGeneralPlayerId: 'p1' },
      roster,
      rotation,
    });
    expect(hierarchy).toEqual({
      primary: { kind: 'starter-slot', slot: 2, preferredPositions: ['SF'] },
      secondary: { kind: 'bench-slot', benchIndex: 1, preferredPositions: ['PF', 'SF'] },
      floorGeneral: { kind: 'starter-slot', slot: 0, preferredPositions: ['PG'] },
    });
  });

  it('round-trips a scoring option who also runs the offense', () => {
    const roster = rosterOfSize(10);
    const assigned = { primaryPlayerId: 'p1', floorGeneralPlayerId: 'p1' };
    const hierarchy = buildFullCourtBlueprintHierarchy({ hierarchy: assigned, roster });
    expect(
      resolveFullCourtBlueprintHierarchy({
        blueprint: makeBlueprint('Playmaker', hierarchy),
        roster,
      }).hierarchy,
    ).toEqual(assigned);
  });

  it('works when no custom rotation is saved', () => {
    const roster = rosterOfSize(8);
    const portable = buildFullCourtBlueprintHierarchy({
      hierarchy: { primaryPlayerId: 'p3', floorGeneralPlayerId: 'p1' },
      roster,
    });
    const preview = resolveFullCourtBlueprintHierarchy({
      blueprint: makeBlueprint('Motion', portable),
      roster: rosterOfSize(8, 'run2-p'),
    });
    expect(preview.rotationSource).toBe('automatic');
    expect(preview.hasMissingOrVacant).toBe(false);
    expect(preview.hierarchy?.primaryPlayerId).not.toBe(preview.hierarchy?.floorGeneralPlayerId);
  });

  it('falls back when a saved bench slot is missing, and leaves the role vacant when nobody fits', () => {
    const blueprint = makeBlueprint('Deep Bench Wing', {
      primary: { kind: 'starter-slot', slot: 2, preferredPositions: ['SF'] },
      secondary: { kind: 'bench-slot', benchIndex: 4, preferredPositions: ['SG'] },
      floorGeneral: { kind: 'starter-slot', slot: 0, preferredPositions: ['PG'] },
    });
    expect(
      resolveFullCourtBlueprintHierarchy({ blueprint, roster: rosterOfSize(12) }).bindings.every(
        (binding) => binding.status === 'matched',
      ),
    ).toBe(true);

    const six = resolveFullCourtBlueprintHierarchy({ blueprint, roster: rosterOfSize(6) });
    expect(six.bindings[1]?.status).toBe('fallback');
    expect(six.bindings[1]?.playerId).toBe('p6');

    const centerBench = [
      ...rosterOfSize(5),
      makePlayer({
        id: 'p6',
        name: 'Pure Center',
        positions: ['C'],
        usageRate: 14,
        passing: 30,
        ballHandling: 25,
      }),
    ];
    const vacant = resolveFullCourtBlueprintHierarchy({
      blueprint: makeBlueprint('Guard Bench', {
        primary: { kind: 'starter-slot', slot: 1, preferredPositions: ['SG'] },
        secondary: { kind: 'bench-slot', benchIndex: 2, preferredPositions: ['PG'] },
        floorGeneral: { kind: 'starter-slot', slot: 0, preferredPositions: ['PG'] },
      }),
      roster: centerBench,
      rotation: {
        startingFive: ['p1', 'p2', 'p3', 'p4', 'p5'],
        minuteTargets: { p1: 42, p2: 42, p3: 42, p4: 42, p5: 42, p6: 30 },
      },
    });
    expect(vacant.bindings[1]?.status).toBe('vacant');
    expect(vacant.bindings[1]?.playerId).toBeNull();
    expect(vacant.hierarchy).toEqual({ primaryPlayerId: 'p2', floorGeneralPlayerId: 'p1' });
  });

  it("never lets a fallback steal another role's exact slot", () => {
    const preview = resolveFullCourtBlueprintHierarchy({
      blueprint: makeBlueprint('Protect Slots', {
        primary: { kind: 'bench-slot', benchIndex: 3, preferredPositions: ['PG'] },
        floorGeneral: { kind: 'starter-slot', slot: 0, preferredPositions: ['PG'] },
      }),
      roster: rosterOfSize(6),
    });
    expect(preview.bindings[1]).toMatchObject({ status: 'matched', playerId: 'p1' });
    expect(preview.bindings[0]).toMatchObject({ status: 'fallback', playerId: 'p6' });
  });

  it('picks distinct players deterministically for role-fit refs, regardless of roster order', () => {
    const blueprint = makeBlueprint('Role Fit', {
      primary: { kind: 'role-fit', preferredPositions: ['PG'] },
      floorGeneral: { kind: 'role-fit', preferredPositions: ['PG'] },
    });
    const roster = rosterOfSize(8);
    const first = resolveFullCourtBlueprintHierarchy({ blueprint, roster });
    const second = resolveFullCourtBlueprintHierarchy({ blueprint, roster: [...roster].reverse() });
    expect(second.hierarchy).toEqual(first.hierarchy);
    expect(first.hierarchy?.primaryPlayerId).not.toBe(first.hierarchy?.floorGeneralPlayerId);
    expect(first.hasAmbiguous).toBe(false);
  });

  it('still resolves older saves whose refs carry an archetype', () => {
    const blueprint = makeBlueprint('Legacy', {
      primary: {
        kind: 'starter-slot',
        slot: 2,
        preferredPositions: ['SF'],
        archetype: 'postAnchor',
      },
    });
    expect(
      resolveFullCourtBlueprintHierarchy({ blueprint, roster: rosterOfSize(8) }).hierarchy,
    ).toEqual({
      primaryPlayerId: 'p3',
    });
  });

  it('returns an empty preview for tactics-only blueprints', () => {
    const preview = resolveFullCourtBlueprintHierarchy({
      blueprint: makeBlueprint('Tactics Only'),
      roster: rosterOfSize(6),
    });
    expect(preview).toMatchObject({ hasHierarchy: false, bindings: [], hasMissingOrVacant: false });
    expect(preview.hierarchy).toBeUndefined();
  });
});

import {
  FULL_COURT_BLUEPRINT_ROLE_KEYS,
  fullCourtBlueprintHierarchySchema,
  type FullCourtBlueprint,
  type FullCourtBlueprintHierarchy,
  type FullCourtBlueprintRoleKey,
  type FullCourtBlueprintRoleRef,
  type FullCourtOffensiveHierarchy,
  type Position,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { classifyArchetype } from '../../domain/archetypes.ts';
import { compareStrings } from '../../domain/math.ts';
import { playableSlotGroups } from '../../domain/positions.ts';
import { defaultFullCourtCoachingRotation, fullCourtIsRosterFive } from './coaching.ts';

const SLOT_LABELS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
const FLOOR_GENERAL_MIN_PLAYMAKING = 48;

export interface FullCourtBlueprintRotationRef {
  readonly startingFive?: readonly string[];
  readonly minuteTargets?: Readonly<Record<string, number>>;
}

export type FullCourtBlueprintRoleBindingStatus = 'matched' | 'fallback' | 'ambiguous' | 'vacant';

export interface FullCourtBlueprintRoleBinding {
  readonly role: FullCourtBlueprintRoleKey;
  readonly ref: FullCourtBlueprintRoleRef;
  readonly status: FullCourtBlueprintRoleBindingStatus;
  readonly playerId: string | null;
  readonly player: SimulationPlayer | null;
  readonly targetLabel: string;
  readonly reason: string | null;
  readonly tiedCandidates: readonly SimulationPlayer[];
}

export interface FullCourtBlueprintBindingPreview {
  readonly blueprintName: string;
  readonly hasHierarchy: boolean;
  readonly rotationSource: 'custom' | 'automatic';
  readonly bindings: readonly FullCourtBlueprintRoleBinding[];
  readonly hierarchy: FullCourtOffensiveHierarchy | undefined;
  readonly hasMissingOrVacant: boolean;
  readonly hasAmbiguous: boolean;
  readonly hasFallback: boolean;
}

interface ResolvedSlots {
  readonly rotationSource: 'custom' | 'automatic';
  readonly starters: readonly SimulationPlayer[];
  readonly bench: readonly SimulationPlayer[];
  readonly starterSlotById: ReadonlyMap<string, number>;
  readonly benchIndexById: ReadonlyMap<string, number>;
  readonly minutesById: ReadonlyMap<string, number>;
}

function assertUniqueRoster(roster: readonly SimulationPlayer[]): Map<string, SimulationPlayer> {
  const byId = new Map<string, SimulationPlayer>();
  for (const player of roster) {
    if (byId.has(player.playerId)) {
      throw new Error(`Full Court roster repeats player ${player.playerId}.`);
    }
    byId.set(player.playerId, player);
  }
  return byId;
}

/** Starters in slot order, then bench by minute target (staff rotation when no custom one is given). */
function resolveRotationSlots(
  roster: readonly SimulationPlayer[],
  rotation: FullCourtBlueprintRotationRef | undefined,
): ResolvedSlots {
  const byId = assertUniqueRoster(roster);
  const custom =
    rotation?.startingFive !== undefined &&
    rotation.minuteTargets !== undefined &&
    fullCourtIsRosterFive(rotation.startingFive, new Set(byId.keys()))
      ? rotation
      : undefined;
  const fallback = defaultFullCourtCoachingRotation({
    teamId: 'blueprint',
    displayName: 'Blueprint',
    roster,
  });
  const active = {
    startingFive: custom?.startingFive ?? fallback.startingFive,
    minuteTargets: custom?.minuteTargets ?? fallback.minuteTargets,
  };
  const starters = active.startingFive.map((id) => {
    const player = byId.get(id);
    if (player === undefined) throw new Error('The rotation includes a player outside the roster.');
    return player;
  });
  const starterSet = new Set(active.startingFive);
  const minutesById = new Map<string, number>(
    roster.map((player) => [player.playerId, active.minuteTargets[player.playerId] ?? 0]),
  );
  const bench = roster
    .filter((player) => !starterSet.has(player.playerId))
    .sort(
      (left, right) =>
        (minutesById.get(right.playerId) ?? 0) - (minutesById.get(left.playerId) ?? 0) ||
        compareStrings(left.displayName, right.displayName) ||
        compareStrings(left.playerId, right.playerId),
    );
  return {
    rotationSource: custom === undefined ? 'automatic' : 'custom',
    starters,
    bench,
    starterSlotById: new Map(starters.map((player, index) => [player.playerId, index])),
    benchIndexById: new Map(bench.map((player, index) => [player.playerId, index])),
    minutesById,
  };
}

function formatRoleRefLabel(ref: FullCourtBlueprintRoleRef): string {
  if (ref.kind === 'starter-slot') {
    const pos = SLOT_LABELS[ref.slot] ?? '';
    return `Starter ${String(ref.slot + 1)}${pos === '' ? '' : ` (${pos})`}`;
  }
  if (ref.kind === 'bench-slot') return `Bench ${String(ref.benchIndex + 1)}`;
  return ref.preferredPositions === undefined
    ? 'Best fit'
    : `Best fit (${[...ref.preferredPositions].join('/')})`;
}

function playmakingOf(player: SimulationPlayer): number {
  const r = player.ratings;
  return r.passing * 0.42 + r.ballHandling * 0.36 + r.offensiveIq * 0.22;
}

/** Position fit: 2 = exact position, 1 = same playable group, 0 = no fit. */
function positionFit(player: SimulationPlayer, preferred: readonly Position[]): number {
  if (player.positions.some((pos) => preferred.includes(pos))) return 2;
  const groups = playableSlotGroups(preferred);
  return playableSlotGroups(player.positions).some((group) => groups.includes(group)) ? 1 : 0;
}

function isCompatible(
  player: SimulationPlayer,
  role: FullCourtBlueprintRoleKey,
  ref: FullCourtBlueprintRoleRef,
): boolean {
  if (role === 'floorGeneral' && playmakingOf(player) < FLOOR_GENERAL_MIN_PLAYMAKING) return false;
  if (ref.preferredPositions === undefined) return true;
  return positionFit(player, ref.preferredPositions) > 0;
}

function roleScore(
  player: SimulationPlayer,
  role: FullCourtBlueprintRoleKey,
  ref: FullCourtBlueprintRoleRef,
): number {
  const r = player.ratings;
  const overall = player.overall ?? player.ratingProfile?.canonicalOverall ?? 0;
  let score: number;
  if (role === 'floorGeneral') {
    score =
      playmakingOf(player) * 0.8 + Math.min(100, (player.tendencies.passRate / 45) * 100) * 0.2;
  } else {
    const scoring = Math.max(r.insideScoring, r.closeShot, r.midrange, r.threePoint);
    const usage = Math.min(
      100,
      (player.tendencies.usageRate / (role === 'primary' ? 35 : 30)) * 100,
    );
    score = usage * 0.4 + scoring * 0.35 + overall * 0.25;
  }
  if (ref.preferredPositions !== undefined) {
    score += positionFit(player, ref.preferredPositions) === 2 ? 12 : 5;
  }
  if (ref.archetype !== undefined && classifyArchetype(player) === ref.archetype) score += 8;
  return score;
}

/** Best unused compatible player for a role, or undefined when nobody fits. */
function bestFit(
  roster: readonly SimulationPlayer[],
  used: ReadonlySet<string>,
  role: FullCourtBlueprintRoleKey,
  ref: FullCourtBlueprintRoleRef,
  slots: ResolvedSlots,
): SimulationPlayer | undefined {
  const preferStarterTier = ref.kind === 'starter-slot';
  const preferBenchTier = ref.kind === 'bench-slot';
  const compatible = roster.filter(
    (player) => !used.has(player.playerId) && isCompatible(player, role, ref),
  );
  // A saved starter/bench slot falls back within its own tier when it can.
  const sameTier = compatible.filter((player) =>
    preferBenchTier
      ? !slots.starterSlotById.has(player.playerId)
      : slots.starterSlotById.has(player.playerId),
  );
  const pool =
    (preferStarterTier || preferBenchTier) && sameTier.length > 0 ? sameTier : compatible;
  return pool.sort((left, right) => {
    const scoreDiff = roleScore(right, role, ref) - roleScore(left, role, ref);
    if (scoreDiff !== 0) return scoreDiff;
    const leftStarter = slots.starterSlotById.has(left.playerId);
    const rightStarter = slots.starterSlotById.has(right.playerId);
    if (leftStarter !== rightStarter) {
      if (preferBenchTier) return leftStarter ? 1 : -1;
      if (preferStarterTier) return leftStarter ? -1 : 1;
    }
    const minutesDiff =
      (slots.minutesById.get(right.playerId) ?? 0) - (slots.minutesById.get(left.playerId) ?? 0);
    if (minutesDiff !== 0) return minutesDiff;
    return (
      compareStrings(left.displayName, right.displayName) ||
      compareStrings(left.playerId, right.playerId)
    );
  })[0];
}

/**
 * Copies the current scoring roles into a portable blueprint hierarchy:
 * each role becomes its starter/bench slot plus that player's positions.
 * Old saved refs may also carry an archetype, which resolution still honors.
 */
export function buildFullCourtBlueprintHierarchy(options: {
  readonly hierarchy: FullCourtOffensiveHierarchy | undefined;
  readonly roster: readonly SimulationPlayer[];
  readonly rotation?: FullCourtBlueprintRotationRef;
}): FullCourtBlueprintHierarchy | undefined {
  const { hierarchy, roster, rotation } = options;
  if (hierarchy === undefined) return undefined;
  assertUniqueRoster(roster);
  const slots = resolveRotationSlots(roster, rotation);
  const entries: Array<readonly [FullCourtBlueprintRoleKey, string | undefined]> = [
    ['primary', hierarchy.primaryPlayerId],
    ['secondary', hierarchy.secondaryPlayerId],
    ['floorGeneral', hierarchy.floorGeneralPlayerId],
  ];
  const built: Partial<Record<FullCourtBlueprintRoleKey, FullCourtBlueprintRoleRef>> = {};
  for (const [role, playerId] of entries) {
    if (playerId === undefined) continue;
    const player = roster.find((candidate) => candidate.playerId === playerId);
    if (player === undefined) {
      throw new Error('The saved scoring hierarchy includes a player outside your roster.');
    }
    const preferredPositions = [...player.positions].sort();
    const starterSlot = slots.starterSlotById.get(playerId);
    if (starterSlot !== undefined) {
      built[role] = { kind: 'starter-slot', slot: starterSlot, preferredPositions };
      continue;
    }
    const benchIndex = slots.benchIndexById.get(playerId);
    if (benchIndex === undefined) {
      throw new Error('The saved scoring hierarchy includes a player outside the rotation.');
    }
    built[role] = { kind: 'bench-slot', benchIndex, preferredPositions };
  }
  return Object.keys(built).length === 0
    ? undefined
    : fullCourtBlueprintHierarchySchema.parse(built);
}

/**
 * Matches a blueprint's saved roles onto a roster: the saved slot first,
 * then the best-fitting unused player, otherwise the role stays vacant.
 * The floor general may share a player with a scoring role, as before.
 */
export function resolveFullCourtBlueprintHierarchy(options: {
  readonly blueprint: FullCourtBlueprint;
  readonly roster: readonly SimulationPlayer[];
  readonly rotation?: FullCourtBlueprintRotationRef;
}): FullCourtBlueprintBindingPreview {
  const { blueprint, roster, rotation } = options;
  const slots = resolveRotationSlots(roster, rotation);
  const assigned = FULL_COURT_BLUEPRINT_ROLE_KEYS.flatMap((role) => {
    const ref = blueprint.hierarchy?.[role];
    return ref === undefined ? [] : [{ role, ref }];
  });
  if (assigned.length === 0) {
    return {
      blueprintName: blueprint.name,
      hasHierarchy: false,
      rotationSource: slots.rotationSource,
      bindings: [],
      hierarchy: undefined,
      hasMissingOrVacant: false,
      hasAmbiguous: false,
      hasFallback: false,
    };
  }

  const used = new Set<string>();
  const resolved = new Map<FullCourtBlueprintRoleKey, FullCourtBlueprintRoleBinding>();
  const slotPlayerOf = (ref: FullCourtBlueprintRoleRef): SimulationPlayer | undefined =>
    ref.kind === 'starter-slot'
      ? slots.starters[ref.slot]
      : ref.kind === 'bench-slot'
        ? slots.bench[ref.benchIndex]
        : undefined;

  // Pass 1: exact saved slots, so a fallback never steals another role's slot.
  for (const { role, ref } of assigned) {
    const target = slotPlayerOf(ref);
    if (target === undefined || !isCompatible(target, role, ref)) continue;
    if (used.has(target.playerId) && role !== 'floorGeneral') continue;
    used.add(target.playerId);
    resolved.set(role, {
      role,
      ref,
      status: 'matched',
      playerId: target.playerId,
      player: target,
      targetLabel: formatRoleRefLabel(ref),
      reason: null,
      tiedCandidates: [],
    });
  }

  // Pass 2: best-fitting unused player for roles whose slot did not fit.
  for (const { role, ref } of assigned) {
    if (resolved.has(role)) continue;
    const targetLabel = formatRoleRefLabel(ref);
    const slotTarget = slotPlayerOf(ref);
    const winner =
      role === 'floorGeneral' &&
      slotTarget !== undefined &&
      used.has(slotTarget.playerId) &&
      isCompatible(slotTarget, role, ref)
        ? slotTarget
        : bestFit(roster, used, role, ref, slots);
    if (winner === undefined) {
      resolved.set(role, {
        role,
        ref,
        status: 'vacant',
        playerId: null,
        player: null,
        targetLabel,
        reason: `No player fits this role on this roster.`,
        tiedCandidates: [],
      });
      continue;
    }
    used.add(winner.playerId);
    const isDirectRoleFit = ref.kind === 'role-fit';
    resolved.set(role, {
      role,
      ref,
      status: isDirectRoleFit ? 'matched' : 'fallback',
      playerId: winner.playerId,
      player: winner,
      targetLabel,
      reason: isDirectRoleFit ? null : `Saved slot unavailable; using ${winner.displayName}.`,
      tiedCandidates: [],
    });
  }

  const bindings = assigned.flatMap(({ role }) => {
    const binding = resolved.get(role);
    return binding === undefined ? [] : [binding];
  });
  const idOf = (role: FullCourtBlueprintRoleKey) => resolved.get(role)?.playerId ?? undefined;
  const primaryPlayerId = idOf('primary');
  const secondaryPlayerId = idOf('secondary');
  const floorGeneralPlayerId = idOf('floorGeneral');
  const hierarchy: FullCourtOffensiveHierarchy | undefined =
    primaryPlayerId === undefined &&
    secondaryPlayerId === undefined &&
    floorGeneralPlayerId === undefined
      ? undefined
      : {
          ...(primaryPlayerId === undefined ? {} : { primaryPlayerId }),
          ...(secondaryPlayerId === undefined ? {} : { secondaryPlayerId }),
          ...(floorGeneralPlayerId === undefined ? {} : { floorGeneralPlayerId }),
        };
  return {
    blueprintName: blueprint.name,
    hasHierarchy: true,
    rotationSource: slots.rotationSource,
    bindings,
    hierarchy,
    hasMissingOrVacant: bindings.some((binding) => binding.status === 'vacant'),
    hasAmbiguous: false,
    hasFallback: bindings.some((binding) => binding.status === 'fallback'),
  };
}

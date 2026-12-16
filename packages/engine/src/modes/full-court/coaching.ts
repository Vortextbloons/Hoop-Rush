import type {
  FullCourtCoachingPlan,
  FullCourtCoachingRule,
  FullCourtDefensiveMatchups,
  FullCourtFoulTroubleRule,
  FullCourtOffensiveHierarchy,
  FullCourtTactics,
  SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { FULL_COURT_MIN_ROTATION_PLAYERS } from '@hoop-rush/data-contracts';
import type { FullCourtTeamGameInput } from './game.ts';
import {
  FULL_COURT_REGULATION_TEAM_SECONDS,
  resolveRotationPlan,
  type FullCourtRotationPlanInput,
} from './rotation.ts';

type CoachingRotation = NonNullable<FullCourtCoachingPlan['rotation']>;

export function defaultFullCourtCoachingRotation(
  team: FullCourtTeamGameInput,
  rotation: FullCourtRotationPlanInput = {},
): CoachingRotation {
  const { startingSlots, targetSeconds } = resolveRotationPlan(
    team.roster,
    rotation,
    team.availability,
  );
  const minutes = targetSeconds.map((seconds) => Math.floor(seconds / 60));
  const extraMinutes =
    FULL_COURT_REGULATION_TEAM_SECONDS / 60 - minutes.reduce((total, value) => total + value, 0);
  const byRemainder = targetSeconds
    .map((seconds, index) => ({ index, remainder: seconds % 60 }))
    .sort((left, right) => right.remainder - left.remainder || left.index - right.index);
  for (const { index } of byRemainder.slice(0, extraMinutes)) {
    minutes[index] = (minutes[index] ?? 0) + 1;
  }
  return {
    startingFive: startingSlots.map((index) => {
      const player = team.roster[index];
      if (player === undefined) throw new Error('The automatic lineup includes a missing player.');
      return player.playerId;
    }),
    minuteTargets: Object.fromEntries(
      team.roster.map((player, index) => [player.playerId, minutes[index] ?? 0]),
    ),
  };
}

/** True when every named player is on the roster. */
export function fullCourtPlayerIdsOnRoster(
  playerIds: readonly string[],
  rosterIds: ReadonlySet<string>,
): boolean {
  return playerIds.every((playerId) => rosterIds.has(playerId));
}

/** True for exactly five distinct players, all from the roster. */
export function fullCourtIsRosterFive(
  playerIds: readonly string[],
  rosterIds: ReadonlySet<string>,
): boolean {
  return (
    playerIds.length === FULL_COURT_MIN_ROTATION_PLAYERS &&
    new Set(playerIds).size === playerIds.length &&
    fullCourtPlayerIdsOnRoster(playerIds, rosterIds)
  );
}

/** Total planned minutes across named units, which share one second-quarter budget. */
export function fullCourtNamedUnitPlannedMinutes(
  units: readonly { readonly plannedMinutes?: number }[],
): number {
  return units.reduce((total, unit) => total + (unit.plannedMinutes ?? 0), 0);
}

/** True when the primary scoring option is also named as the secondary. */
export function fullCourtScoringOptionsConflict(hierarchy: {
  readonly primaryPlayerId?: string | null;
  readonly secondaryPlayerId?: string | null;
}): boolean {
  return (
    hierarchy.primaryPlayerId != null && hierarchy.primaryPlayerId === hierarchy.secondaryPlayerId
  );
}

/** True when no two coaching rules share an id. */
export function fullCourtCoachingRuleIdsUnique(
  rules: readonly { readonly ruleId: string }[],
): boolean {
  return new Set(rules.map((rule) => rule.ruleId)).size === rules.length;
}

/** True when a foul-trouble replacement is absent, or a different roster player. */
export function fullCourtFoulTroubleReplacementValid(
  rule: Pick<FullCourtFoulTroubleRule, 'playerId' | 'replacementPlayerId'>,
  rosterIds: ReadonlySet<string>,
): boolean {
  return (
    rule.replacementPlayerId === undefined ||
    (rosterIds.has(rule.replacementPlayerId) && rule.replacementPlayerId !== rule.playerId)
  );
}

export function assertFullCourtCoachingRoster(
  plan: FullCourtCoachingPlan,
  roster: readonly SimulationPlayer[],
): void {
  const ids = new Set<string>(roster.map((player) => player.playerId));
  if (plan.rotation !== undefined) {
    if (!fullCourtPlayerIdsOnRoster(Object.keys(plan.rotation.minuteTargets), ids)) {
      throw new Error('The saved rotation includes a player outside your roster.');
    }
  }
  for (const unit of plan.units ?? []) {
    if (!fullCourtPlayerIdsOnRoster(unit.playerIds, ids)) {
      throw new Error('The saved named unit includes a player outside your roster.');
    }
  }
  for (const rule of plan.rules ?? []) {
    const ruleIds = rule.kind === 'closing-lineup' ? rule.lineup : [rule.playerId];
    if (rule.kind === 'foul-trouble' && rule.replacementPlayerId !== undefined) {
      ruleIds.push(rule.replacementPlayerId);
    }
    if (!fullCourtPlayerIdsOnRoster(ruleIds, ids)) {
      throw new Error('The saved coaching rule includes a player outside your roster.');
    }
  }
  assertHierarchyRoster(plan.hierarchy, ids);
}

function hierarchyPlayerIds(hierarchy: FullCourtOffensiveHierarchy): string[] {
  return [
    hierarchy.primaryPlayerId,
    hierarchy.secondaryPlayerId,
    hierarchy.floorGeneralPlayerId,
    ...Object.entries(hierarchy.passingReads ?? {}).flatMap(([handler, targets]) => [
      handler,
      ...targets,
    ]),
    ...(hierarchy.unitRoles ?? []).flatMap((unit) => unit.playerIds),
  ].filter((playerId): playerId is string => playerId !== undefined);
}

function assertHierarchyRoster(
  hierarchy: FullCourtOffensiveHierarchy | undefined,
  rosterIds: ReadonlySet<string>,
): void {
  if (hierarchy === undefined) return;
  if (!fullCourtPlayerIdsOnRoster(hierarchyPlayerIds(hierarchy), rosterIds)) {
    throw new Error('The saved scoring hierarchy includes a player outside your roster.');
  }
}

export function withFullCourtCoaching(
  team: FullCourtTeamGameInput,
  options: {
    readonly rotation?: FullCourtRotationPlanInput;
    readonly tactics?: FullCourtTactics;
    readonly rules?: readonly FullCourtCoachingRule[];
    readonly hierarchy?: FullCourtOffensiveHierarchy;
    readonly defensiveMatchups?: FullCourtDefensiveMatchups;
  },
): FullCourtTeamGameInput {
  const { rotation, tactics, rules, hierarchy, defensiveMatchups } = options;
  const activeRules = rules !== undefined && rules.length > 0 ? rules : undefined;
  const activeMatchups =
    defensiveMatchups !== undefined && defensiveMatchups.assignments.length > 0
      ? defensiveMatchups
      : undefined;
  if (
    rotation === undefined &&
    tactics === undefined &&
    activeRules === undefined &&
    hierarchy === undefined &&
    activeMatchups === undefined
  ) {
    return team;
  }
  if (hierarchy !== undefined) {
    assertHierarchyRoster(hierarchy, new Set(team.roster.map((player) => player.playerId)));
  }
  let rotationInput: FullCourtRotationPlanInput | undefined = rotation;
  if (activeRules !== undefined) {
    // Rules live beside the saved rotation in the coaching plan, but the engine
    // plan takes them with the rotation input, so keep any team rotation intact.
    const base = rotation ?? team.rotation;
    rotationInput = {
      ...(base ?? {}),
      rules: [...(base?.rules ?? []), ...activeRules],
    };
  }
  return {
    ...team,
    ...(rotationInput === undefined ? {} : { rotation: rotationInput }),
    ...(tactics === undefined ? {} : { tactics }),
    ...(hierarchy === undefined ? {} : { hierarchy }),
    ...(activeMatchups === undefined ? {} : { defensiveMatchups: activeMatchups }),
  };
}

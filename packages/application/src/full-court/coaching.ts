import {
  FULL_COURT_BLUEPRINT_SCHEMA_VERSION,
  fullCourtCoachingPlanSchema,
  normalizeFullCourtBlueprint,
  type FullCourtBlueprint,
  type FullCourtBlueprintHierarchy,
  type FullCourtCoachingPlan,
  type FullCourtTactics,
  type Id,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  assertFullCourtCoachingRoster,
  resolveFullCourtBlueprintHierarchy,
  type FullCourtBlueprintBindingPreview,
  type FullCourtBlueprintRotationRef,
  type FullCourtRotationPlanInput,
  type FullCourtSeasonLock,
} from '@hoop-rush/engine';

export interface SaveFullCourtBlueprintOptions {
  readonly hierarchy?: FullCourtBlueprintHierarchy;
}

export async function saveFullCourtBlueprint(
  name: string,
  tactics: FullCourtTactics,
  repository: { create(blueprint: FullCourtBlueprint): Promise<void> },
  options?: SaveFullCourtBlueprintOptions,
): Promise<FullCourtBlueprint> {
  const blueprint = normalizeFullCourtBlueprint({
    schemaVersion: FULL_COURT_BLUEPRINT_SCHEMA_VERSION,
    name,
    tactics,
    ...(options?.hierarchy === undefined ? {} : { hierarchy: options.hierarchy }),
  });
  await repository.create(blueprint);
  return blueprint;
}

export interface ApplyFullCourtBlueprintResult {
  readonly plan: FullCourtCoachingPlan;
  readonly preview: FullCourtBlueprintBindingPreview;
}

/**
 * Named units are saved beside the optional custom rotation but the engine
 * consumes them as part of its rotation input.
 */
export function fullCourtRotationInputForPlan(
  plan: FullCourtCoachingPlan,
): FullCourtRotationPlanInput | undefined {
  const units = plan.units;
  const staggerStars = plan.staggerStars === true ? { staggerStars: true } : {};
  if (units === undefined || units.length === 0) {
    if (plan.rotation === undefined && plan.staggerStars !== true) return undefined;
    return { ...(plan.rotation ?? {}), ...staggerStars };
  }
  return {
    ...(plan.rotation ?? {}),
    ...staggerStars,
    units: units.map((unit) => ({ ...unit, playerIds: [...unit.playerIds] })),
  };
}

/**
 * Applies a saved blueprint to a coaching plan: new tactics plus, when the
 * blueprint saved scoring roles, the matched roles for this roster.
 * The plan's rotation (starters, closers, minute targets) and stagger
 * setting stay as they are. Retired plan extras (named units, conditional
 * rules, editor level, per-unit roles) are not carried into the result.
 */
export function applyFullCourtBlueprintToPlan(options: {
  readonly blueprint: FullCourtBlueprint;
  readonly plan: FullCourtCoachingPlan;
  readonly roster: readonly SimulationPlayer[];
  readonly defaultRotation?: FullCourtBlueprintRotationRef;
}): ApplyFullCourtBlueprintResult {
  const { blueprint, plan, roster, defaultRotation } = options;
  const normalized = normalizeFullCourtBlueprint(blueprint);
  const preview = resolveFullCourtBlueprintHierarchy({
    blueprint: normalized,
    roster,
    rotation: plan.rotation ?? defaultRotation,
  });
  const passingReads = plan.hierarchy?.passingReads;
  const roleIds = normalized.hierarchy === undefined ? plan.hierarchy : preview.hierarchy;
  const nextHierarchy =
    roleIds === undefined
      ? undefined
      : {
          ...(roleIds.primaryPlayerId === undefined
            ? {}
            : { primaryPlayerId: roleIds.primaryPlayerId }),
          ...(roleIds.secondaryPlayerId === undefined
            ? {}
            : { secondaryPlayerId: roleIds.secondaryPlayerId }),
          ...(roleIds.floorGeneralPlayerId === undefined
            ? {}
            : { floorGeneralPlayerId: roleIds.floorGeneralPlayerId }),
          ...(passingReads === undefined ? {} : { passingReads }),
        };
  const nextPlan = fullCourtCoachingPlanSchema.parse({
    schemaVersion: plan.schemaVersion,
    tactics: { ...normalized.tactics },
    ...(plan.rotation === undefined ? {} : { rotation: plan.rotation }),
    ...(plan.staggerStars === undefined ? {} : { staggerStars: plan.staggerStars }),
    ...(nextHierarchy === undefined || Object.keys(nextHierarchy).length === 0
      ? {}
      : { hierarchy: nextHierarchy }),
  });
  assertFullCourtCoachingRoster(nextPlan, roster);
  return { plan: nextPlan, preview };
}

interface SetFullCourtCoachingCommand {
  readonly command: 'set-full-court-coaching';
  readonly runId: Id;
  readonly plan: FullCourtCoachingPlan;
}

export async function saveFullCourtCoaching(
  command: SetFullCourtCoachingCommand,
  lock: FullCourtSeasonLock,
  repository: { save(runId: Id, plan: FullCourtCoachingPlan): Promise<void> },
): Promise<FullCourtCoachingPlan> {
  if (command.runId !== lock.season.runId) {
    throw new Error('The coaching plan belongs to a different Full Court run.');
  }
  const userTeam = lock.season.teams.find((team) => team.teamId === lock.season.userTeamId);
  if (userTeam === undefined) throw new Error('The Full Court roster is unavailable.');
  const plan = fullCourtCoachingPlanSchema.parse(command.plan);
  assertFullCourtCoachingRoster(plan, userTeam.roster);
  await repository.save(command.runId, plan);
  return plan;
}

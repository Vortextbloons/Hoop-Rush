import {
  fullCourtCoachingPlanSchema,
  type FullCourtCoachingPlan,
  type Id,
} from '@hoop-rush/data-contracts';
import {
  assertFullCourtCoachingRoster,
  type FullCourtRotationPlanInput,
  type FullCourtSeasonLock,
} from '@hoop-rush/engine';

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

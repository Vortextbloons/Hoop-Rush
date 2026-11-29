import type {
  Position,
  Seed,
  SimulationPlayer,
  SimulationRatings,
} from '@hoop-rush/data-contracts';
import { clamp, compareStrings } from '../../domain/math.ts';
import { createRng } from '../../sim/rng.ts';
import type { HoopLegacyDraftTeam } from './draft.ts';
import type { HoopLegacyProspect } from './prospect.ts';

export const HOOP_LEGACY_PRE_DRAFT_RULES_VERSION = 'hoop-legacy-pre-draft-v1';

export const HOOP_LEGACY_WORKOUT_FOCI = [
  'shooting',
  'finishing',
  'playmaking',
  'perimeter-defense',
  'interior-defense',
  'athleticism',
] as const;
export type HoopLegacyWorkoutFocus = (typeof HOOP_LEGACY_WORKOUT_FOCI)[number];

export const HOOP_LEGACY_INTERVIEW_ROLES = [
  'primary-creator',
  'scoring-wing',
  'three-and-d',
  'defensive-anchor',
  'stretch-big',
  'connector',
] as const;
export type HoopLegacyInterviewRole = (typeof HOOP_LEGACY_INTERVIEW_ROLES)[number];

export interface HoopLegacyPreDraftRatingEvidence {
  readonly field: keyof SimulationRatings;
  readonly value: number;
}

export interface HoopLegacyPreDraftTeamRead {
  readonly franchiseId: string;
  /** Need at the emphasized role, from 0 (little need) to 40 (clear opening). */
  readonly roleNeed: number;
  /** Prospect's fit for the emphasized role, from effective ratings and position. */
  readonly roleFit: number;
  /** Small perception adjustment to this team's board score, bounded to -2..2. */
  readonly draftAdjustment: number;
}

/**
 * Complete one-time assessment receipt. Persist this value to reload the
 * choices and the exact seeded readings without rerunning the assessment.
 * It contains no potential estimate or ability change.
 */
export interface HoopLegacyPreDraftReport {
  readonly rulesVersion: typeof HOOP_LEGACY_PRE_DRAFT_RULES_VERSION;
  readonly assessmentSeed: Seed;
  readonly prospectSeed: Seed;
  readonly prospectId: HoopLegacyProspect['prospectId'];
  readonly choices: {
    readonly workoutFocus: HoopLegacyWorkoutFocus;
    readonly interviewRole: HoopLegacyInterviewRole;
  };
  readonly workout: {
    readonly evidence: readonly HoopLegacyPreDraftRatingEvidence[];
    /** Seeded combine read of the chosen skill group, 0–100. */
    readonly score: number;
  };
  readonly interview: {
    readonly role: HoopLegacyInterviewRole;
    /** Effective-rating and position fit for the role the prospect described. */
    readonly roleFit: number;
    readonly evidence: readonly HoopLegacyPreDraftRatingEvidence[];
  };
  /** League-wide scout read, bounded to -2..2 points of consensus score. */
  readonly scoutingAdjustment: number;
  readonly teamReads: readonly HoopLegacyPreDraftTeamRead[];
}

export interface HoopLegacyPreDraftInput {
  readonly seed: Seed;
  readonly prospect: HoopLegacyProspect;
  readonly teams: readonly HoopLegacyDraftTeam[];
  readonly workoutFocus: HoopLegacyWorkoutFocus;
  readonly interviewRole: HoopLegacyInterviewRole;
}

interface RoleDefinition {
  readonly ratings: readonly (keyof SimulationRatings)[];
  readonly positions: readonly Position[];
}

const WORKOUT_RATINGS: Readonly<
  Record<HoopLegacyWorkoutFocus, readonly (keyof SimulationRatings)[]>
> = {
  shooting: ['threePoint', 'midrange', 'freeThrow'],
  finishing: ['insideScoring', 'closeShot', 'strength', 'vertical'],
  playmaking: ['ballHandling', 'passing', 'offensiveIq'],
  'perimeter-defense': ['perimeterDefense', 'steal', 'defensiveIq', 'speed'],
  'interior-defense': ['interiorDefense', 'block', 'defensiveRebound', 'strength'],
  athleticism: ['speed', 'strength', 'vertical'],
};

const ROLE_DEFINITIONS: Readonly<Record<HoopLegacyInterviewRole, RoleDefinition>> = {
  'primary-creator': {
    ratings: ['ballHandling', 'passing', 'offensiveIq'],
    positions: ['PG', 'SG'],
  },
  'scoring-wing': {
    ratings: ['insideScoring', 'midrange', 'threePoint'],
    positions: ['SG', 'SF'],
  },
  'three-and-d': {
    ratings: ['threePoint', 'perimeterDefense', 'steal'],
    positions: ['SG', 'SF'],
  },
  'defensive-anchor': {
    ratings: ['interiorDefense', 'block', 'defensiveRebound', 'defensiveIq'],
    positions: ['PF', 'C'],
  },
  'stretch-big': {
    ratings: ['threePoint', 'midrange', 'defensiveRebound'],
    positions: ['PF', 'C'],
  },
  connector: {
    ratings: ['passing', 'offensiveIq', 'defensiveIq'],
    positions: ['SG', 'SF', 'PF'],
  },
};

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function evidenceFor(
  ratings: SimulationRatings,
  fields: readonly (keyof SimulationRatings)[],
): readonly HoopLegacyPreDraftRatingEvidence[] {
  return fields.map((field) => ({ field, value: ratings[field] }));
}

function roleFitOf(
  ratings: SimulationRatings,
  positions: readonly Position[],
  role: HoopLegacyInterviewRole,
): number {
  const definition = ROLE_DEFINITIONS[role];
  const skillFit = average(definition.ratings.map((field) => ratings[field]));
  const positionFit = positions.some((position) => definition.positions.includes(position))
    ? 100
    : 55;
  return Math.round(skillFit * 0.82 + positionFit * 0.18);
}

function roleNeedOf(roster: readonly SimulationPlayer[], role: HoopLegacyInterviewRole): number {
  if (roster.length === 0) return 40;
  const bestExistingFit = roster.reduce(
    (best, player) => Math.max(best, roleFitOf(player.ratings, player.positions, role)),
    0,
  );
  return Math.round(clamp(70 - bestExistingFit, 0, 40));
}

function adjustmentOf(workoutScore: number, roleFit: number, roleNeed: number): number {
  const read = (workoutScore - 65) * 0.015 + (roleFit - 65) * 0.02 + (roleNeed - 20) * 0.035;
  return Math.round(clamp(read, -2, 2));
}

/** Runs the combine, selected workout, and role interview once from a named seed. */
export function assessHoopLegacyPreDraft(input: HoopLegacyPreDraftInput): HoopLegacyPreDraftReport {
  const franchiseIds = new Set<string>();
  for (const team of input.teams) {
    if (franchiseIds.has(team.franchiseId)) {
      throw new Error(`hoop legacy: pre-draft teams repeat franchise ${team.franchiseId}`);
    }
    franchiseIds.add(team.franchiseId);
  }

  const workoutFields = WORKOUT_RATINGS[input.workoutFocus];
  const roleDefinition = ROLE_DEFINITIONS[input.interviewRole];
  const ratings = input.prospect.player.ratings;
  const workoutEvidence = evidenceFor(ratings, workoutFields);
  const seededNoise = createRng(
    `${HOOP_LEGACY_PRE_DRAFT_RULES_VERSION}:${input.seed}:${input.prospect.prospectId}:workout`,
  ).nextInt(-3, 3);
  const workoutScore = Math.round(
    clamp(average(workoutEvidence.map((entry) => entry.value)) + seededNoise, 0, 100),
  );
  const interviewRoleFit = roleFitOf(ratings, input.prospect.player.positions, input.interviewRole);
  const teamReads = input.teams
    .map((team) => {
      const roleNeed = roleNeedOf(team.roster, input.interviewRole);
      const teamRoleFit = roleFitOf(ratings, input.prospect.player.positions, input.interviewRole);
      return {
        franchiseId: team.franchiseId,
        roleNeed,
        roleFit: teamRoleFit,
        draftAdjustment: adjustmentOf(workoutScore, teamRoleFit, roleNeed),
      };
    })
    .sort((left, right) => compareStrings(left.franchiseId, right.franchiseId));
  const scoutingAdjustment =
    teamReads.length === 0
      ? adjustmentOf(workoutScore, interviewRoleFit, 20)
      : average(teamReads.map((read) => read.draftAdjustment));

  return {
    rulesVersion: HOOP_LEGACY_PRE_DRAFT_RULES_VERSION,
    assessmentSeed: input.seed,
    prospectSeed: input.prospect.seed,
    prospectId: input.prospect.prospectId,
    choices: {
      workoutFocus: input.workoutFocus,
      interviewRole: input.interviewRole,
    },
    workout: {
      evidence: workoutEvidence,
      score: workoutScore,
    },
    interview: {
      role: input.interviewRole,
      roleFit: interviewRoleFit,
      evidence: evidenceFor(ratings, roleDefinition.ratings),
    },
    scoutingAdjustment,
    teamReads,
  };
}

/** Rejects accidentally applying a persisted assessment to another build. */
export function assertHoopLegacyPreDraftProspect(
  report: HoopLegacyPreDraftReport,
  prospect: HoopLegacyProspect,
): void {
  if (report.rulesVersion !== HOOP_LEGACY_PRE_DRAFT_RULES_VERSION) {
    throw new Error('hoop legacy: pre-draft report uses unsupported rules');
  }
  if (report.prospectId !== prospect.prospectId || report.prospectSeed !== prospect.seed) {
    throw new Error('hoop legacy: pre-draft report belongs to a different prospect');
  }
}

/** Read the stored team-specific perception without rerunning the assessment. */
export function hoopLegacyPreDraftAdjustmentForTeam(
  report: HoopLegacyPreDraftReport,
  franchiseId: string,
): number {
  const adjustment =
    report.teamReads.find((read) => read.franchiseId === franchiseId)?.draftAdjustment ?? 0;
  return Math.round(clamp(adjustment, -2, 2));
}

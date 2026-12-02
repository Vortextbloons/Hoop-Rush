/**
 * Presentation for the V1.5 offseason review and the saved camp reveal. The
 * plan context and the camp result both come from application reads; this file
 * only turns them into display-ready labels and comparisons.
 */
import type {
  FullCourtAvailabilityEntry,
  HoopLegacyOffseasonPlanId,
  HoopLegacyPlayerState,
  HoopLegacyRiseRatingKeyFacts,
  HoopLegacyTrainingCampOutcome,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyOffseasonPlansSnapshot } from '@hoop-rush/application/hoop-legacy';
import type {
  HoopLegacyHealthView,
  HoopLegacyOffseasonCustomSkillView,
  HoopLegacyOffseasonPlanOptionView,
  HoopLegacyOffseasonPlansView,
  HoopLegacyTrainingCampView,
} from './hoop-legacy-view.js';

const RATING_LABELS: Readonly<Record<HoopLegacyRiseRatingKeyFacts, string>> = {
  insideScoring: 'Inside scoring',
  closeShot: 'Close shot',
  midrange: 'Midrange',
  threePoint: 'Three-point',
  freeThrow: 'Free throw',
  ballHandling: 'Ball handling',
  passing: 'Passing',
  offensiveIq: 'Offensive IQ',
  offensiveRebound: 'Offensive rebound',
  defensiveRebound: 'Defensive rebound',
  perimeterDefense: 'Perimeter defense',
  interiorDefense: 'Interior defense',
  steal: 'Steal',
  block: 'Block',
  defensiveIq: 'Defensive IQ',
  speed: 'Speed',
  strength: 'Strength',
  vertical: 'Vertical',
};

const PLAN_LABELS: Readonly<Record<HoopLegacyOffseasonPlanId, string>> = {
  'run-the-second-unit': 'Run the Second Unit',
  'earn-a-closing-spot': 'Earn a Closing Spot',
  'get-your-legs-back': 'Get Your Legs Back',
  custom: 'Custom Plan',
};

const ROLE_LABELS: Readonly<Record<string, string>> = {
  starter: 'Starter',
  rotation: 'Rotation',
  bench: 'Bench',
  reserve: 'Reserve',
};

const AVAILABILITY_REASONS: Readonly<Record<string, string>> = {
  injury: 'injury',
  rest: 'rest',
  suspension: 'suspension',
  other: 'unavailability',
};

function availabilityViewOf(entry: FullCourtAvailabilityEntry): HoopLegacyHealthView {
  if (!entry.available) {
    return {
      tone: 'unavailable',
      label: `Out · ${AVAILABILITY_REASONS[entry.reason ?? 'other'] ?? 'unavailability'}`,
      detail: 'Not cleared for full basketball work at the start of camp.',
    };
  }
  const energy = Math.round((entry.energy ?? entry.stamina ?? 1) * 100);
  if (energy < 70) {
    return {
      tone: 'fatigued',
      label: 'Limited energy',
      detail: `${String(energy)}% energy entering camp. Minutes may be managed.`,
    };
  }
  return {
    tone: 'available',
    label: 'Ready to play',
    detail: `${String(energy)}% energy entering camp.`,
  };
}

function roleLabelOf(role: HoopLegacyOffseasonPlansSnapshot['role']): string {
  if (role === null) return 'No settled role';
  return `${ROLE_LABELS[role.assignment] ?? role.assignment} · ${String(role.minutesPerGame)} min/game`;
}

export interface HoopLegacyOffseasonPlansViewInput {
  readonly snapshot: HoopLegacyOffseasonPlansSnapshot;
  readonly playerState: HoopLegacyPlayerState | null;
  readonly overall: number | null;
  readonly selectedPlanId: HoopLegacyOffseasonPlanId | null;
  readonly customFocus: readonly HoopLegacyRiseRatingKeyFacts[];
}

/** Turns the real review snapshot into side-by-side, comparable plans. */
export function hoopLegacyOffseasonPlansViewOf(
  input: HoopLegacyOffseasonPlansViewInput,
): HoopLegacyOffseasonPlansView {
  const { snapshot, playerState, selectedPlanId } = input;
  const selectedFocus = input.customFocus.slice(0, 3);
  const context = [`${String(snapshot.age)} years old`];
  if (input.overall !== null) context.push(`${String(input.overall)} OVR`);
  context.push(roleLabelOf(snapshot.role));
  const options: HoopLegacyOffseasonPlanOptionView[] = snapshot.options.map((option) => ({
    planId: option.planId,
    label: option.label,
    summary: option.summary,
    targetedSkills: option.targetedSkills.map((skill) => ({
      ...skill,
      label: RATING_LABELS[skill.rating] ?? skill.rating,
    })),
    roleRationale: option.roleRationale,
    tradeoff: option.tradeoff,
    recoveryDays: option.recoveryDays,
    projectedGrowth: option.projectedGrowth,
    recommended: option.recommended,
    selected: option.planId === selectedPlanId,
  }));
  const customSkills: HoopLegacyOffseasonCustomSkillView[] = Object.keys(RATING_LABELS).map(
    (rating) => {
      const key = rating as HoopLegacyRiseRatingKeyFacts;
      const current = playerState?.player.ratings[key] ?? null;
      const cap = playerState?.developmentCaps?.[key] ?? null;
      return {
        rating: key,
        label: RATING_LABELS[key],
        current,
        cap,
        headroom: current === null || cap === null ? null : Math.max(0, cap - current),
        selected: selectedFocus.includes(key),
      };
    },
  );
  return {
    seasonLabel: snapshot.seasonKey,
    reviewLabel: 'Plan the summer',
    reviewNote:
      'Built from your role, production, health, caps, and the depth chart at the end of last season. Gains are estimates.',
    contextLabel: context.join(' · '),
    health: availabilityViewOf(snapshot.health),
    bankedPoints: snapshot.bankedDevelopmentPoints,
    options,
    customSkills,
    selectedPlanId,
    customFocus: selectedFocus,
    customNote:
      selectedFocus.length === 0
        ? 'Choose one to three skills for a custom plan.'
        : `${String(selectedFocus.length)} of 3 skills chosen.`,
    confirmNote:
      'One confirmation commits the summer plan, any banked upgrade, the contract choice, and the new season.',
  };
}

export interface HoopLegacyTrainingCampViewInput {
  readonly seasonKey: string;
  readonly outcome: HoopLegacyTrainingCampOutcome;
}

/** Replays a saved camp outcome without recomputing any development. */
export function hoopLegacyTrainingCampViewOf(
  input: HoopLegacyTrainingCampViewInput,
): HoopLegacyTrainingCampView {
  const { outcome } = input;
  const overallDelta = outcome.overallAfter - outcome.overallBefore;
  return {
    seasonLabel: input.seasonKey,
    planLabel: PLAN_LABELS[outcome.plan.planId],
    headline: `Training camp · ${overallDelta > 0 ? 'growth' : overallDelta < 0 ? 'a step back' : 'a steady summer'}`,
    description:
      'What actually changed over the summer, saved with this season. These are results, not estimates.',
    skills: outcome.targetedSkills.map((skill) => ({
      label: RATING_LABELS[skill.rating] ?? skill.rating,
      before: skill.before,
      after: skill.after,
      cap: skill.cap,
      headroomBefore: skill.headroomBefore,
      improved: skill.after > skill.before,
    })),
    ratingChanges: outcome.ratingChanges.map((change) => ({
      label: RATING_LABELS[change.rating] ?? change.rating,
      before: change.before,
      after: change.after,
    })),
    overallBefore: outcome.overallBefore,
    overallAfter: outcome.overallAfter,
    ageBefore: outcome.ageBefore,
    ageAfter: outcome.ageAfter,
    pointsEarned: outcome.development.pointsEarned,
    pointsSpent: outcome.development.pointsSpent,
    pointsRemaining: outcome.development.pointsRemaining,
    healthBefore: availabilityViewOf(outcome.healthBefore),
    healthAfter: availabilityViewOf(outcome.healthAfter),
    recoveryLabel:
      outcome.recoveryDays > 0
        ? `${String(outcome.recoveryDays)} days of recovery built into the summer`
        : 'No recovery days needed',
    roleBeforeLabel:
      outcome.roleBefore === null
        ? 'No settled role'
        : (ROLE_LABELS[outcome.roleBefore.assignment] ?? outcome.roleBefore.assignment),
    roleAfterLabel:
      outcome.roleAfter === null
        ? 'No settled role'
        : (ROLE_LABELS[outcome.roleAfter.assignment] ?? outcome.roleAfter.assignment),
    depthLabel:
      outcome.team.franchiseId === null
        ? 'No NBA roster — the summer was spent looking for the next opportunity.'
        : outcome.team.depthRank === null
          ? 'Depth chart read unavailable.'
          : `Rotation spot ${String(outcome.team.depthRank)} · ${String(outcome.team.playersAheadAtPosition)} ahead at your position.`,
    rationale: outcome.rationale,
    tradeoff: outcome.tradeoff,
  };
}

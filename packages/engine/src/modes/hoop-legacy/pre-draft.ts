import type {
  Position,
  Seed,
  SimulationPlayer,
  SimulationRatings,
} from '@hoop-rush/data-contracts';
import { clamp, compareStrings } from '../../domain/math.ts';
import { createRng } from '../../sim/rng.ts';
import type { HoopLegacyDraftTeam } from './draft.ts';
import {
  hoopLegacyOverallOf,
  resolveHoopLegacyPrimaryPosition,
  type HoopLegacyProspect,
} from './prospect.ts';
import type { HoopLegacyRiseBackground } from './prospect-profile.ts';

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

/**
 * What the prospect asks their agent to prioritize before the draft. The agent
 * orders clubs and chooses who gets a close look; every club still decides its
 * own pick from its board.
 */
export const HOOP_LEGACY_AGENT_PRIORITIES = [
  'early-minutes',
  'development-support',
  'contention',
] as const;
export type HoopLegacyAgentPriority = (typeof HOOP_LEGACY_AGENT_PRIORITIES)[number];

export interface HoopLegacyAgentPriorityOption {
  readonly id: HoopLegacyAgentPriority;
  readonly label: string;
  readonly note: string;
}

export const HOOP_LEGACY_AGENT_PRIORITY_OPTIONS: readonly HoopLegacyAgentPriorityOption[] = [
  {
    id: 'early-minutes',
    label: 'Early minutes',
    note: 'Find the clearest path to playing time now, even on a weaker club.',
  },
  {
    id: 'development-support',
    label: 'Development support',
    note: 'Prioritize a staff and roster that will invest reps in a young player.',
  },
  {
    id: 'contention',
    label: 'Contention',
    note: 'Prioritize a team ready to win now, even if minutes come later.',
  },
] as const;

export interface HoopLegacyAgentPriorityFact {
  readonly id: HoopLegacyAgentPriority;
  readonly label: string;
  readonly note: string;
}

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
  /** How well the club matches the chosen agent priority, 0–100. */
  readonly priorityFit?: number;
  /** True for the clubs the agent steered a close look toward. */
  readonly closeLook?: boolean;
  /** Basketball reason this club does or does not fit the priority. */
  readonly reason?: string;
}

/** The resolved background showcase: an explicit choice or its sensible default. */
export const HOOP_LEGACY_SHOWCASE_RULES_VERSION = 'hoop-legacy-pre-draft-showcase-v1';

export const HOOP_LEGACY_SHOWCASE_CHOICES = [
  'lead-the-second-unit',
  'guard-the-best-perimeter-threat',
  'space-the-floor',
  'protect-the-rim',
  'finish-through-contact',
  'run-the-break',
] as const;
export type HoopLegacyShowcaseChoice = (typeof HOOP_LEGACY_SHOWCASE_CHOICES)[number];

export interface HoopLegacyShowcaseOption {
  readonly id: HoopLegacyShowcaseChoice;
  readonly label: string;
  readonly note: string;
  /** Positions this decision is a basketball fit for. */
  readonly positions: readonly Position[];
  /** Effective ratings the showcase tests. */
  readonly ratings: readonly (keyof SimulationRatings)[];
}

const SHOWCASE_OPTIONS: readonly HoopLegacyShowcaseOption[] = [
  {
    id: 'lead-the-second-unit',
    label: 'Lead the second unit',
    note: 'Run the offense, organize the second unit, and make reads under pressure.',
    positions: ['PG', 'SG'],
    ratings: ['ballHandling', 'passing', 'offensiveIq'],
  },
  {
    id: 'guard-the-best-perimeter-threat',
    label: 'Guard the best wing',
    note: 'Take the opponent’s best perimeter player and prove you can stay in front.',
    positions: ['PG', 'SG', 'SF'],
    ratings: ['perimeterDefense', 'steal', 'defensiveIq'],
  },
  {
    id: 'space-the-floor',
    label: 'Space the floor',
    note: 'Show catch-and-shoot range and the off-ball movement a modern role needs.',
    positions: ['PG', 'SG', 'SF', 'PF', 'C'],
    ratings: ['threePoint', 'midrange', 'freeThrow'],
  },
  {
    id: 'protect-the-rim',
    label: 'Protect the rim',
    note: 'Anchor the back line, contest at the rim, and finish the defensive possession.',
    positions: ['PF', 'C'],
    ratings: ['interiorDefense', 'block', 'defensiveRebound'],
  },
  {
    id: 'finish-through-contact',
    label: 'Finish through contact',
    note: 'Play through size in the paint and show the strength to finish a possession.',
    positions: ['SF', 'PF', 'C'],
    ratings: ['insideScoring', 'closeShot', 'strength'],
  },
  {
    id: 'run-the-break',
    label: 'Run the break',
    note: 'Push pace in transition and show the speed and lift to finish at the rim.',
    positions: ['PG', 'SG', 'SF'],
    ratings: ['speed', 'vertical', 'ballHandling'],
  },
] as const;

const SHOWCASE_SCENARIOS: Readonly<
  Record<HoopLegacyRiseBackground, { readonly label: string; readonly note: string }>
> = {
  'high-school': {
    label: 'High School showcase',
    note: 'A spring showcase with every NBA scouting department in the gym.',
  },
  college: {
    label: 'Conference tournament',
    note: 'One conference-tournament game with the scouts packed in behind the baseline.',
  },
  'g-league': {
    label: 'Pro-day scrimmage',
    note: 'A live scrimmage against professional bodies who will test every weakness.',
  },
  euroleague: {
    label: 'Club role showcase',
    note: 'A club-controlled workout inside a professional system.',
  },
} as const;

/** The path-specific showcase scenario for the background. */
export function hoopLegacyShowcaseScenario(background: HoopLegacyRiseBackground): {
  readonly id: HoopLegacyRiseBackground;
  readonly label: string;
  readonly note: string;
} {
  const scenario = SHOWCASE_SCENARIOS[background];
  return { id: background, label: scenario.label, note: scenario.note };
}

/** Position-relevant showcase decisions, in a stable catalog order. */
export function hoopLegacyShowcaseOptionsFor(
  positions: readonly Position[],
): readonly HoopLegacyShowcaseOption[] {
  const primary = positions[0] ?? 'SF';
  const matches = SHOWCASE_OPTIONS.filter((option) => option.positions.includes(primary));
  return matches.length > 0 ? matches : SHOWCASE_OPTIONS;
}

const SHOWCASE_PRIORITY_BONUS: Readonly<
  Record<HoopLegacyAgentPriority, Readonly<Partial<Record<HoopLegacyShowcaseChoice, number>>>>
> = {
  'early-minutes': {
    'lead-the-second-unit': 2,
    'run-the-break': 2,
    'finish-through-contact': 1,
  },
  'development-support': {
    'lead-the-second-unit': 2,
    'guard-the-best-perimeter-threat': 2,
    'space-the-floor': 1,
  },
  contention: {
    'guard-the-best-perimeter-threat': 3,
    'space-the-floor': 2,
    'protect-the-rim': 2,
  },
} as const;

/**
 * The sensible default when the showcase is skipped: the position-relevant
 * decision the build is already best equipped to show, with the agent slightly
 * favoring the skill that supports the chosen priority. Ties keep catalog order.
 */
export function hoopLegacyShowcaseDefaultFor(
  positions: readonly Position[],
  ratings: SimulationRatings,
  priority: HoopLegacyAgentPriority = 'early-minutes',
): HoopLegacyShowcaseChoice {
  const options = hoopLegacyShowcaseOptionsFor(positions);
  const bonus = SHOWCASE_PRIORITY_BONUS[priority];
  let bestId = options[0]?.id ?? 'space-the-floor';
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const option of options) {
    const score = average(option.ratings.map((field) => ratings[field])) + (bonus[option.id] ?? 0);
    if (score > bestScore) {
      bestScore = score;
      bestId = option.id;
    }
  }
  return bestId;
}

export interface HoopLegacyShowcaseSelection {
  readonly choiceId?: HoopLegacyShowcaseChoice;
  readonly skipped?: boolean;
}

export interface HoopLegacyShowcaseResult {
  readonly scenarioId: HoopLegacyRiseBackground;
  readonly scenarioLabel: string;
  readonly scenarioNote: string;
  readonly choiceId: HoopLegacyShowcaseChoice;
  readonly choiceLabel: string;
  readonly skipped: boolean;
  readonly score: number;
  readonly evidence: readonly HoopLegacyPreDraftRatingEvidence[];
  readonly note: string;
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
    /** Present only for a V1.5 Rise prospect. */
    readonly priority?: HoopLegacyAgentPriority;
    /** Echo of the requested showcase; omitted means the default was used. */
    readonly showcase?: HoopLegacyShowcaseSelection;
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
  /** Present only when an agent priority was chosen. */
  readonly agentPriority?: HoopLegacyAgentPriorityFact;
  /** Present with the priority: the showcase run or its deterministic default. */
  readonly showcase?: HoopLegacyShowcaseResult;
}

export interface HoopLegacyPreDraftInput {
  readonly seed: Seed;
  readonly prospect: HoopLegacyProspect;
  readonly teams: readonly HoopLegacyDraftTeam[];
  readonly workoutFocus: HoopLegacyWorkoutFocus;
  readonly interviewRole: HoopLegacyInterviewRole;
  /** Omitted keeps the legacy assessment exactly as shipped. */
  readonly priority?: HoopLegacyAgentPriority;
  /** Omitted or skipped resolves the position-relevant default. */
  readonly showcase?: HoopLegacyShowcaseSelection;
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

export interface HoopLegacyInterviewOption {
  readonly id: HoopLegacyInterviewRole;
  readonly label: string;
  /** Position-specific reason this role is (or is not) a credible ask. */
  readonly note: string;
  /** The question a club asks when the prospect pitches this role. */
  readonly prompt: string;
  /** Positions the role definition naturally fits. */
  readonly positions: readonly Position[];
  /** Effective ratings the interview is judged on. */
  readonly ratings: readonly (keyof SimulationRatings)[];
  /** Fit for the prospect's primary position, when ratings were supplied. */
  readonly roleFit?: number;
}

const INTERVIEW_ROLE_LABELS: Readonly<Record<HoopLegacyInterviewRole, string>> = {
  'primary-creator': 'Primary creator',
  'scoring-wing': 'Scoring wing',
  'three-and-d': 'Three-and-D',
  'defensive-anchor': 'Defensive anchor',
  'stretch-big': 'Stretch big',
  connector: 'Connector',
};

/** Roles a prospect at each primary position can credibly pitch. */
const INTERVIEW_SHORTLIST: Readonly<Record<Position, readonly HoopLegacyInterviewRole[]>> = {
  PG: ['primary-creator', 'connector', 'three-and-d'],
  SG: ['primary-creator', 'scoring-wing', 'three-and-d', 'connector'],
  SF: ['scoring-wing', 'three-and-d', 'connector'],
  PF: ['defensive-anchor', 'stretch-big', 'connector'],
  C: ['defensive-anchor', 'stretch-big'],
};

/** Lowest primary-creator fit that still sells a lead-creator load. */
const LEAD_CREATOR_MIN_FIT = 70;

function interviewOptionOf(
  role: HoopLegacyInterviewRole,
  primary: Position,
  ratings?: SimulationRatings,
): HoopLegacyInterviewOption {
  const definition = ROLE_DEFINITIONS[role];
  const roleFit = ratings === undefined ? undefined : roleFitOf(ratings, [primary], role);
  const credibleLead =
    role !== 'primary-creator' || roleFit === undefined || roleFit >= LEAD_CREATOR_MIN_FIT;
  let note: string;
  let prompt: string;
  switch (role) {
    case 'primary-creator':
      if (credibleLead) {
        note =
          primary === 'PG'
            ? 'Sell starting possessions: handle, pass, and make the right read.'
            : 'Sell combo-guard creation for a starting or second unit.';
        prompt = 'Can you run an offense against pressure, night after night?';
      } else {
        note = 'Sell second-unit ball security and spot creation, not a lead-creator load.';
        prompt = 'Can you handle second-unit pressure, keep the ball moving, and pick your spots?';
      }
      break;
    case 'scoring-wing':
      note = 'Self-created and off-ball scoring from the wing slots.';
      prompt =
        'Which scoring actions survive NBA length — pull-up, catch-and-shoot, or rim attacks?';
      break;
    case 'three-and-d':
      note =
        primary === 'PG'
          ? 'Off-ball spacing with a point-of-attack defensive job beside a lead guard.'
          : 'Spot-up spacing plus a defined perimeter defensive job.';
      prompt = 'Can you space the floor without the ball and guard the opposing wing?';
      break;
    case 'defensive-anchor':
      note = 'Rim protection, the back line, and finishing defensive possessions.';
      prompt =
        'How do you guard the pick-and-roll — drop, switch, or both — and who chases the long rebound?';
      break;
    case 'stretch-big':
      note = 'Frontcourt spacing that still rebounds and finishes possessions.';
      prompt = 'Can your shooting pull a center out, then punish the closeout or hold the glass?';
      break;
    case 'connector':
      note =
        primary === 'PG'
          ? 'Secondary creation and second-side reads beside a lead guard.'
          : 'Glue between stars: secondary reads, defense, and the extra pass.';
      prompt =
        'What winning play do you make between stars — second side, cut, screen, or off-ball closeout?';
      break;
  }
  if (!definition.positions.includes(primary)) {
    note = `Off-position ask for a ${primary}: ${note}`;
  }
  return {
    id: role,
    label: INTERVIEW_ROLE_LABELS[role],
    note,
    prompt,
    positions: definition.positions,
    ratings: definition.ratings,
    ...(roleFit === undefined ? {} : { roleFit }),
  };
}

/** The interview variant for any role at the prospect's chosen primary. */
export function hoopLegacyInterviewOptionFor(
  role: HoopLegacyInterviewRole,
  positions: readonly Position[],
  ratings?: SimulationRatings,
): HoopLegacyInterviewOption {
  return interviewOptionOf(role, positions[0] ?? 'SF', ratings);
}

/**
 * Position- and skill-aware interview shortlist for the chosen primary (the
 * first position). A guard whose creation ratings cannot carry a lead load is
 * steered to off-ball and bench-specialist roles instead; when ratings are
 * supplied the shortlist is ordered by primary-position role fit.
 */
export function hoopLegacyInterviewOptionsFor(
  positions: readonly Position[],
  ratings?: SimulationRatings,
): readonly HoopLegacyInterviewOption[] {
  const primary = positions[0] ?? 'SF';
  const options = INTERVIEW_SHORTLIST[primary]
    .map((role) => interviewOptionOf(role, primary, ratings))
    .filter(
      (option) =>
        option.id !== 'primary-creator' ||
        option.roleFit === undefined ||
        option.roleFit >= LEAD_CREATOR_MIN_FIT,
    );
  if (ratings === undefined) return options;
  const catalogIndex = new Map(HOOP_LEGACY_INTERVIEW_ROLES.map((role, index) => [role, index]));
  return [...options].sort(
    (left, right) =>
      (right.roleFit ?? 0) - (left.roleFit ?? 0) ||
      (catalogIndex.get(left.id) ?? 0) - (catalogIndex.get(right.id) ?? 0),
  );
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

function playerOverall(player: SimulationPlayer): number {
  return (
    player.overall ??
    player.ratingProfile?.canonicalOverall ??
    hoopLegacyOverallOf(player.ratings, player.positions)
  );
}

/** Real roster context used to explain why a club fits the agent priority. */
interface TeamPriorityContext {
  readonly positionsLabel: string;
  /** Bodies already on the roster at the prospect's positions. */
  readonly depthAtPosition: number;
  /** Best current overall at those positions; 0 when the spots are open. */
  readonly bestAtPosition: number;
  /** Average current overall of the projected top eight. */
  readonly teamStrength: number;
  /** Rotation spots that look open, 0–8. */
  readonly openRotationSpots: number;
  readonly roleFit: number;
  readonly roleNeed: number;
}

function teamPriorityContextOf(
  roster: readonly SimulationPlayer[],
  positions: readonly Position[],
  roleFit: number,
  roleNeed: number,
): TeamPriorityContext {
  const relevant = roster.filter((player) =>
    player.positions.some((position) => positions.includes(position)),
  );
  const strengthPool = roster
    .map(playerOverall)
    .sort((left, right) => right - left)
    .slice(0, 8);
  return {
    positionsLabel: positions.join('/'),
    depthAtPosition: relevant.length,
    bestAtPosition: relevant.reduce((best, player) => Math.max(best, playerOverall(player)), 0),
    teamStrength: strengthPool.length === 0 ? 50 : average(strengthPool),
    openRotationSpots: Math.round(clamp(8 - relevant.length, 0, 8)),
    roleFit,
    roleNeed,
  };
}

function priorityFitOf(priority: HoopLegacyAgentPriority, context: TeamPriorityContext): number {
  const opportunity = Math.round(
    clamp(
      clamp(100 - context.depthAtPosition * 16, 0, 100) * 0.6 +
        clamp(100 - Math.max(0, context.bestAtPosition - 62) * 2.5, 0, 100) * 0.4,
      0,
      100,
    ),
  );
  const rebuild = Math.round(clamp(100 - context.teamStrength, 0, 100));
  switch (priority) {
    case 'early-minutes':
      return Math.round(clamp(opportunity * 0.7 + context.roleFit * 0.2 + rebuild * 0.1, 0, 100));
    case 'development-support':
      return Math.round(clamp(opportunity * 0.45 + context.roleFit * 0.25 + rebuild * 0.3, 0, 100));
    case 'contention':
      return Math.round(
        clamp(context.teamStrength * 0.65 + context.roleFit * 0.2 + opportunity * 0.15, 0, 100),
      );
  }
}

function priorityReasonOf(priority: HoopLegacyAgentPriority, context: TeamPriorityContext): string {
  switch (priority) {
    case 'early-minutes':
      return context.depthAtPosition <= 2
        ? `Only ${String(context.depthAtPosition)} ${context.positionsLabel} ${context.depthAtPosition === 1 ? 'body' : 'bodies'} on the roster, so early minutes are open.`
        : `${String(context.depthAtPosition)} ${context.positionsLabel} bodies and a ${String(context.teamStrength)}-rated roster; minutes must be earned in camp.`;
    case 'development-support':
      return `${context.teamStrength < 65 ? 'Rebuilding' : 'Retooling'} roster (${String(context.teamStrength)} team rating) with ${String(context.openRotationSpots)} rotation spots to sort out.`;
    case 'contention':
      return `${String(context.teamStrength)}-rated roster expecting to compete now; a ${String(context.roleFit)}-fit role behind proven starters.`;
  }
}

interface ResolvedShowcase {
  readonly result: HoopLegacyShowcaseResult;
  readonly selection: HoopLegacyShowcaseSelection;
}

function resolveShowcase(
  input: HoopLegacyPreDraftInput,
  priority: HoopLegacyAgentPriority,
): ResolvedShowcase {
  const positions = input.prospect.player.positions;
  // The showcase is written for the athlete's explicit primary, not whichever
  // playable position sorts first; prospects saved before the primary was
  // recorded keep the legacy fallback inside the resolver.
  const primary = resolveHoopLegacyPrimaryPosition(positions, input.prospect.primaryPosition);
  const orderedPositions: readonly Position[] =
    primary === undefined
      ? positions
      : [primary, ...positions.filter((position) => position !== primary)];
  const ratings = input.prospect.player.ratings;
  const background = input.prospect.riseProfile?.background ?? 'college';
  const scenario = hoopLegacyShowcaseScenario(background);
  const options = hoopLegacyShowcaseOptionsFor(orderedPositions);
  const skipped = input.showcase?.skipped === true || input.showcase?.choiceId === undefined;
  const requested = skipped
    ? undefined
    : options.find((option) => option.id === input.showcase?.choiceId);
  const option =
    requested ??
    options.find(
      (candidate) =>
        candidate.id === hoopLegacyShowcaseDefaultFor(orderedPositions, ratings, priority),
    ) ??
    options[0];
  if (option === undefined) {
    throw new Error('hoop legacy: the showcase catalog has no position-relevant decision');
  }
  const showcaseEvidence = evidenceFor(ratings, option.ratings);
  const noise = createRng(
    `${HOOP_LEGACY_SHOWCASE_RULES_VERSION}:${input.seed}:${input.prospect.prospectId}:${priority}:${option.id}`,
  ).nextInt(-3, 3);
  const score = Math.round(
    clamp(
      average(showcaseEvidence.map((entry) => entry.value)) + noise - (skipped ? 2 : 0),
      0,
      100,
    ),
  );
  const positionNote = ` Showing what a ${primary ?? 'wing'} can do.`;
  return {
    result: {
      scenarioId: background,
      scenarioLabel: scenario.label,
      scenarioNote: `${scenario.note}${positionNote}`,
      choiceId: option.id,
      choiceLabel: option.label,
      skipped,
      score,
      evidence: showcaseEvidence,
      note: skipped
        ? `No showcase game; scouts used the ${option.label.toLowerCase()} default.`
        : option.note,
    },
    selection: skipped ? { skipped: true } : { choiceId: option.id },
  };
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
  const priorityOption =
    input.priority === undefined
      ? undefined
      : HOOP_LEGACY_AGENT_PRIORITY_OPTIONS.find((option) => option.id === input.priority);
  const priority = priorityOption?.id;
  const showcase = priority === undefined ? null : resolveShowcase(input, priority);
  const rawReads = input.teams.map((team) => {
    const roleNeed = roleNeedOf(team.roster, input.interviewRole);
    const teamRoleFit = roleFitOf(ratings, input.prospect.player.positions, input.interviewRole);
    const baseAdjustment = adjustmentOf(workoutScore, teamRoleFit, roleNeed);
    if (priority === undefined) {
      return {
        franchiseId: team.franchiseId,
        roleNeed,
        roleFit: teamRoleFit,
        draftAdjustment: baseAdjustment,
      };
    }
    const context = teamPriorityContextOf(
      team.roster,
      input.prospect.player.positions,
      teamRoleFit,
      roleNeed,
    );
    const priorityFit = priorityFitOf(priority, context);
    const priorityAdjustment = Math.round(clamp((priorityFit - 50) * 0.02, -1, 1));
    return {
      franchiseId: team.franchiseId,
      roleNeed,
      roleFit: teamRoleFit,
      draftAdjustment: Math.round(clamp(baseAdjustment + priorityAdjustment, -2, 2)),
      priorityFit,
      reason: priorityReasonOf(priority, context),
    };
  });
  // The agent steers a close look toward the clubs that best match the chosen
  // priority. Ties break on franchise id so the list is reproducible.
  const closeLookIds =
    priority === undefined
      ? new Set<string>()
      : new Set(
          [...rawReads]
            .sort(
              (left, right) =>
                (right.priorityFit ?? 0) - (left.priorityFit ?? 0) ||
                right.roleNeed - left.roleNeed ||
                compareStrings(left.franchiseId, right.franchiseId),
            )
            .slice(0, 6)
            .map((read) => read.franchiseId),
        );
  const teamReads: readonly HoopLegacyPreDraftTeamRead[] = rawReads
    .map((read) =>
      priority === undefined
        ? read
        : {
            ...read,
            closeLook: closeLookIds.has(read.franchiseId),
          },
    )
    .sort((left, right) => compareStrings(left.franchiseId, right.franchiseId));
  const showcaseAdjustment =
    showcase === null ? 0 : Math.round(clamp((showcase.result.score - 65) * 0.02, -1, 1));
  const scoutingAdjustment =
    teamReads.length === 0
      ? Math.round(
          clamp(adjustmentOf(workoutScore, interviewRoleFit, 20) + showcaseAdjustment, -2, 2),
        )
      : Math.round(
          clamp(average(teamReads.map((read) => read.draftAdjustment)) + showcaseAdjustment, -2, 2),
        );

  return {
    rulesVersion: HOOP_LEGACY_PRE_DRAFT_RULES_VERSION,
    assessmentSeed: input.seed,
    prospectSeed: input.prospect.seed,
    prospectId: input.prospect.prospectId,
    choices: {
      workoutFocus: input.workoutFocus,
      interviewRole: input.interviewRole,
      ...(priorityOption === undefined ? {} : { priority: priorityOption.id }),
      ...(showcase === null ? {} : { showcase: showcase.selection }),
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
    ...(priorityOption === undefined
      ? {}
      : {
          agentPriority: {
            id: priorityOption.id,
            label: priorityOption.label,
            note: priorityOption.note,
          },
        }),
    ...(showcase === null ? {} : { showcase: showcase.result }),
  };
}

/** Rejects accidentally applying a persisted assessment to another build. */
export function assertHoopLegacyPreDraftProspect(
  report: HoopLegacyPreDraftReport,
  prospect: HoopLegacyProspect,
): void {
  // Persisted reports are runtime data even though the type pins the current
  // version, so widen before comparing to reject an older rules receipt.
  const rulesVersion: string = report.rulesVersion;
  if (rulesVersion !== HOOP_LEGACY_PRE_DRAFT_RULES_VERSION) {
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

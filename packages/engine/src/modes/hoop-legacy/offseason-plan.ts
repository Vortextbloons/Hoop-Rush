import {
  HOOP_LEGACY_OFFSEASON_PLAN_CATALOG_VERSION,
  canPlay,
  type FullCourtAvailabilityEntry,
  type HoopLegacyCareerRole,
  type HoopLegacyOffseasonPlanId,
  type HoopLegacyOffseasonPlanSelection,
  type HoopLegacyPlayerTotals,
  type Position,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  hoopLegacyOverallOf,
  resolveHoopLegacyPrimaryPosition,
  type HoopLegacyRatingKey,
} from './prospect.ts';

export { HOOP_LEGACY_OFFSEASON_PLAN_CATALOG_VERSION };
export type { HoopLegacyOffseasonPlanId, HoopLegacyOffseasonPlanSelection };

/**
 * One named way to spend the summer. The catalog is versioned in data
 * contracts so a saved outcome keeps the wording and targets it recorded.
 */
export interface HoopLegacyOffseasonPlanDefinition {
  readonly planId: HoopLegacyOffseasonPlanId;
  readonly label: string;
  readonly summary: string;
  readonly roleRationale: string;
  readonly tradeoff: string;
  readonly targetedSkills: readonly HoopLegacyRatingKey[];
  /** Deliberate focused blocks; recovery spends none of them. */
  readonly trainingSessions: number;
  /** Scales ordinary age/role-driven growth through the summer. */
  readonly growthMultiplier: number;
  /** Days of injury time recovered before the next season opens. */
  readonly recoveryDays: number;
}

const RUN_SECOND_UNIT: HoopLegacyOffseasonPlanDefinition = {
  planId: 'run-the-second-unit',
  label: 'Run the Second Unit',
  summary: 'Live dribble reads for an open backup initiator job.',
  roleRationale:
    'The second unit needs someone who can handle pressure, make the next pass, and run pick-and-roll reads.',
  tradeoff: 'Less summer time for catch-and-shoot spacing or point-of-attack defense.',
  targetedSkills: ['ballHandling', 'passing', 'offensiveIq'],
  trainingSessions: 2,
  growthMultiplier: 1,
  recoveryDays: 0,
};

const EARN_CLOSING_SPOT: HoopLegacyOffseasonPlanDefinition = {
  planId: 'earn-a-closing-spot',
  label: 'Earn a Closing Spot',
  summary: 'Catch-and-shoot threes and perimeter stops for late-game minutes.',
  roleRationale:
    'Closing minutes come from spacing the floor and holding up on the perimeter next to the lead guard.',
  tradeoff: 'Less work as a primary creator with the ball in your hands.',
  targetedSkills: ['threePoint', 'perimeterDefense', 'defensiveIq'],
  trainingSessions: 2,
  growthMultiplier: 1,
  recoveryDays: 0,
};

const GET_LEGS_BACK: HoopLegacyOffseasonPlanDefinition = {
  planId: 'get-your-legs-back',
  label: 'Get Your Legs Back',
  summary: 'Treatment, conditioning, and a controlled return to the floor.',
  roleRationale:
    'An injury or a heavy workload needs the summer for recovery before skill work can stack.',
  tradeoff: 'No focused skill block, so growth leans on natural development.',
  targetedSkills: [],
  trainingSessions: 0,
  growthMultiplier: 0.35,
  recoveryDays: 42,
};

const CUSTOM: HoopLegacyOffseasonPlanDefinition = {
  planId: 'custom',
  label: 'Custom Plan',
  summary: 'Choose one to three individual skills within the same training limits.',
  roleRationale: 'Build the summer around the skills your role actually asks for.',
  tradeoff: 'A split focus buys one deliberate block instead of a named plan’s two.',
  targetedSkills: [],
  trainingSessions: 1,
  growthMultiplier: 1,
  recoveryDays: 0,
};

export const HOOP_LEGACY_OFFSEASON_PLAN_CATALOG: Readonly<
  Record<HoopLegacyOffseasonPlanId, HoopLegacyOffseasonPlanDefinition>
> = Object.freeze({
  'run-the-second-unit': RUN_SECOND_UNIT,
  'earn-a-closing-spot': EARN_CLOSING_SPOT,
  'get-your-legs-back': GET_LEGS_BACK,
  custom: CUSTOM,
});

export interface HoopLegacyOffseasonPlanEffect {
  readonly selection: HoopLegacyOffseasonPlanSelection;
  readonly definition: HoopLegacyOffseasonPlanDefinition;
  readonly focusSkills: readonly HoopLegacyRatingKey[];
  readonly trainingSessions: number;
  readonly growthMultiplier: number;
  readonly recoveryDays: number;
}

/** Resolves the selected plan into the exact targets and limits it applies. */
export function resolveHoopLegacyOffseasonPlan(
  selection: HoopLegacyOffseasonPlanSelection,
): HoopLegacyOffseasonPlanEffect {
  const definition = HOOP_LEGACY_OFFSEASON_PLAN_CATALOG[selection.planId];
  const focusSkills =
    selection.planId === 'custom' ? (selection.focus ?? []) : definition.targetedSkills;
  if (selection.planId === 'custom' && focusSkills.length === 0) {
    throw new Error('hoop legacy: a custom offseason plan needs at least one skill');
  }
  return {
    selection,
    definition,
    focusSkills,
    trainingSessions: definition.trainingSessions,
    growthMultiplier: definition.growthMultiplier,
    recoveryDays: definition.recoveryDays,
  };
}

export interface HoopLegacyOffseasonPlanContext {
  readonly player: SimulationPlayer;
  /**
   * The athlete's explicit saved primary position. Validated against the
   * player's playable set; absent or not playable keeps the legacy fallback
   * (the first canonical playable position).
   */
  readonly primaryPosition?: Position;
  readonly age: number;
  readonly role: HoopLegacyCareerRole | null;
  /** Availability carried into the offseason review. */
  readonly availability?: FullCourtAvailabilityEntry;
  /** Days the player is still projected to miss; zero when healthy. */
  readonly injuryDaysRemaining?: number;
  readonly developmentCaps?: Readonly<Partial<Record<HoopLegacyRatingKey, number>>>;
  readonly bankedDevelopmentPoints?: number;
  /** Completed-season totals, used for the review's minutes context. */
  readonly seasonStats?: HoopLegacyPlayerTotals;
  /** The rest of the controlled athlete's team, for the depth chart read. */
  readonly teamRoster: readonly SimulationPlayer[];
}

export interface HoopLegacyOffseasonPlanSkillProjection {
  readonly rating: HoopLegacyRatingKey;
  readonly current: number;
  readonly cap: number;
  readonly headroom: number;
}

export interface HoopLegacyOffseasonPlanProjection {
  readonly planId: HoopLegacyOffseasonPlanId;
  readonly label: string;
  readonly summary: string;
  readonly targetedSkills: readonly HoopLegacyOffseasonPlanSkillProjection[];
  readonly roleRationale: string;
  readonly tradeoff: string;
  readonly recoveryDays: number;
  /** Estimated rating points, not a guarantee. */
  readonly projectedGrowth: number;
  readonly recommended: boolean;
}

function capOf(
  caps: Readonly<Partial<Record<HoopLegacyRatingKey, number>>> | undefined,
  rating: HoopLegacyRatingKey,
): number {
  return caps?.[rating] ?? 100;
}

function skillProjections(
  player: SimulationPlayer,
  caps: Readonly<Partial<Record<HoopLegacyRatingKey, number>>> | undefined,
  skills: readonly HoopLegacyRatingKey[],
): HoopLegacyOffseasonPlanSkillProjection[] {
  return skills.map((rating) => {
    const current = player.ratings[rating];
    const cap = capOf(caps, rating);
    return { rating, current, cap, headroom: Math.max(0, cap - current) };
  });
}

function overallOf(player: SimulationPlayer): number {
  return hoopLegacyOverallOf(player.ratings, player.positions);
}

function playersAheadAt(
  roster: readonly SimulationPlayer[],
  player: SimulationPlayer,
  position: SimulationPlayer['positions'][number],
): number {
  const overall = overallOf(player);
  return roster.filter(
    (candidate) =>
      candidate.playerId !== player.playerId &&
      canPlay(candidate.positions, position) &&
      overallOf(candidate) > overall,
  ).length;
}

function hasEstablishedLeadGuard(
  roster: readonly SimulationPlayer[],
  player: SimulationPlayer,
): boolean {
  const overall = overallOf(player);
  return roster.some(
    (candidate) =>
      candidate.playerId !== player.playerId &&
      canPlay(candidate.positions, 'PG') &&
      (candidate.ratings.passing >= 78 || candidate.ratings.ballHandling >= 82) &&
      overallOf(candidate) >= Math.max(overall, 68),
  );
}

function needsSpacing(roster: readonly SimulationPlayer[]): boolean {
  return roster.filter((candidate) => candidate.ratings.threePoint >= 72).length < 3;
}

function minutesContext(context: HoopLegacyOffseasonPlanContext): string {
  const stats = context.seasonStats;
  const games = stats?.gamesPlayed ?? 0;
  const minutes = context.role?.minutesPerGame;
  if (minutes !== undefined) return `${minutes.toFixed(1)} minutes per game`;
  if (games > 0 && stats !== undefined) {
    return `${(stats.seconds / 60 / games).toFixed(1)} minutes per game`;
  }
  return 'limited rotation minutes';
}

/**
 * Builds the context-driven plan choices shown in the offseason review. It is
 * pure and only reads current effective ratings, caps, health, role, and depth,
 * so a caller can compare two saved contexts without simulating a season.
 */
export function projectHoopLegacyOffseasonPlans(
  context: HoopLegacyOffseasonPlanContext,
): readonly HoopLegacyOffseasonPlanProjection[] {
  const player = context.player;
  const primary =
    resolveHoopLegacyPrimaryPosition(player.positions, context.primaryPosition) ?? 'SF';
  const guard = primary === 'PG' || primary === 'SG';
  const injured =
    context.availability?.available === false || (context.injuryDaysRemaining ?? 0) > 0;
  const ahead = playersAheadAt(context.teamRoster, player, primary);
  const leadGuard = hasEstablishedLeadGuard(context.teamRoster, player);
  const spacing = needsSpacing(context.teamRoster);
  const minutes = minutesContext(context);

  const secondUnitRecommended = !injured && guard && !leadGuard && ahead <= 1;
  // When creation is not the opening, spacing and perimeter stops are the
  // credible route to minutes for every position.
  const closingRecommended = !injured && !secondUnitRecommended;
  const recoveryRecommended = injured;

  const options: HoopLegacyOffseasonPlanProjection[] = [];

  for (const definition of Object.values(HOOP_LEGACY_OFFSEASON_PLAN_CATALOG)) {
    const targetedSkills = skillProjections(
      player,
      context.developmentCaps,
      definition.targetedSkills,
    );
    const headroom = targetedSkills.reduce((total, skill) => total + skill.headroom, 0);
    const projectedGrowth =
      definition.planId === 'get-your-legs-back'
        ? 0
        : Math.min(headroom, definition.trainingSessions * 2);
    let roleRationale = definition.roleRationale;
    if (definition.planId === 'run-the-second-unit') {
      roleRationale = `${definition.roleRationale} ${
        ahead <= 1
          ? 'Only one player is clearly ahead of you'
          : `${String(ahead)} players are ahead of you`
      } at ${primary}, and you played ${minutes} last season.`;
    } else if (definition.planId === 'earn-a-closing-spot') {
      roleRationale = `${definition.roleRationale} ${
        leadGuard ? 'The team already has a lead guard' : 'The rotation lacks a settled creator'
      }${spacing ? ', and it needs more shooting' : ''}.`;
    } else if (definition.planId === 'get-your-legs-back') {
      roleRationale = injured
        ? `${definition.roleRationale} You are projected to miss ${String(
            context.injuryDaysRemaining ?? 0,
          )} more days, so recovery owns the summer.`
        : `${definition.roleRationale} With no injury on file, this is a maintenance summer.`;
    } else {
      roleRationale = `${definition.roleRationale} You played ${minutes} last season.`;
    }
    options.push({
      planId: definition.planId,
      label: definition.label,
      summary: definition.summary,
      targetedSkills,
      roleRationale,
      tradeoff: definition.tradeoff,
      recoveryDays: definition.recoveryDays,
      projectedGrowth,
      recommended:
        (definition.planId === 'run-the-second-unit' && secondUnitRecommended) ||
        (definition.planId === 'earn-a-closing-spot' && closingRecommended) ||
        (definition.planId === 'get-your-legs-back' && recoveryRecommended),
    });
  }

  return options;
}

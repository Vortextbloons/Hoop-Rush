import type {
  FranchisePrepId,
  FranchiseSchemeId,
  FranchiseStaffMember,
  FranchiseTimeline,
  UniversePlayer,
  UniverseState,
} from '@hoop-rush/data-contracts';
import { chooseCoachingIdentity, createCoachingGameExperiment, type CoachingIdentity, type TeamCoachingState } from './systems/coaching.ts';
import type { UniverseRuntimeGameExperiment } from './runtime-hooks.ts';
import { initialSchemeFitState, teamSchemeFit } from './systems/schemes.ts';
import { clamp, compareIds } from './systems/util.ts';

/**
 * The five validated on-court systems exposed in the Hot Seat War Room.
 * Modern Developmental remains a developmental option for staff-driven AI
 * systems; the shipped game plan exposes the same five identities users pick from.
 */
export const UNIVERSE_GAME_PLAN_SCHEMES = ['pace-and-space', 'grit-and-grind', 'heliocentric', 'motion-read-react', 'inside-out'] as const;
export type UniverseGamePlanSchemeId = (typeof UNIVERSE_GAME_PLAN_SCHEMES)[number];

export const UNIVERSE_GAME_PLAN_PREPS = [
  'blitz-the-alpha',
  'stay-home-on-shooters',
  'pack-the-paint',
  'attack-weak-link',
] as const satisfies readonly FranchisePrepId[];

function rosterForTeam(state: UniverseState, teamId: string): UniversePlayer[] {
  return state.players.filter((player) => player.teamId === teamId).sort((left, right) => compareIds(left.playerId, right.playerId));
}

function rosterStrength(roster: readonly UniversePlayer[]): number {
  const top = [...roster]
    .map((player) => player.summaryRatings.overallRating)
    .sort((left, right) => right - left)
    .slice(0, 8);
  if (top.length === 0) return 60;
  return top.reduce((sum, value) => sum + value, 0) / top.length;
}

/** Best-fit validated scheme for a roster; deterministic tie-break by id. */
export function recommendedUniverseScheme(roster: readonly UniversePlayer[]): UniverseGamePlanSchemeId {
  let best: UniverseGamePlanSchemeId = 'pace-and-space';
  let bestFit = -1;
  for (const schemeId of UNIVERSE_GAME_PLAN_SCHEMES) {
    const fit = teamSchemeFit(roster, schemeId).fit;
    if (fit > bestFit) {
      bestFit = fit;
      best = schemeId;
    }
  }
  return best;
}

interface GamePlanCacheEntry {
  readonly signature: string;
  readonly rankedTeams: Array<{ readonly teamId: string; readonly strength: number }>;
  readonly timelines: Map<string, FranchiseTimeline>;
  readonly identities: Map<string, CoachingIdentity>;
  readonly schemes: Map<string, FranchiseSchemeId>;
  readonly coaching: Map<string, TeamCoachingState>;
}

const gamePlanCache = new WeakMap<UniverseState, GamePlanCacheEntry>();

const gamePlanObjectIds = new WeakMap<object, number>();
let nextGamePlanObjectId = 1;

function gamePlanObjectId(value: object): number {
  const existing = gamePlanObjectIds.get(value);
  if (existing !== undefined) return existing;
  const id = nextGamePlanObjectId;
  nextGamePlanObjectId += 1;
  gamePlanObjectIds.set(value, id);
  return id;
}

/**
 * Cache key for the derived game-plan tables. Ratings/tendencies are only
 * ever replaced wholesale (progression, injury wear), never mutated field
 * by field, so object identity plus the primitive fields that do mutate in
 * place (team, age, overall) detects every change the old field-by-field
 * string caught — without rebuilding a 300-player string on every call.
 */
function gamePlanSignature(state: UniverseState): string {
  let hash = 0x811c9dc5;
  const mix = (value: number): void => {
    hash ^= value;
    hash = Math.imul(hash, 0x01000193);
  };
  const mixText = (text: string): void => {
    for (let index = 0; index < text.length; index += 1) mix(text.charCodeAt(index));
    mix(0x2c);
  };
  mix(state.revision);
  mix(state.seasonYear);
  mixText(state.userTeamId);
  mixText(state.coaching.schemeId ?? '');
  mix(state.teams.length);
  mix(state.players.length);
  for (const player of state.players) {
    mix(gamePlanObjectId(player.detailedRatings));
    mix(gamePlanObjectId(player.tendencies));
    mix(gamePlanObjectId(player.summaryRatings));
    mix(gamePlanObjectId(player.positions));
    mixText(player.teamId);
    mix(player.age * 131 + Math.round(player.summaryRatings.overallRating * 1000));
  }
  return `${String(state.revision)}|${String(hash >>> 0)}`;
}

function gamePlanCacheFor(state: UniverseState): GamePlanCacheEntry {
  const signature = gamePlanSignature(state);
  const cached = gamePlanCache.get(state);
  if (cached !== undefined && cached.signature === signature) return cached;
  const rankedTeams = state.teams
    .map((team) => ({ teamId: team.teamId, strength: rosterStrength(rosterForTeam(state, team.teamId)) }))
    .sort((left, right) => right.strength - left.strength || compareIds(left.teamId, right.teamId));
  const next: GamePlanCacheEntry = {
    signature,
    rankedTeams,
    timelines: new Map(),
    identities: new Map(),
    schemes: new Map(),
    coaching: new Map(),
  };
  gamePlanCache.set(state, next);
  return next;
}

export function universeCpuTimelineForTeam(state: UniverseState, teamId: string): FranchiseTimeline {
  const cache = gamePlanCacheFor(state);
  const cached = cache.timelines.get(teamId);
  if (cached !== undefined) return cached;
  const index = Math.max(
    0,
    cache.rankedTeams.findIndex((entry) => entry.teamId === teamId),
  );
  const percentile = cache.rankedTeams.length <= 1 ? 0.5 : index / (cache.rankedTeams.length - 1);
  const timeline: FranchiseTimeline =
    percentile <= 0.18
      ? 'all-in-contender'
      : percentile <= 0.42
        ? 'playoff-hopeful'
        : percentile <= 0.65
          ? 'stuck-in-the-middle'
          : percentile <= 0.85
            ? 'soft-retool'
            : 'full-tank';
  cache.timelines.set(teamId, timeline);
  return timeline;
}

function headCoachForState(state: UniverseState, teamId: string): FranchiseStaffMember | null {
  const team = state.franchiseSystems?.staff?.teams.find((entry) => entry.teamId === teamId);
  return team?.staff['head-coach'] ?? null;
}

function staffPrepBonusForState(state: UniverseState, teamId: string): { readonly prepSkillDelta: number; readonly leverIqDelta: number } {
  const team = state.franchiseSystems?.staff?.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) return { prepSkillDelta: 0, leverIqDelta: 0 };
  const assistant = team.staff['assistant-coach'];
  const scout = team.staff.scout;
  return {
    prepSkillDelta: Math.round(((assistant?.attributes.tactics ?? 50) - 55) * 0.16 + ((scout?.attributes.scouting ?? 50) - 55) * 0.08),
    leverIqDelta: Math.round(((assistant?.attributes.tactics ?? 50) - 55) * 0.08),
  };
}

function coachSchemeLevelFor(head: FranchiseStaffMember | null, schemeId: FranchiseSchemeId): number {
  if (head === null || head.preferredScheme !== schemeId) return 0;
  const blend = head.attributes.tactics * 0.6 + head.attributes.adaptability * 0.4;
  return clamp(Math.round((blend - 50) * 0.35), -12, 12);
}

export function universeCoachingIdentityFor(state: UniverseState, teamId: string): CoachingIdentity {
  const cache = gamePlanCacheFor(state);
  const cached = cache.identities.get(teamId);
  if (cached !== undefined) return cached;
  const head = headCoachForState(state, teamId);
  let identity: CoachingIdentity;
  if (teamId === state.userTeamId && head === null) {
    identity = {
      label: 'Your coaching staff',
      archetype: 'steady-hand',
      personality: 'Player-coach',
      prepSkill: 64,
      leverIq: 68,
      closingTightness: 72,
      experimentation: 0.18,
      ego: 45,
      preferredScheme: state.coaching.schemeId ?? null,
      staffId: null,
    };
  } else {
    identity = chooseCoachingIdentity({ teamId, timeline: universeCpuTimelineForTeam(state, teamId), staff: head });
    if (teamId === state.userTeamId && state.coaching.schemeId !== undefined) {
      identity = { ...identity, preferredScheme: state.coaching.schemeId };
    }
  }
  const bonus = staffPrepBonusForState(state, teamId);
  if (bonus.prepSkillDelta === 0 && bonus.leverIqDelta === 0) {
    cache.identities.set(teamId, identity);
    return identity;
  }
  const adjusted: CoachingIdentity = {
    ...identity,
    prepSkill: clamp(identity.prepSkill + bonus.prepSkillDelta, 0, 100),
    leverIq: clamp(identity.leverIq + bonus.leverIqDelta, 0, 100),
  };
  cache.identities.set(teamId, adjusted);
  return adjusted;
}

/** Resolve the scheme a team will actually run next game. */
export function universeTeamSchemeFor(state: UniverseState, teamId: string): FranchiseSchemeId {
  if (teamId === state.userTeamId && state.coaching.schemeId !== undefined) {
    return state.coaching.schemeId;
  }
  const cache = gamePlanCacheFor(state);
  const cached = cache.schemes.get(teamId);
  if (cached !== undefined) return cached;
  const roster = rosterForTeam(state, teamId);
  const recommended = recommendedUniverseScheme(roster);
  let scheme: FranchiseSchemeId = recommended;
  if (teamId !== state.userTeamId) {
    const preferred = headCoachForState(state, teamId)?.preferredScheme ?? null;
    if (preferred !== null && (UNIVERSE_GAME_PLAN_SCHEMES as readonly string[]).includes(preferred)) {
      scheme = preferred as UniverseGamePlanSchemeId;
    }
  }
  cache.schemes.set(teamId, scheme);
  return scheme;
}

export function universeTeamSchemeFitFor(
  state: UniverseState,
  teamId: string,
): { readonly schemeId: FranchiseSchemeId; readonly fit: number } {
  const roster = rosterForTeam(state, teamId);
  const schemeId = universeTeamSchemeFor(state, teamId);
  const head = headCoachForState(state, teamId);
  return { schemeId, fit: teamSchemeFit(roster, schemeId, { coachSchemeLevel: coachSchemeLevelFor(head, schemeId) }).fit };
}

/** Build the team coaching setup used by both the game sim and War Room preview. */
export function universeTeamCoachingFor(state: UniverseState, teamId: string): TeamCoachingState {
  const cache = gamePlanCacheFor(state);
  const cached = cache.coaching.get(teamId);
  if (cached !== undefined) return cached;
  const roster = rosterForTeam(state, teamId);
  const identity = universeCoachingIdentityFor(state, teamId);
  const schemeId = universeTeamSchemeFor(state, teamId);
  const head = headCoachForState(state, teamId);
  const coachSchemeLevel = coachSchemeLevelFor(head, schemeId);
  const fit = initialSchemeFitState(teamId, schemeId, roster, state.seasonYear, coachSchemeLevel);
  const reason =
    teamId === state.userTeamId
      ? state.coaching.schemeId === undefined
        ? 'Recommended best fit; install a scheme in the War Room'
        : 'Installed from your War Room game plan'
      : head === null
        ? 'Opposing staff installed its best-fit system'
        : `Opposing staff installed ${identity.label}`;
  const coaching: TeamCoachingState = { teamId, schemeId, reason, identity, fit, coachSchemeLevel };
  cache.coaching.set(teamId, coaching);
  return coaching;
}

/** Single builder for the coaching game experiment shared by runtime and game sim. */
export function createUniverseCoachingExperiment(input: {
  readonly state: UniverseState;
  readonly descriptor: Parameters<typeof createCoachingGameExperiment>[0]['descriptor'] & {
    readonly homeTeamId: string;
    readonly awayTeamId: string;
  };
  readonly seed: Parameters<typeof createCoachingGameExperiment>[0]['seed'];
  readonly gameNumber: number;
  readonly emit: Parameters<typeof createCoachingGameExperiment>[0]['emit'];
  readonly stats: Parameters<typeof createCoachingGameExperiment>[0]['stats'];
}): UniverseRuntimeGameExperiment {
  const { state, descriptor } = input;
  const prepId = state.coaching.prepId;
  return createCoachingGameExperiment({
    state,
    descriptor: input.descriptor,
    seed: input.seed,
    gameNumber: input.gameNumber,
    homeTeamId: descriptor.homeTeamId,
    awayTeamId: descriptor.awayTeamId,
    homeCoaching: universeTeamCoachingFor(state, descriptor.homeTeamId),
    awayCoaching: universeTeamCoachingFor(state, descriptor.awayTeamId),
    ...(prepId !== undefined && descriptor.homeTeamId === state.userTeamId ? { homePrepId: prepId } : {}),
    ...(prepId !== undefined && descriptor.awayTeamId === state.userTeamId ? { awayPrepId: prepId } : {}),
    emit: input.emit,
    stats: input.stats,
  });
}

/** True once a save has opted into the scheme/prep plan. Legacy saves stay baseline. */
export function universeGamePlanIsActive(state: UniverseState): boolean {
  return state.coaching.schemeId !== undefined || state.coaching.prepId !== undefined;
}

/**
 * Whether the coaching game experiment (per-team schemes, prep, closing
 * lineups) should shape a given game. Saves with a user plan run it for
 * every game. Legacy saves (created before the plan existed, so the user
 * has made no scheme choice) still run it for CPU-vs-CPU games: every AI
 * staff installs its preferred system, so the league the user reads in
 * standings and leaders has real style variance instead of identical
 * baseline basketball. The user's own games stay baseline until they pick
 * a plan in the War Room, preserving their untouched seeded results.
 */
export function universeCoachingExperimentApplies(state: UniverseState, homeTeamId: string, awayTeamId: string): boolean {
  if (universeGamePlanIsActive(state)) return true;
  return homeTeamId !== state.userTeamId && awayTeamId !== state.userTeamId;
}

/** The user's selected prep for the next game, if they chose one explicitly. */

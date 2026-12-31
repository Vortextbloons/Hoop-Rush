import type {
  FranchisePrepId,
  FranchiseSchemeId,
  FranchiseStaffMember,
  FranchiseTimeline,
  UniversePlayer,
  UniverseSchemeFitState,
  UniverseState,
} from '@hoop-rush/data-contracts';
import { chooseCoachingIdentity, createCoachingGameExperiment, type CoachingIdentity, type TeamCoachingState } from './systems/coaching.ts';
import type { UniverseRuntimeGameExperiment } from './runtime-hooks.ts';
import { growSchemeFit, initialSchemeFitState, teamSchemeFit } from './systems/schemes.ts';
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

/**
 * Staff's scheme pick for a team: the same roster-fit read, but the head
 * coach's own system carries its coach-level bonus into the fit — a staff
 * that has drilled one scheme for years should not be handed the raw
 * roster-math winner when its own system is nearly as good a fit. With no
 * staff snapshot this is exactly `recommendedUniverseScheme`.
 */
export function recommendedUniverseSchemeForStaff(state: UniverseState, teamId: string): UniverseGamePlanSchemeId {
  const roster = rosterForTeam(state, teamId);
  const head = headCoachForState(state, teamId);
  let best: UniverseGamePlanSchemeId = 'pace-and-space';
  let bestFit = -1;
  for (const schemeId of UNIVERSE_GAME_PLAN_SCHEMES) {
    const fit = teamSchemeFit(roster, schemeId, { coachSchemeLevel: coachSchemeLevelFor(head, schemeId) }).fit;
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
const gamePlanSignatureMemo = new WeakMap<UniverseState, { readonly cheap: string; readonly signature: string }>();
let latestGamePlanCache: GamePlanCacheEntry | null = null;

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
interface GamePlanPlayerToken {
  readonly teamId: string;
  readonly age: number;
  readonly potentialOverall: number;
  readonly overallRating: number;
  readonly detailedRatings: UniverseState['players'][number]['detailedRatings'];
  readonly tendencies: UniverseState['players'][number]['tendencies'];
  readonly positions: UniverseState['players'][number]['positions']['playable'];
  readonly anchors: UniverseState['players'][number]['anchors'];
  readonly anchorsMpg: number | undefined;
  readonly staminaMpg: number;
  readonly h1: number;
  readonly h2: number;
}

const gamePlanPlayerTokens = new WeakMap<UniverseState['players'][number], GamePlanPlayerToken>();

function gamePlanPlayerToken(player: UniverseState['players'][number]): GamePlanPlayerToken {
  const anchorsMpg = player.anchors?.minutesPerGame;
  const staminaMpg = player.stamina.historicalMpg;
  const cached = gamePlanPlayerTokens.get(player);
  if (
    cached !== undefined &&
    cached.teamId === player.teamId &&
    cached.age === player.age &&
    cached.potentialOverall === player.potentialOverall &&
    cached.overallRating === player.summaryRatings.overallRating &&
    cached.detailedRatings === player.detailedRatings &&
    cached.tendencies === player.tendencies &&
    cached.positions === player.positions.playable &&
    cached.anchors === player.anchors &&
    cached.anchorsMpg === anchorsMpg &&
    cached.staminaMpg === staminaMpg
  ) {
    return cached;
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const mix = (value: number): void => {
    h1 ^= value;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= value + 0x9e3779b9;
    h2 = Math.imul(h2 ^ (h2 >>> 15), 0x85ebca6b);
  };
  const mixText = (text: string): void => {
    for (let index = 0; index < text.length; index += 1) mix(text.charCodeAt(index));
    mix(0x2c);
  };
  const mixNumber = (value: number | null | undefined): void => {
    if (value === null || value === undefined) {
      mix(0x7fffffff);
      return;
    }
    mixText(String(value));
  };
  const mixRecord = (record: Record<string, number | undefined> | undefined): void => {
    if (record === undefined) {
      mix(0);
      return;
    }
    for (const key in record) {
      mixText(key);
      mixNumber(record[key]);
    }
    mix(0x3b);
  };
  mixText(player.playerId);
  mixText(player.teamId);
  mixNumber(player.age);
  mixNumber(player.potentialOverall);
  mixNumber(player.summaryRatings.overallRating);
  mixNumber(anchorsMpg);
  mixNumber(staminaMpg);
  mixText(player.positions.playable.join(''));
  mixRecord(player.detailedRatings as unknown as Record<string, number | undefined>);
  mixRecord(player.tendencies as unknown as Record<string, number | undefined>);
  const token: GamePlanPlayerToken = {
    teamId: player.teamId,
    age: player.age,
    potentialOverall: player.potentialOverall,
    overallRating: player.summaryRatings.overallRating,
    detailedRatings: player.detailedRatings,
    tendencies: player.tendencies,
    positions: player.positions.playable,
    anchors: player.anchors,
    anchorsMpg,
    staminaMpg,
    h1: h1 >>> 0,
    h2: h2 >>> 0,
  };
  gamePlanPlayerTokens.set(player, token);
  return token;
}

function gamePlanSignature(state: UniverseState): string {
  const cheap = `${String(state.revision)}|${String(gamePlanObjectId(state.players))}|${String(state.players.length)}|${String(gamePlanObjectId(state.teams))}|${String(state.teams.length)}|${String(state.leagueTransactions.length)}|${String(state.injuryEvents.length)}|${String(state.seasonYear)}|${gamePlanObjectId(state.coaching.schemeFitByTeam ?? state.players)}`;
  const memo = gamePlanSignatureMemo.get(state);
  if (memo !== undefined && memo.cheap === cheap) return memo.signature;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const mix = (value: number): void => {
    h1 ^= value;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= value + 0x9e3779b9;
    h2 = Math.imul(h2 ^ (h2 >>> 15), 0x85ebca6b);
  };
  const mixText = (text: string): void => {
    for (let index = 0; index < text.length; index += 1) mix(text.charCodeAt(index));
    mix(0x2c);
  };
  const mixNumber = (value: number | null | undefined): void => {
    if (value === null || value === undefined) {
      mix(0x7fffffff);
      return;
    }
    mixText(String(value));
  };
  const mixRecord = (record: Record<string, number | undefined> | undefined): void => {
    if (record === undefined) {
      mix(0);
      return;
    }
    for (const key in record) {
      mixText(key);
      mixNumber(record[key]);
    }
    mix(0x3b);
  };
  mix(state.seasonYear);
  mixText(state.userTeamId);
  mixText(state.coaching.schemeId ?? '');
  if (state.coaching.schemeFitByTeam !== undefined) {
    for (const teamFit of Object.values(state.coaching.schemeFitByTeam)) {
      mixText(teamFit.teamId);
      mixText(teamFit.schemeId);
      mixRecord(teamFit.fitByPlayer);
    }
  }
  for (const team of state.teams) mixText(team.teamId);
  mix(state.players.length);
  for (const player of state.players) {
    const token = gamePlanPlayerToken(player);
    mix(token.h1);
    mix(token.h2);
  }
  const staffTeams = state.franchiseSystems?.staff?.teams ?? [];
  mix(staffTeams.length);
  for (const teamStaff of staffTeams) {
    mixText(teamStaff.teamId);
    const head = teamStaff.staff['head-coach'];
    if (head !== null && head !== undefined) {
      mixText(head.staffId);
      mixText(head.displayName);
      mixText(head.personality);
      mixText(head.preferredScheme ?? '');
      mixNumber(head.attributes.tactics);
      mixNumber(head.attributes.adaptability);
      mixNumber(head.attributes.crunchIq);
      mixNumber(head.attributes.ego);
    }
    const assistant = teamStaff.staff['assistant-coach'];
    if (assistant !== null && assistant !== undefined) mixNumber(assistant.attributes.tactics);
    const scout = teamStaff.staff.scout;
    if (scout !== null && scout !== undefined) mixNumber(scout.attributes.scouting);
    mix(0x3b);
  }
  const signature = `${String(state.seasonYear)}|${h1 >>> 0}|${h2 >>> 0}`;
  gamePlanSignatureMemo.set(state, { cheap, signature });
  return signature;
}

function gamePlanCacheFor(state: UniverseState): GamePlanCacheEntry {
  const signature = gamePlanSignature(state);
  const cached = gamePlanCache.get(state);
  if (cached !== undefined && cached.signature === signature) return cached;
  if (latestGamePlanCache !== null && latestGamePlanCache.signature === signature) {
    gamePlanCache.set(state, latestGamePlanCache);
    return latestGamePlanCache;
  }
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
  latestGamePlanCache = next;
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
  const initialFit = initialSchemeFitState(teamId, schemeId, roster, state.seasonYear, coachSchemeLevel);
  // Persisted fit (grown each offseason) overlays the fresh roster read for
  // players still on the team; new arrivals start from the initial read.
  const persistedFit = state.coaching.schemeFitByTeam?.[teamId];
  const fit =
    persistedFit !== undefined && persistedFit.schemeId === schemeId
      ? { ...persistedFit, fitByPlayer: { ...initialFit.fitByPlayer, ...persistedFit.fitByPlayer } }
      : initialFit;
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

/**
 * Grow every team's persisted scheme fit at season rollover from the season
 * just played (actual MPG reps, youth, work ethic). Previously
 * `growSchemeFit` had no callers, so fit was a static roster read that
 * never improved no matter how long a core stayed in a system. Teams whose
 * scheme changed rebuild from the initial read, then grow from there.
 */
export function growUniverseSchemeFits(input: {
  readonly state: UniverseState;
  readonly seasonYear: number;
  readonly minutesByPlayer: Readonly<Record<string, number>>;
}): void {
  const { state, seasonYear, minutesByPlayer } = input;
  const next: Record<string, UniverseSchemeFitState> = { ...(state.coaching.schemeFitByTeam ?? {}) };
  for (const team of state.teams) {
    const teamId = team.teamId;
    const roster = rosterForTeam(state, teamId);
    if (roster.length === 0) continue;
    const schemeId = universeTeamSchemeFor(state, teamId);
    const head = headCoachForState(state, teamId);
    const coachSchemeLevel = coachSchemeLevelFor(head, schemeId);
    const persisted = next[teamId];
    const current =
      persisted !== undefined && persisted.schemeId === schemeId
        ? persisted
        : initialSchemeFitState(teamId, schemeId, roster, seasonYear - 1, coachSchemeLevel);
    const grown = growSchemeFit(current, roster, {
      seasonYear,
      minutesByPlayer,
      ...(head?.attributes.development === undefined ? {} : { coachDevelopment: head.attributes.development }),
    });
    next[teamId] = grown.state as UniverseSchemeFitState;
  }
  state.coaching = { ...state.coaching, schemeFitByTeam: next };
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

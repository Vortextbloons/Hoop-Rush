import type {
  FranchisePrepId,
  FranchiseSchemeId,
  FranchiseStaffMember,
  FranchiseTimeline,
  HotSeatPlayer,
  HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  chooseCoachingIdentity,
  type CoachingIdentity,
  type TeamCoachingState,
} from '../../franchise/coaching.ts';
import { initialSchemeFitState, teamSchemeFit } from '../../franchise/schemes.ts';
import { clamp, compareIds } from '../../franchise/util.ts';

/**
 * The five validated on-court systems exposed in the Hot Seat War Room.
 * Modern Developmental remains a developmental option for staff-driven AI
 * systems; the shipped game plan exposes the same five identities users pick from.
 */
export const HOT_SEAT_GAME_PLAN_SCHEMES = [
  'pace-and-space',
  'grit-and-grind',
  'heliocentric',
  'motion-read-react',
  'inside-out',
] as const;
export type HotSeatGamePlanSchemeId = (typeof HOT_SEAT_GAME_PLAN_SCHEMES)[number];

export const HOT_SEAT_GAME_PLAN_PREPS = [
  'blitz-the-alpha',
  'stay-home-on-shooters',
  'pack-the-paint',
  'attack-weak-link',
] as const satisfies readonly FranchisePrepId[];

function rosterForTeam(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
}

function rosterStrength(roster: readonly HotSeatPlayer[]): number {
  const top = [...roster]
    .map((player) => player.summaryRatings.overallRating)
    .sort((left, right) => right - left)
    .slice(0, 8);
  if (top.length === 0) return 60;
  return top.reduce((sum, value) => sum + value, 0) / top.length;
}

/** Best-fit validated scheme for a roster; deterministic tie-break by id. */
export function recommendedHotSeatScheme(
  roster: readonly HotSeatPlayer[],
): HotSeatGamePlanSchemeId {
  let best: HotSeatGamePlanSchemeId = 'pace-and-space';
  let bestFit = -1;
  for (const schemeId of HOT_SEAT_GAME_PLAN_SCHEMES) {
    const fit = teamSchemeFit(roster, schemeId).fit;
    if (fit > bestFit) {
      bestFit = fit;
      best = schemeId;
    }
  }
  return best;
}

export function hotSeatCpuTimelineForTeam(
  state: HotSeatState,
  teamId: string,
): FranchiseTimeline {
  const ranked = state.teams
    .map((team) => ({
      teamId: team.teamId,
      strength: rosterStrength(rosterForTeam(state, team.teamId)),
    }))
    .sort((left, right) => right.strength - left.strength || compareIds(left.teamId, right.teamId));
  const index = Math.max(
    0,
    ranked.findIndex((entry) => entry.teamId === teamId),
  );
  const percentile = ranked.length <= 1 ? 0.5 : index / (ranked.length - 1);
  if (percentile <= 0.18) return 'all-in-contender';
  if (percentile <= 0.42) return 'playoff-hopeful';
  if (percentile <= 0.65) return 'stuck-in-the-middle';
  if (percentile <= 0.85) return 'soft-retool';
  return 'full-tank';
}

function headCoachForState(state: HotSeatState, teamId: string): FranchiseStaffMember | null {
  const team = state.franchiseSystems?.staff?.teams.find((entry) => entry.teamId === teamId);
  return team?.staff['head-coach'] ?? null;
}

function staffPrepBonusForState(
  state: HotSeatState,
  teamId: string,
): { readonly prepSkillDelta: number; readonly leverIqDelta: number } {
  const team = state.franchiseSystems?.staff?.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) return { prepSkillDelta: 0, leverIqDelta: 0 };
  const assistant = team.staff['assistant-coach'];
  const scout = team.staff.scout;
  return {
    prepSkillDelta: Math.round(
      ((assistant?.attributes.tactics ?? 50) - 55) * 0.16 +
        ((scout?.attributes.scouting ?? 50) - 55) * 0.08,
    ),
    leverIqDelta: Math.round(((assistant?.attributes.tactics ?? 50) - 55) * 0.08),
  };
}

function coachSchemeLevelFor(
  head: FranchiseStaffMember | null,
  schemeId: FranchiseSchemeId,
): number {
  if (head === null || head.preferredScheme !== schemeId) return 0;
  const blend = head.attributes.tactics * 0.6 + head.attributes.adaptability * 0.4;
  return clamp(Math.round((blend - 50) * 0.35), -12, 12);
}

export function hotSeatCoachingIdentityFor(state: HotSeatState, teamId: string): CoachingIdentity {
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
    identity = chooseCoachingIdentity({
      teamId,
      timeline: hotSeatCpuTimelineForTeam(state, teamId),
      staff: head,
    });
    if (teamId === state.userTeamId && state.coaching.schemeId !== undefined) {
      identity = { ...identity, preferredScheme: state.coaching.schemeId };
    }
  }
  const bonus = staffPrepBonusForState(state, teamId);
  if (bonus.prepSkillDelta === 0 && bonus.leverIqDelta === 0) return identity;
  return {
    ...identity,
    prepSkill: clamp(identity.prepSkill + bonus.prepSkillDelta, 0, 100),
    leverIq: clamp(identity.leverIq + bonus.leverIqDelta, 0, 100),
  };
}

/** Resolve the scheme a team will actually run next game. */
export function hotSeatTeamSchemeFor(state: HotSeatState, teamId: string): FranchiseSchemeId {
  if (teamId === state.userTeamId && state.coaching.schemeId !== undefined) {
    return state.coaching.schemeId;
  }
  const roster = rosterForTeam(state, teamId);
  const recommended = recommendedHotSeatScheme(roster);
  if (teamId !== state.userTeamId) {
    const preferred = headCoachForState(state, teamId)?.preferredScheme ?? null;
    if (
      preferred !== null &&
      (HOT_SEAT_GAME_PLAN_SCHEMES as readonly string[]).includes(preferred)
    ) {
      return preferred as HotSeatGamePlanSchemeId;
    }
  }
  return recommended;
}

export function hotSeatTeamSchemeFitFor(
  state: HotSeatState,
  teamId: string,
): { readonly schemeId: FranchiseSchemeId; readonly fit: number } {
  const roster = rosterForTeam(state, teamId);
  const schemeId = hotSeatTeamSchemeFor(state, teamId);
  const head = headCoachForState(state, teamId);
  return {
    schemeId,
    fit: teamSchemeFit(roster, schemeId, {
      coachSchemeLevel: coachSchemeLevelFor(head, schemeId),
    }).fit,
  };
}

/** Build the team coaching setup used by both the game sim and War Room preview. */
export function hotSeatTeamCoachingFor(state: HotSeatState, teamId: string): TeamCoachingState {
  const roster = rosterForTeam(state, teamId);
  const identity = hotSeatCoachingIdentityFor(state, teamId);
  const schemeId = hotSeatTeamSchemeFor(state, teamId);
  const head = headCoachForState(state, teamId);
  const coachSchemeLevel = coachSchemeLevelFor(head, schemeId);
  const fit = initialSchemeFitState(
    teamId,
    schemeId,
    roster,
    state.seasonYear,
    coachSchemeLevel,
  );
  const reason =
    teamId === state.userTeamId
      ? state.coaching.schemeId === undefined
        ? 'Recommended best fit; install a scheme in the War Room'
        : 'Installed from your War Room game plan'
      : head === null
        ? 'Opposing staff installed its best-fit system'
        : `Opposing staff installed ${identity.label}`;
  return {
    teamId,
    schemeId,
    reason,
    identity,
    fit,
    coachSchemeLevel,
  };
}

/** True once a save has opted into the scheme/prep plan. Legacy saves stay baseline. */
export function hotSeatGamePlanIsActive(state: HotSeatState): boolean {
  return state.coaching.schemeId !== undefined || state.coaching.prepId !== undefined;
}

/** The user's selected prep for the next game, if they chose one explicitly. */
export function hotSeatSelectedPrep(state: HotSeatState): FranchisePrepId | undefined {
  return state.coaching.prepId;
}

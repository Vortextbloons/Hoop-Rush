import type {
  FranchisePrepId,
  FranchiseSchemeId,
  FranchiseTimeline,
  HotSeatPlayer,
  HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  chooseCoachingIdentity,
  type CoachingIdentity,
  type TeamCoachingState,
} from '../../franchise-lab/coaching.ts';
import { initialSchemeFitState, teamSchemeFit } from '../../franchise-lab/schemes.ts';
import { compareIds } from '../../franchise-lab/util.ts';

/**
 * The five validated on-court systems exposed in the Hot Seat War Room.
 * Modern Developmental remains a franchise-lab experiment; the shipped game
 * plan uses the same five identities tested by the coaching lab.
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

function cpuTimelineForTeam(state: HotSeatState, teamId: string): FranchiseTimeline {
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

export function hotSeatCoachingIdentityFor(state: HotSeatState, teamId: string): CoachingIdentity {
  if (teamId === state.userTeamId) {
    return {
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
  }
  return chooseCoachingIdentity({
    teamId,
    timeline: cpuTimelineForTeam(state, teamId),
    staff: null,
  });
}

/** Resolve the scheme a team will actually run next game. */
export function hotSeatTeamSchemeFor(state: HotSeatState, teamId: string): FranchiseSchemeId {
  if (teamId === state.userTeamId && state.coaching.schemeId !== undefined) {
    return state.coaching.schemeId;
  }
  const roster = rosterForTeam(state, teamId);
  if (teamId === state.userTeamId) return recommendedHotSeatScheme(roster);
  return recommendedHotSeatScheme(roster);
}

export function hotSeatTeamSchemeFitFor(
  state: HotSeatState,
  teamId: string,
): { readonly schemeId: FranchiseSchemeId; readonly fit: number } {
  const roster = rosterForTeam(state, teamId);
  const schemeId = hotSeatTeamSchemeFor(state, teamId);
  return { schemeId, fit: teamSchemeFit(roster, schemeId).fit };
}

/** Build the team coaching setup used by both the game sim and War Room preview. */
export function hotSeatTeamCoachingFor(state: HotSeatState, teamId: string): TeamCoachingState {
  const roster = rosterForTeam(state, teamId);
  const identity = hotSeatCoachingIdentityFor(state, teamId);
  const schemeId = hotSeatTeamSchemeFor(state, teamId);
  const fit = initialSchemeFitState(teamId, schemeId, roster, state.seasonYear, 0);
  const reason =
    teamId === state.userTeamId
      ? state.coaching.schemeId === undefined
        ? 'Recommended best fit; install a scheme in the War Room'
        : 'Installed from your War Room game plan'
      : 'Opposing staff installed its best-fit system';
  return {
    teamId,
    schemeId,
    reason,
    identity,
    fit,
    coachSchemeLevel: 0,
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

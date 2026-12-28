import {
  FULL_COURT_MAX_DEFENSIVE_MATCHUPS,
  FULL_COURT_DEFAULT_TACTICS,
  type FullCourtDefensiveMatchups,
  type FullCourtOffensiveHierarchy,
  type FullCourtRotationPlanInput,
  type FullCourtTactics,
  type HoopLegacyApproachChoice,
  type HoopLegacyCareerRole,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { allocateSeconds, type FullCourtAvailabilityEntry } from '../full-court/rotation.ts';
import { deriveHoopLegacyTendencies } from './prospect.ts';
import { clamp } from '../../domain/math.ts';
import { playableSlotGroups } from '../../domain/positions.ts';

/**
 * Narrow pregame approach choices. Each one changes how the shared Full Court
 * rotation and preparation already works; none of them edits a player rating.
 */
export type HoopLegacyApproach = HoopLegacyApproachChoice;

export interface HoopLegacyControlledAthlete {
  readonly playerId: SimulationPlayer['playerId'];
  readonly approach: HoopLegacyApproach;
  /** The saved career role owns the requested workload; the approach owns the shape. */
  readonly role: HoopLegacyCareerRole;
}

export interface HoopLegacyApproachOpponent {
  readonly teamId: string;
  /** The opponent's dressed game-day roster, not the full source roster. */
  readonly roster: readonly SimulationPlayer[];
}

export interface HoopLegacyApproachInput {
  readonly athlete: HoopLegacyControlledAthlete;
  /** The controlled athlete's dressed game-day roster. */
  readonly roster: readonly SimulationPlayer[];
  readonly availability?: readonly FullCourtAvailabilityEntry[];
  /** Existing team plan. The approach extends it rather than replacing unrelated rules. */
  readonly rotation?: FullCourtRotationPlanInput;
  readonly tactics?: FullCourtTactics;
  readonly hierarchy?: FullCourtOffensiveHierarchy;
  readonly defensiveMatchups?: FullCourtDefensiveMatchups;
  readonly opponent?: HoopLegacyApproachOpponent;
}

export type HoopLegacyApproachNote =
  'applied' | 'not-dressed' | 'unavailable' | 'no-minutes' | 'no-opponent-target';

export interface HoopLegacyApproachPlan {
  readonly playerId: SimulationPlayer['playerId'];
  readonly approach: HoopLegacyApproach;
  readonly role: HoopLegacyCareerRole;
  /** True when the athlete is dressed and has a positive role workload. */
  readonly applied: boolean;
  readonly note: HoopLegacyApproachNote;
  /** Role minutes requested before the shared rotation normalizes team minutes. */
  readonly requestedMinutes: number;
  /** Present only when the athlete's role is actionable. */
  readonly rotation?: FullCourtRotationPlanInput;
  readonly tactics?: FullCourtTactics;
  readonly hierarchy?: FullCourtOffensiveHierarchy;
  readonly defensiveMatchups?: FullCourtDefensiveMatchups;
  /** The opponent player the athlete is asked to guard, when one is available. */
  readonly assignedOpponentPlayerId?: SimulationPlayer['playerId'];
}

const TEAM_MINUTES = 240;
const MAX_PLAYER_MINUTES = 48;
const NEUTRAL_MINUTES = 24;

function clampMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return 0;
  return Math.min(MAX_PLAYER_MINUTES, Math.max(0, minutes));
}

function tacticsWith(
  base: FullCourtTactics | undefined,
  patch: Partial<FullCourtTactics>,
  allowed: boolean,
): FullCourtTactics | undefined {
  if (!allowed) return undefined;
  return { ...(base ?? FULL_COURT_DEFAULT_TACTICS), ...patch };
}

function minuteWeight(
  player: SimulationPlayer,
  baseTargets: Readonly<Record<string, number>> | undefined,
): number {
  const target = baseTargets?.[player.playerId];
  if (target !== undefined && target > 0) return target;
  const anchors = player.anchors?.minutesPerGame;
  if (anchors !== undefined && anchors > 0) return anchors;
  return NEUTRAL_MINUTES;
}

/**
 * Requests the saved role workload for the athlete and lets the shared rotation
 * split the rest. Existing team minute targets stay the relative weights for
 * everyone else, so this does not discard a coach's rotation preferences.
 */
export function hoopLegacyRoleMinuteTargets(input: {
  readonly roster: readonly SimulationPlayer[];
  readonly playerId: SimulationPlayer['playerId'];
  readonly minutesPerGame: number;
  readonly rotation?: FullCourtRotationPlanInput;
}): Record<string, number> {
  const minutes = clampMinutes(input.minutesPerGame);
  const targets: Record<string, number> = {
    [input.playerId]: minutes,
  };
  const others = input.roster.filter((player) => player.playerId !== input.playerId);
  if (others.length === 0) return targets;
  const baseTargets = input.rotation?.minuteTargets;
  const rawWeights = others.map((player) => minuteWeight(player, baseTargets));
  const weights = rawWeights.some((weight) => weight > 0) ? rawWeights : others.map(() => 1);
  const remainingSeconds = Math.round((TEAM_MINUTES - minutes) * 60);
  const allocated = allocateSeconds(weights, remainingSeconds, MAX_PLAYER_MINUTES * 60);
  others.forEach((player, index) => {
    targets[player.playerId] = (allocated[index] ?? 0) / 60;
  });
  return targets;
}

function withoutAthleteRoles(
  hierarchy: FullCourtOffensiveHierarchy | undefined,
  playerId: string,
): FullCourtOffensiveHierarchy {
  const base = hierarchy ?? {};
  return {
    ...(base.primaryPlayerId !== undefined && base.primaryPlayerId !== playerId
      ? { primaryPlayerId: base.primaryPlayerId }
      : {}),
    ...(base.secondaryPlayerId !== undefined && base.secondaryPlayerId !== playerId
      ? { secondaryPlayerId: base.secondaryPlayerId }
      : {}),
    ...(base.floorGeneralPlayerId !== undefined && base.floorGeneralPlayerId !== playerId
      ? { floorGeneralPlayerId: base.floorGeneralPlayerId }
      : {}),
    ...(base.passingReads === undefined ? {} : { passingReads: base.passingReads }),
    ...(base.unitRoles === undefined
      ? {}
      : {
          unitRoles: base.unitRoles.map((unit) => {
            if (!unit.playerIds.includes(playerId)) return unit;
            return {
              playerIds: unit.playerIds,
              ...(unit.primaryPlayerId !== undefined && unit.primaryPlayerId !== playerId
                ? { primaryPlayerId: unit.primaryPlayerId }
                : {}),
              ...(unit.floorGeneralPlayerId !== undefined && unit.floorGeneralPlayerId !== playerId
                ? { floorGeneralPlayerId: unit.floorGeneralPlayerId }
                : {}),
            };
          }),
        }),
  };
}

function scoringReadiness(player: SimulationPlayer): number {
  const r = player.ratings;
  return (
    (Math.max(r.threePoint, r.insideScoring, r.midrange) * 2 +
      r.offensiveIq +
      Math.max(r.ballHandling, r.closeShot)) /
    4
  );
}

export function careerGamePlayer(
  player: SimulationPlayer,
  role: HoopLegacyCareerRole,
): SimulationPlayer {
  const r = player.ratings;
  const style = player.tendencies;
  const base = deriveHoopLegacyTendencies(r, player.positions);
  const readiness = scoringReadiness(player);
  const trust = role.assignment === 'starter' ? 1 : role.assignment === 'rotation' ? 0.65 : 0.4;
  const star = clamp((readiness - 75) / 15, 0, 1) * trust;
  const preference = (value: number, neutral: number, range: number) =>
    Math.round(neutral + ((value - neutral) * range) / (value < neutral ? neutral : 100 - neutral));
  const shotRate = preference(style.shotRate, base.shotRate, 5 + 20 * star);
  const isolationRate = preference(
    style.isolationRate,
    base.isolationRate,
    Math.min(base.isolationRate, 4 + Math.max(0, r.ballHandling - 60) / 3),
  );
  const pressure =
    Math.max(0, shotRate - base.shotRate) / (5 + 20 * star) +
    Math.max(0, isolationRate - base.isolationRate) / 10;
  return {
    ...player,
    tendencies: {
      ...style,
      usageRate: Math.round(base.usageRate * (0.6 + 0.4 * trust)),
      shotRate: Math.round(shotRate * (0.6 + 0.4 * trust)),
      threePointRate: preference(
        style.threePointRate,
        base.threePointRate,
        Math.min(base.threePointRate, r.threePoint / 5),
      ),
      rimFrequency: preference(
        style.rimFrequency,
        base.rimFrequency,
        Math.min(base.rimFrequency, (r.insideScoring + r.speed + r.ballHandling) / 15),
      ),
      passRate: preference(style.passRate, base.passRate, Math.min(6, base.passRate - 1)),
      isolationRate,
      turnoverRate: base.turnoverRate + Math.round(pressure * (3 - star)),
    },
  };
}

function withScoringLoad(
  hierarchy: FullCourtOffensiveHierarchy | undefined,
  playerId: string,
): FullCourtOffensiveHierarchy {
  const base = withoutAthleteRoles(hierarchy, playerId);
  const previousPrimary = base.primaryPlayerId;
  const secondary =
    base.secondaryPlayerId ??
    (previousPrimary !== undefined && previousPrimary !== playerId ? previousPrimary : undefined);
  return {
    ...base,
    primaryPlayerId: playerId,
    ...(secondary === undefined ? {} : { secondaryPlayerId: secondary }),
    ...(base.unitRoles === undefined
      ? {}
      : {
          unitRoles: base.unitRoles.map((unit) =>
            unit.playerIds.includes(playerId) ? { ...unit, primaryPlayerId: playerId } : unit,
          ),
        }),
  };
}

function withCreationLoad(
  hierarchy: FullCourtOffensiveHierarchy | undefined,
  roster: readonly SimulationPlayer[],
  playerId: string,
): FullCourtOffensiveHierarchy {
  const base = withoutAthleteRoles(hierarchy, playerId);
  const teammates = roster
    .filter((player) => player.playerId !== playerId)
    .sort((left, right) => {
      if (left.ratings.threePoint !== right.ratings.threePoint) {
        return right.ratings.threePoint - left.ratings.threePoint;
      }
      if (left.tendencies.usageRate !== right.tendencies.usageRate) {
        return right.tendencies.usageRate - left.tendencies.usageRate;
      }
      return left.playerId < right.playerId ? -1 : 1;
    })
    .slice(0, 2)
    .map((player) => player.playerId);
  return {
    ...base,
    floorGeneralPlayerId: playerId,
    ...(teammates.length === 0
      ? {}
      : { passingReads: { ...(base.passingReads ?? {}), [playerId]: teammates } }),
    ...(base.unitRoles === undefined
      ? {}
      : {
          unitRoles: base.unitRoles.map((unit) =>
            unit.playerIds.includes(playerId) ? { ...unit, floorGeneralPlayerId: playerId } : unit,
          ),
        }),
  };
}

function playerValue(player: SimulationPlayer): number {
  return player.overall ?? player.ratingProfile?.canonicalOverall ?? 0;
}

function defensiveTarget(
  roster: readonly SimulationPlayer[],
  athlete: SimulationPlayer,
): SimulationPlayer | undefined {
  const athleteGroups = new Set(playableSlotGroups(athlete.positions));
  const compatible = roster.filter(
    (player) =>
      player.playerId !== athlete.playerId &&
      playableSlotGroups(player.positions).some((group) => athleteGroups.has(group)),
  );
  const candidates =
    compatible.length > 0
      ? compatible
      : roster.filter((player) => player.playerId !== athlete.playerId);
  let best: SimulationPlayer | undefined;
  for (const player of candidates) {
    if (best === undefined) {
      best = player;
      continue;
    }
    const usage = player.tendencies.usageRate;
    const bestUsage = best.tendencies.usageRate;
    if (usage !== bestUsage) {
      if (usage > bestUsage) best = player;
      continue;
    }
    const value = playerValue(player);
    const bestValue = playerValue(best);
    if (value !== bestValue) {
      if (value > bestValue) best = player;
      continue;
    }
    if (player.playerId < best.playerId) best = player;
  }
  return best;
}

function withDefensiveAssignment(
  matchups: FullCourtDefensiveMatchups | undefined,
  opponentTeamId: string,
  athleteId: string,
  targetPlayerId: string,
): FullCourtDefensiveMatchups {
  const assignments =
    matchups !== undefined && matchups.opponentTeamId === opponentTeamId
      ? matchups.assignments.filter(
          (assignment) =>
            assignment.defenderPlayerId !== athleteId &&
            assignment.opponentPlayerId !== targetPlayerId,
        )
      : [];
  return {
    ...(matchups !== undefined &&
    matchups.opponentTeamId === opponentTeamId &&
    matchups.gameId !== undefined
      ? { gameId: matchups.gameId }
      : {}),
    opponentTeamId,
    assignments: [
      ...assignments.slice(0, FULL_COURT_MAX_DEFENSIVE_MATCHUPS - 1),
      { opponentPlayerId: targetPlayerId, defenderPlayerId: athleteId },
    ],
  };
}

/**
 * Resolves one controlled athlete's pregame approach into the shared rotation,
 * offensive hierarchy, and defensive matchup inputs. A missing or unavailable
 * athlete returns an inert plan, so the caller can keep its baseline game input.
 */
export function applyHoopLegacyApproach(input: HoopLegacyApproachInput): HoopLegacyApproachPlan {
  const { athlete } = input;
  const player = input.roster.find((candidate) => candidate.playerId === athlete.playerId);
  const requestedMinutes = clampMinutes(athlete.role.minutesPerGame);
  const base = {
    playerId: athlete.playerId,
    approach: athlete.approach,
    role: athlete.role,
    requestedMinutes,
  };
  if (player === undefined) {
    return { ...base, applied: false, note: 'not-dressed' };
  }
  const unavailable = input.availability?.find(
    (entry) => entry.playerId === athlete.playerId && !entry.available,
  );
  if (unavailable !== undefined) {
    return { ...base, applied: false, note: 'unavailable' };
  }
  if (requestedMinutes <= 0) {
    return { ...base, applied: false, note: 'no-minutes' };
  }

  const rotation: FullCourtRotationPlanInput = {
    ...(input.rotation ?? {}),
    minuteTargets: hoopLegacyRoleMinuteTargets({
      roster: input.roster,
      playerId: athlete.playerId,
      minutesPerGame: requestedMinutes,
      ...(input.rotation === undefined ? {} : { rotation: input.rotation }),
    }),
  };
  const shared = {
    ...base,
    applied: true,
    rotation,
  } as const;

  if (athlete.approach === 'scoring-load') {
    return {
      ...shared,
      note: 'applied',
      hierarchy:
        athlete.role.assignment === 'starter' && scoringReadiness(player) >= 78
          ? withScoringLoad(input.hierarchy, athlete.playerId)
          : {
              ...withoutAthleteRoles(input.hierarchy, athlete.playerId),
              secondaryPlayerId: athlete.playerId,
            },
    };
  }
  if (athlete.approach === 'creation-load') {
    const tactics = tacticsWith(
      input.tactics,
      { offense: 'ball-movement' },
      input.tactics === undefined || input.tactics.offense === 'balanced',
    );
    return {
      ...shared,
      note: 'applied',
      ...(tactics === undefined ? {} : { tactics }),
      hierarchy: withCreationLoad(input.hierarchy, input.roster, athlete.playerId),
    };
  }

  const opponent = input.opponent;
  const target = opponent === undefined ? undefined : defensiveTarget(opponent.roster, player);
  if (opponent === undefined || target === undefined) {
    return { ...shared, note: 'no-opponent-target' };
  }
  const tactics = tacticsWith(
    input.tactics,
    { defense: 'pressure' },
    input.tactics === undefined || input.tactics.defense === 'balanced',
  );
  return {
    ...shared,
    note: 'applied',
    ...(tactics === undefined ? {} : { tactics }),
    defensiveMatchups: withDefensiveAssignment(
      input.defensiveMatchups,
      opponent.teamId,
      athlete.playerId,
      target.playerId,
    ),
    assignedOpponentPlayerId: target.playerId,
  };
}

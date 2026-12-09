import {
  POSITION_SLOTS,
  type FullCourtAvailabilityEntry,
  type HoopLegacyCareerRole,
  type HoopLegacyDepthCompetitor,
  type HoopLegacyPositionAssignmentOption,
  type HoopLegacyPositionNeed,
  type HoopLegacyPositionResponse,
  type Position,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { clamp } from '../../domain/math.ts';
import { canPlay, playableSlotGroups } from '../../domain/positions.ts';
import { hoopLegacyAuditionEvaluationFor, hoopLegacyRoleForMinutes } from './opportunity.ts';
import { resolveHoopLegacyPrimaryPosition } from './prospect.ts';

/**
 * V1.5 temporary position assignments. The staff proposes one off-primary spot
 * only while healthy depth or the opponent makes it a real need; the rotation
 * still owns minutes, and the response owns a short starting-slot window.
 */
export const HOOP_LEGACY_POSITION_ASSIGNMENT_GAMES = 3;

const MAX_PROJECTED_MINUTES = 40;
const MIN_PROJECTED_MINUTES = 2;
const ACCEPT_MINUTES_BONUS = 4;
const REQUEST_MINUTES_BONUS = 2;
const REQUEST_MINUTES_PENALTY = 4;
const PREFER_MINUTES_PENALTY = 5;
const ESTABLISHED_MINUTES = 12;
const ESTABLISHED_OVERALL_GAP = 3;
const OPPONENT_USAGE_THRESHOLD = 22;
const DEFENSE_ASSIGNMENT_THRESHOLD = 62;
const MAX_AHEAD = 3;

export interface HoopLegacyPositionAssignmentInput {
  readonly controlledPlayerId: string;
  /**
   * The athlete's explicit builder-chosen primary position. It is validated
   * against the controlled player's canonical playable set; when absent or
   * not playable, the plan keeps the legacy fallback (the first canonical
   * playable position) used by saves written before the primary was recorded.
   */
  readonly preferredPosition?: Position;
  readonly role: HoopLegacyCareerRole;
  readonly roster: readonly SimulationPlayer[];
  readonly availability?: readonly FullCourtAvailabilityEntry[];
  readonly opponent?: {
    readonly teamId: string;
    readonly displayName?: string;
    readonly roster: readonly SimulationPlayer[];
    readonly availability?: readonly FullCourtAvailabilityEntry[];
  };
}

export interface HoopLegacyPositionAssignmentPlan {
  readonly preferredPosition: Position;
  readonly assignedPosition: Position;
  readonly need: HoopLegacyPositionNeed;
  readonly reason: string;
  readonly tradeOff: string;
  readonly ahead: readonly HoopLegacyDepthCompetitor[];
  readonly alternatePosition: Position | null;
  readonly alternateReason: string | null;
  readonly preferredOpen: boolean;
  readonly options: readonly HoopLegacyPositionAssignmentOption[];
}

export interface HoopLegacyPositionAssignmentResolution {
  readonly response: HoopLegacyPositionResponse;
  readonly assignedPosition: Position | null;
  readonly roleAfter: HoopLegacyCareerRole;
  readonly coachResponse: string;
}

interface PositionCandidate {
  readonly position: Position;
  readonly need: HoopLegacyPositionNeed;
  readonly score: number;
  readonly reason: string;
  readonly tradeOff: string;
  readonly ahead: readonly HoopLegacyDepthCompetitor[];
}

function playerValue(player: SimulationPlayer): number {
  if (player.overall !== undefined) return player.overall;
  const canonical = player.ratingProfile?.canonicalOverall;
  if (canonical !== undefined) return canonical;
  const values = Object.values(player.ratings);
  return Math.round(values.reduce((sum, rating) => sum + rating, 0) / Math.max(1, values.length));
}

function minutesOf(player: SimulationPlayer): number {
  return player.anchors?.minutesPerGame ?? 0;
}

function isAvailable(
  playerId: string,
  availability: readonly FullCourtAvailabilityEntry[] | undefined,
): boolean {
  return availability?.find((entry) => entry.playerId === playerId)?.available ?? true;
}

function positionLabel(position: Position): string {
  return position;
}

function positionGroupLabel(position: Position): string {
  const group = playableSlotGroups([position])[0] ?? 'F';
  return group === 'G' ? 'guard' : group === 'F' ? 'wing' : 'center';
}

function established(player: SimulationPlayer, controlledValue: number): boolean {
  return (
    minutesOf(player) >= ESTABLISHED_MINUTES ||
    playerValue(player) >= controlledValue - ESTABLISHED_OVERALL_GAP
  );
}

function competitorOf(
  player: SimulationPlayer,
  availability: readonly FullCourtAvailabilityEntry[] | undefined,
): HoopLegacyDepthCompetitor {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    overall: Math.round(playerValue(player)),
    minutesPerGame: Math.round(minutesOf(player) * 10) / 10,
    available: isAvailable(player.playerId, availability),
  };
}

function defenseRatingOf(player: SimulationPlayer, position: Position): number {
  const group = playableSlotGroups([position])[0] ?? 'F';
  return group === 'C' ? player.ratings.interiorDefense : player.ratings.perimeterDefense;
}

function opponentTargetOf(
  opponent: NonNullable<HoopLegacyPositionAssignmentInput['opponent']>,
  position: Position,
): SimulationPlayer | null {
  const candidates = opponent.roster.filter(
    (player) =>
      isAvailable(player.playerId, opponent.availability) && canPlay(player.positions, position),
  );
  let best: SimulationPlayer | null = null;
  for (const player of candidates) {
    if (best === null) {
      best = player;
      continue;
    }
    if (player.tendencies.usageRate !== best.tendencies.usageRate) {
      if (player.tendencies.usageRate > best.tendencies.usageRate) best = player;
      continue;
    }
    if (playerValue(player) !== playerValue(best)) {
      if (playerValue(player) > playerValue(best)) best = player;
      continue;
    }
    if (player.playerId < best.playerId) best = player;
  }
  return best;
}

function needFor(input: {
  readonly position: Position;
  readonly controlled: SimulationPlayer;
  readonly preferredPosition: Position;
  readonly controlledValue: number;
  readonly roster: readonly SimulationPlayer[];
  readonly availability?: readonly FullCourtAvailabilityEntry[];
  readonly opponent?: HoopLegacyPositionAssignmentInput['opponent'];
}): PositionCandidate | null {
  const qualified = input.roster.filter(
    (player) =>
      player.playerId !== input.controlled.playerId && canPlay(player.positions, input.position),
  );
  const healthy = qualified.filter((player) => isAvailable(player.playerId, input.availability));
  const injuredEstablished = qualified.find(
    (player) =>
      !isAvailable(player.playerId, input.availability) &&
      established(player, input.controlledValue),
  );
  const ahead = qualified
    .map((player) => competitorOf(player, input.availability))
    .sort((left, right) => {
      if (left.available !== right.available) return left.available ? -1 : 1;
      if (left.minutesPerGame !== right.minutesPerGame) {
        return right.minutesPerGame - left.minutesPerGame;
      }
      if (left.overall !== right.overall) return right.overall - left.overall;
      return left.playerId < right.playerId ? -1 : 1;
    })
    .slice(0, MAX_AHEAD);
  const label = positionLabel(input.position);
  const group = positionGroupLabel(input.position);
  const aheadNames = ahead
    .filter((entry) => entry.available)
    .map((entry) => entry.displayName)
    .slice(0, 2);
  const [firstAhead, secondAhead] = aheadNames;
  const aheadText =
    firstAhead === undefined
      ? 'No healthy player is ahead there'
      : secondAhead === undefined
        ? `${firstAhead} is ahead there`
        : `${firstAhead} and ${secondAhead} are ahead there`;

  if (injuredEstablished !== undefined) {
    return {
      position: input.position,
      need: 'injury-cover',
      score: 3,
      reason: `${injuredEstablished.displayName} is out at ${label}; the staff needs a ${group} to cover the rotation.`,
      tradeOff: `Covering ${label} means leaving your preferred ${input.preferredPosition} role while ${injuredEstablished.displayName} is out.`,
      ahead,
    };
  }
  if (healthy.length === 0) {
    return {
      position: input.position,
      need: 'thin-rotation',
      score: 2,
      reason: `No healthy ${group} is available at ${label}; the staff has to fill the spot from another position.`,
      tradeOff: `The ${label} minutes come with learning a new spot on the fly and leaving your preferred role.`,
      ahead,
    };
  }
  const onlyHealthy = healthy[0];
  if (
    onlyHealthy !== undefined &&
    healthy.length === 1 &&
    minutesOf(onlyHealthy) < ESTABLISHED_MINUTES
  ) {
    return {
      position: input.position,
      need: 'thin-rotation',
      score: 2,
      reason: `Only one healthy ${group} is behind the ${label} rotation; the staff needs a second body there.`,
      tradeOff: `You would split ${label} minutes with ${onlyHealthy.displayName} instead of holding your preferred role.`,
      ahead,
    };
  }
  if (input.opponent === undefined) return null;
  const target = opponentTargetOf(input.opponent, input.position);
  if (
    target === null ||
    target.tendencies.usageRate < OPPONENT_USAGE_THRESHOLD ||
    defenseRatingOf(input.controlled, input.position) < DEFENSE_ASSIGNMENT_THRESHOLD
  ) {
    return null;
  }
  const opponentName = input.opponent.displayName ?? input.opponent.teamId;
  return {
    position: input.position,
    need: 'opponent-matchup',
    score: 1,
    reason: `${target.displayName} carries the ${opponentName} attack at ${label}; the staff wants your defense on that matchup.`,
    tradeOff: `The matchup asks you to defend ${target.displayName} at ${label}; ${aheadText.toLowerCase()} and your preferred role gives up touches.`,
    ahead,
  };
}

function roleWithMinutes(minutes: number): HoopLegacyCareerRole {
  return hoopLegacyRoleForMinutes(
    clamp(Math.round(minutes * 10) / 10, MIN_PROJECTED_MINUTES, MAX_PROJECTED_MINUTES),
  );
}

function optionOf(input: {
  response: HoopLegacyPositionResponse;
  label: string;
  summary: string;
  tradeOff: string;
  role: HoopLegacyCareerRole;
  assignedPosition: Position | null;
}): HoopLegacyPositionAssignmentOption {
  return {
    response: input.response,
    label: input.label,
    summary: input.summary,
    tradeOff: input.tradeOff,
    role: input.role,
    assignedPosition: input.assignedPosition,
  };
}

/**
 * Chooses one off-primary position only when health, depth, or the opponent
 * makes it a real staff need. The preferred position is the athlete's explicit
 * saved primary when one is recorded and playable; otherwise it is the legacy
 * fallback (the first canonical playable position). Every other playable
 * position stays an eligible assignment, so the assignment never asks for a
 * position they cannot play.
 */
export function hoopLegacyPositionAssignmentPlan(
  input: HoopLegacyPositionAssignmentInput,
): HoopLegacyPositionAssignmentPlan | null {
  const controlled = input.roster.find((player) => player.playerId === input.controlledPlayerId);
  if (controlled === undefined) {
    throw new Error(
      `hoop legacy: position assignment input lost controlled player ${input.controlledPlayerId}`,
    );
  }
  const preferredPosition = resolveHoopLegacyPrimaryPosition(
    controlled.positions,
    input.preferredPosition,
  );
  if (preferredPosition === undefined) return null;
  const controlledValue = playerValue(controlled);
  const alternatives = [...new Set(controlled.positions)].filter(
    (position) => position !== preferredPosition,
  );
  if (alternatives.length === 0) return null;

  const candidates: PositionCandidate[] = [];
  for (const position of alternatives) {
    const candidate = needFor({
      position,
      controlled,
      preferredPosition,
      controlledValue,
      roster: input.roster,
      ...(input.availability === undefined ? {} : { availability: input.availability }),
      ...(input.opponent === undefined ? {} : { opponent: input.opponent }),
    });
    if (candidate !== null) candidates.push(candidate);
  }
  if (candidates.length === 0) return null;
  candidates.sort((left, right) => {
    if (left.score !== right.score) return right.score - left.score;
    return alternatives.indexOf(left.position) - alternatives.indexOf(right.position);
  });
  const chosen = candidates[0];
  if (chosen === undefined) return null;
  const alternate = candidates[1] ?? null;

  const qualifiedPreferred = input.roster.filter(
    (player) =>
      player.playerId !== controlled.playerId && canPlay(player.positions, preferredPosition),
  );
  const healthyPreferred = qualifiedPreferred.filter((player) =>
    isAvailable(player.playerId, input.availability),
  );
  const preferredOpen =
    healthyPreferred.filter((player) => established(player, controlledValue)).length <= 1;

  const currentMinutes = clamp(input.role.minutesPerGame, 0, 48);
  const accepted = roleWithMinutes(currentMinutes + ACCEPT_MINUTES_BONUS);
  const requested = alternate === null ? null : alternate.position;
  const requestRole = roleWithMinutes(
    alternate !== null
      ? currentMinutes + REQUEST_MINUTES_BONUS
      : preferredOpen
        ? currentMinutes
        : currentMinutes - REQUEST_MINUTES_PENALTY,
  );
  const preferRole = roleWithMinutes(
    preferredOpen ? currentMinutes : currentMinutes - PREFER_MINUTES_PENALTY,
  );
  const evaluation = hoopLegacyAuditionEvaluationFor(
    playableSlotGroups([chosen.position])[0] ?? 'F',
  );
  const [firstCriterion, secondCriterion] = evaluation;
  const evaluationText =
    firstCriterion === undefined
      ? 'your role'
      : secondCriterion === undefined
        ? firstCriterion
        : `${firstCriterion} and ${secondCriterion}`;

  return {
    preferredPosition,
    assignedPosition: chosen.position,
    need: chosen.need,
    reason: chosen.reason,
    tradeOff: chosen.tradeOff,
    ahead: chosen.ahead,
    alternatePosition: requested,
    alternateReason: alternate?.reason ?? null,
    preferredOpen,
    options: [
      optionOf({
        response: 'accept-minutes',
        label: 'Accept the minutes',
        summary: `Cover ${chosen.position} and take the ${String(accepted.minutesPerGame)} minutes the staff is offering.`,
        tradeOff: `You leave your preferred ${preferredPosition} role; the staff will judge you on ${evaluationText}.`,
        role: accepted,
        assignedPosition: chosen.position,
      }),
      optionOf({
        response: 'request-other-role',
        label: 'Ask for a different role',
        summary:
          requested !== null
            ? `Ask to cover ${requested} instead.`
            : preferredOpen
              ? `Ask to stay at ${preferredPosition} with a real role.`
              : 'Ask for another role.',
        tradeOff:
          requested !== null
            ? `The ${requested} need is smaller, and you give up the larger ${chosen.position} opportunity.`
            : preferredOpen
              ? `The staff can use you at ${preferredPosition}, but the ${chosen.position} minutes go elsewhere.`
              : 'No other spot is open; the staff can only cut your minutes.',
        role: requestRole,
        assignedPosition: requested,
      }),
      optionOf({
        response: 'prefer-position',
        label: `Stay at ${preferredPosition}`,
        summary: `Stay at ${preferredPosition} and let the staff cover ${chosen.position}.`,
        tradeOff: preferredOpen
          ? `You keep your preferred spot, but the ${chosen.position} minutes go to someone else.`
          : `${chosen.ahead[0]?.displayName ?? 'The incumbent'} is ahead at ${preferredPosition}; staying there risks losing minutes.`,
        role: preferRole,
        assignedPosition: null,
      }),
    ],
  };
}

/** The coach's answer and the role/minutes that answer actually leaves behind. */
export function hoopLegacyPositionAssignmentResolution(input: {
  readonly plan: HoopLegacyPositionAssignmentPlan;
  readonly response: HoopLegacyPositionResponse;
}): HoopLegacyPositionAssignmentResolution {
  const option = input.plan.options.find((candidate) => candidate.response === input.response);
  if (option === undefined) {
    throw new Error(`hoop legacy: unknown position assignment response ${input.response}`);
  }
  const preferred = input.plan.preferredPosition;
  const assigned = input.plan.assignedPosition;
  if (input.response === 'accept-minutes') {
    return {
      response: input.response,
      assignedPosition: assigned,
      roleAfter: option.role,
      coachResponse: `You start at ${assigned} next game. ${input.plan.reason}`,
    };
  }
  if (input.response === 'request-other-role') {
    if (input.plan.alternatePosition !== null) {
      return {
        response: input.response,
        assignedPosition: input.plan.alternatePosition,
        roleAfter: option.role,
        coachResponse: `The staff can use you at ${input.plan.alternatePosition} instead. ${
          input.plan.alternateReason ?? input.plan.reason
        }`,
      };
    }
    if (input.plan.preferredOpen) {
      return {
        response: input.response,
        assignedPosition: null,
        roleAfter: option.role,
        coachResponse: `There is room at ${preferred}; you keep that role and the ${assigned} cover goes elsewhere.`,
      };
    }
    return {
      response: input.response,
      assignedPosition: null,
      roleAfter: option.role,
      coachResponse: `No other spot is open. Without the ${assigned} minutes, your role shrinks.`,
    };
  }
  const preferredIncumbent = input.plan.ahead.find((entry) => entry.available);
  return {
    response: input.response,
    assignedPosition: null,
    roleAfter: option.role,
    coachResponse: input.plan.preferredOpen
      ? `The staff can cover ${assigned} without you; you stay at ${preferred} with your current role.`
      : `${preferredIncumbent?.displayName ?? 'The incumbent'} has the ${preferred} job. Without the ${assigned} minutes, your role shrinks.`,
  };
}

/**
 * Builds the explicit starting five that places the athlete in the assigned
 * slot. It only uses dressed players the caller already selected, so a named
 * starter is always in that game's roster.
 */
export function hoopLegacyPositionStartingFive(input: {
  readonly roster: readonly SimulationPlayer[];
  readonly playerId: string;
  readonly position: Position;
}): readonly string[] | null {
  const athlete = input.roster.find((player) => player.playerId === input.playerId);
  if (athlete === undefined || !canPlay(athlete.positions, input.position)) return null;
  const slot = POSITION_SLOTS.indexOf(input.position);
  if (slot < 0) return null;
  const used = new Set<string>([input.playerId]);
  const lineup: string[] = [];
  for (const [index, position] of POSITION_SLOTS.entries()) {
    if (index === slot) {
      lineup.push(input.playerId);
      continue;
    }
    const candidates = input.roster.filter(
      (player) => !used.has(player.playerId) && canPlay(player.positions, position),
    );
    if (candidates.length === 0) return null;
    candidates.sort((left, right) => {
      const value = playerValue(right) - playerValue(left);
      if (value !== 0) return value;
      return left.playerId < right.playerId ? -1 : 1;
    });
    const chosen = candidates[0];
    if (chosen === undefined) return null;
    used.add(chosen.playerId);
    lineup.push(chosen.playerId);
  }
  return lineup.length === POSITION_SLOTS.length ? lineup : null;
}

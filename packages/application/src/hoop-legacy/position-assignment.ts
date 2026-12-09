import {
  canonicalJson,
  hoopLegacyPositionAssignmentCommandSchema,
  hoopLegacyPositionAssignmentOfferSchema,
  hoopLegacyPositionAssignmentReceiptSchema,
  hoopLegacyPositionAssignmentSchema,
  idSchema,
  seasonDigestHex,
  type HoopLegacyCareer,
  type HoopLegacyPositionAssignment,
  type HoopLegacyPositionAssignmentCommand,
  type HoopLegacyPositionAssignmentOffer,
  type HoopLegacyPositionAssignmentReceipt,
  type HoopLegacyPositionResponse,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  hoopLegacyAvailabilityForDay,
  hoopLegacyPositionAssignmentPlan,
  hoopLegacyPositionAssignmentResolution,
  hoopLegacyRegularSeasonDayOffset,
  type HoopLegacyPositionAssignmentPlan,
} from '@hoop-rush/engine';
import { hoopLegacyLiveRosterPlayers } from './game.ts';
import { hoopLegacyRegularHealthAtCursor } from './season.ts';
import type { HoopLegacySeasonDependencies } from './ports.ts';

/**
 * The temporary position assignment surfaced at an existing pregame stop. The
 * offer is derived from the queued decision and the saved health rows, so a
 * reload reaches the same choice without adding another interruption.
 */
export interface HoopLegacyPositionAssignmentRead {
  readonly status: 'none' | 'pending' | 'resolved' | 'expired';
  readonly offer: HoopLegacyPositionAssignmentOffer | null;
  readonly assignment: HoopLegacyPositionAssignment | null;
  readonly gamesRemaining: number;
  readonly canRespond: boolean;
  readonly allowedResponses: readonly HoopLegacyPositionResponse[];
}

export interface HoopLegacyPositionAssignmentSnapshot extends HoopLegacyPositionAssignmentRead {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer;
}

export type RespondHoopLegacyPositionAssignmentInput = {
  readonly universeId: string;
  readonly expectedRevision: number;
  readonly commandId: string;
  readonly offerId: string;
  readonly response: HoopLegacyPositionResponse;
  readonly committedAtIso: string;
};

export type HoopLegacyPositionAssignmentOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyPositionAssignmentReceipt;
    } & HoopLegacyPositionAssignmentSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    };

function positionConflict(message: string): Error {
  return Object.assign(new Error(message), { name: 'SaveConflictError' });
}

function isStaleSaveError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { readonly name?: unknown }).name === 'SaveStaleError'
  );
}

function activeCareer(universe: HoopLegacyUniverse): HoopLegacyCareer {
  const career = universe.career ?? null;
  if (career === null || career.status !== 'active' || career.placement === null) {
    throw positionConflict('hoop legacy: the career is not on an active roster');
  }
  if (career.role === null) {
    throw positionConflict('hoop legacy: the career has no rotation role');
  }
  return career;
}

function displayNameOf(universe: HoopLegacyUniverse, franchiseId: string): string {
  const franchise = universe.pinnedRoster.franchises.find(
    (candidate) => candidate.franchiseId === franchiseId,
  );
  return franchise?.displayName ?? franchiseId;
}

function offerIdOf(input: {
  readonly universeId: string;
  readonly seasonKey: string;
  readonly fixtureId: string;
  readonly playerId: string;
}): string {
  return idSchema.parse(
    `hl-position-${seasonDigestHex(
      `hoop-legacy-position-v1\u0000${input.universeId}\u0000${input.seasonKey}\u0000${input.fixtureId}\u0000${input.playerId}`,
    )}`,
  );
}

function pendingDecisionFor(input: {
  readonly universe: HoopLegacyUniverse;
  readonly checkpoint: HoopLegacySeasonCheckpoint | null;
  readonly career: HoopLegacyCareer;
}) {
  if (input.checkpoint === null || input.checkpoint.stage !== 'regular-season') return null;
  const decision = input.checkpoint.pendingDecision;
  if (decision === null || decision.phase !== 'regular-season') return null;
  if (decision.playerId !== input.career.controlledPlayerId) return null;
  if (decision.scheduleOrder !== input.universe.nextFixtureIndex) return null;
  return decision;
}

function controlledFixturesRemaining(input: {
  readonly universe: HoopLegacyUniverse;
  readonly franchiseId: string;
  readonly startedAt: number;
  readonly through: number;
}): number {
  let remaining = 0;
  for (
    let order = input.universe.nextFixtureIndex;
    order <= input.through && order < input.universe.fixtures.length;
    order += 1
  ) {
    const fixture = input.universe.fixtures[order];
    if (fixture === undefined) break;
    if (
      (fixture.homeFranchiseId === input.franchiseId ||
        fixture.awayFranchiseId === input.franchiseId) &&
      order >= input.startedAt
    ) {
      remaining += 1;
    }
  }
  return remaining;
}

async function buildOffer(input: {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer;
  readonly checkpoint: HoopLegacySeasonCheckpoint | null;
  readonly dependencies: HoopLegacySeasonDependencies;
}): Promise<{
  readonly offer: HoopLegacyPositionAssignmentOffer;
  readonly plan: HoopLegacyPositionAssignmentPlan;
} | null> {
  const decision = pendingDecisionFor(input);
  if (decision === null || input.career.placement === null || input.career.role === null) {
    return null;
  }
  const existing = input.career.positionAssignment ?? null;
  if (
    existing !== null &&
    existing.throughScheduleOrder >= input.universe.nextFixtureIndex &&
    existing.offer.fixtureId !== decision.fixtureId
  ) {
    return null;
  }
  if (existing !== null && existing.offer.fixtureId === decision.fixtureId) return null;
  const fixture = input.universe.fixtures[decision.scheduleOrder ?? -1];
  if (fixture === undefined) return null;
  const franchiseId = input.career.placement.franchiseId;
  const roster = hoopLegacyLiveRosterPlayers(input.universe, franchiseId);
  const opponentFranchiseId = decision.opponentFranchiseId;
  const opponentRoster = hoopLegacyLiveRosterPlayers(input.universe, opponentFranchiseId);
  const baseHealth = await hoopLegacyRegularHealthAtCursor({
    universe: input.universe,
    health: input.checkpoint?.health ?? {},
    repository: input.dependencies.repository,
  });
  const dayOffset = hoopLegacyRegularSeasonDayOffset(
    input.universe.seasonNumber ?? 1,
    decision.scheduleOrder ?? 0,
  );
  const availability = hoopLegacyAvailabilityForDay(
    { teamId: franchiseId, displayName: displayNameOf(input.universe, franchiseId), roster },
    dayOffset,
    baseHealth[franchiseId],
  );
  const opponentAvailability = hoopLegacyAvailabilityForDay(
    {
      teamId: opponentFranchiseId,
      displayName: displayNameOf(input.universe, opponentFranchiseId),
      roster: opponentRoster,
    },
    dayOffset,
    baseHealth[opponentFranchiseId],
  );
  const plan = hoopLegacyPositionAssignmentPlan({
    controlledPlayerId: input.career.controlledPlayerId,
    // The saved explicit primary; the engine validates it against the playable
    // set and keeps its legacy fallback for careers saved before it existed.
    ...(input.career.primaryPosition === undefined
      ? {}
      : { preferredPosition: input.career.primaryPosition }),
    role: input.career.role,
    roster,
    availability,
    opponent: {
      teamId: opponentFranchiseId,
      displayName: displayNameOf(input.universe, opponentFranchiseId),
      roster: opponentRoster,
      availability: opponentAvailability,
    },
  });
  if (plan === null) return null;
  const offer = hoopLegacyPositionAssignmentOfferSchema.parse({
    offerId: offerIdOf({
      universeId: input.universe.universeId,
      seasonKey: input.universe.seasonKey,
      fixtureId: decision.fixtureId,
      playerId: input.career.controlledPlayerId,
    }),
    universeId: input.universe.universeId,
    seasonKey: input.universe.seasonKey,
    fixtureId: decision.fixtureId,
    scheduleOrder: decision.scheduleOrder ?? 0,
    playerId: input.career.controlledPlayerId,
    franchiseId,
    opponentFranchiseId,
    preferredPosition: plan.preferredPosition,
    assignedPosition: plan.assignedPosition,
    need: plan.need,
    reason: plan.reason,
    tradeOff: plan.tradeOff,
    roleBefore: input.career.role,
    ahead: plan.ahead.map((entry) => ({ ...entry })),
    options: plan.options.map((option) => ({ ...option, role: { ...option.role } })),
    createdAtIso: decision.createdAtIso,
  });
  return { offer, plan };
}

function readSnapshot(input: {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer;
  readonly assignment: HoopLegacyPositionAssignment | null;
  readonly offer: HoopLegacyPositionAssignmentOffer | null;
}): HoopLegacyPositionAssignmentSnapshot {
  const { universe, career, assignment, offer } = input;
  const franchiseId = career.placement?.franchiseId ?? '';
  const active =
    assignment !== null && assignment.throughScheduleOrder >= universe.nextFixtureIndex;
  const status: HoopLegacyPositionAssignmentRead['status'] =
    offer !== null ? 'pending' : assignment === null ? 'none' : active ? 'resolved' : 'expired';
  const gamesRemaining =
    assignment === null
      ? 0
      : active
        ? controlledFixturesRemaining({
            universe,
            franchiseId,
            startedAt: assignment.startedAtScheduleOrder,
            through: assignment.throughScheduleOrder,
          })
        : 0;
  return {
    universe,
    career,
    status,
    offer,
    assignment,
    gamesRemaining,
    canRespond: offer !== null,
    allowedResponses: offer?.options.map((option) => option.response) ?? [],
  };
}

async function snapshotAfter(
  universeId: string,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyPositionAssignmentSnapshot> {
  const universe = await dependencies.repository.open(universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  return readPositionAssignment(universe, dependencies);
}

async function readPositionAssignment(
  universe: HoopLegacyUniverse,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyPositionAssignmentSnapshot> {
  const career = activeCareer(universe);
  const checkpoint = await dependencies.repository.openSeason(universe.universeId);
  const offer = await buildOffer({ universe, career, checkpoint, dependencies });
  return readSnapshot({
    universe,
    career,
    assignment: career.positionAssignment ?? null,
    offer: offer?.offer ?? null,
  });
}

/** Reads the pending temporary assignment and the last committed response. */
export async function openHoopLegacyPositionAssignment(
  input: { readonly universeId: string },
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyPositionAssignmentSnapshot | null> {
  const universeId = idSchema.parse(input.universeId);
  const universe = await dependencies.repository.open(universeId);
  if (universe === null) return null;
  const career = universe.career ?? null;
  if (
    career === null ||
    career.status !== 'active' ||
    career.placement === null ||
    career.role === null
  ) {
    return null;
  }
  return readPositionAssignment(universe, dependencies);
}

function throughScheduleOrderFor(input: {
  readonly universe: HoopLegacyUniverse;
  readonly franchiseId: string;
  readonly startedAt: number;
}): number {
  const controlled = input.universe.fixtures
    .map((fixture, order) => ({ fixture, order }))
    .filter(
      ({ fixture, order }) =>
        order >= input.startedAt &&
        (fixture.homeFranchiseId === input.franchiseId ||
          fixture.awayFranchiseId === input.franchiseId),
    );
  const last = controlled[Math.min(2, controlled.length - 1)];
  return last?.order ?? input.startedAt;
}

async function replayResponse(
  command: HoopLegacyPositionAssignmentCommand,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyPositionAssignmentOutcome | null> {
  const stored = await dependencies.repository.getCareerCommand(command.commandId);
  if (stored === null) return null;
  if (
    stored.kind !== 'position-assignment' ||
    canonicalJson(stored.command) !== canonicalJson(command)
  ) {
    throw positionConflict(
      `hoop legacy: command ${command.commandId} was reused with a different position response`,
    );
  }
  return {
    kind: 'replayed',
    receipt: stored.receipt as HoopLegacyPositionAssignmentReceipt,
    ...(await snapshotAfter(command.universeId, dependencies)),
  };
}

/**
 * Commits one response to the current offer. Accepting starts the athlete in
 * the assigned slot for three controlled games; asking for another role is
 * answered from the same roster fit; preferring the original spot keeps it and
 * accepts the minute risk.
 */
export async function respondHoopLegacyPositionAssignment(
  input: RespondHoopLegacyPositionAssignmentInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyPositionAssignmentOutcome> {
  const universe = await dependencies.repository.open(idSchema.parse(input.universeId));
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${input.universeId} was not found`);
  }
  const command = hoopLegacyPositionAssignmentCommandSchema.parse({
    universeId: input.universeId,
    expectedRevision: input.expectedRevision,
    commandId: input.commandId,
    seasonKey: universe.seasonKey,
    offerId: input.offerId,
    response: input.response,
    committedAtIso: input.committedAtIso,
  });
  const replayed = await replayResponse(command, dependencies);
  if (replayed !== null) return replayed;
  if (universe.revision !== command.expectedRevision) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
    };
  }
  const career = activeCareer(universe);
  const checkpoint = await dependencies.repository.openSeason(universe.universeId);
  const built = await buildOffer({ universe, career, checkpoint, dependencies });
  if (built === null || built.offer.offerId !== command.offerId) {
    throw positionConflict('hoop legacy: the position assignment offer is no longer pending');
  }
  const resolution = hoopLegacyPositionAssignmentResolution({
    plan: built.plan,
    response: command.response,
  });
  const throughScheduleOrder = throughScheduleOrderFor({
    universe,
    franchiseId: career.placement?.franchiseId ?? '',
    startedAt: built.offer.scheduleOrder,
  });
  const assignment: HoopLegacyPositionAssignment = hoopLegacyPositionAssignmentSchema.parse({
    assignmentId: built.offer.offerId,
    offer: built.offer,
    response: command.response,
    coachResponse: resolution.coachResponse,
    assignedPosition: resolution.assignedPosition,
    roleBefore: career.role ?? built.offer.roleBefore,
    roleAfter: resolution.roleAfter,
    startedAtScheduleOrder: built.offer.scheduleOrder,
    throughScheduleOrder,
    committedAtIso: command.committedAtIso,
  });
  const bestRole = resolution.roleAfter;
  const receipt = hoopLegacyPositionAssignmentReceiptSchema.parse({
    commandId: command.commandId,
    universeId: command.universeId,
    revisionBefore: universe.revision,
    revisionAfter: universe.revision + 1,
    draftId: career.draftId,
    careerId: career.careerId,
    controlledPlayerId: career.controlledPlayerId,
    seasonKey: universe.seasonKey,
    offerId: built.offer.offerId,
    response: command.response,
    positionBefore: built.offer.preferredPosition,
    positionAfter: resolution.assignedPosition,
    roleBefore: career.role ?? built.offer.roleBefore,
    roleAfter: bestRole,
    throughScheduleOrder,
    coachResponse: resolution.coachResponse,
  });
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: universe.revision + 1,
    career: { ...career, role: resolution.roleAfter, positionAssignment: assignment },
  };
  try {
    const result = await dependencies.repository.commitPositionAssignment({
      command,
      universe: nextUniverse,
      receipt,
    });
    return {
      kind: result.status,
      receipt: result.receipt,
      ...(await snapshotAfter(command.universeId, dependencies)),
    };
  } catch (error) {
    if (!isStaleSaveError(error)) throw error;
    const latest = await dependencies.repository.open(command.universeId);
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: latest?.revision ?? universe.revision,
    };
  }
}

/** The availability lookup the assignment offer shares with the audition read. */

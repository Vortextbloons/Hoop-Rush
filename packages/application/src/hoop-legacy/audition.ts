import {
  canonicalJson,
  hoopLegacyRotationAuditionCommandSchema,
  hoopLegacyRotationAuditionReceiptSchema,
  idSchema,
  playerIdSchema,
  seasonDigestHex,
  type HoopLegacyAuditionVerdict,
  type HoopLegacyCareer,
  type HoopLegacyCareerPlacement,
  type HoopLegacyCareerRole,
  type HoopLegacyRotationAudition,
  type HoopLegacyRotationAuditionCommand,
  type HoopLegacyRotationAuditionReceipt,
  type HoopLegacyRookieInvestment,
  type HoopLegacyRookieOutlook,
  type HoopLegacyUniverse,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  HOOP_LEGACY_AUDITION_EXTENSION_GAMES,
  HOOP_LEGACY_AUDITION_REVIEW_GAMES,
  hoopLegacyAuditionCompetitors,
  hoopLegacyAuditionEvidenceOf,
  hoopLegacyAuditionMaxExtensions,
  hoopLegacyAuditionRoleAfter,
  hoopLegacyAuditionTrialRole,
  hoopLegacyAvailabilityForDay,
  hoopLegacyRegularSeasonDayOffset,
  hoopLegacyRookieInvestmentFor,
  hoopLegacyRookieOpportunity,
  type HoopLegacyAuditionEvidence,
  type HoopLegacyAuditionEvidenceInput,
  type HoopLegacyAuditionLine,
} from '@hoop-rush/engine';
import { hoopLegacyLiveRosterPlayers } from './game.ts';
import { hoopLegacyRegularHealthAtCursor } from './season.ts';
import type {
  HoopLegacyRotationAuditionCommitResult,
  HoopLegacySeasonDependencies,
} from './ports.ts';

/** The live opportunity and audition state a career screen can render. */
export interface HoopLegacyRotationAuditionRead {
  readonly status: 'none' | 'active' | 'ready' | 'completed' | 'expired';
  readonly audition: HoopLegacyRotationAudition | null;
  readonly gamesObserved: number;
  readonly reviewAfterGames: number | null;
  readonly gamesUntilReview: number;
  readonly evidence: HoopLegacyAuditionEvidence | null;
  /** The competing players, resolved against the live roster for display. */
  readonly competitors: readonly {
    readonly playerId: string;
    readonly displayName: string;
    readonly overall: number;
    readonly minutesPerGame: number;
    readonly available: boolean;
  }[];
  readonly canStart: boolean;
  readonly canReview: boolean;
  readonly allowedDecisions: readonly HoopLegacyAuditionVerdict[];
}

export interface HoopLegacyRookieOpportunitySnapshot {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer;
  readonly investment: HoopLegacyRookieInvestment;
  readonly outlook: HoopLegacyRookieOutlook;
  readonly role: HoopLegacyCareerRole;
  readonly readiness: number;
  readonly audition: HoopLegacyRotationAuditionRead;
}

export type StartHoopLegacyRotationAuditionInput = {
  readonly universeId: string;
  readonly expectedRevision: number;
  readonly commandId: string;
  readonly committedAtIso: string;
};

export type ReviewHoopLegacyRotationAuditionInput = {
  readonly universeId: string;
  readonly expectedRevision: number;
  readonly commandId: string;
  readonly decision: HoopLegacyAuditionVerdict;
  readonly committedAtIso: string;
};

export type HoopLegacyRotationAuditionOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyRotationAuditionReceipt;
    } & HoopLegacyRookieOpportunitySnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    };

function isStaleSaveError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { readonly name?: unknown }).name === 'SaveStaleError'
  );
}

function auditionConflict(message: string): Error {
  return Object.assign(new Error(message), { name: 'SaveConflictError' });
}

function activeCareer(universe: HoopLegacyUniverse): HoopLegacyCareer {
  const career = universe.career ?? null;
  if (career === null || career.status !== 'active' || career.placement === null) {
    throw auditionConflict('hoop legacy: the career is not on an active roster');
  }
  if (career.role === null) {
    throw auditionConflict('hoop legacy: the career has no rotation role');
  }
  return career;
}

function stableAuditionId(input: {
  readonly universeId: string;
  readonly careerId: string;
  readonly seasonKey: string;
  readonly startedAtFixtureIndex: number;
}): string {
  return idSchema.parse(
    `hl-audition-${seasonDigestHex(
      `hoop-legacy-audition-v1\u0000${input.universeId}\u0000${input.careerId}\u0000${input.seasonKey}\u0000${String(input.startedAtFixtureIndex)}`,
    )}`,
  );
}

function overallOf(player: SimulationPlayer): number {
  if (player.overall !== undefined) return player.overall;
  const canonical = player.ratingProfile?.canonicalOverall;
  if (canonical !== undefined) return canonical;
  const values = Object.values(player.ratings);
  return Math.round(values.reduce((sum, rating) => sum + rating, 0) / Math.max(1, values.length));
}

function displayNameOf(universe: HoopLegacyUniverse, franchiseId: string): string {
  const franchise = universe.pinnedRoster.franchises.find(
    (candidate) => candidate.franchiseId === franchiseId,
  );
  return franchise?.displayName ?? franchiseId;
}

/** The availability the next fixture will use, resolved from the saved health rows. */
export async function hoopLegacyAvailabilityAtCursor(
  universe: HoopLegacyUniverse,
  career: HoopLegacyCareer,
  dependencies: HoopLegacySeasonDependencies,
) {
  const checkpoint = await dependencies.repository.openSeason(universe.universeId);
  if (checkpoint === null || career.placement === null) return [];
  const health = await hoopLegacyRegularHealthAtCursor({
    universe,
    health: checkpoint.health ?? {},
    repository: dependencies.repository,
  });
  const teamHealth = health[career.placement.franchiseId];
  if (teamHealth === undefined) return [];
  const franchiseId = career.placement.franchiseId;
  const roster = hoopLegacyLiveRosterPlayers(universe, franchiseId);
  const nextFixture = universe.fixtures.find(
    (fixture, index) =>
      index >= universe.nextFixtureIndex &&
      (fixture.homeFranchiseId === franchiseId || fixture.awayFranchiseId === franchiseId),
  );
  const lastOrder = universe.fixtures.at(-1)?.scheduleOrder ?? -1;
  const dayOrder = nextFixture?.scheduleOrder ?? lastOrder + 1;
  return hoopLegacyAvailabilityForDay(
    {
      teamId: franchiseId,
      displayName: displayNameOf(universe, franchiseId),
      roster,
    },
    hoopLegacyRegularSeasonDayOffset(universe.seasonNumber ?? 1, dayOrder),
    teamHealth,
  );
}

function investmentFor(career: HoopLegacyCareer): HoopLegacyRookieInvestment {
  if (career.investment !== undefined) return career.investment;
  const placement: HoopLegacyCareerPlacement | null = career.placement;
  if (placement?.kind === 'drafted') {
    return hoopLegacyRookieInvestmentFor({ pick: placement.pick, round: placement.round });
  }
  if (placement?.kind === 'signed') {
    return hoopLegacyRookieInvestmentFor({
      pick: null,
      round: null,
      contractKind: placement.contractKind,
    });
  }
  return hoopLegacyRookieInvestmentFor({ pick: null, round: null });
}

function auditionLinesOf(
  facts: readonly {
    readonly playerStats: {
      readonly home: readonly {
        readonly playerId: string;
        readonly seconds: number;
        readonly points: number;
        readonly rebounds: number;
        readonly assists: number;
        readonly steals: number;
        readonly blocks: number;
        readonly turnovers: number;
        readonly tpm: number;
        readonly tpa: number;
      }[];
      readonly away: readonly {
        readonly playerId: string;
        readonly seconds: number;
        readonly points: number;
        readonly rebounds: number;
        readonly assists: number;
        readonly steals: number;
        readonly blocks: number;
        readonly turnovers: number;
        readonly tpm: number;
        readonly tpa: number;
      }[];
    };
  }[],
  playerId: string,
): HoopLegacyAuditionLine[] {
  const lines: HoopLegacyAuditionLine[] = [];
  for (const fact of facts) {
    const side = fact.playerStats.home.some((line) => line.playerId === playerId)
      ? fact.playerStats.home
      : fact.playerStats.away.some((line) => line.playerId === playerId)
        ? fact.playerStats.away
        : null;
    if (side === null) continue;
    const line = side.find((candidate) => candidate.playerId === playerId);
    if (line === undefined) continue;
    lines.push({
      playerId: line.playerId,
      seconds: line.seconds,
      points: line.points,
      rebounds: line.rebounds,
      assists: line.assists,
      steals: line.steals,
      blocks: line.blocks,
      turnovers: line.turnovers,
      tpm: line.tpm,
      tpa: line.tpa,
    });
  }
  return lines;
}

interface AuditionWindow {
  readonly audition: HoopLegacyRotationAudition;
  readonly facts: readonly {
    readonly scheduleOrder: number;
    readonly injuries: readonly { readonly teamId: string; readonly playerId: string }[];
    readonly playerStats: {
      readonly home: readonly HoopLegacyAuditionLine[];
      readonly away: readonly HoopLegacyAuditionLine[];
    };
  }[];
}

async function committedWindow(
  universe: HoopLegacyUniverse,
  career: HoopLegacyCareer,
  audition: HoopLegacyRotationAudition,
  dependencies: HoopLegacySeasonDependencies,
): Promise<AuditionWindow | null> {
  if (audition.seasonKey !== universe.seasonKey) return null;
  const all = await dependencies.repository.listGameFactsForPlayer(
    universe.universeId,
    career.controlledPlayerId,
    universe.seasonKey,
  );
  const through =
    audition.reviewedThroughFixtureIndex === null
      ? universe.nextFixtureIndex
      : Math.min(universe.nextFixtureIndex, audition.reviewedThroughFixtureIndex);
  const facts = all.filter(
    (fact) => fact.scheduleOrder >= audition.startedAtFixtureIndex && fact.scheduleOrder < through,
  );
  return { audition, facts };
}

function evidenceFor(input: {
  readonly window: AuditionWindow;
  readonly athletePlayerId: string;
  readonly franchiseId: string;
  readonly availability: readonly { readonly playerId: string; readonly available: boolean }[];
}): HoopLegacyAuditionEvidence {
  const { audition, facts } = input.window;
  const competitorLines: Record<string, HoopLegacyAuditionLine[]> = {};
  for (const competitorId of audition.competitorPlayerIds) {
    competitorLines[competitorId] = auditionLinesOf(facts, competitorId);
  }
  const opportunityOpened =
    audition.competitorPlayerIds.some((playerId) => {
      const injured = facts.some((fact) =>
        fact.injuries.some(
          (injury) => injury.playerId === playerId && injury.teamId === input.franchiseId,
        ),
      );
      const unavailable =
        input.availability.find((entry) => entry.playerId === playerId)?.available === false;
      return injured || unavailable;
    }) && facts.length > 0;
  const evidenceInput: HoopLegacyAuditionEvidenceInput = {
    athleteLines: auditionLinesOf(facts, input.athletePlayerId),
    competitorLines,
    criteria: audition.evaluation,
    reviewAfterGames: audition.reviewAfterGames,
    extensionsUsed: audition.extensionsUsed,
    maxExtensions: audition.maxExtensions,
    evaluationRunwayGames: audition.evaluationRunwayGames,
    opportunityOpened,
  };
  return hoopLegacyAuditionEvidenceOf(evidenceInput);
}

function snapshotFrom(input: {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer;
  readonly availability: readonly { readonly playerId: string; readonly available: boolean }[];
  readonly window: AuditionWindow | null;
}): HoopLegacyRookieOpportunitySnapshot {
  const { universe, career } = input;
  const roster = hoopLegacyLiveRosterPlayers(universe, career.placement?.franchiseId ?? '');
  const player = roster.find((candidate) => candidate.playerId === career.controlledPlayerId);
  if (player === undefined) {
    throw new Error(`hoop legacy: the controlled athlete is missing from the live roster`);
  }
  const readiness = player.overall ?? 0;
  const investment = investmentFor(career);
  const opportunity = hoopLegacyRookieOpportunity({
    controlledPlayerId: career.controlledPlayerId,
    pick: career.placement?.kind === 'drafted' ? career.placement.pick : null,
    round: career.placement?.kind === 'drafted' ? career.placement.round : null,
    contractKind: career.placement?.kind === 'signed' ? career.placement.contractKind : null,
    readiness,
    roster,
    ...(input.availability.length === 0 ? {} : { availability: input.availability }),
  });
  const outlook: HoopLegacyRookieOutlook = {
    ...opportunity.outlook,
    investment,
  };
  const audition = career.rotationAudition ?? null;
  const competitors = (audition?.competitorPlayerIds ?? []).flatMap((competitorId) => {
    const competitor = roster.find((candidate) => candidate.playerId === competitorId);
    if (competitor === undefined) return [];
    return [
      {
        playerId: competitor.playerId,
        displayName: competitor.displayName,
        overall: overallOf(competitor),
        minutesPerGame: competitor.anchors?.minutesPerGame ?? 0,
        available:
          input.availability.find((entry) => entry.playerId === competitorId)?.available ?? true,
      },
    ];
  });
  if (audition === null) {
    return {
      universe,
      career,
      investment,
      outlook,
      role: career.role ?? opportunity.role,
      readiness,
      audition: {
        status: 'none',
        audition: null,
        gamesObserved: 0,
        reviewAfterGames: null,
        gamesUntilReview: 0,
        evidence: null,
        competitors: [],
        canStart: true,
        canReview: false,
        allowedDecisions: [],
      },
    };
  }
  const sameSeason = audition.seasonKey === universe.seasonKey;
  if (!sameSeason) {
    return {
      universe,
      career,
      investment,
      outlook,
      role: career.role ?? opportunity.role,
      readiness,
      audition: {
        status: audition.status === 'completed' ? 'completed' : 'expired',
        audition,
        gamesObserved: 0,
        reviewAfterGames: null,
        gamesUntilReview: 0,
        evidence: null,
        competitors,
        canStart: true,
        canReview: false,
        allowedDecisions: [],
      },
    };
  }
  const gamesObserved = input.window === null ? 0 : input.window.facts.length;
  const evidence =
    audition.status === 'active' && input.window !== null
      ? evidenceFor({
          window: input.window,
          athletePlayerId: career.controlledPlayerId,
          franchiseId: career.placement?.franchiseId ?? '',
          availability: input.availability,
        })
      : null;
  const due = audition.status === 'active' && gamesObserved >= audition.reviewAfterGames;
  const allowedDecisions = due && evidence !== null ? evidence.allowedDecisions : [];
  return {
    universe,
    career,
    investment,
    outlook,
    role: career.role ?? opportunity.role,
    readiness,
    audition: {
      status: audition.status === 'completed' ? 'completed' : due ? 'ready' : 'active',
      audition,
      gamesObserved,
      reviewAfterGames: audition.reviewAfterGames,
      gamesUntilReview: Math.max(0, audition.reviewAfterGames - gamesObserved),
      evidence,
      competitors,
      canStart: audition.status === 'completed',
      canReview: due && allowedDecisions.length > 0,
      allowedDecisions,
    },
  };
}

async function readSnapshot(
  universe: HoopLegacyUniverse,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyRookieOpportunitySnapshot> {
  const career = activeCareer(universe);
  const availability = await hoopLegacyAvailabilityAtCursor(universe, career, dependencies);
  const audition = career.rotationAudition ?? null;
  const window =
    audition === null ? null : await committedWindow(universe, career, audition, dependencies);
  return snapshotFrom({ universe, career, availability, window });
}

/** Reads the draft investment, live outlook, and rotation audition state. */
export async function openHoopLegacyRookieOpportunity(
  input: { readonly universeId: string },
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyRookieOpportunitySnapshot | null> {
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
  return readSnapshot(universe, dependencies);
}

async function snapshotAfter(
  universeId: string,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyRookieOpportunitySnapshot> {
  const universe = await dependencies.repository.open(universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  return readSnapshot(universe, dependencies);
}

async function replayRotationAudition(
  command: HoopLegacyRotationAuditionCommand,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyRotationAuditionOutcome | null> {
  const stored = await dependencies.repository.getCareerCommand(command.commandId);
  if (stored === null) return null;
  if (
    stored.kind !== 'rotation-audition' ||
    canonicalJson(stored.command) !== canonicalJson(command)
  ) {
    throw auditionConflict(
      `hoop legacy: command ${command.commandId} was reused with a different audition request`,
    );
  }
  return {
    kind: 'replayed',
    receipt: stored.receipt as HoopLegacyRotationAuditionReceipt,
    ...(await snapshotAfter(command.universeId, dependencies)),
  };
}

async function commitAudition(input: {
  readonly command: HoopLegacyRotationAuditionCommand;
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer;
  readonly receipt: Omit<
    HoopLegacyRotationAuditionReceipt,
    | 'commandId'
    | 'universeId'
    | 'revisionBefore'
    | 'revisionAfter'
    | 'draftId'
    | 'careerId'
    | 'controlledPlayerId'
  >;
  readonly dependencies: HoopLegacySeasonDependencies;
}): Promise<HoopLegacyRotationAuditionOutcome> {
  const receipt = hoopLegacyRotationAuditionReceiptSchema.parse({
    commandId: input.command.commandId,
    universeId: input.command.universeId,
    revisionBefore: input.universe.revision,
    revisionAfter: input.universe.revision + 1,
    draftId: input.career.draftId,
    careerId: input.career.careerId,
    controlledPlayerId: input.career.controlledPlayerId,
    ...input.receipt,
  });
  const nextUniverse: HoopLegacyUniverse = {
    ...input.universe,
    revision: input.universe.revision + 1,
    career: input.career,
  };
  try {
    const result: HoopLegacyRotationAuditionCommitResult =
      await input.dependencies.repository.commitRotationAudition({
        command: input.command,
        universe: nextUniverse,
        receipt,
      });
    return {
      kind: result.status,
      receipt: result.receipt,
      ...(await snapshotAfter(input.command.universeId, input.dependencies)),
    };
  } catch (error) {
    if (!isStaleSaveError(error)) throw error;
    const latest = await input.dependencies.repository.open(input.command.universeId);
    return {
      kind: 'stale',
      expectedRevision: input.command.expectedRevision,
      actualRevision: latest?.revision ?? input.universe.revision,
    };
  }
}

/**
 * Starts one short saved trial on the current rotation role. The opening,
 * competitors, and evaluation come from the live depth chart and health; the
 * next fixture uses the trial workload through the normal career role.
 */
export async function startHoopLegacyRotationAudition(
  input: StartHoopLegacyRotationAuditionInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyRotationAuditionOutcome> {
  const universe = await dependencies.repository.open(idSchema.parse(input.universeId));
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${input.universeId} was not found`);
  }
  const command = hoopLegacyRotationAuditionCommandSchema.parse({
    universeId: input.universeId,
    expectedRevision: input.expectedRevision,
    commandId: input.commandId,
    seasonKey: universe.seasonKey,
    action: 'start',
    decision: null,
    committedAtIso: input.committedAtIso,
  });
  const replayed = await replayRotationAudition(command, dependencies);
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
  if (checkpoint !== null && checkpoint.stage !== 'regular-season') {
    throw auditionConflict('hoop legacy: a rotation audition needs the regular season');
  }
  const existing = career.rotationAudition ?? null;
  if (
    existing !== null &&
    existing.status === 'active' &&
    existing.seasonKey === universe.seasonKey
  ) {
    throw auditionConflict('hoop legacy: this career already has an active rotation audition');
  }
  const roster = hoopLegacyLiveRosterPlayers(universe, career.placement?.franchiseId ?? '');
  const availability = await hoopLegacyAvailabilityAtCursor(universe, career, dependencies);
  const readiness =
    roster.find((player) => player.playerId === career.controlledPlayerId)?.overall ?? 0;
  const investment = investmentFor(career);
  const opportunity = hoopLegacyRookieOpportunity({
    controlledPlayerId: career.controlledPlayerId,
    pick: career.placement?.kind === 'drafted' ? career.placement.pick : null,
    round: career.placement?.kind === 'drafted' ? career.placement.round : null,
    contractKind: career.placement?.kind === 'signed' ? career.placement.contractKind : null,
    readiness,
    roster,
    ...(availability.length === 0 ? {} : { availability }),
  });
  const competitors = hoopLegacyAuditionCompetitors({
    controlledPlayerId: career.controlledPlayerId,
    roster,
    ...(availability.length === 0 ? {} : { availability }),
  });
  if (competitors.length === 0) {
    throw auditionConflict('hoop legacy: the roster has no player to audition against');
  }
  const baselineRole = career.role ?? opportunity.role;
  const trialRole = hoopLegacyAuditionTrialRole(baselineRole, opportunity.role);
  const audition: HoopLegacyRotationAudition = {
    auditionId: stableAuditionId({
      universeId: universe.universeId,
      careerId: career.careerId,
      seasonKey: universe.seasonKey,
      startedAtFixtureIndex: universe.nextFixtureIndex,
    }),
    seasonKey: universe.seasonKey,
    status: 'active',
    opening: opportunity.outlook.opening,
    openingReason: opportunity.outlook.openingReason,
    evaluation: opportunity.outlook.evaluation,
    competitorPlayerIds: competitors.map((competitor) => playerIdSchema.parse(competitor.playerId)),
    baselineRole,
    trialRole,
    startedAtFixtureIndex: universe.nextFixtureIndex,
    startedAtIso: command.committedAtIso,
    reviewAfterGames: HOOP_LEGACY_AUDITION_REVIEW_GAMES,
    extensionsUsed: 0,
    maxExtensions: hoopLegacyAuditionMaxExtensions(investment),
    evaluationRunwayGames: investment.evaluationRunwayGames,
    reviewedThroughFixtureIndex: null,
    history: [
      {
        action: 'start',
        atFixtureIndex: universe.nextFixtureIndex,
        atIso: command.committedAtIso,
        gamesObserved: 0,
        roleAfter: trialRole,
        reason: opportunity.outlook.openingReason,
      },
    ],
    outcome: null,
  };
  return commitAudition({
    command,
    universe,
    career: { ...career, role: trialRole, rotationAudition: audition },
    receipt: {
      seasonKey: universe.seasonKey,
      action: 'start',
      auditionId: audition.auditionId,
      decision: null,
      roleBefore: baselineRole,
      roleAfter: trialRole,
      gamesObserved: 0,
      reason: opportunity.outlook.openingReason,
    },
    dependencies,
  });
}

/**
 * Reviews the active trial from committed boxes. The decision must be one the
 * evidence allows; an expansion raises the next rotation role, an extension
 * keeps the trial alive, and an end restores the baseline role.
 */
export async function reviewHoopLegacyRotationAudition(
  input: ReviewHoopLegacyRotationAuditionInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyRotationAuditionOutcome> {
  const universe = await dependencies.repository.open(idSchema.parse(input.universeId));
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${input.universeId} was not found`);
  }
  const command = hoopLegacyRotationAuditionCommandSchema.parse({
    universeId: input.universeId,
    expectedRevision: input.expectedRevision,
    commandId: input.commandId,
    seasonKey: universe.seasonKey,
    action: 'review',
    decision: input.decision,
    committedAtIso: input.committedAtIso,
  });
  const replayed = await replayRotationAudition(command, dependencies);
  if (replayed !== null) return replayed;
  if (universe.revision !== command.expectedRevision) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
    };
  }
  const career = activeCareer(universe);
  const audition = career.rotationAudition ?? null;
  if (
    audition === null ||
    audition.status !== 'active' ||
    audition.seasonKey !== universe.seasonKey
  ) {
    throw auditionConflict('hoop legacy: the career has no active rotation audition to review');
  }
  const window = await committedWindow(universe, career, audition, dependencies);
  if (window === null) {
    throw auditionConflict('hoop legacy: the rotation audition does not belong to this season');
  }
  const availability = await hoopLegacyAvailabilityAtCursor(universe, career, dependencies);
  const evidence = evidenceFor({
    window,
    athletePlayerId: career.controlledPlayerId,
    franchiseId: career.placement?.franchiseId ?? '',
    availability,
  });
  if (evidence.gamesObserved < audition.reviewAfterGames) {
    throw auditionConflict(
      `hoop legacy: the rotation audition needs ${String(audition.reviewAfterGames)} games before review`,
    );
  }
  if (!evidence.allowedDecisions.includes(command.decision ?? 'end')) {
    throw auditionConflict(
      `hoop legacy: the committed trial evidence does not support ${command.decision ?? 'end'}`,
    );
  }
  const roleBefore = career.role ?? audition.trialRole;
  const roleAfter = hoopLegacyAuditionRoleAfter({
    decision: command.decision ?? 'end',
    trialRole: audition.trialRole,
    baselineRole: audition.baselineRole,
  });
  const extend = command.decision === 'extend';
  const completed = !extend;
  const nextAudition: HoopLegacyRotationAudition = {
    ...audition,
    status: completed ? 'completed' : 'active',
    reviewAfterGames: extend
      ? audition.reviewAfterGames + HOOP_LEGACY_AUDITION_EXTENSION_GAMES
      : audition.reviewAfterGames,
    extensionsUsed: extend ? audition.extensionsUsed + 1 : audition.extensionsUsed,
    reviewedThroughFixtureIndex: completed ? universe.nextFixtureIndex : null,
    history: [
      ...audition.history,
      {
        action: command.decision ?? 'end',
        atFixtureIndex: universe.nextFixtureIndex,
        atIso: command.committedAtIso,
        gamesObserved: evidence.gamesObserved,
        roleAfter,
        reason: evidence.reason,
      },
    ].slice(-8),
    outcome: completed
      ? {
          verdict: command.decision ?? 'end',
          gamesObserved: evidence.gamesObserved,
          minutesPerGame: evidence.minutesPerGame,
          athleteScore: evidence.athleteScore,
          bestCompetitorScore: evidence.bestCompetitorScore,
          performanceRatio: evidence.performanceRatio,
          reason: evidence.reason,
          roleAfter,
        }
      : null,
  };
  return commitAudition({
    command,
    universe,
    career: { ...career, role: roleAfter, rotationAudition: nextAudition },
    receipt: {
      seasonKey: universe.seasonKey,
      action: 'review',
      auditionId: audition.auditionId,
      decision: command.decision,
      roleBefore,
      roleAfter,
      gamesObserved: evidence.gamesObserved,
      reason: evidence.reason,
    },
    dependencies,
  });
}

import {
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  canonicalJson,
  hoopLegacyDraftFactsSchema,
  hoopLegacyLeagueAdditionSchema,
  hoopLegacyStartCareerCommandSchema,
  hoopLegacyStartCareerCommitInputSchema,
  hoopLegacyUndraftedDeclineCommandSchema,
  hoopLegacyUndraftedDeclineCommitInputSchema,
  hoopLegacyUndraftedSigningCommandSchema,
  hoopLegacyUndraftedSigningCommitInputSchema,
  idSchema,
  seasonDigestHex,
  type HoopLegacyCareer,
  type HoopLegacyCareerSetupSelection,
  type HoopLegacyDraftFacts,
  type HoopLegacyLeague,
  type HoopLegacyLeagueAddition,
  type HoopLegacyPlayerState,
  type HoopLegacyPreDraftChoices,
  type HoopLegacyStartCareerReceipt,
  type HoopLegacyUndraftedDeclineReceipt,
  type HoopLegacyUndraftedOffer,
  type HoopLegacyUndraftedSigningReceipt,
  type HoopLegacyUniverse,
  type Id,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  HOOP_LEGACY_CREATION_RULES_VERSION,
  HOOP_LEGACY_DRAFT_RULES_VERSION,
  createHoopLegacyFreeAgentOffers,
  hoopLegacyRookieOpportunity,
  type HoopLegacyBuildInput,
  type HoopLegacyProspect,
} from '@hoop-rush/engine';
import { z } from 'zod';
import {
  HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES,
  prepareHoopLegacyCareerEntry,
  stableHoopLegacyPlayerVersionId,
} from './career-entry.ts';
import {
  hoopLegacyPendingFreeAgencyOf,
  type HoopLegacyPendingFreeAgencyDecision,
} from './free-agency.ts';
import { hoopLegacyLiveRosterPlayers } from './game.ts';
import {
  HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY,
  hoopLegacyAdditionPlayerStateOf,
  hoopLegacyCanonicalLeagueOf,
} from './offseason.ts';
import type { HoopLegacyCareerDependencies } from './ports.ts';

const openHoopLegacyCareerSchema = z
  .object({
    universeId: idSchema,
  })
  .strict();
export type OpenHoopLegacyCareerInput = z.input<typeof openHoopLegacyCareerSchema>;

export interface HoopLegacyPendingSigningDecision {
  readonly kind: 'required-signing';
  readonly careerId: string;
  readonly draftId: string;
  readonly prospectId: string;
  readonly displayName: string;
  readonly overall: number;
  readonly offers: readonly HoopLegacyUndraftedOffer[];
}

export interface HoopLegacyCareerSnapshot {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer | null;
  readonly draft: HoopLegacyDraftFacts | null;
  /** Present only while an undrafted prospect must choose a team. */
  readonly pendingSigning: HoopLegacyPendingSigningDecision | null;
  /** Present only while an active career is unsigned in free agency. */
  readonly pendingFreeAgency: HoopLegacyPendingFreeAgencyDecision | null;
}

export type StartHoopLegacyCareerInput = {
  readonly universeId: string;
  readonly expectedRevision: number;
  readonly commandId: string;
  readonly build: HoopLegacyBuildInput;
  readonly setup?: HoopLegacyCareerSetupSelection;
  readonly preDraftChoices?: HoopLegacyPreDraftChoices;
  readonly portraitId?: string;
  readonly startedAtIso: string;
};

export type SignHoopLegacyUndraftedProspectInput = {
  readonly universeId: string;
  readonly expectedRevision: number;
  readonly commandId: string;
  readonly draftId: string;
  readonly franchiseId: string;
  readonly contractKind: 'two-way' | 'training-camp';
  readonly signedAtIso: string;
};

export type StartHoopLegacyCareerOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyStartCareerReceipt;
    } & HoopLegacyCareerSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    };

export type SignHoopLegacyUndraftedProspectOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyUndraftedSigningReceipt;
    } & HoopLegacyCareerSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    };

export type DeclineHoopLegacyUndraftedProspectInput = z.input<
  typeof hoopLegacyUndraftedDeclineCommandSchema
>;

export type DeclineHoopLegacyUndraftedProspectOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyUndraftedDeclineReceipt;
    } & HoopLegacyCareerSnapshot)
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

function careerConflict(message: string): Error {
  return Object.assign(new Error(message), { name: 'SaveConflictError' });
}

function stablePersonId(seed: string, playerId: string): Id {
  return idSchema.parse(
    `person-${seasonDigestHex(`hoop-legacy-person-v1\u0000${seed}\u0000${playerId}`)}`,
  );
}

function stableCareerId(universeId: string, draftId: string): Id {
  return idSchema.parse(
    `hl-career-${seasonDigestHex(`hoop-legacy-career-v1\u0000${universeId}\u0000${draftId}`)}`,
  );
}

function leagueAdditionFor(input: {
  readonly prospect: HoopLegacyProspect;
  readonly franchiseId: string;
  readonly source: 'draft' | 'undrafted-signing';
  readonly draftPick: number | null;
  readonly universe: HoopLegacyUniverse;
}): HoopLegacyLeagueAddition {
  const player = input.prospect.player;
  const playerVersionId =
    player.playerVersionId ??
    stableHoopLegacyPlayerVersionId(
      input.universe.seed,
      input.universe.source.dataVersion,
      player.playerId,
    );
  return hoopLegacyLeagueAdditionSchema.parse({
    franchiseId: input.franchiseId,
    personId: stablePersonId(input.universe.seed, player.playerId),
    player: { ...player, playerVersionId },
    source: input.source,
    draftPick: input.draftPick,
    ...(input.prospect.developmentCaps === undefined
      ? {}
      : { developmentCaps: input.prospect.developmentCaps }),
    ...(input.prospect.riseProfile === undefined
      ? {}
      : { riseProfile: input.prospect.riseProfile }),
    ...(input.prospect.originStoryProfile === undefined
      ? {}
      : { originStoryProfile: input.prospect.originStoryProfile }),
  });
}

function rookieOpportunityFor(input: {
  readonly roster: readonly SimulationPlayer[];
  readonly prospect: HoopLegacyProspect;
  readonly pick: number | null;
  readonly round: number | null;
  readonly contractKind: 'two-way' | 'training-camp' | null;
  readonly readiness: number;
  readonly teamFit?: number;
}) {
  return hoopLegacyRookieOpportunity({
    controlledPlayerId: input.prospect.player.playerId,
    pick: input.pick,
    round: input.round,
    contractKind: input.contractKind,
    readiness: input.readiness,
    ...(input.teamFit === undefined ? {} : { teamFit: input.teamFit }),
    roster: [...input.roster],
  });
}

async function snapshotOf(
  universe: HoopLegacyUniverse,
  dependencies: HoopLegacyCareerDependencies,
): Promise<HoopLegacyCareerSnapshot> {
  const career = universe.career ?? null;
  if (career === null) {
    return {
      universe,
      career: null,
      draft: null,
      pendingSigning: null,
      pendingFreeAgency: null,
    };
  }
  const draft = await dependencies.repository.getDraft(universe.universeId, career.draftId);
  if (draft === null) {
    throw new Error(`hoop legacy: career ${career.careerId} is missing draft ${career.draftId}`);
  }
  let pendingSigning: HoopLegacyPendingSigningDecision | null = null;
  if (career.status === 'awaiting-signing') {
    const prospect = draft.prospects.find(
      (candidate) => candidate.prospectId === career.controlledPlayerId,
    );
    if (prospect === undefined) {
      throw new Error('hoop legacy: signing decision is missing the controlled prospect');
    }
    pendingSigning = {
      kind: 'required-signing',
      careerId: career.careerId,
      draftId: career.draftId,
      prospectId: career.controlledPlayerId,
      displayName: prospect.player.displayName,
      overall: prospect.overall,
      offers: career.pendingOffers,
    };
  }
  return {
    universe,
    career,
    draft,
    pendingSigning,
    pendingFreeAgency: hoopLegacyPendingFreeAgencyOf(universe),
  };
}

async function reloadSnapshot(
  universeId: string,
  dependencies: HoopLegacyCareerDependencies,
): Promise<HoopLegacyCareerSnapshot> {
  const universe = await dependencies.repository.open(universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  return snapshotOf(universe, dependencies);
}

/** Reopens the career state and any durable signing decision from the save. */
export async function openHoopLegacyCareer(
  input: OpenHoopLegacyCareerInput,
  dependencies: HoopLegacyCareerDependencies,
): Promise<HoopLegacyCareerSnapshot | null> {
  const parsed = openHoopLegacyCareerSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  return universe === null ? null : snapshotOf(universe, dependencies);
}

async function replayStartCareer(
  command: ReturnType<typeof hoopLegacyStartCareerCommandSchema.parse>,
  dependencies: HoopLegacyCareerDependencies,
): Promise<StartHoopLegacyCareerOutcome | null> {
  const stored = await dependencies.repository.getCareerCommand(command.commandId);
  if (stored === null) return null;
  if (stored.kind !== 'start-career') {
    throw careerConflict(
      `hoop legacy: command ${command.commandId} was reused with a different career request`,
    );
  }
  const storedCommand = hoopLegacyStartCareerCommandSchema.parse(stored.command);
  if (canonicalJson(normalizedStartCareerCommand(storedCommand)) !== canonicalJson(command)) {
    throw careerConflict(
      `hoop legacy: command ${command.commandId} was reused with a different career request`,
    );
  }
  return {
    kind: 'replayed',
    receipt: stored.receipt as HoopLegacyStartCareerReceipt,
    ...(await reloadSnapshot(command.universeId, dependencies)),
  };
}

function normalizedStartCareerCommand(
  command: ReturnType<typeof hoopLegacyStartCareerCommandSchema.parse>,
): ReturnType<typeof hoopLegacyStartCareerCommandSchema.parse> {
  return hoopLegacyStartCareerCommandSchema.parse({
    ...command,
    setup: command.setup ?? { mode: 'rise' },
    preDraftChoices: command.preDraftChoices ?? HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES,
  });
}

async function replayUndraftedSigning(
  command: ReturnType<typeof hoopLegacyUndraftedSigningCommandSchema.parse>,
  dependencies: HoopLegacyCareerDependencies,
): Promise<SignHoopLegacyUndraftedProspectOutcome | null> {
  const stored = await dependencies.repository.getCareerCommand(command.commandId);
  if (stored === null) return null;
  if (
    stored.kind !== 'undrafted-signing' ||
    canonicalJson(stored.command) !== canonicalJson(command)
  ) {
    throw careerConflict(
      `hoop legacy: command ${command.commandId} was reused with a different signing request`,
    );
  }
  return {
    kind: 'replayed',
    receipt: stored.receipt as HoopLegacyUndraftedSigningReceipt,
    ...(await reloadSnapshot(command.universeId, dependencies)),
  };
}

/**
 * Enters the first draft: builds the controlled prospect, generates a class
 * larger than the 60 draft slots, records the actual order and picks, scouts the
 * controlled prospect, and applies every drafted player to the live league
 * overlay. A drafted prospect starts active; an undrafted prospect stops at a
 * durable required signing decision.
 */
export async function startHoopLegacyCareer(
  input: StartHoopLegacyCareerInput,
  dependencies: HoopLegacyCareerDependencies,
): Promise<StartHoopLegacyCareerOutcome> {
  const command = normalizedStartCareerCommand(hoopLegacyStartCareerCommandSchema.parse(input));
  const replayed = await replayStartCareer(command, dependencies);
  if (replayed !== null) return replayed;

  const universe = await dependencies.repository.open(command.universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${command.universeId} was not found`);
  }
  if (universe.revision !== command.expectedRevision) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
    };
  }
  if (universe.nextFixtureIndex !== 0) {
    throw careerConflict('hoop legacy: a career must enter before the first played fixture');
  }
  if ((universe.career ?? null) !== null) {
    throw careerConflict('hoop legacy: this universe already has a controlled career');
  }

  const entry = prepareHoopLegacyCareerEntry({
    universe,
    build: command.build,
    setup: command.setup,
    preDraftChoices: command.preDraftChoices,
    ...(command.portraitId === undefined ? {} : { portraitId: command.portraitId }),
  });
  const controlled = entry.controlledProspect;
  const draft = entry.draft;
  const classProspects = draft.prospects;
  const scouting = entry.scouting;

  /**
   * Every actual draft pick joins its team's live roster in pick order,
   * including the controlled prospect at his recorded pick. When a pinned
   * team plus its picks would pass the 20-player cap, the entry materializes
   * the canonical league instead and releases fringe players to free agency
   * (see `hoopLegacyCanonicalLeagueOf`), so no pick is dropped and the
   * drafted controlled prospect always keeps his placement.
   */
  const classById = new Map(classProspects.map((prospect) => [prospect.prospectId, prospect]));
  const additions: HoopLegacyLeagueAddition[] = [];
  for (const pick of draft.picks) {
    const prospect = classById.get(pick.prospectId);
    if (prospect === undefined) {
      throw new Error(`hoop legacy: draft pick ${String(pick.pick)} lost its prospect`);
    }
    additions.push(
      leagueAdditionFor({
        prospect,
        franchiseId: pick.franchiseId,
        source: 'draft',
        draftPick: pick.pick,
        universe,
      }),
    );
  }

  const draftFacts: HoopLegacyDraftFacts = hoopLegacyDraftFactsSchema.parse({
    factsVersion: 1,
    rulesVersion: HOOP_LEGACY_DRAFT_RULES_VERSION,
    creationRulesVersion: HOOP_LEGACY_CREATION_RULES_VERSION,
    draftId: draft.draftId,
    seed: draft.seed,
    classSize: classProspects.length,
    order: draft.order.map((entry) => ({ ...entry })),
    picks: draft.picks.map((pick) => ({
      pick: pick.pick,
      round: pick.round,
      franchiseId: pick.franchiseId,
      prospectId: pick.prospectId,
      readiness: pick.readiness,
      upside: pick.upside,
      teamFit: pick.teamFit,
      score: pick.score,
      ...(pick.preDraftAdjustment === undefined
        ? {}
        : { preDraftAdjustment: pick.preDraftAdjustment }),
    })),
    prospects: classProspects,
    userProspectId: controlled.prospectId,
    userOutcome: draft.userOutcome,
    undraftedOffers: draft.undraftedOffers.map((offer) => ({ ...offer })),
    scouting,
    setup: entry.setup,
    preDraftReport: entry.preDraftReport,
    signedFranchiseId: null,
    signedContractKind: null,
    signedAtIso: null,
  });

  const placement =
    draftFacts.userOutcome.kind === 'drafted'
      ? {
          kind: 'drafted' as const,
          pick: draftFacts.userOutcome.pick,
          round: draftFacts.userOutcome.round,
          franchiseId: draftFacts.userOutcome.franchiseId,
        }
      : null;
  const drafted = placement !== null;
  if (placement !== null && !classById.has(controlled.prospectId)) {
    throw new Error('hoop legacy: drafted controlled prospect is missing from the class');
  }
  const additionCountByFranchise = new Map<string, number>();
  for (const addition of additions) {
    additionCountByFranchise.set(
      addition.franchiseId,
      (additionCountByFranchise.get(addition.franchiseId) ?? 0) + 1,
    );
  }
  const exceedsRosterCap = universe.pinnedRoster.franchises.some(
    (franchise) =>
      franchise.players.length + (additionCountByFranchise.get(franchise.franchiseId) ?? 0) >
      HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  );
  const league: HoopLegacyLeague = exceedsRosterCap
    ? hoopLegacyCanonicalLeagueOf({
        universe,
        additions,
        draftProspects: new Map(
          classProspects.map((prospect) => [
            prospect.prospectId,
            { age: prospect.age, truePotentialOverall: prospect.truePotentialOverall },
          ]),
        ),
        protectedPlayerId: drafted ? controlled.prospectId : null,
      })
    : { version: 1, additions };

  const careerId = stableCareerId(universe.universeId, draftFacts.draftId);
  const draftedPick =
    placement === null
      ? undefined
      : draftFacts.picks.find((pick) => pick.prospectId === controlled.prospectId);
  const opportunity =
    placement === null
      ? null
      : rookieOpportunityFor({
          roster: hoopLegacyLiveRosterPlayers(
            { ...universe, league, career: null },
            placement.franchiseId,
          ),
          prospect: controlled,
          pick: placement.pick,
          round: placement.round,
          contractKind: null,
          readiness: draftedPick?.readiness ?? controlled.overall,
          ...(draftedPick === undefined ? {} : { teamFit: draftedPick.teamFit }),
        });
  // The explicit builder-chosen primary survives the canonical playable-set
  // sort on the prospect and roster rows; the build is the fallback source for
  // a prospect that somehow carries no recorded primary.
  const primaryCandidate = controlled.primaryPosition ?? command.build.positions[0];
  const primaryPosition =
    primaryCandidate !== undefined && controlled.player.positions.includes(primaryCandidate)
      ? primaryCandidate
      : undefined;
  const career: HoopLegacyCareer = {
    careerId,
    controlledPlayerId: controlled.prospectId,
    ...(primaryPosition === undefined ? {} : { primaryPosition }),
    controlledPersonId: stablePersonId(universe.seed, controlled.prospectId),
    controlledPlayerVersionId: stableHoopLegacyPlayerVersionId(
      universe.seed,
      universe.source.dataVersion,
      controlled.prospectId,
    ),
    draftId: draftFacts.draftId,
    status: drafted ? 'active' : 'awaiting-signing',
    placement,
    role: opportunity?.role ?? null,
    ...(opportunity === null
      ? {}
      : { investment: opportunity.investment, outlook: opportunity.outlook }),
    pendingOffers: drafted ? [] : draftFacts.undraftedOffers.map((offer) => ({ ...offer })),
    rulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
    startedAtIso: command.startedAtIso,
  };
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: command.expectedRevision + 1,
    league,
    career,
  };
  const commit = hoopLegacyStartCareerCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    draft: draftFacts,
  });
  try {
    const result = await dependencies.repository.commitStartCareer(commit);
    return {
      kind: result.status,
      receipt: result.receipt,
      ...(await reloadSnapshot(command.universeId, dependencies)),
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

/**
 * Accepts one stored undrafted offer. The offer identity comes from the saved
 * draft, never from a re-rolled list, and the roster assignment plus career,
 * draft, and command receipt commit atomically.
 */
export async function signHoopLegacyUndraftedProspect(
  input: SignHoopLegacyUndraftedProspectInput,
  dependencies: HoopLegacyCareerDependencies,
): Promise<SignHoopLegacyUndraftedProspectOutcome> {
  const command = hoopLegacyUndraftedSigningCommandSchema.parse(input);
  const replayed = await replayUndraftedSigning(command, dependencies);
  if (replayed !== null) return replayed;

  const universe = await dependencies.repository.open(command.universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${command.universeId} was not found`);
  }
  if (universe.revision !== command.expectedRevision) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
    };
  }
  const career = universe.career ?? null;
  if (career === null || career.status !== 'awaiting-signing') {
    throw careerConflict('hoop legacy: this career does not have a required signing decision');
  }
  if (career.draftId !== command.draftId) {
    throw careerConflict('hoop legacy: the signing command names a different draft');
  }
  const draft = await dependencies.repository.getDraft(universe.universeId, command.draftId);
  if (draft === null) {
    throw new Error(`hoop legacy: draft ${command.draftId} was not found`);
  }
  const offer = draft.undraftedOffers.find(
    (candidate) =>
      candidate.franchiseId === command.franchiseId &&
      candidate.contractKind === command.contractKind,
  );
  if (offer === undefined) {
    throw careerConflict('hoop legacy: the selected signing offer is not on the saved decision');
  }
  const prospect = draft.prospects.find(
    (candidate) => candidate.prospectId === career.controlledPlayerId,
  );
  if (prospect === undefined) {
    throw new Error('hoop legacy: the controlled prospect is missing from the saved draft');
  }
  const existingRoster = hoopLegacyLiveRosterPlayers(universe, command.franchiseId);
  if (existingRoster.some((player) => player.playerId === career.controlledPlayerId)) {
    throw careerConflict('hoop legacy: the controlled player is already on a live roster');
  }
  if (existingRoster.length >= HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
    throw careerConflict(`hoop legacy: ${command.franchiseId} has no room for the signing`);
  }

  const addition = leagueAdditionFor({
    prospect,
    franchiseId: command.franchiseId,
    source: 'undrafted-signing',
    draftPick: null,
    universe,
  });
  const currentLeague = universe.league;
  let nextLeague: HoopLegacyLeague;
  let rosterForOpportunity: readonly SimulationPlayer[];
  if (currentLeague?.version === 2) {
    const team = currentLeague.teams.find(
      (candidate) => candidate.franchiseId === command.franchiseId,
    );
    if (team === undefined) {
      throw careerConflict(`hoop legacy: ${command.franchiseId} is not a live franchise`);
    }
    const state = hoopLegacyAdditionPlayerStateOf({
      addition,
      age: prospect.age,
      potentialOverall: prospect.truePotentialOverall,
    });
    nextLeague = {
      ...currentLeague,
      teams: currentLeague.teams.map((candidate) =>
        candidate.franchiseId === command.franchiseId
          ? { ...candidate, roster: [...candidate.roster, state] }
          : candidate,
      ),
    };
    rosterForOpportunity = [...team.roster.map((state) => state.player), addition.player];
  } else {
    const additions = [...(currentLeague?.version === 1 ? currentLeague.additions : []), addition];
    nextLeague = { version: 1, additions };
    rosterForOpportunity = hoopLegacyLiveRosterPlayers(
      { ...universe, league: nextLeague, career: null },
      command.franchiseId,
    );
  }
  const opportunity = rookieOpportunityFor({
    roster: rosterForOpportunity,
    prospect,
    pick: null,
    round: null,
    contractKind: command.contractKind,
    readiness: prospect.overall,
    teamFit: offer.teamFit,
  });
  const nextCareer: HoopLegacyCareer = {
    ...career,
    status: 'active',
    placement: {
      kind: 'signed',
      franchiseId: command.franchiseId,
      contractKind: command.contractKind,
    },
    role: opportunity.role,
    investment: opportunity.investment,
    outlook: opportunity.outlook,
    pendingOffers: [],
  };
  const nextDraft: HoopLegacyDraftFacts = {
    ...draft,
    signedFranchiseId: command.franchiseId,
    signedContractKind: command.contractKind,
    signedAtIso: command.signedAtIso,
  };
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: command.expectedRevision + 1,
    league: nextLeague,
    career: nextCareer,
  };
  const commit = hoopLegacyUndraftedSigningCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    draft: nextDraft,
  });
  try {
    const result = await dependencies.repository.commitUndraftedSigning(commit);
    return {
      kind: result.status,
      receipt: result.receipt,
      ...(await reloadSnapshot(command.universeId, dependencies)),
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

/**
 * Declines every recorded undrafted offer and enters the canonical free-agent
 * market under the exact draft identity. The stored draft facts (picks,
 * offers, scouting) are evidence and never change; the career simply clears
 * its signing choices. From here the existing unsigned-recovery tryouts and
 * veteran signing path serve the athlete.
 */
export async function declineHoopLegacyUndraftedProspect(
  input: DeclineHoopLegacyUndraftedProspectInput,
  dependencies: HoopLegacyCareerDependencies,
): Promise<DeclineHoopLegacyUndraftedProspectOutcome> {
  const command = hoopLegacyUndraftedDeclineCommandSchema.parse(input);
  const stored = await dependencies.repository.getCareerCommand(command.commandId);
  if (stored !== null) {
    if (
      stored.kind !== 'undrafted-decline' ||
      canonicalJson(stored.command) !== canonicalJson(command)
    ) {
      throw careerConflict(
        `hoop legacy: command ${command.commandId} was reused with a different decline request`,
      );
    }
    return {
      kind: 'replayed',
      receipt: stored.receipt as HoopLegacyUndraftedDeclineReceipt,
      ...(await reloadSnapshot(command.universeId, dependencies)),
    };
  }

  const universe = await dependencies.repository.open(command.universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${command.universeId} was not found`);
  }
  if (universe.revision !== command.expectedRevision) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
    };
  }
  const career = universe.career ?? null;
  if (career === null || career.status !== 'awaiting-signing') {
    throw careerConflict('hoop legacy: this career does not have a required signing decision');
  }
  if (career.draftId !== command.draftId) {
    throw careerConflict('hoop legacy: the decline command names a different draft');
  }
  const draft = await dependencies.repository.getDraft(universe.universeId, command.draftId);
  if (draft === null) {
    throw new Error(`hoop legacy: draft ${command.draftId} was not found`);
  }
  const prospect = draft.prospects.find(
    (candidate) => candidate.prospectId === career.controlledPlayerId,
  );
  if (prospect === undefined) {
    throw new Error('hoop legacy: the controlled prospect is missing from the saved draft');
  }
  const currentLeague = universe.league;
  const alreadyLive =
    currentLeague?.version === 2
      ? currentLeague.teams.some((team) =>
          team.roster.some((state) => state.player.playerId === career.controlledPlayerId),
        ) ||
        currentLeague.freeAgents.some(
          (state) => state.player.playerId === career.controlledPlayerId,
        )
      : currentLeague?.version === 1
        ? currentLeague.additions.some(
            (addition) => addition.player.playerId === career.controlledPlayerId,
          )
        : false;
  if (alreadyLive) {
    throw careerConflict('hoop legacy: the controlled player is already on a live roster');
  }
  const playerVersionId =
    prospect.player.playerVersionId ??
    stableHoopLegacyPlayerVersionId(
      universe.seed,
      universe.source.dataVersion,
      prospect.player.playerId,
    );
  if (playerVersionId !== career.controlledPlayerVersionId) {
    throw careerConflict('hoop legacy: the saved draft identity does not match the career');
  }
  const freeAgentState: HoopLegacyPlayerState = {
    player: { ...prospect.player, playerVersionId },
    personId: career.controlledPersonId,
    age: prospect.age,
    contract: {
      yearsRemaining: 0,
      annualSalary: HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY,
    },
    potentialOverall: prospect.truePotentialOverall,
    ...(prospect.developmentCaps === undefined
      ? {}
      : { developmentCaps: prospect.developmentCaps }),
    availability: { playerId: career.controlledPlayerId, available: true },
    development: { bankedPoints: 0, plan: null },
  };
  const nextLeague =
    currentLeague?.version === 2
      ? { ...currentLeague, freeAgents: [...currentLeague.freeAgents, freeAgentState] }
      : hoopLegacyCanonicalLeagueOf({
          universe,
          additions: currentLeague?.version === 1 ? currentLeague.additions : [],
          draftProspects: new Map(
            draft.prospects.map((candidate) => [
              candidate.prospectId,
              {
                age: candidate.age,
                truePotentialOverall: candidate.truePotentialOverall,
              },
            ]),
          ),
          protectedPlayerId: null,
          extraFreeAgents: [freeAgentState],
        });
  const offers = createHoopLegacyFreeAgentOffers({
    seed: universe.seed,
    seasonKey: universe.seasonKey,
    player: { player: freeAgentState.player, age: freeAgentState.age },
    teams: nextLeague.teams.map((team) => ({
      franchiseId: team.franchiseId,
      roster: team.roster.map((state) => ({ player: state.player, age: state.age })),
    })),
  });
  const nextCareer: HoopLegacyCareer = {
    ...career,
    status: 'free-agent',
    placement: null,
    role: null,
    pendingOffers: [],
    freeAgentOffers: offers.map((offer) => ({ ...offer, role: { ...offer.role } })),
    retirement: null,
  };
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: command.expectedRevision + 1,
    league: nextLeague,
    career: nextCareer,
  };
  const receipt: HoopLegacyUndraftedDeclineReceipt = {
    commandId: command.commandId,
    universeId: command.universeId,
    revisionBefore: universe.revision,
    revisionAfter: universe.revision + 1,
    draftId: career.draftId,
    careerId: career.careerId,
    controlledPlayerId: career.controlledPlayerId,
    declinedAtIso: command.declinedAtIso,
  };
  const commit = hoopLegacyUndraftedDeclineCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    receipt,
  });
  try {
    const result = await dependencies.repository.commitUndraftedDecline(commit);
    return {
      kind: result.status,
      receipt: result.receipt,
      ...(await reloadSnapshot(command.universeId, dependencies)),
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

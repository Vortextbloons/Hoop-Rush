import {
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  canonicalJson,
  hoopLegacyDraftFactsSchema,
  hoopLegacyLeagueAdditionSchema,
  hoopLegacyStartCareerCommandSchema,
  hoopLegacyStartCareerCommitInputSchema,
  hoopLegacyUndraftedSigningCommandSchema,
  hoopLegacyUndraftedSigningCommitInputSchema,
  idSchema,
  seasonDigestHex,
  type HoopLegacyCareer,
  type HoopLegacyCareerSetupSelection,
  type HoopLegacyDraftFacts,
  type HoopLegacyLeagueAddition,
  type HoopLegacyPreDraftChoices,
  type HoopLegacyStartCareerReceipt,
  type HoopLegacyUndraftedOffer,
  type HoopLegacyUndraftedSigningReceipt,
  type HoopLegacyUniverse,
  type Id,
} from '@hoop-rush/data-contracts';
import {
  HOOP_LEGACY_CREATION_RULES_VERSION,
  HOOP_LEGACY_DRAFT_RULES_VERSION,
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
  readonly universe: HoopLegacyUniverse;
  readonly additions: readonly HoopLegacyLeagueAddition[];
  readonly franchiseId: string;
  readonly prospect: HoopLegacyProspect;
  readonly pick: number | null;
  readonly round: number | null;
  readonly contractKind: 'two-way' | 'training-camp' | null;
  readonly readiness: number;
  readonly teamFit?: number;
}) {
  const rosterUniverse: HoopLegacyUniverse = {
    ...input.universe,
    league: { version: 1, additions: [...input.additions] },
    career: null,
  };
  return hoopLegacyRookieOpportunity({
    controlledPlayerId: input.prospect.player.playerId,
    pick: input.pick,
    round: input.round,
    contractKind: input.contractKind,
    readiness: input.readiness,
    ...(input.teamFit === undefined ? {} : { teamFit: input.teamFit }),
    roster: hoopLegacyLiveRosterPlayers(rosterUniverse, input.franchiseId),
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
   * V1 roster turnover: every actual draft pick joins its team's live roster.
   * A 16â€“18 man pinned team plus two picks stays within the 20-player contract
   * cap, so no cuts are needed yet; offseason releases belong to the later
   * career milestone.
   */
  const classById = new Map(classProspects.map((prospect) => [prospect.prospectId, prospect]));
  const additions: HoopLegacyLeagueAddition[] = [];
  for (const pick of draft.picks) {
    if (pick.prospectId === controlled.prospectId) continue;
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
  if (placement !== null) {
    const prospect = classById.get(controlled.prospectId);
    if (prospect === undefined) {
      throw new Error('hoop legacy: drafted controlled prospect is missing from the class');
    }
    additions.push(
      leagueAdditionFor({
        prospect,
        franchiseId: placement.franchiseId,
        source: 'draft',
        draftPick: placement.pick,
        universe,
      }),
    );
  }

  const careerId = stableCareerId(universe.universeId, draftFacts.draftId);
  const draftedPick =
    placement === null
      ? undefined
      : draftFacts.picks.find((pick) => pick.prospectId === controlled.prospectId);
  const opportunity =
    placement === null
      ? null
      : rookieOpportunityFor({
          universe,
          additions,
          franchiseId: placement.franchiseId,
          prospect: controlled,
          pick: placement.pick,
          round: placement.round,
          contractKind: null,
          readiness: draftedPick?.readiness ?? controlled.overall,
          ...(draftedPick === undefined ? {} : { teamFit: draftedPick.teamFit }),
        });
  const career: HoopLegacyCareer = {
    careerId,
    controlledPlayerId: controlled.prospectId,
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
    league: { version: 1, additions },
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
  const additions = [
    ...(universe.league?.version === 1 ? universe.league.additions : []),
    addition,
  ];
  const opportunity = rookieOpportunityFor({
    universe,
    additions,
    franchiseId: command.franchiseId,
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
    league: {
      version: 1,
      additions,
    },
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

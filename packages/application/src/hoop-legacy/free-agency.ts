import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  canonicalJson,
  hoopLegacyFreeAgentSigningCommandSchema,
  hoopLegacyFreeAgentSigningCommitInputSchema,
  idSchema,
  type HoopLegacyCareer,
  type HoopLegacyFreeAgentOffer,
  type HoopLegacyFreeAgentSigningReceipt,
  type HoopLegacyPlayerState,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  createHoopLegacyContractCapBreakerGrant,
  createHoopLegacyFreeAgentOffers,
  hoopLegacyPlayerOverall,
} from '@hoop-rush/engine';
import { z } from 'zod';
import type { HoopLegacyCareerDependencies } from './ports.ts';

const openFreeAgencySchema = z.object({ universeId: idSchema }).strict();
export type OpenHoopLegacyFreeAgencyInput = z.input<typeof openFreeAgencySchema>;

export interface HoopLegacyPendingFreeAgencyDecision {
  readonly kind: 'free-agent-offers';
  readonly careerId: string;
  readonly playerId: string;
  readonly displayName: string;
  readonly age: number;
  readonly overall: number;
  readonly offers: readonly HoopLegacyFreeAgentOffer[];
}

export interface HoopLegacyFreeAgencySnapshot {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer | null;
  readonly pendingFreeAgency: HoopLegacyPendingFreeAgencyDecision | null;
}

export type SignHoopLegacyFreeAgentInput = z.input<typeof hoopLegacyFreeAgentSigningCommandSchema>;

export type SignHoopLegacyFreeAgentOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyFreeAgentSigningReceipt;
    } & HoopLegacyFreeAgencySnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    };

function careerConflict(message: string): Error {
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

function freeAgentStateOf(
  universe: HoopLegacyUniverse,
  career: HoopLegacyCareer,
): HoopLegacyPlayerState | null {
  if (universe.league?.version !== 2) return null;
  return (
    universe.league.freeAgents.find(
      (candidate) => candidate.player.playerId === career.controlledPlayerId,
    ) ?? null
  );
}

/**
 * Returns the saved veteran market, or derives the same deterministic market
 * for current-format careers that became unsigned before offers were stored.
 */
export function hoopLegacyFreeAgentOffersOf(
  universe: HoopLegacyUniverse,
  career: HoopLegacyCareer,
): readonly HoopLegacyFreeAgentOffer[] {
  const stored = career.freeAgentOffers ?? [];
  if (stored.length > 0) return stored.map((offer) => ({ ...offer, role: { ...offer.role } }));
  const league = universe.league;
  const player = freeAgentStateOf(universe, career);
  if (league?.version !== 2 || player === null) return [];
  return createHoopLegacyFreeAgentOffers({
    seed: universe.seed,
    seasonKey: universe.seasonKey,
    player: { player: player.player, age: player.age },
    teams: league.teams.map((team) => ({
      franchiseId: team.franchiseId,
      roster: team.roster.map((candidate) => ({
        player: candidate.player,
        age: candidate.age,
      })),
    })),
  });
}

export function hoopLegacyPendingFreeAgencyOf(
  universe: HoopLegacyUniverse,
): HoopLegacyPendingFreeAgencyDecision | null {
  const career = universe.career ?? null;
  if (career === null || career.status !== 'free-agent') return null;
  const player = freeAgentStateOf(universe, career);
  if (player === null) {
    throw new Error(
      `hoop legacy: free-agent career ${career.careerId} is missing its controlled player`,
    );
  }
  return {
    kind: 'free-agent-offers',
    careerId: career.careerId,
    playerId: career.controlledPlayerId,
    displayName: player.player.displayName,
    age: player.age,
    overall: hoopLegacyPlayerOverall(player.player),
    offers: hoopLegacyFreeAgentOffersOf(universe, career),
  };
}

function snapshotOf(universe: HoopLegacyUniverse): HoopLegacyFreeAgencySnapshot {
  return {
    universe,
    career: universe.career ?? null,
    pendingFreeAgency: hoopLegacyPendingFreeAgencyOf(universe),
  };
}

async function reloadSnapshot(
  universeId: string,
  dependencies: HoopLegacyCareerDependencies,
): Promise<HoopLegacyFreeAgencySnapshot> {
  const universe = await dependencies.repository.open(universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  return snapshotOf(universe);
}

/** Reopens the unsigned athlete and the deterministic offers already on the save. */
export async function openHoopLegacyFreeAgency(
  input: OpenHoopLegacyFreeAgencyInput,
  dependencies: HoopLegacyCareerDependencies,
): Promise<HoopLegacyFreeAgencySnapshot | null> {
  const parsed = openFreeAgencySchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  return universe === null ? null : snapshotOf(universe);
}

/**
 * Accepts one stored (or deterministically derived) veteran offer. The player
 * keeps the identity, age, availability, and development state they carried in
 * free agency; only the contract, canonical roster row, and career placement
 * change, and all of it commits atomically with the command receipt.
 */
export async function signHoopLegacyFreeAgent(
  input: SignHoopLegacyFreeAgentInput,
  dependencies: HoopLegacyCareerDependencies,
): Promise<SignHoopLegacyFreeAgentOutcome> {
  const command = hoopLegacyFreeAgentSigningCommandSchema.parse(input);
  const stored = await dependencies.repository.getCareerCommand(command.commandId);
  if (stored !== null) {
    if (
      stored.kind !== 'free-agent-signing' ||
      canonicalJson(stored.command) !== canonicalJson(command)
    ) {
      throw careerConflict(
        `hoop legacy: command ${command.commandId} was reused with a different signing request`,
      );
    }
    return {
      kind: 'replayed',
      receipt: stored.receipt as HoopLegacyFreeAgentSigningReceipt,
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
  if (career === null || career.status !== 'free-agent') {
    throw careerConflict('hoop legacy: this career does not have a free-agent decision');
  }
  const league = universe.league;
  if (league?.version !== 2) {
    throw careerConflict('hoop legacy: the free-agent market needs a canonical league');
  }
  const freeAgent = freeAgentStateOf(universe, career);
  if (freeAgent === null) {
    throw careerConflict('hoop legacy: the controlled player is not in free agency');
  }
  const offers = hoopLegacyFreeAgentOffersOf(universe, career);
  const offer = offers.find(
    (candidate) => canonicalJson(candidate) === canonicalJson(command.offer),
  );
  if (offer === undefined) {
    throw careerConflict('hoop legacy: the selected offer is not on the saved free-agent market');
  }
  const team = league.teams.find((candidate) => candidate.franchiseId === offer.franchiseId);
  if (team === undefined) {
    throw careerConflict(`hoop legacy: ${offer.franchiseId} is not a live franchise`);
  }
  if (team.roster.length >= HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
    throw careerConflict(`hoop legacy: ${offer.franchiseId} has no room for the signing`);
  }
  if (team.roster.some((candidate) => candidate.player.playerId === career.controlledPlayerId)) {
    throw careerConflict('hoop legacy: the controlled player is already on a live roster');
  }
  const playerVersionId = freeAgent.player.playerVersionId;
  if (playerVersionId === undefined) {
    throw careerConflict('hoop legacy: the free agent has no stable player version');
  }
  const signedState: HoopLegacyPlayerState = {
    ...freeAgent,
    contract: {
      yearsRemaining: offer.yearsRemaining,
      annualSalary: offer.annualSalary,
    },
  };
  const nextTeams = league.teams.map((candidate) =>
    candidate.franchiseId === offer.franchiseId
      ? { ...candidate, roster: [...candidate.roster, signedState] }
      : candidate,
  );
  const contractGrant =
    offer.perk === 'cap-breaker' &&
    universe.universeKind === 'standard' &&
    freeAgent.developmentCaps !== undefined
      ? createHoopLegacyContractCapBreakerGrant({
          offerId: offer.offerId,
          franchiseId: offer.franchiseId,
          seasonKey: universe.seasonKey,
          grantedAtIso: command.signedAtIso,
        })
      : null;
  const grants = [...(career.capBreakerGrants ?? [])];
  if (contractGrant !== null && !grants.some((grant) => grant.grantId === contractGrant.grantId)) {
    grants.push(contractGrant);
  }
  const nextCareer: HoopLegacyCareer = {
    ...career,
    controlledPlayerVersionId: playerVersionId,
    status: 'active',
    placement: { kind: 'free-agent', franchiseId: offer.franchiseId },
    role: { ...offer.role },
    pendingOffers: [],
    freeAgentOffers: [],
    retirement: null,
    ...(grants.length === 0 ? {} : { capBreakerGrants: grants }),
  };
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: command.expectedRevision + 1,
    league: {
      ...league,
      teams: nextTeams,
      freeAgents: league.freeAgents.filter(
        (candidate) => candidate.player.playerId !== career.controlledPlayerId,
      ),
    },
    career: nextCareer,
  };
  const commit = hoopLegacyFreeAgentSigningCommitInputSchema.parse({
    command,
    universe: nextUniverse,
  });
  try {
    const result = await dependencies.repository.commitFreeAgentSigning(commit);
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

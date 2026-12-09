import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  canonicalJson,
  hoopLegacyUnsignedRecoveryCommandSchema,
  hoopLegacyUnsignedRecoveryCommitInputSchema,
  idSchema,
  seasonDigestHex,
  type HoopLegacyCareer,
  type HoopLegacyFreeAgentOffer,
  type HoopLegacyPlayerState,
  type HoopLegacyUnsignedRecoveryAttempt,
  type HoopLegacyUnsignedRecoveryReceipt,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  HOOP_LEGACY_UNSIGNED_RECOVERY_MAX_ATTEMPTS_PER_SEASON,
  evaluateHoopLegacyUnsignedTryout,
  hoopLegacyFreeAgencyTeamFit,
  hoopLegacyPlayerOverall,
  resolveHoopLegacyPrimaryPosition,
  hoopLegacyUnsignedRecoveryOffers,
} from '@hoop-rush/engine';
import { z } from 'zod';
import { hoopLegacyFreeAgentOffersOf } from './free-agency.ts';
import type { HoopLegacyCareerDependencies } from './ports.ts';

const openUnsignedRecoverySchema = z.object({ universeId: idSchema }).strict();
export type OpenHoopLegacyUnsignedRecoveryInput = z.input<typeof openUnsignedRecoverySchema>;

export type AttemptHoopLegacyUnsignedRecoveryInput = z.input<
  typeof hoopLegacyUnsignedRecoveryCommandSchema
>;

export interface HoopLegacyUnsignedRecoveryOpening {
  readonly franchiseId: string;
  readonly displayName: string;
  readonly rosterSize: number;
  readonly rosterSpots: number;
  /** Honest depth fit for this athlete on that team (0–100). */
  readonly fit: number;
  readonly playersAheadAtPosition: number;
}

export interface HoopLegacyUnsignedRecoverySnapshot {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer | null;
  /** The unsigned athlete's saved identity; null unless the career is unsigned. */
  readonly player: {
    readonly playerId: string;
    readonly displayName: string;
    readonly age: number;
    readonly overall: number;
    readonly positions: readonly string[];
  } | null;
  /** Teams with a real roster opening, best fit first. */
  readonly openings: readonly HoopLegacyUnsignedRecoveryOpening[];
  /** The athlete's current saved (or deterministically derived) market. */
  readonly offers: readonly HoopLegacyFreeAgentOffer[];
  readonly attempts: readonly HoopLegacyUnsignedRecoveryAttempt[];
  readonly attemptsThisSeason: number;
  readonly maxAttemptsPerSeason: number;
  readonly canAttempt: boolean;
  readonly lastAttempt: HoopLegacyUnsignedRecoveryAttempt | null;
}

export type HoopLegacyUnsignedRecoveryOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyUnsignedRecoveryReceipt;
    } & HoopLegacyUnsignedRecoverySnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    };

function recoveryConflict(message: string): Error {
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

function unsignedStateOf(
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

function attemptsThisSeasonOf(
  career: HoopLegacyCareer,
  seasonKey: string,
): readonly HoopLegacyUnsignedRecoveryAttempt[] {
  return (career.unsignedRecoveryAttempts ?? []).filter(
    (attempt) => attempt.seasonKey === seasonKey,
  );
}

function snapshotOf(universe: HoopLegacyUniverse): HoopLegacyUnsignedRecoverySnapshot {
  const career = universe.career ?? null;
  const base: HoopLegacyUnsignedRecoverySnapshot = {
    universe,
    career,
    player: null,
    openings: [],
    offers: [],
    attempts: [],
    attemptsThisSeason: 0,
    maxAttemptsPerSeason: HOOP_LEGACY_UNSIGNED_RECOVERY_MAX_ATTEMPTS_PER_SEASON,
    canAttempt: false,
    lastAttempt: null,
  };
  if (career === null || career.status !== 'free-agent') return base;
  const state = unsignedStateOf(universe, career);
  if (state === null) {
    throw new Error(
      `hoop legacy: free-agent career ${career.careerId} is missing its controlled player`,
    );
  }
  const league = universe.league;
  if (league?.version !== 2) return base;
  const overall = hoopLegacyPlayerOverall(state.player);
  const primary = resolveHoopLegacyPrimaryPosition(state.player.positions, career.primaryPosition);
  const openings: HoopLegacyUnsignedRecoveryOpening[] = league.teams
    .filter((team) => team.roster.length < HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM)
    .map((team) => {
      const franchise = universe.pinnedRoster.franchises.find(
        (candidate) => candidate.franchiseId === team.franchiseId,
      );
      return {
        franchiseId: team.franchiseId,
        displayName: franchise?.displayName ?? team.franchiseId,
        rosterSize: team.roster.length,
        rosterSpots: HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM - team.roster.length,
        fit: hoopLegacyFreeAgencyTeamFit(
          {
            franchiseId: team.franchiseId,
            roster: team.roster.map((candidate) => ({
              player: candidate.player,
              age: candidate.age,
            })),
          },
          { player: state.player, age: state.age },
        ),
        playersAheadAtPosition:
          primary === undefined
            ? 0
            : team.roster.filter(
                (candidate) =>
                  candidate.player.positions.includes(primary) &&
                  hoopLegacyPlayerOverall(candidate.player) > overall,
              ).length,
      };
    })
    .sort((left, right) => right.fit - left.fit);
  const attempts = career.unsignedRecoveryAttempts ?? [];
  const thisSeason = attemptsThisSeasonOf(career, universe.seasonKey);
  return {
    universe,
    career,
    player: {
      playerId: state.player.playerId,
      displayName: state.player.displayName,
      age: state.age,
      overall,
      positions: [...state.player.positions],
    },
    openings,
    offers: hoopLegacyFreeAgentOffersOf(universe, career),
    attempts,
    attemptsThisSeason: thisSeason.length,
    maxAttemptsPerSeason: HOOP_LEGACY_UNSIGNED_RECOVERY_MAX_ATTEMPTS_PER_SEASON,
    canAttempt:
      thisSeason.length < HOOP_LEGACY_UNSIGNED_RECOVERY_MAX_ATTEMPTS_PER_SEASON &&
      openings.length > 0,
    lastAttempt: attempts[attempts.length - 1] ?? null,
  };
}

async function reloadSnapshot(
  universeId: string,
  dependencies: HoopLegacyCareerDependencies,
): Promise<HoopLegacyUnsignedRecoverySnapshot> {
  const universe = await dependencies.repository.open(universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  return snapshotOf(universe);
}

/** Reopens the unsigned athlete, the real openings, and every saved tryout. */
export async function openHoopLegacyUnsignedRecovery(
  input: OpenHoopLegacyUnsignedRecoveryInput,
  dependencies: HoopLegacyCareerDependencies,
): Promise<HoopLegacyUnsignedRecoverySnapshot | null> {
  const parsed = openUnsignedRecoverySchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  return universe === null ? null : snapshotOf(universe);
}

function attemptIdOf(input: {
  readonly universeId: string;
  readonly commandId: string;
}): HoopLegacyUnsignedRecoveryAttempt['attemptId'] {
  return idSchema.parse(
    `hl-recovery-${seasonDigestHex(
      `hoop-legacy-unsigned-recovery-v1\u0000${input.universeId}\u0000${input.commandId}`,
    )}`,
  );
}

/**
 * Takes one unsigned tryout: specialist work banks one point toward the focus
 * cap, the target club judges the honest evidence, and the verdict — decline
 * or a real signable offer — commits atomically with the saved market.
 */
export async function attemptHoopLegacyUnsignedRecovery(
  input: AttemptHoopLegacyUnsignedRecoveryInput,
  dependencies: HoopLegacyCareerDependencies,
): Promise<HoopLegacyUnsignedRecoveryOutcome> {
  const command = hoopLegacyUnsignedRecoveryCommandSchema.parse(input);
  const stored = await dependencies.repository.getCareerCommand(command.commandId);
  if (stored !== null) {
    if (
      stored.kind !== 'unsigned-recovery' ||
      canonicalJson(stored.command) !== canonicalJson(command)
    ) {
      throw recoveryConflict(
        `hoop legacy: command ${command.commandId} was reused with a different recovery request`,
      );
    }
    return {
      kind: 'replayed',
      receipt: stored.receipt as HoopLegacyUnsignedRecoveryReceipt,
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
    throw recoveryConflict('hoop legacy: this career is not an unsigned free agent');
  }
  const league = universe.league;
  if (league?.version !== 2) {
    throw recoveryConflict('hoop legacy: the recovery market needs a canonical league');
  }
  const state = unsignedStateOf(universe, career);
  if (state === null) {
    throw recoveryConflict('hoop legacy: the controlled player is not in free agency');
  }
  const team = league.teams.find((candidate) => candidate.franchiseId === command.franchiseId);
  if (team === undefined) {
    throw recoveryConflict(`hoop legacy: ${command.franchiseId} is not a live franchise`);
  }
  if (team.roster.length >= HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
    throw recoveryConflict(`hoop legacy: ${command.franchiseId} has no opening for a tryout`);
  }
  const seasonAttempts = attemptsThisSeasonOf(career, universe.seasonKey);
  if (seasonAttempts.length >= HOOP_LEGACY_UNSIGNED_RECOVERY_MAX_ATTEMPTS_PER_SEASON) {
    throw recoveryConflict(
      'hoop legacy: this athlete has used every tryout this season; the league calendar must move on',
    );
  }

  const result = evaluateHoopLegacyUnsignedTryout({
    seed: universe.seed,
    seasonKey: universe.seasonKey,
    player: {
      player: state.player,
      age: state.age,
      ...(state.developmentCaps === undefined ? {} : { developmentCaps: state.developmentCaps }),
    },
    team: {
      franchiseId: command.franchiseId,
      roster: team.roster.map((candidate) => ({
        player: candidate.player,
        age: candidate.age,
      })),
    },
    focusRating: command.focusRating,
  });

  const attempt: HoopLegacyUnsignedRecoveryAttempt = {
    attemptId: attemptIdOf({ universeId: command.universeId, commandId: command.commandId }),
    commandId: command.commandId,
    seasonKey: universe.seasonKey,
    franchiseId: command.franchiseId,
    focusRating: command.focusRating,
    outcome: result.outcome,
    fit: result.fit,
    evidenceScore: result.evidenceScore,
    bar: result.bar,
    ratingBefore: result.ratingBefore,
    ratingAfter: result.ratingAfter,
    cap: result.cap,
    overallBefore: result.overallBefore,
    overallAfter: result.overallAfter,
    offerId: result.offer?.offerId ?? null,
    reason: result.reason,
    committedAtIso: command.committedAtIso,
  };
  const nextState: HoopLegacyPlayerState = {
    ...state,
    player: {
      ...state.player,
      ratings: { ...state.player.ratings, [command.focusRating]: result.ratingAfter },
      overall: result.overallAfter,
    },
  };
  const offers = hoopLegacyUnsignedRecoveryOffers({
    currentOffers: hoopLegacyFreeAgentOffersOf(universe, career),
    franchiseId: command.franchiseId,
    offer: result.offer,
  });
  const attempts = [...(career.unsignedRecoveryAttempts ?? []), attempt].slice(-24);
  const nextCareer: HoopLegacyCareer = {
    ...career,
    freeAgentOffers: offers.map((offer) => ({ ...offer, role: { ...offer.role } })),
    unsignedRecoveryAttempts: attempts,
  };
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: command.expectedRevision + 1,
    league: {
      ...league,
      freeAgents: league.freeAgents.map((candidate) =>
        candidate.player.playerId === career.controlledPlayerId ? nextState : candidate,
      ),
    },
    career: nextCareer,
  };
  const receipt: HoopLegacyUnsignedRecoveryReceipt = {
    commandId: command.commandId,
    universeId: command.universeId,
    revisionBefore: universe.revision,
    revisionAfter: universe.revision + 1,
    draftId: career.draftId,
    careerId: career.careerId,
    controlledPlayerId: career.controlledPlayerId,
    seasonKey: universe.seasonKey,
    attemptId: attempt.attemptId,
    franchiseId: command.franchiseId,
    focusRating: command.focusRating,
    outcome: result.outcome,
    offerId: result.offer?.offerId ?? null,
    ratingBefore: result.ratingBefore,
    ratingAfter: result.ratingAfter,
    cap: result.cap,
    overallBefore: result.overallBefore,
    overallAfter: result.overallAfter,
    committedAtIso: command.committedAtIso,
  };
  const commit = hoopLegacyUnsignedRecoveryCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    receipt,
  });
  try {
    const committed = await dependencies.repository.commitUnsignedRecovery(commit);
    return {
      kind: committed.status,
      receipt: committed.receipt,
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

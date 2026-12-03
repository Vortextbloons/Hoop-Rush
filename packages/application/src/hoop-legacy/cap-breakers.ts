import {
  canonicalJson,
  hoopLegacyCapBreakerSpendCommitInputSchema,
  hoopLegacyCapBreakerSpendCommandSchema,
  hoopLegacyCapBreakerSpendReceiptSchema,
  hoopLegacyEarnedCapBreakerCommitInputSchema,
  hoopLegacyEarnedCapBreakerCommandSchema,
  hoopLegacyEarnedCapBreakerReceiptSchema,
  idSchema,
  type HoopLegacyCapBreakerGrant,
  type HoopLegacyCapBreakerSpendReceipt,
  type HoopLegacyCareer,
  type HoopLegacyDevelopmentCaps,
  type HoopLegacyEarnedCapBreakerReceipt,
  type HoopLegacyPlayerSeasonSummary,
  type HoopLegacyUniverse,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  createHoopLegacyEarnedCapBreakerGrant,
  hoopLegacyEarnedCapBreakerQualification,
  spendHoopLegacyCapBreaker as applyHoopLegacyCapBreakerSpend,
  type HoopLegacyEarnedCapBreakerQualification,
} from '@hoop-rush/engine';
import { z } from 'zod';
import type { HoopLegacySeasonRepositoryPort } from './ports.ts';

const openCapBreakersSchema = z.object({ universeId: idSchema }).strict();
export type OpenHoopLegacyCapBreakersInput = z.input<typeof openCapBreakersSchema>;

export interface HoopLegacyEarnedCapBreakerRead {
  readonly seasonKey: string;
  readonly alreadyGranted: boolean;
  readonly qualification: HoopLegacyEarnedCapBreakerQualification;
}

export interface HoopLegacyCapBreakerSnapshot {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer | null;
  readonly grants: readonly HoopLegacyCapBreakerGrant[];
  readonly caps: HoopLegacyDevelopmentCaps | null;
  readonly earned: HoopLegacyEarnedCapBreakerRead | null;
}

export type ClaimHoopLegacyEarnedCapBreakerInput = z.input<
  typeof hoopLegacyEarnedCapBreakerCommandSchema
>;

export type HoopLegacyEarnedCapBreakerOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyEarnedCapBreakerReceipt;
    } & HoopLegacyCapBreakerSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    }
  | ({
      readonly kind: 'already-granted' | 'ineligible';
      readonly reason: string;
    } & HoopLegacyCapBreakerSnapshot);

export type SpendHoopLegacyCapBreakerInput = z.input<typeof hoopLegacyCapBreakerSpendCommandSchema>;

export type HoopLegacyCapBreakerSpendOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyCapBreakerSpendReceipt;
    } & HoopLegacyCapBreakerSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    }
  | ({
      readonly kind: 'already-spent' | 'ineligible';
      readonly reason: string;
    } & HoopLegacyCapBreakerSnapshot);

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

interface ControlledPlayer {
  readonly player: SimulationPlayer;
  readonly developmentCaps?: HoopLegacyDevelopmentCaps;
}

function controlledPlayerOf(
  universe: HoopLegacyUniverse,
  playerId: string,
): ControlledPlayer | null {
  const league = universe.league ?? null;
  if (league === null) return null;
  if (league.version === 1) {
    const addition = league.additions.find((candidate) => candidate.player.playerId === playerId);
    if (addition === undefined) return null;
    return {
      player: addition.player,
      ...(addition.developmentCaps === undefined
        ? {}
        : { developmentCaps: addition.developmentCaps }),
    };
  }
  const state =
    league.teams
      .flatMap((team) => team.roster)
      .find((candidate) => candidate.player.playerId === playerId) ??
    league.freeAgents.find((candidate) => candidate.player.playerId === playerId);
  if (state === undefined) return null;
  return {
    player: state.player,
    ...(state.developmentCaps === undefined ? {} : { developmentCaps: state.developmentCaps }),
  };
}

function withDevelopmentCaps(
  universe: HoopLegacyUniverse,
  playerId: string,
  developmentCaps: HoopLegacyDevelopmentCaps,
): HoopLegacyUniverse {
  const league = universe.league ?? null;
  if (league === null) throw careerConflict('hoop legacy: this career has no live league');
  if (league.version === 1) {
    return {
      ...universe,
      league: {
        ...league,
        additions: league.additions.map((addition) =>
          addition.player.playerId === playerId ? { ...addition, developmentCaps } : addition,
        ),
      },
    };
  }
  return {
    ...universe,
    league: {
      ...league,
      teams: league.teams.map((team) => ({
        ...team,
        roster: team.roster.map((state) =>
          state.player.playerId === playerId ? { ...state, developmentCaps } : state,
        ),
      })),
      freeAgents: league.freeAgents.map((state) =>
        state.player.playerId === playerId ? { ...state, developmentCaps } : state,
      ),
    },
  };
}

function earnedGrantOf(career: HoopLegacyCareer | null): HoopLegacyCapBreakerGrant | null {
  return (career?.capBreakerGrants ?? []).find((grant) => grant.source.kind === 'earned') ?? null;
}

function snapshotOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly summary: HoopLegacyPlayerSeasonSummary | null;
}): HoopLegacyCapBreakerSnapshot {
  const career = input.universe.career ?? null;
  const player =
    career === null ? null : controlledPlayerOf(input.universe, career.controlledPlayerId);
  const grants = career?.capBreakerGrants ?? [];
  const earned = earnedGrantOf(career);
  const qualification =
    input.summary === null ||
    career === null ||
    player === null ||
    input.summary.playerId !== career.controlledPlayerId
      ? null
      : hoopLegacyEarnedCapBreakerQualification({
          summary: input.summary,
          positions: player.player.positions,
          role: career.role,
        });
  return {
    universe: input.universe,
    career,
    grants,
    caps: player?.developmentCaps ?? null,
    earned:
      qualification === null || input.summary === null
        ? null
        : {
            seasonKey: input.summary.seasonKey,
            alreadyGranted: earned !== null,
            qualification,
          },
  };
}

async function summaryForCurrentSeason(
  universe: HoopLegacyUniverse,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<{
  readonly checkpointStage: string | null;
  readonly summary: HoopLegacyPlayerSeasonSummary | null;
}> {
  const checkpoint = await dependencies.repository.openSeason(universe.universeId);
  const summaryRow = await dependencies.repository.getSeasonSummary(
    universe.universeId,
    universe.seasonKey,
  );
  return {
    checkpointStage: checkpoint?.stage ?? null,
    summary: summaryRow?.controlledPlayer ?? null,
  };
}

async function reloadSnapshot(
  universeId: string,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyCapBreakerSnapshot> {
  const universe = await dependencies.repository.open(universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  const { summary } = await summaryForCurrentSeason(universe, dependencies);
  return snapshotOf({ universe, summary });
}

/** Reads the saved grants, current caps, and the current season's earned offer. */
export async function openHoopLegacyCapBreakers(
  input: OpenHoopLegacyCapBreakersInput,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyCapBreakerSnapshot | null> {
  const parsed = openCapBreakersSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  if (universe === null) return null;
  const { summary } = await summaryForCurrentSeason(universe, dependencies);
  return snapshotOf({ universe, summary });
}

async function replayEarned(
  command: ReturnType<typeof hoopLegacyEarnedCapBreakerCommandSchema.parse>,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyEarnedCapBreakerOutcome | null> {
  const stored = await dependencies.repository.getCareerCommand(command.commandId);
  if (stored === null) return null;
  if (
    stored.kind !== 'earned-cap-breaker' ||
    canonicalJson(stored.command) !== canonicalJson(command)
  ) {
    throw careerConflict(
      `hoop legacy: command ${command.commandId} was reused with a different earned cap-breaker request`,
    );
  }
  return {
    kind: 'replayed',
    receipt: stored.receipt as HoopLegacyEarnedCapBreakerReceipt,
    ...(await reloadSnapshot(command.universeId, dependencies)),
  };
}

/**
 * Claims the one earned breaker a standard capped career can hold. Qualification
 * is recomputed from the saved completed-season summary, so a reload, retry, or
 * stale command cannot invent a grant or use future games.
 */
export async function claimHoopLegacyEarnedCapBreaker(
  input: ClaimHoopLegacyEarnedCapBreakerInput,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyEarnedCapBreakerOutcome> {
  const command = hoopLegacyEarnedCapBreakerCommandSchema.parse(input);
  const replay = await replayEarned(command, dependencies);
  if (replay !== null) return replay;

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
  const { checkpointStage, summary } = await summaryForCurrentSeason(universe, dependencies);
  const current = snapshotOf({ universe, summary });
  const career = current.career;
  if (career === null || career.status === 'retired') {
    return { kind: 'ineligible', reason: 'This career cannot earn a breaker.', ...current };
  }
  if (universe.universeKind !== 'standard') {
    return {
      kind: 'ineligible',
      reason: 'Only standard capped careers can earn a breaker.',
      ...current,
    };
  }
  if (universe.seasonKey !== command.seasonKey) {
    return {
      kind: 'ineligible',
      reason: 'A breaker can only be earned from the current completed season.',
      ...current,
    };
  }
  if (earnedGrantOf(career) !== null) {
    return {
      kind: 'already-granted',
      reason: 'This career has already earned its cap breaker.',
      ...current,
    };
  }
  const player = controlledPlayerOf(universe, career.controlledPlayerId);
  if (player === null || player.developmentCaps === undefined) {
    return {
      kind: 'ineligible',
      reason: 'Only standard capped careers can earn a breaker.',
      ...current,
    };
  }
  if (
    checkpointStage !== 'complete' ||
    summary === null ||
    summary.playerId !== career.controlledPlayerId
  ) {
    return {
      kind: 'ineligible',
      reason: 'The season must be complete before it can earn a breaker.',
      ...current,
    };
  }
  const qualification = hoopLegacyEarnedCapBreakerQualification({
    summary,
    positions: player.player.positions,
    role: career.role,
  });
  if (qualification.activity === null || qualification.label === null) {
    return { kind: 'ineligible', reason: qualification.reason, ...current };
  }
  const grant = createHoopLegacyEarnedCapBreakerGrant({
    universeId: universe.universeId,
    careerId: career.careerId,
    seasonKey: command.seasonKey,
    activity: qualification.activity,
    label: qualification.label,
    grantedAtIso: command.committedAtIso,
  });
  const receipt = hoopLegacyEarnedCapBreakerReceiptSchema.parse({
    commandId: command.commandId,
    universeId: command.universeId,
    revisionBefore: universe.revision,
    revisionAfter: universe.revision + 1,
    draftId: career.draftId,
    careerId: career.careerId,
    controlledPlayerId: career.controlledPlayerId,
    seasonKey: command.seasonKey,
    grantId: grant.grantId,
    activity: qualification.activity,
    label: qualification.label,
  });
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: universe.revision + 1,
    career: {
      ...career,
      capBreakerGrants: [...(career.capBreakerGrants ?? []), grant],
    },
  };
  const commit = hoopLegacyEarnedCapBreakerCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    receipt,
  });
  try {
    const result = await dependencies.repository.commitEarnedCapBreaker(commit);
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

async function replaySpend(
  command: ReturnType<typeof hoopLegacyCapBreakerSpendCommandSchema.parse>,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyCapBreakerSpendOutcome | null> {
  const stored = await dependencies.repository.getCareerCommand(command.commandId);
  if (stored === null) return null;
  if (
    stored.kind !== 'cap-breaker-spend' ||
    canonicalJson(stored.command) !== canonicalJson(command)
  ) {
    throw careerConflict(
      `hoop legacy: command ${command.commandId} was reused with a different cap-breaker spend request`,
    );
  }
  return {
    kind: 'replayed',
    receipt: stored.receipt as HoopLegacyCapBreakerSpendReceipt,
    ...(await reloadSnapshot(command.universeId, dependencies)),
  };
}

/**
 * Spends one saved grant on one attribute's development cap. A repeated command
 * replays its receipt; a fresh command for an already-spent grant returns
 * `already-spent` without writing, so a retry can never buy a second point.
 */
export async function spendHoopLegacyCapBreaker(
  input: SpendHoopLegacyCapBreakerInput,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyCapBreakerSpendOutcome> {
  const command = hoopLegacyCapBreakerSpendCommandSchema.parse(input);
  const replay = await replaySpend(command, dependencies);
  if (replay !== null) return replay;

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
  const { summary } = await summaryForCurrentSeason(universe, dependencies);
  const current = snapshotOf({ universe, summary });
  const career = current.career;
  if (career === null || career.status === 'retired' || career.status === 'awaiting-signing') {
    return { kind: 'ineligible', reason: 'This career cannot spend a breaker.', ...current };
  }
  if (universe.universeKind !== 'standard') {
    return {
      kind: 'ineligible',
      reason: 'Only standard capped careers can spend a breaker.',
      ...current,
    };
  }
  const player = controlledPlayerOf(universe, career.controlledPlayerId);
  if (player === null || player.developmentCaps === undefined) {
    return {
      kind: 'ineligible',
      reason: 'Only standard capped careers can spend a breaker.',
      ...current,
    };
  }
  const existing = (career.capBreakerGrants ?? []).find(
    (grant) => grant.grantId === command.grantId,
  );
  if (existing === undefined) {
    return { kind: 'ineligible', reason: 'That cap breaker is not on this career.', ...current };
  }
  if (existing.spent !== null) {
    return {
      kind: 'already-spent',
      reason: 'That cap breaker has already been spent.',
      ...current,
    };
  }
  const spend = applyHoopLegacyCapBreakerSpend({
    player: { player: player.player, developmentCaps: player.developmentCaps },
    grants: career.capBreakerGrants ?? [],
    grantId: command.grantId,
    rating: command.rating,
    atIso: command.committedAtIso,
    commandId: command.commandId,
    revisionAfter: universe.revision + 1,
  });
  if (!spend.ok) {
    return {
      kind: 'ineligible',
      reason:
        spend.reason === 'at-ceiling'
          ? 'That cap is already at the 99 ceiling.'
          : spend.reason === 'already-spent'
            ? 'That cap breaker has already been spent.'
            : spend.reason === 'uncapped-career'
              ? 'Only standard capped careers can spend a breaker.'
              : 'That cap breaker is not on this career.',
      ...current,
    };
  }
  const nextCaps = spend.developmentCaps as HoopLegacyDevelopmentCaps;
  const receipt = hoopLegacyCapBreakerSpendReceiptSchema.parse({
    commandId: command.commandId,
    universeId: command.universeId,
    revisionBefore: universe.revision,
    revisionAfter: universe.revision + 1,
    draftId: career.draftId,
    careerId: career.careerId,
    controlledPlayerId: career.controlledPlayerId,
    seasonKey: universe.seasonKey,
    grantId: command.grantId,
    rating: command.rating,
    capBefore: spend.capBefore,
    capAfter: spend.capAfter,
    current: spend.current,
    overall: spend.overall,
  });
  const withCaps = withDevelopmentCaps(universe, career.controlledPlayerId, nextCaps);
  const nextUniverse: HoopLegacyUniverse = {
    ...withCaps,
    revision: universe.revision + 1,
    career: {
      ...career,
      capBreakerGrants: (career.capBreakerGrants ?? []).map((grant) =>
        grant.grantId === command.grantId ? spend.grant : grant,
      ),
    },
  };
  const commit = hoopLegacyCapBreakerSpendCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    receipt,
  });
  try {
    const result = await dependencies.repository.commitCapBreakerSpend(commit);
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

/**
 * The cross-cutting mechanics every hoop-legacy command repeats around its own
 * typed transition: replay lookup with a command-conflict when a command id is
 * reused, stale-revision outcomes, the stale-save catch, and reloading the
 * universe after a commit. Each workflow keeps its eligibility checks,
 * simulation steps, receipt, and commit call explicit; only these shared
 * steps live here.
 */
import {
  canonicalJson,
  type HoopLegacyCareer,
  type HoopLegacyCareerCommandLookup as CareerCommandLookupType,
  type HoopLegacyCommitResult,
  type HoopLegacyReceiptOf,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import { isStaleSaveError } from './stale-save.ts';
import type {
  HoopLegacyOffseasonCommandLookup,
  HoopLegacySeasonCommandLookup,
  HoopLegacySeasonRepositoryPort,
} from './ports.ts';

/** The conflict raised when a command id is reused for a different request. */
export function hoopLegacySaveConflict(message: string): Error {
  return Object.assign(new Error(message), { name: 'SaveConflictError' });
}

/** The stale-revision outcome members every command outcome union carries. */
export interface HoopLegacyStaleOutcome {
  readonly kind: 'stale';
  readonly expectedRevision: number;
  readonly actualRevision: number;
}

export function hoopLegacyStaleOutcome(
  expectedRevision: number,
  actualRevision: number,
): HoopLegacyStaleOutcome {
  return { kind: 'stale', expectedRevision, actualRevision };
}

export type HoopLegacyCommittedOutcome<Receipt, Snapshot extends object> = {
  readonly kind: 'committed' | 'replayed';
  readonly receipt: Receipt;
} & Snapshot;

export type HoopLegacyCommandOutcome<
  Receipt,
  Snapshot extends object,
  Terminal extends object = never,
  StaleExtra extends object = object,
> =
  HoopLegacyCommittedOutcome<Receipt, Snapshot> | (HoopLegacyStaleOutcome & StaleExtra) | Terminal;

/**
 * Returns the stored receipt when `commandId` already committed the exact
 * request, null when nothing is stored, and throws a save conflict when the id
 * was reused with a different request. The kind check runs before the command
 * comparison, so a mismatched kind never parses or compares the stored command.
 */
export async function hoopLegacyStoredCareerCommandReceipt<
  Kind extends CareerCommandLookupType['kind'],
>(input: {
  readonly repository: {
    getCareerCommand(commandId: string): Promise<CareerCommandLookupType | null>;
  };
  readonly command: { readonly commandId: string };
  readonly expectedKind: Kind;
  readonly conflictMessage: string;
  readonly storedCommandMatches?: (storedCommand: unknown) => boolean;
}): Promise<HoopLegacyReceiptOf<Kind> | null>;
export async function hoopLegacyStoredCareerCommandReceipt<Receipt>(input: {
  readonly repository: {
    getCareerCommand(commandId: string): Promise<CareerCommandLookupType | null>;
  };
  readonly command: { readonly commandId: string };
  readonly expectedKind: CareerCommandLookupType['kind'];
  readonly conflictMessage: string;
  readonly storedCommandMatches?: (storedCommand: unknown) => boolean;
}): Promise<Receipt | null>;
export async function hoopLegacyStoredCareerCommandReceipt(input: {
  readonly repository: {
    getCareerCommand(commandId: string): Promise<CareerCommandLookupType | null>;
  };
  readonly command: { readonly commandId: string };
  readonly expectedKind: CareerCommandLookupType['kind'];
  readonly conflictMessage: string;
  readonly storedCommandMatches?: (storedCommand: unknown) => boolean;
}): Promise<unknown> {
  const stored = await input.repository.getCareerCommand(input.command.commandId);
  if (stored === null) return null;
  if (stored.kind !== input.expectedKind) {
    throw hoopLegacySaveConflict(input.conflictMessage);
  }
  const matches =
    input.storedCommandMatches === undefined
      ? canonicalJson(stored.command) === canonicalJson(input.command)
      : input.storedCommandMatches(stored.command);
  if (!matches) {
    throw hoopLegacySaveConflict(input.conflictMessage);
  }
  return stored.receipt;
}

async function storedCommandOf<Lookup extends { readonly command: unknown }>(
  lookup: () => Promise<Lookup | null>,
  commandId: string,
  command: unknown,
  label: string,
): Promise<Lookup | null> {
  const stored = await lookup();
  if (stored === null) return null;
  if (canonicalJson(stored.command) !== canonicalJson(command)) {
    throw hoopLegacySaveConflict(
      `hoop legacy: command ${commandId} was reused with a different ${label} request`,
    );
  }
  return stored;
}

export function hoopLegacyStoredSeasonCommand(input: {
  readonly repository: Pick<HoopLegacySeasonRepositoryPort, 'getSeasonCommand'>;
  readonly commandId: string;
  readonly command: unknown;
}): Promise<HoopLegacySeasonCommandLookup | null> {
  return storedCommandOf(
    () => input.repository.getSeasonCommand(input.commandId),
    input.commandId,
    input.command,
    'season',
  );
}

export function hoopLegacyStoredOffseasonCommand(input: {
  readonly repository: Pick<HoopLegacySeasonRepositoryPort, 'getOffseasonCommand'>;
  readonly commandId: string;
  readonly command: unknown;
}): Promise<HoopLegacyOffseasonCommandLookup | null> {
  return storedCommandOf(
    () => input.repository.getOffseasonCommand(input.commandId),
    input.commandId,
    input.command,
    'offseason',
  );
}

export async function hoopLegacyOpenUniverseOrThrow(
  repository: { open(universeId: string): Promise<HoopLegacyUniverse | null> },
  universeId: string,
): Promise<HoopLegacyUniverse> {
  const universe = await repository.open(universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${universeId} was not found`);
  }
  return universe;
}

export interface HoopLegacyCareerCommitStep<Receipt> {
  readonly commit: () => Promise<HoopLegacyCommitResult<Receipt>>;
}

export function hoopLegacyCareerCommitStep<Receipt = never>(
  commit: () => Promise<HoopLegacyCommitResult<Receipt>>,
): HoopLegacyCareerCommitStep<Receipt> {
  return { commit };
}

function isHoopLegacyCareerCommitStep<Receipt>(
  value: object,
  _receipt?: Receipt,
): value is HoopLegacyCareerCommitStep<Receipt> {
  void _receipt;
  return typeof Reflect.get(value, 'commit') === 'function';
}

export function hoopLegacyCareerReceiptBase<
  Command extends { readonly commandId: string; readonly universeId: string },
>(
  command: Command,
  universe: HoopLegacyUniverse,
  career: HoopLegacyCareer,
): {
  readonly commandId: Command['commandId'];
  readonly universeId: Command['universeId'];
  readonly revisionBefore: number;
  readonly revisionAfter: number;
  readonly draftId: HoopLegacyCareer['draftId'];
  readonly careerId: HoopLegacyCareer['careerId'];
  readonly controlledPlayerId: HoopLegacyCareer['controlledPlayerId'];
} {
  return {
    commandId: command.commandId,
    universeId: command.universeId,
    revisionBefore: universe.revision,
    revisionAfter: universe.revision + 1,
    draftId: career.draftId,
    careerId: career.careerId,
    controlledPlayerId: career.controlledPlayerId,
  };
}

/**
 * Runs a career command's shared lifecycle: resolve the typed command, return
 * a stored replay, reject stale revisions before any work, then run the
 * command's typed transition and commit/reload its result. Commands that derive
 * fields from the current save build their command after opening it.
 */
export async function hoopLegacyRunCareerCommand<
  Kind extends CareerCommandLookupType['kind'],
  Command extends {
    readonly commandId: string;
    readonly universeId: string;
    readonly expectedRevision: number;
  },
  Snapshot extends object,
  TerminalOutcome extends object = never,
>(
  repository: {
    getCareerCommand(commandId: string): Promise<CareerCommandLookupType | null>;
    open(universeId: string): Promise<HoopLegacyUniverse | null>;
  },
  input: {
    readonly expectedKind: Kind;
    readonly conflictMessage: string;
    readonly storedCommandMatches?: (storedCommand: unknown) => boolean;
    readonly reload: () => Promise<Snapshot>;
    readonly source:
      | { readonly phase: 'ready'; readonly command: Command }
      | {
          readonly phase: 'open-first';
          readonly universeId: string;
          readonly buildCommand: (universe: HoopLegacyUniverse) => Command;
        };
    readonly execute: (input: {
      readonly command: Command;
      readonly universe: HoopLegacyUniverse;
    }) =>
      | HoopLegacyCareerCommitStep<HoopLegacyReceiptOf<Kind>>
      | NoInfer<TerminalOutcome>
      | Promise<HoopLegacyCareerCommitStep<HoopLegacyReceiptOf<Kind>> | NoInfer<TerminalOutcome>>;
  },
): Promise<
  | TerminalOutcome
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyReceiptOf<Kind>;
    } & Snapshot)
  | HoopLegacyStaleOutcome
> {
  let command: Command;
  let openedUniverse: HoopLegacyUniverse | null = null;
  if (input.source.phase === 'ready') {
    command = input.source.command;
  } else {
    openedUniverse = await hoopLegacyOpenUniverseOrThrow(repository, input.source.universeId);
    command = input.source.buildCommand(openedUniverse);
  }
  const receipt = await hoopLegacyStoredCareerCommandReceipt({
    repository,
    command,
    expectedKind: input.expectedKind,
    conflictMessage: input.conflictMessage,
    ...(input.storedCommandMatches === undefined
      ? {}
      : { storedCommandMatches: input.storedCommandMatches }),
  });
  if (receipt !== null) {
    return { kind: 'replayed', receipt, ...(await input.reload()) };
  }
  const universe =
    openedUniverse ?? (await hoopLegacyOpenUniverseOrThrow(repository, command.universeId));
  if (universe.revision !== command.expectedRevision) {
    return hoopLegacyStaleOutcome(command.expectedRevision, universe.revision);
  }
  const transition = await input.execute({ command, universe });
  if (isHoopLegacyCareerCommitStep<HoopLegacyReceiptOf<Kind>>(transition)) {
    return hoopLegacyCommitAndReload({
      commit: transition.commit,
      reload: input.reload,
      expectedRevision: command.expectedRevision,
      fallbackActualRevision: universe.revision,
      loadLatestUniverse: () => repository.open(command.universeId),
    });
  }
  return transition;
}

export async function hoopLegacyCommitAndReload<
  Receipt,
  Snapshot extends object,
  Extra extends object = object,
>(input: {
  readonly commit: () => Promise<HoopLegacyCommitResult<Receipt>>;
  readonly reload: () => Promise<Snapshot>;
  readonly expectedRevision: number;
  readonly fallbackActualRevision: number;
  readonly loadLatestUniverse: () => Promise<HoopLegacyUniverse | null>;
  readonly extraFields?: (latestUniverse: HoopLegacyUniverse | null) => Extra | Promise<Extra>;
}): Promise<
  | ({ readonly kind: 'committed' | 'replayed'; readonly receipt: Receipt } & Snapshot)
  | (HoopLegacyStaleOutcome & Extra)
> {
  try {
    const result = await input.commit();
    return {
      kind: result.status,
      receipt: result.receipt,
      ...(await input.reload()),
    };
  } catch (error) {
    return hoopLegacyStaleOutcomeForSaveError({
      error,
      expectedRevision: input.expectedRevision,
      fallbackActualRevision: input.fallbackActualRevision,
      loadLatestUniverse: input.loadLatestUniverse,
      ...(input.extraFields === undefined ? {} : { extraFields: input.extraFields }),
    });
  }
}

/** Reloads the universe after a commit, failing if the committed save vanished. */
export async function hoopLegacyReloadUniverseOrThrow(
  repository: Pick<HoopLegacySeasonRepositoryPort, 'open'>,
  universeId: string,
): Promise<HoopLegacyUniverse> {
  const universe = await repository.open(universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  return universe;
}

/**
 * Maps a failed commit to its stale outcome: a stale-save error reloads the
 * latest universe for the actual revision (falling back to the revision the
 * command was issued against when the save is gone), and every other error
 * propagates unchanged. Commands whose stale outcome carries extra fields
 * derive them from that same latest universe.
 */
export async function hoopLegacyStaleOutcomeForSaveError<Extra extends object = object>(input: {
  readonly error: unknown;
  readonly expectedRevision: number;
  readonly fallbackActualRevision: number;
  readonly loadLatestUniverse: () => Promise<HoopLegacyUniverse | null>;
  readonly extraFields?: (latestUniverse: HoopLegacyUniverse | null) => Extra | Promise<Extra>;
}): Promise<HoopLegacyStaleOutcome & Extra> {
  if (!isStaleSaveError(input.error)) throw input.error;
  const latest = await input.loadLatestUniverse();
  return {
    ...hoopLegacyStaleOutcome(
      input.expectedRevision,
      latest?.revision ?? input.fallbackActualRevision,
    ),
    ...(input.extraFields === undefined ? {} : await input.extraFields(latest)),
  } as HoopLegacyStaleOutcome & Extra;
}

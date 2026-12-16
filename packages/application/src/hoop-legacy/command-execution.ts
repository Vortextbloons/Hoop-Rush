/**
 * The cross-cutting mechanics every hoop-legacy command repeats around its own
 * typed transition: replay lookup with a command-conflict when a command id is
 * reused, stale-revision outcomes, the stale-save catch, and reloading the
 * universe after a commit. Each workflow keeps its eligibility checks,
 * simulation steps, receipt, and commit call explicit; only these shared
 * steps live here.
 */
import { canonicalJson, type HoopLegacyUniverse } from '@hoop-rush/data-contracts';
import { isStaleSaveError } from './stale-save.ts';
import type {
  HoopLegacyCareerCommandLookup,
  HoopLegacyCareerRepositoryPort,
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

/**
 * Returns the stored receipt when `commandId` already committed the exact
 * request, null when nothing is stored, and throws a save conflict when the id
 * was reused with a different request. The kind check runs before the command
 * comparison, so a mismatched kind never parses or compares the stored command.
 */
export async function hoopLegacyStoredCareerCommandReceipt<Receipt>(input: {
  readonly repository: Pick<HoopLegacyCareerRepositoryPort, 'getCareerCommand'>;
  readonly command: { readonly commandId: string };
  readonly expectedKind: HoopLegacyCareerCommandLookup['kind'];
  readonly conflictMessage: string;
  readonly storedCommandMatches?: (storedCommand: unknown) => boolean;
}): Promise<Receipt | null> {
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
  return stored.receipt as Receipt;
}

export async function hoopLegacyStoredSeasonCommand(input: {
  readonly repository: Pick<HoopLegacySeasonRepositoryPort, 'getSeasonCommand'>;
  readonly commandId: string;
  readonly command: unknown;
}): Promise<HoopLegacySeasonCommandLookup | null> {
  const stored = await input.repository.getSeasonCommand(input.commandId);
  if (stored === null) return null;
  if (canonicalJson(stored.command) !== canonicalJson(input.command)) {
    throw hoopLegacySaveConflict(
      `hoop legacy: command ${input.commandId} was reused with a different season request`,
    );
  }
  return stored;
}

export async function hoopLegacyStoredOffseasonCommand(input: {
  readonly repository: Pick<HoopLegacySeasonRepositoryPort, 'getOffseasonCommand'>;
  readonly commandId: string;
  readonly command: unknown;
}): Promise<HoopLegacyOffseasonCommandLookup | null> {
  const stored = await input.repository.getOffseasonCommand(input.commandId);
  if (stored === null) return null;
  if (canonicalJson(stored.command) !== canonicalJson(input.command)) {
    throw hoopLegacySaveConflict(
      `hoop legacy: command ${input.commandId} was reused with a different offseason request`,
    );
  }
  return stored;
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

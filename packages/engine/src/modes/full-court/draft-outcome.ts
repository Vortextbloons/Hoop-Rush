import type {
  CommandOutcome,
  FullCourtCommand,
  FullCourtCommandRejectionCode,
  FullCourtCommandResult,
  FullCourtDraftState,
} from '@hoop-rush/data-contracts';
import {
  FULL_COURT_DRAFT_SCHEMA_VERSION,
  fullCourtCommandResultSchema,
} from '@hoop-rush/data-contracts';
import type { CapRushCatalogIndex } from '../cap-rush/catalog.ts';
import { assertCapRushCatalogSourceMatches } from '../cap-rush/catalog.ts';
import type { Rng } from '../../sim/rng.ts';
import { fullCourtStateDigest } from './state-digest.ts';
import {
  acceptedCommandOutcome,
  rejectedCommandOutcome,
  validateCommandRunAndRevision,
} from '../command-result.ts';

export interface FullCourtCommandEnvironment {
  readonly index: CapRushCatalogIndex;
  readonly rngFactory?: (seed: string) => Rng;
}

export type FullCourtCommandOutcome = CommandOutcome<FullCourtDraftState, FullCourtCommandResult>;

export function rejectFullCourtCommand(
  state: FullCourtDraftState,
  command: { readonly commandId: string; readonly runId: string },
  code: FullCourtCommandRejectionCode,
  message: string,
): FullCourtCommandOutcome {
  return rejectedCommandOutcome({
    state,
    command,
    schemaVersion: FULL_COURT_DRAFT_SCHEMA_VERSION,
    resultSchema: fullCourtCommandResultSchema,
    stateDigest: fullCourtStateDigest,
    code,
    message,
  });
}

export function acceptFullCourtCommand(
  state: FullCourtDraftState,
  command: { readonly commandId: string; readonly runId: string },
  nextState: FullCourtDraftState,
): FullCourtCommandOutcome {
  return acceptedCommandOutcome({
    state,
    command,
    schemaVersion: FULL_COURT_DRAFT_SCHEMA_VERSION,
    resultSchema: fullCourtCommandResultSchema,
    stateDigest: fullCourtStateDigest,
    nextState,
  });
}

export function validateFullCourtRunAndRevision(
  state: FullCourtDraftState,
  command: FullCourtCommand,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome | null {
  const mismatch = validateCommandRunAndRevision<FullCourtCommandOutcome>({
    state,
    command,
    createCommand: {
      command: 'create-full-court-draft',
      message: 'a full court draft already exists for this run',
    },
    reject: (code, message) => rejectFullCourtCommand(state, command, code, message),
  });
  if (mismatch !== null) return mismatch;
  try {
    assertCapRushCatalogSourceMatches(environment.index.catalog.source, state.catalog);
  } catch (error) {
    return rejectFullCourtCommand(
      state,
      command,
      'catalog-mismatch',
      error instanceof Error ? error.message : 'the loaded catalog does not match this draft',
    );
  }
  if (state.pool !== undefined) {
    for (const playerVersionId of state.pool.playerVersionIds) {
      if (!environment.index.byVersionId.has(playerVersionId)) {
        return rejectFullCourtCommand(
          state,
          command,
          'catalog-mismatch',
          `draft pool player ${playerVersionId} is missing from the loaded catalog`,
        );
      }
    }
  }
  return null;
}

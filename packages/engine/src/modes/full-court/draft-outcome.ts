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
import type { Rng } from '../../sim/rng.ts';
import { assertCatalogSourceMatches, type SourceCatalogIndex } from '../shared/catalog.ts';
import { fullCourtStateDigest } from './state-digest.ts';
import { createCommandOutcome } from '../command-result.ts';

export interface FullCourtCommandEnvironment {
  readonly index: SourceCatalogIndex;
  readonly rngFactory?: (seed: string) => Rng;
}

export type FullCourtCommandOutcome = CommandOutcome<FullCourtDraftState, FullCourtCommandResult>;

const outcome = createCommandOutcome<
  FullCourtDraftState,
  FullCourtCommandResult,
  FullCourtCommandRejectionCode
>({
  schemaVersion: FULL_COURT_DRAFT_SCHEMA_VERSION,
  resultSchema: fullCourtCommandResultSchema,
  stateDigest: fullCourtStateDigest,
});

export const rejectFullCourtCommand = outcome.reject;
export const acceptFullCourtCommand = outcome.accept;

export function validateFullCourtRunAndRevision(
  state: FullCourtDraftState,
  command: FullCourtCommand,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome | null {
  const mismatch = outcome.validateRunAndRevision(state, command, {
    command: 'create-full-court-draft',
    message: 'a full court draft already exists for this run',
  });
  if (mismatch !== null) return mismatch;
  try {
    assertCatalogSourceMatches(environment.index.catalog.source, state.catalog);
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

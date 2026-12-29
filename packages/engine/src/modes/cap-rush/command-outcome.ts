import type {
  CapRushCommand,
  CapRushCommandRejectionCode,
  CapRushCommandResult,
  CommandOutcome,
  CapRushDraftState,
} from '@hoop-rush/data-contracts';
import { CAP_RUSH_SCHEMA_VERSION, capRushCommandResultSchema } from '@hoop-rush/data-contracts';
import type { Rng } from '../../sim/rng.ts';
import type { CapRushCatalogIndex } from './catalog.ts';
import { assertCapRushCatalogSourceMatches } from './catalog.ts';
import { type CapRushLockSources } from './lock.ts';
import { capRushStateDigest } from './state-digest.ts';
import { createCommandOutcome } from '../command-result.ts';

export interface CapRushCommandEnvironment {
  readonly index: CapRushCatalogIndex;
  readonly rngFactory?: (seed: string) => Rng;
  readonly lockSources?: CapRushLockSources;
  readonly nowIso?: () => string;
}

export type CapRushCommandOutcome = CommandOutcome<CapRushDraftState, CapRushCommandResult>;

const outcome = createCommandOutcome<
  CapRushDraftState,
  CapRushCommandResult,
  CapRushCommandRejectionCode
>({
  schemaVersion: CAP_RUSH_SCHEMA_VERSION,
  resultSchema: capRushCommandResultSchema,
  stateDigest: capRushStateDigest,
});

export const rejectCapRushCommand = outcome.reject;
export const acceptCapRushCommand = outcome.accept;

export function validateRunAndRevision(
  state: CapRushDraftState,
  command: CapRushCommand,
  environment: CapRushCommandEnvironment,
): CapRushCommandOutcome | null {
  const mismatch = outcome.validateRunAndRevision(state, command, {
    command: 'create-cap-rush-draft',
    message: 'a cap rush draft already exists for this run',
  });
  if (mismatch !== null) return mismatch;
  assertCapRushCatalogSourceMatches(environment.index.catalog.source, state.catalog);
  return null;
}

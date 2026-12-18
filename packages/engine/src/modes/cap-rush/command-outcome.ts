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
import {
  acceptedCommandOutcome,
  rejectedCommandOutcome,
  validateCommandRunAndRevision,
} from '../command-result.ts';
export interface CapRushCommandEnvironment {
  readonly index: CapRushCatalogIndex;
  readonly rngFactory?: (seed: string) => Rng;
  readonly lockSources?: CapRushLockSources;
  readonly nowIso?: () => string;
}

export type CapRushCommandOutcome = CommandOutcome<CapRushDraftState, CapRushCommandResult>;

export function rejectCapRushCommand(
  state: CapRushDraftState,
  command: { readonly commandId: string; readonly runId: string },
  code: CapRushCommandRejectionCode,
  message: string,
): CapRushCommandOutcome {
  return rejectedCommandOutcome({
    state,
    command,
    schemaVersion: CAP_RUSH_SCHEMA_VERSION,
    resultSchema: capRushCommandResultSchema,
    stateDigest: capRushStateDigest,
    code,
    message,
  });
}

export function acceptCapRushCommand(
  state: CapRushDraftState,
  command: { readonly commandId: string; readonly runId: string },
  nextState: CapRushDraftState,
): CapRushCommandOutcome {
  return acceptedCommandOutcome({
    state,
    command,
    schemaVersion: CAP_RUSH_SCHEMA_VERSION,
    resultSchema: capRushCommandResultSchema,
    stateDigest: capRushStateDigest,
    nextState,
  });
}

export function validateRunAndRevision(
  state: CapRushDraftState,
  command: CapRushCommand,
  environment: CapRushCommandEnvironment,
): CapRushCommandOutcome | null {
  const mismatch = validateCommandRunAndRevision<CapRushCommandOutcome>({
    state,
    command,
    createCommand: {
      command: 'create-cap-rush-draft',
      message: 'a cap rush draft already exists for this run',
    },
    reject: (code, message) => rejectCapRushCommand(state, command, code, message),
  });
  if (mismatch !== null) return mismatch;
  assertCapRushCatalogSourceMatches(environment.index.catalog.source, state.catalog);
  return null;
}

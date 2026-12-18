import type { CommandOutcome } from '@hoop-rush/data-contracts';

interface CommandResultSchema<Result> {
  parse(value: unknown): Result;
}

interface CommandResultContext<State extends { readonly revision: number }, Result> {
  readonly state: State;
  readonly command: { readonly commandId: string; readonly runId: string };
  readonly schemaVersion: number;
  readonly resultSchema: CommandResultSchema<Result>;
  readonly stateDigest: (state: State) => string;
}

export function rejectedCommandOutcome<State extends { readonly revision: number }, Result>(
  input: CommandResultContext<State, Result> & {
    readonly code: string;
    readonly message: string;
  },
): CommandOutcome<State, Result> {
  const result = input.resultSchema.parse({
    schemaVersion: input.schemaVersion,
    commandId: input.command.commandId,
    runId: input.command.runId,
    status: 'rejected',
    revisionBefore: input.state.revision,
    revisionAfter: input.state.revision,
    stateDigest: input.stateDigest(input.state),
    rejection: { code: input.code, message: input.message },
  });
  return { state: input.state, result };
}

export function acceptedCommandOutcome<State extends { readonly revision: number }, Result>(
  input: CommandResultContext<State, Result> & { readonly nextState: State },
): CommandOutcome<State, Result> {
  const result = input.resultSchema.parse({
    schemaVersion: input.schemaVersion,
    commandId: input.command.commandId,
    runId: input.command.runId,
    status: 'accepted',
    revisionBefore: input.state.revision,
    revisionAfter: input.nextState.revision,
    stateDigest: input.stateDigest(input.nextState),
    rejection: null,
  });
  return { state: input.nextState, result };
}

interface CommandState {
  readonly runId: string;
  readonly revision: number;
}

interface CommandIdentity {
  readonly command: string;
  readonly runId: string;
  readonly expectedRevision?: number;
}

export function validateCommandRunAndRevision<Outcome>(input: {
  readonly state: CommandState;
  readonly command: CommandIdentity;
  readonly createCommand?: { readonly command: string; readonly message: string };
  readonly reject: (
    code: 'run-mismatch' | 'phase-mismatch' | 'stale-revision',
    message: string,
  ) => Outcome;
}): Outcome | null {
  if (input.command.runId !== input.state.runId) {
    return input.reject(
      'run-mismatch',
      `command targets run ${input.command.runId}, active state is ${input.state.runId}`,
    );
  }
  if (input.createCommand !== undefined && input.command.command === input.createCommand.command) {
    return input.reject('phase-mismatch', input.createCommand.message);
  }
  if (input.command.expectedRevision !== input.state.revision) {
    return input.reject(
      'stale-revision',
      `expected revision ${String(input.command.expectedRevision)}, current revision ${String(input.state.revision)}`,
    );
  }
  return null;
}

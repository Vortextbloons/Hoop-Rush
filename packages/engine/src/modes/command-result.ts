/** State + receipt pair produced by a command application. */
export interface CommandOutcome<TState, TReceipt> {
  readonly state: TState;
  readonly result: TReceipt;
}

interface CommandRef {
  readonly commandId: string;
  readonly runId: string;
}

type RevisionError = 'run-mismatch' | 'phase-mismatch' | 'stale-revision';

export function createCommandOutcome<
  State extends { readonly runId: string; readonly revision: number },
  Result extends { rejection: { code: string } | null },
>(binding: {
  readonly schemaVersion: number;
  readonly resultSchema: { parse(value: unknown): Result };
  readonly stateDigest: (state: State) => string;
}) {
  type Code = NonNullable<Result['rejection']>['code'];
  function outcome(
    state: State,
    command: CommandRef,
    next: State,
    rejection: { code: Code | RevisionError; message: string } | null,
  ): CommandOutcome<State, Result> {
    const result = binding.resultSchema.parse({
      schemaVersion: binding.schemaVersion,
      commandId: command.commandId,
      runId: command.runId,
      status: rejection ? 'rejected' : 'accepted',
      revisionBefore: state.revision,
      revisionAfter: next.revision,
      stateDigest: binding.stateDigest(next),
      rejection,
    });
    return { state: next, result };
  }

  return {
    accept: (state: State, command: CommandRef, next: State) => outcome(state, command, next, null),
    reject: (state: State, command: CommandRef, code: Code, message: string) => outcome(state, command, state, { code, message }),
    validateRunAndRevision: (
      state: State,
      command: CommandRef & { readonly command: string; readonly expectedRevision?: number },
      createCommand?: { readonly command: string; readonly message: string },
    ) => {
      const reject = (code: RevisionError, message: string) => outcome(state, command, state, { code, message });
      if (command.runId !== state.runId) {
        return reject('run-mismatch', `command targets run ${command.runId}, active state is ${state.runId}`);
      }
      if (createCommand && command.command === createCommand.command) {
        return reject('phase-mismatch', createCommand.message);
      }
      if (command.expectedRevision !== state.revision) {
        return reject(
          'stale-revision',
          `expected revision ${String(command.expectedRevision)}, current revision ${String(state.revision)}`,
        );
      }
      return null;
    },
  };
}

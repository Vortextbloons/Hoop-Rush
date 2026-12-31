import type { CapRushMultiplayerCommand, CapRushMultiplayerState, CapRushMultiplayerVariant } from '@hoop-rush/data-contracts';import { applyCapRushMultiplayerCommand, capRushMultiplayerStateDigest, createCapRushMultiplayerState, type CapRushMultiplayerEnvironment } from './state.ts';
export function replayCapRushMultiplayerLog(input: {
  readonly rootSeed: string;
  readonly commands: readonly CapRushMultiplayerCommand[];
  readonly environment: CapRushMultiplayerEnvironment;
  readonly variant?: CapRushMultiplayerVariant;
}): { readonly state: CapRushMultiplayerState; readonly stateDigest: string } {
  const ordered = [...input.commands].sort((left, right) => left.ordinal - right.ordinal);
  let state = createCapRushMultiplayerState(input.rootSeed);
  for (let index = 0; index < ordered.length; index += 1) {
    const command = ordered[index];
    if (command === undefined) continue;
    if (command.ordinal !== index) {
      throw new Error(
        `cap rush multiplayer replay: command ${command.commandId} has ordinal ${String(command.ordinal)}, expected ${String(index)}`,
      );
    }
    const outcome = applyCapRushMultiplayerCommand(
      state,
      command,
      input.environment,
      input.variant,
    );
    if (!outcome.ok) {
      throw new Error(
        `cap rush multiplayer replay: ${command.commandId} rejected (${outcome.code}): ${outcome.message}`,
      );
    }
    state = outcome.state;
  }
  return { state, stateDigest: capRushMultiplayerStateDigest(state) };
}
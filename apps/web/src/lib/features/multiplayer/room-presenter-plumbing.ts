interface RematchCommand {
  payload: { kind: string };
  actorParticipantId: string;
}

/** Whether the local player (or the rival) has already requested a rematch. */
export function rematchRequested(
  commands: readonly RematchCommand[],
  participantId: string | null,
  bySelf: boolean,
): boolean {
  return commands.some(
    (command) =>
      command.payload.kind === 'rematch-request' &&
      (command.actorParticipantId === participantId) === bySelf,
  );
}

export type GameVerificationStatus = 'pending' | 'verified' | 'mismatch';

/** Verification status for one game, pending until a client records a verdict. */
export function gameVerificationOf(
  entries: readonly { gameNumber: number; status: GameVerificationStatus }[],
  gameNumber: number | null | undefined,
): GameVerificationStatus {
  if (gameNumber === null || gameNumber === undefined) return 'pending';
  return entries.find((entry) => entry.gameNumber === gameNumber)?.status ?? 'pending';
}

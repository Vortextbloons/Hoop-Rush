interface RematchCommand {
  payload: { kind: string };
  actorParticipantId: string;
}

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

export function gameVerificationOf(
  entries: readonly { gameNumber: number; status: GameVerificationStatus }[],
  gameNumber: number | null | undefined,
): GameVerificationStatus {
  if (gameNumber === null || gameNumber === undefined) return 'pending';
  return entries.find((entry) => entry.gameNumber === gameNumber)?.status ?? 'pending';
}

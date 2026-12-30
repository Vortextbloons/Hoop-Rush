import {
  playerVersionId,
  type FixedFiveCommand,
  type FixedFiveCommandPayload,
  type FixedFiveDuelGameOutput,
  type FixedFiveParticipantId,
  type FixedFiveRoomMode,
  type FixedFiveRoomPhase,
  type FixedFiveRoomSnapshot,
  type FixedFiveShared82H2HGameOutput,
  type PlayersIndexEntry,
  type SlotIndex,
} from '@hoop-rush/data-contracts';
import { computeDueAutopick, isFixedFiveDraftTurn, type DraftReplay } from '@hoop-rush/engine';
import { otherSeriesParticipant } from '../multiplayer/series-coordinator.ts';
import type { DeadlineRecovery } from '../multiplayer/deadline-recovery.ts';
import { ordinalTimeoutCommandId } from '../multiplayer/in-memory-transport-support.ts';
import { isMissingFunctionError } from './verification-flow.ts';
import type { FixedFiveSessionAssets } from './session-types.ts';

export type PickCommandResolution =
  { kind: 'command'; payload: FixedFiveCommandPayload } | { kind: 'error'; message: string };

const WAIT_FOR_TURN_MESSAGE = 'Wait for your opponent to finish this pick.';

export function resolvePickCommand(input: {
  selfId: FixedFiveParticipantId;
  mode: FixedFiveRoomMode;
  replay: DraftReplay;
  player: PlayersIndexEntry;
  slot: SlotIndex;
}): PickCommandResolution {
  const { selfId, mode, replay, player, slot } = input;
  const playerId = player.playerId;
  const playerVersion = playerVersionId(
    player.playerId,
    player.franchiseId,
    player.eraId,
    player.seasonKey,
  );
  const hasOwn = (picks: readonly { participantId: FixedFiveParticipantId; playerId: string }[]) =>
    picks.some((pick) => pick.participantId === selfId && pick.playerId === playerId);
  const turnReady = (): PickCommandResolution | null =>
    isFixedFiveDraftTurn(replay, selfId) ? null : { kind: 'error', message: WAIT_FOR_TURN_MESSAGE };

  if (mode === 'sandbox-shared-82') {
    if (replay.mode !== 'sandbox-shared-82') {
      return { kind: 'error', message: 'Draft still syncing. Try again in a moment.' };
    }
    if (hasOwn(replay.state.picks)) {
      return {
        kind: 'command',
        payload: { kind: 'sandbox-reposition', playerId, slotIndex: slot },
      };
    }
    const turnError = turnReady();
    if (turnError) return turnError;
    return {
      kind: 'command',
      payload: { kind: 'sandbox-place', playerId, playerVersionId: playerVersion, slotIndex: slot },
    };
  }

  if (mode === 'duel') {
    if (replay.mode === 'duel') {
      const roll = replay.state.currentRoll;
      if (!roll) {
        return { kind: 'error', message: 'No active duel roll.' };
      }
      if (hasOwn(replay.state.picks)) {
        return {
          kind: 'command',
          payload: { kind: 'duel-reposition', playerId, slotIndex: slot },
        };
      }
      const turnError = turnReady();
      if (turnError) return turnError;
      return {
        kind: 'command',
        payload: {
          kind: 'duel-claim',
          playerId,
          slotIndex: slot,
          franchiseId: roll.franchiseId,
          eraId: roll.eraId,
        },
      };
    }
    if (replay.mode === 'sandbox-duel') {
      if (hasOwn(replay.state.picks)) {
        return {
          kind: 'command',
          payload: { kind: 'duel-reposition', playerId, slotIndex: slot },
        };
      }
      const turnError = turnReady();
      if (turnError) return turnError;
      return {
        kind: 'command',
        payload: {
          kind: 'sandbox-place',
          playerId,
          playerVersionId: playerVersion,
          slotIndex: slot,
        },
      };
    }
    return { kind: 'error', message: 'No active duel roll.' };
  }

  if (replay.mode !== 'classic-shared-82') {
    return { kind: 'command', payload: { kind: 'classic-pick', playerId, slotIndex: slot } };
  }
  const draft = selfId === 'p1' ? replay.p1 : replay.p2;
  const kind = draft.picks.some((pick) => pick.playerId === playerId)
    ? 'classic-reposition'
    : 'classic-pick';
  return { kind: 'command', payload: { kind, playerId, slotIndex: slot } };
}

export type DueAutopickPayload = Extract<FixedFiveCommandPayload, { kind: 'timeout-autopick' }>;

export function dueAutopickPayload(input: {
  room: FixedFiveRoomSnapshot | null;
  assets: FixedFiveSessionAssets | null;
  replay: DraftReplay | null;
  commands: readonly FixedFiveCommand[];
  selfId: FixedFiveParticipantId;
  effectivePhase: FixedFiveRoomPhase;
  now: number;
}): DueAutopickPayload | null {
  const { room, assets, replay, commands, selfId, effectivePhase, now } = input;
  if (!room || !assets || !room.rootSeed || !replay || effectivePhase !== 'drafting') {
    return null;
  }
  const deadline = room.deadline;
  if (!deadline) return null;
  if (now < Date.parse(deadline.deadlineAt)) return null;
  const { participantId: participant, pickOrdinal: ordinal } = deadline;
  if (participant !== selfId) return null;
  if (
    commands.some(
      (command) =>
        command.actorParticipantId === participant &&
        command.payload.kind === 'timeout-autopick' &&
        command.payload.pickOrdinal === ordinal,
    )
  ) {
    return null;
  }
  const pick = computeDueAutopick(room.settings.mode, room.rootSeed, replay, assets, participant);
  if (!pick) return null;
  return {
    kind: 'timeout-autopick',
    playerId: pick.playerId,
    playerVersionId: pick.playerVersionId,
    slotIndex: pick.slotIndex,
    pickOrdinal: ordinal,
    seedPath: pick.seedPath,
  };
}

export function duelWinnerOf(
  output: FixedFiveDuelGameOutput | FixedFiveShared82H2HGameOutput,
): FixedFiveParticipantId {
  return output.result.winner === 'home'
    ? output.homeParticipantId
    : otherSeriesParticipant(output.homeParticipantId);
}

type GameResultOutput = FixedFiveDuelGameOutput | FixedFiveShared82H2HGameOutput;

export function proposeGameResultPayload(
  output: GameResultOutput,
): Extract<FixedFiveCommandPayload, { kind: 'propose-game-result' }> {
  return {
    kind: 'propose-game-result',
    gameNumber: output.gameNumber,
    winner: duelWinnerOf(output),
    resultDigest: output.resultDigest,
    tapeDigest: output.tapeDigest,
    inputDigest: output.inputDigest,
  };
}

export function confirmGameResultPayload(
  output: GameResultOutput,
  verified: boolean,
): Extract<FixedFiveCommandPayload, { kind: 'confirm-game-result' }> {
  return {
    kind: 'confirm-game-result',
    gameNumber: output.gameNumber,
    resultDigest: output.resultDigest,
    verified,
  };
}

export function commandRejection(
  receipt: { accepted: boolean; rejectionCode?: string | null },
  retried: boolean,
): { notice: string | null; error: string } | null {
  if (receipt.accepted) return null;
  if (receipt.rejectionCode === 'stale-revision') {
    return {
      notice: 'Stale command. Resyncing before retry.',
      error: staleRevisionError(retried),
    };
  }
  return { notice: null, error: `Command rejected: ${receipt.rejectionCode ?? 'unknown'}` };
}

function staleRevisionError(retried: boolean): string {
  return retried
    ? 'The room changed again during the retry. The command was not applied.'
    : 'The room changed and invalidated this command. It was not applied.';
}

export interface OverdueAutopickHost {
  isDisposed(): boolean;
  room(): FixedFiveRoomSnapshot | null;
  assets(): FixedFiveSessionAssets | null;
  replay(): DraftReplay | null;
  commands(): FixedFiveCommand[];
  selfId(): FixedFiveParticipantId;
  effectivePhase(): FixedFiveRoomPhase;
  now(): number;
  retryMs: number;
  deadlineDue(cursor: string, now: number): boolean;
  deadlineResolve(input: Parameters<DeadlineRecovery['resolve']>[0]): Promise<void>;
  commitFallback(
    payload: DueAutopickPayload,
    cursor: string,
    revision: number,
  ): Promise<{ stored: boolean; revision: number }>;
  resolveTimeout(): Promise<{ accepted?: boolean } | null>;
  advanceRevision(revision: number): boolean;
  markReceiptsUnsupported(): void;
  sendCommand(
    payload: FixedFiveCommandPayload,
    options: { actor: FixedFiveParticipantId; commandId: string },
  ): Promise<boolean>;
  sync(): Promise<void>;
  setError(message: string): void;
  friendlyError(error: unknown): string;
  publish(): void;
}

export async function resolveOverdueAutopick(host: OverdueAutopickHost): Promise<void> {
  if (host.isDisposed()) return;
  const room = host.room();
  const assets = host.assets();
  const replay = host.replay();
  if (!room || !assets || !room.rootSeed || !replay || host.effectivePhase() !== 'drafting') {
    return;
  }
  const deadline = room.deadline;
  if (!deadline) return;
  const now = host.now();
  if (now < Date.parse(deadline.deadlineAt)) return;
  const { participantId: participant, pickOrdinal: ordinal } = deadline;
  if (participant !== host.selfId()) return;
  if (!host.deadlineDue(deadline.cursor, now)) return;
  const payload = dueAutopickPayload({
    room,
    assets,
    replay,
    commands: host.commands(),
    selfId: host.selfId(),
    effectivePhase: host.effectivePhase(),
    now,
  });
  if (!payload) return;
  let stored = false;
  let fallback = false;
  await host.deadlineResolve({
    cursor: deadline.cursor,
    current: () => !host.isDisposed(),
    now: () => host.now(),
    retryMs: host.retryMs,
    commit: async () => {
      try {
        const result = await host.commitFallback(payload, deadline.cursor, room.revision);
        if (!host.advanceRevision(result.revision)) return;
        stored = result.stored;
        if (!stored) host.publish();
      } catch (error) {
        if (isMissingFunctionError(error)) {
          fallback = true;
          host.markReceiptsUnsupported();
          void host.sendCommand(payload, {
            actor: participant,
            commandId: ordinalTimeoutCommandId(deadline.cursor, ordinal),
          });
          return;
        }
        if (!host.isDisposed()) {
          host.setError(host.friendlyError(error));
          host.publish();
        }
        throw error;
      }
    },
    resolveTimeout: async () => {
      if (fallback) return { accepted: true };
      if (!stored) return null;
      try {
        return await host.resolveTimeout();
      } catch (error) {
        if (!host.isDisposed()) {
          host.setError(host.friendlyError(error));
          host.publish();
        }
        throw error;
      }
    },
    sync: () => (stored ? host.sync() : Promise.resolve()),
  });
}

import type {
  FixedFiveCommand,
  FixedFiveRoomPhase,
  FixedFiveRoomSnapshot,
  Seed,
} from '@hoop-rush/data-contracts';
import {
  deriveEffectivePhase,
  replayFixedFiveLog,
  replayFixedFiveLogTail,
  type DraftReplay,
  type RoomLogFacts,
} from '@hoop-rush/engine';
import type { DuelGameVerification, FixedFiveSessionAssets } from './session-types.ts';

export interface FixedFiveReplayCache {
  replay: DraftReplay;
  commands: FixedFiveCommand[];
  commandCount: number;
  lastOrdinal: number;
  assets: FixedFiveSessionAssets;
  roomId: string;
  rootSeed: Seed;
  mode: FixedFiveRoomSnapshot['settings']['mode'];
  variant: FixedFiveRoomSnapshot['settings']['variant'];
  dataVersion: string;
  sourceMode: FixedFiveRoomSnapshot['settings']['sourceMode'];
  multiplayerVersion: string;
}

function canAppendToReplayCache(
  cache: FixedFiveReplayCache,
  commands: readonly FixedFiveCommand[],
): boolean {
  if (commands.length < cache.commandCount) return false;
  for (let index = 0; index < cache.commandCount; index += 1) {
    const cached = cache.commands[index];
    const current = commands[index];
    if (!cached || !current) return false;
    if (cached.commandId !== current.commandId || cached.ordinal !== current.ordinal) {
      return false;
    }
  }
  for (let index = cache.commandCount; index < commands.length; index += 1) {
    if ((commands[index]?.ordinal ?? -1) <= cache.lastOrdinal) return false;
  }
  return true;
}

export function computeFixedFiveReplay(input: {
  room: FixedFiveRoomSnapshot | null;
  assets: FixedFiveSessionAssets | null;
  commands: FixedFiveCommand[];
  lastOrdinal: number;
  cache: FixedFiveReplayCache | null;
}): { replay: DraftReplay | null; cache: FixedFiveReplayCache | null } {
  const { room, assets, commands, lastOrdinal, cache } = input;
  if (!room || !assets || !room.rootSeed) return { replay: null, cache };
  const { mode, variant, versions, sourceMode } = room.settings;
  if (
    cache &&
    cache.assets === assets &&
    cache.roomId === room.roomId &&
    cache.rootSeed === room.rootSeed &&
    cache.mode === mode &&
    cache.variant === variant &&
    cache.dataVersion === versions.dataVersion &&
    cache.sourceMode === sourceMode &&
    cache.multiplayerVersion === versions.multiplayerVersion &&
    canAppendToReplayCache(cache, commands)
  ) {
    try {
      const replay = replayFixedFiveLogTail(
        cache.replay,
        assets,
        commands.slice(cache.commandCount),
      );
      return {
        replay,
        cache: {
          ...cache,
          replay,
          commands,
          commandCount: commands.length,
          lastOrdinal,
        },
      };
    } catch {
      // A failed tail application falls back to a full replay.
    }
  }
  try {
    const replay = replayFixedFiveLog(
      mode,
      room.roomId,
      room.rootSeed,
      versions.dataVersion,
      variant,
      assets,
      commands,
      sourceMode,
    );
    return {
      replay,
      cache: {
        replay,
        commands,
        commandCount: commands.length,
        lastOrdinal,
        assets,
        roomId: room.roomId,
        rootSeed: room.rootSeed,
        mode,
        variant,
        dataVersion: versions.dataVersion,
        sourceMode,
        multiplayerVersion: versions.multiplayerVersion,
      },
    };
  } catch {
    return { replay: null, cache: null };
  }
}

export function contiguousLastOrdinal(commands: readonly FixedFiveCommand[], from: number): number {
  const byOrdinal = new Map(commands.map((c) => [c.ordinal, c] as const));
  let contiguous = from;
  while (byOrdinal.has(contiguous + 1)) contiguous += 1;
  return contiguous;
}

export function deriveSessionPhase(
  room: FixedFiveRoomSnapshot | null,
  replay: DraftReplay | null,
  simDone: boolean,
): FixedFiveRoomPhase {
  return room && replay
    ? deriveEffectivePhase(room.phase, replay, simDone)
    : (room?.phase ?? 'lobby');
}

export function duelGameNumberFor(
  room: FixedFiveRoomSnapshot | null,
  duelRecapGame: number | null,
): number | null {
  return room?.broadcast?.gameNumber ?? duelRecapGame ?? room?.series?.currentGameNumber ?? null;
}

export function deriveDuelVerification(
  facts: RoomLogFacts,
  gameNumber: number | null,
): DuelGameVerification {
  if (gameNumber === null) return 'pending';
  const confirms = facts.gameConfirms.filter((entry) => entry.gameNumber === gameNumber);
  if (confirms.some((entry) => !entry.verified)) return 'mismatch';
  const proposals = facts.gameProposals.filter((entry) => entry.gameNumber === gameNumber);
  const p1 = proposals.findLast((entry) => entry.actor === 'p1');
  const p2 = proposals.findLast((entry) => entry.actor === 'p2');
  if (p1 && p2) return p1.digest === p2.digest ? 'verified' : 'mismatch';
  const verified = confirms.filter((entry) => entry.verified);
  const actors = new Set(verified.map((entry) => entry.actor));
  if (
    verified.length >= 2 &&
    actors.size >= 2 &&
    new Set(verified.map((entry) => entry.digest)).size === 1
  ) {
    return 'verified';
  }
  return 'pending';
}

export function canRematchNow(facts: RoomLogFacts, roomPhase: FixedFiveRoomPhase | null): boolean {
  return (
    facts.rematchRequested.p1 &&
    facts.rematchRequested.p2 &&
    facts.rematchConfirmed.p1 &&
    facts.rematchConfirmed.p2 &&
    roomPhase === 'completed'
  );
}

export interface BroadcastSnapshotTracking {
  resetProgress: boolean;
  forgetGame: number | null;
  recapGame: number | null;
  revealSeasonGame: number | null;
}

export function broadcastSnapshotTracking(
  previous: FixedFiveRoomSnapshot | null,
  snapshot: FixedFiveRoomSnapshot,
  isDuel: boolean,
  isShared82: boolean,
): BroadcastSnapshotTracking {
  const broadcastGame = snapshot.broadcast?.gameNumber ?? null;
  const previousBroadcastGame = previous?.broadcast?.gameNumber ?? null;
  const isNewBroadcast = broadcastGame !== null && broadcastGame !== previousBroadcastGame;
  let recapGame: number | null = null;
  let revealSeasonGame: number | null = null;
  if (isDuel) {
    const last = snapshot.series?.games.at(-1);
    if (last) recapGame = last.gameNumber;
  } else if (isShared82) {
    const lastCompleted = snapshot.seasonBroadcast?.lastCompletedGameNumber ?? null;
    if (lastCompleted !== null) {
      recapGame = lastCompleted;
      if (previous?.seasonBroadcast?.lastCompletedGameNumber !== lastCompleted) {
        revealSeasonGame = lastCompleted;
      }
    }
  }
  return {
    resetProgress: isNewBroadcast,
    forgetGame: isNewBroadcast ? broadcastGame : null,
    recapGame,
    revealSeasonGame,
  };
}

export type Shared82RevealAction =
  | 'clear-pending'
  | 'confirm-and-start'
  | 'await-confirmation'
  | 'start-broadcast'
  | 'start-game'
  | 'none';

export function shared82RevealAction(input: {
  target: number | null;
  broadcastGameNumber: number | null;
  hasBroadcast: boolean;
  pendingGame: number | null;
  confirmedGame: number | null;
  singleGameError: string | null;
  hasOutput: boolean;
}): Shared82RevealAction {
  if (input.target === null) return input.pendingGame !== null ? 'clear-pending' : 'none';
  if (input.broadcastGameNumber === input.target) return 'confirm-and-start';
  if (input.hasBroadcast) return 'none';
  if (input.singleGameError !== null) return 'none';
  if (input.confirmedGame !== input.target) return 'await-confirmation';
  return input.hasOutput ? 'start-broadcast' : 'start-game';
}

export function elapsedBroadcastGame(
  room: FixedFiveRoomSnapshot | null,
  now: number,
  duelRecapGame: number | null,
  isGamecast: boolean,
): number | null {
  const broadcast = room?.broadcast;
  if (!room || !broadcast || !isGamecast) return null;
  if (room.phase !== 'broadcasting' && room.phase !== 'game-results') return null;
  if (duelRecapGame === broadcast.gameNumber) return null;
  const startedAt = Date.parse(broadcast.startedAtIso);
  if (!Number.isFinite(startedAt)) return null;
  if (now < startedAt + broadcast.durationMs) return null;
  return broadcast.gameNumber;
}

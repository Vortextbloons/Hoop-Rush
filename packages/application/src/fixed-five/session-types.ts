import type {
  ClassicDraftCatalog,
  ContentHash,
  EraSimulationProfile,
  FixedFiveCommand,
  FixedFiveCompetitionResult,
  FixedFiveCompetitionRun,
  FixedFiveDuelGameOutput,
  FixedFiveMultiplayerTransport,
  FixedFiveParticipantId,
  FixedFiveRoomMembership,
  FixedFiveRoomPhase,
  FixedFiveRoomSnapshot,
  FixedFiveShared82H2HGameOutput,
  FixedFiveVerificationReceipt,
  FixedFiveWorkerResultEntry,
  FixedFiveWorkerTeam,
  HoopRushManifest,
  OpponentBracket,
  OpponentBracketCore,
  PlayersIndex,
  Seed,
  SimulationPlayer,
} from '@hoop-rush/data-contracts';
import type {
  DraftReplay,
  EngineContext,
  FixedFiveCandidate,
  FixedFivePickRef,
  FixedFiveVerificationInput,
} from '@hoop-rush/engine';
import type { ModeWakePort, TickScheduler } from '../runtime/index.ts';
import type { RoomSessionDeps } from '../multiplayer/room-session.ts';
import type { RoomSessionRepository } from '../multiplayer/room-lifecycle.ts';

export const DUEL_AUTO_START_RETRY_MS = 5000;
export const NOTICE_TTL_MS = 6_000;
export const PERIODIC_RESOLVE_TIMEOUT_MS = 15_000;

export type DuelGameVerification = 'pending' | 'verified' | 'mismatch';

export interface FixedFiveLocalResult {
  result: FixedFiveCompetitionResult;
  digest: ContentHash;
  p1: {
    refs: FixedFivePickRef[];
    players: SimulationPlayer[];
  };
  p2: {
    refs: FixedFivePickRef[];
    players: SimulationPlayer[];
  };
  weakestReplacedOpponentId: string | null;
}

export interface FixedFiveRoomSessionSnapshot {
  roomId: string;
  loading: boolean;
  error: string | null;
  notice: string | null;
  draftError: string | null;
  reconnecting: boolean;
  syncing: boolean;
  room: FixedFiveRoomSnapshot | null;
  commands: FixedFiveCommand[];
  replay: DraftReplay | null;
  assets: FixedFiveSessionAssets | null;
  assetsError: string | null;
  selfId: FixedFiveParticipantId;
  phase: FixedFiveRoomPhase;
  canRematch: boolean;
  simStarted: boolean;
  simDone: boolean;
  simError: string | null;
  progress: {
    completed: number;
    total: number;
  } | null;
  simEntries: FixedFiveWorkerResultEntry[];
  revealedEntries: FixedFiveWorkerResultEntry[];
  revealedThroughGameNumber: number;
  statsEntries: FixedFiveWorkerResultEntry[];
  statsBuilding: boolean;
  localResult: FixedFiveLocalResult | null;
  duelBroadcast: boolean;
  duelOutputs: Record<number, FixedFiveDuelGameOutput>;
  shared82Broadcast: boolean;
  shared82H2HOutputs: Record<number, FixedFiveShared82H2HGameOutput>;
  shared82H2HPendingGame: number | null;
  shared82H2HError: string | null;
  shared82H2HSimulatingGame: number | null;
  duelSimError: string | null;
  duelSimulatingGame: number | null;
  broadcastProgress: number;
  duelVerification: DuelGameVerification;
  localReady: boolean;
  opponentReady: boolean;
  readyCountdownMs: number | null;
  awaitingContinue: boolean;
  duelRecapGame: number | null;
  receiptsUnsupported: boolean;
  verificationReceipt: FixedFiveVerificationReceipt | null;
  verificationError: string | null;
  verificationInFlight: boolean;
  submittedReceipt: string | null;
  submittedPropose: ContentHash | null;
  confirmedFor: ContentHash | null;
  reranMismatch: boolean;
  mismatchReported: boolean;
  completeNotReady: boolean;
  busyAction: string | null;
  leaveBusy: boolean;
  rematchBusy: boolean;
}

export type FixedFiveRunnerEvent =
  | {
      kind: 'progress';
      completedGames: number;
      totalGames: number;
    }
  | {
      kind: 'results';
      entries: FixedFiveWorkerResultEntry[];
    }
  | {
      kind: 'duel-game';
      output: FixedFiveDuelGameOutput;
    }
  | {
      kind: 'shared82-h2h-game';
      output: FixedFiveShared82H2HGameOutput;
    }
  | {
      kind: 'complete';
      gamesDelivered: number;
    }
  | {
      kind: 'verified';
      receipt: FixedFiveVerificationReceipt;
    }
  | {
      kind: 'verification-failed';
      failures: string[];
    }
  | {
      kind: 'error';
      message: string;
    };

export interface FixedFiveRunnerPort {
  runShared82(input: {
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    bracket: OpponentBracketCore;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
    startGameNumber?: number;
    recordH2H?: boolean;
  }): void;
  runDuel(input: {
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
  }): void;
  runDuelGame(input: {
    roomId: string;
    gameNumber: number;
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
  }): void;
  runShared82H2HGame(input: {
    roomId: string;
    gameNumber: number;
    rootSeed: Seed;
    p1Team: FixedFiveWorkerTeam;
    p2Team: FixedFiveWorkerTeam;
    bracket: OpponentBracket;
    profile: EraSimulationProfile;
    dataVersion: string;
    engineVersion: string;
  }): void;
  verify(input: FixedFiveVerificationInput): void;
  dispose(): void;
}

export interface FixedFiveSessionAssets {
  catalog: ClassicDraftCatalog;
  pool: FixedFiveCandidate[];
  poolById: Map<string, FixedFiveCandidate>;
  context: EngineContext;
  manifest: HoopRushManifest;
  profile: EraSimulationProfile;
  bracket: OpponentBracket;
  index: PlayersIndex;
}

export interface FixedFiveRoomRepositoryPort {
  listCommands(roomId: string): Promise<FixedFiveCommand[]>;
  appendCommand(command: FixedFiveCommand): Promise<void>;
  saveActiveSnapshot(snapshot: FixedFiveRoomSnapshot, commandCursor: number): Promise<void>;
  loadPendingResult(roomId: string): Promise<{ run: FixedFiveCompetitionRun } | null>;
  savePendingResult(
    roomId: string,
    run: FixedFiveCompetitionRun,
    proposer: FixedFiveParticipantId,
  ): Promise<void>;
  clearPendingResult(roomId: string): Promise<void>;
}

export interface FixedFiveRoomSessionDeps {
  scheduleTick?: TickScheduler;
  /** Foreground/reconnect wake notifications; absent in non-browser hosts. */
  wake?: ModeWakePort;
  roomId: string;
  transport: FixedFiveMultiplayerTransport;
  repository: FixedFiveRoomRepositoryPort;
  createRunner: (onEvent: (event: FixedFiveRunnerEvent) => void) => FixedFiveRunnerPort;
  loadAssets: () => Promise<FixedFiveSessionAssets | null>;
  buildTeam: (
    manifest: HoopRushManifest,
    teamId: string,
    displayName: string,
    refs: FixedFivePickRef[],
  ) => Promise<FixedFiveWorkerTeam>;
  loadMembership: (roomId: string) => FixedFiveRoomMembership | null;
  saveMembership: (membership: FixedFiveRoomMembership) => void;
  now: () => number;
  newCommandId: () => string;
  friendlyError: (error: unknown) => string;
  loadActivityAt: (roomId: string) => number | null;
  saveActivityNow: (roomId: string) => void;
  prefersReducedMotion: () => boolean;
  guardStorage: {
    load(key: string): string | null;
    save(key: string, value: string): void;
  };
}

export type FixedFiveFlowContext = Pick<
  FixedFiveRoomSessionSnapshot,
  'room' | 'assets' | 'replay' | 'commands' | 'selfId' | 'phase'
>;

export interface FixedFiveRestoreState {
  commands: FixedFiveCommand[];
}

export type FixedFiveRoomDeps = RoomSessionDeps<
  FixedFiveRoomMembership,
  FixedFiveRoomSnapshot,
  never,
  FixedFiveCommand,
  FixedFiveRestoreState,
  never,
  never
>;

export function createFixedFiveRoomDeps(deps: FixedFiveRoomSessionDeps): FixedFiveRoomDeps {
  const repository: RoomSessionRepository<FixedFiveRestoreState, never, never> = {
    loadActive: async (roomId) => ({
      commands: await deps.repository.listCommands(roomId).catch(() => []),
    }),
    loadCompleted: () => Promise.resolve(null),
    loadResults: () => Promise.resolve([]),
    complete: () =>
      Promise.reject(
        new Error('Fixed Five completion is server-side; repository.complete is unused.'),
      ),
  };
  return {
    now: deps.now,
    newCommandId: deps.newCommandId,
    friendlyError: deps.friendlyError,
    loadMembership: deps.loadMembership,
    saveMembership: deps.saveMembership,
    scheduleTick: deps.scheduleTick,
    transport: {
      resume: (roomId) => deps.transport.resume(roomId),
      subscribe: (roomId, onSnapshot, onError) =>
        deps.transport.subscribe(roomId, onSnapshot, (error) => {
          onError(error);
        }),
      subscribeTransient: () => ({ unsubscribe: () => {} }),
      sync: (roomId, afterOrdinal) => deps.transport.sync(roomId, afterOrdinal ?? -1),
    },
    repository,
  };
}

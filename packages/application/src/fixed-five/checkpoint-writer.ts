import type { FixedFiveCommand, FixedFiveRoomSnapshot } from '@hoop-rush/data-contracts';
import type { FixedFiveRoomRepositoryPort } from './session.ts';

function fallbackKey(fallback: unknown): string {
  if (fallback === null || fallback === undefined) return '';
  if (typeof fallback !== 'object') return JSON.stringify(fallback);
  const entries = Object.entries(fallback as Record<string, unknown>).sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  return JSON.stringify(entries);
}

/**
 * Compact content key for a room snapshot plus cursor. Every mutable field
 * of `FixedFiveRoomSnapshot` is named explicitly so equal re-reads (fresh
 * objects with identical content) skip the save, while any field change —
 * including nested member, deadline, series, broadcast, and season-broadcast
 * state — produces a different key without canonicalizing the whole object.
 */
function field(value: string | number | boolean | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

function snapshotKey(snapshot: FixedFiveRoomSnapshot, cursor: number): string {
  const { settings } = snapshot;
  const versions = Object.entries(settings.versions)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => [key, value].join('='))
    .join(',');
  const members = snapshot.members
    .map((member) =>
      [
        member.participantId,
        member.online ? 1 : 0,
        member.ready ? 1 : 0,
        member.picksCommitted,
        member.locked ? 1 : 0,
        member.nextGameReady,
        member.lastSeenAt,
      ]
        .map(field)
        .join(':'),
    )
    .join(';');
  const deadline = snapshot.deadline;
  const deadlineKey =
    deadline === null
      ? ''
      : [
          deadline.cursor,
          deadline.participantId,
          deadline.deadlineAt,
          deadline.pickOrdinal,
          fallbackKey(deadline.fallback),
        ]
          .map(field)
          .join(':');
  const series = snapshot.series;
  const seriesGames =
    series === null
      ? ''
      : series.games
          .map((game) =>
            [game.gameNumber, game.homeParticipantId, game.awayParticipantId, game.winner]
              .map(field)
              .join(':'),
          )
          .join(';');
  const seriesKey =
    series === null
      ? ''
      : [series.p1Wins, series.p2Wins, series.currentGameNumber, series.champion, seriesGames]
          .map(field)
          .join(':');
  const broadcast = snapshot.broadcast;
  const broadcastKey =
    broadcast === null
      ? ''
      : [broadcast.gameNumber, broadcast.startedAtIso, broadcast.durationMs].map(field).join(':');
  const seasonBroadcast = snapshot.seasonBroadcast;
  const seasonBroadcastKey =
    seasonBroadcast === null
      ? ''
      : [seasonBroadcast.lastCompletedGameNumber, seasonBroadcast.eligibleGameNumbers.join(',')]
          .map(field)
          .join(':');
  return JSON.stringify([
    cursor,
    snapshot.roomId,
    snapshot.code ?? '',
    snapshot.codeActive ? 1 : 0,
    settings.schemaVersion,
    settings.mode,
    settings.sourceMode,
    settings.variant,
    settings.timerPolicyVersion,
    versions,
    snapshot.phase,
    snapshot.revision,
    snapshot.commandCount,
    snapshot.digest ?? '',
    members,
    snapshot.rootSeed ?? '',
    deadlineKey,
    seriesKey,
    broadcastKey,
    seasonBroadcastKey,
    snapshot.resultDigest ?? '',
    snapshot.confirmedDigest ?? '',
    snapshot.successorRoomId ?? '',
    snapshot.expiresAt,
    snapshot.createdAt,
  ]);
}

export class FixedFiveCheckpointWriter {
  private persistedOrdinal = -1;
  private savedKey: string | null = null;
  private savedSnapshot: FixedFiveRoomSnapshot | null = null;
  private savedCursor: number | null = null;
  private error: string | null = null;

  private readonly repository: Pick<
    FixedFiveRoomRepositoryPort,
    'appendCommand' | 'saveActiveSnapshot'
  >;

  constructor(
    repository: Pick<FixedFiveRoomRepositoryPort, 'appendCommand' | 'saveActiveSnapshot'>,
  ) {
    this.repository = repository;
  }

  getError(): string | null {
    return this.error;
  }

  restore(lastOrdinal: number): void {
    this.persistedOrdinal = lastOrdinal;
  }

  async append(commands: readonly FixedFiveCommand[], current: () => boolean): Promise<boolean> {
    try {
      for (const command of commands) {
        if (!current()) return false;
        if (command.ordinal <= this.persistedOrdinal) continue;
        await this.repository.appendCommand(command);
        if (!current()) return false;
        this.persistedOrdinal = command.ordinal;
      }
      this.error = null;
      return true;
    } catch (error) {
      if (current())
        this.error = `Could not save room progress: ${error instanceof Error ? error.message : String(error)}`;
      return false;
    }
  }

  async saveSnapshot(
    snapshot: FixedFiveRoomSnapshot,
    cursor: number,
    current: () => boolean,
  ): Promise<boolean> {
    try {
      if (this.savedSnapshot === snapshot && this.savedCursor === cursor) {
        this.error = null;
        return true;
      }
      const key = snapshotKey(snapshot, cursor);
      if (key !== this.savedKey) {
        await this.repository.saveActiveSnapshot(snapshot, cursor);
        if (!current()) return false;
        this.savedKey = key;
      }
      this.savedSnapshot = snapshot;
      this.savedCursor = cursor;
      this.error = null;
      return true;
    } catch (error) {
      if (current())
        this.error = `Could not save room progress: ${error instanceof Error ? error.message : String(error)}`;
      return false;
    }
  }
}

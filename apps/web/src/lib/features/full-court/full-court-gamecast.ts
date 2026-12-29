import {
  FULL_COURT_TAPE_STAT_FIELDS,
  type FullCourtTapePlayerDelta,
  type GameResult,
} from '@hoop-rush/data-contracts';
import type {
  FullCourtGameHealthOutcome,
  FullCourtGameResult,
  FullCourtTapeEvent,
} from '@hoop-rush/engine';
import { clampedCursorCount } from '#lib/gamecast/gamecast-playback.js';
import type { GamecastPlayer, GamecastRecordedGame } from '#lib/gamecast/gamecast-types.js';

type PlayedGame = Extract<FullCourtGameHealthOutcome, { kind: 'played' }>;
type Substitution = Extract<FullCourtTapeEvent, { kind: 'substitution' }>;
type PlayerLine = FullCourtGameResult['home']['players'][number];
type TapeStatField = (typeof FULL_COURT_TAPE_STAT_FIELDS)[number];

const REASON_LABELS: Record<Substitution['reason'], string> = {
  'foul-out': 'foul out',
  injury: 'injury',
  fatigue: 'fatigue',
  'minute-target': 'minute target',
  'closing-five': 'closing five',
  'coach-rule': 'coach rule',
  'emergency-continuation': 'emergency',
};

export function fullCourtSubstitutionReasonLabel(reason: Substitution['reason']): string {
  return REASON_LABELS[reason];
}

/** Actual rotation facts already recorded in the result and tape. */
export function fullCourtRotationSummary(
  team: FullCourtGameResult['home'],
  side: 0 | 1,
  tape: readonly FullCourtTapeEvent[] | null,
) {
  const substitutions = (tape ?? []).filter(
    (event): event is Substitution => event.kind === 'substitution' && event.side === side,
  );
  const counts = new Map<string, number>();
  for (const event of substitutions) {
    const label = fullCourtSubstitutionReasonLabel(event.reason);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const minutesFor = (started: boolean): number =>
    team.players
      .filter((player) => player.startedGame === started)
      .reduce((total, player) => total + player.minutes, 0);
  return {
    substitutions,
    reasonSummary: [...counts].map(([label, count]) => `${String(count)} ${label}`).join(' · '),
    firstSubstitution: substitutions[0] ?? null,
    foulTrouble: team.players.filter((player) => player.fouls >= 4 || player.foulsOut),
    playersUsed: team.players.filter((player) => player.minutes > 0).length,
    starterMinutes: minutesFor(true),
    benchMinutes: minutesFor(false),
    disqualifications: team.disqualifications,
  };
}

/** Thin adapter so Full Court reviews finish on the shared recap. */
export function fullCourtRecapGame(
  game: Pick<PlayedGame, 'result'>,
  userTeamId: string,
): { output: GamecastRecordedGame; players: Record<string, GamecastPlayer> } {
  const { result } = game;
  const localHome = result.home.teamId === userTeamId;
  const players: Record<string, GamecastPlayer> = {};
  const toTeam = (team: FullCourtGameResult['home']) => {
    for (const player of team.players) {
      players[player.playerId] = { playerId: player.playerId, displayName: player.displayName };
    }
    return {
      ...team,
      shotZones: [],
      players: team.players.map((player) => ({ ...player, minutes: Math.round(player.minutes) })),
    };
  };
  const home = toTeam(result.home);
  const away = toTeam(result.away);
  return {
    players,
    output: {
      gameNumber: result.gameNumber,
      homeParticipantId: localHome ? 'p1' : 'p2',
      awayParticipantId: localHome ? 'p2' : 'p1',
      result: { ...result, facts: [], home, away } as unknown as GameResult,
      tape: [],
    },
  };
}

/** Highest net rating among lineups that cleared the recorded sample floor. */
export function fullCourtBestLineup<
  Row extends {
    players: readonly { displayName: string }[];
    sampleMet: boolean;
    netRatingPer100: number | null;
    pacePossessions: number;
  },
>(rows: readonly Row[]): Row | null {
  let best: Row | null = null;
  for (const row of rows) {
    if (!row.sampleMet || row.netRatingPer100 === null) continue;
    if (best === null || row.netRatingPer100 > (best.netRatingPer100 ?? 0)) best = row;
  }
  return best;
}

interface Frame {
  period: number;
  clockSeconds: number;
  homeScore: number;
  awayScore: number;
  homeUnit: readonly string[];
  awayUnit: readonly string[];
  side: 0 | 1 | null;
  kind: FullCourtTapeEvent['kind'] | null;
  possession: number;
  caption: string | null;
}

interface FeedLine {
  key: number;
  period: number;
  clockSeconds: number;
  side: 0 | 1;
  kind: FullCourtTapeEvent['kind'];
  summary: string;
  points: number;
}

const LIVE_FIELD_MAP = {
  points: ['points'],
  fieldGoalsMade: ['fieldGoalMakes'],
  fieldGoalsAttempted: ['fieldGoalAttempts'],
  freeThrowsMade: ['freeThrowMakes'],
  freeThrowsAttempted: ['freeThrowAttempts'],
  rebounds: ['offensiveRebounds', 'defensiveRebounds'],
  assists: ['assists'],
  turnovers: ['turnovers'],
} as const satisfies Record<string, readonly TapeStatField[]>;

type LiveCounterKey = keyof typeof LIVE_FIELD_MAP;

export type FullCourtLiveLine = {
  readonly playerId: string;
  readonly displayName: string;
  readonly startedGame: boolean;
} & Record<LiveCounterKey, number>;

const STAT_INDEX = new Map(
  FULL_COURT_TAPE_STAT_FIELDS.map((field, index) => [field, index] as const),
);
const ZERO_COUNTERS = Object.fromEntries(
  Object.keys(LIVE_FIELD_MAP).map((key) => [key, 0]),
) as Record<LiveCounterKey, number>;

function blankLiveLine(player: PlayerLine): FullCourtLiveLine {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    startedGame: player.startedGame,
    ...ZERO_COUNTERS,
  };
}

function finalLiveLine(player: PlayerLine): FullCourtLiveLine {
  return {
    ...blankLiveLine(player),
    points: player.points,
    fieldGoalsMade: player.fieldGoals.made,
    fieldGoalsAttempted: player.fieldGoals.attempted,
    freeThrowsMade: player.freeThrows.made,
    freeThrowsAttempted: player.freeThrows.attempted,
    rebounds: player.rebounds.total,
    assists: player.assists,
    turnovers: player.turnovers,
  };
}

function applyDelta(
  line: FullCourtLiveLine,
  delta: { readonly line: readonly number[] },
): void {
  for (const key of Object.keys(LIVE_FIELD_MAP) as LiveCounterKey[]) {
    for (const field of LIVE_FIELD_MAP[key])
      line[key] += delta.line[STAT_INDEX.get(field) ?? -1] ?? 0;
  }
}

const NEXT_CAPTIONS = {
  defensiveRebound: 'Defensive rebound',
  offensiveRebound: 'Offensive rebound',
  liveTurnover: 'Live-ball turnover',
  deadBall: 'Dead ball',
  madeBasket: 'Made basket',
  neutral: 'No score',
} as const;

function scoreCaption(teamName: string, delta: number): string | null {
  if (delta === 0) return null;
  const points = Math.abs(delta);
  return `${teamName} ${delta > 0 ? 'scores' : 'loses'} ${String(points)} ${points === 1 ? 'point' : 'points'}`;
}

interface FrameNames {
  readonly home: ReadonlyMap<string, string>;
  readonly away: ReadonlyMap<string, string>;
  readonly homeName: string;
  readonly awayName: string;
}

function nextFrame(frame: Frame, event: FullCourtTapeEvent, names: FrameNames): Frame {
  if (event.kind === 'period') {
    return {
      ...frame,
      period: event.period,
      homeScore: event.homeScore,
      awayScore: event.awayScore,
      clockSeconds: (event.period < 4 ? 12 : 5) * 60,
      side: null,
      kind: event.kind,
      caption: null,
    };
  }
  const timing = { period: event.period, clockSeconds: event.clockSeconds };
  if (event.kind === 'trip') {
    const caption =
      [
        scoreCaption(names.homeName, event.homeScore - frame.homeScore),
        scoreCaption(names.awayName, event.awayScore - frame.awayScore),
      ]
        .filter((part): part is string => part !== null)
        .join(' · ') || NEXT_CAPTIONS[event.nextPossessionStart];
    return {
      ...timing,
      homeScore: event.homeScore,
      awayScore: event.awayScore,
      homeUnit: event.homeUnit,
      awayUnit: event.awayUnit,
      side: event.offense,
      kind: event.kind,
      possession: frame.possession + Number(event.ended),
      caption,
    };
  }
  if (event.kind === 'substitution') {
    const unitKey = event.side === 0 ? 'homeUnit' : 'awayUnit';
    const sideNames = event.side === 0 ? names.home : names.away;
    return {
      ...frame,
      ...timing,
      [unitKey]: frame[unitKey].map((id) => (id === event.outPlayerId ? event.inPlayerId : id)),
      side: event.side,
      kind: event.kind,
      caption: `${sideNames.get(event.inPlayerId) ?? 'Reserve'} replaces ${sideNames.get(event.outPlayerId) ?? 'Player'} · ${fullCourtSubstitutionReasonLabel(event.reason)}`,
    };
  }
  const scoreKey = event.side === 0 ? 'homeScore' : 'awayScore';
  return {
    ...frame,
    ...timing,
    [scoreKey]: frame[scoreKey] + Number(event.made),
    homeUnit: event.homeUnit ?? frame.homeUnit,
    awayUnit: event.awayUnit ?? frame.awayUnit,
    side: event.side,
    kind: event.kind,
    caption: event.made ? 'Technical free throw made' : 'Technical free throw missed',
  };
}

const FEED_TAIL = 16;

/**
 * Folds the recorded tape into the current frame, live player lines, and recent
 * feed entries at a cursor. Any seek replays from tipoff, so every cursor gives
 * the same view.
 */
export function fullCourtGamecastFold(game: Pick<PlayedGame, 'result' | 'tape'>): {
  viewAt(cursor: number): {
    frame: Frame;
    box: { home: FullCourtLiveLine[]; away: FullCourtLiveLine[] };
    feed: FeedLine[];
  };
} {
  const tape = game.tape ?? [];
  const homePlayers = game.result.home.players;
  const awayPlayers = game.result.away.players;
  const names: FrameNames = {
    home: new Map(homePlayers.map((player) => [player.playerId, player.displayName])),
    away: new Map(awayPlayers.map((player) => [player.playerId, player.displayName])),
    homeName: game.result.home.displayName,
    awayName: game.result.away.displayName,
  };
  const opening: Frame = {
    period: 0,
    clockSeconds: 12 * 60,
    homeScore: 0,
    awayScore: 0,
    homeUnit: game.result.home.stints[0]?.playerIds ?? [],
    awayUnit: game.result.away.stints[0]?.playerIds ?? [],
    side: null,
    kind: null,
    possession: 0,
    caption: null,
  };
  return {
    viewAt(cursor: number) {
      const count = clampedCursorCount(tape.length, cursor);
      let frame = opening;
      const lines = [...homePlayers, ...awayPlayers].map(blankLiveLine);
      const byId = new Map(lines.map((line) => [line.playerId, line]));
      const feed: FeedLine[] = [];
      for (let index = 0; index < count; index += 1) {
        const event = tape[index];
        if (event === undefined) continue;
        const previous = frame;
        frame = nextFrame(previous, event, names);
        if (event.kind === 'trip' && event.deltas !== undefined) {
          for (const delta of event.deltas) {
            const line = byId.get(delta.playerId);
            if (line !== undefined) applyDelta(line, delta);
          }
        }
        if (frame.side === null || frame.caption === null) continue;
        feed.push({
          key: index + 1,
          period: frame.period,
          clockSeconds: frame.clockSeconds,
          side: frame.side,
          kind: frame.kind ?? event.kind,
          summary: frame.caption,
          points:
            frame.side === 0
              ? frame.homeScore - previous.homeScore
              : frame.awayScore - previous.awayScore,
        });
        if (feed.length > FEED_TAIL) feed.shift();
      }
      const box =
        count >= tape.length
          ? { home: homePlayers.map(finalLiveLine), away: awayPlayers.map(finalLiveLine) }
          : {
              home: lines.slice(0, homePlayers.length).map((line) => ({ ...line })),
              away: lines.slice(homePlayers.length).map((line) => ({ ...line })),
            };
      return { frame, box, feed: feed.reverse() };
    },
  };
}

/** Next/previous completed possession, expressed as a tape cursor. */
export function fullCourtPossessionCursor(
  tape: readonly FullCourtTapeEvent[],
  cursor: number,
  direction: -1 | 1,
): number {
  const frameIndex = clampedCursorCount(tape.length, cursor);
  const start = direction === 1 ? frameIndex : Math.min(tape.length - 1, frameIndex - 2);
  for (let index = start; index >= 0 && index < tape.length; index += direction) {
    const event = tape[index];
    if (event?.kind === 'trip' && event.ended) return index + 1;
  }
  return direction === 1 ? tape.length : 0;
}

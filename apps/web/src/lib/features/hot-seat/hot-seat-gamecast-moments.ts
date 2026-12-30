import type { FullCourtTapeEvent, HotSeatGamePlayback } from '@hoop-rush/data-contracts';
import { formatClock } from '#lib/format.js';

export type GamecastMomentSide = 'user' | 'opponent';
export type GamecastMomentKind =
  | 'lead-change'
  | 'tie'
  | 'quarter'
  | 'overtime'
  | 'buzzer-beater'
  | 'injury';

export interface GamecastMoment {
  readonly id: string;
  readonly kind: GamecastMomentKind;
  readonly kicker: string;
  readonly title: string;
  readonly detail: string;
  readonly side: GamecastMomentSide | null;
}

export interface GamecastRun {
  readonly side: GamecastMomentSide;
  readonly points: number;
  readonly label: string;
}

export interface GamecastFinal {
  readonly outcome: 'win' | 'loss';
  readonly score: string;
  readonly notes: readonly string[];
}

export interface GamecastMomentState {
  readonly moment: GamecastMoment | null;
  readonly run: GamecastRun | null;
  readonly clutch: boolean;
  readonly final: GamecastFinal | null;
}

export interface HotSeatGamecastTimeline {
  stateAt(cursor: number, finished: boolean): GamecastMomentState;
}

interface FrameSnapshot {
  readonly period: number;
  readonly clockSeconds: number;
  readonly homeScore: number;
  readonly awayScore: number;
}

interface RunSnapshot {
  readonly side: 0 | 1 | null;
  readonly points: number;
}

interface StoredMilestone {
  readonly start: number;
  readonly end: number;
  readonly priority: number;
  readonly moment: GamecastMoment;
}

function periodLabel(period: number): string {
  return period <= 3 ? `Q${String(period + 1)}` : `OT${String(period - 3)}`;
}

function clockLabel(clockSeconds: number): string {
  return formatClock(Math.max(0, Math.floor(clockSeconds)));
}

function leaderOf(score: { readonly homeScore: number; readonly awayScore: number }) {
  if (score.homeScore === score.awayScore) return null;
  return score.homeScore > score.awayScore ? (0 as const) : (1 as const);
}

function clampCursor(total: number, cursor: number): number {
  if (!Number.isFinite(cursor)) return 0;
  return Math.min(total, Math.max(0, Math.trunc(cursor)));
}

interface ScoreDelta {
  readonly home: number;
  readonly away: number;
  readonly scoringSide: 0 | 1 | null;
  readonly points: number;
}

function scoreDeltaFor(event: FullCourtTapeEvent, previous: FrameSnapshot): ScoreDelta | null {
  if (event.kind === 'trip') {
    const home = event.homeScore - previous.homeScore;
    const away = event.awayScore - previous.awayScore;
    if (home > 0 && away === 0) return { home, away, scoringSide: 0, points: home };
    if (away > 0 && home === 0) return { home, away, scoringSide: 1, points: away };
    return { home, away, scoringSide: null, points: 0 };
  }
  if (event.kind === 'technical' && event.made) {
    return event.side === 0
      ? { home: 1, away: 0, scoringSide: 0, points: 1 }
      : { home: 0, away: 1, scoringSide: 1, points: 1 };
  }
  return null;
}

function nextFrameFor(event: FullCourtTapeEvent, previous: FrameSnapshot): FrameSnapshot {
  if (event.kind === 'period') {
    return {
      period: event.period,
      clockSeconds: (event.period < 4 ? 12 : 5) * 60,
      homeScore: event.homeScore,
      awayScore: event.awayScore,
    };
  }
  const delta = scoreDeltaFor(event, previous);
  return {
    period: event.period,
    clockSeconds: event.clockSeconds,
    homeScore: previous.homeScore + (delta?.home ?? 0),
    awayScore: previous.awayScore + (delta?.away ?? 0),
  };
}

function isQuarterFinalTrip(
  lastTripByPeriod: ReadonlyMap<number, number>,
  index: number,
  event: FullCourtTapeEvent,
): boolean {
  return (
    event.kind === 'trip' && event.clockSeconds <= 0 && lastTripByPeriod.get(event.period) === index
  );
}

export function buildHotSeatGamecastTimeline(
  game: Pick<HotSeatGamePlayback, 'result' | 'tape'>,
  userSide: 'home' | 'away',
): HotSeatGamecastTimeline {
  const events = game.tape;
  const lastTripByPeriod = new Map<number, number>();
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (event?.kind === 'trip') lastTripByPeriod.set(event.period, index);
  }
  const userSideIndex: 0 | 1 = userSide === 'home' ? 0 : 1;
  const totalPeriods = Math.max(4, game.result.periodScores.home.length);
  const userPoints = game.result[userSide].box.points;
  const opponentSide = userSide === 'home' ? 'away' : 'home';
  const opponentPoints = game.result[opponentSide].box.points;
  const userTeamName = game.result[userSide].displayName;
  const opponentTeamName = game.result[opponentSide].displayName;
  const playerNames = new Map<string, string>();
  for (const team of [game.result.home, game.result.away]) {
    const players = Array.isArray(team.players) ? team.players : [];
    for (const player of players) playerNames.set(player.playerId, player.displayName);
  }
  const injuredPlayers: string[] = [];

  const sideFor = (side: 0 | 1): GamecastMomentSide =>
    side === userSideIndex ? 'user' : 'opponent';
  const teamNameFor = (side: GamecastMomentSide): string =>
    side === 'user' ? userTeamName : opponentTeamName;
  const scoreText = (frame: FrameSnapshot): string => {
    const userScore = frame[userSide === 'home' ? 'homeScore' : 'awayScore'];
    const opponentScore = frame[userSide === 'home' ? 'awayScore' : 'homeScore'];
    return `${String(userScore)}–${String(opponentScore)}`;
  };
  const leadLine = (frame: FrameSnapshot): string => {
    const margin = Math.abs(frame.homeScore - frame.awayScore);
    if (margin === 0) return 'Tied game';
    const leader = leaderOf(frame);
    if (leader === null) return 'Tied game';
    return `${teamNameFor(sideFor(leader))} leads by ${String(margin)}`;
  };

  const OPENING_FRAME: FrameSnapshot = {
    period: 0,
    clockSeconds: 12 * 60,
    homeScore: 0,
    awayScore: 0,
  };
  const frames: FrameSnapshot[] = [OPENING_FRAME];
  const runs: RunSnapshot[] = [{ side: null, points: 0 }];
  const milestones: StoredMilestone[] = [];
  // A broadcast lower-third should linger long enough to read during a fast
  // playback tick (4x skips ~4% of the tape per tick), but short enough that
  // it never outlives the next big moment.
  const window = Math.max(2, Math.ceil(events.length * 0.08));
  let finalBuzzerBeater = false;

  const pushMilestone = (
    start: number,
    priority: number,
    moment: Omit<GamecastMoment, 'id'>,
  ): void => {
    milestones.push({
      start,
      end: start + window,
      priority,
      moment: { ...moment, id: `${moment.kind}:${String(start)}` },
    });
  };

  let currentRun: RunSnapshot = { side: null, points: 0 };

  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (event === undefined) continue;
    const previous = frames[frames.length - 1];
    if (previous === undefined) continue;
    const cursor = index + 1;

    if (event.kind === 'period') {
      const frame = nextFrameFor(event, previous);
      frames.push(frame);
      if (event.period >= 4) {
        pushMilestone(cursor, 3, {
          kind: 'overtime',
          kicker: 'Overtime',
          title: event.period === 4 ? 'Extra period' : `Overtime ${String(event.period - 3)}`,
          detail: `Tied at ${scoreText(frame)}`,
          side: null,
        });
      }
      runs.push({ ...currentRun });
      continue;
    }

    const delta = scoreDeltaFor(event, previous);
    const frame = nextFrameFor(event, previous);
    frames.push(frame);

    if (event.kind === 'substitution' && event.reason === 'injury') {
      const playerName = playerNames.get(event.outPlayerId) ?? 'Player';
      if (!injuredPlayers.includes(playerName)) injuredPlayers.push(playerName);
      pushMilestone(cursor, 5, {
        kind: 'injury',
        kicker: 'Injury',
        title: `${playerName} injured`,
        detail: `${periodLabel(event.period)} ${clockLabel(event.clockSeconds)} · forced out`,
        side: sideFor(event.side),
      });
    }

    if (delta !== null && delta.scoringSide !== null && delta.points > 0) {
      const scoringSide = delta.scoringSide;
      const scoringKey = sideFor(scoringSide);
      const scoringName = teamNameFor(scoringKey);
      const beforeLeader = leaderOf(previous);
      const afterLeader = leaderOf(frame);
      const late = frame.period >= 3 && frame.clockSeconds <= 300;
      const endsPeriod = lastTripByPeriod.get(frame.period) === index;
      const line = `${scoreText(frame)} · ${periodLabel(frame.period)} ${clockLabel(frame.clockSeconds)}`;
      const buzzerBeater =
        frame.clockSeconds <= 3 &&
        endsPeriod &&
        afterLeader === scoringSide &&
        beforeLeader !== scoringSide;

      currentRun =
        currentRun.side === scoringSide
          ? { side: scoringSide, points: currentRun.points + delta.points }
          : { side: scoringSide, points: delta.points };

      if (buzzerBeater) {
        pushMilestone(cursor, 5, {
          kind: 'buzzer-beater',
          kicker: 'Buzzer beater',
          title: `${scoringName} beat the horn`,
          detail: line,
          side: scoringKey,
        });
        if (frame.period >= totalPeriods - 1) finalBuzzerBeater = true;
      } else {
        const flipped =
          beforeLeader !== null && beforeLeader !== afterLeader && afterLeader !== null;
        const lateGoAhead = late && beforeLeader === null && afterLeader === scoringSide;
        if (flipped || lateGoAhead) {
          pushMilestone(cursor, 4, {
            kind: 'lead-change',
            kicker: 'Lead change',
            title: `${scoringName} take the lead`,
            detail: line,
            side: scoringKey,
          });
        } else if (late && afterLeader === null && beforeLeader !== null) {
          pushMilestone(cursor, 2, {
            kind: 'tie',
            kicker: 'Tied up',
            title: `All square at ${String(frame.homeScore)}`,
            detail: `${periodLabel(frame.period)} ${clockLabel(frame.clockSeconds)}`,
            side: null,
          });
        }
      }
    }

    if (isQuarterFinalTrip(lastTripByPeriod, index, event) && frame.period < totalPeriods - 1) {
      pushMilestone(cursor, 1, {
        kind: 'quarter',
        kicker: `End of ${periodLabel(frame.period)}`,
        detail: leadLine(frame),
        title: scoreText(frame),
        side: null,
      });
    }

    runs.push({ ...currentRun });
  }

  const final: GamecastFinal = {
    outcome: userPoints > opponentPoints ? 'win' : 'loss',
    notes: [
      ...(game.result.overtimePeriods > 0
        ? [
            game.result.overtimePeriods === 1
              ? 'Overtime'
              : `${String(game.result.overtimePeriods)}OT`,
          ]
        : []),
      ...(finalBuzzerBeater ? ['Buzzer beater'] : []),
      ...(injuredPlayers.length > 0
        ? [
            `Injury: ${injuredPlayers.slice(0, 2).join(', ')}${injuredPlayers.length > 2 ? ` +${String(injuredPlayers.length - 2)}` : ''}`,
          ]
        : []),
    ],
    score: `${String(userPoints)}–${String(opponentPoints)}`,
  };

  return {
    stateAt(cursor: number, finished: boolean): GamecastMomentState {
      const count = clampCursor(events.length, cursor);
      const frame = frames[count] ?? OPENING_FRAME;

      if (finished) {
        return { moment: null, run: null, clutch: false, final };
      }

      let chosen: StoredMilestone | null = null;
      for (const candidate of milestones) {
        if (count < candidate.start || count > candidate.end) continue;
        if (
          chosen === null ||
          candidate.start > chosen.start ||
          (candidate.start === chosen.start && candidate.priority > chosen.priority)
        ) {
          chosen = candidate;
        }
      }

      const runSnapshot = runs[count] ?? { side: null, points: 0 };
      const run =
        runSnapshot.side !== null && runSnapshot.points >= 6
          ? {
              side: sideFor(runSnapshot.side),
              points: runSnapshot.points,
              label: `${String(runSnapshot.points)}–0 run`,
            }
          : null;

      const margin = Math.abs(frame.homeScore - frame.awayScore);
      const clutch = frame.period >= 3 && frame.clockSeconds <= 120 && margin <= 3;

      return {
        moment: chosen?.moment ?? null,
        run,
        clutch,
        final: null,
      };
    },
  };
}
